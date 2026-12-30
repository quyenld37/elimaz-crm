package httpapi

import (
	"fmt"
	"net/http"
	"strings"
	"testing"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
)

const editorNoMoney = "sua-don-khong-tien@elimaz.test"

// newPrepaidEnv là orderConfirmEnv có module tiền và một người sửa được đơn mà không có cash.payments.record.
func newPrepaidEnv(t *testing.T) *orderAPIEnv {
	t.Helper()
	e := newOrderConfirmEnv(t)
	e.staff.Grant(t, e.shop.Tenant, e.staff.User(t, e.shop.Tenant, editorNoMoney, "active"), []string{"order.read", "order.update"}, "all", "")
	e.serveCash(testServerDeps(t, e.staff, e.keys, 0))
	return e
}

// serveCash dựng lại máy chủ của môi trường trên d, có thêm module tiền (kèm khóa mã hóa payKeys).
func (e *orderAPIEnv) serveCash(d Deps) {
	d.Cash = cash.New(cash.Deps{DB: e.staff.App, Keys: payKeys(e.t), Queue: queue.NewQueue(), Events: events.NewRegistry()}).Service
	e.srv = NewServer(d)
}

func withPrepaid(body string, deposit, bank int64) string {
	return fmt.Sprintf(`%s,"prepaid":{"deposit":%d,"bankTransfer":%d}}`, strings.TrimSuffix(body, "}"), deposit, bank)
}

// wantPrepaid đòi thân đơn o có tiền trả trước, thu hộ đúng.
func wantPrepaid(t *testing.T, what string, o map[string]any, deposit, bank, cod float64) {
	t.Helper()
	p, _ := o["prepaid"].(map[string]any)
	if p["deposit"] != deposit || p["bankTransfer"] != bank || o["codAmount"] != cod || o["prepaidTotal"] != deposit+bank {
		t.Errorf("%s: prepaid %v, tổng %v, thu hộ %v; muốn %v, %v, %v", what, o["prepaid"], o["prepaidTotal"], o["codAmount"], deposit, bank, cod)
	}
}

