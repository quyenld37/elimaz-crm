package invoice_test

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/catalog/catalogtest"
	"elimaz.com.vn/crm/internal/modules/invoice"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit"
)

// nameEnv: database thử, tenant A có người bán mặc định và người bán đối tác; mọi lời gọi module chạy bằng crm_app
// trong tenancy.WithTenant (RLS thật).
type nameEnv struct {
	t               *testing.T
	staff           *testkit.Staff
	a, b            uuid.UUID
	seller, partner uuid.UUID
	skuN            int
}

func newNameEnv(t *testing.T) *nameEnv {
	t.Helper()
	s := testkit.OpenStaff(t)
	e := &nameEnv{t: t, staff: s, a: s.Tenant(t, "A"), b: s.Tenant(t, "B")}
	s.Exec(t, e.a, func(tx pgx.Tx) error {
		e.seller, e.partner = catalogtest.Sellers(t, tx, e.a)
		return nil
	})
	return e
}

// in chạy fn bằng crm_app trong ngữ cảnh tenant.
func (e *nameEnv) in(tenant uuid.UUID, fn func(tx pgx.Tx) error) error {
	return tenancy.WithTenant(e.t.Context(), e.staff.App, tenant, fn) //nolint:wrapcheck // test
}

// product tạo một mẫu của người bán seller ở tenant A kèm n sản phẩm (màu, size); trả mã các sản phẩm theo thứ tự tạo.
func (e *nameEnv) product(seller uuid.UUID, code string, n int) (productID uuid.UUID, variants []uuid.UUID) {
	e.t.Helper()
	e.staff.Exec(e.t, e.a, func(tx pgx.Tx) error {
		productID = catalogtest.Product(e.t, tx, e.a, seller, code)
		for range n {
			e.skuN++
			variants = append(variants, catalogtest.Variant(e.t, tx, e.a, seller, productID, e.skuN, 150_000))
		}
		return nil
	})
	return productID, variants
}

func (e *nameEnv) create(tenant uuid.UUID, name string, active bool) (invoice.Name, error) {
	var out invoice.Name
	err := e.in(tenant, func(tx pgx.Tx) (err error) {
		out, err = invoice.CreateName(e.t.Context(), tx, tenant, name, active)
		return err //nolint:wrapcheck // test
	})
	return out, err
}

func (e *nameEnv) mustCreate(name string) invoice.Name {
	e.t.Helper()
	n, err := e.create(e.a, name, true)
	if err != nil {
		e.t.Fatalf("thêm tên %q: %v", name, err)
	}
	return n
}

func (e *nameEnv) update(tenant, id uuid.UUID, version int64, p invoice.NamePatch) (after invoice.Name, unmatched int64, err error) {
	err = e.in(tenant, func(tx pgx.Tx) (err error) {
		_, after, unmatched, err = invoice.UpdateName(e.t.Context(), tx, id, version, p)
		return err //nolint:wrapcheck // test
	})
	return after, unmatched, err
}

