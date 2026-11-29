package fulfillment_test

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// staffShipped gắn vận đơn tay cho đơn như đường gửi tay thật: vận đơn, con trỏ vận đơn hiện tại, đơn confirmed.
func (a *autoEnv) staffShipped(orderID uuid.UUID, code string, at time.Time) {
	a.t.Helper()
	a.insertStaffShipment(orderID, code, at)
	a.ownerExec(`UPDATE ord.orders SET status = 'confirmed', current_shipment_id = (SELECT id FROM fulfillment.shipments WHERE order_id = $1 LIMIT 1) WHERE id = $1`, orderID)
}

func (a *autoEnv) shadowSum(since, until time.Time) fulfillment.ShadowReport {
	a.t.Helper()
	return readAs(a.shipEnv, func(ctx context.Context, tx pgx.Tx) (fulfillment.ShadowReport, error) {
		return fulfillment.ShadowReportFor(ctx, tx, since, until, time.Now(), time.Hour)
	})
}

// Đơn nhân viên gửi tay khi còn trong thời gian giữ vẫn được chấm bóng "như đang chờ gửi": sạch → shadow_sent (khớp
// gửi), có ghi chú cho hãng (D3) → review (giữ nhầm); chấm đúng một lần; đơn hủy không chấm; chỉ ghi sổ bóng, không
// tạo thêm vận đơn.
func TestAutoDispatchEarlyShipped(t *testing.T) {
	t.Parallel()
	a := newAutoEnv(t, true)
	a.staff.SeedAdminUnits(t)
	// Tạo 5 phút trước: còn trong thời gian giữ, nên đường chấm thường bỏ qua.
	clean := a.webOrder("0901000031", a.now().Add(-5*time.Minute))
	noted := a.webOrder("0901000032", a.now().Add(-5*time.Minute))
	a.ownerExec(`UPDATE ord.orders SET carrier_note = 'gọi trước' WHERE id = $1`, noted.ID)
	cancelled := a.webOrder("0901000033", a.now().Add(-5*time.Minute))
	untouched := a.webOrder("0901000034", a.now().Add(-5*time.Minute))
	a.staffShipped(clean.ID, "E261130CCCCC1", a.now().Add(-2*time.Minute))
	a.staffShipped(noted.ID, "E261130CCCCC2", a.now().Add(-2*time.Minute))
	a.staffShipped(cancelled.ID, "E261130CCCCC3", a.now().Add(-2*time.Minute))
	a.ownerExec(`UPDATE ord.orders SET status = 'cancelled', cancelled_at = now(), cancel_reason = 'customer_changed_mind' WHERE id = $1`, cancelled.ID)

	sum := a.run()
	if sum.Early != 2 {
		t.Fatalf("chấm sớm %d (muốn 2), giữ %d: %+v", sum.Early, sum.Holding, sum)
	}
	a.stateIs(clean.ID, fulfillment.AutoDispatchShadowSent, "")
	a.stateIs(noted.ID, fulfillment.AutoDispatchReview, "")
	a.stagesAre(clean.ID, "evaluate:dispatch")
	for _, d := range a.decisions(clean.ID) {
		if !d.Shadow {
			t.Fatal("kết luận chấm sớm phải là bóng")
		}
	}
	if _, err := a.record(cancelled.ID); err == nil {
		t.Fatal("đơn hủy không được chấm")
	}
	if _, err := a.record(untouched.ID); err == nil {
		t.Fatal("đơn chưa gửi, còn giữ: chưa chấm")
	}
	if a.shipmentCount(clean.ID) != 1 || a.createJobs() != 0 {
		t.Fatal("chấm sớm không được tạo vận đơn hay lệnh gửi")
	}
	// Chạy lại: không chấm lại, không thêm nhật ký.
	if again := a.run(); again.Early != 0 {
		t.Fatalf("chấm lại: %+v", again)
	}
	a.stagesAre(clean.ID, "evaluate:dispatch")
	// Vào báo cáo khớp/lệch.
	decided := a.lastDecidedAt()
	day := decided.In(vnTest)
	since := time.Date(day.Year(), day.Month(), day.Day(), 0, 0, 0, 0, vnTest)
	r := a.shadowSum(since, since.AddDate(0, 0, 1))
	if r.Sum.MatchSend != 1 || r.Sum.OverHold != 1 || r.Sum.WrongSend != 0 {
		t.Fatalf("báo cáo: %+v", r.Sum)
	}
	if len(r.OverHoldRules) != 1 || r.OverHoldRules[0].Code != "D3" {
		t.Fatalf("luật giữ nhầm: %+v", r.OverHoldRules)
	}
}

