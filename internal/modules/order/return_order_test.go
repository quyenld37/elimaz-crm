package order_test

import (
	"errors"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/realtime/realtimetest"
	"elimaz.com.vn/crm/internal/queries"
	"elimaz.com.vn/crm/internal/queries/orderview"
)

// Đơn trả hàng (ADR-52): đơn riêng sinh từ phiếu khách trả, chỉ đi theo phiếu.

// returnOrderSource là đơn đã giao A ×2 giá 300.000 giảm dòng 50.000 và B ×1 giá 100.000; trả đơn, biến thể A.
func (e *orderEnv) returnOrderSource() (order.Order, uuid.UUID) {
	e.t.Helper()
	a, b := e.variant(300000, 10), e.variant(100000, 10)
	return e.deliveredOrder(ln(a, 2, 50000), ln(b, 1, 0)), a
}

// returnA tạo phiếu khách trả 1 cái A của o với phí fee; trả phiếu và đơn trả của nó.
func (e *orderEnv) returnA(o order.Order, a uuid.UUID, fee int64) (order.Return, order.Order) {
	e.t.Helper()
	in := custReturn(rl(itemOf(e.t, o, a).ID, 1))
	in.ReturnFee = fee
	r := e.mustReturn(o.ID, in)
	if r.ReturnOrderID == nil {
		e.t.Fatalf("phiếu %s không có đơn trả", r.Code)
	}
	return r, e.get(*r.ReturnOrderID)
}

// listedReturn đọc phiếu của đơn trả id như danh sách Trả hàng.
func (e *orderEnv) listedReturn(id uuid.UUID) order.Return {
	e.t.Helper()
	rs, _ := e.listReturns(e.seller, order.ReturnFilter{OrderID: &id})
	if len(rs) != 1 {
		e.t.Fatalf("đơn trả %s có %d phiếu", id, len(rs))
	}
	return rs[0]
}

func (e *orderEnv) mustDetail(id uuid.UUID) order.OrderDetail {
	e.t.Helper()
	d, err := e.detail(e.seller, id)
	if err != nil {
		e.t.Fatal(err)
	}
	return d
}

func (e *orderEnv) eventsOf(id uuid.UUID) int {
	return e.count(`SELECT count(*) FROM platform.domain_events WHERE aggregate_type = 'order' AND aggregate_id = $1`, id.String())
}

// Trả 1 cái A, phí 20.000 → tiền hàng 275.000 (giảm dòng chia đều), phải trả khách 255.000; đơn trả mã DH riêng, nhãn
// Đang chuyển, COD 0, thu người nhận −255.000, không giữ hàng, không sự kiện, không sửa được trường nào; tồn không đổi;
// hai đơn trỏ nhau.
func TestReturnOrder_Created(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	o, a := e.returnOrderSource()
	before := e.balance(a)
	r, ro := e.returnA(o, a, 20000)
	if r.RefundAmount != 255000 || r.ReturnFee != 20000 || r.Items[0].RefundAmount != 275000 || r.ReturnOrderCode != ro.Code {
		t.Fatalf("phiếu: %+v", r)
	}
	if ro.OrderType != order.OrderTypeCustomerReturn || ro.Status != order.StatusConfirmed || ro.Code == o.Code ||
		ro.CustomerID != o.CustomerID || ro.WarehouseID != o.WarehouseID || ro.ShipAddress != o.ShipAddress {
		t.Errorf("đơn trả: %+v", ro)
	}
	if ro.Subtotal != 300000 || ro.LineDiscountTotal != 25000 || ro.GrandTotal != 275000 || ro.CODAmount != 0 ||
		ro.ShippingFee != 0 || len(ro.Items) != 1 || ro.Items[0].VariantID != a || ro.Items[0].Qty != 1 {
		t.Errorf("tiền đơn trả: %+v", ro)
	}
	if e.balance(a) != before || e.heldOf(ro.ID, "held") != 0 || e.eventsOf(ro.ID) != 0 {
		t.Errorf("đơn trả đụng tồn hoặc phát sự kiện: tồn %+v → %+v", before, e.balance(a))
	}
	d, src := e.mustDetail(ro.ID), e.mustDetail(o.ID)
	if d.Label != orderview.LabelShipping || d.EditScope != (order.EditScope{}) || d.Links.Source == nil ||
		*d.Links.Source != (order.Ref{ID: o.ID, Code: o.Code}) || d.Links.CollectAmount != -255000 {
		t.Errorf("chi tiết đơn trả: nhãn %s, sửa %+v, liên kết %+v", d.Label, d.EditScope, d.Links)
	}
	if len(src.Links.Returns) != 1 || src.Links.Returns[0] != (order.Ref{ID: ro.ID, Code: ro.Code}) ||
		src.Links.Source != nil || src.Status != order.StatusDelivered {
		t.Errorf("đơn gốc: %+v", src.Links)
	}
}

