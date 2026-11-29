package catalog_test

import (
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Xóa mềm 30 ngày của mẫu (Task 570 / S1, HV23; ADR-49).

func (e *catalogEnv) deleteProduct(id uuid.UUID, version int64) (catalog.DeletedProduct, error) {
	var d catalog.DeletedProduct
	err := e.app(func(tx pgx.Tx) error {
		var err error
		d, err = e.writer().DeleteProduct(e.t.Context(), tx, e.seller, id, version, e.actor)
		return err //nolint:wrapcheck // test
	})
	return d, err
}

func (e *catalogEnv) restoreProduct(id uuid.UUID, version int64) (catalog.Product, error) {
	var p catalog.Product
	err := e.app(func(tx pgx.Tx) error {
		var err error
		p, err = e.writer().RestoreProduct(e.t.Context(), tx, e.seller, id, version, e.actor)
		return err //nolint:wrapcheck // test
	})
	return p, err
}

func (e *catalogEnv) listDeleted() []catalog.DeletedProduct {
	e.t.Helper()
	var out []catalog.DeletedProduct
	if err := e.app(func(tx pgx.Tx) error {
		var err error
		out, err = catalog.ListDeletedProducts(e.t.Context(), tx, e.seller)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return out
}

func deletedIDs(ds []catalog.DeletedProduct) []uuid.UUID {
	out := make([]uuid.UUID, 0, len(ds))
	for _, d := range ds {
		out = append(out, d.ID)
	}
	return out
}

func TestDeleteProduct_HidesThenRestores(t *testing.T) {
	t.Parallel()
	e := newCatalogEnv(t)
	p := e.mustCreate(dam01(e.seller))
	events0 := e.count("SELECT count(*) FROM platform.domain_events WHERE aggregate_id = $1", p.ID.String())

	d, err := e.deleteProduct(p.ID, p.Version)
	if err != nil {
		t.Fatal(err)
	}
	if d.ID != p.ID || d.Code != "DAM01" || d.Version != p.Version+1 || d.DeletedAt.IsZero() ||
		!d.RestoreUntil.Equal(d.DeletedAt.Add(catalog.RestoreDays*24*time.Hour)) {
		t.Fatalf("mẫu đã xóa = %+v", d)
	}
	if _, err := e.get(p.ID); !errors.Is(err, catalog.ErrNotFound) {
		t.Fatalf("đọc mẫu đã xóa: %v, muốn ErrNotFound", err)
	}
	if n := e.count("SELECT count(*) FROM catalog.variants_v WHERE product_id = $1 AND sellable", p.ID); n != 0 {
		t.Fatalf("mẫu đã xóa còn %d biến thể bán được", n)
	}
	if got := deletedIDs(e.listDeleted()); len(got) != 1 || got[0] != p.ID {
		t.Fatalf("Đã xóa = %v", got)
	}
	// Mẫu đã xóa không sửa được (đường ghi theo mã coi là không có).
	if err := e.app(func(tx pgx.Tx) error {
		_, err := e.writer().UpdateProduct(t.Context(), tx, e.seller, p.ID, d.Version, catalog.ProductPatch{}, e.actor)
		return err //nolint:wrapcheck // test
	}); !errors.Is(err, catalog.ErrNotFound) {
		t.Fatalf("sửa mẫu đã xóa: %v, muốn ErrNotFound", err)
	}
	if _, err := e.deleteProduct(p.ID, d.Version); !errors.Is(err, catalog.ErrNotFound) {
		t.Fatalf("xóa lần hai: %v, muốn ErrNotFound", err)
	}

	r, err := e.restoreProduct(p.ID, d.Version)
	if err != nil {
		t.Fatal(err)
	}
	if r.Version != d.Version+1 || r.Code != "DAM01" || len(r.Variants) != 6 {
		t.Fatalf("mẫu khôi phục = version %d, mã %s, %d biến thể", r.Version, r.Code, len(r.Variants))
	}
	if _, err := e.get(p.ID); err != nil {
		t.Fatalf("đọc mẫu đã khôi phục: %v", err)
	}
	if n := e.count("SELECT count(*) FROM catalog.variants_v WHERE product_id = $1 AND sellable = (product_status = 'active')", p.ID); n != 6 {
		t.Fatalf("biến thể sau khôi phục: %d/6 trở về như trước", n)
	}
	if got := e.listDeleted(); len(got) != 0 {
		t.Fatalf("Đã xóa sau khôi phục = %v", deletedIDs(got))
	}
	// Mỗi lần xóa, khôi phục: một product.updated (website gỡ, hiện lại mẫu) và một audit.
	if n := e.count("SELECT count(*) FROM platform.domain_events WHERE aggregate_id = $1", p.ID.String()); n != events0+2 {
		t.Fatalf("sự kiện của mẫu: %d, muốn %d", n, events0+2)
	}
	for _, action := range []string{"catalog.product.delete", "catalog.product.restore"} {
		if n := e.count("SELECT count(*) FROM identity.audit_logs WHERE action = $1 AND entity_id = $2", action, p.ID.String()); n != 1 {
			t.Fatalf("audit %s: %d dòng", action, n)
		}
	}
	if _, err := e.restoreProduct(p.ID, r.Version); !errors.Is(err, catalog.ErrNotFound) {
		t.Fatalf("khôi phục mẫu đang dùng: %v, muốn ErrNotFound", err)
	}
}

func TestDeleteProduct_VersionTenantSeller(t *testing.T) {
	t.Parallel()
	e := newCatalogEnv(t)
	p := e.mustCreate(dam01(e.seller))
	if _, err := e.deleteProduct(p.ID, p.Version+5); !errors.Is(err, catalog.ErrVersionConflict) {
		t.Fatalf("version lệch: %v", err)
	}
	// Người bán khác (ADR-29) và tenant khác: không thấy mẫu.
	if err := e.app(func(tx pgx.Tx) error {
		_, err := e.writer().DeleteProduct(t.Context(), tx, e.partner, p.ID, p.Version, e.actor)
		return err //nolint:wrapcheck // test
	}); !errors.Is(err, catalog.ErrNotFound) {
		t.Fatalf("người bán khác xóa: %v", err)
	}
	other := e.staff.Tenant(t, "B")
	otherSeller := e.ensureSeller(other)
	otherActor := e.actor
	otherActor.TenantID = other
	inB := func(fn func(tx pgx.Tx) error) error {
		return tenancy.WithTenant(t.Context(), e.staff.App, other, fn)
	}
	if err := inB(func(tx pgx.Tx) error {
		_, err := e.writer().DeleteProduct(t.Context(), tx, otherSeller, p.ID, p.Version, otherActor)
		return err //nolint:wrapcheck // test
	}); !errors.Is(err, catalog.ErrNotFound) {
		t.Fatalf("tenant khác xóa: %v", err)
	}
	d, err := e.deleteProduct(p.ID, p.Version)
	if err != nil {
		t.Fatal(err)
	}
	if err := inB(func(tx pgx.Tx) error {
		ds, err := catalog.ListDeletedProducts(t.Context(), tx, otherSeller)
		if err == nil && len(ds) != 0 {
			t.Errorf("tenant khác thấy Đã xóa: %v", deletedIDs(ds))
		}
		if _, err := e.writer().RestoreProduct(t.Context(), tx, otherSeller, p.ID, d.Version, otherActor); !errors.Is(err, catalog.ErrNotFound) {
			t.Errorf("tenant khác khôi phục: %v", err)
		}
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := e.restoreProduct(p.ID, d.Version-1); !errors.Is(err, catalog.ErrVersionConflict) {
		t.Fatalf("khôi phục version lệch: %v", err)
	}
}

// Hai người cùng xóa một mẫu cùng version: đúng một người thành công, người kia ErrVersionConflict hay ErrNotFound.
func TestDeleteProduct_ConcurrentOnce(t *testing.T) {
	t.Parallel()
	e := newCatalogEnv(t)
	p := e.mustCreate(dam01(e.seller))
	var wg sync.WaitGroup
	errs := make([]error, 2)
	for i := range errs {
		wg.Go(func() { _, errs[i] = e.deleteProduct(p.ID, p.Version) })
	}
	wg.Wait()
	ok := 0
	for _, err := range errs {
		switch {
		case err == nil:
			ok++
		case errors.Is(err, catalog.ErrNotFound), errors.Is(err, catalog.ErrVersionConflict):
		default:
			t.Fatalf("lỗi lạ: %v", err)
		}
	}
	if ok != 1 {
		t.Fatalf("%d lần xóa thành công, muốn 1 (%v)", ok, errs)
	}
}

// Mã của mẫu đã xóa vẫn giữ chỗ: tạo mẫu mới trùng mã → ErrCodeDeleted (ADR-49 mục 3); khôi phục vì thế không trùng.
func TestCreateProduct_CodeHeldByDeleted(t *testing.T) {
	t.Parallel()
	e := newCatalogEnv(t)
	p := e.mustCreate(dam01(e.seller))
	if _, err := e.deleteProduct(p.ID, p.Version); err != nil {
		t.Fatal(err)
	}
	in := catalog.ProductInput{
		SellerID: e.seller, Code: "Dam01", Name: "Đầm mới",
		Variants: []catalog.VariantInput{{SKU: "DAMNEW-1", Color: "Đỏ", Size: "S", Price: 1000}},
	}
	if _, err := e.create(in); !errors.Is(err, catalog.ErrCodeDeleted) {
		t.Fatalf("tạo trùng mã của mẫu đã xóa: %v, muốn ErrCodeDeleted", err)
	}
	in.Code = "DAM02"
	if _, err := e.create(in); err != nil {
		t.Fatalf("mã khác: %v", err)
	}
	if _, err := e.create(dam01(e.seller)); !errors.Is(err, catalog.ErrCodeDeleted) {
		t.Fatalf("tạo lại DAM01: %v", err)
	}
}

func TestRestoreProduct_ExpiredAndPurge(t *testing.T) {
	t.Parallel()
	e := newCatalogEnv(t)
	old := e.mustCreate(dam01(e.seller))
	in := catalog.ProductInput{
		SellerID: e.seller, Code: "AO01", Name: "Áo",
		Variants: []catalog.VariantInput{{SKU: "AO01-1", Color: "Trắng", Size: "M", Price: 1000}},
	}
	fresh := e.mustCreate(in)
	dOld, err := e.deleteProduct(old.ID, old.Version)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := e.deleteProduct(fresh.ID, fresh.Version); err != nil {
		t.Fatal(err)
	}
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), "UPDATE catalog.products SET deleted_at = now() - interval '31 days' WHERE id = $1", old.ID)
		return err //nolint:wrapcheck // test
	})
	if got := deletedIDs(e.listDeleted()); len(got) != 1 || got[0] != fresh.ID {
		t.Fatalf("Đã xóa (quá hạn không hiện) = %v", got)
	}
	if _, err := e.restoreProduct(old.ID, dOld.Version); !errors.Is(err, catalog.ErrRestoreExpired) {
		t.Fatalf("khôi phục quá hạn: %v, muốn ErrRestoreExpired", err)
	}

	purge := func() int64 {
		var n int64
		if err := e.app(func(tx pgx.Tx) error {
			var err error
			n, err = catalog.PurgeDeleted(t.Context(), tx, time.Now())
			return err //nolint:wrapcheck // test
		}); err != nil {
			t.Fatal(err)
		}
		return n
	}
	if n := purge(); n != 1 {
		t.Fatalf("dọn lần đầu: %d dòng, muốn 1", n)
	}
	if n := purge(); n != 0 {
		t.Fatalf("dọn lần hai: %d dòng, muốn 0", n)
	}
	if n := e.count("SELECT count(*) FROM catalog.products WHERE purged_at IS NOT NULL"); n != 1 {
		t.Fatalf("mẫu đã dọn: %d", n)
	}
	// Dòng còn (chứng từ cũ), mã vẫn giữ chỗ, vẫn không khôi phục được.
	if _, err := e.restoreProduct(old.ID, dOld.Version); !errors.Is(err, catalog.ErrRestoreExpired) {
		t.Fatalf("khôi phục mẫu đã dọn: %v", err)
	}
	if _, err := e.create(dam01(e.seller)); !errors.Is(err, catalog.ErrCodeDeleted) {
		t.Fatalf("mã của mẫu đã dọn: %v", err)
	}
	if _, err := e.restoreProduct(fresh.ID, fresh.Version+1); err != nil {
		t.Fatalf("mẫu xóa hôm nay vẫn khôi phục được: %v", err)
	}
}
