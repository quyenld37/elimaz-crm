package httpapi

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// orderDeleter có order.read, order.delete (không order.cancel: xóa đơn không cần quyền hủy).
const orderDeleter = "xoa-don@elimaz.test"

func newDeleteAPIEnv(t *testing.T, onHand int32) (*orderAPIEnv, uuid.UUID) {
	t.Helper()
	e, v := newCancelAPIEnv(t, onHand)
	u := e.staff.User(t, e.shop.Tenant, orderDeleter, "active")
	e.staff.Grant(t, e.shop.Tenant, u, []string{"order.read", "order.delete"}, "all", "")
	return e, v
}

func (e *orderAPIEnv) deleteOrder(email, key string, id, version any) *httptest.ResponseRecorder {
	return serveAs(e.srv, e.keys, http.MethodPost, fmt.Sprintf("/api/v1/orders/%v/delete", id), email, key,
		fmt.Sprintf(`{"version":%v}`, version))
}

// deleteOrder qua API: 204, hàng nhả, lượt mã trả; đơn rời GET đơn (404), danh sách và số đếm; GET /deleted-orders trả
// đúng hình màn hình chờ (id, orderCode, deletedAt, deletedBy, customerName, shipAddress, label); audit order.delete
// không có SĐT, địa chỉ; version cũ → 409 version_conflict; đơn không có → 404; xóa lần hai (khóa khác) → 404.
func TestOrderAPI_Delete(t *testing.T) {
	t.Parallel()
	e, v := newDeleteAPIEnv(t, 3)
	o := e.mustCreate("c1", withFields(m2Body("confirmed", fullAddr, 0, m2Line(v, 2, 0)), `"couponCode":"SALE10"`))
	keep := e.mustCreate("c2", m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0)))
	expect(t, "version cũ", e.deleteOrder(orderDeleter, "x0", o["id"], o["version"].(float64)+5), http.StatusConflict,
		"version_conflict")
	expect(t, "đơn không có", e.deleteOrder(orderDeleter, "x1", uuid.New(), 1), http.StatusNotFound, "not_found")
	if rec := e.deleteOrder(orderDeleter, "x2", o["id"], o["version"]); rec.Code != http.StatusNoContent || rec.Body.Len() != 0 {
		t.Fatalf("xóa: %d %s", rec.Code, rec.Body.String())
	}
	if n := e.count(`SELECT held FROM inventory.stock_available_v WHERE variant_id = $1`, v); n != 1 {
		t.Errorf("held sau xóa = %d, mong 1 (đơn còn lại)", n)
	}
	if n := e.count(`SELECT used_count FROM promotion.coupons WHERE code = 'SALE10'`); n != 0 {
		t.Errorf("used_count sau xóa = %d", n)
	}
	expect(t, "GET đơn đã xóa", e.get(orderViewer, fmt.Sprintf("/api/v1/orders/%v", o["id"])), http.StatusNotFound, "not_found")
	expect(t, "xóa lần hai", e.deleteOrder(orderDeleter, "x3", o["id"], o["version"].(float64)+2), http.StatusNotFound, "not_found")
	if codes := listCodes(t, mustOK(t, "listOrders", e.get(orderViewer, "/api/v1/orders"), http.StatusOK)); len(codes) != 1 ||
		codes[0] != keep["code"] {
		t.Errorf("danh sách sau xóa: %v, mong chỉ %v", codes, keep["code"])
	}
	counts := labelCounts(t, mustOK(t, "countOrders", e.get(orderViewer, "/api/v1/orders/counts"), http.StatusOK))
	var total float64
	for _, n := range counts {
		total += n
	}
	if total != 1 || counts["cancelled"] != 0 {
		t.Errorf("số đếm sau xóa: %v, mong tổng 1 và cancelled 0", counts)
	}

	body := mustOK(t, "listDeletedOrders", e.get(orderViewer, "/api/v1/deleted-orders"), http.StatusOK)
	items, _ := body["items"].([]any)
	if len(items) != 1 || body["nextCursor"] != nil {
		t.Fatalf("lịch sử sửa xóa: %v", body)
	}
	it, _ := items[0].(map[string]any)
	by, _ := it["deletedBy"].(map[string]any)
	addr, _ := it["shipAddress"].(map[string]any)
	if it["id"] != o["id"] || it["orderCode"] != o["code"] || it["label"] != "confirmed" || it["deletedAt"] == nil ||
		by["id"] == nil || it["customerName"] == "" || addr["name"] == nil || addr["phone"] == nil ||
		addr["provinceName"] != "Thành phố Thử Một" || addr["wardName"] != "Phường Bến Thử" ||
		it["cancelKind"] != nil || it["cancelReason"] != nil {
		t.Errorf("dòng lịch sử sửa xóa: %v", it)
	}
	phone, _ := addr["phone"].(string)
	line, _ := addr["line"].(string)
	var audit string
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT before::text || after::text FROM identity.audit_logs
			WHERE action = 'order.delete' AND entity_id = $1 AND after->>'deleted' = 'true' AND after->>'label' = 'confirmed'
			AND before->>'status' = 'confirmed'`, o["id"]).Scan(&audit)
	})
	if audit == "" || phone == "" || line == "" || strings.Contains(audit, phone) || strings.Contains(audit, line) {
		t.Errorf("audit order.delete thiếu hoặc lộ SĐT, địa chỉ: %q", audit)
	}
}

// 50 lệnh xóa song song cùng Idempotency-Key → một lần xóa thật: mọi câu trả lời 204 hoặc 409 request_in_progress, một
// dòng lịch sử sang cancelled, used_count giảm đúng 1, hàng trả đúng một lần.
func TestOrderAPI_DeleteSameKey50(t *testing.T) {
	t.Parallel()
	e, v := newDeleteAPIEnv(t, 100)
	body := withFields(m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0)), `"couponCode":"SALE10"`)
	o := e.mustCreate("c1", body)
	e.mustCreate("c2", body) // lượt thứ hai của mã: không bị đụng
	recs := make([]*httptest.ResponseRecorder, 50)
	var wg sync.WaitGroup
	for i := range recs {
		wg.Go(func() { recs[i] = e.deleteOrder(orderDeleter, "k-delete", o["id"], o["version"]) })
	}
	wg.Wait()
	done := 0
	for _, r := range recs {
		switch {
		case r.Code == http.StatusNoContent:
			done++
		case r.Code == http.StatusConflict && decodeErr(t, r).Error == "request_in_progress":
		default:
			t.Errorf("mã lạ %d %s", r.Code, r.Body.String())
		}
	}
	if done == 0 {
		t.Errorf("không lệnh nào trả 204")
	}
	if n := e.count(`SELECT count(*) FROM ord.order_status_history WHERE order_id = $1 AND to_status = 'cancelled'`,
		o["id"]); n != 1 {
		t.Errorf("%d dòng lịch sử sang cancelled, mong 1", n)
	}
	if n := e.count(`SELECT used_count FROM promotion.coupons WHERE code = 'SALE10'`); n != 1 {
		t.Errorf("used_count = %d, mong 1", n)
	}
	if n := e.count(`SELECT held FROM inventory.stock_available_v WHERE variant_id = $1`, v); n != 1 {
		t.Errorf("held = %d, mong 1 (đơn còn lại)", n)
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'order.delete' AND entity_id = $1`, o["id"]); n != 1 {
		t.Errorf("%d dòng audit order.delete, mong 1", n)
	}
}

