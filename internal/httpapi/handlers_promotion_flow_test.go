package httpapi

import (
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"
)

// Trọn luồng của màn Coupon qua HTTP, thân yêu cầu đúng như màn gửi (console/src/screens/ma-giam-gia/formRules.ts):
// tạo đợt tự nhập mã → lên đơn có mã → số lượt tăng → hủy đơn → lượt trả lại → đơn khác dùng lại mã đó, giao xong →
// doanh số → sửa được tên, không sửa được mức giảm → tắt đợt thì đơn mới không dùng được mã.
func TestCouponFlow_ScreenToOrder(t *testing.T) {
	t.Parallel()
	e, v := newCancelAPIEnv(t, 5) // có sẵn mã lẻ SALE10
	m := e.staff.User(t, e.shop.Tenant, couponManager, "active")
	e.staff.Grant(t, e.shop.Tenant, m, rolePerms(t, "manager"), "all", "")
	call := func(method, path, key, body string, status int) map[string]any {
		t.Helper()
		return mustOK(t, method+" "+path, serveAs(e.srv, e.keys, method, path, couponManager, key, body), status)
	}
	day := func(d int) string { return time.Now().UTC().AddDate(0, 0, d).Format(time.RFC3339) }
	b := call(http.MethodPost, "/api/v1/coupon-batches", "b1", `{"name":"Tết","codes":["TET-01","TET-02"],"template":{"name":"Tết",
		"discountKind":"fixed","value":50000,"minSubtotal":0,"maxUses":1,"validFrom":"`+day(-1)+`","validTo":"`+day(5)+`"}}`,
		http.StatusCreated)
	id, _ := b["id"].(string)
	detail := func(name string, used, remaining, revenue float64, locked bool) map[string]any {
		t.Helper()
		d := call(http.MethodGet, programsPath+"/batch/"+id, "", "", http.StatusOK)
		p, _ := d["program"].(map[string]any)
		if p["usedCount"] != used || d["remainingUses"] != remaining || d["revenue"] != revenue || d["lockedAfterUse"] != locked {
			t.Fatalf("%s: %v", name, d)
		}
		return p
	}
	first := func(path string) map[string]any {
		t.Helper()
		items := itemsOf(call(http.MethodGet, path, "", "", http.StatusOK))
		if len(items) == 0 {
			t.Fatalf("%s: rỗng", path)
		}
		return items[0]
	}
	detail("mới tạo", 0, 2, 0, false)

	body := withFields(m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0)), `"couponCode":"TET-01"`)
	o := e.mustCreate("o1", body)
	if o["couponDiscount"] != float64(50000) {
		t.Fatalf("đơn giảm 50.000: %v", o["couponDiscount"])
	}
	detail("đơn đã dùng mã", 1, 1, 0, true)
	code := first("/api/v1/coupons?codeState=used&batchId=" + id)
	if code["code"] != "TET-01" || code["usedOrderCode"] != o["code"] {
		t.Errorf("mã đã sử dụng: %v", code)
	}
	codeID, _ := code["id"].(string)
	uses := "/api/v1/coupons/" + codeID + "/redemptions"
	if u := first(uses); u["orderId"] != o["id"] || u["status"] != "active" {
		t.Errorf("lượt dùng: %v", u)
	}

	if rec := e.cancelOrder(orderCanceller, "x1", o["id"], o["version"], "other", ""); rec.Code != http.StatusOK {
		t.Fatalf("hủy đơn: %d %s", rec.Code, rec.Body.String())
	}
	detail("hủy đơn, trả lại lượt", 0, 2, 0, true)
	if u := first(uses); u["status"] != "released" {
		t.Errorf("lượt đã trả lại: %v", u)
	}

	o2 := e.mustCreate("o2", body)
	o2ID, _ := o2["id"].(string)
	e.deliver(uuid.MustParse(o2ID))
	p := detail("đơn giao xong: 250.000 trừ 50.000", 1, 1, 200000, true)

	version := func(p map[string]any) string { return fmt.Sprint(p["version"]) }
	path := "/api/v1/coupon-batches/" + id
	expect(t, "đổi mức giảm khi đã có người dùng", serveAs(e.srv, e.keys, http.MethodPatch, path, couponManager, "p1",
		`{"version":`+version(p)+`,"value":70000}`), http.StatusConflict, "coupon_locked_after_use")
	call(http.MethodPatch, path, "p2", `{"version":`+version(p)+`,"name":"Tết 2027"}`, http.StatusOK)
	p = detail("đổi tên", 1, 1, 200000, true)
	if p["name"] != "Tết 2027" {
		t.Errorf("tên: %v", p["name"])
	}
	call(http.MethodPatch, path, "p3", `{"version":`+version(p)+`,"status":"disabled"}`, http.StatusOK)
	if c := call(http.MethodGet, programsPath+"/counts", "", "", http.StatusOK); c["all"] != float64(2) ||
		c["disabled"] != float64(1) || c["running"] != float64(1) {
		t.Errorf("số đếm sau khi tắt: %v", c)
	}
	rec := e.post("o3", withFields(m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0)), `"couponCode":"TET-02"`))
	if got := decodeJSON(t, rec); rec.Code != http.StatusUnprocessableEntity || got["reason"] != "disabled" {
		t.Errorf("mã của đợt đã tắt: %d %s", rec.Code, rec.Body.String())
	}
}
