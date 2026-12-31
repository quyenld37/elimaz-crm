package httpapi

// Bảng đổi lỗi của vùng cash sang mã HTTP (Task 441: mỗi vùng một tệp errors_<vùng>.go; thêm lỗi cho vùng chỉ sửa tệp
// này và x-error-codes của openapi.yaml khi có mã mới; thứ tự kiểm giữa các vùng ở domainErrorMappers, errors.go).

import (
	"errors"
	"net/http"

	"elimaz.com.vn/crm/internal/modules/cash"
)

// Mã lỗi chỉ vùng cash trả.
const (
	codeStatementDuplicate  = "statement_duplicate"
	codeStatementChanged    = "statement_changed"
	codeStatementNoPosting  = "statement_nothing_to_post"
	codeCODLockedByShipment = "cod_locked_by_shipment"
	codeRefundExceeds       = "refund_exceeds_remaining"
	codeExchangeCreditWait  = "exchange_credit_pending"
	codePayAccountNotReady  = "payment_account_not_ready"
	codePayMethodOff        = "payment_method_unavailable"
	codePayLinkOff          = "payment_link_disabled"
	codePayLinkUnavailable  = "payment_link_unavailable"
	codePayJustReceived     = "payment_just_received"
	codeOrderAlreadyPaid    = "order_already_paid"
	codeRefundNotOpen       = "refund_not_open"
	codePayProviderDown     = "payment_provider_unavailable"
)

// cashError đổi lỗi nghiệp vụ của tiền, bảng kê COD (M3, Task M3-31) sang mã HTTP, rồi lỗi phiếu thu, nghĩa vụ hoàn
// (paymentsError). Tài khoản hãng, bảng kê không có hay của tenant khác: 404 (không cho biết là có).
// DuplicateStatementError có thân riêng ở detailedError.
func cashError(err error) (status int, code string, ok bool) {
	if s, c, ok := matchError(err, []errorMapping{
		{cash.ErrCarrierAccountNotFound, http.StatusNotFound, codeNotFound},
		{cash.ErrStatementNotFound, http.StatusNotFound, codeNotFound},
		{cash.ErrStatementChanged, http.StatusConflict, codeStatementChanged},
		{cash.ErrStatementNothingToPost, http.StatusConflict, codeStatementNoPosting},
		{cash.ErrShipmentNotFound, http.StatusNotFound, codeNotFound},
		{cash.ErrUnknownStatementFormat, http.StatusUnprocessableEntity, codeInvalidInput},
		{cash.ErrStatementDateInFuture, http.StatusUnprocessableEntity, codeInvalidInput},
		{cash.ErrStatementNoteTooLong, http.StatusUnprocessableEntity, codeInvalidInput},
		{cash.ErrStatementFileNotReady, http.StatusConflict, codeFileNotReady},
		{cash.ErrInvalidInput, http.StatusBadRequest, codeInvalidInput},
		// Điều chỉnh COD (Task M3-33): ErrPreviewStale đứng trước ErrAdjustmentBlocked, ErrAdjustTargetNotFound (lúc ghi
		// hai lỗi đó bọc thêm ErrPreviewStale).
		{cash.ErrPreviewStale, http.StatusConflict, codePreviewStale},
		{cash.ErrAdjustReasonRequired, http.StatusUnprocessableEntity, codeInvalidInput},
		{cash.ErrAdjustmentInvalid, http.StatusUnprocessableEntity, codeInvalidInput},
		{cash.ErrAdjustTargetNotFound, http.StatusNotFound, codeNotFound},
		{cash.ErrAdjustmentBlocked, http.StatusConflict, codeInvalidTransition},
		{cash.ErrAlreadyReversed, http.StatusConflict, codeInvalidTransition},
		{cash.ErrReconcileRunNotFound, http.StatusNotFound, codeNotFound},
	}); ok {
		return s, c, true
	}
	return paymentsError(err)
}

