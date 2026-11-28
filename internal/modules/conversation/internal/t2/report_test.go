package t2_test

import (
	"fmt"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/t2"
	"elimaz.com.vn/crm/internal/modules/identity"
)

func ict() *time.Location { return time.FixedZone("ICT", 7*3600) }

func day(n int) time.Time { return time.Date(2026, 11, n, 0, 0, 0, 0, ict()) }

// seedDay dựng một ngày giờ Việt Nam n: `windows` khung done (mỗi khung checked 5, missing missingPer), p95 theo bin.
func (e *env) seedDay(n, windows, missing int, bin int) {
	e.t.Helper()
	for h := range windows {
		ws := day(n).Add(time.Duration(h) * time.Hour)
		m := 0
		if h == 0 {
			m = missing
		}
		e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
			_, err := tx.Exec(e.t.Context(), `INSERT INTO conversation.delivery_audits
				(tenant_id, channel_account_id, window_start, window_end, status, checked, missing, finished_at)
				VALUES ($1, $2, $3, $4, 'done', 5, $5, $4)`, e.tenant, e.page, ws.UTC(), ws.Add(time.Hour).UTC(), m)
			return err //nolint:wrapcheck // test
		})
	}
	e.metric("webhook_to_signal_ms", "facebook", day(n).Add(10*time.Hour), bin, 20)
}

func (e *env) metric(name, label string, at time.Time, bin int, n int32) {
	e.t.Helper()
	h := make([]int32, 10)
	h[bin] = n
	if _, err := e.staff.Owner.Pool.Exec(e.t.Context(), `INSERT INTO platform.metrics_minute (bucket, process, name, label, count, sum, max, hist)
		VALUES ($1, 'worker@a', $2, $3, $4, 0, 0, $5)`, at.UTC(), name, label, int64(n), h); err != nil {
		e.t.Fatal(err)
	}
}

func (e *env) report(from, to time.Time) t2.ReportResult {
	e.t.Helper()
	var r t2.ReportResult
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		var err error
		r, err = t2.Report(e.t.Context(), tx, e.d.DB, e.page, from, to)
		return err //nolint:wrapcheck // test
	})
	return r
}

// 10 ngày 1–10/11: ngày 3 có missing 1 → ngày 3 không đạt; 7 ngày gần nhất (4–10) đều đạt → Pass7Days; thiếu một khung
// ở ngày 8 → ngày 8 không đạt và Pass7Days sai; báo cáo 8 ngày (1–8) có ngày 3 trong 7 ngày cuối → sai.
func TestReportPass7Days(t *testing.T) {
	e := newT2Env(t)
	for n := 1; n <= 10; n++ {
		missing := 0
		if n == 3 {
			missing = 1
		}
		e.seedDay(n, 24, missing, 2) // p95 ≤ 200 ms
	}
	r := e.report(day(1), day(10))
	if len(r.Days) != 10 {
		t.Fatalf("số ngày = %d", len(r.Days))
	}
	for i, d := range r.Days {
		want := i != 2
		if d.Pass != want || d.AuditsExpected != 24 || d.AuditsDone != 24 || !d.ReadOnlyAllDay {
			t.Errorf("ngày %s = %+v, muốn pass=%v", d.Day, d, want)
		}
	}
	if r.Days[2].Missing != 1 || r.Days[2].Checked != 24*5 || r.Days[0].P95Ms != 200 {
		t.Errorf("ngày 3 = %+v, ngày 1 p95 = %v", r.Days[2], r.Days[0].P95Ms)
	}
	if !r.Pass7Days {
		t.Error("ngày 4–10 đều đạt: Pass7Days phải đúng")
	}
	if r8 := e.report(day(1), day(8)); r8.Pass7Days {
		t.Error("báo cáo 1–8 có ngày 3 trong 7 ngày cuối: Pass7Days phải sai")
	}
	if r3 := e.report(day(4), day(9)); r3.Pass7Days {
		t.Error("chỉ 6 ngày: không đủ 7 ngày liền, Pass7Days phải sai")
	}
	e.execT(`DELETE FROM conversation.delivery_audits WHERE window_start = $1`, day(8).Add(5*time.Hour).UTC())
	r = e.report(day(1), day(10))
	if r.Days[7].Pass || r.Days[7].AuditsDone != 23 || r.Pass7Days {
		t.Errorf("thiếu 1 khung: ngày 8 = %+v, Pass7Days = %v", r.Days[7], r.Pass7Days)
	}
}

