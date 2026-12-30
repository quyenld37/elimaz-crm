package promotion_test

// Cộng, trừ điểm theo đơn (plan tich-diem-may-chu, TD-4). Đơn đổi trạng thái qua module order như thật; sự kiện order.*
// đọc lại từ platform.domain_events rồi giao cho consumer promotion_points.

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/modules/promotion"
	"elimaz.com.vn/crm/internal/platform/background"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit"
)

func TestEarnTarget(t *testing.T) {
	t.Parallel()
	done := func(goods, returned int64) promotion.OrderForPoints {
		return promotion.OrderForPoints{Status: "delivered", Delivered: true, GoodsNet: goods, ReturnedNet: returned}
	}
	discounted, redeemed, cancelled := done(450_000, 0), done(450_000, 0), done(450_000, 0)
	discounted.HasDiscount, redeemed.HasRedeem = true, true
	cancelled.Status, cancelled.Delivered = "cancelled", false
	for name, c := range map[string]struct {
		o    promotion.OrderForPoints
		s    promotion.LoyaltySettings
		mult int
		want int
	}{
		"hạng Vàng ×2":                    {o: done(450_000, 0), mult: 200, want: 90},
		"×1,5 làm tròn xuống một lần":     {o: done(450_000, 0), mult: 150, want: 67},
		"làm tròn sau khi nhân hệ số":     {o: done(9_999, 0), mult: 200, want: 1},
		"dưới một điểm":                   {o: done(9_999, 0), mult: 100, want: 0},
		"trả một phần":                    {o: done(450_000, 150_000), mult: 100, want: 30},
		"trả hết":                         {o: done(450_000, 450_000), mult: 100, want: 0},
		"đơn hủy":                         {o: cancelled, mult: 200, want: 0},
		"có chiết khấu, vẫn tích":         {o: discounted, mult: 100, want: 45},
		"có chiết khấu, bật không tích":   {o: discounted, s: promotion.LoyaltySettings{SkipDiscounted: true}, mult: 100, want: 0},
		"có tiêu điểm, vẫn tích":          {o: redeemed, s: promotion.LoyaltySettings{SkipDiscounted: true}, mult: 100, want: 45},
		"có tiêu điểm, bật không tích":    {o: redeemed, s: promotion.LoyaltySettings{SkipRedeemed: true}, mult: 100, want: 0},
		"đơn thường khi bật hai công tắc": {o: done(450_000, 0), s: promotion.LoyaltySettings{SkipDiscounted: true, SkipRedeemed: true}, mult: 100, want: 45},
	} {
		snap := promotion.EarnSnapshot{EarnUnit: 10_000, MultiplierPct: c.mult}
		if got := promotion.EarnTarget(c.o, c.s, snap); got != c.want {
			t.Errorf("%s: %d điểm, mong %d", name, got, c.want)
		}
	}
}

// Số điểm phải có của đơn nhảy ngẫu nhiên, khách có thể đã tiêu bớt: chạy lại không ghi thêm; giao lại sau khi trừ thiếu
// không cộng phần khách đã tiêu lần thứ hai (điểm đơn để lại cho khách không bao giờ quá số điểm cao nhất của đơn).
func TestPointsDelta_Property(t *testing.T) {
	t.Parallel()
	rapid.Check(t, func(rt *rapid.T) {
		points, shortfall, balance, highest := 0, 0, 0, 0
		for range rapid.IntRange(1, 12).Draw(rt, "steps") {
			target := rapid.IntRange(0, 100).Draw(rt, "target")
			highest = max(highest, target)
			d := promotion.PointsDelta(target, points, shortfall)
			short := max(-d-balance, 0)
			points, shortfall, balance = points+d, shortfall+short, balance+d+short
			if again := promotion.PointsDelta(target, points, shortfall); again != 0 {
				rt.Fatalf("chạy lại còn ghi %d", again)
			}
			if given := points + shortfall; given < target || given > highest {
				rt.Fatalf("đơn để lại %d điểm, phải có %d, cao nhất %d", given, target, highest)
			}
			balance -= rapid.IntRange(0, balance).Draw(rt, "spent")
		}
	})
}

