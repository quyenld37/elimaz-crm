package fulfillment_test

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/carriers/fake"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/realtime/realtimetest"
	"elimaz.com.vn/crm/internal/platform/settings"
)

var vnTest = time.FixedZone("ICT", 7*3600) //nolint:gochecknoglobals // múi giờ cố định của test

// vnAt là giờ Việt Nam ngày 30/11/2026 (thứ Hai) h:m.
func vnAt(h, m int) time.Time { return time.Date(2026, 11, 30, h, m, 0, 0, vnTest) }

// Mốc lô theo khung giờ làm, chu kỳ, Chủ nhật và giờ chốt (đề xuất mục 1, 1.2).
func TestBatchBound(t *testing.T) {
	t.Parallel()
	base := fulfillment.DefaultAutoDispatchSettings() // 08:00–20:00, 30 phút, không Chủ nhật, không giờ chốt
	cutoff := base
	cutoff.CutoffMinute = new(14 * 60)
	sunday := base
	sunday.WorkOnSunday = true
	cases := []struct {
		name string
		s    fulfillment.AutoDispatchSettings
		now  time.Time
		want time.Time // zero: không có lô
	}{
		{"trước giờ làm", base, vnAt(7, 59), time.Time{}},
		{"đầu giờ làm", base, vnAt(8, 0), vnAt(8, 0)},
		{"giữa kỳ", base, vnAt(10, 5), vnAt(10, 0)},
		{"cuối kỳ", base, vnAt(10, 29), vnAt(10, 0)},
		{"đúng kỳ", base, vnAt(10, 30), vnAt(10, 30)},
		{"kỳ cuối", base, vnAt(19, 59), vnAt(19, 30)},
		{"hết giờ làm", base, vnAt(20, 0), time.Time{}},
		{"Chủ nhật nghỉ", base, vnAt(10, 5).AddDate(0, 0, -1), time.Time{}},
		{"Chủ nhật làm", sunday, vnAt(10, 5).AddDate(0, 0, -1), vnAt(10, 0).AddDate(0, 0, -1)},
		{"trước giờ chốt", cutoff, vnAt(13, 40), vnAt(13, 30)},
		{"sau giờ chốt giữ mốc giờ chốt", cutoff, vnAt(15, 10), vnAt(14, 0)},
		{"sáng hôm sau", cutoff, vnAt(8, 1).AddDate(0, 0, 1), vnAt(8, 0).AddDate(0, 0, 1)},
	}
	for _, c := range cases {
		got, ok := fulfillment.BatchBound(c.s, c.now.UTC())
		if ok != !c.want.IsZero() || (ok && !got.Equal(c.want)) {
			t.Errorf("%s: %v %v, muốn %v", c.name, got.In(vnTest), ok, c.want)
		}
	}
}

// Quy luật: mốc ≤ now, trong khung giờ làm của cùng ngày, cách đầu giờ làm bội số chu kỳ (hay đúng giờ chốt), không
// vượt giờ chốt, và mọi đơn vào hàng trước kỳ hiện tại (cách now không quá một chu kỳ khi chưa tới giờ chốt) đều tới hạn.
func TestBatchBoundProperty(t *testing.T) {
	t.Parallel()
	rapid.Check(t, func(t *rapid.T) {
		s := drawBatchSettings(t, 23*60)
		now := vnAt(0, 0).Add(time.Duration(rapid.IntRange(0, 14*24*60-1).Draw(t, "minute")) * time.Minute)
		bound, ok := fulfillment.BatchBound(s, now.UTC())
		l := now.In(vnTest)
		m := l.Hour()*60 + l.Minute()
		inWindow := m >= s.WorkStartMinute && m < s.WorkEndMinute && (l.Weekday() != time.Sunday || s.WorkOnSunday)
		if ok != inWindow {
			t.Fatalf("ok %v, trong khung %v", ok, inWindow)
		}
		if !ok {
			return
		}
		b := bound.In(vnTest)
		bm := b.Hour()*60 + b.Minute()
		if bound.After(now) || b.YearDay() != l.YearDay() || bm < s.WorkStartMinute {
			t.Fatalf("mốc %v, lúc %v", b, l)
		}
		if c := s.CutoffMinute; c != nil && bm > *c {
			t.Fatalf("mốc %v vượt giờ chốt %d", b, *c)
		}
		onCutoff := s.CutoffMinute != nil && bm == *s.CutoffMinute
		if !onCutoff && ((bm-s.WorkStartMinute)%s.BatchEveryMinutes != 0 || now.Sub(bound) >= time.Duration(s.BatchEveryMinutes)*time.Minute) {
			t.Fatalf("mốc %v không phải kỳ hiện tại (lúc %v)", b, l)
		}
	})
}

// drawBatchSettings sinh khung giờ làm (bắt đầu ≤ maxStart phút), chu kỳ, Chủ nhật, giờ chốt ngẫu nhiên.
func drawBatchSettings(t *rapid.T, maxStart int) fulfillment.AutoDispatchSettings {
	s := fulfillment.DefaultAutoDispatchSettings()
	s.WorkStartMinute = rapid.IntRange(0, maxStart).Draw(t, "start")
	s.WorkEndMinute = rapid.IntRange(s.WorkStartMinute+1, 24*60).Draw(t, "end")
	s.BatchEveryMinutes = rapid.IntRange(10, 120).Draw(t, "every")
	s.WorkOnSunday = rapid.Bool().Draw(t, "sunday")
	if rapid.Bool().Draw(t, "hasCutoff") {
		s.CutoffMinute = new(rapid.IntRange(s.WorkStartMinute, s.WorkEndMinute).Draw(t, "cutoff"))
	}
	return s
}

