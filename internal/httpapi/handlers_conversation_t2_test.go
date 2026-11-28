package httpapi

import (
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/conversation/convtest"
)

const (
	t2Reader  = "t2.reader@elimaz.test"
	t2Manager = "t2.manager@elimaz.test"
	t2Other   = "t2.other@elimaz.test"
)

// Báo cáo T2 qua API (Task 266): người có conversation.t2.read trên Page đọc được; chỉ có conversation.read → 403;
// quyền ở Page khác → 404 như Page không có; from sau to → 400 bad_date; quá 31 ngày → 400 range_too_long; ngày có đủ 24
// khung done, chỉ số tin tới màn tốt → pass, ngày không có khung → không đạt; Pass7Days sai khi chưa đủ 7 ngày đạt.
func TestGetT2ReportAPI(t *testing.T) {
	t.Parallel()
	e := newAssignAPIEnv(t)
	convtest.Staff(t, e.staff, e.tenant, e.page1, t2Reader, "conversation.t2.read")
	convtest.Staff(t, e.staff, e.tenant, uuid.Nil, t2Manager, "conversation.t2.read")
	convtest.Staff(t, e.staff, e.tenant, e.page2, t2Other, "conversation.t2.read")
	path := "/api/v1/channels/" + e.page1.String() + "/t2-report"
	ict := time.FixedZone("ICT", 7*3600)
	d1 := time.Date(2026, 11, 2, 0, 0, 0, 0, ict)
	for h := range 24 {
		ws := d1.Add(time.Duration(h) * time.Hour)
		e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
			_, err := tx.Exec(t.Context(), `INSERT INTO conversation.delivery_audits
				(tenant_id, channel_account_id, window_start, window_end, status, checked, missing, finished_at)
				VALUES ($1, $2, $3, $4, 'done', 3, 0, $4)`, e.tenant, e.page1, ws.UTC(), ws.Add(time.Hour).UTC())
			return err //nolint:wrapcheck // test
		})
	}
	hist := make([]int32, 10)
	hist[2] = 30
	if _, err := e.staff.Owner.Pool.Exec(t.Context(), `INSERT INTO platform.metrics_minute (bucket, process, name, label, count, sum, max, hist)
		VALUES ($1, 'w', 'webhook_to_signal_ms', 'facebook', 30, 0, 0, $2)`, d1.Add(10*time.Hour).UTC(), hist); err != nil {
		t.Fatal(err)
	}

	code, r := e.do(http.MethodGet, path+"?from=2026-11-01&to=2026-11-03", t2Reader, "", "")
	days, _ := r["days"].([]any)
	if code != http.StatusOK || len(days) != 3 || r["pass7Days"] != false {
		t.Fatalf("báo cáo: %d %v", code, r)
	}
	d2, _ := days[1].(map[string]any)
	if d2["day"] != "2026-11-02" || d2["pass"] != true || d2["auditsDone"] != float64(24) || d2["checked"] != float64(72) ||
		d2["p95Ms"] != float64(200) || d2["readOnlyAllDay"] != true || d2["blockedSends"] != float64(0) {
		t.Errorf("ngày 2/11 = %v", d2)
	}
	if d3, _ := days[2].(map[string]any); d3["pass"] != false || d3["auditsDone"] != float64(0) {
		t.Errorf("ngày 3/11 (không có khung) = %v", d3)
	}
	if code, _ := e.do(http.MethodGet, "/api/v1/channels/"+e.page1.String()+"/t2-report?from=2026-11-01&to=2026-11-03", t2Manager, "", ""); code != http.StatusOK {
		t.Errorf("quyền toàn shop: %d", code)
	}
	expect(t, "chỉ có conversation.read", serveAs(e.srv, e.keys, http.MethodGet, path+"?from=2026-11-01&to=2026-11-03", cvAn, "", ""),
		http.StatusForbidden, "forbidden")
	expect(t, "quyền ở Page khác", serveAs(e.srv, e.keys, http.MethodGet, path+"?from=2026-11-01&to=2026-11-03", t2Other, "", ""),
		http.StatusNotFound, "not_found")
	expect(t, "Page không có", serveAs(e.srv, e.keys, http.MethodGet, "/api/v1/channels/"+uuid.NewString()+"/t2-report?from=2026-11-01&to=2026-11-03",
		t2Manager, "", ""), http.StatusNotFound, "not_found")
	expect(t, "from sau to", serveAs(e.srv, e.keys, http.MethodGet, path+"?from=2026-11-05&to=2026-11-03", t2Reader, "", ""),
		http.StatusBadRequest, "bad_date")
	expect(t, "32 ngày", serveAs(e.srv, e.keys, http.MethodGet, path+"?from=2026-10-01&to=2026-11-01", t2Reader, "", ""),
		http.StatusBadRequest, "range_too_long")
}