// Đơn gốc có giảm cả đơn: phần chênh của dòng trả tách thành giảm dòng và phần giảm cả đơn, tiền hàng đúng bằng phiếu;
// chiết khấu của dòng ở danh sách Trả hàng gồm cả hai phần, bằng tổng giảm của đơn trả.
func TestReturnOrder_OrderDiscount(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	a, b := e.variant(300000, 10), e.variant(100001, 10)
	in := e.m2Input(0, ln(a, 3, 10000), ln(b, 1, 0))
	in.OrderDiscount = 33333
	o := e.deliveredFrom(in)
	it := itemOf(t, o, a)
	for i := range 3 {
		r := e.mustReturn(o.ID, custReturn(rl(it.ID, 1)))
		ro := e.get(*r.ReturnOrderID)
		if ro.GrandTotal != r.RefundAmount || ro.DiscountTotal != 300000-r.RefundAmount || ro.OrderDiscount <= 0 ||
			ro.LineDiscountTotal != 3333 {
			t.Errorf("lần %d: phiếu %d, đơn trả %+v", i, r.RefundAmount, ro)
		}
		if got := e.listedReturn(ro.ID).Items[0].Discount; got != ro.DiscountTotal {
			t.Errorf("lần %d: chiết khấu trên danh sách %d, đơn trả %d", i, got, ro.DiscountTotal)
		}
	}
}

// Giảm 1đ của 3 món 100.000, trả từng món: món cuối gánh phần lẻ (hoàn 100.001) nhưng chiết khấu không âm.
func TestReturnOrder_DiscountNotNegative(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	a := e.variant(100000, 10)
	o := e.deliveredOrder(ln(a, 3, 1))
	it := itemOf(t, o, a)
	for i, want := range []int64{1, 1, 0} {
		r := e.mustReturn(o.ID, custReturn(rl(it.ID, 1)))
		ro := e.get(*r.ReturnOrderID)
		if got := e.listedReturn(ro.ID).Items[0].Discount; got != want || ro.DiscountTotal != want {
			t.Errorf("lần %d: chiết khấu trên danh sách %d, đơn trả %d, muốn %d", i, got, ro.DiscountTotal, want)
		}
	}
}

// 50 lệnh nhận cùng một phiếu → đúng một lần: đơn trả Thành công, tồn +1, một sự kiện của đơn gốc mang 255.000.
func TestReturnOrder_ReceiveOnce(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	o, a := e.returnOrderSource()
	r, ro := e.returnA(o, a, 20000)
	before := e.balance(a).OnHand
	errs := make([]error, 50)
	var wg sync.WaitGroup
	for i := range errs {
		wg.Go(func() { _, errs[i] = e.receive(r, receiveAll(r, order.ConditionSellable)...) })
	}
	wg.Wait()
	ok := 0
	for _, err := range errs {
		switch {
		case err == nil:
			ok++
		case !errors.Is(err, order.ErrVersionConflict) && !errors.Is(err, order.ErrReturnNotAllowed):
			t.Fatalf("lỗi lạ: %v", err)
		}
	}
	if ok != 1 {
		t.Fatalf("%d lần nhận thành công", ok)
	}
	if got := e.get(ro.ID); got.Status != order.StatusDelivered || got.Version != ro.Version+1 || e.eventsOf(ro.ID) != 0 {
		t.Errorf("đơn trả sau khi nhận: %s v%d", got.Status, got.Version)
	}
	if n := e.balance(a).OnHand; n != before+1 {
		t.Errorf("tồn %d → %d", before, n)
	}
	if ev := e.returnEvent(o.ID, order.TopicOrderPartiallyReturned); ev["refundAmount"] != float64(255000) {
		t.Errorf("sự kiện: %v", ev)
	}
}