// quoteFake là hãng giả có báo phí (fake.Carrier không báo phí): phí fee, hay lỗi err.
type quoteFake struct {
	*fake.Carrier
	mu       sync.Mutex
	fee      int64
	err      error
	calls    int
	declared int64 // giá trị khai của lần báo phí gần nhất (Task 622 B1)
}

func (q *quoteFake) Capabilities() fulfillment.Capabilities {
	c := q.Carrier.Capabilities()
	c.Quote, c.FeeOnRefuse = true, true
	return c
}

func (q *quoteFake) Quote(_ context.Context, _ fulfillment.Account, in fulfillment.QuoteInput) ([]fulfillment.QuoteResult, error) {
	q.mu.Lock()
	defer q.mu.Unlock()
	q.calls++
	q.declared = in.Parcel.DeclaredValue
	if q.err != nil {
		return nil, q.err
	}
	return []fulfillment.QuoteResult{{Service: "STD", Total: q.fee}}, nil
}

func (q *quoteFake) lastDeclared() int64 {
	q.mu.Lock()
	defer q.mu.Unlock()
	return q.declared
}

func (q *quoteFake) set(fee int64, err error) {
	q.mu.Lock()
	defer q.mu.Unlock()
	q.fee, q.err = fee, err
}

// autoEnv: shipEnv cộng việc nền tự gửi với đồng hồ chỉnh được và hãng giả có báo phí; tài khoản hãng của ELIMAZ là
// tài khoản mặc định của kho; cài đặt tự gửi BẬT cho hãng giả (ghi thẳng, bỏ qua Validate chỉ cho viettelpost).
type autoEnv struct {
	*shipEnv
	clock     atomic.Int64
	quote     *quoteFake
	cmd       *fulfillment.AutoDispatchCommand
	reconcile commands.Handler
	setVer    int64
	setting   fulfillment.AutoDispatchSettings
	// shipped: đơn mà Deps.OnShipped được gọi, theo thứ tự.
	shipped   []uuid.UUID
	shippedMu sync.Mutex
}

func newAutoEnv(t *testing.T, shadow bool) *autoEnv {
	t.Helper()
	a := &autoEnv{shipEnv: newShipEnv(t)}
	a.quote = &quoteFake{Carrier: a.carrier, fee: 30000}
	a.setNow(vnAt(10, 5))
	svc := fulfillment.New(fulfillment.Deps{
		DB: a.staff.App, Queue: queue.NewQueue(), Events: events.NewRegistry(), Bus: &realtimetest.RecordingBus{},
		Carriers: mustRegistry(t, a.quote), Now: func() time.Time { return time.Unix(0, a.clock.Load()) },
		OnShipped: func(_ context.Context, _ pgx.Tx, tenant, orderID uuid.UUID) error {
			if tenant != a.tenant {
				t.Errorf("OnShipped của shop %s", tenant)
			}
			a.shippedMu.Lock()
			defer a.shippedMu.Unlock()
			a.shipped = append(a.shipped, orderID)
			return nil
		},
	}).Service
	a.cmd = fulfillment.NewAutoDispatchCommand(svc)
	a.reconcile = fulfillment.NewAutoDispatchReconcileCommand(svc)
	a.ownerExec(`UPDATE fulfillment.carrier_accounts SET is_default_for_warehouse = true, status = 'active' WHERE id = $1`, a.account)
	s := fulfillment.DefaultAutoDispatchSettings()
	s.Enabled, s.Shadow = true, shadow
	s.Carriers = map[string]bool{"viettelpost": true, fake.Key: true}
	a.save(s)
	return a
}

func (a *autoEnv) setNow(t time.Time) { a.clock.Store(t.UTC().UnixNano()) }

func (a *autoEnv) now() time.Time { return time.Unix(0, a.clock.Load()).UTC() }

func (a *autoEnv) save(s fulfillment.AutoDispatchSettings) {
	a.t.Helper()
	if err := a.app(func(tx pgx.Tx) error {
		return settings.Put(a.t.Context(), tx, fulfillment.AutoDispatchKey, a.setVer, s, "")
	}); err != nil {
		a.t.Fatal(err)
	}
	a.setVer++
	a.setting = s
}

// webOrder tạo đơn web sạch (SĐT riêng phone, địa chỉ có số nhà) tạo lúc createdAt.
func (a *autoEnv) webOrder(phone string, createdAt time.Time) order.Order {
	a.t.Helper()
	o := a.orderTo(dispatchAddr("Chị Lan", phone, "Số 12 Lê Lợi"), 1)
	a.ownerExec(`UPDATE ord.orders SET channel = 'web', created_at = $2 WHERE id = $1`, o.ID, createdAt.UTC())
	return o
}

func (a *autoEnv) run() fulfillment.AutoDispatchSummary {
	a.t.Helper()
	sum := a.runRaw()
	if sum.Failed != 0 {
		a.t.Fatalf("lượt có đơn lỗi: %+v", sum)
	}
	return sum
}

// runRaw chạy một lượt, không đòi Failed = 0.
func (a *autoEnv) runRaw() fulfillment.AutoDispatchSummary {
	a.t.Helper()
	sum, err := a.cmd.Run(a.t.Context(), a.tenant)
	if err != nil {
		a.t.Fatal(err)
	}
	return sum
}

func (a *autoEnv) record(id uuid.UUID) (fulfillment.AutoDispatchRecord, error) {
	var r fulfillment.AutoDispatchRecord
	err := a.app(func(tx pgx.Tx) (err error) {
		r, err = fulfillment.ReadAutoDispatch(a.t.Context(), tx, a.seller, id)
		return err //nolint:wrapcheck // test
	})
	return r, err
}

