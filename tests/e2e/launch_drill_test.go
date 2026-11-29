package e2e

import (
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
)

// Diễn tập đêm mở qua API thật (Task 270, MO04, MO05; kế hoạch ghi "dựng dữ liệu bằng seed-staging" = Task M7-30/275,
// chưa có). Bản này dùng kho và dữ liệu của stack: lượt drill khung 240 → bước 1 → bước 2 (mốc A chưa đạt → bước failed,
// đăng phiếu mở sổ → bắt đầu lại → đạt) → mốc B thiếu cả năm việc → mở bán bị chặn (checkpoint_not_passed) → người quyết
// dừng. Phần còn lại của bảy bước (bước 3–7, drillPassed) cần seed-staging: ghi ở tệp task, "E2E viết sẵn, chưa chạy".
func TestLaunchDrill_GatesAndStop(t *testing.T) {
	r := newOrderRun(t)
	me := r.mustCall("GET", "/api/v1/me", nil, 200)
	userID, _ := me["userId"].(string)
	if userID == "" {
		t.Fatalf("/me không có userId: %v", me)
	}
	var wh string
	r.inTenant(func(tx pgx.Tx) error {
		return tx.QueryRow(r.t.Context(), "SELECT id::text FROM inventory.warehouses WHERE status = 'active' ORDER BY created_at LIMIT 1").Scan(&wh)
	})

	run := r.mustCall("POST", "/api/v1/reports/launch-runs", map[string]any{
		"mode": "drill", "plannedStartAt": time.Now().UTC().Format(time.RFC3339), "plannedWindowMinutes": 240, "deciderUserId": userID,
	}, 201)
	id, _ := run["id"].(string)
	p := "/api/v1/reports/launch-runs/" + id
	if steps, _ := run["steps"].([]any); len(steps) != 7 {
		t.Fatalf("lượt tạo có %d bước", len(steps))
	}

	r.mustCall("POST", p+"/steps/1/start", nil, 200)
	r.mustCall("POST", p+"/steps/1/finish", map[string]any{"outcome": "done"}, 200)
	r.mustCall("POST", p+"/steps/2/start", nil, 200)
	failed := r.mustCall("POST", p+"/steps/2/finish", map[string]any{"outcome": "done"}, 200)
	if got := stepStatus(failed, 2); got != "failed" {
		t.Fatalf("bước 2 khi kho chưa đăng phiếu: %q, muốn failed", got)
	}

	op := r.mustCall("POST", "/api/v1/inventory/opening-stocktakes", map[string]any{"warehouseId": wh}, 201)
	r.mustCall("POST", "/api/v1/inventory/opening-stocktakes/"+op["stocktakeId"].(string)+"/post", nil, 200)
	r.mustCall("POST", p+"/steps/2/start", nil, 200)
	done := r.mustCall("POST", p+"/steps/2/finish", map[string]any{"outcome": "done"}, 200)
	if got := stepStatus(done, 2); got != "done" {
		t.Fatalf("bước 2 sau khi đăng phiếu: %q, muốn done", got)
	}

	b := r.mustCall("POST", p+"/checkpoints/B/evaluate", nil, 200)
	if b["passed"] != false {
		t.Fatalf("mốc B khi chưa có đơn nào: %v", b)
	}
	status, body, err := r.call("POST", p+"/open-sales", nil)
	if err != nil || status != 409 || body["error"] != "step_out_of_order" {
		t.Fatalf("mở bán khi bước 3–6 chưa xong: %d %v (%v)", status, body, err)
	}
	stopped := r.mustCall("POST", p+"/decision", map[string]any{"decision": "stop", "reason": "diễn tập: dừng ở mốc B"}, 200)
	if stopped["status"] != "stopped" {
		t.Fatalf("dừng: %v", stopped)
	}
	got := r.mustCall("GET", p, nil, 200)
	if got["status"] != "stopped" || got["drillPassed"] != false {
		t.Fatalf("lượt sau khi dừng: %v", got)
	}
}

func stepStatus(run map[string]any, no int) string {
	steps, _ := run["steps"].([]any)
	if no < 1 || no > len(steps) {
		return ""
	}
	s, _ := steps[no-1].(map[string]any)
	st, _ := s["status"].(string)
	return st
}
