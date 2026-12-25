package order_test

import (
	"errors"
	"strings"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/testkit"
)

// Tên nguồn trùng khi chỉ khác hoa thường (kể cả chữ có dấu), dù nguồn kia đang ẩn; khác dấu là tên khác; tenant khác
// đặt cùng tên được.
func TestSources_NameCaseInsensitive(t *testing.T) {
	t.Parallel()
	e := withDefaults(t)
	fb, err := e.createSource("Facebook")
	if err != nil {
		t.Fatal(err)
	}
	other, err := e.createSource("Đại lý Ơi")
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"facebook", "  FACEBOOK ", "đại LÝ ơi", "ĐẠI LÝ ƠI", "zalo", "ĐIỆN THOẠI"} {
		if _, err := e.createSource(name); !errors.Is(err, order.ErrTrafficSourceNameTaken) {
			t.Errorf("thêm %q: %v", name, err)
		}
	}
	if _, err := e.createSource("Dai ly Oi"); err != nil {
		t.Errorf("khác dấu là tên khác: %v", err)
	}
	_, err = e.updateSource(other.ID, other.Version, order.SourcePatch{Name: new("fACEBOOK")})
	if !errors.Is(err, order.ErrTrafficSourceNameTaken) {
		t.Errorf("đổi sang tên trùng khác hoa thường: %v", err)
	}
	ch, err := e.updateSource(fb.ID, fb.Version, order.SourcePatch{Name: new("facebook")})
	if err != nil || ch.After.Name != "facebook" {
		t.Fatalf("đổi hoa thường của chính nó: %+v %v", ch, err)
	}
	if _, err := e.updateSource(fb.ID, ch.After.Version, order.SourcePatch{Active: new(false)}); err != nil {
		t.Fatal(err)
	}
	if _, err := e.createSource("FaceBook"); !errors.Is(err, order.ErrTrafficSourceNameTaken) {
		t.Errorf("trùng nguồn đang ẩn: %v", err)
	}
	b := e.staff.Tenant(t, "B")
	testkit.InTenant(t, e.staff.App, b, func(tx pgx.Tx) error {
		_, err := order.Writer{}.CreateSource(t.Context(), tx, "FACEBOOK")
		return err //nolint:wrapcheck // test
	})
}

// Hai người cùng thêm hai tên chỉ khác hoa thường: đúng một người được, người kia nhận lỗi trùng tên.
func TestSources_NameCaseInsensitiveConcurrent(t *testing.T) {
	t.Parallel()
	e := withDefaults(t)
	names := []string{"Đấu giá", "ĐẤU GIÁ"}
	errs := make([]error, len(names))
	var wg sync.WaitGroup
	for i, name := range names {
		wg.Go(func() { _, errs[i] = e.createSource(name) })
	}
	wg.Wait()
	ok, taken := 0, 0
	for _, err := range errs {
		switch {
		case err == nil:
			ok++
		case errors.Is(err, order.ErrTrafficSourceNameTaken):
			taken++
		}
	}
	if ok != 1 || taken != 1 {
		t.Errorf("hai lượt thêm cùng lúc: %v", errs)
	}
}

// 0831 trên dữ liệu đã trùng: giữ dòng có key hệ thống, rồi dòng tạo trước; dòng còn lại thêm hậu tố chưa ai dùng, tên
// vẫn trong 100 ký tự; không xóa dòng nào; tenant khác không bị đụng.
func TestSourcesNameMigration_Duplicates(t *testing.T) {
	t.Parallel()
	_, ownerURL, _ := testkit.CreateDatabase(t)
	testkit.MigrateBefore(t, ownerURL, "0831")
	owner := testkit.OpenDB(t, ownerURL)
	long := strings.Repeat("Đ", 100)
	a := seedSources(t, owner, "A", []seedSource{
		{name: "facebook"},
		{name: "Facebook"},
		{name: "FACEBOOK (2)"},
		{name: "FaceBook"},
		{name: "ZALO"},
		{key: order.SourceKeyZalo, name: "Zalo"},
		{name: long},
		{name: strings.ToLower(long)},
		{name: "Facebóok"},
	})
	b := seedSources(t, owner, "B", []seedSource{{name: "FACEBOOK"}})

	if _, err := db.Migrate(t.Context(), ownerURL); err != nil {
		t.Fatalf("migrate 0831: %v", err)
	}
	wantSources(t, owner, a, []string{
		"facebook", "Facebook (3)", "FACEBOOK (2)", "FaceBook (4)",
		"ZALO (2)", "Zalo",
		long, strings.Repeat("đ", 96) + " (2)",
		"Facebóok",
	}, []int64{1, 2, 1, 2, 2, 1, 1, 2, 1})
	wantSources(t, owner, b, []string{"FACEBOOK"}, []int64{1})
	// Không phụ thuộc collation của database: chỉ mục phải hạ chữ bằng collation dựng sẵn.
	var def string
	if err := owner.Pool.QueryRow(t.Context(),
		`SELECT pg_get_indexdef('ord.traffic_sources_name_ci_key'::regclass)`).Scan(&def); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(def, "pg_c_utf8") {
		t.Errorf("chỉ mục: %s", def)
	}
}

type seedSource struct{ key, name string }

type seededSources struct {
	tenant uuid.UUID
	ids    []uuid.UUID
}

// seedSources chèn tenant và các nguồn (dòng sau tạo sau dòng trước) bằng chủ bảng.
func seedSources(t *testing.T, owner *db.DB, tenant string, ss []seedSource) seededSources {
	t.Helper()
	var out seededSources
	if err := owner.Pool.QueryRow(t.Context(), `INSERT INTO platform.tenants (name) VALUES ($1) RETURNING id`, tenant).
		Scan(&out.tenant); err != nil {
		t.Fatal(err)
	}
	testkit.InTenant(t, owner, out.tenant, func(tx pgx.Tx) error {
		for i, s := range ss {
			var id uuid.UUID
			if err := tx.QueryRow(t.Context(), `INSERT INTO ord.traffic_sources (tenant_id, key, name, position, created_at)
				VALUES ($1, nullif($2, ''), $3, $4::int, now() + make_interval(secs => $4::int)) RETURNING id`,
				out.tenant, s.key, s.name, i).Scan(&id); err != nil {
				return err //nolint:wrapcheck // test
			}
			out.ids = append(out.ids, id)
		}
		return nil
	})
	return out
}

// wantSources kiểm tên và version của từng nguồn đã chèn, theo thứ tự chèn.
func wantSources(t *testing.T, owner *db.DB, s seededSources, names []string, versions []int64) {
	t.Helper()
	testkit.InTenant(t, owner, s.tenant, func(tx pgx.Tx) error {
		for i, id := range s.ids {
			var name string
			var version int64
			if err := tx.QueryRow(t.Context(), `SELECT name, version FROM ord.traffic_sources WHERE id = $1`, id).
				Scan(&name, &version); err != nil {
				return err //nolint:wrapcheck // test
			}
			if name != names[i] || version != versions[i] {
				t.Errorf("nguồn %d: %q v%d, mong %q v%d", i, name, version, names[i], versions[i])
			}
		}
		return nil
	})
}