func (a *autoEnv) stateIs(id uuid.UUID, state, reason string) fulfillment.AutoDispatchRecord {
	a.t.Helper()
	r, err := a.record(id)
	if err != nil {
		a.t.Fatalf("đọc trạng thái tự gửi: %v", err)
	}
	if r.State != state || r.Reason != reason {
		a.t.Fatalf("trạng thái %s/%s, muốn %s/%s", r.State, r.Reason, state, reason)
	}
	return r
}

func (a *autoEnv) decisions(id uuid.UUID) []fulfillment.AutoDispatchDecisionRow {
	a.t.Helper()
	return readAs(a.shipEnv, func(ctx context.Context, tx pgx.Tx) ([]fulfillment.AutoDispatchDecisionRow, error) {
		return fulfillment.ListAutoDispatchDecisions(ctx, tx, a.seller, id)
	})
}

// stages trả (bước, kết quả) của nhật ký quyết định, theo thứ tự ghi.
func (a *autoEnv) stages(id uuid.UUID) []string {
	a.t.Helper()
	got := []string{}
	for _, d := range a.decisions(id) {
		got = append(got, d.Stage+":"+d.Outcome)
	}
	return got
}

// stagesAre so (bước, kết quả) của nhật ký quyết định.
func (a *autoEnv) stagesAre(id uuid.UUID, want ...string) {
	a.t.Helper()
	got := a.stages(id)
	if !slices.Equal(got, want) {
		a.t.Fatalf("nhật ký %v, muốn %v", got, want)
	}
}

func (a *autoEnv) shipmentOfOrder(orderID uuid.UUID) fulfillment.ShipmentView {
	a.t.Helper()
	r, err := a.record(orderID)
	if err != nil || r.ShipmentID == nil {
		a.t.Fatalf("đơn chưa có vận đơn tự gửi: %v", err)
	}
	return readAs(a.shipEnv, func(ctx context.Context, tx pgx.Tx) (fulfillment.ShipmentView, error) {
		return a.svc.ShipmentView(ctx, tx, *r.ShipmentID)
	})
}

// createJobs đếm lệnh fulfillment.create_shipment đã ghi của tenant.
func (a *autoEnv) createJobs() int {
	a.t.Helper()
	return readAs(a.shipEnv, func(ctx context.Context, tx pgx.Tx) (int, error) {
		var n int
		err := tx.QueryRow(ctx, `SELECT count(*) FROM platform.jobs WHERE kind = $1`, fulfillment.CreateCommandKind().Name).Scan(&n)
		return n, err //nolint:wrapcheck // test
	})
}

// declaredValue đọc giá trị khai của vận đơn của đơn orderID.
func (a *autoEnv) declaredValue(orderID uuid.UUID) int64 {
	a.t.Helper()
	return readAs(a.shipEnv, func(ctx context.Context, tx pgx.Tx) (int64, error) {
		var v int64
		err := tx.QueryRow(ctx, `SELECT declared_value FROM fulfillment.shipments WHERE order_id = $1`, orderID).Scan(&v)
		return v, err //nolint:wrapcheck // test
	})
}

func (a *autoEnv) shipmentCount(orderID uuid.UUID) int {
	a.t.Helper()
	return readAs(a.shipEnv, func(ctx context.Context, tx pgx.Tx) (int, error) {
		var n int
		err := tx.QueryRow(ctx, `SELECT count(*) FROM fulfillment.shipments WHERE order_id = $1`, orderID).Scan(&n)
		return n, err //nolint:wrapcheck // test
	})
}

// Hóa đơn bán tại quầy không bao giờ vào lượt tự gửi hãng, kể cả khi còn đứng ở đã xác nhận: không chấm, không vận đơn.
func TestAutoDispatch_SkipsStoreSale(t *testing.T) {
	t.Parallel()
	a := newAutoEnv(t, false)
	a.staff.SeedAdminUnits(t)
	web := a.webOrder("0901000001", a.now().Add(-50*time.Minute))
	sale := a.webOrder("0901000002", a.now().Add(-50*time.Minute))
	a.ownerExec("UPDATE ord.orders SET channel = 'store' WHERE id = $1", sale.ID)
	a.run()
	a.setNow(vnAt(10, 31))
	if sum := a.run(); sum.Sent != 1 || a.shipmentCount(web.ID) != 1 {
		t.Fatalf("đơn web phải được gửi: %+v", sum)
	}
	if _, err := a.record(sale.ID); !errors.Is(err, fulfillment.ErrNotFound) || a.shipmentCount(sale.ID) != 0 {
		t.Errorf("hóa đơn quầy lọt vào tự gửi: %v, %d vận đơn", err, a.shipmentCount(sale.ID))
	}
}

// Tự gửi một lô: mỗi đơn gửi được đều qua Deps.OnShipped (nơi hủy link thanh toán), đúng một lần.
func TestAutoDispatch_CallsOnShipped(t *testing.T) {
	t.Parallel()
	a := newAutoEnv(t, false)
	a.staff.SeedAdminUnits(t)
	first := a.webOrder("0901000001", a.now().Add(-50*time.Minute))
	second := a.webOrder("0901000002", a.now().Add(-50*time.Minute))
	a.run()
	if len(a.shipped) != 0 {
		t.Fatalf("chưa gửi mà đã gọi OnShipped: %v", a.shipped)
	}
	a.setNow(vnAt(10, 31))
	if sum := a.run(); sum.Sent != 2 {
		t.Fatalf("gửi lô: %+v", sum)
	}
	if len(a.shipped) != 2 || !slices.Contains(a.shipped, first.ID) || !slices.Contains(a.shipped, second.ID) {
		t.Errorf("OnShipped được gọi cho %v, muốn %s và %s", a.shipped, first.ID, second.ID)
	}
}

