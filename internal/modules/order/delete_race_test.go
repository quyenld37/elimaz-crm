package order_test

import (
	"errors"
	"sync"
	"testing"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/order"
)

// 50 lệnh xóa song song cùng version → đúng một lệnh được, các lệnh khác ErrNotFound (đơn đã xóa) hoặc
// ErrVersionConflict; hàng trả kho đúng một lần, lượt mã trả đúng một lần, một dòng lịch sử sang cancelled.
func TestDeleteOrder_ConcurrentOnce(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	cid := e.coupon(sale10("SALE10", 0))
	v1, v2 := e.variant(250000, 10), e.variant(180000, 10)
	o := e.mustCreateM2(e.dh01(v1, v2, "SALE10")).Order
	held := e.balance(v1).Held
	errs := make([]error, 50)
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i := range errs {
		wg.Go(func() { <-start; _, errs[i] = e.deleteAt(o.ID, o.Version) })
	}
	close(start)
	wg.Wait()
	ok := 0
	for _, err := range errs {
		switch {
		case err == nil:
			ok++
		case errors.Is(err, order.ErrNotFound), errors.Is(err, order.ErrVersionConflict):
		default:
			t.Errorf("lỗi lạ: %v", err)
		}
	}
	if ok != 1 {
		t.Errorf("%d lệnh xóa được, mong 1", ok)
	}
	if n := e.history(o.ID, "to_status = 'cancelled'"); n != 1 {
		t.Errorf("%d dòng lịch sử sang cancelled", n)
	}
	if n := e.usedCount(cid); n != 0 {
		t.Errorf("used_count = %d, mong 0", n)
	}
	if b := e.balance(v1); held == 0 || b.Held != 0 || b.Available != 10 {
		t.Errorf("V1 trước giữ %d, sau xóa %+v; mong held 0, available 10", held, b)
	}
	if rows, _ := e.deletedRows(order.Cursor{}, 10); len(rows) != 1 {
		t.Errorf("lịch sử sửa xóa có %d dòng, mong 1", len(rows))
	}
}

// Xóa song song với gắn vận đơn (cả hai khóa đơn trước): 40 lần, mỗi lần đúng một bên thắng — đơn bị xóa và không có
// vận đơn hiện hành (hàng đã nhả), hoặc đơn có vận đơn, không bị xóa và còn giữ hàng. Không có đơn đã xóa còn vận đơn.
func TestDeleteOrder_RaceWithShip(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	v1, v2 := e.variant(250000, 500), e.variant(180000, 500)
	deleted, shipped := 0, 0
	for range 40 {
		o := e.mustCreateM2(e.dh01(v1, v2, "")).Order
		s := uuid.New()
		e.stubShipment(o.ID, s)
		var delErr, shipErr error
		var wg sync.WaitGroup
		start := make(chan struct{})
		wg.Go(func() { <-start; _, delErr = e.deleteAt(o.ID, o.Version) })
		wg.Go(func() { <-start; shipErr = e.attachOnly(o.ID, s) })
		close(start)
		wg.Wait()
		gone := e.count(`SELECT count(*) FROM ord.orders WHERE id = $1 AND deleted_at IS NOT NULL`, o.ID) == 1
		withShipment := e.count(`SELECT count(*) FROM ord.orders WHERE id = $1 AND current_shipment_id IS NOT NULL`, o.ID) == 1
		heldNow := e.heldOf(o.ID, inventory.StateHeld)
		switch {
		case gone && !withShipment && delErr == nil && shipErr != nil && heldNow == 0:
			deleted++
		case !gone && withShipment && shipErr == nil && heldNow > 0 &&
			(errors.Is(delErr, order.ErrOrderNotDeletable) || errors.Is(delErr, order.ErrVersionConflict)):
			shipped++
		default:
			t.Fatalf("đơn %s: đã xóa %v, có vận đơn %v, giữ %d, lỗi xóa %v, lỗi gắn %v", o.Code, gone, withShipment, heldNow,
				delErr, shipErr)
		}
	}
	t.Logf("xóa thắng %d lần, gắn vận đơn thắng %d lần", deleted, shipped)
}
