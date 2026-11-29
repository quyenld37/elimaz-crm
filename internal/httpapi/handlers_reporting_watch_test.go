package httpapi

import (
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Theo dõi sát 14 ngày qua HTTP (Task 271): quyền, người quyết, mã lỗi, chống trùng, audit.

const watchPath = "/api/v1/reports/watch"

func (a *launchAPI) liveRun(openedDaysAgo int, greenDays int) {
	a.t.Helper()
	opened := time.Now().UTC().AddDate(0, 0, -openedDaysAgo)
	run := uuid.New()
	a.staff.Exec(a.t, a.tenant, func(tx pgx.Tx) error {
		if _, err := tx.Exec(a.t.Context(), `INSERT INTO reporting.launch_runs (id, tenant_id, mode, status, planned_start_at,
			planned_window_minutes, decider_user_id, started_at, finished_at, point_of_no_return_at, created_by)
			VALUES ($1, $2, 'live', 'completed', $3, 240, $4, $3, $3, $3, $4)`, run, a.tenant, opened, a.decider); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err := tx.Exec(a.t.Context(), `INSERT INTO reporting.watch_days (tenant_id, day, computed_at, stock_ok, cod_ok,
			in_doubt_over_24h, dead_open, urgent_alerts, msg_missing, unmatched_carrier_events, legacy_returns,
			adjustments_since_opening, orders, green)
			SELECT $1, (($2::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::date + g), now(), true, true, 0, 0, 0, 0, 0, 0, 0, 1, true
			FROM generate_series(1, $3::int) AS g`, a.tenant, opened, greenDays)
		return err //nolint:wrapcheck // test
	})
}

func TestWatchAPI_NoRun(t *testing.T) {
	t.Parallel()
	a := newLaunchAPI(t)
	rec := a.do(http.MethodGet, watchPath, "xem@elimaz.test", "", "")
	got := decodeJSON(t, rec)
	if days, ok := got["days"].([]any); rec.Code != http.StatusOK || !ok || len(days) != 0 || got["exitReady"] != false || got["runId"] != nil {
		t.Errorf("chưa mở bán: %d %s", rec.Code, rec.Body.String())
	}
	expect(t, "chưa mở bán", a.do(http.MethodPost, watchPath+"/close", "quyet@elimaz.test", "w0", `{}`), http.StatusNotFound, "run_not_found")
	expect(t, "không có quyền đọc", a.do(http.MethodGet, watchPath, "nguoila@elimaz.test", "", ""), http.StatusForbidden, "forbidden")
}

func TestWatchAPI_Close(t *testing.T) {
	t.Parallel()
	a := newLaunchAPI(t)
	a.liveRun(9, 8) // 9 ngày sau mở bán: chưa đủ 14
	expect(t, "chưa đủ", a.do(http.MethodPost, watchPath+"/close", "quyet@elimaz.test", "w1", `{}`), http.StatusConflict, "exit_not_met")
	expect(t, "người khác (có quyền decide)", a.do(http.MethodPost, watchPath+"/close", "khac@elimaz.test", "w2", `{}`), http.StatusForbidden, "not_decider")
	expect(t, "không có quyền decide", a.do(http.MethodPost, watchPath+"/close", "chay@elimaz.test", "w3", `{}`), http.StatusForbidden, "forbidden")
	if rec := a.do(http.MethodGet, watchPath, "xem@elimaz.test", "", ""); rec.Code != http.StatusOK || decodeJSON(t, rec)["exitReady"] != false {
		t.Errorf("đọc khi chưa đủ: %d %s", rec.Code, rec.Body.String())
	}
}

func TestWatchAPI_CloseReady(t *testing.T) {
	t.Parallel()
	a := newLaunchAPI(t)
	a.liveRun(20, 19) // 20 ngày sau mở bán, mọi ngày xanh
	rec := a.do(http.MethodPost, watchPath+"/close", "quyet@elimaz.test", "w4", `{"note":"ổn"}`)
	got := decodeJSON(t, rec)
	if rec.Code != http.StatusOK || got["exitReady"] != true || got["closedAt"] == nil || got["consecutiveGreen"].(float64) < 7 {
		t.Fatalf("đóng khi đủ: %d %s", rec.Code, rec.Body.String())
	}
	if again := a.do(http.MethodPost, watchPath+"/close", "quyet@elimaz.test", "w4", `{"note":"ổn"}`); again.Code != http.StatusOK || again.Body.String() != rec.Body.String() {
		t.Errorf("gửi lại cùng khóa phải phát lại: %d", again.Code)
	}
	expect(t, "đóng lần hai khác khóa", a.do(http.MethodPost, watchPath+"/close", "quyet@elimaz.test", "w5", `{}`), http.StatusConflict, "run_closed")
	n := a.staff.CountIn(t, a.tenant, `SELECT count(*) FROM identity.audit_logs WHERE entity_type = 'launch_run' AND action = 'reporting.watch.close'`)
	if n != 1 {
		t.Errorf("dòng audit đóng theo dõi = %d, muốn 1", n)
	}
	if after := a.do(http.MethodGet, watchPath, "xem@elimaz.test", "", ""); decodeJSON(t, after)["closedAt"] == nil {
		t.Errorf("GetWatch sau đóng thiếu closedAt: %s", after.Body.String())
	}
}
