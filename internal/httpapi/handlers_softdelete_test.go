package httpapi

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/adapters/cfaccess/cfaccesstest"
	"elimaz.com.vn/crm/internal/platform/files/filestest"
	"elimaz.com.vn/crm/internal/testkit"
)

// Xóa mềm 30 ngày qua API (Task 570 / S1, HV23; ADR-49): quyền, tenant khác, "Đã xóa", khôi phục, mã lỗi mới.

const (
	sdManager = "xoa-mem@elimaz.test"     // catalog, khách, nhà cung cấp: đọc và sửa
	sdReader  = "xem-xoa-mem@elimaz.test" // chỉ đọc
	sdOtherB  = "xoa-mem-b@elimaz.test"   // tenant B, đủ quyền
)

// newSoftDeleteAPIEnv dựng máy chủ thử (dùng lại customerAPIEnv: send có khóa chống trùng mới mỗi lệnh ghi) với tenant A
// có người bán, kho MAIN; sdManager, sdReader ở A, sdOtherB ở B. wh là kho MAIN của A.
func newSoftDeleteAPIEnv(t *testing.T) (e *customerAPIEnv, wh uuid.UUID) {
	t.Helper()
	e = &customerAPIEnv{t: t, staff: testkit.OpenStaff(t), keys: cfaccesstest.AccessKeyServer(t)}
	e.tenant, e.other = e.staff.Tenant(t, "A"), e.staff.Tenant(t, "B")
	_, wh = seedSellerWarehouse(t, e.staff, e.tenant)
	seedSellerWarehouse(t, e.staff, e.other)
	all := []string{
		"catalog.read", "catalog.manage", "customer.detail", "customer.create", "customer.write", "customer.delete", "inventory.read",
		"inventory.suppliers.manage", "inventory.documents.create",
	}
	e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, sdManager, "active"), all, "all", "")
	e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, sdReader, "active"), []string{"catalog.read", "customer.detail", "inventory.read"}, "all", "")
	e.staff.Grant(t, e.other, e.staff.User(t, e.other, sdOtherB, "active"), all, "all", "")
	e.serve()
	return e, wh
}

func sdVersion(v any) string { return fmt.Sprintf(`{"version":%v}`, v) }

func idsOf(t *testing.T, items []any) []string {
	t.Helper()
	out := make([]string, 0, len(items))
	for _, it := range items {
		out = append(out, it.(map[string]any)["id"].(string)) //nolint:forcetypeassert // test
	}
	return out
}

