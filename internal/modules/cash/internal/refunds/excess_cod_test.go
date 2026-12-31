package refunds

import "testing"

// Phần khách trả thừa khi hãng còn thu hộ cod: tiền về sau khi gửi hãng phải hoàn đủ, kể cả đơn đổi hàng có tiền món cũ cấn
// trừ (credit); phần cấn trừ thừa do khoản exchange lo nên không tính ở đây.
func TestExcessOf(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct{ cash, credit, cod, grand, want int64 }{
		"chưa trả":           {0, 0, 500, 500, 0},
		"trả đủ":             {500, 0, 0, 500, 0},
		"trả thừa":           {600, 0, 0, 500, 100},
		"đã gửi, tiền về đủ": {500, 0, 500, 500, 500},
		"đã gửi, cọc trước rồi tiền về":   {300, 0, 400, 500, 200},
		"đổi hàng, cấn trừ một phần":      {0, 200, 300, 500, 0},
		"đổi hàng đã gửi, tiền về":        {300, 200, 300, 500, 300},
		"đổi hàng, cấn trừ thừa":          {0, 600, 0, 500, 0},
		"đổi hàng, khách trả đủ tiền mới": {500, 200, 0, 500, 0},
	} {
		if got := excessOf(c.cash, c.cash+c.credit, c.cod, c.grand); got != c.want {
			t.Errorf("%s: %d, muốn %d", name, got, c.want)
		}
	}
}
