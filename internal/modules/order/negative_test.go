package order_test

import (
	"errors"
	"testing"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/order"
)

// Bán âm (docs/yeu-cau/ban-am.md, Đơn hàng PR 10): phần của đơn hàng.

// wantOutOfStock: err là *OutOfStockError của v với số có thể bán available.
func wantOutOfStock(t *testing.T, step string, err error, v uuid.UUID, available int32) {
	t.Helper()
	oos, ok := errors.AsType[*order.OutOfStockError](err)
	if !ok || oos.VariantID != v || oos.Available != available {
		t.Errorf("%s: %v, mong OutOfStockError có thể bán %d", step, err, available)
	}
}

// allowNegative đếm dòng giữ hàng của v được vượt tồn.
func (e *orderEnv) allowNegative(v uuid.UUID) int {
	e.t.Helper()
	return e.count(`SELECT count(*) FROM inventory.stock_reservations WHERE variant_id = $1 AND allow_negative`, v)
}

// Đơn nhân viên lên (form đơn, hộp chat): hết hàng vẫn tạo, tăng số lượng, thêm món được.
func TestNegativeStock_StaffOrder(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	for _, channel := range []string{order.ChannelManual, order.ChannelFacebook} {
		v, never := e.variant(100000, 1), e.variant(100000, 0)
		in := e.m2Input(0, ln(v, 3, 0))
		in.Channel = channel
		o := e.mustCreateM2(in).Order
		if b := e.balance(v); b.Held != 3 || b.Available != -2 {
			t.Fatalf("%s: tạo đơn 3 khi tồn 1: %+v", channel, b)
		}
		e.mustEdit(o.ID, order.EditInput{
			Version: o.Version, Lines: editLines(editKeep(o.Items[0], 5, 0), editAdd(never, 2, 0)),
		}, e.actor)
		if b := e.balance(v); b.Held != 5 || b.Available != -4 {
			t.Errorf("%s: tăng lên 5: %+v", channel, b)
		}
		if b := e.balance(never); b.Held != 2 || b.Available != -2 {
			t.Errorf("%s: thêm món tồn 0: %+v", channel, b)
		}
	}
}

// Đơn chốt live và lượt mua flash sale vẫn chặn khi hết; nhân viên sửa đơn live, đơn web cũng không vượt được tồn.
func TestLiveAndFlash_StillBlocked(t *testing.T) {
	t.Parallel()
	t.Run("live và web", func(t *testing.T) {
		t.Parallel()
		e := newM2Env(t)
		for name, set := range map[string]func(*order.CreateInput){
			"live": func(in *order.CreateInput) {
				in.Channel, in.ExternalRef = order.ChannelFacebook, order.LiveRefPrefix+uuid.NewString()
			},
			"web": func(in *order.CreateInput) { in.Channel = order.ChannelWeb },
		} {
			v, empty := e.variant(100000, 1), e.variant(100000, 0)
			in := e.m2Input(0, ln(v, 2, 0))
			set(&in)
			_, err := e.createM2(in)
			wantOutOfStock(t, name+": tạo 2 khi tồn 1", err, v, 1)
			in = e.m2Input(0, ln(v, 1, 0))
			set(&in)
			o := e.mustCreateM2(in).Order
			_, err = e.editOrder(o.ID, order.EditInput{Version: o.Version, Lines: editLines(editKeep(o.Items[0], 2, 0))}, e.actor)
			wantOutOfStock(t, name+": tăng lên 2", err, v, 0)
			_, err = e.editOrder(o.ID, order.EditInput{
				Version: o.Version, Lines: editLines(editKeep(o.Items[0], 1, 0), editAdd(empty, 1, 0)),
			}, e.actor)
			wantOutOfStock(t, name+": thêm món hết", err, empty, 0)
			if n := e.allowNegative(v); n != 0 {
				t.Errorf("%s: %d dòng giữ hàng được vượt tồn", name, n)
			}
		}
	})
	t.Run("flash", func(t *testing.T) {
		t.Parallel()
		f := newFlashEnv(t)
		s := f.schedule(1, 1, 30)
		cs := f.customers(2)
		if r := f.mustBuy(f.in(s, cs[0], 1)); r.Result != order.FlashBought {
			t.Fatalf("lượt đầu: %+v", r)
		}
		if r := f.mustBuy(f.in(s, cs[1], 1)); r.Result != order.FlashSoldOut {
			t.Errorf("hết suất: %+v, mong sold_out", r)
		}
		if n := f.allowNegative(s.variant); n != 0 {
			t.Errorf("%d dòng giữ hàng flash được vượt tồn", n)
		}
	})
}

// Đơn bán âm bị hoàn, hàng về một hỏng một thiếu: nhận được phiếu dù mã đang âm.
func TestNegativeStock_CarrierReturn(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	v := e.variant(100000, 0)
	o := e.mustCreateM2(e.m2Input(0, ln(v, 2, 0))).Order
	s := uuid.New()
	if err := e.attachBy(o.ID, s); err != nil {
		t.Fatal(err)
	}
	e.mustOnEvent(o.ID, s, order.StepPickedUp, true)
	r := e.openCarrierReturn(o.ID, s)
	e.mustReceiveQty(r, qty(o.Items[0].ID, 0, 1, 1))
	if b := e.balance(v); b.OnHand != -1 || b.InTransit != 0 || b.Damaged != 1 || b.Available != -2 {
		t.Errorf("sau khi nhận hàng hoàn: %+v", b)
	}
	if g := e.get(o.ID); g.Status != order.StatusReturned {
		t.Errorf("đơn: %s", g.Status)
	}
}