// earnEnv: cửa hàng đã bật tích điểm (10.000đ = 1 điểm), đơn tạo và đổi trạng thái qua module order.
type earnEnv struct {
	*env
	cust uuid.UUID
	now  time.Time
	last uuid.UUID // sự kiện cuối đã giao cho consumer
}

func newEarnEnv(t *testing.T) *earnEnv {
	t.Helper()
	e := &earnEnv{env: newEnv(t), now: time.Date(2026, 12, 30, 3, 0, 0, 0, time.UTC)}
	e.staff.SeedAdminUnits(t)
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error { return order.EnsureDefaults(t.Context(), tx, e.tenant) })
	e.cust = e.customer()
	e.loyalty(func(s *promotion.LoyaltySettings) { s.Enabled = true })
	return e
}

// loyalty sửa cài đặt tích điểm đang lưu bằng edit.
func (e *earnEnv) loyalty(edit func(s *promotion.LoyaltySettings)) {
	e.t.Helper()
	e.must(func(tx pgx.Tx) error {
		s, version, err := promotion.GetLoyaltySettings(e.t.Context(), tx)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		edit(&s)
		return promotion.PutLoyaltySettings(e.t.Context(), tx, version, s)
	})
}

func (e *earnEnv) must(fn func(tx pgx.Tx) error) {
	e.t.Helper()
	err := e.app(fn)
	if err != nil {
		e.t.Fatalf("việc dựng ca thử: %v", err)
	}
}

func (e *earnEnv) orders() order.Writer {
	return order.Writer{Events: events.NewRegistry(), Queue: queue.NewQueue()}
}

func (e *earnEnv) by(kind string) order.Actor {
	if kind == inventory.ActorCarrier {
		return order.Actor{TenantID: e.tenant, Type: kind}
	}
	return order.Actor{TenantID: e.tenant, UserID: e.user}
}

// sent là một đơn đã gửi hãng và vận đơn của nó.
type sent struct {
	order.Order
	shipment uuid.UUID
}

// send tạo đơn đã xác nhận (mỗi giá một món, giảm cả đơn discount, phí giao 30.000đ không tính điểm) rồi gửi hãng.
func (e *earnEnv) send(discount int64, prices ...int64) sent {
	e.t.Helper()
	in := order.CreateInput{
		IdempotencyKey: uuid.New(), SellerID: e.shop.Seller, WarehouseID: e.shop.Warehouse, Channel: order.ChannelManual,
		Intent: order.IntentConfirmed, OrderDiscount: discount, ShippingFee: 30_000,
		Customer: customer.OrderCustomerInput{CustomerID: &e.cust},
		ShipAddress: &order.ShipAddress{
			Name: "Chị Lan", Phone: logging.Phone(testkit.FakePhone), Line: "12 Lê Lợi", ProvinceCode: "T01", WardCode: "T01001",
		},
	}
	in.Lines = e.goods(prices...)
	var o order.Order
	e.must(func(tx pgx.Tx) error {
		res, err := e.orders().Create(e.t.Context(), tx, in, e.by(""), e.now)
		o = res.Order
		return err //nolint:wrapcheck // test
	})
	return e.ship(o)
}

// goods tạo mỗi giá một món còn hàng, trả các dòng đơn mua mỗi món một chiếc.
func (e *earnEnv) goods(prices ...int64) (lines []order.LineInput) {
	e.t.Helper()
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		for _, p := range prices {
			lines = append(lines, order.LineInput{VariantID: e.shop.Variant(e.t, tx, e.shop.Seller, p, 5), Quantity: 1})
		}
		return nil
	})
	return lines
}

