package httpapi

import (
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"
)

const (
	einvProductManager = "san-pham-hoa-don@elimaz.test"
	einvNamesPath      = "/api/v1/invoice/names"
	einvVariantsPath   = "/api/v1/invoice/variants"
)

// einvProductsEnv: máy chủ thử có mẫu DAM01 (ba màu, size), một người có invoice.product.manage; Quản lý sản phẩm
// (catalogManager) không có quyền đó.
type einvProductsEnv struct {
	*catalogAPIEnv
	product  map[string]any
	variants []string
	n        int
}

func newEinvProductsEnv(t *testing.T) *einvProductsEnv {
	t.Helper()
	e := &einvProductsEnv{catalogAPIEnv: newCatalogAPIEnv(t)}
	e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, einvProductManager, "active"), []string{"invoice.product.manage"}, "all", "")
	e.product = e.createDam01()
	for _, v := range e.product["variants"].([]any) { //nolint:forcetypeassert // test
		e.variants = append(e.variants, v.(map[string]any)["id"].(string)) //nolint:forcetypeassert // test
	}
	return e
}

// call gửi yêu cầu bằng người có invoice.product.manage, lệnh ghi mỗi lần một khóa chống trùng mới.
func (e *einvProductsEnv) call(method, path, body string) (int, map[string]any) {
	e.t.Helper()
	key := ""
	if method != http.MethodGet {
		e.n++
		key = fmt.Sprintf("invoice-products-%d", e.n)
	}
	rec := e.do(method, path, einvProductManager, key, body)
	return rec.Code, decodeJSON(e.t, rec)
}

// want gọi như call và dừng test khi mã HTTP hay mã lỗi khác mong đợi (code rỗng: không kiểm mã lỗi).
func (e *einvProductsEnv) want(what, method, path, body string, status int, code string) map[string]any {
	e.t.Helper()
	got, m := e.call(method, path, body)
	if got != status || (code != "" && m["error"] != code) {
		e.t.Fatalf("%s: %d %v, mong %d %s", what, got, m, status, code)
	}
	return m
}

func (e *einvProductsEnv) matchPath(variant string) string {
	return einvVariantsPath + "/" + variant + "/name"
}

// Tên xuất hóa đơn, ghép sản phẩm và đơn vị tính qua HTTP (HD-2): bảy route đều cần invoice.product.manage; mã lỗi
// invoice_name_taken, invoice_name_inactive, not_found, version_conflict, setting_out_of_range; tắt tên trả số đã gỡ;
// mỗi lệnh ghi một dòng audit.
func TestInvoiceProducts_HTTP(t *testing.T) {
	t.Parallel()
	e := newEinvProductsEnv(t)
	e.forbiddenWithoutPermission()
	e.productUnit()
	name := e.namesCreateAndRefuse()
	e.matchAndList(name)
	e.disableAndRefuse(name)
	e.unmatchAndAudit(name)
}

// forbiddenWithoutPermission: người chỉ có quyền sản phẩm nhận 403 ở cả bảy route.
func (e *einvProductsEnv) forbiddenWithoutPermission() {
	e.t.Helper()
	id := uuid.NewString()
	for i, c := range []struct{ method, path, body string }{
		{http.MethodGet, einvNamesPath, ""},
		{http.MethodPost, einvNamesPath, `{"name":"Áo"}`},
		{http.MethodPatch, einvNamesPath + "/" + id, `{"version":1,"active":false}`},
		{http.MethodGet, einvVariantsPath, ""},
		{http.MethodGet, einvVariantsPath + "/counts", ""},
		{http.MethodPut, e.matchPath(e.variants[0]), `{"nameId":"` + id + `"}`},
		{http.MethodPost, einvVariantsPath + "/unmatch", `{"variantIds":["` + id + `"]}`},
	} {
		key := ""
		if c.method != http.MethodGet {
			key = fmt.Sprintf("khong-quyen-%d", i)
		}
		if rec := e.do(c.method, c.path, catalogManager, key, c.body); rec.Code != http.StatusForbidden {
			e.t.Fatalf("%s %s không quyền: %d %s", c.method, c.path, rec.Code, rec.Body.String())
		}
	}
}