func (e *nameEnv) names(tenant uuid.UUID, f invoice.NameFilter) []invoice.Name {
	e.t.Helper()
	var out []invoice.Name
	if err := e.in(tenant, func(tx pgx.Tx) (err error) {
		out, _, err = invoice.ListNames(e.t.Context(), tx, e.seller, f)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return out
}

func (e *nameEnv) match(tenant, variant, name uuid.UUID) error {
	return e.in(tenant, func(tx pgx.Tx) error {
		return invoice.MatchVariant(e.t.Context(), tx, tenant, e.seller, variant, name, uuid.Nil)
	})
}

func (e *nameEnv) mustMatch(name uuid.UUID, variants ...uuid.UUID) {
	e.t.Helper()
	for _, v := range variants {
		if err := e.match(e.a, v, name); err != nil {
			e.t.Fatalf("ghép %s: %v", v, err)
		}
	}
}

// page đọc một trang sản phẩm ghép của tenant A.
func (e *nameEnv) page(f invoice.VariantFilter) (items []invoice.Variant, next *uuid.UUID) {
	e.t.Helper()
	if err := e.in(e.a, func(tx pgx.Tx) (err error) {
		items, next, err = invoice.ListVariants(e.t.Context(), tx, e.seller, f)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return items, next
}

// all đọc hết mọi trang theo f, mỗi trang f.Limit dòng; trả mã sản phẩm theo thứ tự và số trang đã đọc.
func (e *nameEnv) all(f invoice.VariantFilter) (ids []uuid.UUID, pages int) {
	e.t.Helper()
	for {
		items, next := e.page(f)
		pages++
		for _, v := range items {
			ids = append(ids, v.VariantID)
		}
		if next == nil || pages > 50 {
			return ids, pages
		}
		f.Cursor = next
	}
}

func (e *nameEnv) counts() (all, unmatched int64) {
	e.t.Helper()
	if err := e.in(e.a, func(tx pgx.Tx) (err error) {
		all, unmatched, err = invoice.CountVariants(e.t.Context(), tx, e.seller)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return all, unmatched
}

func sameSet(a, b []uuid.UUID) bool {
	key := func(x, y uuid.UUID) int { return strings.Compare(x.String(), y.String()) }
	a, b = slices.Clone(a), slices.Clone(b)
	slices.SortFunc(a, key)
	slices.SortFunc(b, key)
	return slices.Equal(a, b)
}

// Hai tên chỉ khác hoa thường, dấu hay khoảng trắng là trùng, cả khi thêm lẫn khi đổi tên; tên sai luật bị từ chối.
func TestNames_DuplicateFolded(t *testing.T) {
	t.Parallel()
	e := newNameEnv(t)
	shirt := e.mustCreate("  Áo sơ mi nữ ")
	if shirt.Name != "Áo sơ mi nữ" || !shirt.Active || shirt.Version != 1 {
		t.Fatalf("tên vừa thêm: %+v", shirt)
	}
	for _, dup := range []string{"áo sơ mi nữ", "ÁO SƠ MI NỮ", "Áo  sơ   mi nữ", "A\u0301o sơ mi nữ"} {
		if _, err := e.create(e.a, dup, true); !errors.Is(err, invoice.ErrNameTaken) {
			t.Errorf("thêm %q trùng %q: %v, mong ErrNameTaken", dup, shirt.Name, err)
		}
	}
	// Khác dấu là hai tên (chủ shop 30/12/2026); khác hoa thường, khoảng trắng là trùng.
	e.mustCreate("Ao so mi nu")
	e.mustCreate("Váy bò")
	e.mustCreate("Váy bó")
	if _, err := e.create(e.a, "váy  BÒ", true); !errors.Is(err, invoice.ErrNameTaken) {
		t.Errorf("thêm \"váy  BÒ\" trùng \"Váy bò\": %v, mong ErrNameTaken", err)
	}
	skirt := e.mustCreate("Chân váy")
	dup := "ÁO SƠ MI NỮ"
	if _, _, err := e.update(e.a, skirt.ID, skirt.Version, invoice.NamePatch{Name: &dup}); !errors.Is(err, invoice.ErrNameTaken) {
		t.Errorf("đổi tên thành tên đã có: %v, mong ErrNameTaken", err)
	}
	// Đổi hoa thường của chính nó thì được.
	after, _, err := e.update(e.a, shirt.ID, shirt.Version, invoice.NamePatch{Name: &dup})
	if err != nil || after.Name != dup || after.Version != shirt.Version+1 {
		t.Fatalf("đổi hoa thường của chính tên: %+v, %v", after, err)
	}
	for _, bad := range []string{"", "   ", strings.Repeat("a", 201), "Áo\tsơ mi"} {
		var field *invoice.SettingOutOfRangeError
		if _, err := e.create(e.a, bad, true); !errors.As(err, &field) || field.Field != "name" {
			t.Errorf("tên sai luật %q: %v, mong ErrSettingOutOfRange ô name", bad, err)
		}
	}
	if _, err := e.create(e.a, strings.Repeat("ă", 200), true); err != nil {
		t.Errorf("tên 200 ký tự: %v", err)
	}
	if got := e.names(e.a, invoice.NameFilter{Q: "SƠ  MI"}); len(got) != 1 || got[0].ID != shirt.ID {
		t.Errorf("tìm \"SƠ  MI\": %+v", got)
	}
	// Tìm không phân biệt dấu (chủ shop 31/12/2026): gõ không dấu hay có dấu đều ra mọi tên cùng chữ gốc.
	for _, q := range []string{"vay bo", "váy bó", "VAY  BO"} {
		if got := e.names(e.a, invoice.NameFilter{Q: q}); len(got) != 2 {
			t.Errorf("tìm %q không phân biệt dấu: %+v, mong 2 tên", q, got)
		}
	}
	if got := e.names(e.a, invoice.NameFilter{Q: "so mi"}); len(got) != 1 || got[0].ID != shirt.ID {
		t.Errorf("tìm \"so mi\": %+v", got)
	}
}

// Hai lần ghi cùng một tên chạy song song (thêm, rồi đổi tên): đúng một lần được, lần kia ErrNameTaken, không lỗi lạ.
func TestNames_RaceSameName(t *testing.T) {
	t.Parallel()
	e := newNameEnv(t)
	oneWins := func(what string, errs []error) {
		t.Helper()
		won := 0
		for _, err := range errs {
			switch {
			case err == nil:
				won++
			case !errors.Is(err, invoice.ErrNameTaken):
				t.Fatalf("%s: %v, mong ErrNameTaken", what, err)
			}
		}
		if won != 1 {
			t.Fatalf("%s: %d lần được, mong 1", what, won)
		}
	}
	for round := range 5 {
		tag := skuOf(round)
		var wg sync.WaitGroup
		errs := make([]error, 4)
		for i, name := range []string{"Áo đua " + tag, "ÁO ĐUA " + tag, "áo  đua " + tag, "Áo đua " + tag} {
			wg.Go(func() { _, errs[i] = e.create(e.a, name, true) })
		}
		wg.Wait()
		oneWins("thêm song song", errs)

		a, b := e.mustCreate("Quần A "+tag), e.mustCreate("Quần B "+tag)
		same := "Quần chung " + tag
		errs = make([]error, 2)
		for i, n := range []invoice.Name{a, b} {
			wg.Go(func() { _, _, errs[i] = e.update(e.a, n.ID, n.Version, invoice.NamePatch{Name: &same}) })
		}
		wg.Wait()
		oneWins("đổi tên song song", errs)
	}
}

// Tắt tên đang ghép 3 sản phẩm: cả 3 về chưa ghép trong cùng transaction, trả số đã gỡ; bật lại không ghép lại.
func TestNames_DisableUnmatches(t *testing.T) {
	t.Parallel()
	e := newNameEnv(t)
	_, vs := e.product(e.seller, "AO01", 4)
	shirt, other := e.mustCreate("Áo sơ mi"), e.mustCreate("Quần âu")
	e.mustMatch(shirt.ID, vs[0], vs[1], vs[2])
	e.mustMatch(other.ID, vs[3])
	if got := e.names(e.a, invoice.NameFilter{}); len(got) != 2 || got[0].ID != other.ID || got[0].MatchedCount != 1 ||
		got[1].MatchedCount != 3 {
		t.Fatalf("danh sách tên (mới trước) kèm số đang ghép: %+v", got)
	}
	off, on := false, true
	if _, _, err := e.update(e.a, shirt.ID, shirt.Version+7, invoice.NamePatch{Active: &off}); !errors.Is(err, invoice.ErrVersionConflict) {
		t.Fatalf("version lệch: %v, mong ErrVersionConflict", err)
	}
	after, unmatched, err := e.update(e.a, shirt.ID, shirt.Version, invoice.NamePatch{Active: &off})
	if err != nil || unmatched != 3 || after.Active || after.Version != shirt.Version+1 {
		t.Fatalf("tắt tên: %+v, gỡ %d, %v", after, unmatched, err)
	}
	if ids, _ := e.all(invoice.VariantFilter{UnmatchedOnly: true}); !sameSet(ids, vs[:3]) {
		t.Errorf("tab chưa ghép sau khi tắt tên = %v, mong %v", ids, vs[:3])
	}
	if all, un := e.counts(); all != 4 || un != 3 {
		t.Errorf("đếm sau khi tắt: tất cả %d, chưa ghép %d; mong 4, 3", all, un)
	}
	// Tắt lần nữa (đã tắt) không gỡ gì; bật lại không ghép lại.
	again, unmatched, err := e.update(e.a, shirt.ID, after.Version, invoice.NamePatch{Active: &off})
	if err != nil || unmatched != 0 {
		t.Fatalf("tắt tên đã tắt: gỡ %d, %v", unmatched, err)
	}
	if _, unmatched, err = e.update(e.a, shirt.ID, again.Version, invoice.NamePatch{Active: &on}); err != nil || unmatched != 0 {
		t.Fatalf("bật lại: gỡ %d, %v", unmatched, err)
	}
	matched := true
	if got := e.names(e.a, invoice.NameFilter{Matched: &matched}); len(got) != 1 || got[0].ID != other.ID {
		t.Errorf("lọc tên đang có sản phẩm ghép: %+v", got)
	}
	if _, _, err := e.update(e.a, uuid.New(), 1, invoice.NamePatch{Active: &off}); !errors.Is(err, invoice.ErrNameNotFound) {
		t.Errorf("sửa tên không có: %v, mong ErrNameNotFound", err)
	}
}

// Tenant khác không đọc, không sửa, không ghép được tên của tenant này; cùng một tên thêm được ở cả hai tenant.
func TestNames_TenantIsolation(t *testing.T) {
	t.Parallel()
	e := newNameEnv(t)
	_, vs := e.product(e.seller, "AO01", 1)
	mine := e.mustCreate("Áo sơ mi")
	e.mustMatch(mine.ID, vs[0])
	if got := e.names(e.b, invoice.NameFilter{}); len(got) != 0 {
		t.Errorf("tenant B đọc được tên của A: %+v", got)
	}
	off := false
	if _, _, err := e.update(e.b, mine.ID, mine.Version, invoice.NamePatch{Active: &off}); !errors.Is(err, invoice.ErrNameNotFound) {
		t.Errorf("tenant B sửa tên của A: %v", err)
	}
	if err := e.match(e.b, vs[0], mine.ID); !errors.Is(err, invoice.ErrVariantNotFound) {
		t.Errorf("tenant B ghép sản phẩm của A: %v", err)
	}
	if _, err := e.create(e.b, "áo sơ mi", true); err != nil {
		t.Errorf("tenant B thêm tên trùng tên của A: %v", err)
	}
	var n int
	if err := e.staff.App.Pool.QueryRow(t.Context(),
		`SELECT (SELECT count(*) FROM invoice.names) + (SELECT count(*) FROM invoice.variant_names)`).Scan(&n); err != nil || n != 0 {
		t.Errorf("ngoài ngữ cảnh tenant thấy %d dòng (%v)", n, err)
	}
	err := e.in(e.b, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT count(*) FROM invoice.variant_names`).Scan(&n)
	})
	if err != nil || n != 0 {
		t.Errorf("tenant B đọc được %d dòng ghép của A (%v)", n, err)
	}
}

func skuOf(n int) string { return fmt.Sprintf("SKU-%d", n) }

func (e *nameEnv) unmatch(ids ...uuid.UUID) (removed int64, err error) {
	err = e.in(e.a, func(tx pgx.Tx) (err error) {
		removed, err = invoice.UnmatchVariants(e.t.Context(), tx, ids)
		return err //nolint:wrapcheck // test
	})
	return removed, err
}
