package reporting_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/reporting"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit"
)

// Theo dõi sát 14 ngày (Task 271): lượt live đã hoàn tất vào 23:30 giờ VN ngày 01/12/2026; ngày i của theo dõi là
// 01/12 + i (giờ VN). Số liệu dựng bằng chủ bảng, thao tác bằng crm_app.

func watchOpenAt() time.Time { return time.Date(2026, 12, 1, 16, 30, 0, 0, time.UTC) } // 23:30 VN ngày 01/12

type watchEnv struct {
	t       *testing.T
	s       *testkit.Staff
	tenant  uuid.UUID
	decider uuid.UUID
	other   uuid.UUID
	runID   uuid.UUID
}

func newWatchEnv(t *testing.T) *watchEnv {
	t.Helper()
	s := testkit.OpenStaff(t)
	tenant := s.Tenant(t, "watch-"+uuid.NewString())
	e := &watchEnv{t: t, s: s, tenant: tenant}
	e.decider = s.User(t, tenant, "decider-"+uuid.NewString()+"@x.test", "active")
	e.other = s.User(t, tenant, "other-"+uuid.NewString()+"@x.test", "active")
	return e
}

// liveCompleted dựng lượt live đã hoàn tất (điểm không quay lại = watchOpenAt()).
func (e *watchEnv) liveCompleted() {
	e.t.Helper()
	e.runID = uuid.New()
	e.exec(`INSERT INTO reporting.launch_runs (id, tenant_id, mode, status, planned_start_at, planned_window_minutes,
		decider_user_id, started_at, finished_at, point_of_no_return_at, created_by)
		VALUES ($1, $2, 'live', 'completed', $3, 240, $4, $3, $3, $3, $4)`, e.runID, e.tenant, watchOpenAt(), e.decider)
}

func (e *watchEnv) exec(sql string, args ...any) {
	e.t.Helper()
	e.s.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		if _, err := tx.Exec(e.t.Context(), sql, args...); err != nil {
			return fmt.Errorf("dựng dữ liệu: %w", err)
		}
		return nil
	})
}

// vnDay là ngày thứ i sau mở bán (YYYY-MM-DD, giờ VN) và các mốc của nó.
func vnDay(i int) (day string, start time.Time) {
	start = time.Date(2026, 12, 1+i, 0, 0, 0, 0, reporting.VN)
	return start.Format(time.DateOnly), start
}

// seedRecon dựng lần đối chiếu tồn và COD lúc 03:00 VN của ngày i; nil: không dựng (thiếu số liệu).
func (e *watchEnv) seedRecon(i int, stockOK, codOK *bool) {
	e.t.Helper()
	_, start := vnDay(i)
	at := start.Add(3 * time.Hour)
	if stockOK != nil {
		mism := "[]"
		if !*stockOK {
			mism = `[{"variantId":"x"}]`
		}
		e.exec(`INSERT INTO inventory.reconcile_runs (tenant_id, ran_at, ok, checked, mismatches) VALUES ($1, $2, $3, 5, $4::jsonb)`,
			e.tenant, at, *stockOK, mism)
	}
	if codOK != nil {
		findings := 0
		if !*codOK {
			findings = 2
		}
		e.exec(`INSERT INTO cash.reconcile_runs (tenant_id, ran_at, ok, findings) VALUES ($1, $2, $3, $4)`,
			e.tenant, at, *codOK, findings)
	}
}

func bptr(b bool) *bool { return &b }

func (e *watchEnv) deps() reporting.WatchDeps {
	return reporting.WatchDeps{DB: e.s.App, Queue: queue.NewQueue()}
}

func (e *watchEnv) do(fn func(tx pgx.Tx) error) error {
	return tenancy.WithTenant(e.t.Context(), e.s.App, e.tenant, fn) //nolint:wrapcheck // test
}

