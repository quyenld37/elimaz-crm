package httpapi

import (
	"fmt"
	"net/http"
	"testing"
)

// getOrder gợi ý địa chỉ mặc định của khách khi đơn chưa có địa chỉ (chỉ cho người có customer.detail, order.update), đọc hai lần không đổi đơn; confirm điền thật rồi
// hết gợi ý, audit chỉ có cờ shipToFilled; đơn đã có địa chỉ và danh sách không có gợi ý.
func TestOrderAPI_SuggestedAddress(t *testing.T) {
	t.Parallel()
	e := newOrderConfirmEnv(t)
	v := e.variant(e.shop.Seller, 250000, 9)
	first := e.mustCreate("s0", m2Body("new", fullAddr, 0, m2Line(v, 1, 0)))
	cust := fmt.Sprint(first["customerId"])
	e.staff.ExecSQL(t, e.shop.Tenant, `INSERT INTO customer.customer_addresses
		(tenant_id, customer_id, recipient_name, phone, province_code, ward_code, street, is_default)
		SELECT tenant_id, id, 'Chị Lan', '0901000002', 'T01', 'T01001', '8 Hai Bà Trưng', true
		FROM customer.customers WHERE id = $1`, cust)
	o := e.mustCreate("s1", `{"customerId":"`+cust+`","intent":"new","items":[`+m2Line(v, 1, 0)+`],"shippingFee":0}`)
	path := "/api/v1/orders/" + fmt.Sprint(o["id"])
	for i := range 2 {
		got := mustOK(t, "getOrder", e.get(confirmSale, path), http.StatusOK)
		a, _ := got["suggestedAddress"].(map[string]any)
		if a["line"] != "8 Hai Bà Trưng" || a["wardCode"] != "T01001" ||
			a["wardName"] != "Phường Bến Thử" || a["provinceName"] != "Thành phố Thử Một" || got["addressComplete"] != false ||
			got["version"] != o["version"] {
			t.Errorf("lần đọc %d: %v", i+1, got)
		}
	}
	// Địa chỉ lấy từ hồ sơ khách: người chỉ có order.read, hay chỉ xem được danh sách khách (customer.read), không thấy.
	const listOnly = "xem-ds-khach@elimaz.test"
	e.grantUser(listOnly, "order.read", "order.update", "customer.read")
	for _, who := range []string{orderViewer, listOnly} {
		if got := mustOK(t, "getOrder "+who, e.get(who, path), http.StatusOK); got["suggestedAddress"] != nil {
			t.Errorf("%s không có customer.detail mà thấy địa chỉ của khách: %v", who, got["suggestedAddress"])
		}
	}
	e.mustAction(confirmSale, "s1c", o["id"], "confirm", versionBody(o["version"]))
	got := mustOK(t, "getOrder", e.get(confirmSale, path), http.StatusOK)
	a, _ := got["shipAddress"].(map[string]any)
	if got["suggestedAddress"] != nil || a["line"] != "8 Hai Bà Trưng" || got["status"] != "confirmed" {
		t.Errorf("sau confirm: %v", got)
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'order.confirm' AND entity_id = $1::text
		AND after->>'shipToFilled' = 'true' AND after::text NOT LIKE '%Hai Bà Trưng%'
		AND after::text NOT LIKE '%901000002%'`, o["id"]); n != 1 {
		t.Errorf("audit order.confirm có shipToFilled, không địa chỉ: %d dòng, mong 1", n)
	}
	own := mustOK(t, "getOrder", e.get(confirmSale, "/api/v1/orders/"+fmt.Sprint(first["id"])), http.StatusOK)
	if own["suggestedAddress"] != nil {
		t.Errorf("đơn đã có địa chỉ vẫn có gợi ý: %v", own["suggestedAddress"])
	}
}
