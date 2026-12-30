package cash_test

import (
	"errors"
	"slices"
	"sync"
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
		return order.EnsureDefaults(t.Context(), tx, f.e.tenant)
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
func (f *feed) carrierReturn(id uuid.UUID) { f.e.t.Helper(); f.carrierReturnAs(id, false) }

// carrierReturnAs như carrierReturn; lost: hãng làm mất hàng, mọi món thiếu (fulfillment.RecordLoss).
func (f *feed) carrierReturnAs(id uuid.UUID, lost bool) {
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
			line, qty := order.ReceiveQtyLine{OrderItemID: it.OrderItemID}, int32(it.Quantity) //nolint:gosec // số nhỏ
			if lost {
				line.Missing = qty
			} else {
				line.Sellable = qty
			}
			lines = append(lines, line)
		}
		_, err = f.e.w.ReceiveReturnQty(ctx, tx, f.e.seller, r.ID, r.Version, lines, a, now)
		return err //nolint:wrapcheck // test
	})
}

// owed là tổng còn phải hoàn của các đơn ids.
func (f *feed) owed(ids ...uuid.UUID) int64 {
	f.e.t.Helper()
	var n int64
	for _, ob := range f.open(ids) {
		n += ob.Amount - ob.PaidAmount
	}
	return n
}

// open là các khoản hoàn đang mở của các đơn ids.
func (f *feed) open(ids []uuid.UUID) []cash.RefundObligation {
	f.e.t.Helper()
	var out []cash.RefundObligation
	for _, id := range ids {
		for _, ob := range f.e.obligations(id) {
			if ob.Status == cash.RefundOpen {
				out = append(out, ob)
			}
		}
	}
	return out
}

// exchangeFeed: đơn đổi có món mới giá price, chưa ai làm gì thêm.
func exchangeFeed(t *testing.T, price int64) (*feed, exchangeCase) {
	t.Helper()
	f := newFeed(t)
	x := f.e.exchanged(price)
	f.run()
	return f, x
}

// prepaidFeed: đơn thường 630.000, khách đã trả trước paid.
func prepaidFeed(t *testing.T, method string, paid int64) (*feed, order.Order) {
	t.Helper()
	f := newFeed(t)
	o := f.e.orderD2()
	f.e.mustRecord(o.ID, method, paid)
	f.run()
	return f, o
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
			f, x := exchangeFeed(t, c.price)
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
		{"hãng làm mất hàng, ghi thất lạc hết", 200000, func(f *feed, id uuid.UUID) { f.carrierReturnAs(id, true) }, 200000},
		{"hãng giao hỏng, hàng về kho", 200000, func(f *feed, id uuid.UUID) { f.carrierReturn(id) }, 200000},
		{"trả đủ rồi sửa đơn rẻ đi 100.000", 630000, func(f *feed, id uuid.UUID) { f.discount(id, 100000) }, 100000},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			f, o := prepaidFeed(t, cash.MethodBankTransfer, c.paid)
			c.steps(f, o.ID)
			if got := f.owed(o.ID); got != c.want {
				t.Errorf("khoản phải hoàn %d, muốn %d", got, c.want)
			}
		})
	}
}

// settle trả đủ mọi khoản hoàn đang mở của các đơn ids; trả tổng đã trả.
func (f *feed) settle(ids ...uuid.UUID) int64 {
	f.e.t.Helper()
	var n int64
	for _, ob := range f.open(ids) {
		rest := ob.Amount - ob.PaidAmount
		if _, err := f.e.pay(ob.ID, rest); err != nil {
			f.e.t.Fatalf("trả khoản %s %d: %v", ob.Source, rest, err)
		}
		n += rest
	}
	f.run()
	return n
}

// wantOwed: tổng còn phải hoàn của các đơn ids.
func (f *feed) wantOwed(label string, want int64, ids ...uuid.UUID) {
	f.e.t.Helper()
	if got := f.owed(ids...); got != want {
		f.e.t.Errorf("%s: còn phải hoàn %d, muốn %d", label, got, want)
	}
}

// Đơn mới rẻ đi rồi đắt lên lại khi chưa trả: khoản hoàn tự đóng (no_longer_due); rẻ đi lần nữa thì mở lại đúng dòng đó.
func TestExchange_PriceBackUpBeforePaying(t *testing.T) {
	t.Parallel()
	f, x := exchangeFeed(t, 180000)
	f.receive(x)
	f.discount(x.replacement, 30000)
	f.wantOwed("còn 150.000", 27049, x.orig.ID, x.replacement)
	f.discount(x.replacement, 0)
	f.wantOwed("về 180.000", 0, x.orig.ID, x.replacement)
	ob := f.e.oneObligation(x.orig.ID)
	if ob.Status != cash.RefundWaived || ob.WaiveReason != "no_longer_due" {
		t.Errorf("khoản hoàn: %+v", ob)
	}
	f.e.wantMoney("về 180.000", x.replacement, order.PaymentPartial, 177049, 2951)
	f.discount(x.replacement, 40000)
	f.wantOwed("còn 140.000", 37049, x.orig.ID, x.replacement)
	f.e.oneObligation(x.orig.ID)
}

