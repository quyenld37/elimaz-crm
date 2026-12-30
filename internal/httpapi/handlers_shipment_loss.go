package httpapi

import (
	"context"
	"net/http"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// RecordShipmentLoss (POST /api/v1/shipments/{id}/loss, fulfillment.correct và order.return.receive vì ghi thất lạc như
// kho nhận hàng hoàn) → 200: vận đơn sau khi ghi. Hãng chưa báo mất, hỏng hay vận đơn đã khép → 409 invalid_transition.
// Audit có kết quả và ghi chú đã che SĐT.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) RecordShipmentLoss(ctx context.Context, req *gen.RecordShipmentLossRequest, params gen.RecordShipmentLossParams) (gen.RecordShipmentLossRes, error) {
	svc, err := h.fulfillmentService()
	if err != nil {
		return nil, err
	}
	out, err := h.sellerShipmentWrite(ctx, http.StatusOK, isShipmentRefusal, "ghi hàng mất, hỏng", params.ID,
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			if !identity.Can(u, "order.return.receive", nil) {
				return nil, errForbiddenTarget
			}
			// fulfillment.correct không có phạm vi kho: chỉ ghi được vận đơn người gọi nhìn thấy.
			if _, err := readableShipment(ctx, tx, u, params.ID); err != nil {
				return nil, err
			}
			v, err := svc.RecordLoss(ctx, tx, params.ID, fulfillment.LossOutcome(req.Outcome), orderActor(u))
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của fulfillment
			}
			after := v.AuditFields() // ghi chú nằm ở "reason": audit che trắng khóa "note"
			after["outcome"], after["reason"] = string(req.Outcome), logging.ScrubText(req.Note.Or(""))
			return shipmentViewOut(v), h.audit(ctx, tx, u, "fulfillment.shipment.loss", "shipment", v.ID, nil, after)
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.Shipment), nil //nolint:forcetypeassert // fn trên trả *gen.Shipment
}
