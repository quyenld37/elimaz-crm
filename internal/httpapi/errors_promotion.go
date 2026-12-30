package httpapi

// Bảng đổi lỗi của vùng promotion sang mã HTTP (Task 441: mỗi vùng một tệp errors_<vùng>.go; thêm lỗi cho vùng chỉ sửa tệp
// này và x-error-codes của openapi.yaml khi có mã mới; thứ tự kiểm giữa các vùng ở domainErrorMappers, errors.go).

import (
	"errors"
	"net/http"

	"elimaz.com.vn/crm/internal/modules/promotion"
)

// Mã lỗi chỉ vùng promotion trả.
const (
	codeCouponRejected       = "coupon_rejected"
	codePointsInsufficient   = "points_insufficient"
	codePointsDisabled       = "points_disabled"
	codePointsBelowMin       = "points_below_min"
	codePointsOverLimit      = "points_over_limit"
	codeCouponLockedAfterUse = "coupon_locked_after_use"
	codeMaxUsesBelowUsed     = "max_uses_below_used"
	codePreviewRequired      = "preview_required"
	codePercentTooHigh       = "percent_too_high"
	codeCampaignRunning      = "campaign_running"
	codeBatchConflict        = "batch_conflict"
	codeBatchManagedByWeb    = "batch_managed_by_website"
	codeRunInProgress        = "another_run_in_progress"
	codeInvalidGiftSettings  = "invalid_gift_settings"
	codeNotEditable          = "not_editable"
	codeNotADiscount         = "not_a_discount"
	codeInvalidFlashWindow   = "invalid_flash_window"
	codeFlashOverlap         = "flash_overlap"
	codeFlashSaleEmpty       = "flash_sale_empty"
	codeFlashNotActive       = "flash_not_active"
	codeFlashEnded           = "flash_ended"
)

// promotionError đổi lỗi nghiệp vụ của mã giảm giá (M2, Task M2-02, M2-14) và chiến dịch giảm giá web (M5, Task 452), quà sinh nhật (Task 468), đợt flash sale (Task 199, 200)
// sang mã HTTP. RejectError có thân riêng (kèm
// reason) ở detailedError.
func promotionError(err error) (status int, code string, ok bool) {
	if status, code, ok = pointsError(err); ok {
		return status, code, true
	}
	return matchError(err, []errorMapping{
		{promotion.ErrCouponRejected, http.StatusUnprocessableEntity, codeCouponRejected},
		{promotion.ErrCouponLockedAfterUse, http.StatusConflict, codeCouponLockedAfterUse},
		{promotion.ErrMaxUsesBelowUsed, http.StatusUnprocessableEntity, codeMaxUsesBelowUsed},
		{promotion.ErrCodeTaken, http.StatusConflict, codeCodeTaken},
		{promotion.ErrNotFound, http.StatusNotFound, codeNotFound},
		{promotion.ErrVersionConflict, http.StatusConflict, codeVersionConflict},
		{promotion.ErrInvalidInput, http.StatusBadRequest, codeInvalidInput},
		{promotion.ErrPreviewRequired, http.StatusUnprocessableEntity, codePreviewRequired},
		{promotion.ErrPercentTooHigh, http.StatusUnprocessableEntity, codePercentTooHigh},
		{promotion.ErrCampaignRunning, http.StatusConflict, codeCampaignRunning},
		{promotion.ErrBatchConflict, http.StatusUnprocessableEntity, codeBatchConflict},
		{promotion.ErrBatchManagedByWebsite, http.StatusConflict, codeBatchManagedByWeb},
		{promotion.ErrRunInProgress, http.StatusConflict, codeRunInProgress},
		{promotion.ErrInvalidGiftSettings, http.StatusUnprocessableEntity, codeInvalidGiftSettings},
		{promotion.ErrNotEditable, http.StatusUnprocessableEntity, codeNotEditable},
		{promotion.ErrNotADiscount, http.StatusUnprocessableEntity, codeNotADiscount},
		{promotion.ErrFlashItemExists, http.StatusUnprocessableEntity, codeAlreadyExists},
		{promotion.ErrFlashWindow, http.StatusUnprocessableEntity, codeInvalidFlashWindow},
		{promotion.ErrVariantNotForSale, http.StatusUnprocessableEntity, codeVariantNotForSale},
		{promotion.ErrFlashOverlap, http.StatusUnprocessableEntity, codeFlashOverlap},
		{promotion.ErrFlashEmpty, http.StatusUnprocessableEntity, codeFlashSaleEmpty},
		{promotion.ErrFlashNotActive, http.StatusConflict, codeFlashNotActive},
		{promotion.ErrFlashEnded, http.StatusUnprocessableEntity, codeFlashEnded},
		{promotion.ErrFlashInsufficient, http.StatusConflict, codeInsufficientStock},
	})
}

