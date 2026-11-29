package reporting_test

import (
	"context"
	"errors"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/reporting"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// Sổ đêm mở (Task 270): đồng hồ giả (tham số now), dữ liệu dựng bằng chủ bảng, thao tác bằng crm_app.

type launchEnv struct {
	t       *testing.T
	s       *testkit.Staff
	tenant  uuid.UUID
	seed    *reportseed.Seed
	decider uuid.UUID
	other   uuid.UUID // có quyền decide nhưng không phải người quyết của lượt
	opening atomic.Bool
	base    time.Time
}

func newLaunchEnv(t *testing.T) *launchEnv {
	t.Helper()
	s := testkit.OpenStaff(t)
	tenant := s.Tenant(t, "launch-"+uuid.NewString())
	e := &launchEnv{t: t, s: s, tenant: tenant, seed: reportseed.New(t, s.Owner, tenant), base: time.Now().UTC().Truncate(time.Second)}
	e.decider = s.User(t, tenant, "decider-"+uuid.NewString()+"@x.test", "active")
	e.other = s.User(t, tenant, "other-"+uuid.NewString()+"@x.test", "active")
	for _, u := range []uuid.UUID{e.decider, e.other} {
		s.Grant(t, tenant, u, []string{"reporting.launch.decide"}, "all", "")
	}
	e.opening.Store(true)
	return e
}

func (e *launchEnv) deps() reporting.LaunchDeps {
	return reporting.LaunchDeps{DB: e.s.App, CheckOpening: func(context.Context, pgx.Tx, uuid.UUID) (bool, error) {
		return e.opening.Load(), nil
	}}
}

// do chạy fn trong transaction tenant của crm_app.
func (e *launchEnv) do(fn func(tx pgx.Tx) error) error {
	return tenancy.WithTenant(e.t.Context(), e.s.App, e.tenant, fn) //nolint:wrapcheck // test
}

func (e *launchEnv) create(mode string, window int, at time.Time) (reporting.LaunchRun, error) {
	var r reporting.LaunchRun
	err := e.do(func(tx pgx.Tx) (err error) {
		r, err = reporting.CreateLaunchRun(e.t.Context(), tx, e.tenant, reporting.CreateLaunchInput{
			Mode: mode, PlannedStartAt: at, WindowMinutes: window, DeciderID: e.decider,
		}, e.decider, at)
		return err //nolint:wrapcheck // test
	})
	return r, err
}

func (e *launchEnv) mustCreate(mode string) reporting.LaunchRun {
	e.t.Helper()
	r, err := e.create(mode, 240, e.base)
	if err != nil {
		e.t.Fatalf("CreateLaunchRun: %v", err)
	}
	return r
}

func (e *launchEnv) start(id uuid.UUID, no int, at time.Time) (r reporting.LaunchRun, err error) {
	err = e.do(func(tx pgx.Tx) error {
		r, err = reporting.StartLaunchStep(e.t.Context(), tx, id, no, e.other, at)
		return err //nolint:wrapcheck // test
	})
	return r, err //nolint:wrapcheck // test
}

func (e *launchEnv) finish(id uuid.UUID, no int, outcome string, at time.Time) (r reporting.LaunchRun, err error) {
	err = e.do(func(tx pgx.Tx) error {
		r, err = reporting.FinishLaunchStep(e.t.Context(), tx, e.deps(), id, no, outcome, "", e.other, at)
		return err //nolint:wrapcheck // test
	})
	return r, err //nolint:wrapcheck // test
}

func (e *launchEnv) eval(id uuid.UUID, key string, at time.Time) (c reporting.LaunchCheckpoint) {
	e.t.Helper()
	if err := e.do(func(tx pgx.Tx) (err error) {
		c, err = reporting.EvaluateLaunchCheckpoint(e.t.Context(), tx, e.deps(), id, key, at)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatalf("EvaluateLaunchCheckpoint %s: %v", key, err)
	}
	return c
}

func (e *launchEnv) openSales(id, by uuid.UUID, at time.Time) (r reporting.LaunchRun, err error) {
	err = e.do(func(tx pgx.Tx) error {
		r, err = reporting.OpenSales(e.t.Context(), tx, id, by, at)
		return err //nolint:wrapcheck // test
	})
	return r, err //nolint:wrapcheck // test
}

func (e *launchEnv) get(id uuid.UUID) (r reporting.LaunchRun) {
	e.t.Helper()
	if err := e.do(func(tx pgx.Tx) (err error) {
		r, err = reporting.GetLaunchRun(e.t.Context(), tx, id)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatalf("GetLaunchRun: %v", err)
	}
	return r
}

func (e *launchEnv) exec(sql string, args ...any) {
	e.t.Helper()
	run := func(tx pgx.Tx) (err error) {
		_, err = tx.Exec(e.t.Context(), sql, args...)
		return err //nolint:wrapcheck // test
	}
	e.s.Exec(e.t, e.tenant, run)
}

// postOpening dựng phiên mở sổ đã đăng cho mọi kho đang hoạt động chưa có (n tách dải mã phiếu).
func (e *launchEnv) postOpening(_ uuid.UUID, n int) {
	e.exec(`INSERT INTO inventory.stocktakes (tenant_id, warehouse_id, code, kind, status, applied_at)
		SELECT w.tenant_id, w.id, 'KK-' || lpad((900000 + $1::int * 100 + row_number() OVER ())::text, 6, '0'), 'opening',
		       'applied', now()
		FROM inventory.warehouses AS w
		WHERE w.status = 'active' AND NOT EXISTS (SELECT 1 FROM inventory.stocktakes s
		                                          WHERE s.warehouse_id = w.id AND s.kind = 'opening' AND s.status <> 'cancelled')`,
		n)
}

// smoke dựng đủ năm việc của mốc B tại thời điểm at, trừ các mã trong skip.
func (e *launchEnv) smoke(at time.Time, skip ...string) {
	e.t.Helper()
	has := func(c string) bool {
		for _, s := range skip {
			if s == c {
				return true
			}
		}
		return false
	}
	v := e.seed.Variant(e.seed.Own(), "P-"+uuid.NewString()[:6], "SKU"+strings.ToUpper(strings.ReplaceAll(uuid.NewString()[:8], "-", "")))
	item := []reportseed.Item{{Variant: v, Qty: 1, Price: 100_000}}
	if !has("chat_order_confirmed") {
		id := e.seed.Order(reportseed.OrderSpec{Items: item, History: []reportseed.Step{{To: "draft", At: at}, {To: "confirmed", At: at}}})
		e.exec("UPDATE ord.orders SET conversation_id = gen_random_uuid() WHERE id = $1", id)
	}
	if !has("web_order") {
		e.seed.Order(reportseed.OrderSpec{Channel: "web", Items: item, History: []reportseed.Step{{To: "draft", At: at}}})
	}
	if !has("cancelled_order") {
		e.seed.Order(reportseed.OrderSpec{Items: item, History: []reportseed.Step{{To: "draft", At: at}, {To: "cancelled", At: at}}})
	}
	if !has("carrier_shipment") || !has("label_printed") {
		id := e.seed.Order(reportseed.OrderSpec{
			Items: item, History: []reportseed.Step{{To: "draft", At: at}, {To: "confirmed", At: at}},
			Shipments: []reportseed.ShipmentSpec{{CarrierKey: "ghn", Status: "awaiting_pickup", CreatedAt: at}},
		})
		if has("carrier_shipment") {
			e.exec("UPDATE fulfillment.shipments SET tracking_code = NULL, status = 'creating', create_state = 'pending' WHERE order_id = $1", id)
		}
		if !has("label_printed") {
			e.exec("UPDATE fulfillment.shipments SET label_printed_at = $2 WHERE order_id = $1", id, at)
		}
	}
}

// ready đưa lượt tới lúc mở bán được: bước 1–6 done (ghi thẳng bằng chủ bảng), lượt running.
func (e *launchEnv) ready(r reporting.LaunchRun, at time.Time) {
	e.t.Helper()
	if _, err := e.start(r.ID, 1, at); err != nil {
		e.t.Fatalf("bắt đầu bước 1: %v", err)
	}
	e.exec(`UPDATE reporting.launch_steps SET status = 'done', started_at = coalesce(started_at, $2::timestamptz),
		finished_at = $2::timestamptz WHERE run_id = $1 AND step_no <= 6`, r.ID, at)
}

// seedGates dựng dữ liệu để mốc A và B đạt ở thời điểm hiện tại.
func (e *launchEnv) seedGates() {
	e.t.Helper()
	e.seed.Warehouse("Kho G")
	e.smoke(time.Now().UTC().Add(-30 * time.Second)) // tạo thêm kho mặc định của đơn
	e.postOpening(uuid.Nil, 3)
}

// completeAfter đưa lượt tới hoàn tất sau d kể từ lúc bắt đầu.
func (e *launchEnv) completeAfter(r reporting.LaunchRun, d time.Duration) reporting.LaunchRun {
	e.t.Helper()
	now := time.Now().UTC()
	e.ready(r, now.Add(-d))
	e.eval(r.ID, reporting.CheckA, now)
	e.eval(r.ID, reporting.CheckB, now)
	got, err := e.openSales(r.ID, e.decider, now)
	if err != nil {
		e.t.Fatalf("mở bán: %v", err)
	}
	return got
}

func TestLaunchCreateSevenSteps(t *testing.T) {
	t.Parallel()
	e := newLaunchEnv(t)
	r := e.mustCreate("drill")
	want := []int{10, 120, 30, 30, 15, 30, 5}
	if len(r.Steps) != 7 || r.Status != reporting.LaunchPlanned || r.PlannedWindowMinutes != 240 || r.DeciderID != e.decider {
		t.Fatalf("lượt tạo sai: %+v", r)
	}
	for i, s := range r.Steps {
		if s.No != i+1 || s.PlannedMinutes != want[i] || s.Status != reporting.StepPending {
			t.Errorf("bước %d sai: %+v", i+1, s)
		}
	}
}

func TestLaunchDeciderMustBeActiveWithPermission(t *testing.T) {
	t.Parallel()
	e := newLaunchEnv(t)
	plain := e.s.User(t, e.tenant, "plain-"+uuid.NewString()+"@x.test", "active")
	locked := e.s.User(t, e.tenant, "locked-"+uuid.NewString()+"@x.test", "active")
	e.s.Grant(t, e.tenant, locked, []string{"reporting.launch.decide"}, "all", "")
	e.s.SetStatus(t, e.tenant, locked, "locked")
	for name, id := range map[string]uuid.UUID{"không quyền": plain, "bị khóa": locked, "không có": uuid.New()} {
		err := e.do(func(tx pgx.Tx) error {
			_, err := reporting.CreateLaunchRun(t.Context(), tx, e.tenant, reporting.CreateLaunchInput{
				Mode: "drill", PlannedStartAt: e.base, WindowMinutes: 240, DeciderID: id,
			}, e.decider, e.base)
			return err //nolint:wrapcheck // test
		})
		if !errors.Is(err, reporting.ErrDeciderInvalid) {
			t.Errorf("%s: mong ErrDeciderInvalid, có %v", name, err)
		}
	}
}

func TestLaunchOnlyOneRunning(t *testing.T) {
	t.Parallel()
	e := newLaunchEnv(t)
	a, b := e.mustCreate("drill"), e.mustCreate("drill")
	if _, err := e.start(a.ID, 1, e.base); err != nil {
		t.Fatalf("start a: %v", err)
	}
	if _, err := e.create("drill", 240, e.base); !errors.Is(err, reporting.ErrRunInProgress) {
		t.Errorf("tạo khi có lượt running: %v", err)
	}
	if _, err := e.start(b.ID, 1, e.base); !errors.Is(err, reporting.ErrRunInProgress) {
		t.Errorf("bắt đầu lượt thứ hai: %v", err)
	}
}

func TestLaunchStepOrderAndSkip(t *testing.T) {
	t.Parallel()
	e := newLaunchEnv(t)
	r := e.mustCreate("drill")
	if _, err := e.start(r.ID, 3, e.base); !errors.Is(err, reporting.ErrStepOutOfOrder) {
		t.Errorf("bắt đầu bước 3 khi bước 2 chưa xong: %v", err)
	}
	if _, err := e.finish(r.ID, 2, "skipped", e.base); !errors.Is(err, reporting.ErrStepNotSkippable) {
		t.Errorf("bỏ qua bước 2: %v", err)
	}
	if _, err := e.finish(r.ID, 6, "skipped", e.base); !errors.Is(err, reporting.ErrStepNotSkippable) {
		t.Errorf("bỏ qua bước 6: %v", err)
	}
	if _, err := e.finish(r.ID, 1, "done", e.base); !errors.Is(err, reporting.ErrStepOutOfOrder) {
		t.Errorf("xong bước chưa bắt đầu: %v", err)
	}
	if _, err := e.start(r.ID, 1, e.base); err != nil {
		t.Fatalf("start 1: %v", err)
	}
	got, err := e.finish(r.ID, 1, "done", e.base.Add(12*time.Minute))
	if err != nil {
		t.Fatalf("finish 1: %v", err)
	}
	s1 := got.Steps[0]
	if s1.Status != reporting.StepDone || s1.ActualMinutes == nil || *s1.ActualMinutes != 12 || *s1.DeltaMinutes != 2 {
		t.Errorf("bước 1 bấm giờ sai: %+v", s1)
	}
	if got.Status != reporting.LaunchRunning {
		t.Errorf("lượt phải running, có %s", got.Status)
	}
	if _, err := e.finish(r.ID, 7, "done", e.base); !errors.Is(err, reporting.ErrBadParams) {
		t.Errorf("finish bước 7: %v", err)
	}
	if _, err := e.finish(r.ID, 7, "skipped", e.base); !errors.Is(err, reporting.ErrStepNotSkippable) {
		t.Errorf("bỏ qua bước 7 (hợp đồng: 422 step_not_skippable): %v", err)
	}
	e.exec("UPDATE reporting.launch_steps SET status = 'done', started_at = $2, finished_at = $2 WHERE run_id = $1 AND step_no = 2", r.ID, e.base)
	if got, err = e.finish(r.ID, 3, "skipped", e.base.Add(time.Hour)); err != nil || got.Steps[2].Status != reporting.StepSkipped {
		t.Errorf("bỏ qua bước 3: %v %+v", err, got.Steps[2])
	}
}

func TestLaunchCheckpointA(t *testing.T) {
	t.Parallel()
	e := newLaunchEnv(t)
	r := e.mustCreate("drill")
	wh := e.seed.Warehouse("Kho A")
	c := e.eval(r.ID, reporting.CheckA, e.base)
	if c.Passed || c.Result["warehousesNotPosted"] != float64(1) {
		t.Fatalf("kho chưa đăng phiếu: %+v", c)
	}
	e.postOpening(wh, 1)
	if c = e.eval(r.ID, reporting.CheckA, e.base.Add(time.Second)); !c.Passed {
		t.Errorf("đăng xong phải đạt: %+v", c)
	}
	e.opening.Store(false)
	if c = e.eval(r.ID, reporting.CheckA, e.base.Add(2*time.Second)); c.Passed || c.Result["warehousesMismatch"] != float64(1) {
		t.Errorf("CheckOpening lệch: %+v", c)
	}
	if got := e.get(r.ID); len(got.Checkpoints) != 1 || got.Checkpoints[0].Passed {
		t.Errorf("mốc mới nhất phải là lần cuối (không đạt): %+v", got.Checkpoints)
	}
}

func TestLaunchCheckpointB(t *testing.T) {
	t.Parallel()
	e := newLaunchEnv(t)
	r := e.mustCreate("drill")
	if c := e.eval(r.ID, reporting.CheckB, e.base); c.Passed {
		t.Fatalf("lượt chưa bắt đầu không được đạt: %+v", c)
	}
	if _, err := e.start(r.ID, 1, e.base.Add(-time.Hour)); err != nil {
		t.Fatal(err)
	}
	at := time.Now().UTC()
	e.smoke(at, "cancelled_order")
	c := e.eval(r.ID, reporting.CheckB, at.Add(time.Minute))
	miss, _ := c.Result["missing"].([]any)
	if c.Passed || len(miss) != 1 || miss[0] != "cancelled_order" {
		t.Fatalf("thiếu đơn hủy: %+v", c)
	}
	e.seed.Order(reportseed.OrderSpec{
		Items:   []reportseed.Item{{Variant: e.seed.Variant(e.seed.Own(), "PX", "SKUXX1"), Qty: 1, Price: 1000}},
		History: []reportseed.Step{{To: "draft", At: at}, {To: "cancelled", At: at}},
	})
	if c = e.eval(r.ID, reporting.CheckB, at.Add(2*time.Minute)); !c.Passed {
		t.Errorf("đủ năm việc phải đạt: %+v", c)
	}
}

func TestLaunchOpenSalesGates(t *testing.T) {
	t.Parallel()
	e := newLaunchEnv(t)
	r := e.mustCreate("drill")
	e.ready(r, time.Now().UTC().Add(-time.Hour))
	wh := e.seed.Warehouse("Kho")
	now := time.Now().UTC().Add(time.Minute)
	if _, err := e.openSales(r.ID, e.other, now); !errors.Is(err, reporting.ErrNotDecider) {
		t.Errorf("người khác mở bán: %v", err)
	}
	if _, err := e.openSales(r.ID, e.decider, now); !errors.Is(err, reporting.ErrCheckpointNotPassed) {
		t.Errorf("chưa đánh giá mốc: %v", err)
	}
	e.eval(r.ID, reporting.CheckA, now) // kho chưa đăng: không đạt
	if _, err := e.openSales(r.ID, e.decider, now); !errors.Is(err, reporting.ErrCheckpointNotPassed) {
		t.Errorf("mốc A không đạt: %v", err)
	}
	e.smoke(now.Add(-30 * time.Second))
	e.postOpening(wh, 2)
	e.eval(r.ID, reporting.CheckA, now)
	e.eval(r.ID, reporting.CheckB, now)
	if _, err := e.openSales(r.ID, e.decider, now.Add(31*time.Minute)); !errors.Is(err, reporting.ErrCheckpointStale) {
		t.Errorf("đạt nhưng cách 31 phút: %v", err)
	}
	got, err := e.openSales(r.ID, e.decider, now.Add(30*time.Minute))
	if err != nil || got.Status != reporting.LaunchCompleted || got.PointOfNoReturnAt != nil {
		t.Fatalf("mở bán drill: %v %+v", err, got)
	}
	if got.Steps[6].Status != reporting.StepDone {
		t.Errorf("bước 7 phải done: %+v", got.Steps[6])
	}
	if _, err := e.openSales(r.ID, e.decider, now); !errors.Is(err, reporting.ErrRunClosed) {
		t.Errorf("mở bán lần hai: %v", err)
	}
}

func TestLaunchDecisionStop(t *testing.T) {
	t.Parallel()
	e := newLaunchEnv(t)
	r := e.mustCreate("drill")
	decide := func(by uuid.UUID, d, reason string) (got reporting.LaunchRun, err error) {
		err = e.do(func(tx pgx.Tx) error {
			got, err = reporting.DecideLaunchRun(t.Context(), tx, r.ID, by, d, reason, e.base)
			return err //nolint:wrapcheck // test
		})
		return got, err //nolint:wrapcheck // test
	}
	if _, err := decide(e.other, "stop", "x"); !errors.Is(err, reporting.ErrNotDecider) {
		t.Errorf("người khác quyết: %v", err)
	}
	if _, err := decide(e.decider, "stop", " "); !errors.Is(err, reporting.ErrBadParams) {
		t.Errorf("stop thiếu lý do: %v", err)
	}
	if got, err := decide(e.decider, "go", ""); err != nil || got.Status != reporting.LaunchPlanned {
		t.Errorf("go: %v %+v", err, got.Status)
	}
	got, err := decide(e.decider, "stop", "thiếu hàng")
	if err != nil || got.Status != reporting.LaunchStopped || got.StopReason != "thiếu hàng" || got.FinishedAt == nil {
		t.Fatalf("stop: %v %+v", err, got)
	}
	if _, err := e.openSales(r.ID, e.decider, e.base); !errors.Is(err, reporting.ErrRunClosed) {
		t.Errorf("mở bán sau stop: %v", err)
	}
	if _, err := e.start(r.ID, 1, e.base); !errors.Is(err, reporting.ErrRunClosed) {
		t.Errorf("bắt đầu bước sau stop: %v", err)
	}
	if _, err := decide(e.other, "go", ""); !errors.Is(err, reporting.ErrNotDecider) {
		t.Errorf("not_decider phải đi trước run_closed: %v", err)
	}
}

func TestLaunchDrillPassedByWindow(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		d    time.Duration
		want bool
	}{"3h50": {3*time.Hour + 50*time.Minute, true}, "4h10": {4*time.Hour + 10*time.Minute, false}} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			e := newLaunchEnv(t)
			r := e.mustCreate("drill")
			e.seedGates()
			got := e.completeAfter(r, c.d)
			if got.DrillPassed != c.want || got.ActualMinutes == nil {
				t.Errorf("drillPassed = %v (actual %v), mong %v", got.DrillPassed, got.ActualMinutes, c.want)
			}
		})
	}
}

