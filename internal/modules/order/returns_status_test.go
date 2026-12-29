package order_test

import (
	"errors"
	"testing"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/order"
)

// orderInStatus tạo đơn một dòng v ×2 rồi đưa tới trạng thái status bằng đúng đường của nó; trả đơn đọc lại.
func (e *orderEnv) orderInStatus(status string, v uuid.UUID) order.Order {
	e.t.Helper()
	var o order.Order
	switch status {
	case order.StatusDraft:
		o = e.draftWith(v, 2, "")
	case order.StatusNew:
		o = e.newOrderOf(v, 2)
	case order.StatusDelivered:
		o = e.deliveredOrder(ln(v, 2, 0))
	default:
		o = e.mustCreateM2(e.m2Input(0, ln(v, 2, 0))).Order
		e.leaveConfirmed(o, status)
	}
	if o = e.get(o.ID); o.Status != status {
		e.t.Fatalf("dựng đơn %s, có %s", status, o.Status)
	}
	return o
}

// leaveConfirmed đưa đơn confirmed o sang cancelled hoặc cancel_requested (confirmed: để nguyên).
func (e *orderEnv) leaveConfirmed(o order.Order, status string) {
	e.t.Helper()
	if status == order.StatusConfirmed {
		return
	}
	if status != order.StatusCancelled {
		s := uuid.New()
		if err := e.attachBy(o.ID, s); err != nil {
			e.t.Fatal(err)
		}
		o = e.get(o.ID)
	}
	if _, err := e.cancel(o); err != nil {
		e.t.Fatal(err)
	}
}

// undelivered là các trạng thái orderInStatus dựng được mà hàng chưa tới khách.
func undelivered() []string {
	return []string{
		order.StatusDraft, order.StatusNew, order.StatusConfirmed, order.StatusCancelRequested, order.StatusCancelled,
	}
}

// Phiếu khách trả tạo được ở mọi trạng thái đơn trừ đơn hãng đang hoàn, đã hoàn (TestCustomerReturn_CarrierReturned), như
// Nhanh (chủ shop 24/12/2026): đơn 2 cái giá 200.000, trả 1 → phiếu requested, tiền hoàn 200.000; đơn gốc giữ trạng
// thái, version; tồn không đổi. Trả quá số đã mua vẫn chặn.
func TestCreateReturn_AnyStatus(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	for _, status := range append(undelivered(), order.StatusDelivered) {
		v := e.variant(200000, 5)
		o := e.orderInStatus(status, v)
		it, stock := o.Items[0].ID, e.balance(v)
		if _, err := e.createReturn(o.ID, custReturn(rl(it, 3))); !errors.Is(err, order.ErrReturnQtyExceeds) {
			t.Errorf("%s: trả 3 của 2: %v, mong ErrReturnQtyExceeds", status, err)
		}
		r, err := e.createReturn(o.ID, custReturn(rl(it, 1)))
		if err != nil {
			t.Errorf("%s: %v", status, err)
			continue
		}
		if r.Status != order.ReturnRequested || r.Kind != order.ReturnCustomer || r.RefundAmount != 200000 {
			t.Errorf("%s: phiếu %+v", status, r)
		}
		if g := e.get(o.ID); g.Status != status || g.Version != o.Version {
			t.Errorf("%s: đơn gốc đổi thành %s version %d (trước %d)", status, g.Status, g.Version, o.Version)
		}
		if b := e.balance(v); b != stock {
			t.Errorf("%s: tồn %+v → %+v", status, stock, b)
		}
		if _, err := e.createReturn(o.ID, custReturn(rl(it, 2))); !errors.Is(err, order.ErrReturnQtyExceeds) {
			t.Errorf("%s: phiếu hai trả 2 khi còn 1: %v, mong ErrReturnQtyExceeds", status, err)
		}
	}
}

