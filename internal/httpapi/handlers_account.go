package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// operationId của các route tài khoản (PQ-8, ADR-53).
const (
	opCreateStaff      = "createStaff"
	opResetPassword    = "resetStaffPassword"
	opGetMyAccount     = "getMyAccount"
	opUpdateMyAccount  = "updateMyAccount"
	opChangeMyPassword = "changeMyPassword"
)

// hashPassword băm mật khẩu ngoài transaction. Hết chỗ băm → 503 retry_later.
func (h *handler) hashPassword(ctx context.Context, username, password string) (string, error) {
	hash, err := h.d.Hasher.HashPassword(ctx, username, password)
	if errors.Is(err, identity.ErrHashBusy) {
		return "", fmt.Errorf("%w: %w", db.ErrRetryLater, err)
	}
	return hash, err //nolint:wrapcheck // sentinel của identity
}

// createAccount là createStaff với thân có mật khẩu: người, tên đăng nhập, mật khẩu, nhóm và kho trong một transaction.
func (h *handler) createAccount(ctx context.Context, req *gen.CreateStaffRequest) (*gen.StaffMember, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	if req.Email.Set { // tài khoản mới tự thêm email sau, ở màn của mình
		return nil, identity.ErrAccountInput
	}
	in, err := identity.CheckAccount(u, identity.AccountInput{
		Username: req.Username.Value, DisplayName: req.DisplayName, HasWarehouses: req.WarehouseIds.Set,
		AccessInput: identity.AccessInput{RoleKey: req.RoleKey.Value, WarehouseIDs: req.WarehouseIds.Value},
	})
	if err != nil {
		return nil, err //nolint:wrapcheck // sentinel của identity
	}
	hash, err := h.hashPassword(ctx, in.Username, req.Password.Value)
	if err != nil {
		return nil, err
	}
	return h.staffWrite(ctx, http.StatusCreated, "identity.user.create", func(tx pgx.Tx, u identity.AuthUser) (identity.Change, error) {
		return identity.CreateAccount(ctx, tx, u, in, hash)
	})
}

// ResetStaffPassword (PUT /api/v1/identity/staff/{id}/password, identity.users.manage): đặt lại mật khẩu cho nhân viên,
// đóng mọi phiên và xóa mọi máy quen của người đó (luật ở identity.ResetPassword).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ResetStaffPassword(ctx context.Context, req *gen.ResetStaffPasswordRequest, params gen.ResetStaffPasswordParams) (gen.ResetStaffPasswordRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	var username string
	err := tenancy.WithTenant(ctx, h.d.DB, u.TenantID, func(tx pgx.Tx) (err error) {
		username, err = identity.CheckReset(ctx, tx, u, params.ID)
		return err //nolint:wrapcheck // sentinel của identity
	}, db.TxAPIRead)
	if err != nil {
		return nil, fmt.Errorf("kiểm trước khi đặt lại mật khẩu: %w", err)
	}
	hash, err := h.hashPassword(ctx, username, req.Password)
	if err != nil {
		return nil, err
	}
	return h.staffWrite(ctx, http.StatusOK, "identity.password.reset", func(tx pgx.Tx, u identity.AuthUser) (identity.Change, error) {
		return identity.ResetPassword(ctx, tx, u, params.ID, hash)
	})
}

// CheckStaffUsername (GET /api/v1/identity/users/username-check, identity.users.manage): như CheckStaffEmail cho tên đăng
// nhập. Tên sai dạng → 422 invalid_input.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CheckStaffUsername(ctx context.Context, params gen.CheckStaffUsernameParams) (gen.CheckStaffUsernameRes, error) {
	return h.checkLoginName(ctx, params.Username, identity.CheckUsername)
}

// checkLoginName chạy check (email hay tên đăng nhập) trong một transaction chỉ đọc của tenant người gọi.
func (h *handler) checkLoginName(ctx context.Context, name string,
	check func(context.Context, pgx.Tx, identity.AuthUser, string) (identity.LoginNameCheck, error),
) (*gen.StaffEmailCheck, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	var c identity.LoginNameCheck
	err := tenancy.WithTenant(ctx, h.d.DB, u.TenantID, func(tx pgx.Tx) (err error) {
		c, err = check(ctx, tx, u, name)
		return err
	}, db.TxAPIRead)
	if err != nil {
		return nil, fmt.Errorf("kiểm email, tên đăng nhập: %w", err)
	}
	return &gen.StaffEmailCheck{Taken: c.Taken, DisplayName: nonEmpty(c.DisplayName)}, nil
}