// Đã trả lại 27.049 rồi đơn mới đắt lên 180.000: COD tính lại đủ 30.000 (shop không mất 27.049). Sau đó hủy: chỉ còn phải
// hoàn 150.000, cả hai lần đúng bằng tiền món cũ 177.049.
func TestExchange_PriceBackUpAfterPaying(t *testing.T) {
	t.Parallel()
	f, x := exchangeFeed(t, 180000)
	f.receive(x)
	f.discount(x.replacement, 30000)
	paid := f.settle(x.orig.ID)
	f.e.wantMoney("đã trả 27.049", x.replacement, order.PaymentPaid, 150000, 0)
	f.discount(x.replacement, 0)
	f.e.wantMoney("về 180.000", x.replacement, order.PaymentPartial, 150000, 30000)
	f.wantOwed("về 180.000", 0, x.orig.ID, x.replacement)
	f.e.cancel(x.replacement)
	f.run()
	f.wantOwed("hủy", 150000, x.orig.ID, x.replacement)
	if paid += f.settle(x.orig.ID, x.replacement); paid != 177049 {
		t.Errorf("trả tất cả %d, muốn 177.049", paid)
	}
}

// Khách bù thêm 2.951 cho đơn đổi rồi hủy: hoàn đủ cả tiền món cũ và tiền bù, mỗi đồng một lần.
func TestExchange_ToppedUpThenCancelled(t *testing.T) {
	t.Parallel()
	f, x := exchangeFeed(t, 180000)
	f.e.mustRecord(x.replacement, cash.MethodBankTransfer, 2951)
	f.receive(x)
	f.wantOwed("chưa hủy", 0, x.orig.ID, x.replacement)
	f.e.cancel(x.replacement)
	f.run()
	f.wantOwed("hủy", 180000, x.orig.ID, x.replacement)
	if paid := f.settle(x.orig.ID, x.replacement); paid != 180000 {
		t.Errorf("trả %d, muốn 180.000", paid)
	}
	f.wantOwed("trả xong", 0, x.orig.ID, x.replacement)
}

// Đơn thường trả đủ 630.000, giảm 100.000: trả lại 100.000 thì đơn còn 530.000 đã thu; đắt lên lại thì COD 100.000; hủy
// thì hoàn nốt 530.000 và đơn thành đã hoàn tiền.
func TestPrepaid_ExcessPaidThenCancelled(t *testing.T) {
	t.Parallel()
	f, o := prepaidFeed(t, cash.MethodBankTransfer, 630000)
	f.discount(o.ID, 100000)
	ob := f.e.oneObligation(o.ID)
	f.e.wantObligation("rẻ đi", ob, cash.RefundOpen, 100000, 0)
	if ob.Source != cash.RefundOrderExcess {
		t.Errorf("nguồn %q", ob.Source)
	}
	f.settle(o.ID)
	f.e.wantMoney("đã trả 100.000", o.ID, order.PaymentPaid, 530000, 0)
	f.discount(o.ID, 0)
	f.e.wantMoney("về 630.000", o.ID, order.PaymentPartial, 530000, 100000)
	f.e.cancel(o.ID)
	f.run()
	f.wantOwed("hủy", 530000, o.ID)
	f.settle(o.ID)
	f.e.wantMoney("hoàn hết", o.ID, order.PaymentRefunded, 0, 630000)
}

// Phần trả thừa chưa trả mà đơn hủy luôn: hai khoản cộng lại đúng 630.000, không tính 100.000 hai lần; mở lại đơn thì chỉ
// còn 100.000.
func TestPrepaid_ExcessOpenThenCancelled(t *testing.T) {
	t.Parallel()
	f, o := prepaidFeed(t, cash.MethodBankTransfer, 630000)
	f.discount(o.ID, 100000)
	f.e.cancel(o.ID)
	f.run()
	f.wantOwed("hủy", 630000, o.ID)
	f.e.reopen(o.ID)
	f.run()
	f.wantOwed("mở lại", 100000, o.ID)
	f.e.cancel(o.ID)
	f.run()
	f.wantOwed("hủy lần hai", 630000, o.ID)
	f.settle(o.ID)
	f.e.wantMoney("hoàn hết", o.ID, order.PaymentRefunded, 0, 530000)
}