// Đơn chờ khách chuyển khoản (TT-2) đã hết giữ vẫn không vào lượt tự gửi: không vận đơn, đơn còn chờ; đơn thường vẫn đi.
func TestAutoDispatch_SkipsAwaitingPayment(t *testing.T) {
	t.Parallel()
	a := newAutoEnv(t, false)
	a.staff.SeedAdminUnits(t)
	paid := a.webOrder("0901000001", a.now().Add(-50*time.Minute))
	waiting := a.webOrder("0901000002", a.now().Add(-50*time.Minute))
	a.holdForPayment(waiting.ID)
	a.run()
	a.setNow(vnAt(10, 31))
	if sum := a.run(); sum.Sent != 1 || a.shipmentCount(paid.ID) != 1 {
		t.Fatalf("đơn thường phải được gửi: %+v", sum)
	}
	if o := a.getOrder(waiting.ID); o.Status != order.StatusNew || o.PendingReason != order.PendingAwaitingPayment ||
		a.shipmentCount(waiting.ID) != 0 {
		t.Errorf("đơn chờ chuyển khoản lọt vào tự gửi: %s %q, %d vận đơn", o.Status, o.PendingReason, a.shipmentCount(waiting.ID))
	}
}

// Luồng gửi thật: đơn còn trong thời gian giữ không được chấm; hết giữ → chấm sạch, vào hàng; lô của kỳ đang chạy chỉ
// lấy đơn vào hàng trước mốc; lô kế tiếp kiểm lại rồi gửi bằng Ship (đơn web new được xác nhận trước); hãng nhận vận
// đơn → done. Nhật ký đủ bốn bước. Tắt tự gửi → lượt không làm gì.
func TestAutoDispatchFlow(t *testing.T) {
	t.Parallel()
	a := newAutoEnv(t, false)
	a.staff.SeedAdminUnits(t)
	clean := a.webOrder("0901000001", a.now().Add(-50*time.Minute))
	a.ownerExec(`UPDATE ord.orders SET status = 'new', confirmed_at = NULL, confirmed_by = NULL WHERE id = $1`, clean.ID)
	holding := a.webOrder("0901000002", a.now().Add(-20*time.Minute))

	sum := a.run()
	if sum.Queued != 1 || sum.Holding != 1 || sum.Sent != 0 || sum.Batch == nil || !sum.Batch.Equal(vnAt(10, 0).UTC()) {
		t.Fatalf("lượt 1: %+v", sum)
	}
	a.stateIs(clean.ID, fulfillment.AutoDispatchQueued, "")
	if _, err := a.record(holding.ID); !errors.Is(err, fulfillment.ErrNotFound) {
		t.Fatalf("đơn đang giữ không được chấm: %v", err)
	}
	if d := a.decisions(clean.ID); len(d) != 1 || len(d[0].Results) != len(fulfillment.RuleCatalog()) || d[0].Shadow {
		t.Fatalf("nhật ký chấm: %+v", d)
	}

	a.setNow(vnAt(10, 31))
	if sum = a.run(); sum.Sent != 1 || sum.Queued != 1 { // đơn thứ hai hết giữ (51 phút), vào hàng sau mốc 10:30
		t.Fatalf("lượt 2: %+v", sum)
	}
	r := a.stateIs(clean.ID, fulfillment.AutoDispatchSent, "")
	o := a.getOrder(clean.ID)
	if r.ShipmentID == nil || o.CurrentShipmentID == nil || *o.CurrentShipmentID != *r.ShipmentID || o.Status != order.StatusConfirmed {
		t.Fatalf("đơn sau khi gửi: %+v / %+v", r, o)
	}
	if a.createJobs() != 1 {
		t.Fatalf("phải ghi đúng một lệnh tạo vận đơn: %d", a.createJobs())
	}
	// Task 623 (thay Task 622 B1): đường Tự gửi hãng khai giá trị = tiền hàng (Subtotal − DiscountTotal, không gồm phí
	// ship), cả lúc báo phí lẫn lúc gửi. Đơn có phí ship 30.000 nên tiền hàng khác tổng đơn.
	if goods := o.Subtotal - o.DiscountTotal; goods <= 0 || goods == o.GrandTotal || a.declaredValue(clean.ID) != goods ||
		a.quote.lastDeclared() != goods {
		t.Fatalf("giá trị khai gửi %d, báo phí %d; muốn tiền hàng %d (tổng đơn %d)", a.declaredValue(clean.ID),
			a.quote.lastDeclared(), goods, o.GrandTotal)
	}
	a.drain() // lệnh tạo vận đơn có sẵn gửi hãng giả
	if sum = a.run(); sum.Followed != 1 {
		t.Fatalf("lượt 3: %+v", sum)
	}
	a.stateIs(clean.ID, fulfillment.AutoDispatchDone, "")
	a.stagesAre(clean.ID, "evaluate:dispatch", "recheck:dispatch", "send:sent", "send:done")
	if n := a.shipmentCount(clean.ID); n != 1 {
		t.Fatalf("số vận đơn %d", n)
	}

	s := a.setting
	s.Enabled = false
	a.save(s)
	a.setNow(vnAt(11, 1))
	if sum = a.run(); !sum.Disabled || sum.Sent != 0 {
		t.Fatalf("tắt: %+v", sum)
	}
	a.stateIs(holding.ID, fulfillment.AutoDispatchQueued, "")
}

