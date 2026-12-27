package httpapi

// Bảng đổi lỗi của tài khoản đăng nhập (PQ-8, ADR-53) sang mã HTTP. Tệp riêng: dupl báo trùng khi sau bảng
// identityError còn một hàm khác.

import (
	"net/http"

	"elimaz.com.vn/crm/internal/modules/identity"
)

// Mã lỗi chỉ tài khoản đăng nhập trả.
const (
	codePasswordPolicy  = "password_policy"
	codeUsernameMissing = "username_missing"
	codeUsernameTaken   = "username_taken"
	codeWrongPassword   = "wrong_password"
)

// accountError đổi lỗi của tài khoản đăng nhập (PQ-8, ADR-53) sang mã HTTP. Sai mật khẩu hiện tại không dùng 401: phiên
// vẫn còn.
func accountError(err error) (status int, code string, ok bool) {
	return matchError(err, []errorMapping{
		{identity.ErrAccountInput, http.StatusUnprocessableEntity, codeInvalidInput},
		{identity.ErrPasswordPolicy, http.StatusUnprocessableEntity, codePasswordPolicy},
		{identity.ErrWrongPassword, http.StatusUnprocessableEntity, codeWrongPassword},
		{identity.ErrNoUsername, http.StatusConflict, codeUsernameMissing},
		{identity.ErrUsernameTaken, http.StatusConflict, codeUsernameTaken},
	})
}
