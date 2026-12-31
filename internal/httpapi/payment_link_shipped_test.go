package httpapi

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/testkit/shiptest"
)

// newShipLinkEnv là shipAPIEnv có module tiền, tài khoản nhận tiền, link trên đơn bật, và móc OnShipped nối như cmd/crm.
func newShipLinkEnv(t *testing.T) *shipAPIEnv {
	t.Helper()
	e := newShipAPIEnv(t)
	e.staff.Grant(t, e.shop.Tenant, e.staff.User(t, e.shop.Tenant, confirmSale, "active"), rolePerms(t, "sale"), "all", "")
	pay := e.bankOn()
	d := shipDeps(t, e.orderAPIEnv)
	d.Cash = pay
	d.Fulfillment = fulfillment.New(fulfillment.Deps{
		DB: e.staff.App, Queue: queue.NewQueue(), Events: events.NewRegistry(), OnShipped: CancelLinkOnShip(pay),
	}).Service
	e.srv = NewServer(d)
	return e
}

// linkCancelNotes đếm mục "Hệ thống hủy link thanh toán" trong lịch trình của đơn id, đòi mục đó do hệ thống làm.
func (e *shipAPIEnv) linkCancelNotes(id string) (n int) {
	e.t.Helper()
	code, page := e.get("/api/v1/orders/" + id + "/timeline")
	if code != http.StatusOK {
		e.t.Fatalf("lịch trình: %d %v", code, page)
	}
	items, _ := page["items"].([]any)
	for _, it := range items {
		m, _ := it.(map[string]any)
		if m["note"] != "Hệ thống hủy link thanh toán: đơn đã gửi hãng" {
			continue
		}
		if n++; m["kind"] != order.TimelineNote || m["actorType"] != "system" || m["actor"] != nil {
			e.t.Errorf("mục lịch trình: %v", m)
		}
	}
	return n
}

// Gửi hãng qua API và phiếu tự giao: link đang chờ của đơn hủy ngay khi vận đơn được ghi (chưa đợi hãng trả lời), kèm lý do,
// audit và một dòng lịch trình của hệ thống; mã chuyển khoản vẫn tra ra lượt. Gửi bị từ chối thì link còn nguyên. Đơn đã gửi
// không tạo được link mới.
func TestShip_CancelsPendingPaymentLink(t *testing.T) {
	t.Parallel()
	e := newShipLinkEnv(t)
	var self uuid.UUID
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error {
		self = shiptest.ManualAccount(t, tx, e.shop.Seller, e.shop.Warehouse, fulfillment.SelfCarrierKey, "tu-giao")
		return nil
	})
	for what, account := range map[string]uuid.UUID{"hãng": e.accounts[0], "tự giao": self} {
		id := e.confirmedOrder("o-" + account.String())
		l := mustOK(t, "tạo link", e.orderAction(confirmSale, "l-"+id, id, "payment-link", ""), http.StatusOK)
		a, _ := l["attempt"].(map[string]any)
		path := "/api/v1/orders/" + id + "/shipments"
		if code, b := e.post(path, "sai-"+id, fmt.Sprintf(`{"carrierAccountId":"%s"}`, uuid.New())); code < 400 {
			t.Fatalf("%s, tài khoản lạ: %d %v", what, code, b)
		}
		wantAttempt(t, what+", gửi bị từ chối", e.orderBody(id), 280000, cash.AttemptPending)
		if code, b := e.post(path, "gui-"+id, fmt.Sprintf(`{"carrierAccountId":"%s"}`, account)); code != http.StatusAccepted {
			t.Fatalf("%s: %d %v", what, code, b)
		}
		if n := e.count(`SELECT count(*) FROM cash.payment_attempts WHERE order_id = $1 AND transfer_code = $2
			AND status = 'cancelled' AND close_reason = 'shipped' AND closed_at IS NOT NULL`, id, a["transferCode"]); n != 1 {
			t.Errorf("%s: link của đơn đã gửi chưa hủy", what)
		}
		if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'order.payment_link.cancel_shipped'
			AND actor_type = 'system' AND entity_id = $1::text`, id); n != 1 || e.linkCancelNotes(id) != 1 {
			t.Errorf("%s: %d dòng audit, %d dòng lịch trình; muốn 1, 1", what, n, e.linkCancelNotes(id))
		}
		expect(t, "link cho đơn đã gửi", e.orderAction(confirmSale, "l2-"+id, id, "payment-link", ""), http.StatusConflict, "payment_link_unavailable")
	}
}

// Đơn không có link, hay link đã hủy tay trước đó: gửi hãng không ghi thêm gì về link.
func TestShip_NoLink_NoChange(t *testing.T) {
	t.Parallel()
	e := newShipLinkEnv(t)
	plain, dropped := e.confirmedOrder("o1"), e.confirmedOrder("o2")
	l := mustOK(t, "tạo link", e.orderAction(confirmSale, "l1", dropped, "payment-link", ""), http.StatusOK)
	a, _ := l["attempt"].(map[string]any)
	e.mustAction(confirmSale, "l2", dropped, "payment-link/cancel", versionBody(a["version"]))
	for _, id := range []string{plain, dropped} {
		if code, b := e.post("/api/v1/orders/"+id+"/shipments", "gui-"+id, fmt.Sprintf(`{"carrierAccountId":"%s"}`, e.accounts[0])); code != http.StatusAccepted {
			t.Fatalf("gửi hãng: %d %v", code, b)
		}
		if n := e.linkCancelNotes(id); n != 0 {
			t.Errorf("không hủy link nào mà có %d dòng lịch trình", n)
		}
	}
	if n := e.count(`SELECT count(*) FROM cash.payment_attempts WHERE order_id = $1`, plain); n != 0 {
		t.Errorf("đơn không có link mà có %d lượt", n)
	}
	if n := e.count(`SELECT count(*) FROM cash.payment_attempts WHERE order_id = $1 AND close_reason IS NULL`, dropped); n != 1 {
		t.Error("lượt đã hủy tay bị đổi lý do")
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'order.payment_link.cancel_shipped'`); n != 0 {
		t.Errorf("%d dòng audit hủy link vì gửi hãng", n)
	}
}