func TestSoftDeleteAPI_Product(t *testing.T) {
	t.Parallel()
	e, _ := newSoftDeleteAPIEnv(t)
	p := mustOK(t, "createProduct", e.send(http.MethodPost, "/api/v1/catalog/products", sdManager,
		`{"code":"xm01","name":"Áo xóa mềm","variants":[{"sku":"XM01-S","color":"Đỏ","size":"S","price":100000}]}`), http.StatusCreated)
	id := p["id"].(string) //nolint:forcetypeassert // test
	path := "/api/v1/catalog/products/" + id

	expect(t, "thiếu catalog.manage", e.send(http.MethodPost, path+"/delete", sdReader, sdVersion(p["version"])), http.StatusForbidden, "forbidden")
	expect(t, "tenant khác", e.send(http.MethodPost, path+"/delete", sdOtherB, sdVersion(p["version"])), http.StatusNotFound, "not_found")
	expect(t, "version cũ", e.send(http.MethodPost, path+"/delete", sdManager, `{"version":99}`), http.StatusConflict, "version_conflict")
	d := mustOK(t, "deleteProduct", e.send(http.MethodPost, path+"/delete", sdManager, sdVersion(p["version"])), http.StatusOK)
	if d["id"] != id || d["code"] != "XM01" || d["name"] != "Áo xóa mềm" || d["restoreUntil"] == nil {
		t.Fatalf("mẫu đã xóa: %v", d)
	}
	expect(t, "đọc mẫu đã xóa", e.send(http.MethodGet, path, sdManager, ""), http.StatusNotFound, "not_found")
	if got := idsOf(t, mustOKArray(t, "listDeletedProducts", e.send(http.MethodGet, "/api/v1/catalog/deleted-products", sdReader, ""))); len(got) != 1 || got[0] != id {
		t.Fatalf("Đã xóa: %v", got)
	}
	if got := mustOKArray(t, "Đã xóa tenant B", e.send(http.MethodGet, "/api/v1/catalog/deleted-products", sdOtherB, "")); len(got) != 0 {
		t.Fatalf("tenant B thấy Đã xóa: %v", got)
	}
	expect(t, "tạo trùng mã của mẫu đã xóa", e.send(http.MethodPost, "/api/v1/catalog/products", sdManager,
		`{"code":"XM01","name":"Khác","variants":[{"sku":"XM01-M","color":"Đỏ","size":"M","price":1}]}`), http.StatusConflict, "product_code_deleted")
	expect(t, "tenant khác khôi phục", e.send(http.MethodPost, path+"/restore", sdOtherB, sdVersion(d["version"])), http.StatusNotFound, "not_found")
	r := mustOK(t, "restoreProduct", e.send(http.MethodPost, path+"/restore", sdManager, sdVersion(d["version"])), http.StatusOK)
	if r["id"] != id || r["code"] != "XM01" {
		t.Fatalf("mẫu khôi phục: %v", r)
	}
	mustOK(t, "đọc mẫu đã khôi phục", e.send(http.MethodGet, path, sdManager, ""), http.StatusOK)

	// Quá 30 ngày → 410 restore_expired.
	d = mustOK(t, "xóa lại", e.send(http.MethodPost, path+"/delete", sdManager, sdVersion(r["version"])), http.StatusOK)
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), "UPDATE catalog.products SET deleted_at = now() - interval '31 days' WHERE id = $1", id)
		return err //nolint:wrapcheck // test
	})
	expect(t, "quá hạn", e.send(http.MethodPost, path+"/restore", sdManager, sdVersion(d["version"])), http.StatusGone, "restore_expired")
}

// "Đã xóa" của mẫu trả ảnh bìa như listProducts: ảnh đang hiện đứng đầu; ảnh mất → lost; không ảnh → vắng cover.
func TestSoftDeleteAPI_DeletedProductCover(t *testing.T) {
	t.Parallel()
	e, _ := newSoftDeleteAPIEnv(t)
	create := func(code string) map[string]any {
		return mustOK(t, "createProduct", e.send(http.MethodPost, "/api/v1/catalog/products", sdManager, fmt.Sprintf(
			`{"code":%q,"name":"Áo %s","variants":[{"sku":"%s-S","color":"Đỏ","size":"S","price":1}]}`, code, code, code)),
			http.StatusCreated)
	}
	withImages, lost, bare := create("AB01"), create("AB02"), create("AB03")
	var cover uuid.UUID
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		insert := func(product any, file uuid.UUID, position int, deleted bool) (id uuid.UUID, err error) {
			err = tx.QueryRow(t.Context(), `INSERT INTO catalog.product_images (tenant_id, product_id, file_id, position, deleted_at)
				VALUES ($1, $2, $3, $4, CASE WHEN $5 THEN now() END) RETURNING id`, e.tenant, product, file, position, deleted).Scan(&id)
			return id, err //nolint:wrapcheck // test
		}
		image := func() uuid.UUID { return filestest.Image(t, tx, e.tenant, "product_image") }
		// Chèn ngược thứ tự hiện; ảnh đã xóa đứng đầu không được làm ảnh bìa.
		if _, err := insert(withImages["id"], image(), 3, false); err != nil {
			return err
		}
		var err error
		if cover, err = insert(withImages["id"], image(), 2, false); err != nil {
			return err
		}
		if _, err = insert(withImages["id"], image(), 1, true); err != nil {
			return err
		}
		_, err = insert(lost["id"], filestest.Uploaded(t, tx, e.tenant, "product_image"), 1, false)
		return err
	})
	for _, p := range []map[string]any{withImages, lost, bare} {
		mustOK(t, "deleteProduct", e.send(http.MethodPost, "/api/v1/catalog/products/"+p["id"].(string)+"/delete", sdManager, //nolint:forcetypeassert // test
			sdVersion(p["version"])), http.StatusOK)
	}

	covers := map[any]map[string]any{}
	for _, it := range mustOKArray(t, "listDeletedProducts", e.send(http.MethodGet, "/api/v1/catalog/deleted-products", sdReader, "")) {
		row := it.(map[string]any) //nolint:forcetypeassert // test
		c, _ := row["cover"].(map[string]any)
		covers[row["id"]] = c
	}
	if len(covers) != 3 {
		t.Fatalf("Đã xóa: %v", covers)
	}
	if c := covers[withImages["id"]]; c == nil || c["imageId"] != cover.String() || c["status"] != "ready" || c["variants"] == nil {
		t.Errorf("ảnh bìa: %v, muốn %s ready", c, cover)
	}
	if c := covers[lost["id"]]; c == nil || c["status"] != "lost" {
		t.Errorf("ảnh mất: %v, muốn lost", c)
	}
	if c := covers[bare["id"]]; c != nil {
		t.Errorf("mẫu không ảnh có cover: %v", c)
	}
	if got := mustOKArray(t, "Đã xóa tenant B", e.send(http.MethodGet, "/api/v1/catalog/deleted-products", sdOtherB, "")); len(got) != 0 {
		t.Errorf("tenant B thấy Đã xóa: %v", got)
	}
}

