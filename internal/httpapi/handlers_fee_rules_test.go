package httpapi

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"
)

const (
	feeManager = "phi-ship@elimaz.test" // fulfillment.settings.manage
	feePath    = "/api/v1/settings/shipping-fee-rules"
	feePick    = "/api/v1/orders/shipping-fee"
)

func feeBody(name string, priority, fee int, extra string) string {
	return fmt.Sprintf(`{"name":%q,"priority":%d,"active":true,"startsOn":"2026-01-01","endsOn":null,"valueFrom":null,"valueTo":null,
		"qtyFrom":null,"qtyTo":null,"weightFrom":null,"weightTo":null,"provinceCodes":[],"wardCodes":[],"fee":%d%s}`, name, priority, fee, extra)
}

func newFeeAPIEnv(t *testing.T) *orderAPIEnv {
	t.Helper()
	e := newOrderAPIEnv(t)
	e.staff.Grant(t, e.shop.Tenant, e.staff.User(t, e.shop.Tenant, feeManager, "active"), []string{"fulfillment.settings.manage"}, "all", "")
	return e
}

// Thêm, sửa, xóa qua HTTP: quyền; ô không nhập trả null; sai luật → 422; version cũ → 409; audit có phí cũ, phí mới.
func TestFeeRulesAPI(t *testing.T) {
	t.Parallel()
	e := newFeeAPIEnv(t)
	do := func(method, path, email, key, body string) *httptest.ResponseRecorder {
		return serveAs(e.srv, e.keys, method, path, email, key, body)
	}
	expect(t, "thiếu quyền", do(http.MethodPost, feePath, orderClerk, "f0", feeBody("A", 5, 30000, "")), http.StatusForbidden, "forbidden")
	r := mustOK(t, "thêm", do(http.MethodPost, feePath, feeManager, "f1", feeBody("Đồng giá", 5, 30000, "")), http.StatusCreated)
	if r["fee"] != float64(30000) || r["startsOn"] != "2026-01-01" || r["version"] != float64(1) {
		t.Fatalf("thêm: %v", r)
	}
	for _, k := range []string{"endsOn", "valueFrom", "qtyTo", "weightFrom"} {
		if v, ok := r[k]; !ok || v != nil {
			t.Errorf("%s phải là null: %v", k, r)
		}
	}
	for i, body := range []string{feeBody("A", 0, 1, ""), feeBody("A", 31, 1, ""), feeBody("A", 5, -1, ""), feeBody(" ", 5, 1, "")} {
		expect(t, body, do(http.MethodPost, feePath, feeManager, fmt.Sprintf("bad%d", i), body), http.StatusUnprocessableEntity, "setting_out_of_range")
	}
	path := fmt.Sprintf("%s/%v", feePath, r["id"])
	b := mustOK(t, "sửa", do(http.MethodPut, path, feeManager, "u1", feeBody("Đồng giá", 5, 20000, `,"version":1`)), http.StatusOK)
	if b["fee"] != float64(20000) || b["version"] != float64(2) {
		t.Fatalf("sửa: %v", b)
	}
	expect(t, "sửa version cũ", do(http.MethodPut, path, feeManager, "u2", feeBody("Đè", 5, 1, `,"version":1`)), http.StatusConflict, "version_conflict")
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'fulfillment.fee_rule.update' AND entity_id = $1
		AND before->>'fee' = '30000' AND after->>'fee' = '20000'`, r["id"]); n != 1 {
		t.Errorf("audit sửa phí: %d dòng", n)
	}
	expect(t, "xóa version cũ", do(http.MethodDelete, path+"?version=1", feeManager, "d1", ""), http.StatusConflict, "version_conflict")
	if rec := do(http.MethodDelete, path+"?version=2", feeManager, "d2", ""); rec.Code != http.StatusNoContent {
		t.Fatalf("xóa: %d %s", rec.Code, rec.Body.String())
	}
	expect(t, "xóa lần hai", do(http.MethodDelete, path+"?version=3", feeManager, "d3", ""), http.StatusNotFound, "not_found")
	list := mustOK(t, "danh sách", do(http.MethodGet, feePath, feeManager, "", ""), http.StatusOK)
	if items, ok := list["items"].([]any); !ok || len(items) != 0 {
		t.Errorf("sau khi xóa: %v", list)
	}
}

// wards kèm tên xã tra từ danh mục, ở cả câu trả lời của thêm và danh sách; mã lạ thì tên là chính mã đó.
func TestFeeRulesAPI_WardNames(t *testing.T) {
	t.Parallel()
	e := newFeeAPIEnv(t)
	e.staff.SeedAdminUnits(t)
	body := strings.Replace(feeBody("Xã", 5, 1, ""), `"wardCodes":[]`, `"wardCodes":["T01001","T99999"]`, 1)
	want := "[map[code:T01001 name:Phường Bến Thử] map[code:T99999 name:T99999]]"
	r := mustOK(t, "thêm", serveAs(e.srv, e.keys, http.MethodPost, feePath, feeManager, "w1", body), http.StatusCreated)
	if got := fmt.Sprint(r["wards"]); got != want {
		t.Errorf("thêm: wards %s", got)
	}
	list := mustOK(t, "danh sách", serveAs(e.srv, e.keys, http.MethodGet, feePath, feeManager, "", ""), http.StatusOK)
	items, _ := list["items"].([]any)
	if len(items) != 1 {
		t.Fatalf("danh sách: %v", list)
	}
	if row, _ := items[0].(map[string]any); fmt.Sprint(row["wards"]) != want {
		t.Errorf("danh sách: %v", row)
	}
}

// Phí gợi ý: người lên đơn gọi được mà không cần quyền cài đặt, không cần Idempotency-Key; món lạ → 422
// variant_not_found; đơn vẫn lưu đúng phí gửi lên dù khác phí gợi ý.
func TestPickShippingFeeAPI(t *testing.T) {
	t.Parallel()
	e := newFeeAPIEnv(t)
	v := e.variant(e.shop.Seller, 100000, 5)
	pick := func(email string, id uuid.UUID, subtotal int) (int, map[string]any) {
		rec := serveAs(e.srv, e.keys, http.MethodPost, feePick, email, "",
			fmt.Sprintf(`{"lines":[%s],"subtotal":%d,"provinceCode":"","wardCode":""}`, line(id, 1), subtotal))
		return rec.Code, decodeJSON(t, rec)
	}
	code, b := pick(orderClerk, v, 100000)
	if id, ok := b["ruleId"]; code != http.StatusOK || !ok || id != nil || b["hasRules"] != false || b["fee"] != float64(0) {
		t.Fatalf("chưa có dòng nào: %d %v", code, b)
	}
	free := strings.Replace(feeBody("Miễn phí từ 500k", 1, 0, ""), `"valueFrom":null`, `"valueFrom":500000`, 1)
	for i, body := range []string{feeBody("Đồng giá", 5, 30000, ""), free} {
		mustOK(t, "thêm dòng phí", serveAs(e.srv, e.keys, http.MethodPost, feePath, feeManager, fmt.Sprintf("p%d", i), body), http.StatusCreated)
	}
	if code, b := pick(orderClerk, v, 499999); code != http.StatusOK || b["ruleName"] != "Đồng giá" || b["fee"] != float64(30000) || b["ruleId"] == nil {
		t.Errorf("499.999đ: %d %v", code, b)
	}
	if code, b := pick(orderClerk, v, 500000); code != http.StatusOK || b["ruleName"] != "Miễn phí từ 500k" || b["fee"] != float64(0) || b["hasRules"] != true {
		t.Errorf("500.000đ: %d %v", code, b)
	}
	if code, b := pick(orderClerk, uuid.New(), 1); code != http.StatusUnprocessableEntity || b["error"] != "variant_not_found" {
		t.Errorf("món lạ: %d %v", code, b)
	}
	if code, b := pick(orderViewer, v, 1); code != http.StatusForbidden {
		t.Errorf("thiếu order.create: %d %v", code, b)
	}
	if o := e.mustCreate("o1", orderBody(12000, line(v, 1))); o["shippingFee"] != float64(12000) || o["grandTotal"] != float64(112000) {
		t.Errorf("đơn phải lưu đúng phí gửi lên: %v", o)
	}
}
