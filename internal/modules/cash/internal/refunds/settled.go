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
// consumer chưa tính vào khoản hoàn. Repaid: phần thừa đã trả khách đủ (false: được miễn, hay không còn phải hoàn); Paid: số đã trả
// của phần thừa. PartialPaid: số đã trả của khoản giao một phần đã xong. OtherOpen: đơn chưa hủy còn khoản hoàn khác đang mở (giao
// một phần, phiếu khách trả); đơn hủy thì đã tính vào Settled. Cancelled: đơn đang hủy. OrderRepaid: đơn đang hủy và tiền đơn cũng
// đã trả khách đủ, nên đơn không giữ tiền nào.
type Excess struct {
	Settled, Repaid, Cancelled, OrderRepaid bool
	OtherOpen                               bool
	Paid, PartialPaid                       int64
}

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
		return cancelledExcess(ctx, q, id, cur)
	}
	due, err := excessDue(ctx, q, snap)
	if err != nil {
		return Excess{}, err
	}
	others, err := q.OpenOtherRefunds(ctx, store.OpenOtherRefundsParams{OrderID: id, SkipSource: SourceOrderExcess})
	if err != nil {
		return Excess{}, fmt.Errorf("đọc nghĩa vụ khác còn mở của đơn: %w", err)
	}
	partial, _, err := lockRefund(ctx, q, id, SourcePartialDelivery)
	if err != nil {
		return Excess{}, err
	}
	ex := Excess{Settled: due(0) == 0, OtherOpen: others > 0}
	if partial.status == statusPaid {
		ex.PartialPaid = partial.paid
	}
	if found {
		next := cur.after(due(cur.paid))
		ex.Settled, ex.Repaid, ex.Paid = next.status != statusOpen, next.status == statusPaid, next.paid
	}
	return ex, nil
}

// cancelledExcess là ExcessOf của đơn đang hủy, excess là khoản order_excess của nó (không mở; rỗng: chưa có). Xong khi khoản
// order_cancel đã khép, không khoản nào khác của đơn còn mở (phiếu khách trả, giao một phần) và mọi đồng khách còn trả đều nằm
// trong phần đã chọn không hoàn (miễn khoản này hay khoản kia).
func cancelledExcess(ctx context.Context, q *store.Queries, id uuid.UUID, excess refundRow) (Excess, error) {
	paid, returns, err := cancelMoney(ctx, q, id)
	if err != nil {
		return Excess{}, err
	}
	cur, _, err := lockRefund(ctx, q, id, SourceOrderCancel)
	if err != nil {
		return Excess{}, err
	}
	return Excess{
		Settled: cur.status != statusOpen && returns == 0 && paid <= excess.forgiven()+cur.forgiven(),
		Repaid:  excess.status == statusPaid, Paid: excess.paid,
		Cancelled: true, OrderRepaid: cur.status == statusPaid || paid == 0,
	}, nil
}

// forgiven là phần chưa chi của nghĩa vụ mà người có quyền đã chọn không hoàn; khoản máy tự khép thì không có.
func (r refundRow) forgiven() int64 {
	if r.status != statusWaived || r.reason == reasonNotDue || r.reason == reasonReopened {
		return 0
	}
	return r.amount - r.paid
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
