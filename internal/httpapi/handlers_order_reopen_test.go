package httpapi

import (
	"fmt"
	"net/http"
	"testing"
)

// reopenOrder qua API (ADR-51): đơn cọc 200.000 đã hủy → 200 confirmed, cọc tính lại vào đơn, khoản hoàn đóng, audit
// order.reopen; version cũ → 409 version_conflict; bấm lần nữa → 422 invalid_transition; Kho không có order.confirm → 403.
func TestOrderAPI_Reopen(t *testing.T) {
	t.Parallel()
	e := newM3Env(t)
	o := e.cancelledDepositOrder(t)
	path := "/api/v1/orders/" + o.ID.String()
	e.staff.ExecSQL(t, e.tenant, `UPDATE ord.orders SET ship_address = ship_address || '{"provinceCode":"79","wardCode":"26734"}',
		address_complete = true WHERE id = $1`, o.ID) // đơn mẫu thiếu tỉnh, xã; mở lại đơn thì phải có
	code, cur := e.send(http.MethodGet, path, m3Manager, "")
	if code != http.StatusOK || cur["status"] != "cancelled" {
		t.Fatalf("đơn hủy: %d %v", code, cur)
	}
	body := fmt.Sprintf(`{"version":%v}`, cur["version"])
	if code, b := e.send(http.MethodPost, path+"/reopen", m3Warehouse, body); code != http.StatusForbidden {
		t.Errorf("Kho: %d %v, mong 403", code, b)
	}
	if code, b := e.send(http.MethodPost, path+"/reopen", m3Manager, `{"version":1}`); code != http.StatusConflict ||
		b["error"] != "version_conflict" {
		t.Errorf("version cũ: %d %v", code, b)
	}
	code, got := e.send(http.MethodPost, path+"/reopen", m3Manager, body)
	if code != http.StatusOK || got["status"] != "confirmed" || got["prepaidTotal"] != float64(200000) ||
		got["codAmount"] != float64(430000) || got["cancelReason"] != nil {
		t.Fatalf("mở lại: %d %v", code, got)
	}
	if n, status := e.auditAfter("order.reopen", o.ID.String(), "status"); n != 1 || status != "confirmed" {
		t.Errorf("audit order.reopen: %d dòng, status %q", n, status)
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM cash.refund_obligations WHERE order_id = $1
		AND status = 'waived' AND reopened_at IS NOT NULL`, o.ID); n != 1 {
		t.Errorf("%d khoản hoàn đã khép, mong 1", n)
	}
	if code, b := e.send(http.MethodPost, path+"/reopen", m3Manager, fmt.Sprintf(`{"version":%v}`, got["version"])); code != http.StatusUnprocessableEntity ||
		b["error"] != "invalid_transition" {
		t.Errorf("mở lại đơn đang sống: %d %v", code, b)
	}
}