// refusedReturn: act bị từ chối bằng lỗi want, tồn của v không đổi.
func (e *orderEnv) refusedReturn(name string, v uuid.UUID, want error, act func() (order.Return, error)) {
	e.t.Helper()
	stock := e.balance(v)
	if _, err := act(); !errors.Is(err, want) {
		e.t.Errorf("%s: %v, mong %v", name, err, want)
	}
	if b := e.balance(v); b != stock {
		e.t.Errorf("%s: tồn %+v → %+v", name, stock, b)
	}
}

// Kho chỉ nhận phiếu khách trả khi đơn gốc đã Thành công (chủ shop 29/12/2026): ở mọi trạng thái khác → ErrReturnNotAllowed,
// phiếu vẫn requested và hủy được. Đơn giao xong thì nhận được phiếu lập từ trước đó.
func TestReceiveReturn_OnlyDelivered(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	for _, status := range undelivered() {
		v := e.variant(200000, 5)
		o := e.orderInStatus(status, v)
		r := e.mustReturn(o.ID, custReturn(rl(o.Items[0].ID, 1)))
		e.refusedReturn(status, v, order.ErrReturnNotAllowed, func() (order.Return, error) {
			return e.receive(r, receiveAll(r, order.ConditionSellable)...)
		})
		if got, err := e.cancelReturn(r); err != nil || got.Status != order.ReturnCancelled {
			t.Errorf("%s: hủy phiếu: %s, %v", status, got.Status, err)
		}
	}
	o, v, _, s := e.pickedUpDH01()
	r := e.mustReturn(o.ID, custReturn(rl(itemOf(t, o, v).ID, 1)))
	e.refusedReturn("đang chuyển", v, order.ErrReturnNotAllowed, func() (order.Return, error) {
		return e.receive(r, receiveAll(r, order.ConditionSellable)...)
	})
	e.mustOnEvent(o.ID, s, order.StepDelivered, true)
	before := e.balance(v).OnHand
	e.mustReceive(r, receiveAll(r, order.ConditionSellable)...)
	if n := e.balance(v).OnHand; n != before+1 {
		t.Errorf("giao xong rồi nhận: tồn %d → %d, mong +1", before, n)
	}
}

// Hãng đang hoàn rồi đã hoàn (phiếu Hãng hoàn đủ mọi dòng): không lập được phiếu khách trả; phiếu khách trả lập từ lúc
// hàng còn đang chuyển thì kho không nhận được, chỉ hủy được. Tồn chỉ đổi khi nhận phiếu Hãng hoàn.
func TestCustomerReturn_CarrierReturned(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	o, v, _, s := e.pickedUpDH01()
	in := custReturn(rl(itemOf(t, o, v).ID, 1))
	early := e.mustReturn(o.ID, in)
	r := e.openCarrierReturn(o.ID, s)
	refused := func(when string) {
		t.Helper()
		e.refusedReturn(when+", lập phiếu", v, order.ErrReturnNotAllowed, func() (order.Return, error) {
			return e.createReturn(o.ID, in)
		})
		e.refusedReturn(when+", kho nhận phiếu cũ", v, order.ErrReturnNotAllowed, func() (order.Return, error) {
			return e.receive(early, receiveAll(early, order.ConditionSellable)...)
		})
	}
	refused("đang hoàn")
	e.mustReceive(r, receiveAll(r, order.ConditionSellable)...)
	refused("đã hoàn")
	if got, err := e.cancelReturn(early); err != nil || got.Status != order.ReturnCancelled {
		t.Errorf("hủy phiếu khách trả: %s, %v", got.Status, err)
	}
}

