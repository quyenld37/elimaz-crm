package cash_test

import (
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/events"
)

// Tiền khách đã trả (kể cả tiền món cũ đã cấn trừ) mà đơn không còn dùng tới thì phải có khoản hoàn đúng số đó.

// feed giao cho cash_refunds mọi sự kiện đơn chưa giao, mỗi sự kiện đúng một lần, theo thứ tự ghi sổ (như worker thật).
type feed struct {
	e    *payEnv
	seen map[uuid.UUID]bool
}

func newFeed(t *testing.T) *feed {
	t.Helper()
	f := &feed{e: newPayEnv(t), seen: map[uuid.UUID]bool{}}
	f.e.staff.Exec(t, f.e.tenant, func(tx pgx.Tx) error {
		return order.EnsureDefaults(t.Context(), tx, f.e.tenant) //nolint:wrapcheck // test
	})
	return f
}

func (f *feed) run() {
	f.e.t.Helper()
	var evs []events.StoredEvent
	if err := f.e.app(func(tx pgx.Tx) error {
		rows, err := tx.Query(f.e.t.Context(), `SELECT id, seq, topic, aggregate_id, payload FROM platform.domain_events
			WHERE aggregate_type = 'order' ORDER BY id`)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		evs, err = pgx.CollectRows(rows, func(r pgx.CollectableRow) (events.StoredEvent, error) {
			ev := events.StoredEvent{TenantID: f.e.tenant, AggregateType: "order"}
			err := r.Scan(&ev.ID, &ev.Seq, &ev.Topic, &ev.AggregateID, &ev.Payload)
			return ev, err //nolint:wrapcheck // test
		})
		return err //nolint:wrapcheck // test
	}); err != nil {
		f.e.t.Fatalf("đọc sổ sự kiện: %v", err)
	}
	for _, ev := range evs {
		if !f.seen[ev.ID] && slices.Contains(f.e.refunds.Topics(), ev.Topic) {
			f.e.mustDeliver(ev)
		}
		f.seen[ev.ID] = true
	}
}

// do chạy một thao tác đơn trong tx crm_app rồi giao sự kiện của nó.
func (f *feed) do(what string, fn func(tx pgx.Tx) error) {
	f.e.t.Helper()
	if err := f.e.app(fn); err != nil {
		f.e.t.Fatalf("%s: %v", what, err)
	}
	f.run()
}

// receive là kho nhận đủ món cũ của phiếu đổi c.
func (f *feed) receive(c exchangeCase) {
	f.e.t.Helper()
	f.do("kho nhận món cũ", func(tx pgx.Tx) error {
		_, err := f.e.w.ReceiveReturnQty(f.e.t.Context(), tx, f.e.seller, c.ret.ID, c.ret.Version,
			[]order.ReceiveQtyLine{{OrderItemID: c.itemB, Sellable: 1}}, f.e.orderActor(), time.Now().UTC())
		return err //nolint:wrapcheck // test
	})
}

// discount giảm đơn id thêm amount (đơn rẻ đi sau khi khách đã trả).
func (f *feed) discount(id uuid.UUID, amount int64) {
	f.e.t.Helper()
	f.do("sửa đơn rẻ đi", func(tx pgx.Tx) error {
		o, err := order.Get(f.e.t.Context(), tx, f.e.seller, id)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err = f.e.w.Edit(f.e.t.Context(), tx, f.e.seller, id, order.EditInput{Version: o.Version, OrderDiscount: &amount},
			f.e.orderActor(), time.Now().UTC())
		return err //nolint:wrapcheck // test
	})
}

