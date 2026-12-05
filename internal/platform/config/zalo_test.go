package config_test

import (
	"testing"

	"elimaz.com.vn/crm/internal/platform/config"
)

// zaloSiteCode là mã xác thực tên miền dạng Zalo cấp (chữ, số, gạch dưới, gạch ngang).
const zaloSiteCode = "UuQk0Bkc0I1hexG9lxu6K7wCWcII-L0wCZ4r"

// Ingest đọc ZALO_SITE_VERIFICATION (Task 670): có thì giữ nguyên, vắng thì rỗng (không phục vụ tệp xác thực); vai
// trò khác không đọc.
func TestLoad_ZaloSiteVerification(t *testing.T) {
	cfg, err := config.Load(config.RoleIngest, env(with(ingestEnv(), "ZALO_SITE_VERIFICATION", zaloSiteCode)))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Zalo.SiteVerification != zaloSiteCode {
		t.Errorf("ingest: mã xác thực %q, mong %q", cfg.Zalo.SiteVerification, zaloSiteCode)
	}
	cfg, err = config.Load(config.RoleIngest, env(ingestEnv()))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Zalo.SiteVerification != "" {
		t.Errorf("ingest không biến: mã xác thực %q, mong rỗng", cfg.Zalo.SiteVerification)
	}
	cfg, err = config.Load(config.RoleWorker, env(with(workerEnv(), "ZALO_SITE_VERIFICATION", zaloSiteCode)))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Zalo.SiteVerification != "" {
		t.Errorf("worker không đọc mã xác thực, có %q", cfg.Zalo.SiteVerification)
	}
}

// Mã xác thực nằm trong đường dẫn tệp: chỉ nhận chữ, số, "_", "-", dài 8–128 ký tự; sai thì không khởi động, lỗi nêu
// tên biến.
func TestLoad_ZaloSiteVerificationInvalid(t *testing.T) {
	for _, v := range []string{"short", "có dấu cách", "../../etc", "a/b/c/d/e/f/g/h", "abc.html1234"} {
		mustFail(t, config.RoleIngest, with(ingestEnv(), "ZALO_SITE_VERIFICATION", v), "ZALO_SITE_VERIFICATION")
	}
}

// Task 671: có một biến Zalo riêng của vai trò → kênh bật, mọi biến của vai trò (và FIELD_ENC_KEYS ở api, worker) bắt
// buộc; ingest đọc OA Secret Key, api và worker đọc App Secret; không biến → tắt, gốc API mặc định.
func TestLoad_ZaloChannel(t *testing.T) {
	cfg, err := config.Load(config.RoleIngest, env(with(ingestEnv(), "ZALO_APP_ID", "325479237414084437", "ZALO_OA_SECRET_KEY", "oa-key-1")))
	if err != nil {
		t.Fatal(err)
	}
	if z := cfg.Zalo; !z.Enabled || z.AppID != "325479237414084437" || z.OASecretKey != "oa-key-1" || z.AppSecret != "" ||
		z.OpenAPIBaseURL != "https://openapi.zalo.me" || z.OAuthBaseURL != "https://oauth.zaloapp.com" {
		t.Errorf("ingest: %+v", z)
	}
	cfg, err = config.Load(config.RoleWorker, env(with(workerEnv(), "ZALO_APP_ID", "325479237414084437", "ZALO_APP_SECRET", "app-secret-1", "FIELD_ENC_KEYS", fieldKeys)))
	if err != nil {
		t.Fatal(err)
	}
	if z := cfg.Zalo; !z.Enabled || z.AppSecret != "app-secret-1" || z.OASecretKey != "" {
		t.Errorf("worker: %+v", z)
	}
	cfg, err = config.Load(config.RoleAPI, env(apiEnv()))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Zalo.Enabled {
		t.Error("api không biến Zalo: kênh phải tắt")
	}
	mustFail(t, config.RoleIngest, with(ingestEnv(), "ZALO_APP_ID", "325479237414084437"), "ZALO_OA_SECRET_KEY")
	mustFail(t, config.RoleWorker, with(workerEnv(), "ZALO_APP_SECRET", "s"), "ZALO_APP_ID", "FIELD_ENC_KEYS")
	mustFail(t, config.RoleAPI, with(apiEnv(), "ZALO_APP_ID", "abc", "ZALO_APP_SECRET", "s", "FIELD_ENC_KEYS", fieldKeys,
		"ZALO_OAUTH_REDIRECT_URL", "https://hooks.example/hooks/zalo/oauth"), "ZALO_APP_ID")
	// Task 673: api cần Callback Url; ingest đọc màn Kênh để chuyển trình duyệt về.
	mustFail(t, config.RoleAPI, with(apiEnv(), "ZALO_APP_ID", "325479237414084437", "ZALO_APP_SECRET", "s", "FIELD_ENC_KEYS", fieldKeys),
		"ZALO_OAUTH_REDIRECT_URL")
	cfg, err = config.Load(config.RoleAPI, env(with(apiEnv(), "ZALO_APP_ID", "325479237414084437", "ZALO_APP_SECRET", "s",
		"FIELD_ENC_KEYS", fieldKeys, "ZALO_OAUTH_REDIRECT_URL", "https://hooks.example/hooks/zalo/oauth")))
	if err != nil || cfg.Zalo.OAuthRedirectURL != "https://hooks.example/hooks/zalo/oauth" {
		t.Errorf("api: %+v %v", cfg.Zalo, err)
	}
	cfg, err = config.Load(config.RoleIngest, env(with(ingestEnv(), "ZALO_OAUTH_CONSOLE_URL", "https://crm.example/settings/channels")))
	if err != nil || cfg.Zalo.OAuthConsoleURL != "https://crm.example/settings/channels" || cfg.Zalo.Enabled {
		t.Errorf("ingest màn Kênh: %+v %v", cfg.Zalo, err)
	}
	mustFail(t, config.RoleIngest, with(ingestEnv(), "ZALO_APP_ID", "325479237414084437", "ZALO_OA_SECRET_KEY", "có cách"), "ZALO_OA_SECRET_KEY")
}