func (e *watchEnv) record(i int) (d reporting.WatchDay) {
	e.t.Helper()
	day, start := vnDay(i)
	now := start.AddDate(0, 0, 1).Add(8 * time.Hour)
	if err := e.do(func(tx pgx.Tx) (err error) {
		d, err = reporting.RecordWatchDay(e.t.Context(), tx, e.deps(), e.tenant, day, now)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatalf("RecordWatchDay %s: %v", day, err)
	}
	return d
}

// at là một thời điểm nằm trong ngày thứ i (giờ VN, 10:00).
func at(i int) time.Time { _, s := vnDay(i); return s.Add(10 * time.Hour) }

func (e *watchEnv) get(now time.Time) (w reporting.Watch) {
	e.t.Helper()
	if err := e.do(func(tx pgx.Tx) (err error) {
		w, err = reporting.GetWatch(e.t.Context(), tx, now)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatalf("GetWatch: %v", err)
	}
	return w
}

func (e *watchEnv) closeBy(actor uuid.UUID, now time.Time) (w reporting.Watch, err error) {
	err = e.do(func(tx pgx.Tx) (err error) {
		w, err = reporting.CloseWatch(e.t.Context(), tx, actor, now)
		return err //nolint:wrapcheck // test
	})
	return w, err
}

func TestWatchSixteenDays(t *testing.T) {
	t.Parallel()
	e := newWatchEnv(t)
	e.liveCompleted()
	for i := 1; i <= 16; i++ {
		e.seedRecon(i, bptr(i != 9), bptr(true)) // ngày 9: tồn lệch
		d := e.record(i)
		if d.Green != (i != 9) {
			t.Fatalf("ngày %d: green = %v", i, d.Green)
		}
	}
	// Ngày 14 (còn 8–14 có ngày 9) chưa đủ; ngày 16 (10–16) đủ.
	w14 := e.get(at(15))
	if w14.DaysSinceOpen != 14 || w14.ExitReady || w14.ConsecutiveGreen != 5 {
		t.Errorf("ngày 14: since=%d ready=%v green=%d, muốn 14 false 5", w14.DaysSinceOpen, w14.ExitReady, w14.ConsecutiveGreen)
	}
	w16 := e.get(at(17))
	if w16.DaysSinceOpen != 16 || !w16.ExitReady || w16.ConsecutiveGreen != 7 || w16.RunID == nil || *w16.RunID != e.runID {
		t.Errorf("ngày 16: %+v", w16)
	}
	if len(w16.Days) != 16 || w16.Days[8].Green || w16.Days[8].StockOK == nil || *w16.Days[8].StockOK {
		t.Errorf("các ngày: %+v", w16.Days)
	}
	// Đóng: chưa đủ → exit_not_met; người khác → not_decider (kiểm trước); đủ → xong; đóng lần hai → run_closed.
	if _, err := e.closeBy(e.decider, at(15)); !errors.Is(err, reporting.ErrExitNotMet) {
		t.Errorf("đóng khi chưa đủ: %v", err)
	}
	if _, err := e.closeBy(e.other, at(17)); !errors.Is(err, reporting.ErrNotDecider) {
		t.Errorf("người khác đóng: %v", err)
	}
	w, err := e.closeBy(e.decider, at(17))
	if err != nil || w.ClosedAt == nil {
		t.Fatalf("đóng khi đủ: %v %+v", err, w)
	}
	if _, err := e.closeBy(e.decider, at(17)); !errors.Is(err, reporting.ErrRunClosed) {
		t.Errorf("đóng lần hai: %v", err)
	}
	if got := e.get(at(18)); got.ClosedAt == nil {
		t.Errorf("GetWatch sau đóng thiếu closedAt")
	}
}

func TestWatchNoLiveRun(t *testing.T) {
	t.Parallel()
	e := newWatchEnv(t)
	if w := e.get(at(3)); w.RunID != nil || w.ExitReady || w.DaysSinceOpen != 0 || w.Days == nil || len(w.Days) != 0 {
		t.Errorf("chưa mở bán: %+v", w)
	}
	if _, err := e.closeBy(e.decider, at(3)); !errors.Is(err, reporting.ErrRunNotFound) {
		t.Errorf("đóng khi chưa mở bán: %v", err)
	}
	err := e.do(func(tx pgx.Tx) error {
		_, err := reporting.RecordWatchDay(e.t.Context(), tx, e.deps(), e.tenant, "2026-12-03", at(4))
		return err //nolint:wrapcheck // test
	})
	if !errors.Is(err, reporting.ErrRunNotFound) {
		t.Errorf("ghi ngày khi chưa mở bán: %v", err)
	}
}

func TestWatchInDoubtOverDay(t *testing.T) {
	t.Parallel()
	e := newWatchEnv(t)
	e.liveCompleted()
	_, s3 := vnDay(3)
	// việc in_doubt của shop từ 12:00 ngày 3, còn mở; việc của shop khác không tính.
	other := e.s.Tenant(t, "watch-other-"+uuid.NewString())
	for _, tn := range []uuid.UUID{e.tenant, other} {
		e.exec(`INSERT INTO platform.jobs (tenant_id, kind, mode, dedupe_key, on_lease_expired, max_attempts, status, finished_at)
			VALUES ($1, 'x.cmd', 'command', $2, 'in_doubt', 8, 'in_doubt', $3)`, tn, uuid.NewString(), s3.Add(12*time.Hour))
	}
	for i := 1; i <= 4; i++ {
		e.seedRecon(i, bptr(true), bptr(true))
	}
	if d := e.record(3); d.InDoubtOver24h != 0 || !d.Green {
		t.Errorf("ngày 3 (chưa đủ 24 giờ): %+v", d)
	}
	if d := e.record(4); d.InDoubtOver24h != 1 || d.Green {
		t.Errorf("ngày 4 (in_doubt từ ngày 3 còn mở): %+v", d)
	}
}

func TestWatchMissingCodIsNotGreen(t *testing.T) {
	t.Parallel()
	e := newWatchEnv(t)
	e.liveCompleted()
	e.seedRecon(2, bptr(true), nil)
	d := e.record(2)
	if d.CodOK != nil || d.StockOK == nil || !*d.StockOK || d.Green {
		t.Errorf("thiếu COD: %+v", d)
	}
	e.seedRecon(3, nil, bptr(true))
	if d := e.record(3); d.StockOK != nil || d.Green {
		t.Errorf("thiếu tồn: %+v", d)
	}
	e.seedRecon(4, bptr(true), bptr(false)) // COD có phát hiện lệch
	if d := e.record(4); d.CodOK == nil || *d.CodOK || d.Green {
		t.Errorf("COD lệch: %+v", d)
	}
}

func TestWatchCountsOfDay(t *testing.T) {
	t.Parallel()
	e := newWatchEnv(t)
	e.liveCompleted()
	_, s2 := vnDay(2)
	e.seedRecon(2, bptr(true), bptr(true))
	page := e.s.ChannelAccount(t, e.tenant, "facebook", "p-"+uuid.NewString(), "Page")
	e.exec(`INSERT INTO conversation.delivery_audits (tenant_id, channel_account_id, window_start, window_end, status, checked, missing, finished_at)
		VALUES ($1, $2, $3, $4, 'done', 10, 3, $4), ($1, $2, $5, $6, 'pending', 0, 0, NULL)`,
		e.tenant, page, s2.Add(time.Hour), s2.Add(2*time.Hour), s2.Add(3*time.Hour), s2.Add(4*time.Hour))
	e.exec(`INSERT INTO fulfillment.unmatched_carrier_events (tenant_id, carrier_key, tracking_code, first_seen_at, last_seen_at, event_count)
		VALUES ($1, 'ghn', 'A1', $2, $2, 1), ($1, 'ghn', 'A2', $2, $3, 4), ($1, 'ghn', 'A3', $4, $4, 1)`,
		e.tenant, s2.Add(time.Hour), s2.Add(5*time.Hour), s2.AddDate(0, 0, -1))
	d := e.record(2)
	if d.MsgMissing != 3 || d.UnmatchedCarrierEvents != 2 {
		t.Errorf("tin thiếu / sự kiện hãng: %+v", d)
	}
	if d.LegacyReturns != 0 || d.AdjustmentsSinceOpening != 0 || d.Orders != 0 || d.InboxP95Ms != nil {
		t.Errorf("ngày rỗng phải ra 0 và p95 vắng: %+v", d)
	}
}

func TestWatchRecomputeSameDay(t *testing.T) {
	t.Parallel()
	e := newWatchEnv(t)
	e.liveCompleted()
	e.seedRecon(5, bptr(true), bptr(true))
	day, _ := vnDay(5)
	first := e.record(5)
	e.seedRecon(5, bptr(false), bptr(true)) // lần đối chiếu muộn hơn trong ngày: lệch
	second := e.record(5)
	if !first.Green || second.Green {
		t.Errorf("lần hai phải ra số mới nhất: %+v %+v", first, second)
	}
	if n := e.s.CountIn(t, e.tenant, `SELECT count(*) FROM reporting.watch_days WHERE day = $1::date`, day); n != 1 {
		t.Errorf("số dòng watch_days = %d, muốn 1", n)
	}
	if n := e.s.Count(t, `SELECT count(*) FROM platform.jobs WHERE kind = $1 AND dedupe_key = $2 AND tenant_id = $3`,
		reporting.WatchAlertKindName, "watch:"+day, e.tenant); n != 1 {
		t.Errorf("số cảnh báo watch:%s = %d, muốn 1", day, n)
	}
}

func TestWatchAlertPayloadHasNoCustomerData(t *testing.T) {
	t.Parallel()
	e := newWatchEnv(t)
	e.liveCompleted()
	e.seedRecon(2, bptr(false), nil)
	e.record(2)
	var raw []byte
	e.s.Exec(t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT payload FROM platform.jobs WHERE kind = $1 AND tenant_id = $2`,
			reporting.WatchAlertKindName, e.tenant).Scan(&raw)
	})
	var p map[string]any
	if err := json.Unmarshal(raw, &p); err != nil {
		t.Fatalf("payload: %v", err)
	}
	for k := range p {
		switch k {
		case "day", "green", "failed", "inDoubtOver24h", "deadOpen", "urgentAlerts", "msgMissing", "orders":
		default:
			t.Errorf("payload có trường lạ %q", k)
		}
	}
	text := reporting.WatchAlertText(reporting.WatchAlertPayload{Day: "2026-12-03", Failed: []string{"stock_ok", "cod_ok"}, InDoubtOver24h: 1})
	for _, want := range []string{"2026-12-03", "ĐỎ"} {
		if !strings.Contains(text, want) {
			t.Errorf("văn bản cảnh báo %q thiếu %q", text, want)
		}
	}
	green := reporting.WatchAlertText(reporting.WatchAlertPayload{Day: "2026-12-04", Green: true})
	if !strings.Contains(green, "XANH") {
		t.Errorf("văn bản ngày xanh: %q", green)
	}
}

func TestWatchCloseConcurrent(t *testing.T) {
	t.Parallel()
	e := newWatchEnv(t)
	e.liveCompleted()
	for i := 1; i <= 14; i++ {
		e.seedRecon(i, bptr(true), bptr(true))
		e.record(i)
	}
	var ok, closed atomic.Int32
	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() {
			_, err := e.closeBy(e.decider, at(15))
			switch {
			case err == nil:
				ok.Add(1)
			case errors.Is(err, reporting.ErrRunClosed):
				closed.Add(1)
			default:
				t.Errorf("đóng đồng thời: %v", err)
			}
		})
	}
	wg.Wait()
	if ok.Load() != 1 || closed.Load() != 7 {
		t.Errorf("thành công %d, run_closed %d; muốn 1 và 7", ok.Load(), closed.Load())
	}
}

func TestWatchDaysDue(t *testing.T) {
	t.Parallel()
	have := map[string]bool{"2026-12-02": true}
	// 04/12 07:29 VN: ngày 03/12 chưa tới hạn (hạn 07:30 sáng hôm sau); 01 không tính (ngày mở bán), 02 đã có.
	now := time.Date(2026, 12, 4, 7, 29, 0, 0, reporting.VN)
	if got := reporting.WatchDaysDue(watchOpenAt(), now, have, 5); len(got) != 0 {
		t.Errorf("trước 07:30: %v", got)
	}
	now = time.Date(2026, 12, 4, 7, 30, 0, 0, reporting.VN)
	got := reporting.WatchDaysDue(watchOpenAt(), now, have, 5)
	if len(got) != 1 || got[0] != "2026-12-03" {
		t.Errorf("07:30: %v", got)
	}
	// nhiều ngày thiếu: tăng dần, cắt theo trần.
	now = time.Date(2026, 12, 12, 8, 0, 0, 0, reporting.VN)
	got = reporting.WatchDaysDue(watchOpenAt(), now, have, 3)
	if len(got) != 3 || got[0] != "2026-12-03" || got[2] != "2026-12-05" {
		t.Errorf("bù ngày thiếu: %v", got)
	}
}

func TestWatchHandler(t *testing.T) {
	t.Parallel()
	e := newWatchEnv(t)
	h := reporting.NewWatchHandler(reporting.Deps{DB: e.s.App, Queue: queue.NewQueue(), Now: func() time.Time { return time.Date(2026, 12, 4, 8, 0, 0, 0, reporting.VN) }})
	run := func() (out []byte) {
		e.t.Helper()
		if err := e.do(func(tx pgx.Tx) (err error) {
			out, err = h.Handle(context.Background(), queue.Job{ID: uuid.New(), TenantID: &e.tenant, Kind: reporting.WatchKindName}, tx)
			return err //nolint:wrapcheck // test
		}); err != nil {
			e.t.Fatalf("Handle: %v", err)
		}
		return out
	}
	run() // chưa mở bán: không làm gì
	if n := e.s.CountIn(t, e.tenant, `SELECT count(*) FROM reporting.watch_days`); n != 0 {
		t.Fatalf("chưa mở bán mà có %d dòng", n)
	}
	e.liveCompleted()
	for i := 1; i <= 3; i++ {
		e.seedRecon(i, bptr(true), bptr(true))
	}
	run() // 04/12 08:00: ngày 02, 03 tới hạn (01 là ngày mở bán)
	if n := e.s.CountIn(t, e.tenant, `SELECT count(*) FROM reporting.watch_days`); n != 2 {
		t.Fatalf("sau lượt 1 có %d dòng, muốn 2", n)
	}
	run() // chạy lại: không tính lại, không thêm cảnh báo
	if n := e.s.CountIn(t, e.tenant, `SELECT count(*) FROM reporting.watch_days`); n != 2 {
		t.Errorf("chạy lại có %d dòng, muốn 2", n)
	}
	e.exec(`UPDATE reporting.launch_runs SET watch_closed_at = now(), watch_closed_by = decider_user_id`)
	h2 := reporting.NewWatchHandler(reporting.Deps{DB: e.s.App, Queue: queue.NewQueue(), Now: func() time.Time { return time.Date(2026, 12, 20, 8, 0, 0, 0, reporting.VN) }})
	if err := e.do(func(tx pgx.Tx) error {
		_, err := h2.Handle(context.Background(), queue.Job{ID: uuid.New(), TenantID: &e.tenant, Kind: reporting.WatchKindName}, tx)
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatalf("Handle sau đóng: %v", err)
	}
	if n := e.s.CountIn(t, e.tenant, `SELECT count(*) FROM reporting.watch_days`); n != 2 {
		t.Errorf("sau khi đóng theo dõi lịch vẫn ghi: %d dòng", n)
	}
}
