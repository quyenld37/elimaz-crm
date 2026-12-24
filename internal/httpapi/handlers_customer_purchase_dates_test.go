package httpapi

import (
	"testing"
	"time"

	"elimaz.com.vn/crm/internal/modules/customer"
)

// KH-1: CustomerStats của API có ngày mua đầu, cuối, chu kỳ (số thực) và số ngày chưa mua; chưa mua thì trống.
func TestStatsOut_PurchaseDates(t *testing.T) {
	t.Parallel()
	first := time.Date(2027, time.January, 1, 3, 0, 0, 0, time.UTC)
	last := first.Add(31 * 24 * time.Hour)
	out := statsOut(customer.Stats{DeliveredCount: 3, FirstPurchaseAt: &first, LastPurchaseAt: &last},
		last.Add(61*24*time.Hour))
	if v, ok := out.FirstPurchaseAt.Get(); !ok || !v.Equal(first) {
		t.Errorf("firstPurchaseAt %v", out.FirstPurchaseAt)
	}
	if v, ok := out.LastPurchaseAt.Get(); !ok || !v.Equal(last) {
		t.Errorf("lastPurchaseAt %v", out.LastPurchaseAt)
	}
	if v, ok := out.CycleDays.Get(); !ok || v != 15.5 {
		t.Errorf("cycleDays %v", out.CycleDays)
	}
	if v, ok := out.IdleDays.Get(); !ok || v != 61 {
		t.Errorf("idleDays %v", out.IdleDays)
	}
	empty := statsOut(customer.Stats{}, last)
	if empty.FirstPurchaseAt.Set || empty.LastPurchaseAt.Set || empty.CycleDays.Set || empty.IdleDays.Set {
		t.Errorf("chưa mua mà có ngày: %+v", empty)
	}
}
