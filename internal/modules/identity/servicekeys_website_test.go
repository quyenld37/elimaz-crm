package identity_test

import (
	"bytes"
	"errors"
	"net/netip"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/websites"
	"elimaz.com.vn/crm/internal/testkit"
)

// Khóa dịch vụ gắn website (WS-1).

func defaultSite(t *testing.T, d *db.DB, tenant uuid.UUID) uuid.UUID {
	t.Helper()
	var id uuid.UUID
	testkit.InTenant(t, d, tenant, func(tx pgx.Tx) error {
		w, err := websites.Default(t.Context(), tx)
		id = w.ID
		return err //nolint:wrapcheck // test
	})
	return id
}

// addSite thêm website phụ code cho tenant bằng chủ bảng.
func addSite(t *testing.T, s *testkit.Staff, tenant uuid.UUID, code string) uuid.UUID {
	t.Helper()
	var id uuid.UUID
	s.Exec(t, tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `INSERT INTO platform.websites (tenant_id, code, name, domain)
			VALUES ($1, $2, 'Phụ', 'phu.test') RETURNING id`, tenant, code).Scan(&id)
	})
	return id
}

func loadKey(t *testing.T, d *db.DB, tenant uuid.UUID, full string) identity.ServiceKeyRecord {
	t.Helper()
	prefix, ok := identity.SplitServiceKey(full)
	if !ok {
		t.Fatal("khóa sai dạng")
	}
	var rec identity.ServiceKeyRecord
	testkit.InTenant(t, d, tenant, func(tx pgx.Tx) error {
		var err error
		rec, err = identity.LoadServiceKey(t.Context(), tx, prefix)
		return err //nolint:wrapcheck // test
	})
	return rec
}

// Migration 0852 trên dữ liệu cũ: hai shop, ba khóa (một đã thu hồi). Mỗi shop có đúng một website mặc định, mọi khóa gắn
// website của shop mình, khóa cũ vẫn xác thực được, khóa đã thu hồi vẫn bị từ chối, RLS được ép lại.
func TestMigration_WebsitesBackfill(t *testing.T) {
	t.Parallel()
	_, ownerURL, appURL := testkit.CreateDatabase(t)
	testkit.MigrateBefore(t, ownerURL, "0852")
	owner := testkit.OpenDB(t, ownerURL)
	type oldKey struct {
		tenant uuid.UUID
		full   string
		want   error // lỗi khi xác thực
	}
	var keys []oldKey
	var tenants [2]uuid.UUID
	for i, name := range []string{"A", "B"} {
		if err := owner.Pool.QueryRow(t.Context(), "INSERT INTO platform.tenants (name) VALUES ($1) RETURNING id", name).
			Scan(&tenants[i]); err != nil {
			t.Fatal(err)
		}
	}
	seeds := []byte{1, 51, 101}
	for i, k := range []oldKey{{tenant: tenants[0]}, {tenant: tenants[0], want: identity.ErrRevoked}, {tenant: tenants[1]}} {
		full, prefix, hash, err := identity.GenerateServiceKey(bytes.NewReader(seq(seeds[i], 40)))
		if err != nil {
			t.Fatal(err)
		}
		k.full = full
		testkit.InTenant(t, owner, k.tenant, func(tx pgx.Tx) error {
			var user uuid.UUID
			if err := tx.QueryRow(t.Context(), `INSERT INTO identity.users (tenant_id, email, display_name, status)
				VALUES ($1, $2, 'Chủ', 'active') RETURNING id`, k.tenant, prefix+"@elimaz.test").Scan(&user); err != nil {
				return err //nolint:wrapcheck // test
			}
			_, err := tx.Exec(t.Context(), `INSERT INTO identity.service_keys
				(tenant_id, name, key_prefix, key_hash, permissions, created_by, revoked_at)
				VALUES ($1, 'Web', $2, $3, '{web.catalog.read}', $4, CASE WHEN $5 THEN now() END)`,
				k.tenant, prefix, hash[:], user, k.want != nil)
			return err //nolint:wrapcheck // test
		})
		keys = append(keys, k)
	}
	if _, err := db.Migrate(t.Context(), ownerURL); err != nil {
		t.Fatalf("migrate 0852: %v", err)
	}
	app := testkit.OpenDB(t, appURL)
	for i, k := range keys {
		rec := loadKey(t, app, k.tenant, k.full)
		if want := defaultSite(t, app, k.tenant); rec.WebsiteID != want {
			t.Errorf("khóa %d gắn website %s, mong %s", i, rec.WebsiteID, want)
		}
		if _, err := identity.CheckServiceKey(rec, k.full, netip.Addr{}); !errors.Is(err, k.want) {
			t.Errorf("khóa %d: %v, mong %v", i, err, k.want)
		}
	}
	if defaultSite(t, app, tenants[0]) == defaultSite(t, app, tenants[1]) {
		t.Error("mỗi shop phải có website riêng")
	}
	var forced bool
	if err := owner.Pool.QueryRow(t.Context(),
		"SELECT bool_and(relforcerowsecurity) FROM pg_class WHERE oid IN ('identity.service_keys'::regclass, 'platform.websites'::regclass)").
		Scan(&forced); err != nil || !forced {
		t.Errorf("RLS phải được ép: %v %v", forced, err)
	}
}

