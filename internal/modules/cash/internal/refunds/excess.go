package refunds

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/cash/internal/store"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/db"
)

// Tính lại khoản phải hoàn theo tình trạng hiện tại của đơn (chủ shop chốt 28/12/2026): tiền khách đã trả mà đơn không
// còn dùng tới thì phải có khoản hoàn đúng số đó. Ba nguồn: order_excess (tiền khách trả thẳng cho đơn), partial_delivery (phần khách không nhận khi giao một phần) và exchange (tiền
// món cũ đã cấn trừ vào đơn thay thế). Máy chỉ ghi khoản phải hoàn, không tự chuyển tiền.

// SourceOrderExcess là nguồn khoản hoàn khi khách đã trả nhiều hơn số đơn còn phải thu (đơn sửa rẻ đi, hãng giao hỏng hàng về kho).
const SourceOrderExcess = "order_excess"

// SourcePartialDelivery là nguồn khoản hoàn khi hãng giao một phần mà khách đã trả quá tiền phần nhận.
const SourcePartialDelivery = "partial_delivery"

// statusOpen, statusPaid, statusWaived là trạng thái nghĩa vụ; reasonNotDue là lý do máy đóng khoản không còn phải hoàn.
const (
	statusOpen   = "open"
	statusPaid   = "paid"
	statusWaived = "waived"
	reasonNotDue = "no_longer_due"
)

// refundKey là khóa của một nghĩa vụ: đơn, phiếu trả (nil: không gắn phiếu), nguồn.
type refundKey struct {
	order  uuid.UUID
	ret    *uuid.UUID
	source string
}

// resync tính lại ba khoản order_excess, partial_delivery, exchange của đơn id theo tình trạng hiện tại, rồi báo Paid (đơn vừa
// đổi tổng hay tiền: đủ tiền thì dòng chuyển thiếu của nó tự đóng). Gọi lại bao nhiêu lần cũng ra cùng kết quả, nên sự kiện tới
// muộn hay giao lại không sao.
func (c Consumer) resync(ctx context.Context, tx pgx.Tx, tenantID, id uuid.UUID) error {
	q := store.New(tx)
	snap, err := lockOrder(ctx, tx, q, id)
	if err != nil || snap.OrderType == order.OrderTypeCustomerReturn {
		return err
	}
	if snap, err = c.applyLatePaid(ctx, tx, q, tenantID, snap); err != nil {
		return err
	}
	if err := syncExcess(ctx, q, snap, c.now()); err != nil {
		return err
	}
	if err := syncPartial(ctx, q, snap, c.now()); err != nil {
		return err
	}
	if err := syncExchange(ctx, q, snap, c.now()); err != nil {
		return err
	}
	return c.paid(ctx, tx, tenantID, id)
}

// applyLatePaid đẩy về đơn snap (đã khóa) số tiền về lúc đơn đang ở hãng, khi vận đơn đã gỡ mà đơn vẫn đi tiếp: lúc tiền về thu
// hộ không đổi được, giờ phải trừ để lần gửi sau không thu thêm lần nữa. Trả ảnh chụp sau khi đẩy. Đơn còn vận đơn, đơn đã
// xong hay tiền đã khớp → giữ nguyên.
func (c Consumer) applyLatePaid(ctx context.Context, tx pgx.Tx, q *store.Queries, tenantID uuid.UUID, snap order.Snapshot,
) (order.Snapshot, error) {
	if snap.CurrentShipmentID != nil || (snap.Status != order.StatusNew && snap.Status != order.StatusConfirmed) {
		return snap, nil
	}
	sums, err := q.OrderTotals(ctx, snap.ID)
	if err != nil {
		return snap, fmt.Errorf("đọc tiền đã trả của đơn: %w", err)
	}
	if max(sums.Paid, 0) == snap.PrepaidTotal {
		return snap, nil
	}
	a := order.Actor{TenantID: tenantID, Type: systemActor}
	if err := c.Orders.ApplyPaymentTotals(ctx, tx, snap.SellerID, snap.ID, max(sums.Paid, 0), a, c.now()); err != nil {
		return snap, fmt.Errorf("đẩy tiền về sau vào đơn: %w", err)
	}
	return lockOrder(ctx, tx, q, snap.ID)
}