// Đơn trả không vào chỉ số mua hàng của khách: tạo phiếu thì không số nào đổi; kho nhận xong thì vẫn 1 đơn đã giao, chi
// tiêu 680.000 (tiền hàng 650.000, phí ship 30.000) giảm đúng tiền hàng trả 275.000 (phí trả hàng không làm tăng chi tiêu).
func TestReturnOrder_NotCounted(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	o, a := e.returnOrderSource()
	w := customer.Writer{Events: events.NewRegistry(), Queue: queue.NewQueue(), Realtime: &realtimetest.RecordingBus{}}
	want := func(step string, spent int64) {
		t.Helper()
		var s customer.Stats
		if err := e.app(func(tx pgx.Tx) error {
			if err := w.RecomputeStats(t.Context(), tx, o.CustomerID, e.dbNow()); err != nil {
				return err //nolint:wrapcheck // test
			}
			var err error
			s, err = customer.StatsFor(t.Context(), tx, o.CustomerID)
			return err //nolint:wrapcheck // test
		}); err != nil {
			t.Fatal(err)
		}
		if s.OrderCount != 1 || s.DeliveredCount != 1 || s.ReturnedCount != 0 || s.TotalSpent != spent {
			t.Errorf("%s: %+v, muốn 1 đơn, 1 đã giao, chi tiêu %d", step, s, spent)
		}
	}
	want("trước khi trả", 680000)
	r, _ := e.returnA(o, a, 20000)
	want("vừa tạo đơn trả", 680000)
	if _, err := e.receive(r, receiveAll(r, order.ConditionSellable)...); err != nil {
		t.Fatal(err)
	}
	want("kho nhận xong", 405000)
}

// Trả 2 cái A phí 50.000 (tiền hàng 550.000, phải trả 500.000), về 1 thiếu 1 → floor(500.000 × 275.000 / 550.000) =
// 250.000; tiền hàng của dòng 275.000; đơn trả vẫn Thành công. Thiếu cả hai → 0.
func TestReturnOrder_MissingItem(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	for _, c := range []struct {
		back         int32
		refund, line int64
	}{{1, 250000, 275000}, {0, 0, 0}} {
		o, a := e.returnOrderSource()
		in := custReturn(rl(itemOf(t, o, a).ID, 2))
		in.ReturnFee = 50000
		r := e.mustReturn(o.ID, in)
		got := e.mustReceiveQty(r, order.ReceiveQtyLine{OrderItemID: r.Items[0].OrderItemID, Sellable: c.back, Missing: 2 - c.back})
		if got.RefundAmount != c.refund || got.Items[0].RefundAmount != c.line {
			t.Errorf("về %d: phải trả %d, tiền hàng %d", c.back, got.RefundAmount, got.Items[0].RefundAmount)
		}
		// Món thiếu làm giảm tiền hoàn, không phải chiết khấu.
		if off := e.listedReturn(*r.ReturnOrderID).Items[0].Discount; off != 50000 {
			t.Errorf("về %d: chiết khấu %d, muốn 50.000", c.back, off)
		}
		if d := e.mustDetail(*r.ReturnOrderID); d.Status != order.StatusDelivered || d.Links.CollectAmount != -c.refund {
			t.Errorf("về %d: đơn trả %s, thu %d", c.back, d.Status, d.Links.CollectAmount)
		}
	}
}

