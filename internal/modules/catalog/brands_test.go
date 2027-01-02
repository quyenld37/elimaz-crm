package catalog_test

import (
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/identity"
)

// brandTx chạy fn trong tenant của e với bên ghi, người làm của e; lỗi của fn trả nguyên (transaction lùi).
func (e *catalogEnv) brandTx(fn func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser) error) error {
	e.t.Helper()
	return e.app(func(tx pgx.Tx) error { return fn(tx, e.writer(), e.actor) })
}

func (e *catalogEnv) mustBrand(in catalog.BrandInput) catalog.Brand {
	e.t.Helper()
	var b catalog.Brand
	if err := e.brandTx(func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser) (err error) {
		b, err = w.CreateBrand(e.t.Context(), tx, in, u)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatalf("CreateBrand(%+v): %v", in, err)
	}
	return b
}

// Thương hiệu (việc 15): tạo cắt khoảng trắng; trùng tên hay mã → ErrAlreadyExists, hai cái cùng không mã thì được; dữ liệu
// sai → ErrInvalidInput; sửa đúng version, sai → ErrVersionConflict; còn mẫu gắn → BrandInUseError kèm số mẫu; bỏ gắn rồi
// xóa được.
func TestBrand_WriteAndDelete(t *testing.T) {
	t.Parallel()
	e := newCatalogEnv(t)
	b := e.mustBrand(catalog.BrandInput{Name: "  Elimaz ", Code: "ELZ", Position: 2})
	if b.Name != "Elimaz" || b.Status != catalog.BrandActive || b.Version != 1 {
		t.Fatalf("thương hiệu vừa tạo: %+v", b)
	}
	e.mustBrand(catalog.BrandInput{Name: "Khác"})
	e.mustBrand(catalog.BrandInput{Name: "Khác nữa", Status: catalog.BrandHidden})
	for _, c := range []struct {
		in   catalog.BrandInput
		want error
	}{
		{catalog.BrandInput{Name: "Elimaz"}, catalog.ErrAlreadyExists},
		{catalog.BrandInput{Name: "Mới", Code: "ELZ"}, catalog.ErrAlreadyExists},
		{catalog.BrandInput{Name: " "}, catalog.ErrInvalidInput},
		{catalog.BrandInput{Name: "Mới", Status: "xoa"}, catalog.ErrInvalidInput},
	} {
		if err := e.brandTx(func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser) error {
			_, err := w.CreateBrand(t.Context(), tx, c.in, u)
			return err //nolint:wrapcheck // test
		}); !errors.Is(err, c.want) {
			t.Errorf("CreateBrand(%+v): %v, mong %v", c.in, err, c.want)
		}
	}
	in := dam01(e.seller)
	in.Details.BrandID = &b.ID
	p := e.mustCreate(in)
	update := func(version int64) (out catalog.Brand, err error) {
		err = e.brandTx(func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser) (err error) {
			out, err = w.UpdateBrand(t.Context(), tx, b.ID, version, catalog.BrandInput{Name: "Elimaz VN", Status: catalog.BrandHidden}, u)
			return err //nolint:wrapcheck // test
		})
		return out, err
	}
	if _, err := update(9); !errors.Is(err, catalog.ErrVersionConflict) {
		t.Errorf("version cũ: %v", err)
	}
	if got, err := update(1); err != nil || got.Name != "Elimaz VN" || got.Code != "" || got.Version != 2 || got.ProductCount != 1 {
		t.Errorf("sửa thương hiệu: %+v, %v", got, err)
	}
	del := func() error {
		return e.brandTx(func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser) error {
			return w.DeleteBrand(t.Context(), tx, b.ID, 2, u)
		})
	}
	var inUse *catalog.BrandInUseError
	if err := del(); !errors.As(err, &inUse) || inUse.Products != 1 {
		t.Errorf("xóa khi còn mẫu gắn: %v", err)
	}
	none := uuid.Nil
	if _, err := e.updateProduct(p, catalog.ProductPatch{BrandID: &none}); err != nil {
		t.Fatal(err)
	}
	if err := del(); err != nil {
		t.Errorf("xóa sau khi bỏ gắn: %v", err)
	}
}

// Trường thêm của mẫu (việc 15): tạo kèm rồi đọc lại đúng; sửa tên giữ nguyên; bỏ từng trường được; mã vạch sai dạng, giá sỉ
// âm, thương hiệu không có bị từ chối; trùng mã vạch → ErrBarcodeTaken; thiếu quyền sửa (KeepFields) → bị chặn.
func TestProduct_Details(t *testing.T) {
	t.Parallel()
	e := newCatalogEnv(t)
	b := e.mustBrand(catalog.BrandInput{Name: "Elimaz"})
	in := dam01(e.seller)
	in.Details = catalog.ProductDetails{BrandID: &b.ID, Barcode: " 2000000029245 ", WholesalePrice: ptr(int64(200000))}
	p := e.mustCreate(in)
	got, err := e.get(p.ID)
	if err != nil || got.Details.BrandID == nil || *got.Details.BrandID != b.ID || got.Details.Barcode != "2000000029245" ||
		got.Details.WholesalePrice == nil || *got.Details.WholesalePrice != 200000 || got.CreatedAt.IsZero() {
		t.Fatalf("đọc lại trường thêm: %+v, %v", got.Details, err)
	}
	p, err = e.updateProduct(p, catalog.ProductPatch{Name: ptr("Tên mới")})
	if err != nil || p.Details.Barcode != "2000000029245" || p.Details.BrandID == nil || p.Details.WholesalePrice == nil {
		t.Fatalf("sửa tên phải giữ trường thêm: %+v, %v", p.Details, err)
	}
	other := dam01(e.seller)
	other.Code, other.Variants = "QUAN01", other.Variants[:1]
	other.Variants[0].SKU, other.Variants[0].Barcode = "QUAN01-S", ""
	q := e.mustCreate(other)
	missing := uuid.New()
	for name, c := range map[string]struct {
		patch catalog.ProductPatch
		want  error
	}{
		"trùng mã vạch":         {catalog.ProductPatch{Barcode: ptr("2000000029245")}, catalog.ErrBarcodeTaken},
		"mã vạch sai dạng":      {catalog.ProductPatch{Barcode: ptr("a b")}, catalog.ErrInvalidInput},
		"giá sỉ âm":             {catalog.ProductPatch{WholesalePrice: ptr(int64(-1))}, catalog.ErrInvalidPrice},
		"thương hiệu không có":  {catalog.ProductPatch{BrandID: &missing}, catalog.ErrNotFound},
		"nhà cung cấp không có": {catalog.ProductPatch{SupplierID: &missing}, catalog.ErrNotFound},
		"thiếu quyền sửa":       {catalog.ProductPatch{BrandID: &b.ID, KeepFields: true}, catalog.ErrProductChangeForbidden},
	} {
		if _, err := e.updateProduct(q, c.patch); !errors.Is(err, c.want) {
			t.Errorf("%s: %v, mong %v", name, err, c.want)
		}
	}
	none := uuid.Nil
	p, err = e.updateProduct(p, catalog.ProductPatch{BrandID: &none, Barcode: ptr(""), ClearWholesale: true})
	if err != nil || p.Details != (catalog.ProductDetails{}) {
		t.Errorf("bỏ trường thêm: %+v, %v", p.Details, err)
	}
}
