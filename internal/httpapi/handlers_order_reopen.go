package httpapi

import (
	"context"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/order"
)

// ReopenOrder (POST /api/v1/orders/{id}/reopen, order.confirm; ADR-51): mở lại đơn đã hủy của người bán mặc định ở
// version → 200 đơn đã xác nhận: giữ hàng, mã giảm giá, tiền đã thu tính lại. Từ chối (hết hàng, mã, điểm không dùng lại được,
// thiếu địa chỉ, trạng thái, version cũ) không đổi gì, không lưu theo khóa. Audit order.reopen.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ReopenOrder(ctx context.Context, req *gen.ReopenOrderRequest, params gen.ReopenOrderParams) (gen.ReopenOrderRes, error) {
	if h.d.Cash == nil {
		return nil, errNoCash
	}
	in := order.ReopenInput{Version: req.Version, DropCoupon: req.DropCoupon.Or(false), DropPoints: req.DropPoints.Or(false)}
	out, err := h.orderWriteAsDefaultSeller(ctx, http.StatusOK, isOrderEditRefusal, "mở lại đơn", func(tx pgx.Tx, _ order.Writer,
		u identity.AuthUser, seller uuid.UUID, a order.Actor,
	) (any, error) {
		before, err := order.Get(ctx, tx, seller, params.ID)
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của order
		}
		o, err := h.d.Cash.ReopenOrder(ctx, tx, seller, params.ID, in, a)
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của order, promotion
		}
		after := o.AuditFields()
		after["couponDropped"], after["shipToFilled"] = in.DropCoupon, o.AddressFilled
		after["pointsDropped"] = in.DropPoints
		return orderOut(o), h.audit(ctx, tx, u, "order.reopen", "order", o.ID, before.AuditFields(), after)
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.Order), nil //nolint:forcetypeassert // fn trên trả *gen.Order
}
