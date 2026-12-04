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
