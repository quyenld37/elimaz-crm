package httpapi

import (
	"context"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Vùng shipment_cancel (kế hoạch M3, Task M3-14): hủy vận đơn để đổi hãng. Hủy đơn đi qua cancelOrder của M2 (consumer
// của fulfillment hủy ở hãng). Quyền fulfillment.cancel theo kho của tài khoản hãng của vận đơn, kiểm dưới khóa; thiếu
// phạm vi → 403 như resendShipment.

const permCancel = identity.Permission("fulfillment.cancel")

// CancelShipment (POST /api/v1/shipments/{id}/cancel) → 200: vận đơn đang hủy (hãng hủy qua API: lệnh hủy chạy nền;
// không: việc manual_cancel), hay đã hủy (hãng chắc không có kiện). Đã đi, đang hủy → 409 shipment_not_cancellable;
// lệnh tạo chưa có kết quả → 409 create_in_progress (carrierChecked: nhân viên đã tra hãng → hủy staff_after_unknown).
// Audit có lý do đã che SĐT, địa chỉ có số.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CancelShipment(ctx context.Context, req *gen.CancelShipmentRequest, params gen.CancelShipmentParams) (gen.CancelShipmentRes, error) {
	svc, err := h.fulfillmentService()
	if err != nil {
		return nil, err
	}
	reason := logging.ScrubText(req.Reason)
	checked := req.CarrierChecked.Or(false)
	out, err := h.sellerShipmentWrite(ctx, http.StatusOK, isShipmentRefusal, "hủy vận đơn", params.ID,
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			v, err := svc.RequestCancel(ctx, tx, params.ID, fulfillment.CancelInput{
				Intent: "replace", Reason: reason, CarrierChecked: checked,
				Authorize: shipAuthorize(u, permCancel, nil),
			}, orderActor(u))
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của fulfillment
			}
			after := v.AuditFields()
			after["reason"], after["carrierChecked"], after["cancelKind"] = reason, checked, v.CancelKind
			return shipmentViewOut(v), h.audit(ctx, tx, u, "fulfillment.shipment.cancel", "shipment", v.ID, nil, after)
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.Shipment), nil //nolint:forcetypeassert // fn trên trả *gen.Shipment
}

// RequestShipmentReturn (POST /api/v1/shipments/{id}/return-request, Task 622, 630) → 200: khách hủy khi hàng đã đi, ghi
// yêu cầu hãng hoàn hàng (lệnh chạy nền; hãng nhận → accepted, không nhận → failed + Cần xem; hãng hoàn qua nhắn nhóm →
// to_message + việc nhắc, không gọi hãng). Lý do tùy chọn (≤ 200 ký tự). Vận đơn chưa lấy hàng, đã xong, hãng không
// hoàn → 409 shipment_return_not_allowed; đã có yêu cầu → 409 shipment_return_requested. Quyền fulfillment.cancel theo
// kho của tài khoản hãng, kiểm dưới khóa.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) RequestShipmentReturn(ctx context.Context, req gen.OptShipmentReturnRequestBody,
	params gen.RequestShipmentReturnParams,
) (gen.RequestShipmentReturnRes, error) {
	reason := req.Value.Reason.Or("")
	return h.shipmentReturnWrite(ctx, params.ID, "yêu cầu hoàn hàng", "fulfillment.shipment.return_request",
		func(svc *fulfillment.Service, tx pgx.Tx, u identity.AuthUser) (fulfillment.ShipmentView, error) {
			return svc.RequestReturn(ctx, tx, params.ID, reason, shipAuthorize(u, permCancel, nil), orderActor(u))
		})
}

// MarkShipmentReturnMessaged (POST /api/v1/shipments/{id}/return-request/messaged, Task 630) → 200: nhân viên đã nhắn
// nhóm hãng yêu cầu hoàn (to_message → messaged, người, lúc; đóng việc nhắc); đã nhắn → trả vận đơn. Không chờ nhắn →
// 409 shipment_return_not_allowed. Quyền fulfillment.cancel theo kho của tài khoản hãng, kiểm dưới khóa.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) MarkShipmentReturnMessaged(ctx context.Context, params gen.MarkShipmentReturnMessagedParams,
) (gen.MarkShipmentReturnMessagedRes, error) {
	return h.shipmentReturnWrite(ctx, params.ID, "ghi đã nhắn hãng", "fulfillment.shipment.return_messaged",
		func(svc *fulfillment.Service, tx pgx.Tx, u identity.AuthUser) (fulfillment.ShipmentView, error) {
			return svc.MarkReturnMessaged(ctx, tx, params.ID, shipAuthorize(u, permCancel, nil), orderActor(u))
		})
}

// shipmentReturnWrite chạy một lần ghi yêu cầu hoàn fn của vận đơn id (sellerShipmentWrite, 200), audit action với
// returnRequest sau khi ghi; trả *gen.Shipment.
func (h *handler) shipmentReturnWrite(ctx context.Context, id uuid.UUID, what, action string,
	fn func(svc *fulfillment.Service, tx pgx.Tx, u identity.AuthUser) (fulfillment.ShipmentView, error),
) (*gen.Shipment, error) {
	svc, err := h.fulfillmentService()
	if err != nil {
		return nil, err
	}
	out, err := h.sellerShipmentWrite(ctx, http.StatusOK, isShipmentRefusal, what, id,
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			v, err := fn(svc, tx, u)
			if err != nil {
				return nil, err
			}
			after := v.AuditFields()
			after["returnRequest"] = v.ReturnRequest
			res := shipmentViewOut(v)
			if err := returnMessagedName(ctx, tx, v, res); err != nil {
				return nil, err
			}
			return res, h.audit(ctx, tx, u, action, "shipment", v.ID, nil, after)
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.Shipment), nil //nolint:forcetypeassert // fn trên trả *gen.Shipment
}
