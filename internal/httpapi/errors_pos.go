package httpapi

// Bảng đổi lỗi của quầy bán hàng (pos) sang mã HTTP (luật Task 441).

import (
	"errors"
	"net/http"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/modules/pos"
)

// Mã lỗi chỉ quầy trả.
const (
	codeShiftAlreadyOpen = "shift_already_open"
	codeShiftClosed      = "shift_closed"
	codeShiftChanged     = "shift_changed"
	codeNoteRequired     = "note_required"
	codeShiftNotOpen     = "shift_not_open"
	codeShiftStale       = "shift_stale"
	codePaymentShort     = "payment_short"

	codeRefundMismatch         = "refund_mismatch"
	codeReturnCreditUsed       = "return_credit_used"
	codeReturnCreditExceeds    = "return_credit_exceeds"
	codeReturnCreditOtherShift = "return_credit_other_shift"
	codeSaleFullyReturned      = "sale_fully_returned"
	codeFeeExceeds             = "fee_exceeds"
)

func posError(err error) (status int, code string, ok bool) {
	return matchError(err, []errorMapping{
		{pos.ErrInvalidInput, http.StatusUnprocessableEntity, codeInvalidInput},
		{pos.ErrShiftNotFound, http.StatusNotFound, codeNotFound},
		{pos.ErrShiftAlreadyOpen, http.StatusConflict, codeShiftAlreadyOpen},
		{pos.ErrShiftClosed, http.StatusConflict, codeShiftClosed},
		{pos.ErrShiftChanged, http.StatusConflict, codeShiftChanged},
		{pos.ErrNoteRequired, http.StatusUnprocessableEntity, codeNoteRequired},
		{pos.ErrShiftNotOpen, http.StatusConflict, codeShiftNotOpen},
		{pos.ErrShiftStale, http.StatusConflict, codeShiftStale},
		{pos.ErrPaymentShort, http.StatusUnprocessableEntity, codePaymentShort},
		{pos.ErrTotalsChanged, http.StatusConflict, codeQuoteChanged},
		{pos.ErrRefundMismatch, http.StatusUnprocessableEntity, codeRefundMismatch},
		{pos.ErrReturnNotFound, http.StatusNotFound, codeNotFound},
		{pos.ErrCreditUsed, http.StatusConflict, codeReturnCreditUsed},
		{pos.ErrCreditExceeds, http.StatusUnprocessableEntity, codeReturnCreditExceeds},
		{pos.ErrCreditOtherShift, http.StatusConflict, codeReturnCreditOtherShift},
		{order.ErrStoreSaleReturned, http.StatusConflict, codeSaleFullyReturned},
		{order.ErrReturnFeeExceeds, http.StatusUnprocessableEntity, codeFeeExceeds},
	})
}

// isPosRefusal: lỗi nghiệp vụ của lệnh ghi ở quầy. Lệnh bán, trả đi qua module đơn, khách, khuyến mãi nên có cả lỗi của tạo đơn.
func isPosRefusal(err error) bool {
	_, _, ok := posError(err)
	return ok || isOrderRefusal(err) || errors.Is(err, order.ErrDiscountForbidden) || errors.Is(err, customer.ErrCustomerDeleted)
}
