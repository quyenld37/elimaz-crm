package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/netip"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// operationId của các route chỉ có ở chế độ password.
const (
	opLogin           = "login"
	opLogout          = "logout"
	opListMySessions  = "listMySessions"
	opRevokeMySession = "revokeMySession"

	// loginBodyTimeout: đọc xong thân trong chừng này. Chưa giữ chỗ nào lúc đọc nên gửi nhỏ giọt không chiếm được gì.
	loginBodyTimeout = 10 * time.Second
)

// passwordOnly: route không tồn tại (404) ở chế độ access. Đổi email ở chế độ đó là đổi chính danh tính đăng nhập.
func passwordOnly(operationID string) bool {
	return slices.Contains([]string{
		opLogin, opLogout, opListMySessions, opRevokeMySession, opGetMyAccount, opUpdateMyAccount, opChangeMyPassword,
	}, operationID)
}

// login (POST /api/v1/auth/login) là handler riêng, không qua ogen: đặt hai cookie, có hạn đọc thân, và mọi kiểu sai ra
// đúng một câu trả lời. Origin và kích thước thân đã kiểm ở chain.
func login(d Deps) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if d.StaffLogin == nil {
			writeRetryLater(w, r)
			return
		}
		username, password, err := readLogin(w, r)
		if err != nil {
			writeBodyError(w, r, err)
			return
		}
		res, err := d.StaffLogin.Login(r.Context(), identity.LoginInput{
			Username: username, Password: password,
			DeviceCookie: logging.Secret(cookieValue(r, deviceCookie)), SessionCookie: logging.Secret(cookieValue(r, sessionCookie)),
			IP: loginIP(d, r), RequestID: RequestID(r.Context()),
		})
		if err != nil {
			writeLoginError(d, w, r, err)
			return
		}
		http.SetCookie(w, loginCookie(sessionCookie, string(res.Session), identity.SessionMaxAge))
		http.SetCookie(w, loginCookie(deviceCookie, string(res.Device), identity.DeviceMaxAge))
		w.WriteHeader(http.StatusNoContent)
	})
}

// readLogin đọc thân JSON {username, password}; lỗi không mang nội dung thân.
func readLogin(w http.ResponseWriter, r *http.Request) (username, password logging.Secret, err error) {
	rc := http.NewResponseController(w)
	_ = rc.SetReadDeadline(time.Now().Add(loginBodyTimeout)) // writer không hỗ trợ hạn (test): vẫn đọc
	raw, err := io.ReadAll(r.Body)
	_ = rc.SetReadDeadline(time.Time{})
	if err != nil {
		return "", "", fmt.Errorf("đọc thân đăng nhập: %w", err)
	}
	var body struct {
		Username *string `json:"username"`
		Password *string `json:"password"`
	}
	if json.Unmarshal(raw, &body) != nil || body.Username == nil || body.Password == nil {
		return "", "", errBadLoginBody
	}
	return logging.Secret(*body.Username), logging.Secret(*body.Password), nil
}

var errBadLoginBody = errors.New("httpapi: thân đăng nhập sai dạng")

func writeLoginError(d Deps, w http.ResponseWriter, r *http.Request, err error) {
	if e, ok := errors.AsType[*identity.RateLimitedError](err); ok {
		w.Header().Set("Retry-After", retryAfterSeconds(e.RetryAfter))
		writeError(w, r, http.StatusTooManyRequests, codeRateLimited)
		return
	}
	if errors.Is(err, identity.ErrHashBusy) {
		writeRetryLater(w, r)
		return
	}
	writeHandlerError(d, w, r, err)
}

// staffHandler bọc các handler riêng cần nhân viên đã xác thực.
func staffHandler(d Deps, fn func(http.ResponseWriter, *http.Request, identity.AuthUser)) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u, ok := authUser(r.Context())
		if !ok {
			writeHandlerError(d, w, r, errNoAuthUser)
			return
		}
		fn(w, r, u)
	})
}

// logout (POST /api/v1/auth/logout) đóng phiên đang dùng và xóa cookie phiên; cookie máy quen giữ lại. Handler riêng vì
// phải đặt cookie; vẫn qua chống trùng như mọi lệnh ghi.
func logout(d Deps) http.Handler {
	return staffHandler(d, func(w http.ResponseWriter, r *http.Request, u identity.AuthUser) {
		err := WriteTx(r.Context(), d, u.TenantID, func(tx pgx.Tx) (int, any, bool, error) { //nolint:contextcheck // fn của WriteTx (kế hoạch) không nhận ctx; dùng ctx của yêu cầu
			err := d.StaffLogin.RevokeSession(r.Context(), tx, u, u.SessionID, identity.RevokeReasonLogout, ipText(loginIP(d, r)), RequestID(r.Context()))
			if err != nil && !errors.Is(err, identity.ErrSessionNotFound) { // vừa bị đóng ở nơi khác: vẫn là đã đăng xuất
				return 0, nil, false, err //nolint:wrapcheck // identity đã bọc
			}
			return http.StatusNoContent, nil, true, nil
		})
		if err != nil {
			writeHandlerError(d, w, r, err)
			return
		}
		http.SetCookie(w, loginCookie(sessionCookie, "", 0))
	})
}

func ipText(a netip.Addr) string {
	if !a.IsValid() {
		return ""
	}
	return a.Unmap().WithZone("").String()
}

// ListMySessions (GET /api/v1/auth/sessions): các phiên đang mở của chính người gọi.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListMySessions(ctx context.Context) (gen.ListMySessionsRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	out := &gen.LoginSessionList{}
	err := tenancy.WithTenant(ctx, h.d.DB, u.TenantID, func(tx pgx.Tx) error {
		rows, err := h.d.StaffLogin.ListSessions(ctx, tx, u)
		if err != nil {
			return err //nolint:wrapcheck // identity đã bọc
		}
		out.Sessions = make([]gen.LoginSession, 0, len(rows))
		for _, s := range rows {
			ip := gen.OptString{}
			if s.IP != "" {
				ip.SetTo(s.IP)
			}
			out.Sessions = append(out.Sessions, gen.LoginSession{
				ID: s.ID, Current: s.Current, IP: ip, CreatedAt: s.CreatedAt, LastSeenAt: s.LastSeenAt, ExpiresAt: s.ExpiresAt,
			})
		}
		return nil
	}, db.TxAPIRead)
	if err != nil {
		return nil, fmt.Errorf("liệt kê phiên: %w", err)
	}
	return out, nil
}

// RevokeMySession (DELETE /api/v1/auth/sessions/{sessionId}): đóng một phiên của chính người gọi; phiên của người khác, đã
// đóng hay không có → 404.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) RevokeMySession(ctx context.Context, params gen.RevokeMySessionParams) (gen.RevokeMySessionRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	missing := false
	err := WriteTx(ctx, h.d, u.TenantID, func(tx pgx.Tx) (int, any, bool, error) {
		missing = false // fn có thể chạy lại
		err := h.d.StaffLogin.RevokeSession(ctx, tx, u, params.SessionId, identity.RevokeReasonByUser, "", RequestID(ctx))
		if errors.Is(err, identity.ErrSessionNotFound) {
			missing = true
			return 0, nil, false, nil
		}
		if err != nil {
			return 0, nil, false, err //nolint:wrapcheck // identity đã bọc
		}
		return http.StatusNoContent, nil, true, nil
	})
	switch {
	case err != nil:
		return nil, err
	case missing:
		return nil, identity.ErrSessionNotFound
	}
	return &gen.RevokeMySessionNoContent{}, nil
}
