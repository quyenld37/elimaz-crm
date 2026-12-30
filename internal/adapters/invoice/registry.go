// Package invoice gom adapter của mọi hãng hóa đơn điện tử (internal/adapters/invoice/<hãng>) để cmd/crm nối vào module
// invoice: một chỗ duy nhất quyết định hãng nào có mặt theo cấu hình. Bản thử chỉ có hãng giả; hãng thật là việc 14.
//
// Khi nào không dùng: module không nhập gói này (chỉ cmd/crm và test); tra hãng theo khóa dùng Registry của module.
package invoice

import (
	"elimaz.com.vn/crm/internal/adapters/invoice/fake"
	module "elimaz.com.vn/crm/internal/modules/invoice"
	"elimaz.com.vn/crm/internal/platform/config"
	"elimaz.com.vn/crm/internal/platform/db"
)

// FakeOn cho biết hãng giả được nối: chỉ ngoài production và khi INVOICE_FAKE=1.
func FakeOn(cfg config.Config) bool { return cfg.Env != "production" && cfg.InvoiceFake }

// Providers là các hãng tiến trình nối vào module invoice: hãng giả khi FakeOn và có database; không thì rỗng (không
// pháp nhân nào lưu được, không lệnh nào gọi hãng).
func Providers(cfg config.Config, d *db.DB) []module.Named {
	if !FakeOn(cfg) || d == nil {
		return nil
	}
	return []module.Named{fake.New(d).Named()}
}
