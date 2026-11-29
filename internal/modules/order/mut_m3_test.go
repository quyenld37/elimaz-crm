package order_test

import (
	"errors"
	"testing"

	"elimaz.com.vn/crm/internal/modules/order"
)

// Mutation M3 (gremlins): nhận phiếu hoàn của hãng mà dòng đầu chỉ có hàng bán được (không hỏng, không thiếu) vẫn xử lý
// các dòng sau: V2 hỏng 1 → ngăn hỏng, mọi in_transit về 0.
func TestMutM3_CarrierReceiveSellableLineFirst(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	c := e.carrierCase(t)
	got := e.mustReceiveQty(c.r, qty(c.i1, 2, 0, 0), qty(c.i2, 0, 1, 0))
	if got.Status != order.ReturnRestocked {
		t.Fatalf("phiếu: %s", got.Status)
	}
	if n := e.balance(c.v1); n.InTransit != 0 || n.Damaged != 0 || n.Available != c.b1.Available+2 {
		t.Errorf("V1: %+v (trước %+v)", n, c.b1)
	}
	if n := e.balance(c.v2); n.InTransit != 0 || n.Damaged != 1 || n.OnHand != c.b2.OnHand || n.Available != c.b2.Available {
		t.Errorf("V2: %+v (trước %+v)", n, c.b2)
	}
	if cond, _, d, _ := e.lineQty(c.r.ID, c.i2); cond != order.ConditionDamaged || d != 1 {
		t.Errorf("dòng V2: %s d=%d", cond, d)
	}
}

// Mutation M3 (gremlins): giao một phần với số 0 là đầu vào sai của order (ErrInvalidInput), đơn không đổi.
func TestMutM3_DeliverPartialZeroQty(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	o, _, vb := e.pickedUpD1()
	if _, err := e.deliverPartial(o.ID, shipS1(), order.DeliveredLine{OrderItemID: o.Items[1].ID, Qty: 0}); !errors.Is(err,
		order.ErrInvalidInput) {
		t.Errorf("giao 0: %v; muốn order.ErrInvalidInput", err)
	}
	balanceIs(t, e.balance(vb), 10, 0, 2)
	if after := e.get(o.ID); after.Version != o.Version || after.Status != o.Status {
		t.Errorf("giao 0 đổi đơn: %s v%d, trước %s v%d", after.Status, after.Version, o.Status, o.Version)
	}
}
