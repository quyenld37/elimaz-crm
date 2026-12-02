// Package carrier gom adapter của mọi hãng vận chuyển (internal/adapters/carrier/<hãng>) để cmd/crm nối vào
// fulfillment: một chỗ duy nhất quyết định hãng nào có mặt theo cấu hình.
//
// Khi nào không dùng: module không nhập gói này (chỉ cmd/crm và test); tra adapter theo khóa dùng fulfillment.Registry.
package carrier

import (
	"net/http"

	"elimaz.com.vn/crm/internal/adapters/carrier/best"
	"elimaz.com.vn/crm/internal/adapters/carrier/fake"
	"elimaz.com.vn/crm/internal/adapters/carrier/manual"
	"elimaz.com.vn/crm/internal/adapters/carrier/spx"
	"elimaz.com.vn/crm/internal/adapters/carrier/vtp"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/platform/config"
)

// SelfKey là khóa hãng của giao tay (shop tự giao).
const SelfKey = "self"

// All trả adapter của mọi hãng: giao tay (self), Viettel Post (chưa nối API: khung giao tay khóa "vtp" tới khi chủ
// shop OK gọi thật, Task 49), BEST, SPX (adapter thật khi SPXOn, không thì khung giao tay khóa "spx"; Task 129); cộng
// hãng giả khi CRM_ENV khác production và có FAKECARRIER_URL (đúng điều kiện của M1). Khóa không trùng nhau
// (fulfillment.NewRegistry dựng được).
func All(cfg config.Config) []fulfillment.CarrierAdapter {
	as := []fulfillment.CarrierAdapter{manual.New(SelfKey), manual.New(vtp.Key), best.New(cfg), spxAdapter(cfg)}
	if FakeOn(cfg) {
		as = append(as, fake.NewClient(cfg.FakeCarrierURL, cfg.FakeCarrierWebhookSecret, &http.Client{}))
	}
	return as
}

// ManualKeys trả danh mục hãng nhập tay (fulfillment.Deps.ManualCarriers): khóa khung của mọi hãng thật trong All (giao
// tay self, vtp, best, spx; không có hãng giả). Tài khoản mode = manual của các hãng này tạo được dù adapter API chưa nối
// (production khi tích hợp hãng tạm dừng, CS-21/11-1, Task 448); mỗi lần gọi trả một mảng mới.
func ManualKeys() []string { return []string{SelfKey, vtp.Key, best.Key, spx.Key} }

// Adapters là bộ adapter tiến trình nối vào fulfillment (cmd/crm, QĐ-129-3): hãng giả bật → All như M1; không hãng
// giả mà SPXOn → chỉ adapter SPX thật (khung vtp, best không được nhận tài khoản mode api ở production); còn lại nil
// (không lệnh vận chuyển nào).
func Adapters(cfg config.Config) []fulfillment.CarrierAdapter {
	switch {
	case FakeOn(cfg):
		return All(cfg)
	case SPXOn(cfg):
		return []fulfillment.CarrierAdapter{spxAdapter(cfg)}
	}
	return nil
}

// SPXOn cho biết khóa ứng dụng SPX đã cấu hình (SPX_APP_ID, SPX_APP_SECRET, SPX_BASE_URL; config kiểm đủ cả ba).
func SPXOn(cfg config.Config) bool { return cfg.SPX.BaseURL != "" }

// spxAdapter là adapter SPX thật khi SPXOn, không thì khung giao tay khóa "spx" (mọi khả năng false).
func spxAdapter(cfg config.Config) fulfillment.CarrierAdapter { //nolint:ireturn // hai bản hiện thực theo cấu hình
	if !SPXOn(cfg) {
		return manual.New(spx.Key)
	}
	return spx.New(spx.Config{
		BaseURL: cfg.SPX.BaseURL, AppID: cfg.SPX.AppID, AppSecret: cfg.SPX.AppSecret, AddressFile: cfg.SPX.AddressFile,
		InstantEnabled: cfg.SPX.InstantEnabled,
	})
}

// FakeOn cho biết hãng giả được nối: chỉ ngoài production và khi có FAKECARRIER_URL (Q2 của M1).
func FakeOn(cfg config.Config) bool { return cfg.Env != "production" && cfg.FakeCarrierURL != "" }