// Gửi thật (Shadow tắt) không chấm sớm: không dòng bóng nào được ghi.
func TestAutoDispatchEarlyShippedOnlyShadow(t *testing.T) {
	t.Parallel()
	a := newAutoEnv(t, false)
	a.staff.SeedAdminUnits(t)
	o := a.webOrder("0901000035", a.now().Add(-5*time.Minute))
	a.staffShipped(o.ID, "E261130CCCCC4", a.now().Add(-2*time.Minute))
	if sum := a.run(); sum.Early != 0 {
		t.Fatalf("gửi thật không chấm sớm: %+v", sum)
	}
	if _, err := a.record(o.ID); err == nil {
		t.Fatal("không được ghi trạng thái")
	}
}

type digestNotifier struct {
	keys, texts []string
	err         error
}

func (n *digestNotifier) Notify(_ context.Context, key, _, text string) error {
	if n.err != nil {
		return n.err
	}
	n.keys, n.texts = append(n.keys, key), append(n.texts, text)
	return nil
}

func (a *autoEnv) digestJobs() int {
	a.t.Helper()
	return readAs(a.shipEnv, func(ctx context.Context, tx pgx.Tx) (int, error) {
		var n int
		err := tx.QueryRow(ctx, `SELECT count(*) FROM platform.jobs WHERE kind = $1`, fulfillment.ShadowDigestAlertKind).Scan(&n)
		return n, err //nolint:wrapcheck // test
	})
}

// Lịch tự gửi ghi đúng một lệnh tin tóm tắt mỗi ngày, từ 07:00 giờ Việt Nam, chỉ khi đang chạy bóng.
func TestShadowDigestEnqueue(t *testing.T) {
	t.Parallel()
	a := newAutoEnv(t, true)
	a.setNow(vnAt(6, 59))
	a.run()
	if n := a.digestJobs(); n != 0 {
		t.Fatalf("trước 07:00: %d lệnh", n)
	}
	a.setNow(vnAt(7, 0))
	a.run()
	a.setNow(vnAt(9, 30))
	a.run()
	if n := a.digestJobs(); n != 1 {
		t.Fatalf("một lệnh mỗi ngày, có %d", n)
	}
	a.setNow(vnAt(7, 0).AddDate(0, 0, 1))
	a.run()
	if n := a.digestJobs(); n != 2 {
		t.Fatalf("ngày sau thêm một lệnh, có %d", n)
	}
	live := newAutoEnv(t, false)
	live.setNow(vnAt(8, 0))
	live.run()
	if n := live.digestJobs(); n != 0 {
		t.Fatalf("gửi thật không có tin bóng: %d", n)
	}
}

