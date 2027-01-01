package refunds

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash/internal/store"
	"elimaz.com.vn/crm/internal/modules/order"
)

// reasonReopened là lý do khép khoản order_cancel khi đơn mở lại (CloseReopenedRefund): chưa nói gì về lần hủy sau.
const reasonReopened = "order_reopened"

// Excess là phần khách trả thừa của một đơn đã giải quyết tới đâu. Settled: không còn đồng nào phải hoàn, kể cả tiền vừa về mà
// consumer chưa tính vào khoản hoàn. Repaid: phần đó đã trả khách đủ (false: được miễn, hay không còn phải hoàn). Cancelled: đơn
// đang hủy, nên phần phải hoàn là toàn bộ tiền khách trả.
type Excess struct{ Settled, Repaid, Cancelled bool }

// ExcessOf xét đơn id trong tx, khóa đơn (đã khóa thì chỉ đọc lại) rồi khoản hoàn; chỉ đọc, không đổi khoản nào. Tính lại số
// phải hoàn bằng đúng phép tính của consumer thay vì chỉ tin trạng thái khoản: khoản đã trả đủ của lần chuyển trước không nói gì
// về tiền vừa về thêm.
func ExcessOf(ctx context.Context, tx pgx.Tx, id uuid.UUID) (Excess, error) {
	q := store.New(tx)
	snap, err := lockOrder(ctx, tx, q, id)
	if err != nil {
		return Excess{}, err
	}
	cur, found, err := lockRefund(ctx, q, id, SourceOrderExcess)
	if err != nil {
		return Excess{}, err
	}
	if found && cur.status == statusOpen {
		return Excess{}, nil
	}
	if snap.Status == order.StatusCancelled {
		return cancelledExcess(ctx, q, id)
	}
	due, err := excessDue(ctx, q, snap)
	if err != nil {
		return Excess{}, err
	}
	if !found {
		return Excess{Settled: due(0) == 0}, nil
	}
	next := cur.after(due(cur.paid))
	return Excess{Settled: next.status != statusOpen, Repaid: next.status == statusPaid}, nil
}

// cancelledExcess là ExcessOf của đơn đang hủy: xong khi khoản order_cancel đã khép và không còn tiền nào khoản đó chưa tính.
func cancelledExcess(ctx context.Context, q *store.Queries, id uuid.UUID) (Excess, error) {
	paid, returns, err := cancelMoney(ctx, q, id)
	if err != nil {
		return Excess{}, err
	}
	cur, found, err := lockRefund(ctx, q, id, SourceOrderCancel)
	if err != nil {
		return Excess{}, err
	}
	due := max(paid-returns, 0)
	out := Excess{Settled: due == 0, Repaid: found && cur.status == statusPaid, Cancelled: true}
	if found && cur.status == statusOpen {
		out.Settled = false
	}
	if found && cur.status == statusWaived && cur.reason != reasonReopened && cur.paid+due <= cur.amount {
		out.Settled = true
	}
	return out, nil
}

// lockRefund khóa nghĩa vụ không gắn phiếu trả của (đơn, nguồn); found false: chưa có.
func lockRefund(ctx context.Context, q *store.Queries, id uuid.UUID, source string) (r refundRow, found bool, err error) {
	cur, err := q.LockRefundOf(ctx, store.LockRefundOfParams{OrderID: id, Source: source})
	if errors.Is(err, pgx.ErrNoRows) {
		return refundRow{}, false, nil
	}
	if err != nil {
		return refundRow{}, false, fmt.Errorf("khóa nghĩa vụ hoàn %s: %w", source, err)
	}
	return refundRow{amount: cur.Amount, paid: cur.PaidAmount, status: cur.Status, reason: cur.WaiveReason.String}, true, nil
}
