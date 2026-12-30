package invoice_test

import (
	"testing"

	providers "elimaz.com.vn/crm/internal/adapters/invoice"
	"elimaz.com.vn/crm/internal/adapters/invoice/fake"
	"elimaz.com.vn/crm/internal/modules/invoice"
	"elimaz.com.vn/crm/internal/platform/config"
	"elimaz.com.vn/crm/internal/platform/db"
)

// Hãng giả chỉ có mặt khi CRM_ENV khác production và INVOICE_FAKE=1; production có cờ vẫn không nối (config đã báo lỗi
// lúc khởi động, đây là lớp chặn thứ hai). Không có database thì không nối.
func TestFakeOff_InProduction(t *testing.T) {
	t.Parallel()
	d := &db.DB{}
	cases := []struct {
		name string
		cfg  config.Config
		d    *db.DB
		want []string
	}{
		{"dev bật", config.Config{Env: "dev", InvoiceFake: true}, d, []string{fake.Key}},
		{"staging bật", config.Config{Env: "staging", InvoiceFake: true}, d, []string{fake.Key}},
		{"dev không bật", config.Config{Env: "dev"}, d, nil},
		{"production có cờ", config.Config{Env: "production", InvoiceFake: true}, d, nil},
		{"production không cờ", config.Config{Env: "production"}, d, nil},
		{"dev bật, không database", config.Config{Env: "dev", InvoiceFake: true}, nil, nil},
	}
	for _, c := range cases {
		ps := providers.Providers(c.cfg, c.d)
		reg, err := invoice.NewRegistry(ps...)
		if err != nil {
			t.Fatalf("%s: NewRegistry: %v", c.name, err)
		}
		list := reg.List()
		if len(list) != len(c.want) || (len(list) == 1 && (list[0].Key != c.want[0] || list[0].Name != fake.Name)) {
			t.Errorf("%s: hãng = %+v, muốn %v", c.name, list, c.want)
		}
		if on := providers.FakeOn(c.cfg); on != (c.cfg.Env != "production" && c.cfg.InvoiceFake) {
			t.Errorf("%s: FakeOn = %v", c.name, on)
		}
		if _, ok := reg.Get(fake.Key); ok != (len(c.want) == 1) {
			t.Errorf("%s: Get(fake) = %v", c.name, ok)
		}
	}
}