// syncExcess tính lại khoản order_excess của đơn snap (đã khóa): tiền khách đã trả trừ tổng đơn, hay trừ 0 khi hàng giao
// hỏng đã về kho. Đơn đã hủy: khoản order_cancel lo phần còn lại, khoản đang có giữ nguyên. Tiền chuyển khoản về sau khi gửi
// hãng không làm giảm thu hộ (TT-5), nên thu hộ hãng còn thu cũng tính là tiền khách trả; hãng bớt thu hộ thì khoản tự giảm.
// Giao một phần: thu hộ thật đã nằm trong khoản partial_delivery.
func syncExcess(ctx context.Context, q *store.Queries, snap order.Snapshot, now time.Time) error {
	if snap.Status == order.StatusCancelled {
		return nil
	}
	due, err := excessDue(ctx, q, snap)
	if err != nil {
		return err
	}
	return syncRefund(ctx, q, refundKey{order: snap.ID, source: SourceOrderExcess}, due, now)
}

// excessDue tính số phải hoàn (tổng, gồm phần đã chi) của khoản order_excess của đơn snap (đã khóa, không hủy) theo phần đã chi.
func excessDue(ctx context.Context, q *store.Queries, snap order.Snapshot) (func(paid int64) int64, error) {
	sums, err := q.OrderTotals(ctx, snap.ID)
	if err != nil {
		return nil, fmt.Errorf("đọc tiền đã trả của đơn: %w", err)
	}
	d, err := q.PartialDelivery(ctx, snap.ID)
	if err != nil {
		return nil, fmt.Errorf("đọc phần giao một phần của đơn: %w", err)
	}
	cod := snap.CODAmount
	if d.Undelivered > 0 {
		cod = 0
	}
	over := excessOf(sums.Cash, sums.Paid, cod, snap.GrandTotal)
	if snap.Status == order.StatusReturned {
		paid, err := q.PaidBeforeCancel(ctx, snap.ID)
		if err != nil {
			return nil, fmt.Errorf("đọc tiền đã thu của đơn hoàn về: %w", err)
		}
		returns, err := q.OpenOtherRefunds(ctx, store.OpenOtherRefundsParams{OrderID: snap.ID, SkipSource: SourceOrderExcess})
		if err != nil {
			return nil, fmt.Errorf("đọc nghĩa vụ phiếu trả của đơn hoàn về: %w", err)
		}
		over = paid - returns
	}
	return func(paid int64) int64 { return paid + max(over, 0) }, nil
}

// excessOf là tiền khách trả thừa so với tổng đơn grand khi hãng còn thu hộ cod: cash là tiền khách trả thẳng, paid thêm tiền
// món cũ cấn trừ. Phần cấn trừ thừa không tính: khoản exchange lo (syncExchange).
func excessOf(cash, paid, cod, grand int64) int64 {
	return max(cash-grand, 0) + max(paid+cod-grand, 0) - max(paid-grand, 0)
}

// syncPartial tính lại khoản partial_delivery của đơn snap (đã khóa) khi hãng giao một phần: tiền khách đã trả (trả trước,
// không quá tổng đơn vì phần thừa là order_excess, cộng COD hãng đã thu) trừ tiền hàng khách nhận và phí ship. Tiền món cũ
// cấn trừ vào đơn thay thế không tính ở đây: kho nhận món cũ rồi mới hoàn, ở khoản exchange (stateOf). Chi khoản này không
// đổi tiền của đơn (như phiếu khách trả). Đơn không giao một phần → không làm gì.
func syncPartial(ctx context.Context, q *store.Queries, snap order.Snapshot, now time.Time) error {
	d, err := q.PartialDelivery(ctx, snap.ID)
	if err != nil {
		return fmt.Errorf("đọc phần giao một phần của đơn: %w", err)
	}
	if d.Undelivered == 0 {
		return nil
	}
	sums, err := q.OrderTotals(ctx, snap.ID)
	if err != nil {
		return fmt.Errorf("đọc tiền đã trả của đơn: %w", err)
	}
	over := min(sums.Cash, snap.GrandTotal) + d.Collected - (snap.GrandTotal - d.Undelivered)
	return syncRefund(ctx, q, refundKey{order: snap.ID, source: SourcePartialDelivery},
		func(int64) int64 { return max(over, 0) }, now)
}

