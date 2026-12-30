package httpapi

// Bảng đổi lỗi của vùng order sang mã HTTP (Task 441: mỗi vùng một tệp errors_<vùng>.go; thêm lỗi cho vùng chỉ sửa tệp
// này và x-error-codes của openapi.yaml khi có mã mới; thứ tự kiểm giữa các vùng ở domainErrorMappers, errors.go).

import (
	"encoding/json"
	"errors"
	"net/http"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/order"
)

// Mã lỗi chỉ vùng order trả.
const (
	codeOutOfStock              = "out_of_stock"
	codeCampaignChanged         = "campaign_changed"
	codeMixedSellers            = "mixed_sellers"
	codeTotalOverflow           = "total_overflow"
	codeShipmentAlreadyAttached = "shipment_already_attached"
	codeOrderLockedByShipment   = "order_locked_by_shipment"
	codeAddressIncomplete       = "address_incomplete"
	codeNeedsApproval           = "needs_approval"
	codeAwaitingPayment         = "awaiting_payment"
	codeDiscountNeedsApproval   = "discount_needs_approval"
	codeVariantNotFound         = "variant_not_found"
	codeLineDiscountExceeds     = "line_discount_exceeds"
	codeOrderDiscountExceeds    = "order_discount_exceeds"
	codeTrafficSourceInactive   = "traffic_source_inactive"
	codeReturnQtyExceeds        = "return_qty_exceeds"
	codeReturnNotAllowed        = "return_not_allowed"
	codeImportExists            = "import_exists"
	codeSourceOrderNotFound     = "source_order_not_found"
)

// orderError đổi lỗi nghiệp vụ của lần tạo, đọc đơn (và khách tạo kèm) sang mã HTTP. OutOfStockError có thân riêng ở
// writeHandlerError (kèm variantId, available). ErrDuplicateOrder: khóa nghiệp vụ của đơn đã dùng — cùng nghĩa với khóa
// yêu cầu dùng lại. ErrNotFound: không có, của người bán hay tenant khác (không cho biết là có).
func orderError(err error) (status int, code string, ok bool) {
	if s, c, ok := matchError(err, []errorMapping{
		{order.ErrOutOfStock, http.StatusConflict, codeOutOfStock},
		{order.ErrCampaignChanged, http.StatusConflict, codeCampaignChanged}, // kèm campaignPrices ở campaignChangedDetail
		{order.ErrNotForSale, http.StatusUnprocessableEntity, codeVariantNotForSale},
		{order.ErrMixedSellers, http.StatusUnprocessableEntity, codeMixedSellers},
		{order.ErrTotalOverflow, http.StatusUnprocessableEntity, codeTotalOverflow},
		{order.ErrDuplicateOrder, http.StatusUnprocessableEntity, codeIdempotencyKeyReused},
		{order.ErrInvalidInput, http.StatusBadRequest, codeInvalidInput},
		{order.ErrStockShort, http.StatusConflict, codeStockShort}, // cùng giá trị inventory.ErrStockShort (M3-08)
		{order.ErrNotFound, http.StatusNotFound, codeNotFound},
		{customer.ErrInvalidInput, http.StatusBadRequest, codeInvalidInput},
		// M1 chưa ánh xạ (trước đây 500); M2 thêm.
		{order.ErrShipmentAlreadyAttached, http.StatusConflict, codeShipmentAlreadyAttached},
		// M2 (Task M2-02).
		{order.ErrVersionConflict, http.StatusConflict, codeVersionConflict},
		{order.ErrLockedByShipment, http.StatusConflict, codeOrderLockedByShipment},
		{order.ErrInvalidTransition, http.StatusUnprocessableEntity, codeInvalidTransition},
		{order.ErrOrderNotDeletable, http.StatusUnprocessableEntity, codeOrderNotDeletable},
		{order.ErrAddressIncomplete, http.StatusUnprocessableEntity, codeAddressIncomplete},
		{order.ErrAwaitingPayment, http.StatusConflict, codeAwaitingPayment},
		{order.ErrNeedsApproval, http.StatusUnprocessableEntity, codeNeedsApproval},
		{order.ErrDiscountNeedsApproval, http.StatusForbidden, codeDiscountNeedsApproval},
		{order.ErrVariantNotFound, http.StatusUnprocessableEntity, codeVariantNotFound},
		{order.ErrLineDiscountExceeds, http.StatusUnprocessableEntity, codeLineDiscountExceeds},
		{order.ErrOrderDiscountExceeds, http.StatusUnprocessableEntity, codeOrderDiscountExceeds},
		{order.ErrTrafficSourceInactive, http.StatusUnprocessableEntity, codeTrafficSourceInactive},
		{order.ErrReturnQtyExceeds, http.StatusUnprocessableEntity, codeReturnQtyExceeds},
		{order.ErrQtyMismatch, http.StatusUnprocessableEntity, codeQtyMismatch},
		{order.ErrReturnNotAllowed, http.StatusUnprocessableEntity, codeReturnNotAllowed},
		{order.ErrSettingOutOfRange, http.StatusUnprocessableEntity, codeSettingOutOfRange},
		// Task M2-15: tên nguồn đơn trùng (Q-T72-1: mã chung already_exists).
		{order.ErrTrafficSourceNameTaken, http.StatusConflict, codeAlreadyExists},
		// M7 (Task 268): tệp bảng tính dự phòng đã nhập; thân kèm existingId ở orderFallbackDetail.
		{order.ErrFallbackImportExists, http.StatusConflict, codeImportExists},
	}); ok {
		return s, c, true
	}
	return splitKeyError(err)
}

// splitKeyError đổi lỗi của tách khóa quyền (PQ-1) sang mã HTTP; orderError gọi khi không khớp lỗi ở bảng trên.
func splitKeyError(err error) (status int, code string, ok bool) {
	return matchError(err, []errorMapping{
		{order.ErrSourceOrderNotFound, http.StatusUnprocessableEntity, codeSourceOrderNotFound}, // trước errOrderHidden: errSourceHidden mang cả hai
		{errOrderHidden, http.StatusForbidden, codeForbidden},                                   // giới hạn xem đơn (PQ-5)
		{order.ErrDiscountForbidden, http.StatusForbidden, codeForbidden},
		{order.ErrPriceForbidden, http.StatusForbidden, codeForbidden},
	})
}

// campaignChangedDetail: chiến dịch nêu ở dòng đơn đã đổi (409 campaign_changed, KM-5) kèm giá hiện tại của các dòng lệch.
func campaignChangedDetail(err error) (errorBody, int, bool) {
	e, ok := errors.AsType[*order.CampaignChangedError](err)
	if !ok {
		return errorBody{}, 0, false
	}
	raw, encErr := json.Marshal(campaignPricesOut(e.Lines))
	if encErr != nil {
		return errorBody{}, 0, false // chỉ chữ, số: không xảy ra
	}
	return errorBody{Error: codeCampaignChanged, CampaignPrices: raw}, http.StatusConflict, true
}

// orderFallbackDetail: tệp bảng tính dự phòng đã nhập (409 import_exists, Task 268) kèm existingId để màn hình mở bản
// nhập cũ.
func orderFallbackDetail(err error) (errorBody, int, bool) {
	if e, ok := errors.AsType[*order.FallbackImportExistsError](err); ok {
		id := e.ExistingID.String()
		return errorBody{Error: codeImportExists, ExistingID: &id}, http.StatusConflict, true
	}
	return errorBody{}, 0, false
}