func TestSoftDeleteAPI_Customer(t *testing.T) {
	t.Parallel()
	e, _ := newSoftDeleteAPIEnv(t)
	c := mustOK(t, "createCustomer", e.send(http.MethodPost, "/api/v1/customers", sdManager,
		`{"fullName":"Khách xóa mềm","phone":"0912345678"}`), http.StatusCreated)
	id := c["id"].(string) //nolint:forcetypeassert // test
	path := "/api/v1/customers/" + id

	expect(t, "thiếu customer.delete", e.send(http.MethodPost, path+"/delete", sdReader, sdVersion(c["version"])), http.StatusForbidden, "forbidden")
	expect(t, "tenant khác", e.send(http.MethodPost, path+"/delete", sdOtherB, sdVersion(c["version"])), http.StatusNotFound, "not_found")
	d := mustOK(t, "deleteCustomer", e.send(http.MethodPost, path+"/delete", sdManager, sdVersion(c["version"])), http.StatusOK)
	if d["id"] != id || d["code"] != c["code"] || d["name"] != "Khách xóa mềm" {
		t.Fatalf("khách đã xóa: %v", d)
	}
	if g := mustOK(t, "getCustomer", e.send(http.MethodGet, path, sdReader, ""), http.StatusOK); g["deletedAt"] == nil {
		t.Fatalf("hồ sơ đã xóa thiếu deletedAt: %v", g)
	}
	expect(t, "sửa khách đã xóa", e.send(http.MethodPatch, path, sdManager, `{"version":2,"fullName":"X"}`), http.StatusNotFound, "not_found")
	if got := idsOf(t, mustOKArray(t, "listDeletedCustomers", e.send(http.MethodGet, "/api/v1/deleted-customers", sdManager, ""))); len(got) != 1 || got[0] != id {
		t.Fatalf("Đã xóa: %v", got)
	}
	if got := mustOKArray(t, "Đã xóa tenant B", e.send(http.MethodGet, "/api/v1/deleted-customers", sdOtherB, "")); len(got) != 0 {
		t.Fatalf("tenant B thấy Đã xóa: %v", got)
	}
	// SĐT đã nhả: tạo khách mới cùng số được; khôi phục lúc đó → 409 identity_taken kèm ownerId.
	other := mustOK(t, "khách mới cùng SĐT", e.send(http.MethodPost, "/api/v1/customers", sdManager,
		`{"fullName":"Khách mới","phone":"0912345678"}`), http.StatusCreated)
	rec := e.send(http.MethodPost, path+"/restore", sdManager, sdVersion(d["version"]))
	if body := decodeJSON(t, rec); rec.Code != http.StatusConflict || body["error"] != "identity_taken" || body["ownerId"] != other["id"] {
		t.Fatalf("khôi phục trùng SĐT: %d %v, muốn 409 identity_taken ownerId %v", rec.Code, body, other["id"])
	}
	mustOK(t, "xóa khách mới", e.send(http.MethodPost, "/api/v1/customers/"+other["id"].(string)+"/delete", sdManager, //nolint:forcetypeassert // test
		sdVersion(other["version"])), http.StatusOK)
	r := mustOK(t, "restoreCustomer", e.send(http.MethodPost, path+"/restore", sdManager, sdVersion(d["version"])), http.StatusOK)
	if r["id"] != id || r["deletedAt"] != nil || len(r["identities"].([]any)) != 1 { //nolint:forcetypeassert // test
		t.Fatalf("khôi phục: %v", r)
	}
}