// syncExchange tính lại khoản exchange của phiếu đổi đã tạo đơn thay thế snap (đã khóa). Đơn thường, hay kho chưa nhận món
// cũ → không làm gì. Đơn đang chờ hãng hủy: tính như còn chạy, hãng hủy xong (order.cancelled) mới mở đủ.
func syncExchange(ctx context.Context, q *store.Queries, snap order.Snapshot, now time.Time) error {
	r, err := q.ExchangeReturnOfReplacement(ctx, snap.ID)
	if err != nil {
		return notFoundIsNone(err, "đọc phiếu đổi của đơn", pgx.ErrNoRows)
	}
	if r.Status != order.ReturnRestocked && r.Status != order.ReturnClosed {
		return nil
	}
	s := replacementState{status: snap.Status, grand: snap.GrandTotal, shipped: snap.CurrentShipmentID != nil}
	if s.status == order.StatusCancelRequested {
		s.status = order.StatusConfirmed
	}
	if s, err = stateOf(ctx, q, r, snap.ID, s); err != nil {
		return err
	}
	return syncRefund(ctx, q, refundKey{order: r.OrderID, ret: &r.ID, source: SourceExchange},
		func(int64) int64 { return s.owed(r.RefundAmount) }, now)
}

// syncRefund đưa nghĩa vụ k về đúng số phải hoàn due(đã chi) (tổng, gồm phần đã chi; bên gọi đã khóa đơn). Chưa có dòng mà
// phải hoàn → mở. Đã có → refundAfter.
func syncRefund(ctx context.Context, q *store.Queries, k refundKey, due func(paid int64) int64, now time.Time) error {
	cur, err := q.LockRefundOf(ctx, store.LockRefundOfParams{OrderID: k.order, Source: k.source, ReturnID: db.NullUUID(k.ret)})
	if errors.Is(err, pgx.ErrNoRows) {
		if n := due(0); n > 0 {
			return open(ctx, q, k.order, k.ret, k.source, n)
		}
		return nil
	}
	if err != nil {
		return fmt.Errorf("khóa nghĩa vụ hoàn %s: %w", k.source, err)
	}
	was := refundRow{amount: cur.Amount, paid: cur.PaidAmount, status: cur.Status, reason: cur.WaiveReason.String}
	next := was.after(due(cur.PaidAmount))
	if next == was {
		return nil
	}
	if err := q.SetRefundAmount(ctx, store.SetRefundAmountParams{
		Amount: next.amount, Status: next.status, Reason: pgtype.Text{String: next.reason, Valid: next.reason != ""},
		Now: now, ID: cur.ID,
	}); err != nil {
		return fmt.Errorf("tính lại nghĩa vụ hoàn %s: %w", k.source, err)
	}
	return nil
}

// refundRow là phần của một nghĩa vụ mà việc tính lại đổi được.
type refundRow struct {
	amount, paid   int64
	status, reason string
}

// after là nghĩa vụ r khi tổng phải hoàn là due: còn thiếu → open đúng số due; đã chi đủ hay hơn → paid (số tiền là số đã
// chi, không đòi lại khách); chưa chi mà không còn phải hoàn → waived lý do no_longer_due. Người có quyền đã chọn không
// hoàn thì giữ, trừ khi số phải hoàn lớn hơn số họ đã xem.
func (r refundRow) after(due int64) refundRow {
	switch {
	case r.status == statusWaived && r.reason != reasonNotDue && due <= r.amount:
		return r
	case due > r.paid:
		return refundRow{amount: due, paid: r.paid, status: statusOpen}
	case r.paid > 0:
		return refundRow{amount: r.paid, paid: r.paid, status: statusPaid}
	}
	return refundRow{amount: r.amount, paid: r.paid, status: statusWaived, reason: reasonNotDue}
}