// productUnit: mẫu mới có đơn vị tính "Chiếc"; sửa sang "Bộ" bằng PATCH sản phẩm; quá 50 ký tự bị hợp đồng chặn.
func (e *einvProductsEnv) productUnit() {
	e.t.Helper()
	if e.product["unit"] != "Chiếc" {
		e.t.Fatalf("mẫu mới: unit %v, mong Chiếc", e.product["unit"])
	}
	path := "/api/v1/catalog/products/" + e.product["id"].(string) //nolint:forcetypeassert // test
	rec := e.do(http.MethodPatch, path, catalogManager, "unit-1", `{"version":1,"unit":" Bộ "}`)
	if p := decodeJSON(e.t, rec); rec.Code != http.StatusOK || p["unit"] != "Bộ" {
		e.t.Fatalf("sửa đơn vị tính: %d %v", rec.Code, p)
	}
	if p := decodeJSON(e.t, e.do(http.MethodGet, path, catalogManager, "", "")); p["unit"] != "Bộ" {
		e.t.Fatalf("đọc lại đơn vị tính: %v", p["unit"])
	}
	long := fmt.Sprintf(`{"version":2,"unit":%q}`, strings.Repeat("a", 51))
	expect(e.t, "đơn vị tính 51 ký tự", e.do(http.MethodPatch, path, catalogManager, "unit-2", long), http.StatusBadRequest, "")
}

// namesCreateAndRefuse: thêm tên, tên trùng (khác hoa thường, dấu) → 409, tên rỗng → 422 kèm field; trả mã tên vừa thêm.
func (e *einvProductsEnv) namesCreateAndRefuse() string {
	e.t.Helper()
	made := e.want("thêm tên", http.MethodPost, einvNamesPath, `{"name":"Áo sơ mi nữ"}`, http.StatusCreated, "")
	if made["name"] != "Áo sơ mi nữ" || made["active"] != true || made["matchedCount"] != float64(0) || made["version"] != float64(1) {
		e.t.Fatalf("tên vừa thêm: %v", made)
	}
	e.want("tên trùng", http.MethodPost, einvNamesPath, `{"name":"ÁO  SƠ MI NỮ"}`, http.StatusConflict, "invoice_name_taken")
	bad := e.want("tên rỗng", http.MethodPost, einvNamesPath, `{"name":"   "}`, http.StatusUnprocessableEntity, "setting_out_of_range")
	if bad["field"] != "name" {
		e.t.Fatalf("tên rỗng: field %v, mong name", bad["field"])
	}
	list := e.want("danh sách tên", http.MethodGet, einvNamesPath+"?q=s%C6%A1+mi", "", http.StatusOK, "")
	if items := list["items"].([]any); len(items) != 1 || list["nextCursor"] != nil { //nolint:forcetypeassert // test
		e.t.Fatalf("danh sách tên: %v", list)
	}
	return made["id"].(string) //nolint:forcetypeassert // test
}

// matchAndList: ghép một sản phẩm; danh sách, tab chưa ghép và số đếm đổi theo; dòng có đơn vị tính, tên đang ghép.
func (e *einvProductsEnv) matchAndList(name string) {
	e.t.Helper()
	body := `{"nameId":"` + name + `"}`
	got := e.want("ghép", http.MethodPut, e.matchPath(e.variants[0]), body, http.StatusOK, "")
	if got["variantId"] != e.variants[0] || got["nameId"] != name {
		e.t.Fatalf("ghép: %v", got)
	}
	e.want("ghép sản phẩm không có", http.MethodPut, e.matchPath(uuid.NewString()), body, http.StatusNotFound, "not_found")
	e.want("ghép tên không có", http.MethodPut, e.matchPath(e.variants[1]), `{"nameId":"`+uuid.NewString()+`"}`,
		http.StatusNotFound, "not_found")
	counts := e.want("đếm", http.MethodGet, einvVariantsPath+"/counts", "", http.StatusOK, "")
	if counts["all"] != float64(3) || counts["unmatched"] != float64(2) {
		e.t.Fatalf("đếm sau khi ghép: %v", counts)
	}
	un := e.want("tab chưa ghép", http.MethodGet, einvVariantsPath+"?tab=unmatched", "", http.StatusOK, "")
	if items := un["items"].([]any); len(items) != 2 { //nolint:forcetypeassert // test
		e.t.Fatalf("tab chưa ghép: %v", un)
	}
	matched := e.want("lọc theo tên", http.MethodGet, einvVariantsPath+"?nameId="+name, "", http.StatusOK, "")
	items := matched["items"].([]any) //nolint:forcetypeassert // test
	if len(items) != 1 {
		e.t.Fatalf("lọc theo tên: %v", matched)
	}
	row := items[0].(map[string]any) //nolint:forcetypeassert // test
	if row["variantId"] != e.variants[0] || row["unit"] != "Bộ" || row["invoiceName"] != "Áo sơ mi nữ" || row["invoiceNameId"] != name ||
		row["productCode"] != "DAM01" || row["price"] != float64(350000) {
		e.t.Fatalf("dòng đã ghép: %v", row)
	}
	page := e.want("trang 2 dòng", http.MethodGet, einvVariantsPath+"?limit=2", "", http.StatusOK, "")
	if n := len(page["items"].([]any)); n != 2 || page["nextCursor"] == nil { //nolint:forcetypeassert // test
		e.t.Fatalf("trang 2 dòng: %d dòng, nextCursor %v", n, page["nextCursor"])
	}
}

