package httpapi

import (
	"context"
	"errors"
	"fmt"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/affiliate"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/order"
)

// CancelOrder (POST /api/v1/orders/{id}/cancel, order.cancel; Task M2-21): hủy đơn của người bán mặc định ở version
// với kiểu hủy (kind, có thể bỏ trống) và lý do nhân viên chọn (enum hợp đồng, Q18 cộng lý do của Nhanh; lý do không
// thuộc kiểu → 400) → 200 đơn sau hủy: chưa gửi hãng → cancelled (nhả hàng, trả lượt mã);
// đã gửi hãng → cancel_requested, cần thêm fulfillment.cancel ở kho của đơn (thiếu → 403, không đổi gì; PQ-1).
// Lỗi nghiệp vụ (version cũ 409, trạng thái không hủy được 422) không lưu theo khóa.
// Audit order.cancel ghi trạng thái trước/sau, kiểu hủy, lý do, có ghi chú hay không (không ghi nội dung ghi chú).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CancelOrder(ctx context.Context, req *gen.CancelOrderRequest, params gen.CancelOrderParams) (gen.CancelOrderRes, error) {
	note, kind := req.Note.Or(""), string(req.Kind.Or(""))
	out, err := h.orderWriteWithBefore(ctx, http.StatusOK, "hủy đơn", params.ID, func(tx pgx.Tx, w order.Writer,
		u identity.AuthUser, a order.Actor, before order.Order, seller uuid.UUID,
	) (any, error) {
		o, err := w.Cancel(ctx, tx, seller, params.ID, req.Version, kind, string(req.Reason), note, a, h.now().UTC())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của order
		}
		if err := carrierCancelAllowed(u, o); err != nil {
			return nil, err
		}
		after := o.AuditFields()
		after["cancelReason"], after["cancelKind"], after["hasNote"] = string(req.Reason), kind, note != ""
		return orderOut(o), h.audit(ctx, tx, u, "order.cancel", "order", o.ID, before.AuditFields(), after)
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.Order), nil //nolint:forcetypeassert // fn trên trả *gen.Order
}

// carrierCancelAllowed kiểm u với đơn o vừa hủy xong trong cùng tx: đơn đã gửi hãng (cancel_requested) cần thêm
// fulfillment.cancel ở kho của đơn, thiếu → errForbiddenTarget và cả tx lùi (PQ-1). Kiểm trên kết quả, đơn đang khóa, nên
// không có khe hở với lần gửi hãng chạy cùng lúc. Mọi route để nhân viên hủy đơn phải gọi.
func carrierCancelAllowed(u identity.AuthUser, o order.Order) error {
	if o.Status != order.StatusCancelRequested {
		return nil
	}
	if err := canAt(u, o.WarehouseID, permCancel); err != nil {
		return fmt.Errorf("hủy đơn đã gửi hãng: %w", err)
	}
	return nil
}

// isOrderCancelRefusal: lỗi nghiệp vụ của order (đã ánh xạ ở errors.go), thiếu quyền ở kho của đơn, hay đơn đã chi hoa
// hồng, là câu trả lời không đổi gì.
func isOrderCancelRefusal(err error) bool {
	_, _, ok := orderError(err)
	return ok || errors.Is(err, errForbiddenTarget) || errors.Is(err, affiliate.ErrCommissionPaid)
}
