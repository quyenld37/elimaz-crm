// Package refunds là consumer mở nghĩa vụ hoàn tiền cho khách của module cash (kế hoạch M3, Task M3-30; Q-2, TI09):
// nghe sự kiện đơn của M2 và chèn nghĩa vụ vào cash.refund_obligations (khóa unique chống trùng). Chi, miễn nghĩa vụ là
// public API của cash (refunds.go).
package refunds

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash/internal/store"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// ConsumerName là tên consumer (việc event.cash_refunds); đổi tên làm mất tiến độ.
const ConsumerName = "cash_refunds"

// Nguồn nghĩa vụ consumer mở (CHECK cash.refund_obligations.source).
const (
	SourceOrderCancel    = "order_cancel"
	SourceCustomerReturn = "customer_return"
	SourceExchange       = "exchange"
)

// topicCancelled là order.<cancelled> (applyTransition của M2 phát "order." + trạng thái mới).
const topicCancelled = "order." + order.StatusCancelled

// topicPaymentReceived là cash.TopicPaymentReceived (gói cash nhập gói này nên không dùng hằng của nó được).
const topicPaymentReceived = "payment.received"

// Consumer mở nghĩa vụ hoàn theo sự kiện đơn và sự kiện tiền về:
//
//   - order.cancelled: tổng phiếu của đơn trừ bù đổi hàng (exchange_credit) > 0 → nghĩa vụ order_cancel bằng số đó,
//     bớt phần chưa chi của các nghĩa vụ customer_return, order_excess còn mở (mỗi đồng chỉ hoàn một lần, chủ shop 25/12/2026);
//     đơn đã chi hoàn phiếu trả thì đẩy tổng phiếu về đơn, hết tiền thì đơn refunded. Đơn đã mở lại trước khi sự kiện tới
//     (không còn cancelled, ADR-51) → không mở gì. Lượt thanh toán đang chờ của đơn đóng theo (TT-4).
//
//   - order.returned, order.partially_returned của phiếu customer_return có refundAmount > 0 → nghĩa vụ customer_return
//     gắn phiếu bằng refundAmount, không xét đơn gốc đã giao hay đã thu tiền chưa (như Nhanh, chủ shop 24/12/2026).
//     Đơn đã có nghĩa vụ order_cancel: chỉ mở phần nghĩa vụ đó chưa tính.
//
//   - order.created của đơn order_type exchange: cấn trừ tiền hoàn của phiếu đổi vào đơn thay thế (phiếu exchange_credit,
//     COD còn thu = tổng đơn − cấn trừ, không âm); order.returned, order.partially_returned của phiếu exchange: phần
//     tiền hoàn cuối mà đơn thay thế không dùng > 0 → nghĩa vụ exchange của đơn gốc gắn phiếu (exchange.go, Task M3-25).
//
//   - order.updated, order.returned của phiếu carrier_return, order.cancelled của đơn thay thế: tính lại phần khách đã trả
//     thừa (order_excess) và tiền món cũ không còn dùng (exchange) theo tình trạng đơn lúc này (excess.go).
//
//   - order.delivered của lần giao một phần: khách đã trả quá tiền phần nhận → nghĩa vụ partial_delivery (syncPartial); kho
//     nhận phiếu partial_delivery thì không mở thêm.
//
//   - payment.received: tiền có thể về sau khi đơn đã hủy hay đã gửi hãng (chuyển khoản, TT-5) → received.
//
// Sự kiện giao lại không mở thêm (unique (đơn, nguồn, phiếu)). Payload hỏng → queue.ErrPermanent.
//
// Orders đẩy tổng đã thanh toán về đơn thay thế (Events, Queue nối; Realtime nil được); Now nil → time.Now. Paid (nil: bỏ qua)
// được gọi trong cùng tx sau mỗi lần consumer tính lại hay đẩy tiền vào một đơn, để cash đóng dòng chuyển thiếu của đơn đã đủ
// tiền (đơn sửa rẻ đi, tiền về lúc ở hãng nay vào đơn, cấn trừ món trả) và dòng chuyển thừa của đơn không còn phần thừa phải hoàn.
type Consumer struct {
	Orders order.Writer
	Now    func() time.Time
	Paid   func(ctx context.Context, tx pgx.Tx, tenantID, orderID uuid.UUID) error
}

// paid gọi Paid cho đơn id (đang khóa trong tx).
func (c Consumer) paid(ctx context.Context, tx pgx.Tx, tenantID, id uuid.UUID) error {
	if c.Paid == nil {
		return nil
	}
	return c.Paid(ctx, tx, tenantID, id)
}

// Name trả ConsumerName.
func (Consumer) Name() string { return ConsumerName }

// Topics trả sáu sự kiện đơn và payment.received mà consumer nghe.
func (Consumer) Topics() []string {
	return []string{
		topicCancelled, order.TopicOrderReturned, order.TopicOrderPartiallyReturned, order.TopicOrderCreated,
		order.TopicOrderUpdated, order.TopicOrderDelivered, topicPaymentReceived,
	}
}

