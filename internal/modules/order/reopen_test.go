package order_test

import (
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/modules/promotion"
)

// Mở lại đơn đã hủy (ADR-51), phần của order: hàng, mã giảm giá, trạng thái. Phần tiền ở cash/reopen_test.go.

func (e *orderEnv) reopenAt(id uuid.UUID, in order.ReopenInput) (order.Order, error) {
	var o order.Order
	err := e.app(func(tx pgx.Tx) error {
		var err error
		o, err = e.writer().Reopen(e.t.Context(), tx, e.seller, id, in, e.actor, e.now())
		return err //nolint:wrapcheck // test
	})
	return o, err
}

// reopen mở lại đơn o ở version của nó.
func (e *orderEnv) reopen(o order.Order) (order.Order, error) {
	return e.reopenAt(o.ID, order.ReopenInput{Version: o.Version})
}

func (e *orderEnv) mustReopen(o order.Order) order.Order {
	e.t.Helper()
	got, err := e.reopen(o)
	if err != nil {
		e.t.Fatalf("mở lại đơn %s: %v", o.Code, err)
	}
	return got
}

// wantStillCancelled đòi đơn o còn nguyên như lúc hủy: trạng thái, version, không giữ hàng.
func (e *orderEnv) wantStillCancelled(o order.Order) {
	e.t.Helper()
	if g := e.get(o.ID); g.Status != order.StatusCancelled || g.Version != o.Version || g.GrandTotal != o.GrandTotal {
		e.t.Errorf("đơn bị đổi: %s version %d tổng %d, mong cancelled %d %d", g.Status, g.Version, g.GrandTotal, o.Version,
			o.GrandTotal)
	}
	e.wantNoneHeld(o.ID)
}