// ship gắn vận đơn giả cho đơn đã xác nhận.
func (e *earnEnv) ship(confirmed order.Order) sent {
	e.t.Helper()
	o := sent{Order: confirmed, shipment: uuid.New()}
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		testkit.StubShipment(e.t, tx, o.ID, o.shipment)
		return nil
	})
	e.must(func(tx pgx.Tx) error {
		return e.orders().AttachShipmentBy(e.t.Context(), tx, e.shop.Seller, o.ID, o.shipment, e.by(""), e.now)
	})
	return o
}

func (e *earnEnv) deliver(o sent) {
	e.t.Helper()
	e.must(func(tx pgx.Tx) error {
		_, err := e.orders().OnShipmentEvent(e.t.Context(), tx, e.shop.Seller, o.ID, o.shipment, order.StepDelivered,
			e.by(inventory.ActorCarrier), e.now)
		return err //nolint:wrapcheck // test
	})
}

// delivered tạo đơn không giảm giá, giao xong và giao mọi sự kiện cho consumer.
func (e *earnEnv) delivered(prices ...int64) sent {
	e.t.Helper()
	o := e.send(0, prices...)
	e.deliver(o)
	e.feed()
	return o
}

func (e *earnEnv) reverse(o sent) {
	e.t.Helper()
	e.must(func(tx pgx.Tx) error {
		applied, err := e.orders().ReverseDelivery(e.t.Context(), tx, e.shop.Seller, o.ID, o.shipment, uuid.New(),
			"carrier_corrected", e.by(inventory.ActorCarrier), e.now)
		if err == nil && !applied {
			err = errors.New("đảo giao không áp dụng")
		}
		return err
	})
}

// giveBack: khách trả các món thứ items của đơn o, kho nhận lại đủ, bán lại được.
func (e *earnEnv) giveBack(o sent, items ...int) {
	e.t.Helper()
	in := order.CreateReturnInput{Kind: order.ReturnCustomer, Reason: "không vừa"}
	for _, i := range items {
		in.Lines = append(in.Lines, order.ReturnLineInput{OrderItemID: o.Items[i].ID, Quantity: 1})
	}
	e.must(func(tx pgx.Tx) error {
		r, err := e.orders().CreateReturn(e.t.Context(), tx, e.shop.Seller, o.ID, in, e.by(""), e.now)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		return e.receive(tx, r)
	})
}

func (e *earnEnv) receive(tx pgx.Tx, r order.Return) error {
	lines := make([]order.ReceiveLine, len(r.Items))
	for i, it := range r.Items {
		lines[i] = order.ReceiveLine{OrderItemID: it.OrderItemID, Condition: order.ConditionSellable}
	}
	_, err := e.orders().ReceiveReturn(e.t.Context(), tx, e.shop.Seller, r.ID, r.Version, lines, e.by(""), e.now)
	return err //nolint:wrapcheck // test
}

// pending trả các sự kiện của đơn mà consumer nghe và chưa được giao, theo thứ tự ghi.
func (e *earnEnv) pending() []events.StoredEvent {
	e.t.Helper()
	const unread = `SELECT id, tenant_id, aggregate_type, aggregate_id, seq, topic, payload FROM platform.domain_events
		WHERE aggregate_type = 'order' AND id > $1 AND topic = ANY ($2) ORDER BY id`
	topics := e.consumer().Topics()
	var out []events.StoredEvent
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		rows, err := tx.Query(e.t.Context(), unread, e.last, topics)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		out, err = pgx.CollectRows(rows, pgx.RowToStructByPos[events.StoredEvent])
		return err //nolint:wrapcheck // test
	})
	if len(out) > 0 {
		e.last = out[len(out)-1].ID
	}
	return out
}

//nolint:ireturn // test: consumer chưa xuất
func (e *earnEnv) consumer() events.Consumer {
	now := func() time.Time { return e.now }
	return promotion.Background(background.Deps{Now: now}, order.Hold).Consumers[0]
}

// handle giao một sự kiện cho consumer trong một transaction crm_app (như worker).
func (e *earnEnv) handle(ev events.StoredEvent) error {
	return e.app(func(tx pgx.Tx) error { return e.consumer().Handle(e.t.Context(), ev, tx) })
}

