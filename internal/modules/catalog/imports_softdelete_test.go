package catalog_test

import (
	"slices"
	"strconv"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/xlsx"
)

// Nhập Excel chạm mẫu đã xóa mềm (Task 588, sau Task 570 S1; ADR-49): báo lỗi rõ "mẫu đã xóa, khôi phục trước",
// không sửa biến thể của mẫu đang ẩn.

// importRow là một dòng tệp nhập mẫu code, SKU sku, màu Đỏ, size, giá price.
func importRow(n int, code, sku, size, price string) xlsx.Row {
	return xlsx.Row{Number: n, Cells: map[string]string{
		"Mã mẫu*": code, "Tên mẫu*": "Đầm lụa xòe", "Mô tả": "Đầm lụa dáng xòe", "Màu*": "Đỏ", "Size*": size,
		"SKU*": sku, "Giá bán*": price, "Giá nhập": "180000",
	}}
}

// rowErrors trả lỗi của bản nhập dạng "dòng:cột:mã".
func rowErrors(imp catalog.Import) []string {
	out := make([]string, 0, len(imp.Errors))
	for _, e := range imp.Errors {
		out = append(out, strconv.Itoa(e.Row)+":"+e.Column+":"+e.Code)
	}
	return out
}

// deletedDam01 tạo DAM01 (6 biến thể, giá 350000) cho người bán của env rồi xóa mềm; trả mẫu lúc xóa.
func (e *importEnv) deletedDam01() catalog.DeletedProduct {
	e.t.Helper()
	p := e.mustCreate(dam01(e.seller))
	d, err := e.deleteProduct(p.ID, p.Version)
	if err != nil {
		e.t.Fatal(err)
	}
	return d
}

// priced trả số biến thể của người bán mang giá price (đếm qua bảng, kể cả mẫu đã xóa).
func (e *importEnv) priced(price int64) int {
	return e.count("SELECT count(*) FROM catalog.variants WHERE seller_id = $1 AND price = $2", e.seller, price)
}

// SKU của mẫu đã xóa: cùng mã mẫu (sửa giá) hay mã mẫu khác → invalid product_deleted, không giá nào đổi; khôi phục
// mẫu rồi tải lại đúng tệp → ready, sửa được.
func TestImport_SKUOfDeletedProduct(t *testing.T) {
	t.Parallel()
	e := newImportEnv(t)
	d := e.deletedDam01()
	body := writeRows(t, importHeader(), []xlsx.Row{
		importRow(2, "DAM01", "DAM01-DO-S", "S", "390000"),
		importRow(3, "VAY09", "DAM01-DO-M", "M", "350000"),
	})
	imp := e.validate(body)
	want := []string{"2:Mã mẫu*:product_deleted", "2:SKU*:product_deleted", "3:SKU*:product_deleted"}
	if imp.Status != catalog.ImportInvalid || !slices.Equal(rowErrors(imp), want) || imp.Plan != nil {
		t.Fatalf("%s %v, mong invalid %v", imp.Status, rowErrors(imp), want)
	}
	if n := e.priced(390000); n != 0 {
		t.Fatalf("%d biến thể đổi giá", n)
	}
	if _, err := e.restoreProduct(d.ID, d.Version); err != nil {
		t.Fatal(err)
	}
	again := e.validate(writeRows(t, importHeader(), []xlsx.Row{importRow(2, "DAM01", "DAM01-DO-S", "S", "390000")}))
	e.mustReady(again)
	if again.Summary.Update != 1 {
		t.Fatalf("sau khôi phục: summary %+v, mong update 1", again.Summary)
	}
}

// Mã mẫu của mẫu đã xóa với SKU mới (mã vẫn giữ chỗ, QĐ-570-1) → báo ngay lúc kiểm, đúng dòng (không để tới lúc áp mới
// failed code_taken).
func TestImport_CodeOfDeletedProduct(t *testing.T) {
	t.Parallel()
	e := newImportEnv(t)
	e.deletedDam01()
	e.expectOneRowError(writeRows(t, importHeader(), []xlsx.Row{importRow(2, "dam01", "DAM01-MOI-S", "S", "350000")}),
		"product_deleted")
}

// Mẫu đã xóa của tenant khác và của người bán khác cùng tenant (cùng mã, cùng SKU) không ảnh hưởng: người bán của env
// tạo DAM01 bình thường.
func TestImport_DeletedProductOtherTenantAndSeller(t *testing.T) {
	t.Parallel()
	e := newImportEnv(t)
	other := e.staff.Tenant(t, "B")
	otherSeller := e.ensureSeller(other)
	otherActor := e.actorOf(other)
	if err := e.otherTenant(other, func(tx pgx.Tx) error {
		return deleteFresh(e, tx, dam01(otherSeller), otherSeller, otherActor)
	}); err != nil {
		t.Fatalf("tenant khác: %v", err)
	}
	if err := e.app(func(tx pgx.Tx) error { return deleteFresh(e, tx, dam01(e.partner), e.partner, e.actor) }); err != nil {
		t.Fatalf("người bán khác: %v", err)
	}
	imp := e.validate(writeRows(t, importHeader(), []xlsx.Row{importRow(2, "DAM01", "DAM01-DO-S", "S", "350000")}))
	e.mustReady(imp)
	if want := (catalog.ImportSummary{Models: 1, Create: 1}); imp.Summary != want {
		t.Fatalf("summary %+v, mong %+v", imp.Summary, want)
	}
}

// deleteFresh tạo mẫu in rồi xóa mềm ngay trong tx.
func deleteFresh(e *importEnv, tx pgx.Tx, in catalog.ProductInput, seller uuid.UUID, actor identity.AuthUser) error {
	p, err := e.writer().CreateProduct(e.t.Context(), tx, in, actor)
	if err != nil {
		return err //nolint:wrapcheck // test
	}
	_, err = e.writer().DeleteProduct(e.t.Context(), tx, seller, p.ID, p.Version, actor)
	return err //nolint:wrapcheck // test
}

// Mẫu bị xóa giữa lúc kiểm (ready, sửa một giá) và lúc áp → failed với lỗi product_deleted ở SKU, không giá nào đổi.
func TestApply_ProductDeletedAfterValidation(t *testing.T) {
	t.Parallel()
	e := newImportEnv(t)
	p := e.mustCreate(dam01(e.seller))
	imp := e.validate(writeRows(t, importHeader(), []xlsx.Row{importRow(2, "DAM01", "DAM01-DO-S", "S", "390000")}))
	e.mustReady(imp)
	if _, err := e.deleteProduct(p.ID, p.Version); err != nil {
		t.Fatal(err)
	}
	got := e.applyExpect(imp, catalog.ImportFailed)
	if !slices.Contains(rowErrors(got), "2:SKU*:product_deleted") {
		t.Fatalf("lỗi %v, mong có 2:SKU*:product_deleted", rowErrors(got))
	}
	if n := e.priced(390000); n != 0 {
		t.Fatalf("%d biến thể đổi giá", n)
	}
}
