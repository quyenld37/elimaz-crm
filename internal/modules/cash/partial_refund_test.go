package cash_test

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/order"
)

// partialDelivery: hãng giao 1 trong 2 món của đơn o và thu collected; phần còn lại thành phiếu partial_delivery.
func (f *feed) partialDelivery(o order.Order, collected int64) {
	f.e.t.Helper()
	var ship uuid.UUID
	f.do("tạo vận đơn", func(tx pgx.Tx) error {
		s, err := f.e.shop.Shipment(f.e.t.Context(), tx, f.e.seller, o.ID, f.e.user)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		ship = s.ID
		return nil
	})
	f.partialDeliveryOf(o, ship, collected)
}

// partialDeliveryOf là partialDelivery cho đơn đã có vận đơn ship.
func (f *feed) partialDeliveryOf(o order.Order, ship uuid.UUID, collected int64) {
	f.e.t.Helper()
	f.do("hãng lấy hàng", func(tx pgx.Tx) error {
		_, err := f.e.w.OnShipmentEvent(f.e.t.Context(), tx, f.e.seller, o.ID, ship, order.StepPickedUp, f.e.orderActor(),
			time.Now().UTC())
		return err //nolint:wrapcheck // test
	})
	f.e.staff.Exec(f.e.t, f.e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(f.e.t.Context(), `UPDATE fulfillment.shipments SET partial = true, cod_collected_amount = $2
			WHERE id = $1`, ship, collected)
		return err //nolint:wrapcheck // test
	})
	f.do("giao một phần", func(tx pgx.Tx) error {
		ctx, a, now, item := f.e.t.Context(), f.e.orderActor(), time.Now().UTC(), o.Items[0].ID
		if _, err := f.e.w.MarkDeliveredPartial(ctx, tx, f.e.seller, o.ID, ship,
			[]order.DeliveredLine{{OrderItemID: item, Qty: 1}}, a, now); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err := f.e.w.CreatePartialReturn(ctx, tx, f.e.seller, o.ID, ship,
			[]order.ReturnLineInput{{OrderItemID: item, Quantity: 1}}, a, now)
		return err //nolint:wrapcheck // test
	})
}

// Đơn 630.000 (2 món 300.000, ship 30.000), khách chỉ nhận 1 món, tức phải trả 330.000: phần đã trả quá số đó thành khoản
// hoàn partial_delivery; chi xong tiền của đơn giữ nguyên và không mở thêm khoản nào.
func TestPartialDelivery_NoMoneyLost(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name                     string
		prepaid, collected, want int64
	}{
		{"chuyển khoản đủ", 630000, 0, 300000},
		{"cọc 200.000, hãng thu phần còn lại của món nhận", 200000, 130000, 0},
		{"cọc 200.000, hãng thu đủ COD của cả đơn", 200000, 430000, 300000},
		{"cọc 400.000, hãng không thu", 400000, 0, 70000},
		{"cọc 200.000, hãng thu thiếu", 200000, 0, 0},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			f, o := prepaidFeed(t, cash.MethodBankTransfer, c.prepaid)
			f.partialDelivery(o, c.collected)
			f.wantOwed("sau giao một phần", c.want, o.ID)
			for _, ob := range f.open([]uuid.UUID{o.ID}) {
				if ob.Source != cash.RefundPartialDelivery {
					t.Errorf("nguồn khoản hoàn %s, muốn %s", ob.Source, cash.RefundPartialDelivery)
				}
			}
			before := f.e.money(o.ID)
			if paid := f.settle(o.ID); paid != c.want {
				t.Errorf("đã chi %d, muốn %d", paid, c.want)
			}
			if after := f.e.money(o.ID); after != before {
				t.Errorf("tiền của đơn đổi sau khi chi: %+v → %+v", before, after)
			}
			f.e.mustDeliver(f.e.orderEvent(o.ID, order.TopicOrderDelivered)) // giao lại sự kiện
			f.wantOwed("sau khi chi và giao lại sự kiện", 0, o.ID)
		})
	}
}

// Đơn thay thế 2 món 150.000 (cấn trừ 177.049 tiền món cũ, COD 122.951), khách chỉ nhận 1 món. Kho chưa nhận món cũ → chưa
// hoàn gì; nhận đủ → hoàn phần tiền khách trả quá món nhận (khoản exchange), chi được dù đơn đã gửi hãng; món cũ không về
// (nhận thiếu) → không hoàn.
func TestPartialDelivery_ExchangeOrder(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name      string
		collected int64
		old       order.ReceiveQtyLine
		want      int64
	}{
		{"hãng không thu, món cũ về", 0, order.ReceiveQtyLine{Sellable: 1}, 27049},
		{"hãng thu đủ COD, món cũ về", 122951, order.ReceiveQtyLine{Sellable: 1}, 150000},
		{"hãng thu đủ COD, món cũ không về", 122951, order.ReceiveQtyLine{Missing: 1}, 0},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			f := newFeed(t)
			x := f.e.exchangedQty(150000, 2)
			f.run()
			var o order.Order
			f.do("đọc đơn thay thế", func(tx pgx.Tx) (err error) {
				o, err = order.Get(t.Context(), tx, f.e.seller, x.replacement)
				return err //nolint:wrapcheck // test
			})
			f.partialDelivery(o, c.collected)
			f.wantOwed("kho chưa nhận món cũ", 0, x.orig.ID, o.ID)
			c.old.OrderItemID = x.itemB
			f.do("kho nhận món cũ", func(tx pgx.Tx) error {
				_, err := f.e.w.ReceiveReturnQty(t.Context(), tx, f.e.seller, x.ret.ID, x.ret.Version,
					[]order.ReceiveQtyLine{c.old}, f.e.orderActor(), time.Now().UTC())
				return err //nolint:wrapcheck // test
			})
			f.wantOwed("kho đã nhận món cũ", c.want, x.orig.ID, o.ID)
			if paid := f.settle(x.orig.ID, o.ID); paid != c.want {
				t.Errorf("đã chi %d, muốn %d", paid, c.want)
			}
			f.wantOwed("sau khi chi", 0, x.orig.ID, o.ID)
		})
	}
}

// Đơn giao đủ (không phiếu partial_delivery) không mở khoản nào khi nghe order.delivered.
func TestFullDelivery_NoRefund(t *testing.T) {
	t.Parallel()
	f, o := prepaidFeed(t, cash.MethodBankTransfer, 630000)
	f.do("giao đủ", func(tx pgx.Tx) error { return f.e.deliverOrder(t.Context(), tx, o.ID) })
	f.wantOwed("giao đủ", 0, o.ID)
}