// Task 623: giá trị khai của Tự gửi hãng = tiền hàng sau giảm, không gồm phí ship. Đơn 2 × 315.000, phí ship 30.000:
// giảm 0 → khai 630.000 (tổng đơn 660.000); giảm 50.000 → khai 580.000 (tổng đơn 610.000). Cả lúc báo phí lẫn lúc gửi.
func TestAutoDispatchDeclaredGoodsValue(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name           string
		discount, want int64
		wantGrandTotal int64
	}{
		{"không giảm", 0, 630_000, 660_000},
		{"giảm 50.000", 50_000, 580_000, 610_000},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			a := newAutoEnv(t, false)
			a.staff.SeedAdminUnits(t)
			o := a.orderTo(dispatchAddr("Chị Lan", "0901000031", "Số 12 Lê Lợi"), 2)
			a.ownerExec(`UPDATE ord.orders SET channel = 'web', created_at = $2 WHERE id = $1`, o.ID,
				a.now().Add(-50*time.Minute).UTC())
			// Giá 315.000 và giảm theo đơn (phân bổ cả vào dòng duy nhất), một câu để trigger kiểm tổng lúc commit thấy đủ.
			a.ownerExec(`WITH i AS (
				UPDATE ord.order_items SET unit_price = 315000, allocated_order_discount = $2::bigint,
					net_amount = 630000 - $2::bigint WHERE order_id = $1 RETURNING 1)
				UPDATE ord.orders SET subtotal = 630000, order_discount = $2::bigint, discount_total = $2::bigint,
					grand_total = 660000 - $2::bigint, cod_amount = 660000 - $2::bigint
				WHERE id = $1 AND (SELECT count(*) FROM i) = 1`, o.ID, c.discount)
			if g := a.getOrder(o.ID); g.Subtotal != 630_000 || g.ShippingFee != 30_000 || g.GrandTotal != c.wantGrandTotal {
				t.Fatalf("dựng đơn: %+v", g)
			}
			a.run()
			a.setNow(vnAt(10, 31))
			if sum := a.run(); sum.Sent != 1 {
				t.Fatalf("gửi: %+v", sum)
			}
			if dv, q := a.declaredValue(o.ID), a.quote.lastDeclared(); dv != c.want || q != c.want {
				t.Fatalf("giá trị khai gửi %d, báo phí %d; muốn %d", dv, q, c.want)
			}
		})
	}
}

// Phí thu khi khách từ chối của đơn tự gửi: chưa đụng tới (kể cả đã lưu ô khác) thì theo mức chung, tắt hay đặt số khác ở
// đơn thì theo đơn.
func TestAutoDispatchFeeOnRefuseDraft(t *testing.T) {
	t.Parallel()
	a := newAutoEnv(t, false)
	a.staff.SeedAdminUnits(t)
	want := map[uuid.UUID]int64{}
	for i, c := range []struct {
		draft *fulfillment.ShippingDraft
		want  int64
	}{
		{nil, 30000},
		{&fulfillment.ShippingDraft{WeightGrams: 500}, 30000},
		{&fulfillment.ShippingDraft{FeeOnRefuse: new(int64(0))}, 0},
		{&fulfillment.ShippingDraft{FeeOnRefuse: new(int64(45000))}, 45000},
	} {
		o := a.orderTo(dispatchAddr("Chị Lan", fmt.Sprintf("090100010%d", i), fmt.Sprintf("Số %d Lê Lợi", 12+i)), 1)
		a.ownerExec(`UPDATE ord.orders SET channel = 'web', created_at = $2 WHERE id = $1`, o.ID, a.now().Add(-50*time.Minute))
		if c.draft != nil {
			if err := a.app(func(tx pgx.Tx) error {
				return fulfillment.SaveShippingDraft(t.Context(), tx, o.ID, *c.draft)
			}); err != nil {
				t.Fatal(err)
			}
		}
		want[o.ID] = c.want
	}
	a.run()
	a.setNow(vnAt(10, 31))
	a.run()
	for id, fee := range want {
		if got := a.shipmentOfOrder(id).Options.FeeOnRefuse; got != fee {
			t.Errorf("phí từ chối %d, muốn %d", got, fee)
		}
	}
}

// Chạy thử bóng: cùng đường tới bước gửi, chỉ ghi shadow_sent; không xác nhận, không vận đơn; lượt sau không chấm lại.
func TestAutoDispatchShadow(t *testing.T) {
	t.Parallel()
	a := newAutoEnv(t, true)
	a.staff.SeedAdminUnits(t)
	o := a.webOrder("0901000003", a.now().Add(-50*time.Minute))
	a.run()
	a.setNow(vnAt(10, 31))
	if sum := a.run(); sum.ShadowSent != 1 || !sum.Shadow || sum.Sent != 0 {
		t.Fatalf("bóng: %+v", sum)
	}
	r := a.stateIs(o.ID, fulfillment.AutoDispatchShadowSent, "")
	if r.BatchAt == nil || !r.BatchAt.Equal(vnAt(10, 30).UTC()) || r.ShipmentID != nil {
		t.Fatalf("bản ghi bóng: %+v", r)
	}
	if n := a.shipmentCount(o.ID); n != 0 || a.getOrder(o.ID).CurrentShipmentID != nil {
		t.Fatalf("bóng không được tạo vận đơn: %d", n)
	}
	a.setNow(vnAt(11, 1))
	a.run()
	a.stagesAre(o.ID, "evaluate:dispatch", "recheck:dispatch")
	for _, d := range a.decisions(o.ID) {
		if !d.Shadow {
			t.Fatal("nhật ký phải ghi chạy bóng")
		}
	}
}