// disableAndRefuse: tắt tên trả số đã gỡ; version cũ → 409; ghép vào tên đã tắt → 409 invoice_name_inactive.
func (e *einvProductsEnv) disableAndRefuse(name string) {
	e.t.Helper()
	path := einvNamesPath + "/" + name
	off := e.want("tắt tên", http.MethodPatch, path, `{"version":1,"active":false}`, http.StatusOK, "")
	after := off["name"].(map[string]any) //nolint:forcetypeassert // test
	if off["unmatched"] != float64(1) || after["active"] != false || after["matchedCount"] != float64(0) || after["version"] != float64(2) {
		e.t.Fatalf("tắt tên: %v", off)
	}
	e.want("version cũ", http.MethodPatch, path, `{"version":1,"name":"Áo khác"}`, http.StatusConflict, "version_conflict")
	e.want("tên không có", http.MethodPatch, einvNamesPath+"/"+uuid.NewString(), `{"version":1,"active":true}`,
		http.StatusNotFound, "not_found")
	e.want("ghép tên đã tắt", http.MethodPut, e.matchPath(e.variants[1]), `{"nameId":"`+name+`"}`,
		http.StatusConflict, "invoice_name_inactive")
	if counts := e.want("đếm", http.MethodGet, einvVariantsPath+"/counts", "", http.StatusOK, ""); counts["unmatched"] != float64(3) {
		e.t.Fatalf("đếm sau khi tắt tên: %v", counts)
	}
}

// unmatchAndAudit: bật lại, ghép hai sản phẩm rồi hủy ghép một lượt; quá 200 mã bị hợp đồng chặn; audit đủ từng lệnh ghi.
func (e *einvProductsEnv) unmatchAndAudit(name string) {
	e.t.Helper()
	e.want("bật lại", http.MethodPatch, einvNamesPath+"/"+name, `{"version":2,"active":true}`, http.StatusOK, "")
	for _, v := range e.variants[:2] {
		e.want("ghép lại", http.MethodPut, e.matchPath(v), `{"nameId":"`+name+`"}`, http.StatusOK, "")
	}
	ids := `"` + strings.Join(e.variants, `","`) + `"`
	if got := e.want("hủy ghép", http.MethodPost, einvVariantsPath+"/unmatch", `{"variantIds":[`+ids+`]}`, http.StatusOK, ""); got["unmatched"] != float64(2) {
		e.t.Fatalf("hủy ghép: %v", got)
	}
	many := strings.TrimSuffix(strings.Repeat(`"`+uuid.NewString()+`",`, 201), ",")
	e.want("hủy ghép 201 mã", http.MethodPost, einvVariantsPath+"/unmatch", `{"variantIds":[`+many+`]}`, http.StatusBadRequest, "")
	for action, n := range map[string]int{
		"invoice.name.create": 1, "invoice.name.update": 2, "invoice.variant.match": 3, "invoice.variant.unmatch": 1,
	} {
		if got := e.staff.CountIn(e.t, e.tenant, `SELECT count(*) FROM identity.audit_logs WHERE action = $1`, action); got != n {
			e.t.Errorf("audit %s: %d dòng, mong %d", action, got, n)
		}
	}
}