// Tạo khóa: không nêu website → website mặc định; nêu website phụ → đúng website đó; website của shop khác → ErrNotFound,
// không khóa nào được tạo. Danh sách lọc theo website.
func TestCreateServiceKey_Website(t *testing.T) {
	t.Parallel()
	e := newKeyEnv(t)
	a := e.actor(emailA)
	extra := addSite(t, e.s, e.tenant, "phu")
	def, other := defaultSite(t, e.s.App, e.tenant), defaultSite(t, e.s.App, e.tenantB)
	in := webInput(a, "web.catalog.read")
	k1, _, err := e.create(e.tenant, in, bytes.NewReader(seq(1, 40)))
	if err != nil || k1.WebsiteID != def {
		t.Fatalf("không nêu website: %s %v, mong %s", k1.WebsiteID, err, def)
	}
	in.WebsiteID = extra
	k2, _, err := e.create(e.tenant, in, bytes.NewReader(seq(60, 40)))
	if err != nil || k2.WebsiteID != extra {
		t.Fatalf("nêu website phụ: %s %v, mong %s", k2.WebsiteID, err, extra)
	}
	in.WebsiteID = other
	if _, _, err := e.create(e.tenant, in, bytes.NewReader(seq(120, 40))); !errors.Is(err, websites.ErrNotFound) {
		t.Fatalf("website của shop khác: %v", err)
	}
	for site, want := range map[uuid.UUID][]uuid.UUID{def: {k1.ID}, extra: {k2.ID}, other: nil, uuid.Nil: {k1.ID, k2.ID}} {
		testkit.InTenant(t, e.s.App, e.tenant, func(tx pgx.Tx) error {
			got, err := identity.ListServiceKeys(t.Context(), tx, site)
			if len(got) != len(want) {
				t.Errorf("website %s có %d khóa, mong %d", site, len(got), len(want))
				return err //nolint:wrapcheck // test
			}
			for i, k := range got {
				if k.ID != want[i] {
					t.Errorf("website %s: khóa %s, mong %s", site, k.ID, want[i])
				}
			}
			return err //nolint:wrapcheck // test
		})
	}
}

// Khóa đúng cho AuthUser mang website của khóa.
func TestVerifyKey_CarriesWebsite(t *testing.T) {
	t.Parallel()
	e := newKeyEnv(t)
	in := webInput(e.actor(emailA), "web.catalog.read")
	in.WebsiteID = addSite(t, e.s, e.tenant, "phu")
	_, full, err := e.create(e.tenant, in, bytes.NewReader(seq(1, 40)))
	if err != nil {
		t.Fatal(err)
	}
	u, err := identity.CheckServiceKey(loadKey(t, e.s.App, e.tenant, full), full, netip.Addr{})
	if err != nil || u.WebsiteID != in.WebsiteID {
		t.Fatalf("website của khóa: %s %v, mong %s", u.WebsiteID, err, in.WebsiteID)
	}
}

// Lần cuối website gọi: mốc lớn nhất của khóa còn hiệu lực; khóa đã thu hồi không tính; website chưa gọi không có mốc.
func TestWebsitesLastSeen(t *testing.T) {
	t.Parallel()
	e := newKeyEnv(t)
	a := e.actor(emailA)
	base := time.Date(2026, 12, 27, 3, 0, 0, 0, time.UTC)
	ids := make([]uuid.UUID, 0, 3)
	for i, seed := range []byte{1, 51, 101} {
		k, _, err := e.create(e.tenant, webInput(a, "web.catalog.read"), bytes.NewReader(seq(seed, 40)))
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, k.ID)
		testkit.InTenant(t, e.s.App, e.tenant, func(tx pgx.Tx) error {
			return identity.TouchServiceKeys(t.Context(), tx, []uuid.UUID{k.ID}, base.Add(time.Duration(i)*time.Hour))
		})
	}
	extra := addSite(t, e.s, e.tenant, "phu")
	check := func(what string, want time.Time) {
		t.Helper()
		testkit.InTenant(t, e.s.App, e.tenant, func(tx pgx.Tx) error {
			seen, err := identity.WebsitesLastSeen(t.Context(), tx)
			if _, ok := seen[extra]; ok {
				t.Errorf("%s: website chưa gọi không được có mốc", what)
			}
			if got := seen[defaultSite(t, e.s.App, e.tenant)]; !got.Equal(want) {
				t.Errorf("%s: %v, mong %v", what, got, want)
			}
			return err //nolint:wrapcheck // test
		})
	}
	check("ba khóa còn hiệu lực", base.Add(2*time.Hour))
	if _, err := e.revoke(e.tenant, ids[2], 1, a); err != nil {
		t.Fatal(err)
	}
	check("khóa mới nhất đã thu hồi", base.Add(time.Hour))
}
