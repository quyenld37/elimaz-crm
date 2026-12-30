package httpapi

import (
	"fmt"
	"net/http"
	"strings"
	"testing"

	"elimaz.com.vn/crm/internal/modules/cash"
)

// Link thanh toán qua HTTP: tạo, đọc lại ở getOrder, sửa đơn đổi tiền thì hủy, hủy bằng tay. Token chỉ có trong câu trả lời: không
// ở khóa chống trùng, audit.
func TestPaymentLinkAPI(t *testing.T) {
	t.Parallel()
	e := newPrepaidEnv(t)
	v := e.variant(e.shop.Seller, 250000, 5)
	o := e.mustCreate("pl0", m2Body("confirmed", fullAddr, 0, m2Line(v, 2, 0)))
	id := o["id"]
	expect(t, "chưa bật", e.orderAction(confirmSale, "pl1", id, "payment-link", ""), http.StatusConflict, "payment_link_disabled")
	e.bankOn()
	expect(t, "không có order.update", e.orderAction(orderViewer, "pl2", id, "payment-link", ""), http.StatusForbidden, "forbidden")

	l := mustOK(t, "tạo link", e.orderAction(confirmSale, "pl1", id, "payment-link", ""), http.StatusOK)
	url := fmt.Sprint(l["linkUrl"])
	_, token, ok := strings.Cut(url, "https://elimaz.com.vn/thanh-toan/")
	a, _ := l["attempt"].(map[string]any)
	if !ok || len(token) != 32 || a["origin"] != "order_link" || a["amount"] != float64(500000) || a["status"] != cash.AttemptPending {
		t.Fatalf("link: %v", l)
	}
	expect(t, "gửi lại cùng khóa", e.orderAction(confirmSale, "pl1", id, "payment-link", ""), http.StatusConflict, "already_processed")
	if again := mustOK(t, "bấm lại", e.orderAction(confirmSale, "pl3", id, "payment-link", ""), http.StatusOK); again["linkUrl"] != url {
		t.Error("link còn hạn mà ra link khác")
	}
	if got := wantAttempt(t, "getOrder", e.orderBody(id), 500000, cash.AttemptPending); got["linkUrl"] != url {
		t.Errorf("getOrder không có link: %v", got)
	}
	rec := e.patchOrder(confirmSale, "pl4", id, fmt.Sprintf(`{"version":%v,"carrierNote":"gọi trước"}`, o["version"]))
	if rec.Code != http.StatusOK || strings.Contains(rec.Body.String(), token) {
		t.Errorf("sửa ghi chú: %d, thân có token %v", rec.Code, strings.Contains(rec.Body.String(), token))
	}
	o = decodeJSON(t, rec)
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'order.payment_link.create' AND entity_id = $1::text`, id); n != 1 {
		t.Errorf("%d dòng audit tạo link, muốn 1", n)
	}
	if n := e.count(`SELECT (SELECT count(*) FROM identity.audit_logs x WHERE strpos(x::text, $1::text) > 0)
		+ (SELECT count(*) FROM platform.idempotency_keys k WHERE strpos(coalesce(convert_from(k.response_raw, 'UTF8'), k.response_body::text, ''), $1::text) > 0)`, token); n != 0 {
		t.Errorf("token nằm ở %d dòng audit, khóa chống trùng", n)
	}

	rec = e.patchOrder(confirmSale, "pl5", id, fmt.Sprintf(`{"version":%v,"shippingFee":30000}`, o["version"]))
	if rec.Code != http.StatusOK {
		t.Fatalf("sửa phí ship: %d %s", rec.Code, rec.Body.String())
	}
	if got := wantAttempt(t, "đổi tổng tiền", e.orderBody(id), 500000, cash.AttemptCancelled); got["linkUrl"] != nil {
		t.Error("link đã hủy mà getOrder còn trả link")
	}
	l = mustOK(t, "tạo lại", e.orderAction(confirmSale, "pl6", id, "payment-link", ""), http.StatusOK)
	a, _ = l["attempt"].(map[string]any)
	expect(t, "hủy, version lệch", e.orderAction(confirmSale, "pl7", id, "payment-link/cancel", versionBody(99)), http.StatusConflict, "version_conflict")
	if got := e.mustAction(confirmSale, "pl8", id, "payment-link/cancel", versionBody(a["version"])); got["status"] != cash.AttemptCancelled {
		t.Errorf("hủy link: %v", got)
	}
	expect(t, "hủy lần nữa", e.orderAction(confirmSale, "pl9", id, "payment-link/cancel", versionBody(a["version"])), http.StatusConflict, "invalid_transition")
}

// Chuyển sang COD qua HTTP: đơn web hết chờ, xác nhận được; gửi lại cùng khóa trả cùng kết quả; đơn đã nhận tiền → 409
// payment_just_received.
func TestSwitchToCODAPI(t *testing.T) {
	t.Parallel()
	e := newPrepaidEnv(t)
	v := e.variant(e.shop.Seller, 250000, 5)
	o := e.attemptOn(e.mustCreate("sc0", m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0))))
	id := o["id"]
	expect(t, "không có order.update", e.orderAction(orderViewer, "sc1", id, "payment-to-cod", versionBody(o["version"])), http.StatusForbidden, "forbidden")
	expect(t, "link cho đơn đang chờ", e.orderAction(confirmSale, "sc2", id, "payment-link", ""), http.StatusConflict, "payment_link_unavailable")
	got := e.mustAction(confirmSale, "sc3", id, "payment-to-cod", versionBody(o["version"]))
	again := e.mustAction(confirmSale, "sc3", id, "payment-to-cod", versionBody(o["version"]))
	if got["pendingReason"] != nil || got["status"] != "new" || got["codAmount"] != float64(250000) || again["version"] != got["version"] {
		t.Fatalf("đổi sang COD: %v", got)
	}
	wantAttempt(t, "sau khi đổi", e.orderBody(id), 250000, cash.AttemptCancelled)
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'order.payment_to_cod' AND entity_id = $1::text`, id); n != 1 {
		t.Errorf("%d dòng audit", n)
	}
	e.staff.ExecSQL(t, e.shop.Tenant, `UPDATE cash.payment_attempts SET status = 'paid', paid_at = now() WHERE order_id = $1`, id)
	expect(t, "tiền vừa về", e.orderAction(confirmSale, "sc4", id, "payment-to-cod", versionBody(got["version"])), http.StatusConflict, "payment_just_received")
	e.mustAction(confirmSale, "sc5", id, "confirm", versionBody(got["version"]))
}