// Handle mở nghĩa vụ của sự kiện e trong tx của worker.
func (c Consumer) Handle(ctx context.Context, e events.StoredEvent, tx pgx.Tx) error {
	var p order.ReturnReceived
	if err := json.Unmarshal(e.Payload, &p); err != nil || p.OrderID == uuid.Nil {
		return fmt.Errorf("sự kiện %s: payload không hợp lệ: %w", e.ID, queue.ErrPermanent)
	}
	q := store.New(tx)
	switch e.Topic {
	case topicCancelled:
		return c.cancelled(ctx, tx, q, e.TenantID, p.OrderID)
	case topicPaymentReceived:
		return c.received(ctx, tx, q, e.TenantID, p.OrderID)
	case order.TopicOrderUpdated, order.TopicOrderDelivered:
		return c.resync(ctx, tx, e.TenantID, p.OrderID)
	case order.TopicOrderCreated:
		o, err := orderOf(ctx, q, p.OrderID)
		if err != nil || o.OrderType != order.OrderTypeExchange {
			return err
		}
		return c.creditReplacement(ctx, tx, e.TenantID, p.OrderID, c.now())
	}
	switch p.Kind {
	case order.ReturnExchange:
		return c.receivedExchange(ctx, tx, e.TenantID, p, c.now())
	case order.ReturnCarrier:
		return c.resync(ctx, tx, e.TenantID, p.OrderID)
	case order.ReturnCustomer:
	default:
		return nil
	}
	if p.RefundAmount <= 0 || p.ReturnID == uuid.Nil {
		return nil
	}
	if _, err := lockOrder(ctx, tx, q, p.OrderID); err != nil {
		return err
	}
	due, err := q.ReturnRefundDue(ctx, store.ReturnRefundDueParams{
		Refund: p.RefundAmount, OrderID: p.OrderID, ReturnID: p.ReturnID,
	})
	if err != nil {
		return fmt.Errorf("tính tiền còn phải hoàn của phiếu trả: %w", err)
	}
	if due <= 0 {
		return nil
	}
	return open(ctx, q, p.OrderID, &p.ReturnID, SourceCustomerReturn, due)
}

// cancelled mở nghĩa vụ order_cancel của đơn id vừa hủy bằng tiền khách đã trả trừ phần chưa chi của các nghĩa vụ phiếu
// trả, rồi settleReturns.
func (c Consumer) cancelled(ctx context.Context, tx pgx.Tx, q *store.Queries, tenantID, id uuid.UUID) error {
	snap, err := lockOrder(ctx, tx, q, id)
	if err != nil {
		return err
	}
	if snap.Status != order.StatusCancelled {
		return nil
	}
	paid, returns, err := cancelMoney(ctx, q, id)
	if err != nil {
		return err
	}
	if paid > returns {
		if err := open(ctx, q, id, nil, SourceOrderCancel, paid-returns); err != nil {
			return err
		}
	}
	if err := c.settleReturns(ctx, tx, q, tenantID, snap, returns == 0); err != nil {
		return err
	}
	if err := syncExchange(ctx, q, snap, c.now()); err != nil {
		return err
	}
	return c.closeAttempt(ctx, tx, q, tenantID, id)
}

// received tính lại khoản phải hoàn của đơn id sau khi có tiền về: đơn đã hủy → raiseCancelRefund, đơn khác → resync. Giao lại
// không đổi gì thêm.
func (c Consumer) received(ctx context.Context, tx pgx.Tx, q *store.Queries, tenantID, id uuid.UUID) error {
	snap, err := lockOrder(ctx, tx, q, id)
	switch {
	case err != nil:
		return err
	case snap.Status == order.StatusCancelled:
		return c.raiseCancelRefund(ctx, q, id)
	}
	return c.resync(ctx, tx, tenantID, id)
}

// raiseCancelRefund tăng khoản order_cancel của đơn hủy id (đã khóa) tới đúng số tiền khách còn trả mà chưa khoản nào hoàn;
// chưa có thì mở, không bao giờ giảm.
func (c Consumer) raiseCancelRefund(ctx context.Context, q *store.Queries, id uuid.UUID) error {
	net, returns, err := cancelMoney(ctx, q, id)
	due := net - returns
	if err != nil || due <= 0 {
		return err
	}
	if err := open(ctx, q, id, nil, SourceOrderCancel, due); err != nil {
		return err
	}
	cur, err := q.LockRefundOf(ctx, store.LockRefundOfParams{OrderID: id, Source: SourceOrderCancel})
	if err != nil {
		return fmt.Errorf("khóa nghĩa vụ hoàn đơn hủy: %w", err)
	}
	if cur.PaidAmount+due <= cur.Amount {
		return nil
	}
	return syncRefund(ctx, q, refundKey{order: id, source: SourceOrderCancel}, func(paid int64) int64 { return paid + due }, c.now())
}

