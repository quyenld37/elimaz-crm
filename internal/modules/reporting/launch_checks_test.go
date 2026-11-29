package reporting_test

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/reporting"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// Kiểm tự động của bước 4 (hãng) và bước 5 (Inbox) khi bấm "xong" (Task 270).

// runStep dựng lượt tới lúc bước no đang chạy (các bước trước done), trả lượt và mốc bắt đầu.
func (e *launchEnv) runStep(no int) (reporting.LaunchRun, time.Time) {
	e.t.Helper()
	r := e.mustCreate("drill")
	at := time.Now().UTC().Add(-10 * time.Minute)
	e.ready(r, at)
	e.exec(`UPDATE reporting.launch_steps SET status = 'running', finished_at = NULL WHERE run_id = $1 AND step_no = $2`, r.ID, no)
	return r, at
}

func TestLaunchStep4CarrierWebhooks(t *testing.T) {
	t.Parallel()
	e := newLaunchEnv(t)
	r, at := e.runStep(4)
	now := time.Now().UTC()
	got, err := e.finish(r.ID, 4, "done", now)
	if err != nil || got.Steps[3].Status != reporting.StepFailed || got.Steps[3].Result["accounts"] != float64(0) {
		t.Fatalf("không có tài khoản hãng api: %v %+v", err, got.Steps[3])
	}
	id := e.seed.Order(reportseed.OrderSpec{
		Items:     []reportseed.Item{{Variant: e.seed.Variant(e.seed.Own(), "PC", "SKUC01"), Qty: 1, Price: 1000}},
		History:   []reportseed.Step{{To: "draft", At: at}, {To: "confirmed", At: at}},
		Shipments: []reportseed.ShipmentSpec{{CarrierKey: "ghn", Status: "awaiting_pickup", CreatedAt: at.Add(time.Minute)}},
	})
	e.exec("UPDATE fulfillment.carrier_accounts SET status = 'active', mode = 'api'")
	e.exec("UPDATE fulfillment.shipments SET created_at = $1 WHERE order_id = $2", at.Add(-time.Hour), id) // trước lượt
	for name, c := range map[string]struct{ ship, hook float64 }{"chưa có vận đơn trong lượt": {1, 1}} {
		e.exec(`UPDATE reporting.launch_steps SET status = 'running' WHERE run_id = $1 AND step_no = 4`, r.ID)
		got, err = e.finish(r.ID, 4, "done", now)
		if err != nil || got.Steps[3].Status != reporting.StepFailed || got.Steps[3].Result["withoutShipment"] != c.ship {
			t.Fatalf("%s: %v %+v", name, err, got.Steps[3])
		}
	}
	e.exec("UPDATE fulfillment.shipments SET created_at = $1 WHERE order_id = $2", at.Add(time.Minute), id)
	e.exec(`UPDATE reporting.launch_steps SET status = 'running' WHERE run_id = $1 AND step_no = 4`, r.ID)
	if got, err = e.finish(r.ID, 4, "done", now); err != nil || got.Steps[3].Result["withoutWebhook"] != float64(1) || got.Steps[3].Status != reporting.StepFailed {
		t.Fatalf("chưa có sự kiện webhook: %v %+v", err, got.Steps[3])
	}
	e.exec(`INSERT INTO fulfillment.shipment_events (tenant_id, shipment_id, event_key, raw_status, status, occurred_at, raw, source)
		SELECT tenant_id, id, 'k1', 'picked', 'shipping', now(), '{}', 'carrier_webhook'
		FROM fulfillment.shipments WHERE order_id = $1`, id)
	e.exec(`UPDATE reporting.launch_steps SET status = 'running' WHERE run_id = $1 AND step_no = 4`, r.ID)
	if got, err = e.finish(r.ID, 4, "done", now); err != nil || got.Steps[3].Status != reporting.StepDone {
		t.Fatalf("đủ vận đơn và webhook: %v %+v", err, got.Steps[3])
	}
}

func TestLaunchStep5InboxLive(t *testing.T) {
	t.Parallel()
	e := newLaunchEnv(t)
	r, at := e.runStep(5)
	page := e.seed.Page("Page 1")
	now := time.Now().UTC()
	finish := func() reporting.LaunchStep {
		e.exec(`UPDATE reporting.launch_steps SET status = 'running' WHERE run_id = $1 AND step_no = 5`, r.ID)
		got, err := e.finish(r.ID, 5, "done", now)
		if err != nil {
			t.Fatalf("finish 5: %v", err)
		}
		return got.Steps[4]
	}
	if s := finish(); s.Status != reporting.StepFailed || s.Result["notLive"] != float64(1) {
		t.Fatalf("Page chỉ xem: %+v", s)
	}
	e.exec("UPDATE channel.channel_accounts SET send_mode = 'enabled', live_since = $2 WHERE id = $1", page, at.Add(time.Minute))
	if s := finish(); s.Status != reporting.StepFailed || s.Result["withoutOldToolOff"] != float64(1) {
		t.Fatalf("thiếu audit mở gửi: %+v", s)
	}
	if err := e.do(func(tx pgx.Tx) error {
		return identity.RecordAudit(t.Context(), tx, identity.AuditEntry{
			TenantID: e.tenant, ActorType: "staff",
			ActorID: e.decider.String(), Action: "channel.go_live", EntityType: "channel_account", EntityID: page.String(),
			After: map[string]any{"oldToolAutomationsOff": true},
		})
	}); err != nil {
		t.Fatal(err)
	}
	if s := finish(); s.Status != reporting.StepDone {
		t.Fatalf("đủ mở gửi và audit: %+v", s)
	}
}

func TestLaunchListPagination(t *testing.T) {
	t.Parallel()
	e := newLaunchEnv(t)
	var ids []uuid.UUID
	for range 3 {
		ids = append(ids, e.mustCreate("drill").ID)
	}
	var page1, page2 []reporting.LaunchRun
	var next uuid.UUID
	if err := e.do(func(tx pgx.Tx) (err error) {
		if page1, next, err = reporting.ListLaunchRuns(t.Context(), tx, uuid.Nil, 2); err != nil {
			return err //nolint:wrapcheck // test
		}
		page2, _, err = reporting.ListLaunchRuns(t.Context(), tx, next, 2)
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	if len(page1) != 2 || next == uuid.Nil || len(page2) != 1 || page1[0].ID != ids[2] || page2[0].ID != ids[0] || len(page1[0].Steps) != 7 {
		t.Errorf("trang sai: %d %v %d", len(page1), next, len(page2))
	}
}