// feed giao mọi sự kiện chưa giao, trả các sự kiện đó.
func (e *earnEnv) feed() []events.StoredEvent {
	e.t.Helper()
	evs := e.pending()
	for _, ev := range evs {
		if err := e.handle(ev); err != nil {
			e.t.Fatalf("%s: %v", ev.Topic, err)
		}
	}
	return evs
}

// wantBook so các dòng sổ của khách, cũ nhất trước, mỗi dòng "kind cause points/shortfall=balance".
func (e *earnEnv) wantBook(what string, want ...string) {
	e.t.Helper()
	list, _ := e.entries(e.cust, nil, 50)
	got := make([]string, len(list))
	for i, p := range list {
		got[i] = strings.Join(strings.Fields(fmt.Sprintf("%s %s %s", p.Kind, p.Cause, changes(list[i:i+1]))), " ")
	}
	slices.Reverse(got)
	if !slices.Equal(got, want) {
		e.t.Fatalf("%s: sổ %q, mong %q", what, got, want)
	}
}

// Đơn 450.000đ của khách mới (Phổ thông ×1): 45 điểm lúc giao xong, không tính phí giao; trước đó chưa có gì. Dòng sổ có
// mã đơn, không có người làm, chụp tỷ lệ và hệ số.
func TestEarn_Delivered(t *testing.T) {
	t.Parallel()
	e := newEarnEnv(t)
	o := e.send(0, 450_000)
	e.feed()
	e.wantBook("chưa giao")
	e.deliver(o)
	e.feed()
	e.wantBook("giao xong", "earn 45/0=45")
	list, _ := e.entries(e.cust, nil, 1)
	if list[0].OrderID == nil || *list[0].OrderID != o.ID || list[0].ActorID != nil {
		t.Errorf("dòng cộng: %+v", list[0])
	}
	if n := e.count(`SELECT count(*) FROM promotion.point_entries WHERE earn_unit = 10000 AND multiplier_pct = 100`); n != 1 {
		t.Errorf("%d dòng có tỷ lệ và hệ số, mong 1", n)
	}
}

// Hóa đơn tại quầy: khách có hồ sơ được cộng như đơn thường, khách lẻ thì không (mọi khách lẻ chung một hồ sơ).
func TestEarn_StoreSale(t *testing.T) {
	t.Parallel()
	e := newEarnEnv(t)
	sell := func(c customer.OrderCustomerInput) {
		in := order.StoreSaleInput{IdempotencyKey: uuid.New(), Lines: e.goods(450_000), Customer: c}
		e.must(func(tx pgx.Tx) error {
			w := e.orders()
			res, err := w.CreateStoreSale(t.Context(), tx, in, e.by(""), e.now)
			if err != nil {
				return err //nolint:wrapcheck // test
			}
			if err := w.ApplyPaymentTotals(t.Context(), tx, e.shop.Seller, res.Order.ID, res.Order.GrandTotal, e.by(""), e.now); err != nil {
				return err //nolint:wrapcheck // test
			}
			return w.CompleteStoreSale(t.Context(), tx, e.shop.Seller, res.Order.ID, e.by(""), e.now)
		})
		e.feed()
	}
	sell(customer.OrderCustomerInput{WalkIn: true})
	if n := e.count(`SELECT count(*) FROM promotion.point_entries`); n != 0 {
		t.Errorf("khách lẻ có %d dòng điểm", n)
	}
	sell(customer.OrderCustomerInput{CustomerID: &e.cust})
	e.wantBook("khách có hồ sơ", "earn 45/0=45")
}