// GetMyAccount (GET /api/v1/me/account): tài khoản của chính người gọi.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetMyAccount(ctx context.Context) (gen.GetMyAccountRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	var a identity.Account
	err := tenancy.WithTenant(ctx, h.d.DB, u.TenantID, func(tx pgx.Tx) (err error) {
		a, err = identity.GetAccount(ctx, tx, u.UserID)
		return err //nolint:wrapcheck // identity đã bọc
	}, db.TxAPIRead)
	if err != nil {
		return nil, fmt.Errorf("đọc tài khoản của mình: %w", err)
	}
	return accountOut(a), nil
}

// UpdateMyAccount (PUT /api/v1/me/account): sửa tên, email, SĐT của chính người gọi. Nhật ký chỉ ghi tên các trường đã
// đổi, không ghi giá trị.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) UpdateMyAccount(ctx context.Context, req *gen.UpdateMyAccountRequest, _ gen.UpdateMyAccountParams) (gen.UpdateMyAccountRes, error) {
	in := identity.Account{DisplayName: req.DisplayName, Email: req.Email}
	if raw := strings.TrimSpace(req.Phone); raw != "" {
		phone, err := customer.NormalizePhone(raw)
		if err != nil {
			return nil, fmt.Errorf("SĐT nhân viên: %w", err)
		}
		in.Phone = phone
	}
	return identityWrite(ctx, h, http.StatusOK, "identity.account.update", "identity.user",
		func(tx pgx.Tx, u identity.AuthUser) (written[gen.MyAccount], error) {
			a, fields, err := identity.UpdateAccount(ctx, tx, u, in)
			return written[gen.MyAccount]{
				entityID: u.UserID, after: map[string]any{"fields": fields}, out: accountOut(a), unchanged: len(fields) == 0,
			}, err //nolint:wrapcheck // identity đã bọc
		})
}

func accountOut(a identity.Account) *gen.MyAccount {
	return &gen.MyAccount{Username: a.Username, DisplayName: a.DisplayName, Email: a.Email, Phone: string(a.Phone)}
}

// changeMyPassword (PUT /api/v1/me/password) là handler riêng như login: đọc cookie máy và địa chỉ, trả Retry-After khi hết
// lượt. So mật khẩu cũ và băm mật khẩu mới xong rồi mới mở transaction ghi; bị từ chối thì khóa chống trùng được trả lại,
// gửi lại là một lần thử mới.
func changeMyPassword(d Deps) http.Handler {
	return staffHandler(d, func(w http.ResponseWriter, r *http.Request, u identity.AuthUser) {
		current, next, err := readPasswords(r)
		if err != nil {
			writeBodyError(w, r, err)
			return
		}
		change, err := d.StaffLogin.PreparePasswordChange(r.Context(), u, identity.PasswordChangeInput{
			Current: current, Next: next, DeviceCookie: logging.Secret(cookieValue(r, deviceCookie)), IP: loginIP(d, r),
		})
		if err != nil {
			writeLoginError(d, w, r, err)
			return
		}
		var refused error
		err = WriteTx(r.Context(), d, u.TenantID, func(tx pgx.Tx) (int, any, bool, error) { //nolint:contextcheck // fn của WriteTx (kế hoạch) không nhận ctx; dùng ctx của yêu cầu
			refused = nil // fn có thể chạy lại
			err := change.Apply(r.Context(), tx, d.StaffLogin.Now(), RequestID(r.Context()))
			if errors.Is(err, identity.ErrWrongPassword) || errors.Is(err, identity.ErrLocked) {
				refused = err
				return 0, nil, false, nil
			}
			if err != nil {
				return 0, nil, false, err //nolint:wrapcheck // identity đã bọc
			}
			return http.StatusNoContent, nil, true, nil
		})
		if err = errors.Join(err, refused); err != nil {
			writeHandlerError(d, w, r, err)
			return
		}
		change.Done()
	})
}

// readPasswords đọc thân JSON {current, next}; lỗi không mang nội dung thân.
func readPasswords(r *http.Request) (current, next logging.Secret, err error) {
	raw, err := io.ReadAll(r.Body)
	if err != nil {
		return "", "", fmt.Errorf("đọc thân đổi mật khẩu: %w", err)
	}
	var body struct {
		Current *string `json:"current"`
		Next    *string `json:"next"`
	}
	if json.Unmarshal(raw, &body) != nil || body.Current == nil || body.Next == nil {
		return "", "", errBadLoginBody
	}
	return logging.Secret(*body.Current), logging.Secret(*body.Next), nil
}

// writeBodyError đổi lỗi đọc thân của các handler riêng: quá giới hạn → 413, còn lại → 400.
func writeBodyError(w http.ResponseWriter, r *http.Request, err error) {
	if _, tooLarge := errors.AsType[*http.MaxBytesError](err); tooLarge {
		writeError(w, r, http.StatusRequestEntityTooLarge, codeBodyTooLarge)
		return
	}
	writeError(w, r, http.StatusBadRequest, codeBadRequest)
}
