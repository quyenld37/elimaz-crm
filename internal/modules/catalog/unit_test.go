package catalog_test

import (
	"errors"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/catalog/catalogtest"
)

// Đơn vị tính của mẫu (HD-2, migration 0895): tạo không nhập → "Chiếc"; tạo kèm đơn vị → đọc lại đúng (cắt khoảng trắng);
// sửa tên giữ đơn vị; sửa sang đơn vị khác, bỏ đơn vị (rỗng) được, version tăng 1 mỗi lần; quá 50 ký tự hay có ký tự
// điều khiển → ErrInvalidInput, không đổi gì; mẫu chèn thẳng (catalogtest, nhập tệp) nhận mặc định của cột; view
// variants_v trả đơn vị của mẫu ở cột cuối.
func TestProduct_UnitDefaultAndUpdate(t *testing.T) {
	t.Parallel()
	e := newCatalogEnv(t)
	p := e.mustCreate(dam01(e.seller))
	if p.Unit != catalog.DefaultUnit || catalog.DefaultUnit != "Chiếc" {
		t.Fatalf("mới tạo không nhập đơn vị tính: %q, mong %q", p.Unit, "Chiếc")
	}
	in := dam01(e.seller)
	in.Code, in.Variants = "QUAN01", in.Variants[:1]
	in.Variants[0].SKU = "QUAN01-S"
	in.Unit = ptr("  Bộ ")
	q := e.mustCreate(in)
	if got, err := e.get(q.ID); err != nil || got.Unit != "Bộ" || q.Unit != "Bộ" {
		t.Fatalf("tạo kèm đơn vị tính: %q / %q, %v; mong Bộ", q.Unit, got.Unit, err)
	}
	renamed, err := e.updateProduct(q, catalog.ProductPatch{Name: ptr("Quần mới")})
	if err != nil || renamed.Unit != "Bộ" {
		t.Fatalf("sửa tên phải giữ đơn vị tính: %q, %v", renamed.Unit, err)
	}
	changed, err := e.updateProduct(renamed, catalog.ProductPatch{Unit: ptr("Đôi")})
	if err != nil || changed.Unit != "Đôi" || changed.Version != renamed.Version+1 {
		t.Fatalf("đổi đơn vị tính: %+v, %v", changed, err)
	}
	cleared, err := e.updateProduct(changed, catalog.ProductPatch{Unit: ptr("")})
	if err != nil || cleared.Unit != "" {
		t.Fatalf("bỏ đơn vị tính: %q, %v", cleared.Unit, err)
	}
	for _, bad := range []string{strings.Repeat("a", catalog.MaxUnit+1), "Chiếc\nx", "Bộ\u0000"} {
		if _, err := e.updateProduct(cleared, catalog.ProductPatch{Unit: &bad}); !errors.Is(err, catalog.ErrInvalidInput) {
			t.Errorf("đơn vị tính %q: %v, mong ErrInvalidInput", bad, err)
		}
	}
	if got, err := e.get(q.ID); err != nil || got.Unit != "" || got.Version != cleared.Version {
		t.Fatalf("sau các lần sửa sai: %+v, %v", got, err)
	}
	if _, err := e.updateProduct(cleared, catalog.ProductPatch{Unit: ptr(strings.Repeat("ô", catalog.MaxUnit))}); err != nil {
		t.Errorf("đơn vị tính 50 ký tự: %v", err)
	}
	e.checkUnitInSchema(p)
}

// checkUnitInSchema: mẫu chèn không nhắc cột unit (catalogtest, nhập tệp) nhận mặc định "Chiếc"; view variants_v trả đơn
// vị tính của mẫu p cho từng biến thể.
func (e *catalogEnv) checkUnitInSchema(p catalog.Product) {
	t := e.t
	t.Helper()
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		catalogtest.Product(t, tx, e.tenant, e.seller, "THANG01")
		return nil
	})
	if n := e.count("SELECT count(*) FROM catalog.products WHERE code = 'THANG01' AND unit = 'Chiếc'"); n != 1 {
		t.Errorf("mẫu chèn không nhắc cột unit phải nhận mặc định Chiếc")
	}
	if n := e.count("SELECT count(*) FROM catalog.variants_v WHERE product_id = $1 AND unit = 'Chiếc'", p.ID); n != len(p.Variants) {
		t.Errorf("variants_v trả đơn vị tính của mẫu cho %d biến thể, mong %d", n, len(p.Variants))
	}
}
