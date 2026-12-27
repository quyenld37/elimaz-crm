package httpapi

// Bảng đổi lỗi của vùng identity sang mã HTTP (Task 441: mỗi vùng một tệp errors_<vùng>.go; thêm lỗi cho vùng chỉ sửa tệp
// này và x-error-codes của openapi.yaml khi có mã mới; thứ tự kiểm giữa các vùng ở domainErrorMappers, errors.go).

import (
	"net/http"

	"elimaz.com.vn/crm/internal/modules/identity"
)

// Mã lỗi chỉ vùng identity trả.
const (
	codeCannotModifySelf  = "cannot_modify_self"
	codeGrantExceedsActor = "grant_exceeds_actor"
	codeLastOwner         = "last_owner"
	codeEmailTaken        = "email_taken"
	codeOwnerRoleLocked   = "owner_role_locked"
	codeRoleArchived      = "role_archived"
	codeRoleNameTaken     = "role_name_taken"
	codeRolesFixed        = "roles_fixed"
	codeUnknownPermission = "unknown_permission"
	codeFunctionLocked    = "function_locked"
	// Khóa dịch vụ (Task 189).
	codeIPNotAllowed        = "ip_not_allowed"
	codePermissionNotForKey = "permission_not_allowed_for_key"
	// Đăng nhập bằng mật khẩu (ADR-53).
	codeLoginFailed   = "login_failed"
	codeLoginRequired = "login_required"
	// Tài khoản đăng nhập (PQ-8, ADR-53).
	codePasswordPolicy  = "password_policy"
	codeUsernameMissing = "username_missing"
	codeUsernameTaken   = "username_taken"
	codeWrongPassword   = "wrong_password"
)

// identityError đổi lỗi nghiệp vụ của quản lý nhân viên (PQ07) và vai trò (M1-56) sang mã HTTP. ErrLocked ở đây là người thao tác vừa bị
// khóa giữa lúc xác thực và lúc ghi: như bước xác thực, 403 forbidden. ErrStaffNotFound: không có hoặc của tenant
// khác, không cho biết là có.
func identityError(err error) (status int, code string, ok bool) {
	if status, code, ok = accountError(err); ok {
		return status, code, true
	}
	return matchError(err, []errorMapping{
		{identity.ErrSelfModify, http.StatusForbidden, codeCannotModifySelf},
		{identity.ErrGrantExceedsActor, http.StatusForbidden, codeGrantExceedsActor},
		{identity.ErrLocked, http.StatusForbidden, codeForbidden},
		{identity.ErrLastOwner, http.StatusConflict, codeLastOwner},
		{identity.ErrEmailTaken, http.StatusConflict, codeEmailTaken},
		{identity.ErrVersionConflict, http.StatusConflict, codeVersionConflict},
		{identity.ErrStaffNotFound, http.StatusNotFound, codeNotFound},
		{identity.ErrInvalidInput, http.StatusBadRequest, codeInvalidInput},
		{identity.ErrViewLimits, http.StatusUnprocessableEntity, codeInvalidInput},
		{identity.ErrOwnerRoleLocked, http.StatusConflict, codeOwnerRoleLocked},
		{identity.ErrRolesFixed, http.StatusUnprocessableEntity, codeRolesFixed},
		{identity.ErrRoleArchived, http.StatusConflict, codeRoleArchived},
		{identity.ErrRoleNameTaken, http.StatusConflict, codeRoleNameTaken},
		{identity.ErrUnknownPermission, http.StatusUnprocessableEntity, codeUnknownPermission},
		{identity.ErrFunctionLocked, http.StatusUnprocessableEntity, codeFunctionLocked},
		{identity.ErrRoleNotFound, http.StatusNotFound, codeNotFound},
		// Khóa dịch vụ (Task 189): khóa sai, đã thu hồi → 401 như thiếu khóa (không cho biết khóa có hay không).
		{identity.ErrInvalidKey, http.StatusUnauthorized, codeUnauthenticated},
		{identity.ErrRevoked, http.StatusUnauthorized, codeUnauthenticated},
		{identity.ErrIPNotAllowed, http.StatusForbidden, codeIPNotAllowed},
		{identity.ErrPermissionNotForKey, http.StatusUnprocessableEntity, codePermissionNotForKey},
		{identity.ErrServiceKeyNotFound, http.StatusNotFound, codeNotFound},
	})
}

// accountError đổi lỗi đăng nhập và tài khoản nhân viên (ADR-53) sang mã HTTP.
func accountError(err error) (status int, code string, ok bool) {
	return matchError(err, []errorMapping{
		// Đăng nhập bằng mật khẩu (ADR-53).
		{identity.ErrLoginFailed, http.StatusUnauthorized, codeLoginFailed},
		{identity.ErrNoSession, http.StatusUnauthorized, codeLoginRequired},
		{identity.ErrSessionNotFound, http.StatusNotFound, codeNotFound},
		// Tài khoản đăng nhập (PQ-8, ADR-53). Sai mật khẩu hiện tại không dùng 401: phiên vẫn còn.
		{identity.ErrAccountInput, http.StatusUnprocessableEntity, codeInvalidInput},
		{identity.ErrPasswordPolicy, http.StatusUnprocessableEntity, codePasswordPolicy},
		{identity.ErrWrongPassword, http.StatusUnprocessableEntity, codeWrongPassword},
		{identity.ErrNoUsername, http.StatusConflict, codeUsernameMissing},
		{identity.ErrUsernameTaken, http.StatusConflict, codeUsernameTaken},
	})
}
