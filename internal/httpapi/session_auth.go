package httpapi

import (
	"context"
	"errors"
	"net/http"
	"net/netip"
	"time"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/config"
)

// Hai cookie của đăng nhập bằng mật khẩu (ADR-53 quyết định 5, 7, 11). Tiền tố __Host- bắt trình duyệt đòi Secure, Path=/
// và cấm Domain, nên trang anh em cùng tên miền gốc không đặt đè được.
const (
	sessionCookie = "__Host-crm_session"
	deviceCookie  = "__Host-crm_device"
)

// Nhịp kiểm lại phiên của luồng SSE, và thời gian giữ luồng khi database lỗi tạm.
const (
	streamCheckEvery   = 10 * time.Second
	streamCheckTimeout = 5 * time.Second
	streamErrorGrace   = 30 * time.Second
)

// passwordMode: nhân viên đăng nhập bằng mật khẩu (STAFF_AUTH=password). Chỉ đọc lúc dựng máy chủ (chain, newMux) và ở
// getMe; không rẽ theo nội dung yêu cầu.
func passwordMode(d Deps) bool { return d.Config.StaffAuth == config.StaffAuthPassword }

// staffAuth chọn đúng một cách nhận ra nhân viên: thẻ Access, hoặc cookie phiên.
func staffAuth(d Deps, next http.Handler) http.Handler {
	if passwordMode(d) {
		return sessionAuth(d, next)
	}
	return auth(d, next)
}

// sessionAuth đọc cookie phiên, nạp nhân viên và quyền từ database ở mỗi yêu cầu. Thẻ Access bị bỏ qua. Thiếu, sai, hết
// phiên hay tài khoản bị khóa → 401 login_required, trước chống trùng và handler: màn hình đăng nhập lại rồi gửi lại đúng
// lệnh cũ được.
func sessionAuth(d Deps, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		value := cookieValue(r, sessionCookie)
		if d.StaffLogin == nil || value == "" {
			writeError(w, r, http.StatusUnauthorized, codeLoginRequired)
			return
		}
		u, err := d.StaffLogin.LoadSession(r.Context(), value)
		withCaller(d, w, r, next, u, err)
	})
}

func cookieValue(r *http.Request, name string) string {
	c, err := r.Cookie(name)
	if err != nil {
		return ""
	}
	return c.Value
}

// loginCookie là một cookie đăng nhập: một bộ cờ ở mọi môi trường, không có nhánh bỏ Secure cho dev. maxAge ≤ 0: xóa.
func loginCookie(name, value string, maxAge time.Duration) *http.Cookie {
	seconds := int(maxAge.Seconds())
	if seconds <= 0 {
		seconds = -1
	}
	return &http.Cookie{
		Name: name, Value: value, Path: "/", MaxAge: seconds,
		Secure: true, HttpOnly: true, SameSite: http.SameSiteStrictMode,
	}
}

// loginIP là địa chỉ để đếm lần đăng nhập sai: chỉ Cf-Connecting-Ip. Thiếu hay sai header: dev, test dùng địa chỉ kết nối;
// môi trường khác trả địa chỉ rỗng (mọi yêu cầu như vậy chung một chỗ đếm) và ghi chỉ số để thấy cấu hình sai.
func loginIP(d Deps, r *http.Request) netip.Addr {
	if ip, err := netip.ParseAddr(r.Header.Get(clientIPHeader)); err == nil {
		return ip
	}
	if d.Config.Env == "dev" || d.Config.Env == "test" {
		if ap, err := netip.ParseAddrPort(r.RemoteAddr); err == nil {
			return ap.Addr()
		}
	}
	d.StaffLogin.Count(identity.MetricLoginNoIP)
	return netip.Addr{}
}

// streamCheck là phép kiểm lại của một luồng SSE ở chế độ password: phiên hết hay bị đóng, người dùng bị khóa, quyền hay
// phạm vi kho, Page khác lúc mở luồng → false (đóng luồng; nối lại là có quyền mới, hoặc 401). Không tính là đang dùng
// phiên. Database lỗi tạm thì giữ luồng, quá streamErrorGrace thì đóng.
func streamCheck(d Deps, cookie string, opened identity.AuthUser) func(context.Context) bool {
	now := d.Now
	if now == nil {
		now = time.Now
	}
	lastOK := now()
	return func(ctx context.Context) bool {
		ctx, cancel := context.WithTimeout(ctx, streamCheckTimeout)
		defer cancel()
		u, err := d.StaffLogin.CheckSession(ctx, cookie)
		switch {
		case errors.Is(err, identity.ErrNoSession):
			return false
		case err != nil:
			return now().Sub(lastOK) < streamErrorGrace
		}
		lastOK = now()
		return u.SameAccess(opened)
	}
}
