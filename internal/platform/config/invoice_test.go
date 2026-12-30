package config_test

import (
	"testing"

	"elimaz.com.vn/crm/internal/platform/config"
)

// INVOICE_FAKE (hãng hóa đơn điện tử giả, HD-1): ngoài production chỉ nhận 1 hoặc để trống, đọc ở api, worker, ingest;
// production đặt biến này → lỗi khởi động nêu tên biến.
func TestLoad_InvoiceFake(t *testing.T) {
	t.Parallel()
	for role, m := range map[config.Role]map[string]string{
		config.RoleAPI: apiEnv(), config.RoleWorker: workerEnv(), config.RoleIngest: ingestEnv(),
	} {
		if cfg, err := config.Load(role, env(with(m, "INVOICE_FAKE", "1"))); err != nil || !cfg.InvoiceFake {
			t.Errorf("%s INVOICE_FAKE=1: %v, bật %v", role, err, cfg.InvoiceFake)
		}
		if cfg, err := config.Load(role, env(m)); err != nil || cfg.InvoiceFake {
			t.Errorf("%s không đặt: %v, bật %v", role, err, cfg.InvoiceFake)
		}
		for _, v := range []string{"true", "0", "yes"} {
			mustFail(t, role, with(m, "INVOICE_FAKE", v), "INVOICE_FAKE")
		}
		mustFail(t, role, with(m, "CRM_ENV", "production", "INVOICE_FAKE", "1"), "INVOICE_FAKE")
	}
}