// Đơn đã xóa → ErrNotFound, không có phiếu nào.
func TestCreateReturn_DeletedOrder(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	o := e.newOrderOf(e.variant(200000, 5), 2)
	e.mustDelete(o)
	if _, err := e.createReturn(o.ID, custReturn(rl(o.Items[0].ID, 1))); !errors.Is(err, order.ErrNotFound) {
		t.Errorf("đơn đã xóa: %v, mong ErrNotFound", err)
	}
	if n := e.count(`SELECT count(*) FROM ord.returns WHERE order_id = $1`, o.ID); n != 0 {
		t.Errorf("%d phiếu của đơn đã xóa", n)
	}
}

// Sửa đơn chưa giao khi có phiếu khách trả A ×2 (đơn A ×3, B ×1): bỏ dòng A, giảm A còn 1 → ErrReturnNotAllowed, đơn
// không đổi; giảm A còn 2, bỏ dòng B → được; đổi giá sau giảm của A (giảm dòng, giảm giá đơn) → chặn, đổi phí ship →
// được. Hủy phiếu rồi: giảm A còn 1, giảm giá đơn được, bỏ dòng A vẫn chặn (phiếu đã hủy còn trỏ
// tới dòng).
func TestEdit_KeepsReturnedLines(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	a, b := e.variant(200000, 5), e.variant(100000, 5)
	o := e.mustCreateM2(e.m2Input(0, ln(a, 3, 0), ln(b, 1, 0))).Order
	ia, ib := itemOf(t, o, a), itemOf(t, o, b)
	r := e.mustReturn(o.ID, custReturn(rl(ia.ID, 2)))
	refused := func(name string, lines *[]order.EditLine) {
		t.Helper()
		before := e.get(o.ID)
		_, err := e.editOrder(o.ID, order.EditInput{Version: before.Version, Lines: lines}, e.actor)
		if !errors.Is(err, order.ErrReturnNotAllowed) {
			t.Errorf("%s: %v, mong ErrReturnNotAllowed", name, err)
		}
		if got := e.get(o.ID); !sameOrder(got, before) {
			t.Errorf("%s: đơn đổi: %+v", name, got)
		}
	}
	refused("bỏ dòng A", editLines(editKeep(ib, 1, 0)))
	refused("giảm A còn 1", editLines(editKeep(ia, 1, 0), editKeep(ib, 1, 0)))
	got := e.mustEdit(o.ID, order.EditInput{Version: o.Version, Lines: editLines(editKeep(ia, 2, 0))}, e.actor)
	if len(got.Items) != 1 || got.Items[0].Qty != 2 {
		t.Fatalf("giảm A còn 2, bỏ B: %+v", got.Items)
	}
	refused("giảm dòng A", editLines(editKeep(ia, 2, 10000)))
	if _, err := e.editOrder(o.ID, order.EditInput{Version: got.Version, OrderDiscount: editPtr(int64(100000))},
		e.actor); !errors.Is(err, order.ErrReturnNotAllowed) {
		t.Errorf("giảm giá đơn: %v, mong ErrReturnNotAllowed", err)
	}
	if g := e.get(o.ID); !sameOrder(g, got) {
		t.Errorf("giảm giá đơn bị chặn mà đơn đổi: %+v", g)
	}
	got = e.mustEdit(o.ID, order.EditInput{Version: got.Version, ShippingFee: editPtr(int64(20000))}, e.actor)
	if _, err := e.cancelReturn(r); err != nil {
		t.Fatal(err)
	}
	refused("bỏ dòng A sau khi hủy phiếu", editLines(editAdd(b, 1, 0)))
	got = e.mustEdit(o.ID, order.EditInput{Version: got.Version, Lines: editLines(editKeep(ia, 1, 0))}, e.actor)
	if got.Items[0].Qty != 1 {
		t.Errorf("giảm A còn 1 sau khi hủy phiếu: %+v", got.Items)
	}
	got = e.mustEdit(o.ID, order.EditInput{Version: got.Version, OrderDiscount: editPtr(int64(10000))}, e.actor)
	if got.OrderDiscount != 10000 {
		t.Errorf("giảm giá đơn sau khi hủy phiếu: %+v", got)
	}
}