// Cùng sự kiện giao lại nhiều lần, kể cả cùng lúc: một dòng.
func TestEarn_Replay(t *testing.T) {
	t.Parallel()
	e := newEarnEnv(t)
	e.deliver(e.send(0, 450_000))
	evs := e.pending()
	last := evs[len(evs)-1]
	if last.Topic != "order.delivered" {
		t.Fatalf("sự kiện cuối: %s", last.Topic)
	}
	errs := make([]error, 4)
	var wg sync.WaitGroup
	for i := range errs {
		wg.Go(func() { errs[i] = e.handle(last) })
	}
	wg.Wait()
	if err := errors.Join(errs...); err != nil {
		t.Fatal(err)
	}
	for _, ev := range evs {
		if err := e.handle(ev); err != nil {
			t.Fatal(err)
		}
	}
	e.wantBook("sau nhiều lần giao", "earn 45/0=45")
}

// Chương trình tắt: đơn giao xong không được điểm, bật lại sau đó cũng không cộng bù. Tắt sau khi đã cộng: trả hàng vẫn
// trừ lại, đơn mới thì không cộng.
func TestEarn_Disabled(t *testing.T) {
	t.Parallel()
	e := newEarnEnv(t)
	set := func(on bool) { e.loyalty(func(s *promotion.LoyaltySettings) { s.Enabled = on }) }
	set(false)
	before := e.delivered(300_000, 200_000)
	set(true)
	e.giveBack(before, 0)
	e.feed()
	e.wantBook("đơn giao lúc đang tắt")
	o := e.delivered(450_000)
	set(false)
	e.giveBack(o, 0)
	e.feed()
	e.delivered(100_000)
	e.wantBook("tắt sau khi đã cộng", "earn 45/0=45", "earn_reversal returned -45/0=0")
}

// Đổi tỷ lệ, hệ số và bật "không tích cho đơn có chiết khấu" sau khi đơn đã được cộng: trả một món vẫn trừ theo số cũ.
func TestEarn_RateSnapshot(t *testing.T) {
	t.Parallel()
	e := newEarnEnv(t)
	o := e.send(50_000, 300_000, 200_000) // sau giảm: 270.000 và 180.000
	e.deliver(o)
	e.feed()
	e.loyalty(func(s *promotion.LoyaltySettings) { s.EarnUnit, s.SkipDiscounted = 1_000, true })
	e.staff.ExecSQL(t, e.tenant, `UPDATE customer.levels SET multiplier_pct = 500`)
	e.giveBack(o, 1)
	e.feed()
	e.wantBook("trả một món", "earn 45/0=45", "earn_reversal returned -18/0=27")
}

// Bật "không tích cho đơn có chiết khấu": đơn có giảm không được điểm, đơn không giảm vẫn được.
func TestEarn_SkipDiscounted(t *testing.T) {
	t.Parallel()
	e := newEarnEnv(t)
	e.loyalty(func(s *promotion.LoyaltySettings) { s.SkipDiscounted = true })
	e.deliver(e.send(1_000, 450_000))
	e.feed()
	e.wantBook("đơn có giảm")
	e.delivered(450_000)
	e.wantBook("đơn không giảm", "earn 45/0=45")
}

// Trả lần lượt từng món: mỗi lần trừ đúng phần, trả hết thì về 0.
func TestEarn_PartialReturn(t *testing.T) {
	t.Parallel()
	e := newEarnEnv(t)
	o := e.delivered(300_000, 155_000) // 45,5 → 45
	e.giveBack(o, 1)
	e.feed()
	e.wantBook("trả món thứ hai", "earn 45/0=45", "earn_reversal returned -15/0=30")
	e.giveBack(o, 0)
	e.feed()
	e.wantPoints("trả hết", e.cust, 0)
}

