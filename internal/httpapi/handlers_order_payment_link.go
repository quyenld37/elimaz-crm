package httpapi

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/order"
)

// Link thanh toán của đơn và lệnh Chuyển sang COD (TT-8), quyền order.update. Token của link chỉ có trong câu trả lời: không
// vào audit, log, bảng chống trùng.

// CreateOrderPaymentLink (POST /api/v1/orders/{id}/payment-link, no-replay): tạo link, hay trả lại link còn hạn. Audit
// order.payment_link.create chỉ khi mở lượt mới.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CreateOrderPaymentLink(ctx context.Context, params gen.CreateOrderPaymentLinkParams) (gen.CreateOrderPaymentLinkRes, error) {
	if h.d.Cash == nil {
		return nil, errNoCash
	}
	out, err := h.refusableWrite(ctx, http.StatusOK, isPaymentLinkRefusal, "tạo link thanh toán", func(tx pgx.Tx, u identity.AuthUser) (any, error) {
		l, err := h.d.Cash.CreateLink(ctx, tx, u.TenantID, params.ID, cashActor(u))
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của cash
		}
		if l.Opened {
			if err := h.audit(ctx, tx, u, "order.payment_link.create", "order", params.ID, nil, linkAudit(l.Attempt)); err != nil {
				return nil, err
			}
		}
		return &gen.OrderPaymentLink{Attempt: paymentAttemptOut(l.Attempt, h.now()), LinkUrl: string(l.URL)}, nil
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.OrderPaymentLink), nil //nolint:forcetypeassert // change trên trả *gen.OrderPaymentLink
}

// CancelOrderPaymentLink (POST /api/v1/orders/{id}/payment-link/cancel): hủy link đang chờ khi version của lượt còn khớp.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CancelOrderPaymentLink(ctx context.Context, req *gen.VersionRequest, params gen.CancelOrderPaymentLinkParams) (gen.CancelOrderPaymentLinkRes, error) {
	if h.d.Cash == nil {
		return nil, errNoCash
	}
	out, err := h.refusableWrite(ctx, http.StatusOK, isPaymentLinkRefusal, "hủy link thanh toán", func(tx pgx.Tx, u identity.AuthUser) (any, error) {
		v, err := h.d.Cash.CancelLink(ctx, tx, u.TenantID, params.ID, req.Version)
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của cash, order
		}
		if err := h.audit(ctx, tx, u, "order.payment_link.cancel", "order", params.ID, nil, linkAudit(v)); err != nil {
			return nil, err
		}
		return new(paymentAttemptOut(v, h.now())), nil
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.PaymentAttempt), nil //nolint:forcetypeassert // change trên trả *gen.PaymentAttempt
}

// SwitchOrderToCOD (POST /api/v1/orders/{id}/payment-to-cod): đơn web đang chờ chuyển khoản → hết chờ, thu hộ phần còn lại.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) SwitchOrderToCOD(ctx context.Context, req *gen.VersionRequest, params gen.SwitchOrderToCODParams) (gen.SwitchOrderToCODRes, error) {
	if h.d.Cash == nil {
		return nil, errNoCash
	}
	return h.orderChange(ctx, "order.payment_to_cod", func(tx pgx.Tx, _ order.Writer, _ uuid.UUID, a order.Actor, _ time.Time) (order.Order, error) {
		return h.d.Cash.SwitchToCOD(ctx, tx, a.TenantID, params.ID, req.Version, cash.Actor{Type: cash.ActorStaff, ID: a.UserID})
	})
}

// CancelLinkOnShip là fulfillment.Deps.OnShipped của máy chủ: đơn vừa gửi hãng thì dòng chuyển thiếu còn ở Cần xử lý của nó
// tự đóng (phần còn lại đã là thu hộ; cash ghi audit qua Deps.Audit), rồi hủy link đang chờ của nó và ghi audit
// order.ActionLinkCancelShipped do hệ thống làm, lịch trình đơn hiện từ dòng đó.
func CancelLinkOnShip(c *cash.Service) func(ctx context.Context, tx pgx.Tx, tenantID, orderID uuid.UUID) error {
	return func(ctx context.Context, tx pgx.Tx, tenantID, orderID uuid.UUID) error {
		if err := c.CloseUnderpaidShipped(ctx, tx, tenantID, orderID); err != nil {
			return err //nolint:wrapcheck // cash đã bọc
		}
		v, err := c.CancelLinkShipped(ctx, tx, tenantID, orderID)
		if err != nil || v == nil {
			return err //nolint:wrapcheck // cash đã bọc
		}
		if err := identity.RecordAudit(ctx, tx, identity.AuditEntry{
			TenantID: tenantID, ActorType: cash.ActorSystem, Action: order.ActionLinkCancelShipped, EntityType: "order",
			EntityID: orderID.String(), After: linkAudit(*v), RequestID: RequestID(ctx),
		}); err != nil {
			return fmt.Errorf("ghi audit %s: %w", order.ActionLinkCancelShipped, err)
		}
		return nil
	}
}

// linkAudit là phần audit của lượt v: không có link, số tài khoản.
func linkAudit(v cash.AttemptView) map[string]any {
	return map[string]any{"attemptId": v.ID.String(), "amount": v.Amount, "transferCode": v.TransferCode, "status": v.Status}
}

// fillDetailMoney điền phần tiền của getOrder: fillPaidAndPoints, rồi link gửi khách. Chỉ getOrder gọi: thân của lệnh ghi được
// lưu theo khóa chống trùng, không để token vào đó.
func (h *handler) fillDetailMoney(ctx context.Context, tx pgx.Tx, u identity.AuthUser, out *gen.Order) error {
	if err := h.fillPaidAndPoints(ctx, tx, out); err != nil {
		return err
	}
	return h.fillLinkURL(ctx, tx, u, out)
}

// fillLinkURL điền link gửi khách vào lượt của thân out khi lượt là link đang chờ.
func (h *handler) fillLinkURL(ctx context.Context, tx pgx.Tx, u identity.AuthUser, out *gen.Order) error {
	a := &out.PaymentAttempt
	if !a.Set || a.Value.Origin != gen.PaymentAttemptOriginOrderLink || a.Value.Status != gen.PaymentAttemptStatusPending {
		return nil
	}
	url, err := h.d.Cash.LinkURL(ctx, tx, u.TenantID, a.Value.ID)
	if err != nil {
		return fmt.Errorf("link thanh toán của đơn: %w", err)
	}
	a.Value.LinkUrl = nonEmpty(string(url))
	return nil
}

// isPaymentLinkRefusal: lỗi nghiệp vụ của tạo, hủy link (trả cho client, không lưu theo khóa).
func isPaymentLinkRefusal(err error) bool {
	for _, e := range []error{
		cash.ErrOrderNotFound, cash.ErrPaymentLinkDisabled, cash.ErrPaymentLinkUnavailable, cash.ErrPaymentJustReceived,
		cash.ErrPaymentNotAllowed, order.ErrVersionConflict,
	} {
		if errors.Is(err, e) {
			return true
		}
	}
	return false
}
