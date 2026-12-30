package order

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/order/internal/store"
)

// Đơn chờ khách chuyển khoản quá hạn (plan thanh-toan-truc-tuyen-may-chu, TT-4). cash giữ lượt thanh toán và hạn của nó;
// order chỉ khóa, hủy đơn và báo màn hình. Đặt, gỡ lý do chờ: SetPending, ClearPending.

// LockSkipBusy khóa các đơn ids theo id tăng dần (ADR-46 nhóm 7) trong tx của lịch hệ thống, mọi người bán; đơn đang bị
// transaction khác khóa thì bỏ qua (kỳ sau làm). Trả các đơn đã khóa được.
func LockSkipBusy(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) ([]LockedOrder, error) {
	rows, err := store.New(tx).LockOrdersSkipBusy(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("khóa các đơn quá hạn chuyển khoản: %w", err)
	}
	out := make([]LockedOrder, 0, len(rows))
	for _, r := range rows {
		out = append(out, LockedOrder(r))
	}
	return out, nil
}

// CancelUnpaid hủy các đơn orders đã khóa (LockSkipBusy, giữ thứ tự id) còn new và chờ chuyển khoản, lý do
// CancelPaymentTimeout, người làm system: nhả hàng, trả lượt mã như Cancel. Đơn không còn chờ thì không đụng. Trả mã các
// đơn vẫn chờ mà không hủy được vì lỗi nghiệp vụ.
func (w Writer) CancelUnpaid(ctx context.Context, tx pgx.Tx, orders []LockedOrder, now time.Time) (left []uuid.UUID, err error) {
	if err := w.wired(); err != nil {
		return nil, err
	}
	q := store.New(tx)
	waiting := make([]LockedOrder, 0, len(orders))
	for _, r := range orders {
		o, err := lockOrder(ctx, q, r.SellerID, r.ID)
		if err != nil {
			return nil, err
		}
		if o.Status == StatusNew && o.PendingReason == PendingAwaitingPayment {
			waiting = append(waiting, r)
		}
	}
	if len(waiting) == 0 {
		return nil, nil
	}
	return w.cancelBatch(ctx, tx, waiting, CancelPaymentTimeout, now.UTC())
}

// SignalChanged báo màn hình đơn id của tenantID vừa đổi phần nằm ngoài module order (lượt thanh toán), trong tx của bên
// gọi; không đổi version, không ghi sự kiện.
func (w Writer) SignalChanged(ctx context.Context, tx pgx.Tx, tenantID, id uuid.UUID) error {
	return w.signal(ctx, tx, tenantID, Order{ID: id})
}
