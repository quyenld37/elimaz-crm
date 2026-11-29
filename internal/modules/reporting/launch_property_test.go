package reporting_test

import (
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/modules/reporting"
)

// Quy luật (Task 270): chuỗi thao tác ngẫu nhiên trên một lượt không bao giờ cho mở bán khi mốc A hoặc B chưa có lần
// đánh giá đạt mới nhất trong 30 phút qua, bước 1–6 chưa xong, hay lượt chưa chạy; và mở bán luôn được khi đủ điều kiện.
// Mô hình độc lập (launchModel) tính điều kiện từ chính các thao tác đã làm. Chế độ drill (một shop dùng lại cho mọi
// lượt); point_of_no_return_at của live do CHECK launch_runs_live_no_return_check và TestLaunchLiveOnce khóa.

type seenCheck struct {
	set, passed bool
	at          time.Time
}

// launchModel là điều kiện mở bán theo các thao tác đã làm trong một lượt.
type launchModel struct {
	e                *launchEnv
	run              reporting.LaunchRun
	t0, clock        time.Time
	a, b             seenCheck
	started, stepsOK bool
	done             bool
}

func (m *launchModel) start(rt *rapid.T) {
	if m.started {
		return
	}
	if _, err := m.e.start(m.run.ID, 1, m.t0.Add(-time.Hour)); err != nil {
		rt.Fatalf("start: %v", err)
	}
	m.started = true
}

func (m *launchModel) steps() {
	if !m.started {
		return
	}
	m.e.exec(`UPDATE reporting.launch_steps SET status = 'done', started_at = coalesce(started_at, $2::timestamptz),
		finished_at = $2::timestamptz WHERE run_id = $1 AND step_no <= 6`, m.run.ID, m.t0)
	m.stepsOK = true
}

func (m *launchModel) evalA(rt *rapid.T) {
	c := m.e.eval(m.run.ID, reporting.CheckA, m.clock)
	m.a = seenCheck{true, c.Passed, m.clock}
	if c.Passed != m.e.opening.Load() {
		rt.Fatalf("mốc A = %v, CheckOpening = %v", c.Passed, m.e.opening.Load())
	}
}

func (m *launchModel) evalB(rt *rapid.T) {
	c := m.e.eval(m.run.ID, reporting.CheckB, m.clock)
	m.b = seenCheck{true, c.Passed, m.clock}
	if c.Passed != m.started {
		rt.Fatalf("mốc B = %v, lượt đã bắt đầu = %v", c.Passed, m.started)
	}
}

// want là lỗi mong đợi khi mở bán lúc này (nil: được).
func (m *launchModel) want() error {
	fresh := func(s seenCheck) bool { return m.clock.Sub(s.at) <= 30*time.Minute }
	switch {
	case !m.started || !m.stepsOK:
		return reporting.ErrStepOutOfOrder
	case !m.a.set || !m.a.passed || !m.b.set || !m.b.passed:
		return reporting.ErrCheckpointNotPassed
	case !fresh(m.a) || !fresh(m.b):
		return reporting.ErrCheckpointStale
	}
	return nil
}

func (m *launchModel) open(rt *rapid.T) {
	_, err := m.e.openSales(m.run.ID, m.e.decider, m.clock)
	want := m.want()
	if (want == nil) != (err == nil) || (want != nil && !errors.Is(err, want)) {
		rt.Fatalf("mở bán lúc %v (%+v): lỗi %v, mong %v", m.clock, *m, err, want)
	}
	m.done = want == nil
}

func (m *launchModel) apply(rt *rapid.T, op string) {
	switch op {
	case "start":
		m.start(rt)
	case "steps":
		m.steps()
	case "evalA":
		m.evalA(rt)
	case "evalB":
		m.evalB(rt)
	case "flip":
		m.e.opening.Store(!m.e.opening.Load())
	case "advance":
		m.clock = m.clock.Add(time.Duration(rapid.IntRange(0, 50).Draw(rt, "phút")) * time.Minute)
	case "open":
		m.open(rt)
	}
}

func TestLaunchProperty_NoOpenSalesWithoutFreshPassedCheckpoints(t *testing.T) {
	t.Parallel()
	e := newLaunchEnv(t)
	t0 := time.Now().UTC()
	e.seed.Warehouse("Kho P")
	e.smoke(t0)
	e.postOpening(uuid.Nil, 7)
	ops := rapid.SampledFrom([]string{"start", "steps", "evalA", "evalB", "flip", "advance", "open"})
	rapid.Check(t, func(rt *rapid.T) {
		r, err := e.create("drill", 240, t0)
		if err != nil {
			rt.Fatalf("tạo lượt: %v", err)
		}
		m := &launchModel{e: e, run: r, t0: t0, clock: t0.Add(time.Minute)}
		for range rapid.IntRange(1, 14).Draw(rt, "số thao tác") {
			m.apply(rt, ops.Draw(rt, "thao tác"))
			if m.done {
				break
			}
		}
		if !m.done {
			if err := e.do(func(tx pgx.Tx) error {
				_, err := reporting.DecideLaunchRun(rt.Context(), tx, r.ID, e.decider, reporting.DecisionStop, "kết thúc lượt thử", m.clock)
				return err //nolint:wrapcheck // test
			}); err != nil {
				rt.Fatalf("dừng lượt: %v", err)
			}
		}
		e.opening.Store(true)
	})
}
