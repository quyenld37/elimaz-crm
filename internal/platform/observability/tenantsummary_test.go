package observability_test

import (
	"testing"
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/platform/observability"
)

// TenantOpsSummary (Task 271): số liệu vận hành của MỘT shop trong một ngày; cảnh báo gấp là toàn hệ thống.
func TestTenantOpsSummary(t *testing.T) {
	t.Parallel()
	app, owner := openOwner(t)
	a, b := uuid.New(), uuid.New()
	for _, id := range []uuid.UUID{a, b} {
		exec(t, owner, "INSERT INTO platform.tenants (id, name) VALUES ($1, $2)", id, id.String())
	}
	from := time.Date(2026, 12, 3, 0, 0, 0, 0, time.FixedZone("ICT", 7*3600))
	to := from.AddDate(0, 0, 1)
	job := func(tenant uuid.UUID, status string, created, finished time.Time) {
		t.Helper()
		exec(t, owner, `INSERT INTO platform.jobs (tenant_id, kind, mode, dedupe_key, on_lease_expired, max_attempts, status, created_at, finished_at)
			VALUES ($1, 'x.cmd', 'command', $2, 'in_doubt', 8, $3, $4, $5)`, tenant, uuid.NewString(), status, created, finished)
	}
	// shop a: in_doubt đúng 24 giờ trước cuối ngày (tính), 1 giây sau (không), đã xong (không); dead tạo trong ngày (tính),
	// dead tạo sau ngày (không).
	job(a, "in_doubt", from.Add(-time.Hour), to.Add(-24*time.Hour))
	job(a, "in_doubt", from.Add(-time.Hour), to.Add(-24*time.Hour+time.Second))
	job(a, "done", from.Add(-time.Hour), to.Add(-30*time.Hour))
	job(a, "dead", from.Add(time.Hour), to.Add(-time.Hour))
	job(a, "dead", to.Add(time.Hour), to.Add(2*time.Hour))
	job(b, "in_doubt", from.Add(-time.Hour), from.Add(-48*time.Hour)) // shop khác
	// cảnh báo: gấp trong ngày (2, kể cả của hệ thống), gấp ngoài ngày, thường trong ngày.
	for _, al := range []struct {
		sev string
		at  time.Time
	}{{"urgent", from.Add(time.Hour)}, {"urgent", to.Add(-time.Second)}, {"urgent", to}, {"normal", from.Add(time.Hour)}} {
		exec(t, owner, `INSERT INTO platform.alert_events (key, severity, text, sent_at) VALUES ($1, $2, 't', $3)`, uuid.NewString(), al.sev, al.at)
	}
	got, err := observability.TenantOpsSummary(t.Context(), app, a, from, to)
	if err != nil {
		t.Fatalf("TenantOpsSummary: %v", err)
	}
	if got != (observability.OpsSummary{InDoubtOver24h: 1, DeadOpen: 1, UrgentAlerts: 2}) {
		t.Errorf("shop a = %+v, muốn {1 1 2}", got)
	}
	empty, err := observability.TenantOpsSummary(t.Context(), app, uuid.New(), from, to)
	if err != nil || empty.InDoubtOver24h != 0 || empty.DeadOpen != 0 || empty.UrgentAlerts != 2 {
		t.Errorf("shop trống = %+v, %v; muốn {0 0 2}", empty, err)
	}
}