func TestLaunchLiveOnce(t *testing.T) {
	t.Parallel()
	e := newLaunchEnv(t)
	r := e.mustCreate("live")
	e.seedGates()
	got := e.completeAfter(r, 3*time.Hour)
	if got.PointOfNoReturnAt == nil || got.DrillPassed {
		t.Fatalf("live hoàn tất: %+v", got)
	}
	if _, err := e.create("live", 240, e.base); !errors.Is(err, reporting.ErrLiveAlreadyCompleted) {
		t.Errorf("tạo live thứ hai: %v", err)
	}
	if _, err := e.create("drill", 240, e.base); err != nil {
		t.Errorf("drill vẫn tạo được: %v", err)
	}
}

func TestLaunchOpenSalesConcurrent(t *testing.T) {
	t.Parallel()
	e := newLaunchEnv(t)
	r := e.mustCreate("live")
	e.seedGates()
	now := time.Now().UTC()
	e.ready(r, now.Add(-time.Hour))
	e.eval(r.ID, reporting.CheckA, now)
	e.eval(r.ID, reporting.CheckB, now)
	var wg sync.WaitGroup
	var ok, closed atomic.Int32
	for range 20 {
		wg.Go(func() {
			_, err := e.openSales(r.ID, e.decider, now)
			switch {
			case err == nil:
				ok.Add(1)
			case errors.Is(err, reporting.ErrRunClosed):
				closed.Add(1)
			default:
				t.Errorf("lỗi lạ: %v", err)
			}
		})
	}
	wg.Wait()
	if ok.Load() != 1 || closed.Load() != 19 {
		t.Errorf("mong 1 thành công và 19 run_closed, có %d, %d", ok.Load(), closed.Load())
	}
}

