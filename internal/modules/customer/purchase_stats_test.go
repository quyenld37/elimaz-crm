package customer_test

import (
	"testing"
	"time"

	"elimaz.com.vn/crm/internal/modules/customer"
)

// KH-1: chu kỳ mua = (ngày mua cuối − ngày mua đầu) / (số lần mua − 1), giữ số thực; dưới 2 lần mua hay thiếu ngày thì
// trống. Số ngày chưa mua = số ngày trọn từ lần mua cuối; chưa mua thì trống.
func TestStats_CycleAndIdleDays(t *testing.T) {
	t.Parallel()
	first := time.Date(2027, time.January, 1, 3, 0, 0, 0, time.UTC)
	after := func(d time.Duration) *time.Time { at := first.Add(d); return &at }
	const day = 24 * time.Hour
	now := first.Add(100 * day)
	for name, c := range map[string]struct {
		s     customer.Stats
		cycle float64
		idle  int
	}{
		"chưa mua":           {s: customer.Stats{}, idle: -1},
		"mua một lần":        {s: customer.Stats{DeliveredCount: 1, FirstPurchaseAt: &first, LastPurchaseAt: &first}, idle: 100},
		"thiếu ngày":         {s: customer.Stats{DeliveredCount: 3}, idle: -1},
		"ba lần trong 30":    {s: customer.Stats{DeliveredCount: 3, FirstPurchaseAt: &first, LastPurchaseAt: after(30 * day)}, cycle: 15, idle: 70},
		"60,2 ngày":          {s: customer.Stats{DeliveredCount: 6, FirstPurchaseAt: &first, LastPurchaseAt: after(301 * day)}, cycle: 60.2, idle: 0},
		"chưa trọn ngày":     {s: customer.Stats{DeliveredCount: 1, FirstPurchaseAt: &first, LastPurchaseAt: after(41*day - time.Second)}, idle: 59},
		"tròn 60 ngày":       {s: customer.Stats{DeliveredCount: 1, FirstPurchaseAt: &first, LastPurchaseAt: after(40 * day)}, idle: 60},
		"hai lần cùng lúc 0": {s: customer.Stats{DeliveredCount: 2, FirstPurchaseAt: &first, LastPurchaseAt: &first}, cycle: -1, idle: 100},
	} {
		got := c.s.CycleDays()
		switch {
		case c.cycle == 0 && got != nil:
			t.Errorf("%s: chu kỳ %v, muốn trống", name, *got)
		case c.cycle != 0 && got == nil:
			t.Errorf("%s: chu kỳ trống", name)
		case c.cycle != 0 && *got != max(c.cycle, 0):
			t.Errorf("%s: chu kỳ %v, muốn %v", name, *got, max(c.cycle, 0))
		}
		idle := c.s.IdleDays(now)
		switch {
		case c.idle < 0 && idle != nil:
			t.Errorf("%s: số ngày chưa mua %d, muốn trống", name, *idle)
		case c.idle >= 0 && (idle == nil || *idle != c.idle):
			t.Errorf("%s: số ngày chưa mua %v, muốn %d", name, idle, c.idle)
		}
	}
}
