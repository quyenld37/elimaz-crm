package fulfillment

import "testing"

// Tên kho thật của SPX không bị bộ che địa chỉ bỏ nhầm; chuỗi có SĐT, quá dài thì không lưu.
func TestCleanStation(t *testing.T) {
	t.Parallel()
	for _, s := range []string{
		"HN2 SOC", "DN Mega SOC", "36-DNG Cam Le Hub", "36-DNG Cam Le 03 Hub", "20-HNI Hoang Mai 2 Hub",
		"50-HCM Quan 12 Tan Chanh Hub", "50-HCM Binh Tan 2 Hub",
	} {
		if got := cleanStation(s); got != s {
			t.Errorf("cleanStation(%q) = %q", s, got)
		}
	}
	for _, s := range []string{"0901234567 Hub", "090 123 4567 Hub"} {
		if got := cleanStation(s); got != "" {
			t.Errorf("cleanStation(%q) = %q, muốn rỗng", s, got)
		}
	}
}
