package httpapi

// Bảng đổi lỗi của quầy bán hàng (pos) sang mã HTTP (luật Task 441).

import (
	"net/http"

	"elimaz.com.vn/crm/internal/modules/pos"
)

// Mã lỗi chỉ quầy trả.
const (
	codeShiftAlreadyOpen = "shift_already_open"
	codeShiftClosed      = "shift_closed"
	codeShiftChanged     = "shift_changed"
	codeNoteRequired     = "note_required"
)

func posError(err error) (status int, code string, ok bool) {
	return matchError(err, []errorMapping{
		{pos.ErrInvalidInput, http.StatusUnprocessableEntity, codeInvalidInput},
		{pos.ErrShiftNotFound, http.StatusNotFound, codeNotFound},
		{pos.ErrShiftAlreadyOpen, http.StatusConflict, codeShiftAlreadyOpen},
		{pos.ErrShiftClosed, http.StatusConflict, codeShiftClosed},
		{pos.ErrShiftChanged, http.StatusConflict, codeShiftChanged},
		{pos.ErrNoteRequired, http.StatusUnprocessableEntity, codeNoteRequired},
	})
}

func isPosRefusal(err error) bool {
	_, _, ok := posError(err)
	return ok
}