// Cần duyệt và thiếu dữ liệu: ghi chú cho hãng (D3) → review kèm lý do; báo phí lỗi tạm (A3 thiếu dữ liệu) → review;
// đơn hủy trong lúc giữ → không chấm; review không bị chấm lại khi đơn đổi.
func TestAutoDispatchReview(t *testing.T) {
	t.Parallel()
	a := newAutoEnv(t, false)
	a.staff.SeedAdminUnits(t)
	noted := a.webOrder("0901000004", a.now().Add(-50*time.Minute))
	a.ownerExec(`UPDATE ord.orders SET carrier_note = 'gọi trước' WHERE id = $1`, noted.ID)
	cancelled := a.webOrder("0901000005", a.now().Add(-50*time.Minute))
	a.ownerExec(`UPDATE ord.orders SET status = 'cancelled', cancelled_at = now(), cancel_reason = 'customer_changed_mind' WHERE id = $1`, cancelled.ID)
	if sum := a.run(); sum.Review != 1 || sum.Queued != 0 {
		t.Fatalf("lượt 1: %+v", sum)
	}
	a.stateIs(noted.ID, fulfillment.AutoDispatchReview, "")
	if d := a.decisions(noted.ID); len(d) != 1 || d[0].Outcome != fulfillment.OutcomeReview || !hasResult(d[0].Results, "D3", fulfillment.RuleStatusBlock) {
		t.Fatalf("lý do D3: %+v", d)
	}
	if _, err := a.record(cancelled.ID); !errors.Is(err, fulfillment.ErrNotFound) {
		t.Fatalf("đơn hủy trong lúc giữ: %v", err)
	}

	a.quote.set(0, &fulfillment.CarrierError{Class: fulfillment.ClassUnknownOutcome, Code: "timeout"})
	lost := a.webOrder("0901000006", a.now().Add(-50*time.Minute))
	a.ownerExec(`UPDATE ord.orders SET version = version + 1 WHERE id = $1`, noted.ID)
	if sum := a.run(); sum.Review != 1 {
		t.Fatalf("lượt 2: %+v", sum)
	}
	d := a.decisions(lost.ID)
	if len(d) != 1 || !hasResult(d[0].Results, "A3", fulfillment.RuleStatusMissing) {
		t.Fatalf("báo phí lỗi tạm phải là thiếu dữ liệu: %+v", d)
	}
	a.stagesAre(noted.ID, "evaluate:review")
}

func hasResult(rs []fulfillment.RuleResult, code, status string) bool {
	for _, r := range rs {
		if r.Code == code {
			return r.Status == status
		}
	}
	return false
}

// Sửa đơn khi đơn đang trong lô: kiểm lại thấy version đổi → bỏ khỏi lô (stale), lượt sau chấm lại theo version mới;
// đơn bị hủy khi đang trong lô → stale rồi không còn là ứng viên.
func TestAutoDispatchStaleInBatch(t *testing.T) {
	t.Parallel()
	a := newAutoEnv(t, false)
	a.staff.SeedAdminUnits(t)
	edited := a.webOrder("0901000007", a.now().Add(-50*time.Minute))
	gone := a.webOrder("0901000008", a.now().Add(-50*time.Minute))
	a.run()
	a.ownerExec(`UPDATE ord.orders SET version = version + 1 WHERE id = $1`, edited.ID)
	a.ownerExec(`UPDATE ord.orders SET status = 'cancelled', cancelled_at = now(), cancel_reason = 'customer_changed_mind',
		version = version + 1 WHERE id = $1`, gone.ID)
	a.setNow(vnAt(10, 31))
	if sum := a.run(); sum.Stale != 2 || sum.Sent != 0 || sum.Queued != 0 { // bước chấm chạy trước bước lô
		t.Fatalf("lượt kiểm lại: %+v", sum)
	}
	a.stateIs(gone.ID, fulfillment.AutoDispatchExcluded, fulfillment.AutoDispatchReasonStale)
	r := a.stateIs(edited.ID, fulfillment.AutoDispatchExcluded, fulfillment.AutoDispatchReasonStale)
	if r.DecidedVersion != edited.Version {
		t.Fatalf("decided_version %d", r.DecidedVersion)
	}
	a.setNow(vnAt(10, 32))
	if sum := a.run(); sum.Queued != 1 {
		t.Fatalf("chấm lại: %+v", sum)
	}
	r = a.stateIs(edited.ID, fulfillment.AutoDispatchQueued, "")
	if r.DecidedVersion != edited.Version+1 {
		t.Fatalf("chấm lại theo version mới: %d", r.DecidedVersion)
	}
	if _, err := a.record(gone.ID); err != nil {
		t.Fatal(err)
	}
	a.stagesAre(gone.ID, "evaluate:dispatch", "recheck:stale")
}

// Đơn bị xóa khi đang chờ lô (deleted_at; order.Get không còn thấy đơn): kiểm lại bỏ đơn khỏi lô như đơn bị hủy (stale),
// lượt không tính lỗi, đơn không sang "Cần duyệt" và không còn là ứng viên ở lượt sau.
func TestAutoDispatchDeletedInBatch(t *testing.T) {
	t.Parallel()
	a := newAutoEnv(t, false)
	a.staff.SeedAdminUnits(t)
	gone := a.webOrder("0901000009", a.now().Add(-50*time.Minute))
	a.run()
	a.stateIs(gone.ID, fulfillment.AutoDispatchQueued, "")
	a.ownerExec(`UPDATE ord.orders SET status = 'cancelled', cancelled_at = now(), cancel_reason = 'deleted',
		deleted_at = now(), deleted_label = 'confirmed', version = version + 2 WHERE id = $1`, gone.ID)
	a.setNow(vnAt(10, 31))
	if sum := a.run(); sum.Stale != 1 || sum.Sent != 0 || sum.Review != 0 || sum.Failed != 0 {
		t.Fatalf("lượt kiểm lại đơn đã xóa: %+v", sum)
	}
	a.stateIs(gone.ID, fulfillment.AutoDispatchExcluded, fulfillment.AutoDispatchReasonStale)
	a.setNow(vnAt(10, 32))
	if sum := a.run(); sum.Queued != 0 || sum.Stale != 0 || sum.Failed != 0 {
		t.Fatalf("lượt sau: %+v", sum)
	}
	a.stateIs(gone.ID, fulfillment.AutoDispatchExcluded, fulfillment.AutoDispatchReasonStale)
}