// order.returned có hai nghĩa: khách trả đủ (đơn vẫn delivered) và hãng hoàn (đơn sang returned). Cả hai về 0, sổ ghi
// khác nguyên nhân.
func TestEarn_ReturnedTwoMeanings(t *testing.T) {
	t.Parallel()
	lastTopic := func(evs []events.StoredEvent) string { return evs[len(evs)-1].Topic }
	t.Run("khách trả đủ", func(t *testing.T) {
		t.Parallel()
		e := newEarnEnv(t)
		o := e.delivered(300_000, 150_000)
		e.giveBack(o, 0, 1)
		if topic := lastTopic(e.feed()); topic != "order.returned" {
			t.Fatalf("sự kiện: %s", topic)
		}
		e.wantBook("khách trả đủ", "earn 45/0=45", "earn_reversal returned -45/0=0")
	})
	t.Run("hãng hoàn", func(t *testing.T) {
		t.Parallel()
		e := newEarnEnv(t)
		o := e.delivered(450_000)
		e.reverse(o)
		e.must(func(tx pgx.Tx) error {
			if _, err := e.orders().OnShipmentReturning(t.Context(), tx, e.shop.Seller, o.ID, o.shipment,
				e.by(inventory.ActorCarrier), e.now); err != nil {
				return err //nolint:wrapcheck // test
			}
			r, err := order.CarrierReturnFor(t.Context(), tx, e.shop.Seller, o.shipment)
			if err != nil {
				return err //nolint:wrapcheck // test
			}
			return e.receive(tx, r)
		})
		// Consumer chạy chậm: lúc xử lý sự kiện đảo giao thì đơn đã sang returned.
		if topic := lastTopic(e.feed()); topic != "order.returned" {
			t.Fatalf("sự kiện: %s", topic)
		}
		e.wantBook("hãng hoàn", "earn 45/0=45", "earn_reversal carrier_return -45/0=0")
	})
}

// Hãng giao một trong hai món: chỉ tích món khách nhận, trước và sau khi kho nhận lại món kia.
func TestEarn_PartialDelivery(t *testing.T) {
	t.Parallel()
	e := newEarnEnv(t)
	o := e.send(0, 300_000, 150_000)
	var rest order.Return
	e.must(func(tx pgx.Tx) (err error) {
		if _, err = e.orders().MarkDeliveredPartial(t.Context(), tx, e.shop.Seller, o.ID, o.shipment,
			[]order.DeliveredLine{{OrderItemID: o.Items[0].ID, Qty: 1}}, e.by(inventory.ActorCarrier), e.now); err != nil {
			return err //nolint:wrapcheck // test
		}
		rest, err = e.orders().CreatePartialReturn(t.Context(), tx, e.shop.Seller, o.ID, o.shipment,
			[]order.ReturnLineInput{{OrderItemID: o.Items[1].ID, Quantity: 1}}, e.by(""), e.now)
		return err //nolint:wrapcheck // test
	})
	e.feed()
	e.wantBook("giao một phần", "earn 30/0=30")
	e.must(func(tx pgx.Tx) error { return e.receive(tx, rest) })
	e.feed()
	e.wantBook("kho nhận lại món kia", "earn 30/0=30")
}

// Hãng sửa "đã giao": trừ hết điểm đã cộng; giao lại thì cộng lại theo tỷ lệ cũ.
func TestEarn_DeliveryReversed(t *testing.T) {
	t.Parallel()
	e := newEarnEnv(t)
	o := e.delivered(450_000)
	e.reverse(o)
	e.feed()
	e.wantBook("đảo giao", "earn 45/0=45", "earn_reversal delivery_reversed -45/0=0")
	e.redeliver(o)
	e.wantPoints("giao lại", e.cust, 45)
}

// redeliver: đường ghi thật chưa giao lại được đơn đã đảo (sổ tồn chặn), nên đặt thẳng trạng thái rồi giao sự kiện.
func (e *earnEnv) redeliver(o sent) {
	e.t.Helper()
	e.jump(o, order.StatusDelivered, "order.delivered")
}

// jump đặt thẳng trạng thái đơn rồi giao sự kiện topic, cho bước mà đường ghi thật không đi được.
func (e *earnEnv) jump(o sent, status, topic string) {
	e.t.Helper()
	e.staff.ExecSQL(e.t, e.tenant, `UPDATE ord.orders SET status = $2 WHERE id = $1`, o.ID, status)
	if err := e.handle(events.StoredEvent{
		ID: uuid.New(), TenantID: e.tenant, AggregateType: "order", AggregateID: o.ID.String(), Topic: topic,
	}); err != nil {
		e.t.Fatal(err)
	}
}

