package httpapi

// Bảng đổi lỗi của hóa đơn điện tử (invoice) sang mã HTTP (luật Task 441).

import (
	"errors"
	"net/http"

	"elimaz.com.vn/crm/internal/modules/invoice"
)

// Mã lỗi chỉ hóa đơn điện tử trả.
const (
	codeInvoiceEntityMissing   = "invoice_entity_missing"
	codeInvoiceProviderUnknown = "invoice_provider_unknown"
	codeInvoiceTaxCodeInvalid  = "invoice_tax_code_invalid"
	codeInvoiceSeriesInvalid   = "invoice_series_invalid"
	codeInvoiceNameTaken       = "invoice_name_taken"
	codeInvoiceNameInactive    = "invoice_name_inactive"
	// HD-3: hóa đơn nháp.
	codeInvoiceOrderNotDelivered = "invoice_order_not_delivered"
	codeInvoiceOrderBeforeStart  = "invoice_order_before_start"
	codeInvoiceOrderUnsupported  = "invoice_order_unsupported"
	codeInvoiceEntityInactive    = "invoice_entity_inactive"
	codeInvoiceIssuedLocked      = "invoice_issued_locked"
	// HD-4: phát hành, tải tệp.
	codeInvoiceNotIssued           = "invoice_not_issued"
	codeInvoiceIssuingInProgress   = "invoice_issuing_in_progress"
	codeInvoiceProviderUnavailable = "invoice_provider_unavailable"
)

func invoiceError(err error) (status int, code string, ok bool) {
	if errors.Is(err, invoice.ErrSettingOutOfRange) {
		return http.StatusUnprocessableEntity, codeSettingOutOfRange, true
	}
	return matchError(err, []errorMapping{
		{invoice.ErrVersionConflict, http.StatusConflict, codeVersionConflict},
		{invoice.ErrEntityMissing, http.StatusNotFound, codeInvoiceEntityMissing},
		{invoice.ErrProviderUnknown, http.StatusUnprocessableEntity, codeInvoiceProviderUnknown},
		{invoice.ErrTaxCodeInvalid, http.StatusUnprocessableEntity, codeInvoiceTaxCodeInvalid},
		{invoice.ErrSeriesInvalid, http.StatusUnprocessableEntity, codeInvoiceSeriesInvalid},
		{invoice.ErrKeysMissing, http.StatusServiceUnavailable, codeKeysMissing},
		{invoice.ErrNameTaken, http.StatusConflict, codeInvoiceNameTaken},
		{invoice.ErrNameInactive, http.StatusConflict, codeInvoiceNameInactive},
		{invoice.ErrNameNotFound, http.StatusNotFound, codeNotFound},
		{invoice.ErrVariantNotFound, http.StatusNotFound, codeNotFound},
		{invoice.ErrInvoiceNotFound, http.StatusNotFound, codeNotFound},
		{invoice.ErrOrderNotDelivered, http.StatusConflict, codeInvoiceOrderNotDelivered},
		{invoice.ErrOrderBeforeStart, http.StatusConflict, codeInvoiceOrderBeforeStart},
		{invoice.ErrOrderUnsupported, http.StatusConflict, codeInvoiceOrderUnsupported},
		{invoice.ErrEntityInactive, http.StatusConflict, codeInvoiceEntityInactive},
		{invoice.ErrIssuedLocked, http.StatusConflict, codeInvoiceIssuedLocked},
		{invoice.ErrNotIssued, http.StatusConflict, codeInvoiceNotIssued},
		{invoice.ErrIssuingInProgress, http.StatusConflict, codeInvoiceIssuingInProgress},
		{invoice.ErrProviderUnavailable, http.StatusBadGateway, codeInvoiceProviderUnavailable},
		{invoice.ErrTooMany, http.StatusUnprocessableEntity, codeSettingOutOfRange},
		// Tải tệp hóa đơn có SĐT người mua khi không có quyền xem SĐT (HD-4).
		{errForbiddenTarget, http.StatusForbidden, codeForbidden},
	})
}

func isInvoiceRefusal(err error) bool {
	_, _, ok := invoiceError(err)
	return ok
}

// invoiceDetail: ô cài đặt hóa đơn điện tử sai luật, kèm tên ô. 422.
func invoiceDetail(err error) (errorBody, int, bool) {
	if e, ok := errors.AsType[*invoice.SettingOutOfRangeError](err); ok {
		return errorBody{Error: codeSettingOutOfRange, Field: &e.Field}, http.StatusUnprocessableEntity, true
	}
	return errorBody{}, 0, false
}