// Phí và số trả khách trong khoảng 0 tới tiền hàng (275.000); phiếu đổi không nhận hai số này.
func TestCreateReturn_FeeBounds(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	n := func(v int64) *int64 { return &v }
	for _, c := range []struct {
		name   string
		fee    int64
		refund *int64
		want   int64 // -1: ErrInvalidInput
	}{
		{"không phí", 0, nil, 275000},
		{"phí bằng tiền hàng", 275000, nil, 0},
		{"phí quá tiền hàng", 275001, nil, -1},
		{"phí âm", -1, nil, -1},
		{"số trả nhập tay", 20000, n(260000), 260000},
		{"số trả 0", 0, n(0), 0},
		{"số trả quá tiền hàng", 0, n(275001), -1},
		{"số trả âm", 0, n(-1), -1},
	} {
		o, a := e.returnOrderSource()
		in := custReturn(rl(itemOf(t, o, a).ID, 1))
		in.ReturnFee, in.RefundAmount = c.fee, c.refund
		r, err := e.createReturn(o.ID, in)
		switch {
		case c.want < 0 && !errors.Is(err, order.ErrInvalidInput):
			t.Errorf("%s: %v, mong ErrInvalidInput", c.name, err)
		case c.want >= 0 && (err != nil || r.RefundAmount != c.want || r.ReturnFee != c.fee):
			t.Errorf("%s: %+v %v", c.name, r, err)
		}
	}
	o, a := e.returnOrderSource()
	repl := e.m2Input(0, ln(a, 1, 0))
	in := order.CreateReturnInput{
		Kind: order.ReturnExchange, Lines: []order.ReturnLineInput{rl(itemOf(t, o, a).ID, 1)}, Replacement: &repl, ReturnFee: 1000,
	}
	if _, err := e.createReturn(o.ID, in); !errors.Is(err, order.ErrInvalidInput) {
		t.Errorf("phiếu đổi có phí: %v", err)
	}
	in.ReturnFee = 0
	if r := e.mustReturn(o.ID, in); r.ReturnOrderID != nil {
		t.Errorf("phiếu đổi sinh đơn trả: %+v", r)
	}
}

// Mọi lệnh thẳng trên đơn trả bị từ chối, đơn không đổi.
func TestReturnOrder_Refuses(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	o, a := e.returnOrderSource()
	_, ro := e.returnA(o, a, 0)
	note := "ghi chú"
	_, errCancel := e.cancel(ro)
	_, errDelete := e.deleteAt(ro.ID, ro.Version)
	_, errConfirm := e.confirm(ro.ID, ro.Version, e.actor, e.now())
	_, errEdit := e.editOrder(ro.ID, order.EditInput{Version: ro.Version, CarrierNote: &note}, e.actor)
	_, errReturn := e.createReturn(ro.ID, custReturn(rl(ro.Items[0].ID, 1)))
	for name, err := range map[string]error{
		"hủy": errCancel, "xóa": errDelete, "xác nhận": errConfirm, "sửa": errEdit, "tạo phiếu trả": errReturn,
		"gắn vận đơn": e.attachBy(ro.ID, uuid.New()),
	} {
		if !errors.Is(err, order.ErrInvalidTransition) {
			t.Errorf("%s: %v, mong ErrInvalidTransition", name, err)
		}
	}
	if res, err := e.pack("packed", ro.ID); err != nil || res[0].Result != order.PackingNotAllowed {
		t.Errorf("đóng gói: %+v %v", res, err)
	}
	if got := e.get(ro.ID); got.Version != ro.Version || got.Status != order.StatusConfirmed {
		t.Errorf("đơn trả đổi: %s v%d", got.Status, got.Version)
	}
}

