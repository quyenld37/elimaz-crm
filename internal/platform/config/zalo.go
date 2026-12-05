package config

import (
	"regexp"
	"strings"

	"elimaz.com.vn/crm/internal/platform/logging"
)

// Mặc định của kênh Zalo OA.
const (
	defaultZaloOpenAPIBaseURL = "https://openapi.zalo.me"
	defaultZaloOAuthBaseURL   = "https://oauth.zaloapp.com"
)

// ZaloConfig là cấu hình kênh Zalo OA (Task 670–672). Enabled khi vai trò có ít nhất một biến Zalo riêng của vai trò
// (zaloRoleVars: ingest ZALO_APP_ID, ZALO_OA_SECRET_KEY; api ZALO_APP_ID, ZALO_APP_SECRET, ZALO_OAUTH_REDIRECT_URL;
// worker ZALO_APP_ID, ZALO_APP_SECRET); khi đó mọi biến đó
// (và FIELD_ENC_KEYS ở api, worker) bắt buộc. Không bật: không nối adapter Zalo. SiteVerification không bật kênh.
type ZaloConfig struct {
	Enabled bool
	// AppID (ZALO_APP_ID, chỉ chữ số): app Zalo của CRM; ký webhook, đổi mã đăng nhập.
	AppID string
	// AppSecret (ZALO_APP_SECRET; api, worker): khóa bí mật của app (đổi, làm mới mã đăng nhập).
	AppSecret logging.Secret
	// OASecretKey (ZALO_OA_SECRET_KEY; ingest): ký webhook (X-ZEvent-Signature).
	OASecretKey logging.Secret
	// OAuthRedirectURL (ZALO_OAUTH_REDIRECT_URL; api, Task 673): Callback Url đã khai với Zalo (đường /hooks/zalo/oauth
	// của ingest).
	OAuthRedirectURL string
	// OAuthConsoleURL (ZALO_OAUTH_CONSOLE_URL; ingest, tùy chọn, Task 673): màn Kênh của CRM mà ingest chuyển trình duyệt
	// về sau khi Zalo quay lại Callback Url; rỗng thì ingest không phục vụ Callback Url.
	OAuthConsoleURL string
	// OpenAPIBaseURL (ZALO_OPENAPI_BASE_URL), OAuthBaseURL (ZALO_OAUTH_BASE_URL): gốc API; test đặt máy giả.
	OpenAPIBaseURL, OAuthBaseURL string
	// SiteVerification (ingest; ZALO_SITE_VERIFICATION, tùy chọn): mã xác thực tên miền Zalo cấp cho tiền tố URL của
	// ingest; có thì ingest phục vụ GET /zalo_verifier<mã>.html, rỗng thì không (Task 670).
	SiteVerification string
}

var (
	// zaloSiteCodeRe: mã xác thực nằm trong đường dẫn tệp, chỉ nhận chữ, số, "_", "-" (8–128 ký tự).
	zaloSiteCodeRe = regexp.MustCompile(`^[A-Za-z0-9_-]{8,128}$`)
	zaloAppIDRe    = regexp.MustCompile(`^[0-9]{6,32}$`)
)

// zaloRoleVars là các biến Zalo riêng của vai trò: có một biến thì kênh Zalo bật và mọi biến bắt buộc.
func zaloRoleVars(role Role) []string {
	switch role {
	case RoleIngest:
		return []string{"ZALO_APP_ID", "ZALO_OA_SECRET_KEY"}
	case RoleAPI:
		return []string{"ZALO_APP_ID", "ZALO_APP_SECRET", "ZALO_OAUTH_REDIRECT_URL"}
	case RoleWorker:
		return []string{"ZALO_APP_ID", "ZALO_APP_SECRET"}
	case RoleMigrate:
	}
	return nil
}

// zalo đọc biến Zalo của cfg.Role. Gọi sau khi đọc FIELD_ENC_KEYS.
func (r *reader) zalo(cfg *Config) {
	z := &cfg.Zalo
	z.OpenAPIBaseURL = r.urlOrDefault("ZALO_OPENAPI_BASE_URL", defaultZaloOpenAPIBaseURL)
	z.OAuthBaseURL = r.urlOrDefault("ZALO_OAUTH_BASE_URL", defaultZaloOAuthBaseURL)
	if cfg.Role == RoleIngest {
		r.zaloSiteVerification(z)
		if r.optional("ZALO_OAUTH_CONSOLE_URL") != "" {
			z.OAuthConsoleURL = r.httpURL("ZALO_OAUTH_CONSOLE_URL")
		}
	}
	vars := zaloRoleVars(cfg.Role)
	for _, k := range vars {
		if r.optional(k) != "" {
			z.Enabled = true
		}
	}
	if !z.Enabled {
		return
	}
	for _, k := range vars {
		r.required(k)
	}
	if cfg.Role != RoleIngest && cfg.FieldEncKeys == "" {
		r.problems = append(r.problems, "thiếu FIELD_ENC_KEYS (bắt buộc khi bật kênh Zalo: token OA mã hóa)")
	}
	z.AppID = r.optional("ZALO_APP_ID")
	if z.AppID != "" && !zaloAppIDRe.MatchString(z.AppID) {
		r.problems = append(r.problems, "ZALO_APP_ID chỉ gồm chữ số")
	}
	switch cfg.Role {
	case RoleIngest:
		z.OASecretKey = logging.Secret(r.zaloSecret("ZALO_OA_SECRET_KEY"))
	case RoleAPI, RoleWorker:
		z.AppSecret = logging.Secret(r.zaloSecret("ZALO_APP_SECRET"))
		if cfg.Role == RoleAPI {
			z.OAuthRedirectURL = r.httpURL("ZALO_OAUTH_REDIRECT_URL")
		}
	case RoleMigrate:
	}
}

// zaloSecret đọc bí mật của Zalo khi có: không chứa khoảng trắng. Lỗi chỉ nêu tên biến.
func (r *reader) zaloSecret(key string) string {
	v := r.optional(key)
	if v != "" && strings.ContainsAny(v, " \t\r\n") {
		r.problems = append(r.problems, key+" không được chứa khoảng trắng")
	}
	return v
}

// zaloSiteVerification đọc ZALO_SITE_VERIFICATION (ingest, tùy chọn).
func (r *reader) zaloSiteVerification(z *ZaloConfig) {
	const key = "ZALO_SITE_VERIFICATION"
	v := r.optional(key)
	if v != "" && !zaloSiteCodeRe.MatchString(v) {
		r.problems = append(r.problems, key+` chỉ gồm chữ, số, "_", "-", dài 8–128 ký tự`)
		return
	}
	z.SiteVerification = v
}