// cancelMoney là tiền khách còn trả cho đơn hủy id và phần chưa chi của các nghĩa vụ khác của đơn.
func cancelMoney(ctx context.Context, q *store.Queries, id uuid.UUID) (paid, returns int64, err error) {
	if paid, err = q.PaidBeforeCancel(ctx, id); err != nil {
		return 0, 0, fmt.Errorf("đọc tiền đã thu của đơn hủy: %w", err)
	}
	returns, err = q.OpenOtherRefunds(ctx, store.OpenOtherRefundsParams{OrderID: id, SkipSource: SourceOrderCancel})
	if err != nil {
		return 0, 0, fmt.Errorf("đọc nghĩa vụ khác còn mở của đơn hủy: %w", err)
	}
	return paid, returns, nil
}

// closeAttempt đóng lượt thanh toán đang chờ của đơn id vừa hủy (đã khóa) và báo màn hình; không có thì không làm gì.
func (c Consumer) closeAttempt(ctx context.Context, tx pgx.Tx, q *store.Queries, tenantID, id uuid.UUID) error {
	r, err := q.LockPendingAttempt(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("khóa lượt thanh toán của đơn hủy: %w", err)
	}
	if _, err := q.ClosePendingAttempts(ctx, store.ClosePendingAttemptsParams{
		Status: "cancelled", Now: c.now(), Ids: []uuid.UUID{r.ID},
	}); err != nil {
		return fmt.Errorf("đóng lượt thanh toán của đơn hủy: %w", err)
	}
	return c.Orders.SignalChanged(ctx, tx, tenantID, id) //nolint:wrapcheck // order đã bọc
}

// settleReturns đẩy tổng phiếu về đơn snap vừa hủy (đã khóa) khi đơn có phiếu chi hoàn của phiếu khách trả: chi lúc đơn
// chưa hủy thì tiền của đơn giữ nguyên (PayRefund), nên lần hủy phải trừ. done (không còn khoản phiếu trả nào chờ chi) và
// tổng ≤ 0 → đơn refunded. Đơn đã refunded (sự kiện giao lại) → không đổi gì.
func (c Consumer) settleReturns(ctx context.Context, tx pgx.Tx, q *store.Queries, tenantID uuid.UUID, snap order.Snapshot,
	done bool,
) error {
	sums, err := q.OrderTotals(ctx, snap.ID)
	if err != nil {
		return fmt.Errorf("đọc tổng phiếu của đơn hủy: %w", err)
	}
	total := sums.Net
	if sums.Paid == total || snap.PaymentStatus == order.PaymentRefunded {
		return nil
	}
	a := order.Actor{TenantID: tenantID, Type: systemActor}
	if err := c.Orders.ApplyPaymentTotals(ctx, tx, snap.SellerID, snap.ID, max(total, 0), a, c.now()); err != nil {
		return fmt.Errorf("đẩy tổng đã thanh toán về đơn hủy: %w", err)
	}
	if !done || total > 0 {
		return nil
	}
	if err := c.Orders.MarkRefunded(ctx, tx, snap.SellerID, snap.ID, a, c.now()); err != nil {
		return fmt.Errorf("ghi đơn hủy đã hoàn tiền: %w", err)
	}
	return nil
}

// lockOrder khóa đơn id (ADR-46 nhóm 7) trước khi đọc và mở nghĩa vụ: hai sự kiện của cùng đơn (hủy, nhận phiếu trả)
// chạy lần lượt nên không cùng tính một khoản tiền. Đơn không có → queue.ErrPermanent.
func lockOrder(ctx context.Context, tx pgx.Tx, q *store.Queries, id uuid.UUID) (order.Snapshot, error) {
	o, err := orderOf(ctx, q, id)
	if err != nil {
		return order.Snapshot{}, err
	}
	snap, err := order.LockSnapshot(ctx, tx, o.SellerID, id)
	if err != nil {
		return order.Snapshot{}, fmt.Errorf("khóa đơn: %w", err)
	}
	return snap, nil
}

// now là lúc xử lý (UTC).
func (c Consumer) now() time.Time {
	if c.Now == nil {
		return time.Now().UTC()
	}
	return c.Now().UTC()
}

// orderOf đọc đơn id qua ord.orders_v; không có → queue.ErrPermanent (sự kiện của đơn không có).
func orderOf(ctx context.Context, q *store.Queries, id uuid.UUID) (store.OrderForPaymentRow, error) {
	o, err := q.OrderForPayment(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return o, fmt.Errorf("đơn %s không có: %w", id, queue.ErrPermanent)
	}
	if err != nil {
		return o, fmt.Errorf("đọc đơn: %w", err)
	}
	return o, nil
}

// open chèn nghĩa vụ (đã có cùng đơn, nguồn, phiếu → không đổi gì).
func open(ctx context.Context, q *store.Queries, orderID uuid.UUID, returnID *uuid.UUID, source string, amount int64) error {
	if _, err := q.InsertRefundObligation(ctx, store.InsertRefundObligationParams{
		OrderID: orderID, ReturnID: db.NullUUID(returnID), Source: source, Amount: amount,
	}); err != nil {
		return fmt.Errorf("mở nghĩa vụ hoàn %s: %w", source, err)
	}
	return nil
}
