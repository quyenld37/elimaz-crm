package httpapi

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/modules/promotion"
)

// permPaymentRecord: ghi tiền trên đơn đã có; lúc tạo đơn thì order.create là đủ (PR 15 Đơn hàng).
const permPaymentRecord = identity.Permission("cash.payments.record")

// setOrderPrepaid đưa tiền đặt cọc, chuyển khoản của đơn o về đúng req trong tx vừa ghi đơn, ghi audit order.prepaid, trả đơn
// đọc lại (version, thu hộ mới). Không gửi hay không đổi → trả nguyên o. need khác rỗng: đổi tiền mà u thiếu quyền đó →
// errForbiddenTarget (403). Lỗi của cash.SetPrepaid trả nguyên; bên gọi lùi cả tx.
func (h *handler) setOrderPrepaid(ctx context.Context, tx pgx.Tx, u identity.AuthUser, o order.Order, req gen.OptOrderPrepaid,
	need identity.Permission,
) (order.Order, error) {
	p, ok := req.Get()
	if !ok {
		return o, nil
	}
	if h.d.Cash == nil {
		return order.Order{}, errNoCash
	}
	c, err := h.d.Cash.SetPrepaid(ctx, tx, u.TenantID, o.ID,
		cash.Prepaid{Deposit: int64(p.Deposit), BankTransfer: int64(p.BankTransfer)}, cashActor(u))
	if err != nil {
		return order.Order{}, err //nolint:wrapcheck // sentinel của cash
	}
	if !c.Changed() {
		return o, nil
	}
	if need != "" && !identity.Can(u, need, nil) {
		return order.Order{}, fmt.Errorf("đổi tiền trả trước của đơn: %w", errForbiddenTarget)
	}
	if err := h.audit(ctx, tx, u, "order.prepaid", "order", o.ID, prepaidAudit(c.Before), prepaidAudit(c.After)); err != nil {
		return order.Order{}, err
	}
	return order.Get(ctx, tx, o.SellerID, o.ID) //nolint:wrapcheck // sentinel của order
}

// syncAttempt khớp lượt thanh toán đang chờ với số còn phải thu của đơn o vừa sửa (before: số trước lần sửa), trả đơn đọc lại
// khi số đó đổi. Gọi một lần, sau khi đã đặt cả hàng lẫn tiền trả trước, để một lần lưu chỉ cấp một mã mới.
func (h *handler) syncAttempt(ctx context.Context, tx pgx.Tx, u identity.AuthUser, o order.Order, before int64) (order.Order, error) {
	if h.d.Cash == nil || o.CODAmount == before {
		return o, nil
	}
	if err := h.d.Cash.SyncAttempt(ctx, tx, u.TenantID, o.ID, before, cashActor(u)); err != nil {
		return order.Order{}, err //nolint:wrapcheck // cash đã bọc
	}
	return order.Get(ctx, tx, o.SellerID, o.ID) //nolint:wrapcheck // sentinel của order
}

func prepaidAudit(p cash.Prepaid) map[string]any {
	return map[string]any{"deposit": p.Deposit, "bankTransfer": p.BankTransfer}
}

// fillPaidAndPoints điền điểm được cộng, tiền đặt cọc, chuyển khoản đang có, lượt thanh toán mới nhất của đơn vào thân out;
// chưa nối module tiền thì để trống phần tiền.
func (h *handler) fillPaidAndPoints(ctx context.Context, tx pgx.Tx, out *gen.Order) error {
	earned, err := promotion.OrderEarned(ctx, tx, out.ID)
	if err != nil {
		return err //nolint:wrapcheck // promotion đã bọc
	}
	out.PointsEarned = gen.NewOptInt(earned)
	if h.d.Cash == nil {
		return nil
	}
	p, err := h.d.Cash.GetPrepaid(ctx, tx, out.ID)
	if err != nil {
		return err //nolint:wrapcheck // cash đã bọc
	}
	out.Prepaid = gen.NewOptOrderPrepaid(gen.OrderPrepaid{Deposit: gen.Money(p.Deposit), BankTransfer: gen.Money(p.BankTransfer)})
	v, err := h.d.Cash.LatestAttempt(ctx, tx, out.ID)
	if err == nil && v != nil {
		out.PaymentAttempt = gen.NewOptPaymentAttempt(paymentAttemptOut(*v, h.now()))
	}
	return err //nolint:wrapcheck // cash đã bọc
}

// prepaidRefusals là lỗi nghiệp vụ của setOrderPrepaid (trả cho client, không lưu theo khóa chống trùng).
func prepaidRefusals() []error {
	return []error{cash.ErrPrepaidExceedsTotal, cash.ErrPrepaidBelowBankReceipts, cash.ErrCODLockedByShipment, cash.ErrPaymentNotAllowed, cash.ErrInvalidInput}
}