// pointsError đổi lỗi tích điểm: cài đặt ngoài khoảng (TD-1), khách không đủ điểm (TD-3), luật tiêu điểm trong đơn (TD-5).
func pointsError(err error) (status int, code string, ok bool) {
	return matchError(err, []errorMapping{
		{promotion.ErrSettingOutOfRange, http.StatusUnprocessableEntity, codeSettingOutOfRange},
		{promotion.ErrPointsInsufficient, http.StatusConflict, codePointsInsufficient},
		{promotion.ErrPointsDisabled, http.StatusUnprocessableEntity, codePointsDisabled},
		{promotion.ErrPointsBelowMin, http.StatusUnprocessableEntity, codePointsBelowMin},
		{promotion.ErrPointsOverLimit, http.StatusUnprocessableEntity, codePointsOverLimit},
	})
}

// redeemRefusals: lỗi tiêu điểm của lần tạo, sửa, mở lại đơn (trả cho client, không lưu theo khóa).
func redeemRefusals() []error {
	return []error{
		promotion.ErrPointsInsufficient, promotion.ErrPointsDisabled, promotion.ErrPointsBelowMin, promotion.ErrPointsOverLimit,
	}
}

// pointsDetail: khách không đủ điểm kèm số đang có, tiêu quá mức của đơn kèm số tối đa.
func pointsDetail(err error) (errorBody, int, bool) {
	var (
		short *promotion.PointsInsufficientError
		over  *promotion.PointsOverLimitError
	)
	switch {
	case errors.As(err, &short):
		return errorBody{Error: codePointsInsufficient, Balance: &short.Balance}, http.StatusConflict, true
	case errors.As(err, &over):
		return errorBody{Error: codePointsOverLimit, MaxPoints: &over.MaxPoints}, http.StatusUnprocessableEntity, true
	default:
		return errorBody{}, 0, false
	}
}

// promotionDetail: lỗi promotion có thân riêng: mã bị từ chối kèm lý do, danh sách mã trùng của đợt tự nhập (KM-1), món
// flash sale thiếu hàng, ô cài đặt tích điểm ngoài khoảng, lỗi điểm (pointsDetail).
func promotionDetail(err error) (errorBody, int, bool) {
	if e, ok := errors.AsType[*promotion.RejectError](err); ok {
		reason := string(e.Reason)
		return errorBody{Error: codeCouponRejected, Reason: &reason}, http.StatusUnprocessableEntity, true
	}
	if e, ok := errors.AsType[*promotion.CodesTakenError](err); ok {
		return errorBody{Error: codeCodeTaken, Codes: e.Codes}, http.StatusConflict, true
	}
	if e, ok := errors.AsType[*promotion.SettingOutOfRangeError](err); ok {
		return errorBody{Error: codeSettingOutOfRange, Field: &e.Field}, http.StatusUnprocessableEntity, true
	}
	if body, status, ok := pointsDetail(err); ok {
		return body, status, true
	}
	return flashShortageDetail(err)
}

// flashShortageDetail: thiếu hàng khi lên lịch, thêm suất đợt flash sale (Task 200) → 409 insufficient_stock kèm mọi
// món thiếu.
func flashShortageDetail(err error) (errorBody, int, bool) {
	e, ok := errors.AsType[*promotion.FlashShortageError](err)
	if !ok {
		return errorBody{}, 0, false
	}
	items := make([]flashShortageBody, 0, len(e.Items))
	for _, it := range e.Items {
		items = append(items, flashShortageBody{
			VariantID: it.VariantID.String(), SKU: it.SKU, Need: it.Need, Sellable: it.Sellable,
		})
	}
	return errorBody{Error: codeInsufficientStock, Shortages: items}, http.StatusConflict, true
}

// flashShortageBody là FlashShortage của hợp đồng.
type flashShortageBody struct {
	VariantID string `json:"variantId"`
	SKU       string `json:"sku"`
	Need      int    `json:"need"`
	Sellable  int    `json:"sellable"`
}
