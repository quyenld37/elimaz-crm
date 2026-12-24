package order_test

import (
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/order"
)

// deleteWith xóa đơn o bằng Writer của reqEnv (bus ghi báo hiệu).
func (e *reqEnv) deleteWith(o order.Order) (order.DeletedOrder, error) {
	return inApp(e, func(tx pgx.Tx) (order.DeletedOrder, error) {
		return e.w().Delete(e.t.Context(), tx, e.seller, o.ID, o.Version, e.actor, e.now())
	})
}

// requestSignals đếm báo hiệu order_request.changed của yêu cầu id trên bus.
func (e *reqEnv) requestSignals(id uuid.UUID) int {
	n := 0
	for _, s := range e.bus.Signals() {
		if s.Topic == order.TopicOrderRequestSignal && s.Entity.ID == id.String() {
			n++
		}
	}
	return n
}

// Xóa đơn đóng mọi yêu cầu của khách còn mở trên đơn đó (chủ shop duyệt 24/12/2026): thành rejected với lý do "Đơn đã
// xóa", người đóng là người xóa, một dòng lịch sử, một báo hiệu, version + 1. Yêu cầu đã đóng từ trước và yêu cầu của
// đơn khác không đổi. Xóa lại → ErrNotFound, không đóng thêm lần nào.
func TestDeleteOrder_ClosesOpenRequests(t *testing.T) {
	t.Parallel()
	e := newReqEnv(t)
	v := e.variant(200000, 10)
	o := e.webOrder("W-1", false, ln(v, 1, 0))
	e.webOrder("W-2", false, ln(v, 1, 0))
	question := order.CreateRequestInput{Kind: order.RequestQuestion, ReasonCode: "OTHER", Note: "Khi nào có hàng lại ạ?"}

	closedBefore := e.mustRequest("W-1", question, e.now())
	reject := changeTo(order.RequestRejected)
	reject.Outcome = &order.Outcome{Reason: "Đã trả lời qua điện thoại"}
	if _, err := e.setStatus(closedBefore.ID, reject, 1); err != nil {
		t.Fatalf("từ chối yêu cầu trước khi xóa: %v", err)
	}
	received := e.mustRequest("W-1", cancelIn(), e.now())
	inReview := e.mustRequest("W-1", question, e.now())
	if _, err := e.setStatus(inReview.ID, changeTo(order.RequestInReview), 1); err != nil {
		t.Fatalf("chuyển sang đang xem: %v", err)
	}
	other := e.mustRequest("W-2", question, e.now())
	oldClosed := e.get(closedBefore.ID)
	signalsBefore := e.requestSignals(received.ID)

	d, err := e.deleteWith(o)
	if err != nil {
		t.Fatalf("xóa đơn có yêu cầu mở: %v", err)
	}
	if d.ClosedRequests != 2 {
		t.Errorf("ClosedRequests = %d, mong 2", d.ClosedRequests)
	}
	for _, c := range []struct {
		name    string
		id      uuid.UUID
		from    string
		version int
	}{{"yêu cầu hủy mới nhận", received.ID, order.RequestReceived, 2}, {"câu hỏi đang xem", inReview.ID, order.RequestInReview, 3}} {
		got := e.get(c.id)
		last := order.RequestEvent{}
		if len(got.History) > 0 {
			last = got.History[len(got.History)-1]
		}
		if got.Status != order.RequestRejected || got.Outcome == nil || got.Outcome.Reason != "Đơn đã xóa" || got.ResolvedAt == nil || got.ResolvedBy == nil ||
			*got.ResolvedBy != e.actor.UserID || got.Version != c.version {
			t.Errorf("%s: trạng thái %q, kết quả %+v, người đóng %v, version %d", c.name, got.Status, got.Outcome,
				got.ResolvedBy, got.Version)
		}
		if last.From != c.from || last.To != order.RequestRejected || last.ActorType != order.AuthorStaff ||
			last.ActorID != e.actor.UserID.String() {
			t.Errorf("%s: dòng lịch sử cuối %+v", c.name, last)
		}
	}
	if n := e.requestSignals(received.ID) - signalsBefore; n != 1 {
		t.Errorf("%d báo hiệu của yêu cầu vừa đóng, mong 1", n)
	}
	if got := e.get(closedBefore.ID); got.Outcome == nil || got.Outcome.Reason != "Đã trả lời qua điện thoại" ||
		got.Version != oldClosed.Version || len(got.History) != len(oldClosed.History) {
		t.Errorf("yêu cầu đã đóng từ trước bị đổi: %+v", got)
	}
	if got := e.get(other.ID); got.Status != order.RequestReceived || got.Version != 1 || len(got.History) != 0 {
		t.Errorf("yêu cầu của đơn khác bị đổi: trạng thái %q, version %d", got.Status, got.Version)
	}

	_, err = e.deleteWith(o)
	wantErr(t, "xóa lần hai", err, order.ErrNotFound)
	if got := e.get(received.ID); got.Version != 2 || len(got.History) != 1 {
		t.Errorf("xóa lần hai đóng lại yêu cầu: version %d, %d dòng lịch sử", got.Version, len(got.History))
	}
}

// Đơn không có yêu cầu mở: xóa như cũ, không đóng gì, không báo hiệu yêu cầu nào. Lệnh xóa bị từ chối (version sai)
// không đóng yêu cầu.
func TestDeleteOrder_NoOpenRequests(t *testing.T) {
	t.Parallel()
	e := newReqEnv(t)
	v := e.variant(200000, 10)
	plain := e.webOrder("W-1", false, ln(v, 1, 0))
	d, err := e.deleteWith(plain)
	if err != nil || d.ClosedRequests != 0 {
		t.Fatalf("xóa đơn không có yêu cầu: %+v, %v", d, err)
	}
	for _, s := range e.bus.Signals() {
		if s.Topic == order.TopicOrderRequestSignal {
			t.Errorf("có báo hiệu yêu cầu khi đơn không có yêu cầu: %+v", s)
		}
	}

	held := e.webOrder("W-2", false, ln(v, 1, 0))
	r := e.mustRequest("W-2", cancelIn(), e.now())
	stale := held
	stale.Version++
	_, err = e.deleteWith(stale)
	wantErr(t, "version sai", err, order.ErrVersionConflict)
	if got := e.get(r.ID); got.Status != order.RequestReceived || got.Version != 1 {
		t.Errorf("lệnh xóa bị từ chối vẫn đóng yêu cầu: %q, version %d", got.Status, got.Version)
	}
}
