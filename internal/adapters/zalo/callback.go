package zalo

import (
	"net/http"
	"net/url"
	"regexp"
)

// CallbackPath là Callback Url của OA trên host ingest (đặt trong trang app Zalo, cùng tiền tố đã xác thực tên miền).
const CallbackPath = "/hooks/zalo/oauth"

// callbackValueRe: code, oa_id, state chỉ gồm ký tự an toàn trong URL (Zalo cấp base64url, chữ số), tối đa 1000.
var callbackValueRe = regexp.MustCompile(`^[A-Za-z0-9_.~-]{1,1000}$`)

// RegisterOAuthCallback đăng ký GET /hooks/zalo/oauth vào mux của ingest: chuyển trình duyệt (302) về consoleURL (màn
// Kênh của CRM, nơi người dùng đã đăng nhập) kèm đúng ba tham số code, oa_id, state mà Zalo gửi; tham số khác bị bỏ,
// giá trị lạ → 400. Ingest không giữ khóa mã hóa nên không tự đổi mã: màn hình gọi API connect. consoleURL rỗng →
// không đăng ký.
func RegisterOAuthCallback(mux *http.ServeMux, consoleURL string) {
	if consoleURL == "" {
		return
	}
	mux.HandleFunc("GET "+CallbackPath, func(w http.ResponseWriter, r *http.Request) {
		in := r.URL.Query()
		out := url.Values{}
		for _, k := range []string{"code", "oa_id", "state", "error"} {
			v := in.Get(k)
			if v == "" {
				continue
			}
			if !callbackValueRe.MatchString(v) {
				http.Error(w, "tham số không hợp lệ", http.StatusBadRequest)
				return
			}
			out.Set(k, v)
		}
		target := consoleURL
		if len(out) > 0 {
			target += "?" + out.Encode()
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		http.Redirect(w, r, target, http.StatusFound)
	})
}