func TestSoftDeleteAPI_Supplier(t *testing.T) {
	t.Parallel()
	e, wh := newSoftDeleteAPIEnv(t)
	s := mustOK(t, "createSupplier", e.send(http.MethodPost, "/api/v1/inventory/suppliers", sdManager, `{"name":"Xưởng Xóa"}`), http.StatusCreated)
	id := s["id"].(string) //nolint:forcetypeassert // test
	path := "/api/v1/inventory/suppliers/" + id

	expect(t, "thiếu quyền", e.send(http.MethodPost, path+"/delete", sdReader, sdVersion(s["version"])), http.StatusForbidden, "forbidden")
	expect(t, "tenant khác", e.send(http.MethodPost, path+"/delete", sdOtherB, sdVersion(s["version"])), http.StatusNotFound, "not_found")
	d := mustOK(t, "deleteSupplier", e.send(http.MethodPost, path+"/delete", sdManager, sdVersion(s["version"])), http.StatusOK)
	if d["id"] != id || d["name"] != "Xưởng Xóa" || d["code"] != nil {
		t.Fatalf("nhà cung cấp đã xóa: %v", d)
	}
	if got := mustOKArray(t, "listSuppliers", e.send(http.MethodGet, "/api/v1/inventory/suppliers?includeArchived=true", sdReader, "")); len(got) != 0 {
		t.Fatalf("danh sách còn nhà cung cấp đã xóa: %v", got)
	}
	if got := idsOf(t, mustOKArray(t, "listDeletedSuppliers", e.send(http.MethodGet, "/api/v1/inventory/deleted-suppliers", sdReader, ""))); len(got) != 1 || got[0] != id {
		t.Fatalf("Đã xóa: %v", got)
	}
	if got := mustOKArray(t, "Đã xóa tenant B", e.send(http.MethodGet, "/api/v1/inventory/deleted-suppliers", sdOtherB, "")); len(got) != 0 {
		t.Fatalf("tenant B thấy Đã xóa: %v", got)
	}
	// Tên dùng lại được; khôi phục lúc tên đang có người dùng → 409 supplier_name_taken.
	mustOK(t, "tạo trùng tên", e.send(http.MethodPost, "/api/v1/inventory/suppliers", sdManager, `{"name":"Xưởng Xóa"}`), http.StatusCreated)
	expect(t, "khôi phục trùng tên", e.send(http.MethodPost, path+"/restore", sdManager, sdVersion(d["version"])), http.StatusConflict, "supplier_name_taken")
	other := mustOK(t, "nhà cung cấp B", e.send(http.MethodPost, "/api/v1/inventory/suppliers", sdManager, `{"name":"Xưởng Dùng"}`), http.StatusCreated)
	mustOK(t, "phiếu nháp", e.send(http.MethodPost, "/api/v1/inventory/documents", sdManager,
		fmt.Sprintf(`{"warehouseId":%q,"kind":"import","supplierId":%q}`, wh, other["id"])), http.StatusCreated)
	expect(t, "còn phiếu nháp", e.send(http.MethodPost, "/api/v1/inventory/suppliers/"+other["id"].(string)+"/delete", sdManager, //nolint:forcetypeassert // test
		sdVersion(other["version"])), http.StatusConflict, "supplier_in_use")
}