// Hủy phiếu → đơn trả Đã hủy, thu người nhận 0, đơn gốc hết liên kết, không sự kiện; trả lại được đúng món đó.
func TestReturnOrder_CancelReturn(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	o, a := e.returnOrderSource()
	r, ro := e.returnA(o, a, 20000)
	if _, err := e.cancelReturn(r); err != nil {
		t.Fatal(err)
	}
	d := e.mustDetail(ro.ID)
	if d.Status != order.StatusCancelled || d.CancelReason == nil || *d.CancelReason != order.CancelOther ||
		d.Links.CollectAmount != 0 || d.Links.Source == nil || e.eventsOf(ro.ID) != 0 {
		t.Errorf("đơn trả sau khi hủy phiếu: %s %v %+v", d.Status, d.CancelReason, d.Links)
	}
	if _, err := e.reopenAt(ro.ID, order.ReopenInput{Version: d.Version}); !errors.Is(err, order.ErrInvalidTransition) {
		t.Errorf("mở lại đơn trả đã hủy: %v, mong ErrInvalidTransition", err)
	}
	if l := e.mustDetail(o.ID).Links; len(l.Returns) != 0 {
		t.Errorf("đơn gốc còn liên kết: %+v", l)
	}
	if r2, _ := e.returnA(o, a, 0); r2.RefundAmount != 275000 {
		t.Errorf("phiếu tạo lại: %+v", r2)
	}
}

// Xóa đơn gốc khi phiếu còn mở: đơn xóa được là đơn chưa giao nên kho không nhận (chủ shop 29/12/2026); phiếu vẫn hủy được,
// đơn trả Đã hủy, tồn không đổi.
func TestReturnOrder_SourceDeleted(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	v := e.variant(200000, 5)
	o := e.newOrderOf(v, 2)
	r := e.mustReturn(o.ID, custReturn(rl(o.Items[0].ID, 1)))
	e.mustDelete(e.get(o.ID))
	e.refusedReturn("đơn gốc đã xóa", v, order.ErrReturnNotAllowed, func() (order.Return, error) {
		return e.receive(r, receiveAll(r, order.ConditionSellable)...)
	})
	if _, err := e.cancelReturn(r); err != nil {
		t.Fatal(err)
	}
	if got := e.get(*r.ReturnOrderID); got.Status != order.StatusCancelled {
		t.Errorf("đơn trả %s, mong cancelled", got.Status)
	}
}

// Danh sách đơn: đơn trả nằm ở nhãn Đang chuyển (không ở Đã xác nhận), lọc loại đơn thấy đúng nó, số đếm khớp.
func TestReturnOrder_List(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	o, a := e.returnOrderSource()
	_, ro := e.returnA(o, a, 0)
	list := func(f queries.OrderFilter) []uuid.UUID {
		f.SellerID = e.seller
		var ids []uuid.UUID
		if err := e.app(func(tx pgx.Tx) error {
			rows, _, err := queries.OrderList(t.Context(), tx, f, queries.OrderCursor{}, 0)
			ids = nil
			for _, r := range rows {
				ids = append(ids, r.ID)
			}
			return err //nolint:wrapcheck // test
		}); err != nil {
			t.Fatal(err)
		}
		return ids
	}
	for name, f := range map[string]queries.OrderFilter{
		"nhãn Đang chuyển": {Labels: []orderview.LabelKey{orderview.LabelShipping}},
		"loại đơn trả":     {OrderType: order.OrderTypeCustomerReturn},
	} {
		if ids := list(f); len(ids) != 1 || ids[0] != ro.ID {
			t.Errorf("%s: %v, mong %s", name, ids, ro.ID)
		}
	}
	if ids := list(queries.OrderFilter{Labels: []orderview.LabelKey{orderview.LabelConfirmed}}); len(ids) != 0 {
		t.Errorf("nhãn Đã xác nhận: %v", ids)
	}
	if err := e.app(func(tx pgx.Tx) error {
		c, err := queries.OrderCounts(t.Context(), tx, queries.OrderFilter{SellerID: e.seller})
		if c.Labels[orderview.LabelShipping] != 1 || c.Labels[orderview.LabelConfirmed] != 0 {
			t.Errorf("số đếm: %v", c.Labels)
		}
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
}
