package t2_test

import (
	"context"
	"encoding/json"
	"log/slog"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/adapters/facebook"
	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/deps"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/inbound"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/t2"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/config"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/files/filestest"
	"elimaz.com.vn/crm/internal/platform/metrics"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/realtime/realtimetest"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/platform/webhooks"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/internal/testkit/fakegraph"
	"elimaz.com.vn/crm/internal/testkit/fbtest"
)

const (
	pageExt   = "104000000000266"
	pageToken = "EAAB-page-token-266"
	psid      = "7000000000000266"
	// secretText là nội dung tin thử: không bao giờ được xuất hiện trong cảnh báo.
	secretText = "NOI-DUNG-RIENG-TU-266"
)

// recAlerter ghi lại mọi cảnh báo đã gửi (không gọi mạng).
type recAlerter struct {
	mu    sync.Mutex
	calls []alertCall
}

type alertCall struct{ Key, Severity, Text string }

func (r *recAlerter) Notify(_ context.Context, key, severity, text string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.calls = append(r.calls, alertCall{key, severity, text})
	return nil
}

func (r *recAlerter) all() []alertCall {
	r.mu.Lock()
	defer r.mu.Unlock()
	return slices.Clone(r.calls)
}

// env: tenant A có Page Facebook (máy Meta giả), handler vào thật của conversation, lệnh hỏi bù của channel, lệnh của
// t2; đồng hồ do test đặt. Worker chỉ có lệnh trong cmds (test chọn để chặn từng việc).
type env struct {
	t       *testing.T
	staff   *testkit.Staff
	tenant  uuid.UUID
	page    uuid.UUID
	fg      *fakegraph.Server
	fb      *facebook.Channel
	d       deps.Deps
	alerter *recAlerter
	now     time.Time
}

func newT2Env(t *testing.T) *env {
	t.Helper()
	fbe := fbtest.New(t, fbtest.Options{PageID: pageExt, PageToken: pageToken})
	e := &env{t: t, alerter: &recAlerter{}, now: time.Date(2026, 11, 20, 12, 20, 0, 0, time.UTC)}
	e.staff, e.tenant, e.page = fbe.Staff, fbe.Tenant, fbe.Page
	e.fg, e.fb = fbe.Graph, fbe.Channel
	e.fg.AddProfile(fakegraph.Profile{PSID: psid, FirstName: "Khách", LastName: "Thử"})
	e.d = deps.Deps{
		DB: fbe.Staff.App, Queue: queue.NewQueue(), Bus: &realtimetest.RecordingBus{}, Events: events.NewRegistry(),
		Metrics: metrics.NewRegistry(), Registry: fbe.Registry, Keys: fbe.Keys, Files: filestest.MemFileStore(t),
		Alerter: e.alerter, Now: func() time.Time { return e.now },
		Config: config.Config{Meta: config.MetaConfig{AppID: fbtest.AppID}, ConversationRetentionMonths: 24},
	}
	return e
}

// worker dựng worker có lệnh vào của conversation, lệnh hỏi bù của channel và mọi lệnh của t2.
func (e *env) worker() *queue.Worker {
	e.t.Helper()
	cd := channel.Deps{
		DB: e.d.DB, Queue: e.d.Queue, Bus: e.d.Bus, Registry: e.d.Registry, Keys: e.d.Keys,
		Alerter: e.alerter, Metrics: e.d.Metrics, Now: e.d.Now, Config: e.d.Config,
	}
	var chn []commands.Handler
	for _, h := range channel.CommandHandlers(cd) {
		if h.Kind().Name == channel.BackfillKind {
			chn = append(chn, h)
		}
	}
	inboundHandler := inbound.NewHandler(e.d, facebook.Key)
	jobs, err := webhooks.InboundJobHandlers([]webhooks.Source{e.fb}, []webhooks.InboundHandler{inboundHandler})
	if err != nil {
		e.t.Fatal(err)
	}
	all := slices.Concat(inbound.Parts(e.d).Commands, t2.Parts(e.d).Commands, chn)
	opts := queue.WorkerOptions{
		WorkerID: "w-266", Logger: slog.New(slog.DiscardHandler), Metrics: e.d.Metrics, Concurrency: 4,
		Commands: commands.NewRunner(e.staff.App, all),
	}
	return queue.NewWorker(e.staff.App, jobs, opts)
}

func (e *env) drain(w *queue.Worker) { testkit.DrainDue(e.t, e.staff.Owner, w) }

