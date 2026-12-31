package config_test

import (
	"testing"

	"elimaz.com.vn/crm/internal/platform/config"
)

// SEPAY_API_BASE_URL (TT-6): api và worker đọc; vắng → API Live; có → đúng giá trị, bỏ "/" cuối; sai dạng → lỗi nêu tên biến.
// HOOKS_PUBLIC_BASE_URL ở api chỉ để dựng địa chỉ webhook đưa cho màn Cài đặt: không bật kênh Facebook.
func TestLoad_SePayAPI(t *testing.T) {
	t.Parallel()
	for role, m := range map[config.Role]map[string]string{config.RoleAPI: apiEnv(), config.RoleWorker: workerEnv()} {
		cfg, err := config.Load(role, env(m))
		if err != nil || cfg.SePayAPIBaseURL != "https://userapi.sepay.vn/v2" {
			t.Errorf("%s mặc định: %q %v", role, cfg.SePayAPIBaseURL, err)
		}
		cfg, err = config.Load(role, env(with(m, "SEPAY_API_BASE_URL", "https://userapi-sandbox.sepay.vn/v2/")))
		if err != nil || cfg.SePayAPIBaseURL != "https://userapi-sandbox.sepay.vn/v2" {
			t.Errorf("%s sandbox: %q %v", role, cfg.SePayAPIBaseURL, err)
		}
		mustFail(t, role, with(m, "SEPAY_API_BASE_URL", "userapi.sepay.vn"), "SEPAY_API_BASE_URL")
	}
	cfg, err := config.Load(config.RoleAPI, env(with(apiEnv(), "HOOKS_PUBLIC_BASE_URL", "https://hooks.elimaz.com.vn/")))
	if err != nil || cfg.HooksPublicBaseURL != "https://hooks.elimaz.com.vn" || cfg.Meta.Enabled {
		t.Errorf("api có HOOKS_PUBLIC_BASE_URL: %q, bật Facebook %v, %v", cfg.HooksPublicBaseURL, cfg.Meta.Enabled, err)
	}
	if cfg, err := config.Load(config.RoleAPI, env(apiEnv())); err != nil || cfg.HooksPublicBaseURL != "" {
		t.Errorf("api không có HOOKS_PUBLIC_BASE_URL: %q %v", cfg.HooksPublicBaseURL, err)
	}
	mustFail(t, config.RoleAPI, with(apiEnv(), "HOOKS_PUBLIC_BASE_URL", "hooks.elimaz.com.vn"), "HOOKS_PUBLIC_BASE_URL")
}