// carrierReturn gửi hãng đơn id, hãng lấy hàng, giao hỏng, chở về và kho nhận lại đủ.
func (f *feed) carrierReturn(id uuid.UUID) {
	f.e.t.Helper()
	f.do("hãng giao hỏng rồi hoàn", func(tx pgx.Tx) error {
		ctx, a, now := f.e.t.Context(), f.e.orderActor(), time.Now().UTC()
		s, err := f.e.shop.Shipment(ctx, tx, f.e.seller, id, f.e.user)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if _, err = f.e.w.OnShipmentEvent(ctx, tx, f.e.seller, id, s.ID, order.StepPickedUp, a, now); err != nil {
			return err //nolint:wrapcheck // test
		}
		if _, err = f.e.w.OnShipmentReturning(ctx, tx, f.e.seller, id, s.ID, a, now); err != nil {
			return err //nolint:wrapcheck // test
		}
		r, err := order.CarrierReturnFor(ctx, tx, f.e.seller, s.ID)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		var lines []order.ReceiveQtyLine
		for _, it := range r.Items {
			lines = append(lines, order.ReceiveQtyLine{OrderItemID: it.OrderItemID, Sellable: int32(it.Quantity)}) //nolint:gosec // số nhỏ
		}
		_, err = f.e.w.ReceiveReturnQty(ctx, tx, f.e.seller, r.ID, r.Version, lines, a, now)
		return err //nolint:wrapcheck // test
	})
}

// owed là tổng còn phải hoàn của các đơn ids.
func (f *feed) owed(ids ...uuid.UUID) int64 {
	f.e.t.Helper()
	var n int64
	for _, id := range ids {
		for _, ob := range f.e.obligations(id) {
			if ob.Status == cash.RefundOpen {
				n += ob.Amount - ob.PaidAmount
			}
		}
	}
	return n
}

func TestExchange_NoMoneyLost(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name  string
		price int64 // giá món mới; món cũ hoàn 177.049
		steps func(f *feed, c exchangeCase)
		want  int64
	}{
		{"đối chứng: hủy trước khi kho nhận", 180000, func(f *feed, c exchangeCase) {
			f.e.cancel(c.replacement)
			f.run()
			f.receive(c)
		}, 177049},
		{"kho nhận rồi mới hủy", 180000, func(f *feed, c exchangeCase) {
			f.receive(c)
			f.e.cancel(c.replacement)
			f.run()
		}, 177049},
		{"món mới rẻ hơn, kho nhận rồi mới hủy", 150000, func(f *feed, c exchangeCase) {
			f.receive(c)
			f.e.cancel(c.replacement)
			f.run()
		}, 177049},
		{"kho nhận rồi sửa đơn mới còn 150.000", 180000, func(f *feed, c exchangeCase) {
			f.receive(c)
			f.discount(c.replacement, 30000)
		}, 27049},
		{"sửa đơn mới còn 150.000 rồi kho nhận", 180000, func(f *feed, c exchangeCase) {
			f.discount(c.replacement, 30000)
			f.receive(c)
		}, 27049},
		{"kho nhận rồi hãng giao hỏng đơn mới", 180000, func(f *feed, c exchangeCase) {
			f.receive(c)
			f.carrierReturn(c.replacement)
		}, 177049},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			f := newFeed(t)
			x := f.e.exchanged(c.price)
			f.run()
			c.steps(f, x)
			if got := f.owed(x.orig.ID, x.replacement); got != c.want {
				t.Errorf("khoản phải hoàn %d, muốn %d", got, c.want)
			}
		})
	}
}

// Đơn thường (630.000) khách đã chuyển khoản trước: cùng câu hỏi với đơn đổi.
func TestPrepaid_NoMoneyLost(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name  string
		paid  int64
		steps func(f *feed, id uuid.UUID)
		want  int64
	}{
		{"đối chứng: hủy trước khi gửi", 200000, func(f *feed, id uuid.UUID) { f.e.cancel(id); f.run() }, 200000},
		{"hãng giao hỏng, hàng về kho", 200000, func(f *feed, id uuid.UUID) { f.carrierReturn(id) }, 200000},
		{"trả đủ rồi sửa đơn rẻ đi 100.000", 630000, func(f *feed, id uuid.UUID) { f.discount(id, 100000) }, 100000},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			f := newFeed(t)
			o := f.e.orderD2()
			f.e.mustRecord(o.ID, cash.MethodBankTransfer, c.paid)
			f.run()
			c.steps(f, o.ID)
			if got := f.owed(o.ID); got != c.want {
				t.Errorf("khoản phải hoàn %d, muốn %d", got, c.want)
			}
		})
	}
}
