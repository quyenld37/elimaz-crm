package catalog_test

import (
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/catalog"
)

// Bốn trạng thái bán (plan Sản phẩm, SP-1): không gửi trạng thái → Mới; chuyển sang Hết hàng được; giá trị lạ → lỗi.
func TestProductStatuses(t *testing.T) {
	t.Parallel()
	e := newCatalogEnv(t)
	p := e.mustCreate(dam01(e.seller))
	if p.Status != catalog.StatusDraft {
		t.Errorf("tạo không gửi trạng thái: mong draft, có %q", p.Status)
	}
	p = e.setProductStatus(p, "out_of_stock")
	if got, err := e.get(p.ID); err != nil || got.Status != catalog.StatusOutOfStock {
		t.Errorf("sau khi sửa: mong out_of_stock, có %q, %v", got.Status, err)
	}
	in := dam01(e.seller)
	in.Code, in.Status = "DAM02", "abc"
	if _, err := e.create(in); !errors.Is(err, catalog.ErrInvalidInput) {
		t.Errorf("tạo với abc: mong ErrInvalidInput, có %v", err)
	}
	err := e.app(func(tx pgx.Tx) error {
		_, err := e.writer().UpdateProduct(t.Context(), tx, e.seller, p.ID, p.Version,
			catalog.ProductPatch{Status: ptr(catalog.ProductStatus("abc"))}, e.actor)
		return err //nolint:wrapcheck // test
	})
	if !errors.Is(err, catalog.ErrInvalidInput) {
		t.Errorf("sửa thành abc: mong ErrInvalidInput, có %v", err)
	}
}

// saleOf hỏi biến thể id bằng cả VariantForSale và VariantsForSale: hai hàm phải trả lời như nhau.
func (e *catalogEnv) saleOf(id uuid.UUID, who catalog.Audience) error {
	e.t.Helper()
	var one error
	if err := e.app(func(tx pgx.Tx) error {
		_, one = catalog.VariantForSale(e.t.Context(), tx, e.seller, id, who)
		many, err := catalog.VariantsForSale(e.t.Context(), tx, e.seller, []uuid.UUID{id}, who)
		if _, ok := many[id]; ok != (one == nil) {
			e.t.Errorf("VariantsForSale có biến thể: %v, VariantForSale: %v", ok, one)
		}
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return one //nolint:wrapcheck // test
}

// Nhân viên bán được hàng Mới và Đang bán; website chỉ bán Đang bán; Hết hàng, Ngừng bán, biến thể ngừng, mẫu đã xóa
// thì không ai bán được.
func TestVariantForSale_ByAudience(t *testing.T) {
	t.Parallel()
	e := newCatalogEnv(t)
	for _, c := range []struct {
		name, code, status string
		stopVariant, gone  bool
		staff, web         error
	}{
		{name: "Mới", code: "TT01", status: "draft", web: catalog.ErrNotForSale},
		{name: "Đang bán", code: "TT02", status: "active"},
		{name: "Hết hàng", code: "TT03", status: "out_of_stock", staff: catalog.ErrNotForSale, web: catalog.ErrNotForSale},
		{name: "Ngừng bán", code: "TT04", status: "discontinued", staff: catalog.ErrNotForSale, web: catalog.ErrNotForSale},
		{name: "biến thể ngừng bán", code: "TT05", status: "active", stopVariant: true, staff: catalog.ErrNotForSale, web: catalog.ErrNotForSale},
		{name: "mẫu đã xóa", code: "TT06", status: "active", gone: true, staff: catalog.ErrNotForSale, web: catalog.ErrNotForSale},
	} {
		in := dam01(e.seller)
		in.Code, in.Status = c.code, catalog.ProductStatus(c.status)
		for i := range in.Variants {
			in.Variants[i].SKU = c.code + in.Variants[i].SKU
		}
		p := e.mustCreate(in)
		v := p.Variants[0]
		if c.stopVariant {
			if _, err := e.updateVariant(v.ID, v.Version, catalog.VariantPatch{Status: ptr("discontinued")}); err != nil {
				t.Fatal(err)
			}
		}
		if c.gone {
			if _, err := e.deleteProduct(p.ID, p.Version); err != nil {
				t.Fatal(err)
			}
		}
		if err := e.saleOf(v.ID, catalog.ForStaff); !errors.Is(err, c.staff) {
			t.Errorf("%s, nhân viên: mong %v, có %v", c.name, c.staff, err)
		}
		if err := e.saleOf(v.ID, catalog.ForWeb); !errors.Is(err, c.web) {
			t.Errorf("%s, website: mong %v, có %v", c.name, c.web, err)
		}
	}
}