// Đơn đã cộng điểm rồi thành đơn hủy: trừ hết, sổ ghi nguyên nhân cancelled; sự kiện đảo giao đến sau không trừ lần nữa.
// Hàng của đơn đã đảo giao đang trên đường về nên module order không cho hủy: đặt thẳng trạng thái.
func TestEarn_Cancelled(t *testing.T) {
	t.Parallel()
	e := newEarnEnv(t)
	o := e.delivered(450_000)
	e.reverse(o)
	e.jump(o, order.StatusCancelled, "order.cancelled")
	want := []string{"earn 45/0=45", "earn_reversal cancelled -45/0=0"}
	e.wantBook("đơn hủy", want...)
	e.feed()
	e.wantBook("đảo giao đến sau", want...)
}

// Đổi món 150.000đ lấy món 200.000đ: đơn thay thế giao xong thì tích theo tiền hàng của nó, đơn gốc chỉ mất điểm của món
// đổi khi kho nhận lại món đó.
func TestEarn_Exchange(t *testing.T) {
	t.Parallel()
	e := newEarnEnv(t)
	o := e.delivered(300_000, 150_000)
	repl := order.CreateInput{IdempotencyKey: uuid.New(), Lines: e.goods(200_000)}
	var r order.Return
	var replacement order.Order
	e.must(func(tx pgx.Tx) (err error) {
		if r, err = e.orders().CreateReturn(t.Context(), tx, e.shop.Seller, o.ID, order.CreateReturnInput{
			Kind: order.ReturnExchange, Reason: "đổi cỡ", Replacement: &repl,
			Lines: []order.ReturnLineInput{{OrderItemID: o.Items[1].ID, Quantity: 1}},
		}, e.by(""), e.now); err != nil {
			return err //nolint:wrapcheck // test
		}
		replacement, err = order.Get(t.Context(), tx, e.shop.Seller, *r.ReplacementOrderID)
		return err //nolint:wrapcheck // test
	})
	e.feed()
	e.wantBook("mới tạo phiếu đổi", "earn 45/0=45")
	e.deliver(e.ship(replacement))
	e.feed()
	e.wantBook("đơn thay thế giao xong", "earn 45/0=45", "earn 20/0=65")
	e.must(func(tx pgx.Tx) error { return e.receive(tx, r) })
	e.feed()
	e.wantBook("kho nhận món đổi", "earn 45/0=45", "earn 20/0=65", "earn_reversal returned -15/0=50")
	list, _ := e.entries(e.cust, nil, 2)
	if back, earned := list[0].OrderID, list[1].OrderID; back == nil || *back != o.ID || earned == nil || *earned != replacement.ID {
		t.Errorf("dòng trừ của đơn %v, dòng cộng của đơn %v; mong %s, %s", back, earned, o.ID, replacement.ID)
	}
}