// Lệnh tin tóm tắt: dựng văn bản từ báo cáo bóng của ngày hôm trước, key theo ngày và tenant; ngày không có kết luận
// nào thì không gửi; Notify lỗi → not_sent (gửi lại); không có Notifier → rejected.
func TestShadowDigestCommand(t *testing.T) {
	t.Parallel()
	a := newAutoEnv(t, true)
	a.staff.SeedAdminUnits(t)
	ok := a.webOrder("0901000041", a.now().Add(-50*time.Minute))
	a.run()
	a.setNow(vnAt(10, 31))
	a.run()
	a.staffShipped(ok.ID, "E261130DDDDD1", a.lastDecidedAt().Add(10*time.Minute))
	decided := a.lastDecidedAt().In(vnTest)
	next := decided.AddDate(0, 0, 1)
	payload := map[string]string{"day": next.Format("20060102")}
	n := &digestNotifier{}
	cmd := fulfillment.NewShadowDigestAlertCommand(a.staff.App, n, nil)
	job := queue.Job{ID: uuid.New(), TenantID: &a.tenant, Payload: mustJSON(t, payload)}
	out, err := cmd.Execute(t.Context(), job)
	if err != nil || out.Status != commands.StatusDone || len(n.texts) != 1 {
		t.Fatalf("gửi: %+v %v %v", out, err, n.texts)
	}
	if want := "shadow-digest:" + next.Format("20060102") + ":" + a.tenant.String(); n.keys[0] != want {
		t.Fatalf("key %q, muốn %q", n.keys[0], want)
	}
	if !strings.Contains(n.texts[0], decided.Format("02/01")) || !strings.Contains(n.texts[0], "khớp 1/1") {
		t.Fatalf("văn bản: %q", n.texts[0])
	}
	// Ngày không có kết luận: không gửi.
	n2 := &digestNotifier{}
	empty := queue.Job{ID: uuid.New(), TenantID: &a.tenant, Payload: mustJSON(t, map[string]string{"day": next.AddDate(0, 0, 30).Format("20060102")})}
	if out, _ := fulfillment.NewShadowDigestAlertCommand(a.staff.App, n2, nil).Execute(t.Context(), empty); out.Status != commands.StatusDone || len(n2.texts) != 0 {
		t.Fatalf("ngày rỗng: %+v %v", out, n2.texts)
	}
	failing := fulfillment.NewShadowDigestAlertCommand(a.staff.App, &digestNotifier{err: context.DeadlineExceeded}, nil)
	if out, _ := failing.Execute(t.Context(), job); out.Status != commands.StatusNotSent {
		t.Fatalf("Notify lỗi: %+v", out)
	}
	if out, _ := fulfillment.NewShadowDigestAlertCommand(a.staff.App, nil, nil).Execute(t.Context(), job); out.Status != commands.StatusRejected {
		t.Fatalf("không Notifier: %+v", out)
	}
	bad := queue.Job{ID: uuid.New(), TenantID: &a.tenant, Payload: []byte(`{}`)}
	if out, _ := cmd.Execute(t.Context(), bad); out.Status != commands.StatusRejected {
		t.Fatalf("payload hỏng: %+v", out)
	}
}

// Văn bản tin: ngày có số, ngày chưa rõ, đủ/chưa đủ điều kiện; không có dữ liệu khách.
func TestShadowDigestText(t *testing.T) {
	t.Parallel()
	day := fulfillment.ShadowDay{Date: "2026-11-29", MatchSend: 10, MatchHold: 2, WrongSend: 1, OverHold: 1, Pending: 3, MatchRateBP: 8571, Rated: true}
	rep := fulfillment.ShadowReport{Days: []fulfillment.ShadowDay{day}, Sum: day, Why: []string{"mới có 1 ngày có đơn đã rõ, cần ≥ 7 ngày"}}
	got := fulfillment.ShadowDigestText("2026-11-29", rep)
	for _, w := range []string{"29/11", "khớp 12/14", "85,71%", "tự gửi nhầm 1", "giữ nhầm 1", "chưa rõ 3", "Chưa đủ điều kiện", "cần ≥ 7 ngày"} {
		if !strings.Contains(got, w) {
			t.Errorf("thiếu %q trong %q", w, got)
		}
	}
	rep.Ready, rep.Why = true, nil
	if got := fulfillment.ShadowDigestText("2026-11-29", rep); !strings.Contains(got, "Đủ điều kiện bật gửi thật") || strings.Contains(got, "Chưa đủ") {
		t.Errorf("ready: %q", got)
	}
	if got := fulfillment.ShadowDigestText("2026-11-28", rep); got != "" {
		t.Errorf("ngày không có kết luận: %q", got)
	}
	onlyPending := fulfillment.ShadowDay{Date: "2026-11-29", Pending: 2}
	rep2 := fulfillment.ShadowReport{Days: []fulfillment.ShadowDay{onlyPending}, Sum: onlyPending}
	if got := fulfillment.ShadowDigestText("2026-11-29", rep2); !strings.Contains(got, "chưa có đơn nào rõ") {
		t.Errorf("chỉ có đơn chưa rõ: %q", got)
	}
}

func mustJSON(t *testing.T, v any) []byte {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return b
}