// Tạo đơn kèm tiền; người chỉ có quyền tạo đơn cũng ghi được. Gửi lại cùng khóa (cả khi bản ghi chống trùng đã hết hạn) → vẫn một
// phiếu. getOrder trả cùng số.
func TestCreateOrder_PrepaidReplay(t *testing.T) {
	t.Parallel()
	e := newPrepaidEnv(t)
	v := e.variant(e.shop.Seller, 250000, 5)
	body := withPrepaid(m2Body("confirmed", fullAddr, 0, m2Line(v, 2, 0)), 50000, 200000)
	o := e.mustCreate("p1", body)
	wantPrepaid(t, "tạo", o, 50000, 200000, 250000)
	if rec := e.post("p1", body); rec.Code != http.StatusCreated {
		t.Errorf("gửi lại: %d %s", rec.Code, rec.Body.String())
	}
	e.expireKeys()
	rec := e.post("p1", body)
	if rec.Code != http.StatusOK {
		t.Fatalf("gửi lại sau khi khóa hết hạn: %d %s", rec.Code, rec.Body.String())
	}
	wantPrepaid(t, "gửi lại", decodeJSON(t, rec), 50000, 200000, 250000)
	if n := e.count(`SELECT count(*) FROM cash.payments WHERE order_id = $1`, o["id"]); n != 2 {
		t.Errorf("%d phiếu, muốn 2", n)
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'order.prepaid' AND entity_id = $1::text
		AND before->>'bankTransfer' = '0' AND after->>'bankTransfer' = '200000'`, o["id"]); n != 1 {
		t.Errorf("audit order.prepaid: %d", n)
	}
	got := serveAs(e.srv, e.keys, http.MethodGet, fmt.Sprintf("/api/v1/orders/%v", o["id"]), orderViewer, "", "")
	wantPrepaid(t, "getOrder", decodeJSON(t, got), 50000, 200000, 250000)
}

// Tiền vượt tổng đơn → 422, không đơn, không phiếu, không giữ hàng.
func TestCreateOrder_PrepaidRollback(t *testing.T) {
	t.Parallel()
	e := newPrepaidEnv(t)
	v := e.variant(e.shop.Seller, 250000, 5)
	expect(t, "vượt tổng", e.post("p1", withPrepaid(m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0)), 0, 250001)),
		http.StatusUnprocessableEntity, "payment_exceeds_total")
	for _, q := range []string{
		`SELECT count(*) FROM ord.orders`, `SELECT count(*) FROM cash.payments`,
		`SELECT count(*) FROM inventory.stock_reservations`,
	} {
		if n := e.count(q); n != 0 {
			t.Errorf("%s = %d sau khi bị từ chối", q, n)
		}
	}
}

// Sửa đơn: đổi riêng tiền → version tăng; bớt hàng làm tổng nhỏ hơn tiền đã trả → 422, dòng hàng giữ nguyên; bớt hàng kèm bớt
// tiền → qua. Không gửi prepaid → tiền giữ nguyên. Thiếu cash.payments.record: gửi số cũ thì qua, đổi số → 403.
func TestUpdateOrder_TotalBelowPrepaid(t *testing.T) {
	t.Parallel()
	e := newPrepaidEnv(t)
	v := e.variant(e.shop.Seller, 250000, 5)
	o := e.mustCreate("p1", withPrepaid(m2Body("confirmed", fullAddr, 0, m2Line(v, 2, 0)), 0, 200000))
	id, item := o["id"], firstItemID(t, o)
	edit := func(email, key, rest string) map[string]any {
		t.Helper()
		rec := e.patchOrder(email, key, id, fmt.Sprintf(`{"version":%v,%s}`, o["version"], rest))
		if rec.Code != http.StatusOK {
			t.Fatalf("%s: %d %s", key, rec.Code, rec.Body.String())
		}
		return decodeJSON(t, rec)
	}
	one := fmt.Sprintf(`"lines":[{"itemId":"%v","variantId":"%s","qty":1}]`, item, v)
	ver := o["version"]
	o = edit(confirmSale, "k1", `"prepaid":{"deposit":0,"bankTransfer":300000}`)
	wantPrepaid(t, "đổi riêng tiền", o, 0, 300000, 200000)
	if o["version"] == ver {
		t.Error("đổi tiền mà version không tăng")
	}
	expect(t, "bớt hàng dưới tiền đã trả", e.patchOrder(confirmSale, "k2", id,
		fmt.Sprintf(`{"version":%v,%s,"prepaid":{"deposit":0,"bankTransfer":300000}}`, o["version"], one)),
		http.StatusUnprocessableEntity, "payment_exceeds_total")
	if n := e.count(`SELECT quantity FROM ord.order_items WHERE order_id = $1`, id); n != 2 {
		t.Errorf("còn %d cái, muốn 2 (lùi cả lần sửa)", n)
	}
	expect(t, "không có quyền ghi tiền", e.patchOrder(editorNoMoney, "k3", id,
		fmt.Sprintf(`{"version":%v,"prepaid":{"deposit":0,"bankTransfer":1}}`, o["version"])), http.StatusForbidden, "forbidden")
	o = edit(editorNoMoney, "k4", `"carrierNote":"gọi trước","prepaid":{"deposit":0,"bankTransfer":300000}`)
	wantPrepaid(t, "gửi số cũ", o, 0, 300000, 200000)
	o = edit(confirmSale, "k5", one+`,"prepaid":{"deposit":0,"bankTransfer":150000}`)
	wantPrepaid(t, "bớt hàng, bớt tiền", o, 0, 150000, 100000)
	o = edit(confirmSale, "k6", `"carrierNote":"không gửi tiền"`)
	wantPrepaid(t, "không gửi prepaid", o, 0, 150000, 100000)
}