// Khách gộp vào hồ sơ khác khi đơn đang giao: điểm ghi ở hồ sơ của đơn, cả nhóm cùng thấy; hạng tính theo tiền mua của cả
// nhóm; trả hàng thì trừ hồ sơ của đơn trước, thiếu mới lấy ở hồ sơ kia, không ghi trừ thiếu khi nhóm còn đủ.
func TestEarn_MergedProfile(t *testing.T) {
	t.Parallel()
	e := newEarnEnv(t)
	merged, root, stranger := e.cust, e.customer(), e.customer()
	o := e.send(0, 1_990_000)
	e.merge(root, merged)
	e.deliver(o)
	e.feed()
	own := func(what string, wantMerged, wantRoot int) {
		t.Helper()
		if m, r := e.own(merged), e.own(root); m != wantMerged || r != wantRoot {
			t.Fatalf("%s: hồ sơ bị gộp %d, gốc %d; mong %d, %d", what, m, r, wantMerged, wantRoot)
		}
		e.wantPoints(what+", xem từ gốc", root, wantMerged+wantRoot)
		e.wantPoints(what+", xem từ hồ sơ bị gộp", merged, wantMerged+wantRoot)
	}
	own("đơn của hồ sơ bị gộp", 199, 0)
	e.cust = root
	e.delivered(20_000) // cả nhóm đủ 2.000.000đ: Bạc ×1,5
	own("đơn của gốc", 199, 3)
	e.give(root, 100)
	if _, err := e.adjust(merged, -50); err != nil {
		t.Fatal(err)
	}
	own("khách tiêu bớt", 149, 103)
	e.giveBack(o, 0)
	e.feed()
	own("trả đơn của hồ sơ bị gộp", 0, 53)
	if n := e.count(`SELECT count(*) FROM promotion.point_entries WHERE shortfall <> 0`); n != 0 {
		t.Errorf("%d dòng trừ thiếu, mong 0", n)
	}
	e.wantPoints("khách ngoài nhóm", stranger, 0)
}

// Khách đã tiêu 40 trong 45 điểm rồi đơn bị đảo: về 0, ghi phần thiếu 40; sự kiện sau không trừ tiếp. Giao lại thì chỉ
// cộng 5 đã thu lại, không cho thêm 40 điểm khách đã tiêu.
func TestEarn_Shortfall(t *testing.T) {
	t.Parallel()
	e := newEarnEnv(t)
	o := e.delivered(450_000)
	if _, err := e.adjust(e.cust, -40); err != nil {
		t.Fatal(err)
	}
	e.reverse(o)
	evs := e.feed()
	book := []string{"earn 45/0=45", "adjust -40/0=5", "earn_reversal delivery_reversed -45/40=0"}
	e.wantBook("đảo giao", book...)
	e.give(e.cust, 10)
	if err := e.handle(evs[len(evs)-1]); err != nil {
		t.Fatal(err)
	}
	e.wantPoints("điểm có sau không bị trừ bù", e.cust, 10)
	e.redeliver(o)
	e.wantPoints("giao lại", e.cust, 15)
}

// Đơn đưa khách qua mốc Bạc thì chính đơn đó tích ×1,5, kể cả khi consumer chỉ số khách chưa chạy.
func TestEarn_LevelIncludesThisOrder(t *testing.T) {
	t.Parallel()
	e := newEarnEnv(t)
	e.delivered(1_990_000)
	e.delivered(20_000)
	e.wantBook("qua mốc 2.000.000đ", "earn 199/0=199", "earn 3/0=202")
	e.delivered(1_000_000)
	e.wantPoints("đơn sau của khách Bạc", e.cust, 352)
	b := newEarnEnv(t)
	b.delivered(2_000_000)
	b.wantBook("một đơn đúng mốc", "earn 300/0=300")
}

// Sự kiện của tenant khác, đơn không có, mã đơn hỏng: dừng hẳn việc, không ghi gì.
func TestEarn_OtherTenant(t *testing.T) {
	t.Parallel()
	e := newEarnEnv(t)
	e.deliver(e.send(0, 450_000))
	evs := e.pending()
	ev := evs[len(evs)-1]
	other := e.staff.Tenant(t, "B")
	if err := tenancy.WithTenant(t.Context(), e.staff.App, other, func(tx pgx.Tx) error {
		return e.consumer().Handle(t.Context(), ev, tx)
	}); !errors.Is(err, queue.ErrPermanent) {
		t.Errorf("đơn của tenant khác: %v", err)
	}
	for _, id := range []string{uuid.NewString(), "hong"} {
		ev.AggregateID = id
		if err := e.handle(ev); !errors.Is(err, queue.ErrPermanent) {
			t.Errorf("mã đơn %q: %v", id, err)
		}
	}
	e.wantBook("không ghi gì")
}