// Khung failed không tính done; p95 ≥ 2.000 ms → không đạt; ngày không có số liệu nào và không có tin → khung đủ vẫn đạt
// nhưng có tin mà không có số đo độ trễ → không đạt; ngày không có khung nào → 0 done, không đạt, không lỗi.
func TestReportDayRules(t *testing.T) {
	e := newT2Env(t)
	e.seedDay(1, 24, 0, 2)
	e.seedDay(2, 24, 0, 8) // p95 5000 ms
	e.seedDay(3, 24, 0, 2)
	e.execT(`UPDATE conversation.delivery_audits SET status = 'failed' WHERE window_start = $1`, day(3).Add(2*time.Hour).UTC())
	e.seedDay(4, 24, 0, 2)
	if _, err := e.staff.Owner.Pool.Exec(t.Context(), `DELETE FROM platform.metrics_minute WHERE bucket >= $1 AND bucket < $2`,
		day(4).UTC(), day(5).UTC()); err != nil {
		t.Fatal(err)
	}
	r := e.report(day(1), day(5)) // ngày 5: không có khung nào
	want := []struct {
		pass   bool
		done   int
		failed int
	}{{true, 24, 0}, {false, 24, 0}, {false, 23, 1}, {false, 24, 0}, {false, 0, 0}}
	for i, w := range want {
		d := r.Days[i]
		if d.Pass != w.pass || d.AuditsDone != w.done || d.AuditsFailed != w.failed {
			t.Errorf("ngày %d = %+v, muốn %+v", i+1, d, w)
		}
	}
	if r.Days[1].P95Ms != 5000 || r.Days[4].P95Ms != 0 || r.Days[4].Checked != 0 {
		t.Errorf("p95 ngày 2 = %v, ngày 5 = %+v", r.Days[1].P95Ms, r.Days[4])
	}
}

// ReadOnlyAllDay đọc lịch sử đổi chế độ (audit channel.send_mode_changed): bật gửi lúc 12:00 ngày 5 rồi về chỉ xem 18:00
// → ngày 5 không đạt, các ngày khác vẫn chỉ xem; Page đang enabled từ ngày 8, chưa từng đổi trước đó: ngày trước đó
// chỉ xem (đảo ngược từ trạng thái hiện tại), từ ngày 8 trở đi không.
func TestReportReadOnlyFromAudit(t *testing.T) {
	e := newT2Env(t)
	for n := 4; n <= 9; n++ {
		e.seedDay(n, 24, 0, 2)
	}
	audit := func(at time.Time) {
		e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
			return identity.RecordAudit(t.Context(), tx, identity.AuditEntry{
				TenantID: e.tenant, ActorType: "system",
				Action: "channel.send_mode_changed", EntityType: channel.EntityAccount, EntityID: e.page.String(), At: at.UTC(),
				Before: map[string]any{"send_mode": "x"}, After: map[string]any{"send_mode": "y"},
			})
		})
	}
	audit(day(5).Add(12 * time.Hour)) // read_only → enabled
	audit(day(5).Add(18 * time.Hour)) // enabled → read_only
	audit(day(8).Add(9 * time.Hour))  // read_only → enabled (hiện tại enabled)
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `UPDATE channel.channel_accounts SET send_mode = 'enabled' WHERE id = $1`, e.page)
		return err //nolint:wrapcheck // test
	})
	r := e.report(day(4), day(9))
	ro := []bool{true, false, true, true, false, false}
	for i, w := range ro {
		if r.Days[i].ReadOnlyAllDay != w || r.Days[i].Pass != w {
			t.Errorf("ngày %d: readOnlyAllDay = %v pass = %v, muốn %v", 4+i, r.Days[i].ReadOnlyAllDay, r.Days[i].Pass, w)
		}
	}
}

// BlockedSends = tổng counter send_blocked_read_only của đúng Page trong ngày giờ Việt Nam.
func TestReportBlockedSends(t *testing.T) {
	e := newT2Env(t)
	e.seedDay(1, 24, 0, 2)
	e.metric(t2.MetricBlockedSends, e.page.String(), day(1).Add(3*time.Hour), 0, 3)
	e.metric(t2.MetricBlockedSends, "page-khac", day(1).Add(3*time.Hour), 0, 9)
	e.metric(t2.MetricBlockedSends, e.page.String(), day(2).Add(time.Hour), 0, 1)
	r := e.report(day(1), day(2))
	if r.Days[0].BlockedSends != 3 || r.Days[1].BlockedSends != 1 {
		t.Errorf("BlockedSends = %d, %d; muốn 3, 1", r.Days[0].BlockedSends, r.Days[1].BlockedSends)
	}
}

// Khoảng sai: from sau to → ErrBadRange; quá 31 ngày → ErrRangeTooLong.
func TestReportRange(t *testing.T) {
	e := newT2Env(t)
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		if _, err := t2.Report(t.Context(), tx, e.d.DB, e.page, day(5), day(4)); err == nil {
			t.Error("from sau to: muốn lỗi")
		}
		if _, err := t2.Report(t.Context(), tx, e.d.DB, e.page, day(1), day(1).AddDate(0, 0, 31)); err == nil {
			t.Error("32 ngày: muốn lỗi")
		}
		if _, err := t2.Report(t.Context(), tx, e.d.DB, e.page, day(1), day(1).AddDate(0, 0, 30)); err != nil {
			t.Errorf("31 ngày: %v", err)
		}
		return nil
	})
	_ = fmt.Sprint
}

// execT chạy một câu ghi trong ngữ cảnh tenant A (RLS áp cả cho chủ bảng).
func (e *env) execT(q string, args ...any) {
	e.t.Helper()
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(e.t.Context(), q, args...)
		return err //nolint:wrapcheck // test
	})
}
