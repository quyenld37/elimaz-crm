package cash

import (
	"testing"

	"elimaz.com.vn/crm/internal/modules/cash/internal/store"
)

// Địa chỉ webhook trả cho màn Cài đặt là địa chỉ đầy đủ theo HOOKS_PUBLIC_BASE_URL (tên miền nhận webhook khác tên miền CRM):
// người dùng dán thẳng vào trang SePay. Máy chủ chưa đặt biến thì chỉ có đường dẫn.
func TestProviderAccount_WebhookURL(t *testing.T) {
	t.Parallel()
	row := store.GetProviderAccountRow{Provider: ProviderSePay, RouteKey: "MaTuyenRieng"}
	for base, want := range map[string]string{
		"https://hooks.elimaz.test": "https://hooks.elimaz.test/hooks/sepay/MaTuyenRieng",
		"":                          "/hooks/sepay/MaTuyenRieng",
	} {
		s := &Service{d: Deps{HooksBaseURL: base}}
		if got := s.providerAccountOf(row).WebhookURL; got != want {
			t.Errorf("HooksBaseURL %q: %q, muốn %q", base, got, want)
		}
	}
}