// Hãng giao hỏng, hoàn đủ 200.000: đơn thành đã hoàn tiền dù còn gắn vận đơn cũ.
func TestPrepaid_CarrierReturnPaid(t *testing.T) {
	t.Parallel()
	f, o := prepaidFeed(t, cash.MethodDeposit, 200000)
	f.carrierReturn(o.ID)
	f.settle(o.ID)
	f.e.wantMoney("hoàn đủ", o.ID, order.PaymentRefunded, 0, 630000)
	f.wantOwed("hoàn đủ", 0, o.ID)
}

// Người có quyền chọn không hoàn: đơn đổi gì khác cũng không tự mở lại; số phải hoàn lớn hơn số họ đã xem thì mở lại.
func TestPrepaid_WaivedStaysUntilMoreIsDue(t *testing.T) {
	t.Parallel()
	f, o := prepaidFeed(t, cash.MethodBankTransfer, 630000)
	f.discount(o.ID, 100000)
	if _, err := f.e.waive(f.e.oneObligation(o.ID).ID, "Khách cho shop"); err != nil {
		t.Fatal(err)
	}
	f.discount(o.ID, 80000)
	f.e.wantObligation("còn thừa 80.000", f.e.oneObligation(o.ID), cash.RefundWaived, 100000, 0)
	f.discount(o.ID, 150000)
	f.e.wantObligation("thừa 150.000", f.e.oneObligation(o.ID), cash.RefundOpen, 150000, 0)
}

// Kế toán trả khoản hoàn đúng lúc máy tính lại khoản đó: không khóa chéo, trả đúng một lần.
func TestExchange_PayWhileResync(t *testing.T) {
	t.Parallel()
	f, x := exchangeFeed(t, 180000)
	f.receive(x)
	f.discount(x.replacement, 30000)
	ob, ev := f.e.oneObligation(x.orig.ID), f.e.orderEvent(x.replacement, order.TopicOrderUpdated)
	var wg sync.WaitGroup
	errs := make([]error, 8)
	for i := range errs {
		wg.Go(func() {
			if i%2 == 0 {
				errs[i] = f.e.deliver(ev)
			} else if _, err := f.e.pay(ob.ID, 27049); err != nil && !errors.Is(err, cash.ErrObligationClosed) {
				errs[i] = err
			}
		})
	}
	wg.Wait()
	for i, err := range errs {
		if err != nil {
			t.Errorf("lượt %d: %v", i, err)
		}
	}
	f.e.wantObligation("sau cùng", f.e.oneObligation(x.orig.ID), cash.RefundPaid, 27049, 27049)
}

// Lọc theo đơn thay thế thấy khoản hoàn của phiếu đổi, dù khoản đó ghi ở đơn gốc; đơn khác không thấy.
func TestRefund_FilterByReplacement(t *testing.T) {
	t.Parallel()
	f, x := exchangeFeed(t, 150000)
	f.receive(x)
	other := f.e.orderD2()
	for id, want := range map[uuid.UUID]int{x.orig.ID: 1, x.replacement: 1, other.ID: 0} {
		var got []cash.RefundObligation
		if err := f.e.app(func(tx pgx.Tx) (err error) {
			got, _, err = f.e.svc.ListRefundObligations(t.Context(), tx, f.e.seller, cash.RefundFilter{OrderID: &id}, nil, 10)
			return err //nolint:wrapcheck // test
		}); err != nil || len(got) != want {
			t.Errorf("đơn %s: %d khoản, muốn %d (%v)", id, len(got), want, err)
		}
	}
}

// Giao hỏng, shop giữ 30.000 phí ship theo thỏa thuận: ghi trả 170.000 rồi không hoàn phần còn lại; máy không mở lại.
func TestPrepaid_KeepPartOfRefund(t *testing.T) {
	t.Parallel()
	f, o := prepaidFeed(t, cash.MethodDeposit, 200000)
	f.carrierReturn(o.ID)
	ob := f.e.oneObligation(o.ID)
	if _, err := f.e.pay(ob.ID, 170000); err != nil {
		t.Fatal(err)
	}
	f.run()
	f.e.wantObligation("đã trả 170.000", f.e.oneObligation(o.ID), cash.RefundOpen, 200000, 170000)
	if _, err := f.e.waive(ob.ID, "Khách đồng ý chịu phí ship"); err != nil {
		t.Fatal(err)
	}
	f.run()
	f.e.wantObligation("giữ lại 30.000", f.e.oneObligation(o.ID), cash.RefundWaived, 200000, 170000)
	f.wantOwed("giữ lại 30.000", 0, o.ID)
}