// Hai lượt chạy cùng lúc trên cùng đơn trong lô: đúng một vận đơn, đúng một lần gửi trong nhật ký.
func TestAutoDispatchConcurrentBatches(t *testing.T) {
	t.Parallel()
	a := newAutoEnv(t, false)
	a.staff.SeedAdminUnits(t)
	o := a.webOrder("0901000009", a.now().Add(-50*time.Minute))
	a.run()
	a.setNow(vnAt(10, 31))
	var wg sync.WaitGroup
	sums := make([]fulfillment.AutoDispatchSummary, 4)
	errs := make([]error, 4)
	for i := range 4 {
		wg.Go(func() { sums[i], errs[i] = a.cmd.Run(t.Context(), a.tenant) })
	}
	wg.Wait()
	sent := 0
	for i := range 4 {
		if errs[i] != nil {
			t.Fatal(errs[i])
		}
		sent += sums[i].Sent
	}
	if sent != 1 || a.shipmentCount(o.ID) != 1 {
		t.Fatalf("gửi %d lần, %d vận đơn", sent, a.shipmentCount(o.ID))
	}
	a.stagesAre(o.ID, "evaluate:dispatch", "recheck:dispatch", "send:sent")
}

// Kết quả của hãng: từ chối → Cần duyệt (carrier_rejected); chắc chưa nhận → gửi lại MỘT lần bằng Resend, lần hai →
// Cần duyệt (carrier_not_sent); không rõ đã tạo (in_doubt) → giữ sent, không gửi lại (lệnh tạo tra theo mã CRM).
func TestAutoDispatchCarrierOutcomes(t *testing.T) {
	t.Parallel()
	a := newAutoEnv(t, false)
	a.staff.SeedAdminUnits(t)
	send := func(phone string, mode string) uuid.UUID {
		t.Helper()
		a.setNow(vnAt(10, 5))
		o := a.webOrder(phone, a.now().Add(-50*time.Minute))
		a.run()
		a.setNow(vnAt(10, 31))
		if sum := a.run(); sum.Sent != 1 {
			t.Fatalf("%s: %+v", mode, sum)
		}
		a.carrier.SetMode(mode)
		a.drain()
		return o.ID
	}

	rejected := send("0901000010", fake.ModeReject)
	a.run()
	a.stateIs(rejected, fulfillment.AutoDispatchReview, fulfillment.AutoDispatchReasonCarrierRejected)

	notSent := send("0901000011", fake.ModeFailBeforeCreate)
	a.run()
	r := a.stateIs(notSent, fulfillment.AutoDispatchSent, "")
	if !r.Resent {
		t.Fatal("phải gửi lại một lần")
	}
	a.drain() // hãng vẫn lỗi
	a.run()
	a.stateIs(notSent, fulfillment.AutoDispatchReview, fulfillment.AutoDispatchReasonCarrierNotSent)
	a.stagesAre(notSent, "evaluate:dispatch", "recheck:dispatch", "send:sent", "send:resent", "send:carrier_not_sent")

	unknown := send("0901000012", fake.ModeTimeoutAfterCreate)
	a.run()
	a.stateIs(unknown, fulfillment.AutoDispatchSent, fulfillment.AutoDispatchReasonInDoubt) // Task 584: đã đếm vào cầu dao
	if st := a.shipmentOfOrder(unknown); st.CreateState != "unknown" {
		t.Fatalf("vận đơn phải ở không rõ đã tạo: %+v", st)
	}
	if n := a.shipmentCount(unknown); n != 1 {
		t.Fatalf("in_doubt không được tạo vận đơn mới: %d", n)
	}
	a.stagesSetIs(unknown, "evaluate:dispatch", "recheck:dispatch", "send:sent", "send:in_doubt")
}

// Hàng giữ của đơn bị nhả khi đơn đang trong lô (H1 ở bước kiểm lại): order.ReadStockHeld báo thiếu → Cần duyệt, không
// gửi; đơn còn đủ hàng thì ReadStockHeld đúng.
func TestAutoDispatchStockShort(t *testing.T) {
	t.Parallel()
	a := newAutoEnv(t, false)
	a.staff.SeedAdminUnits(t)
	o := a.webOrder("0901000013", a.now().Add(-50*time.Minute))
	held := func() bool {
		return readAs(a.shipEnv, func(ctx context.Context, tx pgx.Tx) (bool, error) {
			full, err := order.Get(ctx, tx, a.seller, o.ID)
			if err != nil {
				return false, err //nolint:wrapcheck // test
			}
			return order.ReadStockHeld(ctx, tx, full)
		})
	}
	if !held() {
		t.Fatal("đơn mới phải còn đủ hàng giữ")
	}
	a.run()
	a.ownerExec(`UPDATE inventory.stock_reservations SET state = 'released', release_reason = 'test'
		WHERE order_item_id = ANY (SELECT id FROM ord.order_items WHERE order_id = $1)`, o.ID)
	if held() {
		t.Fatal("hàng giữ đã nhả")
	}
	a.setNow(vnAt(10, 31))
	if sum := a.run(); sum.Review != 1 || sum.Sent != 0 {
		t.Fatalf("lô: %+v", sum)
	}
	a.stateIs(o.ID, fulfillment.AutoDispatchReview, "")
	d := a.decisions(o.ID)
	if len(d) != 2 || !hasResult(d[1].Results, "H1", fulfillment.RuleStatusBlock) || a.shipmentCount(o.ID) != 0 {
		t.Fatalf("kiểm lại H1: %+v", d)
	}
}