// paymentsError đổi lỗi của phiếu thu, nghĩa vụ hoàn (M3, Task M3-30), cấu hình thanh toán (TT-3) sang mã HTTP; cashError gọi khi không khớp lỗi
// bảng kê. Đơn, nghĩa vụ không có hay của tenant khác: 404.
func paymentsError(err error) (status int, code string, ok bool) {
	// Hỏi nhà cung cấp theo lệnh của nhân viên (TT-6). Khóa bị từ chối cũng là "chưa hỏi được": màn chỉ cần biết thử lại sau;
	// khóa sai thấy ở Cài đặt → Thanh toán (Kiểm tra kết nối).
	if errors.Is(err, cash.ErrProviderUnavailable) || errors.Is(err, cash.ErrProviderRejected) {
		return http.StatusServiceUnavailable, codePayProviderDown, true
	}
	return matchError(err, []errorMapping{
		{cash.ErrOrderNotFound, http.StatusNotFound, codeNotFound},
		{cash.ErrObligationNotFound, http.StatusNotFound, codeNotFound},
		{cash.ErrCODLockedByShipment, http.StatusConflict, codeCODLockedByShipment},
		{cash.ErrPaymentNotAllowed, http.StatusConflict, codeInvalidTransition},
		{cash.ErrObligationClosed, http.StatusConflict, codeInvalidTransition},
		{cash.ErrRefundAccountChanged, http.StatusConflict, codeVersionConflict},
		{cash.ErrPaymentExceedsTotal, http.StatusConflict, codePaymentExceedsTotal},
		{cash.ErrPrepaidExceedsTotal, http.StatusUnprocessableEntity, codePaymentExceedsTotal},
		{cash.ErrPrepaidBelowBankReceipts, http.StatusUnprocessableEntity, codePrepaidBelowReceipts},
		{cash.ErrRefundExceedsRemaining, http.StatusConflict, codeRefundExceeds},
		{cash.ErrReasonRequired, http.StatusUnprocessableEntity, codeInvalidInput},
		{cash.ErrExchangeCreditPending, http.StatusConflict, codeExchangeCreditWait},
		// Cài đặt thanh toán, tài khoản nhà cung cấp (TT-3).
		{cash.ErrProviderAccountNotFound, http.StatusNotFound, codeNotFound},
		{cash.ErrProviderAccountExists, http.StatusConflict, codeAlreadyExists},
		{cash.ErrPaymentConfigInvalid, http.StatusUnprocessableEntity, codeInvalidInput},
		{cash.ErrPaymentConfigConflict, http.StatusConflict, codeVersionConflict},
		{cash.ErrPaymentAccountNotReady, http.StatusConflict, codePayAccountNotReady},
		{cash.ErrPaymentMethodUnavailable, http.StatusConflict, codePayMethodOff},
		// Link thanh toán, Chuyển sang COD (TT-8).
		{cash.ErrPaymentLinkDisabled, http.StatusConflict, codePayLinkOff},
		{cash.ErrPaymentLinkUnavailable, http.StatusConflict, codePayLinkUnavailable},
		{cash.ErrPaymentJustReceived, http.StatusConflict, codePayJustReceived},
		{cash.ErrPaymentLinkNotFound, http.StatusNotFound, codeNotFound},
		{cash.ErrKeysMissing, http.StatusServiceUnavailable, codeKeysMissing},
		// Xử lý tay giao dịch ở Cần xử lý (TT-7).
		{cash.ErrBankTxnNotFound, http.StatusNotFound, codeNotFound},
		{cash.ErrBankTxnChanged, http.StatusConflict, codeVersionConflict},
		{cash.ErrBankTxnState, http.StatusConflict, codeInvalidTransition},
		{cash.ErrOrderAlreadyPaid, http.StatusConflict, codeOrderAlreadyPaid},
		{cash.ErrRefundNotOpen, http.StatusConflict, codeRefundNotOpen},
	})
}
