package config_test

import (
	"strings"
	"testing"

	"elimaz.com.vn/crm/internal/platform/config"
)

// SPX_APP_ID, SPX_APP_SECRET, SPX_BASE_URL (Task 129, QĐ-129-1): đủ ba hay không biến nào; app-id số dương; base
// https (bỏ "/" cuối); SPX_ADDRESS_FILE tùy chọn; LogValue không lộ app-secret; migrate không đọc; lỗi chỉ nêu tên biến.
func TestLoadSPX(t *testing.T) {
	const secret = "spx-app-secret-khong-duoc-log"
	full := func(m map[string]string) map[string]string {
		return with(m, "SPX_APP_ID", "100123", "SPX_APP_SECRET", secret, "SPX_BASE_URL", "https://test-stable.spx.vn/")
	}
	cfg, err := config.Load(config.RoleWorker, env(workerEnv()))
	if err != nil || cfg.SPX != (config.SPXConfig{}) {
		t.Fatalf("không đặt: %+v %v", cfg.SPX, err)
	}
	for _, role := range []struct {
		r config.Role
		m map[string]string
	}{{config.RoleWorker, workerEnv()}, {config.RoleAPI, apiEnv()}, {config.RoleIngest, ingestEnv()}} {
		cfg, err = config.Load(role.r, env(with(full(role.m), "SPX_ADDRESS_FILE", "/srv/spx/address.xlsx")))
		if err != nil || cfg.SPX.AppID != 100123 || string(cfg.SPX.AppSecret) != secret ||
			cfg.SPX.BaseURL != "https://test-stable.spx.vn" || cfg.SPX.AddressFile != "/srv/spx/address.xlsx" {
			t.Fatalf("%s: %+v %v", role.r, cfg.SPX, err)
		}
		if s := cfg.LogValue().String(); strings.Contains(s, secret) || !strings.Contains(s, "spx_configured=true") {
			t.Fatalf("%s: LogValue = %s", role.r, s)
		}
	}
	cfg, err = config.Load(config.RoleMigrate, env(with(full(base()), "DATABASE_OWNER_URL", dbURL)))
	if err != nil || cfg.SPX != (config.SPXConfig{}) {
		t.Fatalf("migrate: %+v %v", cfg.SPX, err)
	}
}

// Cấu hình SPX sai: thiếu một trong ba biến, app-id không phải số dương, base không https hay có query, chỉ đặt tệp
// địa chỉ → lỗi khởi động nêu đúng tên biến, không in app-secret.
func TestLoadSPXInvalid(t *testing.T) {
	const secret = "spx-app-secret-khong-duoc-log"
	for name, c := range map[string]struct {
		kv   []string
		vars []string
	}{
		"thiếu secret":    {[]string{"SPX_APP_ID", "1", "SPX_BASE_URL", "https://spx.vn/"}, []string{"SPX_APP_SECRET"}},
		"chỉ secret":      {[]string{"SPX_APP_SECRET", secret}, []string{"SPX_APP_ID", "SPX_BASE_URL"}},
		"app-id chữ":      {[]string{"SPX_APP_ID", "abc", "SPX_APP_SECRET", secret, "SPX_BASE_URL", "https://spx.vn/"}, []string{"SPX_APP_ID"}},
		"app-id 0":        {[]string{"SPX_APP_ID", "0", "SPX_APP_SECRET", secret, "SPX_BASE_URL", "https://spx.vn/"}, []string{"SPX_APP_ID"}},
		"base http":       {[]string{"SPX_APP_ID", "1", "SPX_APP_SECRET", secret, "SPX_BASE_URL", "http://spx.vn/"}, []string{"SPX_BASE_URL"}},
		"base có query":   {[]string{"SPX_APP_ID", "1", "SPX_APP_SECRET", secret, "SPX_BASE_URL", "https://spx.vn/?a=1"}, []string{"SPX_BASE_URL"}},
		"chỉ tệp địa chỉ": {[]string{"SPX_ADDRESS_FILE", "/x.xlsx"}, []string{"SPX_APP_ID", "SPX_APP_SECRET", "SPX_BASE_URL"}},
	} {
		_, err := config.Load(config.RoleWorker, env(with(workerEnv(), c.kv...)))
		if err == nil {
			t.Errorf("%s: phải lỗi", name)
			continue
		}
		for _, v := range c.vars {
			if !strings.Contains(err.Error(), v) {
				t.Errorf("%s: lỗi %v không nêu %s", name, err, v)
			}
		}
		if strings.Contains(err.Error(), secret) {
			t.Errorf("%s: lỗi lộ app-secret", name)
		}
	}
}