// Quyền: người chỉ có order.read + order.cancel (không order.delete) → 403, đơn không đổi; người có order.delete mà
// không có order.cancel xóa được.
func TestOrderAPI_DeleteNeedsPermission(t *testing.T) {
	t.Parallel()
	e, v := newDeleteAPIEnv(t, 3)
	o := e.mustCreate("c1", m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0)))
	expect(t, "chỉ xem", e.deleteOrder(orderViewer, "x0", o["id"], o["version"]), http.StatusForbidden, "forbidden")
	expect(t, "có quyền hủy, không quyền xóa", e.deleteOrder(orderCanceller, "x1", o["id"], o["version"]),
		http.StatusForbidden, "forbidden")
	if n := e.count(`SELECT count(*) FROM ord.orders WHERE id = $1 AND status = 'confirmed' AND deleted_at IS NULL`, o["id"]); n != 1 {
		t.Fatalf("đơn bị đổi khi thiếu quyền")
	}
	if rec := e.deleteOrder(orderDeleter, "x2", o["id"], o["version"]); rec.Code != http.StatusNoContent {
		t.Fatalf("người có order.delete: %d %s", rec.Code, rec.Body.String())
	}
}

// Đơn đã giao (có vận đơn) → 422 order_not_deletable, đơn không đổi, không có dòng lịch sử sửa xóa, không audit.
func TestOrderAPI_DeleteShipped(t *testing.T) {
	t.Parallel()
	e, v := newDeleteAPIEnv(t, 3)
	o := e.mustCreate("c1", m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0)))
	e.deliver(uuid.MustParse(o["id"].(string)))
	expect(t, "đơn đã giao", e.deleteOrder(orderDeleter, "x0", o["id"], o["version"].(float64)+2),
		http.StatusUnprocessableEntity, "order_not_deletable")
	if n := e.count(`SELECT count(*) FROM ord.orders WHERE id = $1 AND status = 'delivered' AND deleted_at IS NULL`, o["id"]); n != 1 {
		t.Errorf("đơn đã giao bị đổi")
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'order.delete'`); n != 0 {
		t.Errorf("có %d dòng audit order.delete", n)
	}
	body := mustOK(t, "listDeletedOrders", e.get(orderViewer, "/api/v1/deleted-orders"), http.StatusOK)
	if items, _ := body["items"].([]any); len(items) != 0 {
		t.Errorf("lịch sử sửa xóa có %d dòng", len(items))
	}
}

// Xóa đơn đóng yêu cầu của khách còn mở, đúng một lần dù gọi lại cùng Idempotency-Key: yêu cầu thành rejected với lý do
// "Đơn đã xóa", một dòng lịch sử, version 2; audit order.delete ghi số yêu cầu đã đóng; lần gọi lại trả 204 như lần đầu.
func TestOrderAPI_DeleteClosesRequestsOnce(t *testing.T) {
	t.Parallel()
	e, v := newDeleteAPIEnv(t, 5)
	o := e.mustCreate("c1", m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0)))
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `INSERT INTO ord.order_requests (tenant_id, order_id, ref, kind, reason_code, source)
			VALUES ($1, $2, 'YC-0000DEL1', 'question', 'OTHER', 'web')`, e.shop.Tenant, o["id"])
		return err //nolint:wrapcheck // test
	})
	for i := range 2 {
		if rec := e.deleteOrder(orderDeleter, "k-close", o["id"], o["version"]); rec.Code != http.StatusNoContent {
			t.Fatalf("xóa lần %d cùng khóa: %d %s", i+1, rec.Code, rec.Body.String())
		}
	}
	if n := e.count(`SELECT count(*) FROM ord.order_requests WHERE order_id = $1 AND status = 'rejected' AND version = 2
		AND outcome ->> 'reason' = 'Đơn đã xóa' AND resolved_at IS NOT NULL AND resolved_by IS NOT NULL`, o["id"]); n != 1 {
		t.Errorf("%d yêu cầu đã đóng đúng lý do ở version 2, mong 1", n)
	}
	if n := e.count(`SELECT count(*) FROM ord.order_request_events e JOIN ord.order_requests r ON r.id = e.request_id
		WHERE r.order_id = $1 AND e.to_status = 'rejected'`, o["id"]); n != 1 {
		t.Errorf("%d dòng lịch sử đóng yêu cầu, mong 1", n)
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'order.delete' AND entity_id = $1
		AND after ->> 'closedRequests' = '1'`, o["id"]); n != 1 {
		t.Errorf("%d dòng audit order.delete có closedRequests = 1, mong 1", n)
	}
}
