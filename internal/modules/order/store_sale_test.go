package order_test

import (
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/queries"
)

// storeInput là hóa đơn tại quầy của khách c, mỗi biến thể một chiếc.
func storeInput(c customer.OrderCustomerInput, vs ...uuid.UUID) order.StoreSaleInput {
	in := order.StoreSaleInput{IdempotencyKey: uuid.New(), Customer: c}
	for _, v := range vs {
		in.Lines = append(in.Lines, ln(v, 1, 0))
	}
	return in
}

// storeSale lập hóa đơn in lúc when bằng w, thu đủ tiền, giao xong; trả đơn.
func (e *orderEnv) storeSale(w order.Writer, in order.StoreSaleInput, when time.Time) order.Order {
	e.t.Helper()
	var id uuid.UUID
	if err := e.app(func(tx pgx.Tx) error {
		res, err := w.CreateStoreSale(e.t.Context(), tx, in, e.actor, when)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		id = res.Order.ID
		if err := w.ApplyPaymentTotals(e.t.Context(), tx, e.seller, id, res.Order.GrandTotal, e.actor, when); err != nil {
			return err //nolint:wrapcheck // test
		}
		return w.CompleteStoreSale(e.t.Context(), tx, e.seller, id, e.actor, when)
	}); err != nil {
		e.t.Fatalf("hóa đơn tại quầy: %v", err)
	}
	return e.get(id)
}

var walkInCustomer = customer.OrderCustomerInput{WalkIn: true} //nolint:gochecknoglobals // giá trị chỉ đọc

// Khách mua hai hóa đơn liền nhau ở quầy, rồi đặt đơn online cùng món: không đơn nào bị cờ trùng; hai đơn online thì vẫn bị.
func TestDuplicates_SkipStore(t *testing.T) {
	t.Parallel()
	d := newDupEnv(t)
	v := d.variant(100_000, 20)
	who := customer.OrderCustomerInput{FullName: "Chị Hồng", Phone: shipPhone, PhoneIsCustomers: true}
	a := d.storeSale(d.w(), storeInput(who, v), at(1))
	b := d.storeSale(d.w(), storeInput(who, v), at(2))
	online := d.placeFor(&a.CustomerID, shipPhone, at(3), v)
	d.drain()
	for name, o := range map[string]order.Order{"hóa đơn đầu": a, "hóa đơn sau": b, "đơn online": online} {
		if d.linksOf(o.ID) != 0 || d.suspect(o.ID) {
			t.Errorf("%s bị cờ trùng", name)
		}
	}
	again := d.placeFor(&a.CustomerID, shipPhone, at(4), v)
	d.drain()
	if d.links(online.ID, again.ID, "") == 0 || d.linksOf(a.ID) != 0 || d.linksOf(b.ID) != 0 {
		t.Error("hai đơn online cùng khách, cùng món phải bị cờ trùng, hóa đơn quầy thì không")
	}
}

// Hóa đơn quầy không vào việc của kho: đã giao ngay, không ở danh sách đơn mới, đã xác nhận; không gắn vận đơn được.
func TestStoreSale_InvisibleToFulfillment(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	v := e.variant(100_000, 5)
	o := e.storeSale(e.writer(), storeInput(walkInCustomer, v), e.now())
	if o.Status != order.StatusDelivered || o.Channel != order.ChannelStore || o.CurrentShipmentID != nil {
		t.Errorf("hóa đơn: %+v", o)
	}
	if err := e.app(func(tx pgx.Tx) error {
		rows, _, err := queries.OrderList(t.Context(), tx, queries.OrderFilter{
			SellerID: e.seller, Statuses: []string{order.StatusNew, order.StatusConfirmed},
		}, queries.OrderCursor{}, 10)
		if err == nil && len(rows) != 0 {
			t.Errorf("%d đơn chờ xử lý, muốn 0", len(rows))
		}
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	s := uuid.New()
	e.stubShipment(o.ID, s)
	if err := e.app(func(tx pgx.Tx) error {
		return e.writer().AttachShipmentBy(t.Context(), tx, e.seller, o.ID, s, e.actor, e.now())
	}); err == nil {
		t.Error("gắn được vận đơn vào hóa đơn quầy")
	}
	for _, step := range []order.ShipmentStep{order.StepPickedUp, order.StepDelivered} { // hãng báo cho vận đơn không phải của hóa đơn
		e.mustOnEvent(o.ID, s, step, false)
	}
	if n := e.count("SELECT count(*) FROM ord.orders WHERE id = $1 AND status = 'delivered' AND current_shipment_id IS NULL", o.ID); n != 1 {
		t.Error("sự kiện của hãng đổi hóa đơn quầy")
	}
	if b := e.balance(v); b.OnHand != 4 || b.Held != 0 || b.InTransit != 0 {
		t.Errorf("tồn: %+v", b)
	}
}

// Đổi, trả của đơn online không mở được trên hóa đơn quầy: tiền trả phải đi qua ca ở quầy.
func TestCreateReturn_StoreSaleRefused(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	o := e.storeSale(e.writer(), storeInput(walkInCustomer, e.variant(100_000, 5)), e.now())
	for _, kind := range []string{order.ReturnCustomer, order.ReturnExchange} {
		in := order.CreateReturnInput{Kind: kind, Reason: "không vừa", Lines: []order.ReturnLineInput{{OrderItemID: o.Items[0].ID, Quantity: 1}}}
		if kind == order.ReturnExchange {
			repl := e.m2Input(0, ln(e.variant(100_000, 5), 1, 0))
			in.Replacement = &repl
		}
		err := e.app(func(tx pgx.Tx) error {
			_, err := e.writer().CreateReturn(t.Context(), tx, e.seller, o.ID, in, e.actor, e.now())
			return err //nolint:wrapcheck // test
		})
		if !errors.Is(err, order.ErrReturnNotAllowed) {
			t.Errorf("%s: %v, muốn ErrReturnNotAllowed", kind, err)
		}
	}
	if n := e.count("SELECT count(*) FROM ord.returns"); n != 0 {
		t.Errorf("%d phiếu trả", n)
	}
}

// Đường giao tại quầy chỉ nhận hóa đơn quầy đã thu đủ tiền: đơn online đã xác nhận, hóa đơn chưa thu tiền đều bị từ chối.
func TestCompleteStoreSale_OnlyPaidStoreOrders(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	v := e.variant(100_000, 5)
	complete := func(tx pgx.Tx, id uuid.UUID) error {
		return e.writer().CompleteStoreSale(t.Context(), tx, e.seller, id, e.actor, e.now())
	}
	online := e.mustCreateM2(e.m2Input(0, ln(v, 1, 0))).Order
	if err := e.app(func(tx pgx.Tx) error { return complete(tx, online.ID) }); !errors.Is(err, order.ErrInvalidTransition) {
		t.Errorf("đơn online: %v", err)
	}
	if err := e.app(func(tx pgx.Tx) error {
		res, err := e.writer().CreateStoreSale(t.Context(), tx, storeInput(walkInCustomer, v), e.actor, e.now())
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		return complete(tx, res.Order.ID)
	}); !errors.Is(err, order.ErrInvalidTransition) {
		t.Errorf("hóa đơn chưa thu tiền: %v", err)
	}
	if b := e.balance(v); b.OnHand != 5 || b.Held != 1 {
		t.Errorf("tồn: %+v", b)
	}
}
