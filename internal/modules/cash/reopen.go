package cash

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash/internal/store"
	"elimaz.com.vn/crm/internal/modules/order"
)

// ReopenOrder mở lại đơn đã hủy id của người bán seller (ADR-51) trong tx của bên gọi: khóa đơn (ADR-46 nhóm 7), khép
// khoản hoàn do hủy còn hiệu lực (nhóm 9), order.Writer.Reopen (mã giảm giá, giữ hàng, trạng thái), rồi đẩy tiền khách
// còn trả cho đơn (tổng phiếu, không trừ chi hoàn của phiếu khách trả) về đơn: prepaid_total, COD, payment_status; đơn đủ
// tiền thì dòng chuyển thiếu còn ở Cần xử lý của nó tự đóng (closeUnderpaid). Lỗi
// là lỗi của Reopen; đơn không có → order.ErrNotFound. Bên gọi lùi cả tx khi có lỗi.
func (s *Service) ReopenOrder(ctx context.Context, tx pgx.Tx, seller, id uuid.UUID, in order.ReopenInput, a order.Actor,
) (order.Order, error) {
	if _, err := order.LockSnapshot(ctx, tx, seller, id); err != nil {
		return order.Order{}, err //nolint:wrapcheck // sentinel của order
	}
	q, now := store.New(tx), s.d.Now().UTC()
	if _, err := q.CloseReopenedRefund(ctx, store.CloseReopenedRefundParams{Now: now, OrderID: id}); err != nil {
		return order.Order{}, fmt.Errorf("khép khoản hoàn của đơn mở lại: %w", err)
	}
	w := s.orderWriter()
	o, err := w.Reopen(ctx, tx, seller, id, in, a, now)
	if err != nil {
		return order.Order{}, err //nolint:wrapcheck // sentinel của order, promotion
	}
	paid, err := q.OrderTotals(ctx, id)
	if err != nil {
		return order.Order{}, fmt.Errorf("đọc tiền đã trả của đơn mở lại: %w", err)
	}
	if err := w.ApplyPaymentTotals(ctx, tx, seller, id, max(paid.Paid, 0), a, now); err != nil {
		return order.Order{}, fmt.Errorf("đẩy tổng đã thanh toán về đơn mở lại: %w", err)
	}
	if paid.Paid >= o.GrandTotal { // đơn mở lại đã đủ tiền: dòng chuyển thiếu của nó không còn gì để xử lý
		if err := s.closeUnderpaid(ctx, tx, a.TenantID, id, ResolutionPaidLater, now); err != nil {
			return order.Order{}, err
		}
	}
	filled := o.AddressFilled
	if o, err = order.Get(ctx, tx, seller, id); err != nil {
		return order.Order{}, err //nolint:wrapcheck // sentinel của order
	}
	o.AddressFilled = filled
	return o, nil
}