// Nối: module có hãng thì có lịch và lệnh fulfillment.auto_dispatch (60 s, theo tenant), không trùng tên; cài đặt mặc
// định TẮT → lệnh chạy xong mà không làm gì; lệnh không tenant → rejected.
func TestAutoDispatchWiring(t *testing.T) {
	t.Parallel()
	e := newShipEnv(t)
	mod := wiredModule(t, e)
	cmd := scheduledCommand(t, mod, fulfillment.AutoDispatchScheduleName, time.Minute)
	if none := fulfillment.New(fulfillment.Deps{DB: e.staff.App}); len(none.Schedules()) > 0 {
		for _, s := range none.Schedules() {
			if s.Name == fulfillment.AutoDispatchScheduleName {
				t.Fatal("không có hãng thì không nối tự gửi")
			}
		}
	}
	out, err := cmd.Execute(t.Context(), queue.Job{ID: uuid.New(), TenantID: &e.tenant})
	if err != nil || out.Status != commands.StatusDone || !strings.Contains(string(out.Result), `"disabled":true`) {
		t.Fatalf("mặc định tắt: %+v %v", out, err)
	}
	rejectsNoTenant(t, cmd)
}

// wiredModule dựng module có database, hàng đợi, hãng giả của e; Check phải qua.
func wiredModule(t *testing.T, e *shipEnv) *fulfillment.Module {
	t.Helper()
	mod := fulfillment.New(fulfillment.Deps{
		DB: e.staff.App, Queue: queue.NewQueue(), Events: events.NewRegistry(), Carriers: mustRegistry(t, e.carrier),
	})
	if err := mod.Check(); err != nil {
		t.Fatal(err)
	}
	return mod
}

// scheduledCommand đòi module có lịch name (theo tenant, chu kỳ every, loại lệnh cùng tên) và lệnh của nó; trả lệnh.
func scheduledCommand(t *testing.T, mod *fulfillment.Module, name string, every time.Duration) commands.Handler { //nolint:ireturn // Handler của module
	t.Helper()
	found := false
	for _, s := range mod.Schedules() {
		if s.Name == name {
			found = s.PerTenant && s.Every == every && s.Kind.Name == name
		}
	}
	var cmd commands.Handler
	for _, h := range mod.CommandHandlers() {
		if h.Kind().Name == name {
			cmd = h
		}
	}
	if !found || cmd == nil {
		t.Fatalf("lịch %s: %v, lệnh %v", name, found, cmd)
	}
	return cmd
}

// rejectsNoTenant: lệnh của lịch theo tenant từ chối việc không có tenant.
func rejectsNoTenant(t *testing.T, cmd commands.Handler) {
	t.Helper()
	if out, _ := cmd.Execute(t.Context(), queue.Job{ID: uuid.New()}); out.Status != commands.StatusRejected {
		t.Fatalf("không tenant: %+v", out)
	}
}

// Ship từ chối lúc gửi (tài khoản hãng đổi sang nhập tay sau khi đơn vào lô: Ship đòi mã nhập tay → ErrShipInvalid):
// savepoint lùi cả xác nhận lẫn vận đơn — đơn web vẫn new, không vận đơn, không lệnh tạo — đơn sang Cần duyệt
// ship_refused, nhật ký send:ship_refused; lượt sau không thử lại.
func TestAutoDispatchShipRefused(t *testing.T) {
	t.Parallel()
	a := newAutoEnv(t, false)
	a.staff.SeedAdminUnits(t)
	o := a.webOrder("0901000014", a.now().Add(-50*time.Minute))
	a.ownerExec(`UPDATE ord.orders SET status = 'new', confirmed_at = NULL, confirmed_by = NULL WHERE id = $1`, o.ID)
	a.run()
	a.stateIs(o.ID, fulfillment.AutoDispatchQueued, "")
	a.ownerExec(`UPDATE fulfillment.carrier_accounts SET mode = 'manual' WHERE id = $1`, a.account)
	a.setNow(vnAt(10, 31))
	if sum := a.run(); sum.Review != 1 || sum.Sent != 0 {
		t.Fatalf("lô: %+v", sum)
	}
	a.stateIs(o.ID, fulfillment.AutoDispatchReview, fulfillment.AutoDispatchReasonShipRefused)
	got := a.getOrder(o.ID)
	if got.Status != order.StatusNew || got.ConfirmedAt != nil || got.CurrentShipmentID != nil || a.shipmentCount(o.ID) != 0 {
		t.Fatalf("savepoint phải lùi xác nhận và vận đơn: %s %v %v", got.Status, got.ConfirmedAt, got.CurrentShipmentID)
	}
	if jobs := a.createJobs(); jobs != 0 {
		t.Fatalf("không được ghi lệnh tạo vận đơn: %d", jobs)
	}
	a.setNow(vnAt(11, 1))
	a.run()
	a.stagesAre(o.ID, "evaluate:dispatch", "recheck:dispatch", "send:ship_refused")
}