func TestLaunchTwoLiveRunsRace(t *testing.T) {
	t.Parallel()
	e := newLaunchEnv(t)
	a, b := e.mustCreate("live"), e.mustCreate("live")
	e.seedGates()
	now := time.Now().UTC()
	e.ready(a, now.Add(-time.Hour))
	e.eval(a.ID, reporting.CheckA, now)
	e.eval(a.ID, reporting.CheckB, now)
	if _, err := e.start(b.ID, 1, now); !errors.Is(err, reporting.ErrRunInProgress) {
		t.Fatalf("lượt hai bắt đầu khi lượt một running: %v", err)
	}
	if _, err := e.openSales(a.ID, e.decider, now); err != nil {
		t.Fatalf("lượt một mở bán: %v", err)
	}
	e.ready(b, now.Add(-time.Hour))
	e.eval(b.ID, reporting.CheckA, now)
	e.eval(b.ID, reporting.CheckB, now)
	if _, err := e.openSales(b.ID, e.decider, now); !errors.Is(err, reporting.ErrLiveAlreadyCompleted) {
		t.Errorf("live thứ hai hoàn tất: %v", err)
	}
}

func TestLaunchResultsOnlyCodesAndCounts(t *testing.T) {
	t.Parallel()
	e := newLaunchEnv(t)
	r := e.mustCreate("drill")
	e.seedGates()
	e.ready(r, time.Now().UTC().Add(-time.Hour))
	now := time.Now().UTC()
	for _, k := range []string{reporting.CheckA, reporting.CheckB, reporting.CheckReadiness} {
		c := e.eval(r.ID, k, now)
		for key, v := range c.Result {
			switch x := v.(type) {
			case float64, int, bool:
			case []any:
				for _, e := range x {
					if s, ok := e.(string); !ok || s == "" || len(s) > 40 {
						t.Errorf("%s.%s: mã lạ %v", k, key, e)
					}
				}
			default:
				t.Errorf("%s.%s: kiểu %T không phải số hay mã", k, key, v)
			}
		}
	}
}
