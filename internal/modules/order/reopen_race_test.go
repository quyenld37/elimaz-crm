package order_test

import (
	"testing"

	"elimaz.com.vn/crm/internal/modules/inventory"
)

// 50 lần mở lại song song cùng version → đúng một lần được; giữ hàng, lượt mã đúng một lần.
func TestReopen_Concurrent50(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	o, cid, _ := e.sale10Order()
	c := e.mustCancel(o)
	ok := e.race50(func() error { _, err := e.reopen(c); return err })
	if ok != 1 || e.usedCount(cid) != 1 || e.heldOf(o.ID, inventory.StateHeld) != 3 {
		t.Errorf("%d lần được, used_count %d, giữ %d; mong 1, 1, 3", ok, e.usedCount(cid), e.heldOf(o.ID, inventory.StateHeld))
	}
	if n := e.history(o.ID, "reason = 'reopened'"); n != 1 {
		t.Errorf("%d dòng lịch sử mở lại", n)
	}
}