// crmReceive ghi tin khách mid vào CRM như webhook (qua handler vào thật) rồi chạy worker w tới hết việc tới hạn.
func (e *env) crmReceive(w *queue.Worker, mid string, at time.Time) {
	e.t.Helper()
	body, err := json.Marshal(channel.MessagePayload{PageID: pageExt, UserID: psid, MID: mid, Text: secretText, SentAt: at})
	if err != nil {
		e.t.Fatal(err)
	}
	ev := webhooks.InboundEvent{
		Type: channel.EventMessageReceived, DedupeKey: "m:" + mid, OccurredAt: at, Payload: body,
		OrderKey: "fb:" + pageExt + ":" + psid,
	}
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		_, err := webhooks.EnqueueInbound(e.t.Context(), tx, e.d.Queue, e.tenant, facebook.Key, ev, at, webhooks.ViaWebhook)
		return err //nolint:wrapcheck // test
	})
	e.drain(w)
}

// metaHas đặt tin mid có trên Meta lúc at.
func (e *env) metaHas(mid string, at time.Time) {
	e.fg.AddInboundMessage(pageExt, psid, mid, secretText, at)
}

// runSchedule chạy việc của lịch delivery_audit một lần (tenant A) lúc e.now.
func (e *env) runSchedule() {
	e.t.Helper()
	var h queue.Handler
	for _, x := range t2.Parts(e.d).Jobs {
		if x.Kind().Name == "task."+t2.AuditSchedule {
			h = x
		}
	}
	if h == nil {
		e.t.Fatal("không có việc của lịch delivery_audit")
	}
	if err := tenancy.WithTenant(e.t.Context(), e.staff.App, e.tenant, func(tx pgx.Tx) error {
		_, err := h.Handle(e.t.Context(), queue.Job{ID: uuid.New(), TenantID: &e.tenant}, tx)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
}

// jobs đếm việc của loại kind (bằng chủ bảng, theo tenant) kèm điều kiện status nếu khác rỗng.
func (e *env) jobs(kind, status string) int {
	e.t.Helper()
	var n int
	if err := e.staff.Owner.Pool.QueryRow(e.t.Context(), `SELECT count(*) FROM platform.jobs WHERE tenant_id = $1 AND kind = $2
		AND ($3 = '' OR status = $3)`, e.tenant, kind, status).Scan(&n); err != nil {
		e.t.Fatal(err)
	}
	return n
}

// audit đọc dòng audit duy nhất của Page.
type auditRow struct {
	Status           string
	Checked, Missing int
	Truncated        bool
	Start, End       time.Time
}

func (e *env) audit() auditRow {
	e.t.Helper()
	var a auditRow
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(e.t.Context(), `SELECT status, checked, missing, truncated, window_start, window_end
			FROM conversation.delivery_audits WHERE channel_account_id = $1`, e.page).
			Scan(&a.Status, &a.Checked, &a.Missing, &a.Truncated, &a.Start, &a.End)
	})
	return a
}

func containsAny(s string, subs ...string) bool {
	for _, x := range subs {
		if strings.Contains(s, x) {
			return true
		}
	}
	return false
}

// executeByHand chạy tay Execute của lệnh đối chiếu duy nhất đã ghi (không qua worker) và trả handler, việc, kết quả.
//
//nolint:ireturn // handler của t2 chỉ có kiểu interface
func (e *env) executeByHand() (h auditHandler, job queue.Job, out commands.Outcome) {
	e.t.Helper()
	var payload []byte
	if err := e.staff.Owner.Pool.QueryRow(e.t.Context(), `SELECT id, payload FROM platform.jobs WHERE kind = $1`, t2.AuditKind).
		Scan(&job.ID, &payload); err != nil {
		e.t.Fatal(err)
	}
	job.TenantID, job.Payload = &e.tenant, payload
	h, ok := t2.Parts(e.d).Commands[0].(auditHandler)
	if !ok {
		e.t.Fatal("lệnh đầu của t2 không phải lệnh đối chiếu")
	}
	out, err := h.Execute(e.t.Context(), job)
	if err != nil || out.Status != commands.StatusDone {
		e.t.Fatalf("Execute = %+v, %v", out, err)
	}
	return h, job, out
}

type auditHandler interface {
	commands.Handler
	commands.DoneHook
}

// onDone chạy OnDone của lệnh đối chiếu với kết quả out trong transaction tenant A, như runner khi lệnh xong.
func (e *env) onDone(h auditHandler, job queue.Job, out commands.Outcome) {
	e.t.Helper()
	if err := tenancy.WithTenant(e.t.Context(), e.staff.App, e.tenant, func(tx pgx.Tx) error {
		return h.OnDone(e.t.Context(), job, out.Result, tx)
	}); err != nil {
		e.t.Fatal(err)
	}
}
