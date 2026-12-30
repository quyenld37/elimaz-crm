package httpapi

// Bảng đổi lỗi của hóa đơn điện tử (invoice) sang mã HTTP (luật Task 441).

import (
	"errors"
	"net/http"

	"elimaz.com.vn/crm/internal/modules/invoice"
)

func invoiceError(err error) (status int, code string, ok bool) {
	if errors.Is(err, invoice.ErrSettingOutOfRange) {
		return http.StatusUnprocessableEntity, codeSettingOutOfRange, true
	}
	return matchError(err, []errorMapping{{invoice.ErrVersionConflict, http.StatusConflict, codeVersionConflict}})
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