// Đơn hủy có lý do, ghi chú, đã đóng gói → mở lại: confirmed, giữ đủ hàng, bỏ dấu hủy, đóng gói từ đầu; lịch sử lý do
// reopened, sự kiện order.updated rồi order.confirmed.
func TestReopen_HoldsStockAgain(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	o, v1, v2 := e.confirmedDH01()
	e.exec(`UPDATE ord.orders SET packing_status = 'packed' WHERE id = $1`, o.ID)
	before1, before2 := e.balance(v1), e.balance(v2)
	c, err := e.cancelAt(o.ID, o.Version, order.CancelKindCustomer, order.CancelCustomerChangedMind, "khách đổi ý")
	if err != nil {
		t.Fatal(err)
	}
	got := e.mustReopen(c)
	if got.Status != order.StatusConfirmed || got.CancelReason != nil || got.CancelNote != nil || got.CancelledAt != nil ||
		got.PackingStatus != "none" || got.GrandTotal != o.GrandTotal || got.CODAmount != o.CODAmount {
		t.Fatalf("đơn sau mở lại: %+v", got)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders WHERE id = $1 AND cancel_kind IS NULL AND NOT cancelled_via_carrier`,
		o.ID); n != 1 {
		t.Error("còn kiểu hủy trên đơn")
	}
	if b1, b2 := e.balance(v1), e.balance(v2); b1 != before1 || b2 != before2 {
		t.Errorf("tồn sau mở lại %+v %+v, mong %+v %+v", b1, b2, before1, before2)
	}
	if h, r := e.heldOf(o.ID, inventory.StateHeld), e.heldOf(o.ID, inventory.StateReleased); h != 3 || r != 3 {
		t.Errorf("giữ %d, đã nhả %d, mong 3 và 3", h, r)
	}
	if n := e.history(o.ID, `from_status = 'cancelled' AND to_status = 'confirmed' AND reason = 'reopened'`); n != 1 {
		t.Errorf("%d dòng lịch sử mở lại", n)
	}
	var held bool
	if err := e.app(func(tx pgx.Tx) error {
		var err error
		held, err = order.ReadStockHeld(t.Context(), tx, got)
		return err //nolint:wrapcheck // test
	}); err != nil || !held {
		t.Errorf("tự gửi hãng thấy giữ đủ hàng: %v %v, mong true", held, err)
	}
	if e.eventCount(o.ID, order.TopicOrderUpdated, got.Version-1) != 1 ||
		e.eventCount(o.ID, order.TopicOrderConfirmed, got.Version) != 1 {
		t.Error("thiếu order.updated hoặc order.confirmed của lần mở lại")
	}
}

// Hủy rồi mở lại ba vòng: mỗi lần hủy nhả hết hàng và lượt mã, mỗi lần mở lại giữ và dùng đúng một lần, tổng tiền không
// đổi.
func TestReopen_TwiceCancelReopen(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	first, cid, _ := e.sale10Order()
	o := first
	for i := range 3 {
		c := e.mustCancel(o)
		e.wantNoneHeld(o.ID)
		if n := e.usedCount(cid); n != 0 {
			t.Fatalf("vòng %d: used_count sau hủy %d", i, n)
		}
		o = e.mustReopen(c)
		if n := e.usedCount(cid); n != 1 || e.redemption(o.ID) != "active" {
			t.Fatalf("vòng %d: used_count sau mở lại %d, lượt %s", i, n, e.redemption(o.ID))
		}
		if o.GrandTotal != first.GrandTotal || o.CouponDiscount != first.CouponDiscount {
			t.Fatalf("vòng %d: tổng %d giảm mã %d, mong %d %d", i, o.GrandTotal, o.CouponDiscount, first.GrandTotal,
				first.CouponDiscount)
		}
		if h := e.heldOf(o.ID, inventory.StateHeld); h != 3 {
			t.Fatalf("vòng %d: giữ %d, mong 3", i, h)
		}
		if n := e.count(`SELECT count(*) FROM ord.orders WHERE id = $1 AND edited_fields = '{}'`, o.ID); n != 1 {
			t.Fatalf("vòng %d: dùng lại đúng mã cũ mà đơn bị ghi là đã sửa tay", i)
		}
	}
}

// Hàng đã bán cho đơn khác: đơn web → ErrOutOfStock, đơn còn nguyên; đơn nhân viên lên giữ được, tồn có thể bán −1.
func TestReopen_OutOfStock(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	for _, channel := range []string{order.ChannelWeb, order.ChannelManual} {
		v := e.variant(100000, 1)
		in := e.m2Input(0, ln(v, 1, 0))
		in.Channel = channel
		c := e.mustCancel(e.mustCreateM2(in).Order)
		e.mustCreateM2(e.m2Input(0, ln(v, 1, 0)))
		_, err := e.reopen(c)
		if channel == order.ChannelWeb {
			wantOutOfStock(t, "mở lại đơn web", err, v, 0)
			e.wantStillCancelled(c)
			continue
		}
		if err != nil {
			t.Fatalf("mở lại đơn nhân viên: %v", err)
		}
		if b := e.balance(v); b.Available != -1 {
			t.Errorf("có thể bán %d, mong -1", b.Available)
		}
	}
}

// Mã hết lượt: từ chối, đơn còn nguyên; bỏ mã thì mở được, tổng tăng đúng phần giảm. Hủy, mở lại lần nữa: đơn đã bỏ mã
// không dùng lại mã.
func TestReopen_CouponExhausted(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	cid := e.coupon(sale10("MOTLUOT", 1))
	v1, v2 := e.variant(250000, 10), e.variant(180000, 10)
	o := e.mustCreateM2(e.dh01(v1, v2, "MOTLUOT")).Order
	c := e.mustCancel(o)
	other := e.mustCreateM2(e.dh01(v1, v2, "MOTLUOT")).Order
	if _, err := e.reopen(c); !errors.Is(err, promotion.ErrCouponRejected) {
		t.Fatalf("mã hết lượt: %v, mong ErrCouponRejected", err)
	}
	e.wantStillCancelled(c)
	got, err := e.reopenAt(o.ID, order.ReopenInput{Version: c.Version, DropCoupon: true})
	if err != nil {
		t.Fatalf("bỏ mã: %v", err)
	}
	want := o.GrandTotal + o.CouponDiscount
	if o.CouponDiscount == 0 || got.CouponDiscount != 0 || got.GrandTotal != want || got.CODAmount != want {
		t.Fatalf("bỏ mã: giảm %d tổng %d COD %d, mong 0 %d %d", got.CouponDiscount, got.GrandTotal, got.CODAmount, want, want)
	}
	var net int64
	for _, it := range got.Items {
		net += it.NetAmount
	}
	if net != got.GrandTotal-got.ShippingFee {
		t.Errorf("tổng doanh thu dòng %d, mong %d", net, got.GrandTotal-got.ShippingFee)
	}
	e.mustCancel(other)
	again := e.mustReopen(e.mustCancel(got))
	if again.GrandTotal != want || e.usedCount(cid) != 0 {
		t.Errorf("mở lại lần hai: tổng %d, used_count %d, mong %d và 0", again.GrandTotal, e.usedCount(cid), want)
	}
}

// Mã giữ lượt khi hủy (release_on_cancel tắt): mở lại không tính thêm lượt, giữ phần giảm; bỏ mã thì trả lượt.
func TestReopen_CouponKeptOnCancel(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	o, cid, _ := e.sale10Order()
	e.exec(`UPDATE promotion.coupons SET release_on_cancel = false WHERE id = $1`, cid)
	got := e.mustReopen(e.mustCancel(o))
	if got.GrandTotal != o.GrandTotal || e.usedCount(cid) != 1 {
		t.Errorf("giữ mã: tổng %d used_count %d, mong %d và 1", got.GrandTotal, e.usedCount(cid), o.GrandTotal)
	}
	c := e.mustCancel(got)
	got, err := e.reopenAt(o.ID, order.ReopenInput{Version: c.Version, DropCoupon: true})
	if err != nil {
		t.Fatal(err)
	}
	if got.GrandTotal != o.GrandTotal+o.CouponDiscount || e.usedCount(cid) != 0 {
		t.Errorf("bỏ mã: tổng %d used_count %d", got.GrandTotal, e.usedCount(cid))
	}
}

// Đơn không ở cancelled, đang chờ hãng hủy (còn vận đơn), đơn đổi hàng → ErrInvalidTransition; version cũ →
// ErrVersionConflict; đơn không có → ErrNotFound; thiếu địa chỉ → ErrAddressIncomplete.
func TestReopen_Refusals(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	live, _, _ := e.confirmedDH01()
	if _, err := e.reopen(live); !errors.Is(err, order.ErrInvalidTransition) {
		t.Errorf("đơn confirmed: %v", err)
	}
	shipped, _ := e.attachedDH01()
	if _, err := e.reopen(e.mustCancel(shipped)); !errors.Is(err, order.ErrInvalidTransition) {
		t.Errorf("đơn chờ hãng hủy: %v", err)
	}
	c := e.mustCancel(live)
	if _, err := e.reopenAt(c.ID, order.ReopenInput{Version: c.Version - 1}); !errors.Is(err, order.ErrVersionConflict) {
		t.Errorf("version cũ: %v", err)
	}
	if _, err := e.reopenAt(uuid.New(), order.ReopenInput{Version: 1}); !errors.Is(err, order.ErrNotFound) {
		t.Errorf("đơn không có: %v", err)
	}
	e.exec(`UPDATE ord.orders SET order_type = 'exchange' WHERE id = $1`, c.ID)
	if _, err := e.reopen(c); !errors.Is(err, order.ErrInvalidTransition) {
		t.Errorf("đơn đổi hàng: %v", err)
	}
	in := e.m2Input(0, ln(e.variant(100000, 5), 1, 0))
	in.Intent, in.ShipAddress = order.IntentDraft, nil
	d := e.mustCancel(e.mustCreateM2(in).Order)
	if _, err := e.reopen(d); !errors.Is(err, order.ErrAddressIncomplete) {
		t.Errorf("thiếu địa chỉ: %v", err)
	}
	e.wantStillCancelled(d)
}

// Đơn flash sale đã hủy (suất đã về đợt) không mở lại được.
func TestReopen_FlashRefused(t *testing.T) {
	t.Parallel()
	f := newFlashEnv(t)
	s := f.schedule(1, 1, 30)
	r := f.mustBuy(f.in(s, f.customers(1)[0], 1))
	id := r.OrderID
	if err := f.cancelOrder(id); err != nil {
		t.Fatal(err)
	}
	o := f.getOrder(id)
	if err := f.app(func(tx pgx.Tx) error {
		_, err := f.writer().Reopen(t.Context(), tx, f.seller, id, order.ReopenInput{Version: o.Version}, f.actor, f.start)
		return err //nolint:wrapcheck // test
	}); !errors.Is(err, order.ErrInvalidTransition) {
		t.Errorf("đơn flash: %v, mong ErrInvalidTransition", err)
	}
}

// Cặp nghi trùng còn mở: hủy một đơn thì hai đơn hết cờ, mở lại thì cờ bật lại, không thêm cặp.
func TestReopen_DuplicateFlagBack(t *testing.T) {
	t.Parallel()
	d, _, o1, o2 := newDupPair(t)
	c := d.cancelPlain(o2.ID)
	d.drain()
	if d.suspect(o1.ID) || d.suspect(o2.ID) {
		t.Fatal("còn cờ sau khi hủy")
	}
	if err := d.app(func(tx pgx.Tx) error {
		_, err := d.w().Reopen(t.Context(), tx, d.seller, c.ID, order.ReopenInput{Version: c.Version}, d.actor, at(16))
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatalf("mở lại: %v", err)
	}
	d.drain()
	if !d.suspect(o1.ID) || !d.suspect(o2.ID) || d.links(o1.ID, o2.ID, "") != 1 {
		t.Errorf("cờ sau mở lại: %v %v, %d cặp", d.suspect(o1.ID), d.suspect(o2.ID), d.links(o1.ID, o2.ID, ""))
	}
}

// Khôi phục đơn khi tiền khách chuyển về sau lúc hủy (TT-7, chủ shop 30/12/2026): KeepCoupon giữ nguyên tiền giảm của mã dù mã
// đã hết lượt, không trừ thêm lượt.
func TestReopen_KeepCoupon(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	cid := e.coupon(sale10("GIUMA", 1))
	v1, v2 := e.variant(250000, 10), e.variant(180000, 10)
	o := e.mustCreateM2(e.dh01(v1, v2, "GIUMA")).Order
	c := e.mustCancel(o)
	e.mustCreateM2(e.dh01(v1, v2, "GIUMA")) // đơn khác lấy lượt duy nhất
	got, err := e.reopenAt(o.ID, order.ReopenInput{Version: c.Version, KeepCoupon: true})
	if err != nil {
		t.Fatalf("khôi phục giữ mã: %v", err)
	}
	if o.CouponDiscount == 0 || got.CouponDiscount != o.CouponDiscount || got.GrandTotal != o.GrandTotal || e.usedCount(cid) != 1 {
		t.Errorf("giảm %d tổng %d lượt %d, mong %d %d 1", got.CouponDiscount, got.GrandTotal, e.usedCount(cid), o.CouponDiscount, o.GrandTotal)
	}
}

// Đơn khôi phục giữ mã không còn lượt mã đang hiệu lực: sửa số lượng sau đó không được lặng lẽ bỏ tiền giảm của mã (đơn đắt
// lên mà không ai chọn), cũng không trừ thêm lượt.
func TestReopen_KeepCoupon_EditKeepsDiscount(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	cid := e.coupon(sale10("GIUMA2", 1))
	v1, v2 := e.variant(250000, 10), e.variant(180000, 10)
	o := e.mustCreateM2(e.dh01(v1, v2, "GIUMA2")).Order
	c := e.mustCancel(o)
	e.mustCreateM2(e.dh01(v1, v2, "GIUMA2")) // đơn khác lấy lượt duy nhất
	got, err := e.reopenAt(o.ID, order.ReopenInput{Version: c.Version, KeepCoupon: true})
	if err != nil {
		t.Fatalf("khôi phục giữ mã: %v", err)
	}
	lines := make([]order.EditLine, 0, len(got.Items))
	for i, it := range got.Items {
		qty := it.Qty
		if i == 0 {
			qty++
		}
		lines = append(lines, editKeep(it, qty, 0))
	}
	after := e.mustEdit(got.ID, order.EditInput{Version: got.Version, Lines: editLines(lines...)}, e.actor)
	if o.CouponDiscount == 0 || after.CouponDiscount != o.CouponDiscount || e.usedCount(cid) != 1 {
		t.Errorf("sau sửa: giảm của mã %d lượt %d, mong giữ %d và 1 lượt", after.CouponDiscount, e.usedCount(cid), o.CouponDiscount)
	}
	if after.GrandTotal <= got.GrandTotal {
		t.Errorf("thêm một món mà tổng không tăng: %d → %d", got.GrandTotal, after.GrandTotal)
	}
}

// Mở lại đơn web hết hàng nhiều món: lỗi kể đủ từng món thiếu và số còn bán được (TT-7).
func TestReopen_OutOfStock_ListsAllItems(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	v1, v2, v3 := e.variant(100000, 1), e.variant(120000, 1), e.variant(90000, 5)
	in := e.m2Input(0, ln(v1, 1, 0), ln(v2, 1, 0), ln(v3, 1, 0))
	in.Channel = order.ChannelWeb
	c := e.mustCancel(e.mustCreateM2(in).Order)
	e.mustCreateM2(e.m2Input(0, ln(v1, 1, 0), ln(v2, 1, 0)))
	_, err := e.reopen(c)
	oos, ok := errors.AsType[*order.OutOfStockError](err)
	if !ok {
		t.Fatalf("mở lại: %v, mong OutOfStockError", err)
	}
	short := map[uuid.UUID]int32{}
	for _, it := range oos.Short {
		short[it.VariantID] = it.Available
	}
	if _, has3 := short[v3]; len(short) != 2 || has3 || short[v1] != 0 || short[v2] != 0 {
		t.Errorf("món thiếu %v, mong đúng hai món đầu, còn 0", oos.Short)
	}
	if _, has1 := short[v1]; !has1 {
		t.Errorf("thiếu món đầu trong danh sách: %v", oos.Short)
	}
	e.wantStillCancelled(c)
}
