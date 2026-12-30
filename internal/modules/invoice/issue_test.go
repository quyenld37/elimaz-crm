package invoice_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/adapters/invoice/fake"
	"elimaz.com.vn/crm/internal/modules/invoice"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/testkit"
)

// Phát hành hóa đơn trên PostgreSQL thật với hãng giả (plan hoa-don-dien-tu-may-chu, PR HD-4): bấm Phát hành bằng crm_app
// trong tenancy.WithTenant, worker chạy lệnh invoice.issue, invoice.lookup như ở máy chủ. Mỗi ca của hãng giả một test.

// issueProvider là hãng giả có đếm: sent ghi mọi chứng từ lệnh phát hành mang tới hãng, lookups đếm lần hỏi. lose bật thì
// Issue trả "không rõ" mà hãng không ghi gì (yêu cầu mất trên đường đi).
type issueProvider struct {
	*fake.Provider
	mu      sync.Mutex
	sent    []invoice.Document
	lookups int
	lose    bool
	notSent bool // Issue trả ErrNotSent, hãng không ghi gì
}

func (p *issueProvider) Issue(ctx context.Context, a invoice.Account, d invoice.Document) (invoice.Issued, error) {
	p.mu.Lock()
	p.sent = append(p.sent, d)
	lose, notSent := p.lose, p.notSent
	p.mu.Unlock()
	switch {
	case lose:
		return invoice.Issued{}, fake.ErrTimeout
	case notSent:
		return invoice.Issued{}, fmt.Errorf("hãng thử: %w", invoice.ErrNotSent)
	}
	return p.Provider.Issue(ctx, a, d) //nolint:wrapcheck // chuyển thẳng của hãng giả
}

func (p *issueProvider) Lookup(ctx context.Context, a invoice.Account, ref string) (invoice.Issued, bool, error) {
	p.mu.Lock()
	p.lookups++
	p.mu.Unlock()
	return p.Provider.Lookup(ctx, a, ref) //nolint:wrapcheck // chuyển thẳng của hãng giả
}

func (p *issueProvider) docs() []invoice.Document {
	p.mu.Lock()
	defer p.mu.Unlock()
	return slices.Clone(p.sent)
}

func (p *issueProvider) asked() int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.lookups
}

func (p *issueProvider) setLose(v bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.lose = v
}

func (p *issueProvider) setNotSent(v bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.notSent = v
}

// issueEnv là draftEnv kèm Service có khóa mã hóa, hãng giả có đếm, worker chạy lệnh của module và đồng hồ chỉnh được
// (ahead là số nano giây đồng hồ của module chạy trước giờ thật).
type issueEnv struct {
	*draftEnv
	hook   *issueProvider
	mod    *invoice.Module
	worker *queue.Worker
	ahead  atomic.Int64
}

// newIssueEnv: như newDraftEnv, pháp nhân có tài khoản hãng đã niêm và đã kiểm kết nối (active).
func newIssueEnv(t *testing.T) *issueEnv {
	t.Helper()
	return newIssueEnvBatch(t, 0)
}

// newIssueEnvBatch là newIssueEnv với lịch hỏi lại chọn mỗi lượt batch hóa đơn (0: mặc định 50).
func newIssueEnvBatch(t *testing.T, batch int32) *issueEnv {
	t.Helper()
	e := &issueEnv{draftEnv: newDraftEnv(t)}
	e.hook = &issueProvider{Provider: fake.New(e.staff.App)}
	named := e.hook.Named()
	named.Provider = e.hook
	reg, err := invoice.NewRegistry(named)
	if err != nil {
		t.Fatal(err)
	}
	e.mod = invoice.New(invoice.Deps{DB: e.staff.App, Keys: testKeys(t), Providers: reg, PollBatch: batch, Now: func() time.Time {
		return time.Now().Add(time.Duration(e.ahead.Load()))
	}})
	e.consumer = e.mod.Consumers()[0]
	e.worker = queue.NewWorker(e.staff.App, nil, queue.WorkerOptions{
		WorkerID: "test/" + uuid.NewString(), Commands: commands.NewRunner(e.staff.App, e.mod.CommandHandlers()),
	})
	e.app(func(tx pgx.Tx) error {
		ent, err := invoice.GetEntity(t.Context(), tx)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err = e.mod.Service.SaveEntity(t.Context(), tx, e.tenant, ent.Version, entInput(entPassword))
		return err //nolint:wrapcheck // test
	})
	e.drain()
	if got := e.entity(); got.Status != invoice.EntityActive {
		t.Fatalf("pháp nhân sau khi kiểm kết nối: %+v", got)
	}
	return e
}

func (e *issueEnv) entity() invoice.Entity {
	e.t.Helper()
	var out invoice.Entity
	e.app(func(tx pgx.Tx) (err error) {
		out, err = invoice.GetEntity(e.t.Context(), tx)
		return err //nolint:wrapcheck // test
	})
	return out
}

func (e *issueEnv) mode(mode string) {
	e.t.Helper()
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error { return fake.SetMode(e.t.Context(), tx, mode) })
}

func (e *issueEnv) drain() {
	e.t.Helper()
	testkit.DrainDue(e.t, e.staff.Owner, e.worker)
}

// tryIssue bấm Phát hành bằng crm_app.
func (e *issueEnv) tryIssue(ids ...uuid.UUID) (invoice.BulkResult, error) {
	var res invoice.BulkResult
	err := e.try(func(tx pgx.Tx) (err error) {
		res, err = e.mod.Service.Issue(e.t.Context(), tx, e.tenant, ids, e.actor.UserID)
		return err //nolint:wrapcheck // test
	})
	return res, err
}

// issue là tryIssue phải làm được đúng want hóa đơn.
func (e *issueEnv) issue(want int, ids ...uuid.UUID) invoice.BulkResult {
	e.t.Helper()
	res, err := e.tryIssue(ids...)
	if err != nil || res.Done != want {
		e.t.Fatalf("Phát hành: %+v, %v; muốn làm được %d", res, err, want)
	}
	return res
}

// refresh bấm Cập nhật thông tin bằng crm_app.
func (e *issueEnv) refresh(ids ...uuid.UUID) invoice.BulkResult {
	e.t.Helper()
	var res invoice.BulkResult
	e.app(func(tx pgx.Tx) (err error) {
		res, err = e.mod.Service.Refresh(e.t.Context(), tx, e.tenant, ids)
		return err //nolint:wrapcheck // test
	})
	return res
}

// issueOne: một đơn đã giao, hãng giả ở ca mode, bấm Phát hành hóa đơn duy nhất rồi chạy hết lệnh; trả hóa đơn lúc còn nháp.
func (e *issueEnv) issueOne(mode string) invoice.Invoice {
	e.t.Helper()
	e.deliveredOrder()
	draft := e.only()
	e.mode(mode)
	e.issue(1, draft.ID)
	e.drain()
	return draft
}

// issueJob trả mã lệnh phát hành duy nhất đang ở trạng thái status.
func (e *issueEnv) issueJob(status string) uuid.UUID {
	e.t.Helper()
	var id uuid.UUID
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		err := tx.QueryRow(e.t.Context(), `SELECT id FROM platform.jobs WHERE kind = $1 AND status = $2`, invoice.IssueKindName, status).Scan(&id)
		if err != nil {
			return fmt.Errorf("tìm lệnh phát hành %s: %w", status, err)
		}
		return nil
	})
	return id
}

// retry là nút Chạy lại của màn việc nền (queue.RetryJob: về pending, số lượt về 0).
func (e *issueEnv) retry(job uuid.UUID) {
	e.t.Helper()
	e.app(func(tx pgx.Tx) error {
		_, after, err := queue.RetryJob(e.t.Context(), tx, e.tenant, job)
		if err == nil && (after.Status != "pending" || after.Attempts != 0) {
			e.t.Errorf("việc sau khi chạy lại tay: %+v", after)
		}
		return err //nolint:wrapcheck // test
	})
}

// resolve chạy một lượt tra lại lệnh in_doubt như lịch của worker.
func (e *issueEnv) resolve() (done, requeued, still int) {
	e.t.Helper()
	done, requeued, still, err := commands.ResolveInDoubt(e.t.Context(), e.staff.App, e.mod.CommandHandlers(), 10)
	if err != nil {
		e.t.Fatalf("ResolveInDoubt: %v", err)
	}
	return done, requeued, still
}

// jobs đếm việc nền loại kind của tenant theo trạng thái ("" là mọi trạng thái).
func (e *issueEnv) jobs(kind, status string) int {
	e.t.Helper()
	return e.staff.CountIn(e.t, e.tenant, `SELECT count(*) FROM platform.jobs WHERE kind = $1 AND ($2 = '' OR status = $2)`, kind, status)
}

// get đọc một hóa đơn kèm lịch sử.
func (e *issueEnv) get(id uuid.UUID) invoice.Invoice {
	e.t.Helper()
	var out invoice.Invoice
	e.app(func(tx pgx.Tx) (err error) {
		out, err = invoice.GetInvoice(e.t.Context(), tx, id)
		return err //nolint:wrapcheck // test
	})
	return out
}

func hasEvent(inv invoice.Invoice, kind string) bool {
	return slices.ContainsFunc(inv.Events, func(ev invoice.Event) bool { return ev.Kind == kind })
}

// noBuyerInJobs: việc nền (payload, kết quả, lỗi) không mang tên, SĐT, địa chỉ người mua hay câu hãng trả.
func (e *issueEnv) noBuyerInJobs() {
	e.t.Helper()
	if n := e.staff.CountIn(e.t, e.tenant, `SELECT count(*) FROM platform.jobs j WHERE j::text LIKE '%Chị Mai%'
		OR j::text LIKE '%0900000123%' OR j::text LIKE '%12 Lê Lợi%' OR j::text LIKE '%Hãng thử%' OR j::text LIKE $1`,
		"%"+entPassword+"%"); n != 0 {
		e.t.Errorf("việc nền mang dữ liệu người mua, mật khẩu hoặc câu của hãng: %d dòng", n)
	}
}

// Bấm Phát hành: hóa đơn sang Đang phát hành, một lệnh chờ; lệnh chạy xong → Đã phát hành có số, ngày, mã cơ quan thuế.
// Hãng nhận đúng bản đang lưu (mã tham chiếu, tổng tiền, dòng hàng, người mua). Bấm lần nữa: bỏ qua, không gửi lại.
func TestIssue_HappyPath(t *testing.T) {
	t.Parallel()
	e := newIssueEnv(t)
	e.deliveredOrder()
	draft := e.only()
	e.issue(1, draft.ID)
	if got := e.get(draft.ID); got.Status != invoice.StatusIssuing || !hasEvent(got, invoice.EventIssueRequested) ||
		e.jobs(invoice.IssueKindName, "pending") != 1 {
		t.Fatalf("sau khi bấm: %+v, %d lệnh chờ", got.AuditFields(), e.jobs(invoice.IssueKindName, "pending"))
	}
	e.noBuyerInJobs()
	e.drain()
	got := e.get(draft.ID)
	if got.Status != invoice.StatusIssued || len(got.Number) != 8 || got.TaxAuthCode != "FAKE-"+draft.Ref || got.IssuedAt == nil ||
		got.ErrorText != "" || !hasEvent(got, invoice.EventIssued) {
		t.Fatalf("sau khi hãng cấp số: %+v, số %q, mã %q, lỗi %q", got.AuditFields(), got.Number, got.TaxAuthCode, got.ErrorText)
	}
	docs := e.hook.docs()
	if len(docs) != 1 {
		t.Fatalf("hãng nhận %d chứng từ, muốn 1", len(docs))
	}
	d := docs[0]
	if d.Ref != draft.Ref || d.Total != draft.Total || len(d.Lines) != len(draft.Lines) || d.Buyer.Name != "Chị Mai" ||
		d.Buyer.Phone != string(draft.Buyer.Phone) || d.Lines[0].Name != draft.Lines[0].Name || d.Lines[0].Amount != draft.Lines[0].Amount {
		t.Errorf("chứng từ gửi hãng khác bản đã lưu: ref %s, tổng %d, %d dòng", d.Ref, d.Total, len(d.Lines))
	}
	if strings.Contains(d.LogValue().String(), "Chị Mai") {
		t.Error("Document ghi log lộ tên người mua")
	}
	e.noBuyerInJobs()
	locked := []invoice.BulkSkip{{Ref: draft.Ref, Code: invoice.SkipIssuedLocked}}
	if res := e.issue(0, draft.ID); !slices.Equal(res.Skipped, locked) || e.jobs(invoice.IssueKindName, "") != 1 || len(e.hook.docs()) != 1 {
		t.Errorf("bấm lại hóa đơn đã phát hành: %+v, %d lệnh", res, e.jobs(invoice.IssueKindName, ""))
	}
}

// Hai người bấm Phát hành cùng lúc, rồi bấm thêm lần nữa: đúng một lệnh, hãng nhận một lần, một số hóa đơn.
func TestIssue_Parallel(t *testing.T) {
	t.Parallel()
	e := newIssueEnv(t)
	e.deliveredOrder()
	draft := e.only()
	var done atomic.Int64
	var wg sync.WaitGroup
	errs := make([]error, 4)
	for i := range errs {
		wg.Go(func() {
			res, err := e.tryIssue(draft.ID)
			done.Add(int64(res.Done))
			errs[i] = err
		})
	}
	wg.Wait()
	if err := errors.Join(errs...); err != nil || done.Load() != 1 {
		t.Fatalf("bấm song song: làm được %d lần, %v", done.Load(), err)
	}
	e.issue(0, draft.ID) // bấm lần nữa khi đang phát hành
	e.drain()
	e.issue(0, draft.ID) // và khi đã phát hành
	if n, sent := e.jobs(invoice.IssueKindName, ""), len(e.hook.docs()); n != 1 || sent != 1 {
		t.Fatalf("%d lệnh phát hành, hãng nhận %d lần; muốn 1 và 1", n, sent)
	}
	if got := e.get(draft.ID); got.Status != invoice.StatusIssued || got.Number != "00000001" {
		t.Errorf("hóa đơn: %+v, số %q", got.AuditFields(), got.Number)
	}
}

// Hãng không trả lời sau khi đã nhận: lệnh in_doubt, hóa đơn giữ Đang phát hành kèm câu "chưa rõ kết quả", không gửi
// lại. Tra lại theo mã tham chiếu thấy hóa đơn → Đã phát hành, hãng vẫn chỉ nhận một lần.
func TestIssue_TimeoutThenLookup(t *testing.T) {
	t.Parallel()
	e := newIssueEnv(t)
	draft := e.issueOne(fake.ModeTimeoutAfterSend)
	got := e.get(draft.ID)
	if got.Status != invoice.StatusIssuing || got.ErrorText != "Chưa rõ kết quả, bấm Cập nhật thông tin." ||
		e.jobs(invoice.IssueKindName, queue.StatusInDoubt) != 1 || !hasEvent(got, invoice.EventIssueUnknown) {
		t.Fatalf("hãng không trả lời: %+v, lỗi %q", got.AuditFields(), got.ErrorText)
	}
	e.drain() // worker chạy tiếp không tự gửi lại lệnh in_doubt
	if done, _, _ := e.resolve(); done != 1 {
		t.Fatalf("tra lại: done %d, muốn 1", done)
	}
	got = e.get(draft.ID)
	if got.Status != invoice.StatusIssued || got.Number == "" || got.ErrorText != "" || len(e.hook.docs()) != 1 {
		t.Fatalf("sau khi tra thấy: %+v, số %q, hãng nhận %d lần", got.AuditFields(), got.Number, len(e.hook.docs()))
	}
	e.noBuyerInJobs()
}

// Yêu cầu mất trên đường (hãng không có gì): tra lại không thấy → lệnh dead, hóa đơn về nháp kèm câu báo, chưa hề gửi lại.
// Người bấm Phát hành lại: lệnh mới (lần 2) hỏi hãng trước rồi mới gửi, ra Đã phát hành.
func TestIssue_TimeoutNotFoundBackToDraft(t *testing.T) {
	t.Parallel()
	e := newIssueEnv(t)
	e.deliveredOrder()
	draft := e.only()
	e.hook.setLose(true)
	e.issue(1, draft.ID)
	e.drain()
	if _, requeued, still := e.resolve(); requeued != 1 || still != 0 {
		t.Fatalf("tra lại không thấy: requeued %d, còn in_doubt %d", requeued, still)
	}
	got := e.get(draft.ID)
	if got.Status != invoice.StatusDraft || got.ErrorText == "" || !hasEvent(got, invoice.EventIssueNotSent) ||
		e.jobs(invoice.IssueKindName, queue.StatusDead) != 1 || len(e.hook.docs()) != 1 {
		t.Fatalf("hãng không có: %+v, lỗi %q, hãng nhận %d lần", got.AuditFields(), got.ErrorText, len(e.hook.docs()))
	}
	e.hook.setLose(false)
	asked := e.hook.asked()
	e.issue(1, draft.ID)
	e.drain()
	if got := e.get(draft.ID); got.Status != invoice.StatusIssued || e.jobs(invoice.IssueKindName, "") != 2 || e.hook.asked() != asked+1 {
		t.Fatalf("phát hành lại: %+v, %d lệnh, hỏi hãng thêm %d lần", got.AuditFields(), e.jobs(invoice.IssueKindName, ""), e.hook.asked()-asked)
	}
}

// Hãng từ chối: hóa đơn sang Cần xử lý kèm câu hãng trả, lệnh dead; câu của hãng không vào việc nền. Bấm Phát hành khi còn
// Cần xử lý: bỏ qua (invoice_blocked). Tạo lại rồi phát hành: được.
func TestIssue_RejectedGoesTodo(t *testing.T) {
	t.Parallel()
	e := newIssueEnv(t)
	e.deliveredOrder()
	draft := e.only()
	e.mode(fake.ModeReject)
	e.issue(1, draft.ID)
	e.drain()
	got := e.get(draft.ID)
	if got.Status != invoice.StatusTodo || got.ErrorText != "Hãng thử từ chối hóa đơn này" || got.Number != "" ||
		e.jobs(invoice.IssueKindName, queue.StatusDead) != 1 || !hasEvent(got, invoice.EventIssueRejected) {
		t.Fatalf("hãng từ chối: %+v, lỗi %q", got.AuditFields(), got.ErrorText)
	}
	e.noBuyerInJobs()
	blocked := []invoice.BulkSkip{{Ref: draft.Ref, Code: invoice.SkipBlocked}}
	if res := e.issue(0, draft.ID); !slices.Equal(res.Skipped, blocked) {
		t.Errorf("phát hành hóa đơn Cần xử lý: %+v", res)
	}
	e.mode(fake.ModeOK)
	if res := e.rebuild(draft.ID); res.Done != 1 {
		t.Fatalf("tạo lại: %+v", res)
	}
	e.issue(1, draft.ID)
	e.drain()
	if got := e.get(draft.ID); got.Status != invoice.StatusIssued || got.ErrorText != "" {
		t.Errorf("phát hành sau khi tạo lại: %+v, lỗi %q", got.AuditFields(), got.ErrorText)
	}
}

// Hãng trả lời "chưa có" rồi lần gửi chắc chắn không tới: lệnh dead (không tự gửi lại), hóa đơn về nháp kèm câu báo; bấm
// lại khi hãng nhận → phát hành.
func TestIssue_NotSentBackToDraft(t *testing.T) {
	t.Parallel()
	e := newIssueEnv(t)
	e.deliveredOrder()
	draft := e.only()
	e.hook.setNotSent(true)
	e.issue(1, draft.ID)
	e.staff.DrainJobs(t, e.worker) // kể cả việc hẹn chạy lại: không được có lượt gửi thứ hai
	got := e.get(draft.ID)
	if got.Status != invoice.StatusDraft || got.ErrorText == "" || !hasEvent(got, invoice.EventIssueNotSent) ||
		e.jobs(invoice.IssueKindName, queue.StatusDead) != 1 || len(e.hook.docs()) != 1 {
		t.Fatalf("chưa gửi được: %+v, lỗi %q, gọi hãng %d lần", got.AuditFields(), got.ErrorText, len(e.hook.docs()))
	}
	e.hook.setNotSent(false)
	e.issue(1, draft.ID)
	e.drain()
	if got := e.get(draft.ID); got.Status != invoice.StatusIssued || got.Number != "00000001" {
		t.Errorf("phát hành lại: %+v, số %q", got.AuditFields(), got.Number)
	}
}

// Không hỏi được hãng (hãng giả fail_before_send làm mọi lời gọi lỗi): lệnh in_doubt, hóa đơn giữ Đang phát hành, không
// gửi; tra lại khi hãng còn lỗi vẫn giữ nguyên. Chỉ khi hãng trả lời "chưa có" hóa đơn mới về nháp.
func TestIssue_LookupErrorStaysInDoubt(t *testing.T) {
	t.Parallel()
	e := newIssueEnv(t)
	e.deliveredOrder()
	draft := e.only()
	e.mode(fake.ModeFailBeforeSend)
	e.issue(1, draft.ID)
	e.staff.DrainJobs(t, e.worker)
	if _, _, still := e.resolve(); still != 1 {
		t.Fatalf("tra lại khi hãng còn lỗi: còn in_doubt %d, muốn 1", still)
	}
	got := e.get(draft.ID)
	if got.Status != invoice.StatusIssuing || got.ErrorText != "Chưa rõ kết quả, bấm Cập nhật thông tin." ||
		e.jobs(invoice.IssueKindName, queue.StatusInDoubt) != 1 || len(e.hook.docs()) != 0 {
		t.Fatalf("hỏi hãng lỗi: %+v, lỗi %q, gửi hãng %d lần", got.AuditFields(), got.ErrorText, len(e.hook.docs()))
	}
	e.mode(fake.ModeOK)
	if _, requeued, still := e.resolve(); requeued != 1 || still != 0 {
		t.Fatalf("tra lại khi hãng trả lời chưa có: requeued %d, còn %d", requeued, still)
	}
	if got := e.get(draft.ID); got.Status != invoice.StatusDraft || len(e.hook.docs()) != 0 {
		t.Fatalf("hãng chưa có: %+v, gửi hãng %d lần", got.AuditFields(), len(e.hook.docs()))
	}
	e.issue(1, draft.ID)
	e.drain()
	if got := e.get(draft.ID); got.Status != invoice.StatusIssued || len(e.hook.docs()) != 1 {
		t.Errorf("phát hành lại: %+v, gửi hãng %d lần", got.AuditFields(), len(e.hook.docs()))
	}
}

// Lệnh in_doubt (hãng đã nhận nhưng không trả lời) được người bấm chạy lại ở màn việc nền (queue.RetryJob đặt lại số
// lượt): lệnh hỏi hãng trước, thấy hóa đơn thì nhận kết quả, không gửi lần hai; hãng chỉ có một chứng từ.
func TestIssue_ManualRetryAsksFirst(t *testing.T) {
	t.Parallel()
	e := newIssueEnv(t)
	draft := e.issueOne(fake.ModeTimeoutAfterSend)
	e.retry(e.issueJob(queue.StatusInDoubt))
	e.drain()
	got := e.get(draft.ID)
	if got.Status != invoice.StatusIssued || got.Number != "00000001" || len(e.hook.docs()) != 1 {
		t.Fatalf("sau khi chạy lại tay: %+v, số %q, gửi hãng %d lần", got.AuditFields(), got.Number, len(e.hook.docs()))
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM invoice.fake_documents`); n != 1 {
		t.Errorf("hãng có %d chứng từ, muốn 1", n)
	}
}

// saveEntity sửa pháp nhân bằng crm_app với version đang lưu.
func (e *issueEnv) saveEntity(in invoice.EntityInput) error {
	version := e.entity().Version
	return e.try(func(tx pgx.Tx) error {
		_, err := e.mod.Service.SaveEntity(e.t.Context(), tx, e.tenant, version, in)
		return err //nolint:wrapcheck // test
	})
}

// Còn hóa đơn Đang phát hành (lần gửi chưa rõ kết quả): đổi mã số thuế bị từ chối, nên lần hỏi lại vẫn tới đúng sổ của đơn
// vị đã gửi. Hãng rồi không nhận tài khoản: người bấm chạy lại lệnh thì lệnh vẫn in_doubt, hóa đơn giữ Đang phát hành (đã
// có lần gửi không rõ), pháp nhân auth_failed. Sửa tên pháp nhân, đổi tên đăng nhập, nhập lại mật khẩu vẫn được; hãng nhận
// lại thì tra lại ra Đã phát hành, không gửi trùng. Phát hành xong thì đổi mã số thuế được.
func TestEntity_AccountLockedWhileIssuing(t *testing.T) {
	t.Parallel()
	e := newIssueEnv(t)
	draft := e.issueOne(fake.ModeTimeoutAfterSend)
	tax, name, user := entInput(""), entInput(""), entInput("mat-khau-nhap-lai")
	tax.TaxCode, name.Name, user.Username = "0100000002", "Hộ kinh doanh đổi tên", "tai-khoan-moi"
	if err := e.saveEntity(tax); !errors.Is(err, invoice.ErrIssuingInProgress) {
		t.Fatalf("đổi mã số thuế khi còn hóa đơn đang phát hành: %v", err)
	}
	e.mode(fake.ModeAuthFailed)
	e.retry(e.issueJob(queue.StatusInDoubt))
	e.drain()
	if got, ent := e.get(draft.ID), e.entity(); got.Status != invoice.StatusIssuing || ent.Status != invoice.EntityAuthFailed ||
		ent.TaxCode != entInput("").TaxCode || e.jobs(invoice.IssueKindName, queue.StatusInDoubt) != 1 || e.jobs(invoice.AuthAlertKind, "") != 1 {
		t.Fatalf("hãng không nhận tài khoản sau lần gửi không rõ: hóa đơn %s, pháp nhân %s", got.Status, ent.Status)
	}
	e.mode(fake.ModeOK)
	for what, in := range map[string]invoice.EntityInput{"tên pháp nhân": name, "tên đăng nhập và mật khẩu": user} {
		if err := e.saveEntity(in); err != nil {
			t.Fatalf("sửa %s khi còn hóa đơn đang phát hành: %v", what, err)
		}
	}
	e.drain() // lệnh kiểm kết nối của tài khoản vừa nhập
	if done, _, _ := e.resolve(); done != 1 {
		t.Fatalf("tra lại: done %d, muốn 1", done)
	}
	if got := e.get(draft.ID); got.Status != invoice.StatusIssued || len(e.hook.docs()) != 1 {
		t.Fatalf("sau khi tra lại: %+v, gửi hãng %d lần", got.AuditFields(), len(e.hook.docs()))
	}
	tax.Username = user.Username
	if err := e.saveEntity(tax); err != nil {
		t.Errorf("đổi mã số thuế khi không còn hóa đơn đang phát hành: %v", err)
	}
}

// Lệnh Phát hành chưa commit (đã đưa hóa đơn sang Đang phát hành) và lệnh đổi mã số thuế chạy song song: lệnh lưu pháp
// nhân phải chờ lệnh phát hành xong rồi bị từ chối, không lọt qua khe giữa lúc xét và lúc ghi.
func TestEntity_SaveWaitsForIssue(t *testing.T) {
	t.Parallel()
	e := newIssueEnv(t)
	e.deliveredOrder()
	draft := e.only()
	tax, version := entInput(""), e.entity().Version
	tax.TaxCode = "0100000002"
	saved := make(chan error, 1)
	e.app(func(tx pgx.Tx) error {
		if _, err := e.mod.Service.Issue(t.Context(), tx, e.tenant, []uuid.UUID{draft.ID}, e.actor.UserID); err != nil {
			return err //nolint:wrapcheck // test
		}
		go func() {
			saved <- e.try(func(tx pgx.Tx) error {
				_, err := e.mod.Service.SaveEntity(context.WithoutCancel(t.Context()), tx, e.tenant, version, tax)
				return err //nolint:wrapcheck // test
			})
		}()
		select {
		case err := <-saved:
			t.Errorf("lưu pháp nhân không chờ lệnh phát hành đang chạy: %v", err)
			saved <- err
		case <-time.After(300 * time.Millisecond):
		}
		return nil
	})
	if err := <-saved; !errors.Is(err, invoice.ErrIssuingInProgress) {
		t.Fatalf("đổi mã số thuế song song với lệnh phát hành: %v", err)
	}
	if got := e.entity(); got.TaxCode != entInput("").TaxCode || e.get(draft.ID).Status != invoice.StatusIssuing {
		t.Errorf("sau hai lệnh song song: mã số thuế %q, hóa đơn %s", got.TaxCode, e.get(draft.ID).Status)
	}
}

// Hãng không nhận tài khoản ngay ở lần hỏi trước khi gửi, hóa đơn chưa từng có lần gửi không rõ: pháp nhân sang
// auth_failed, đúng một lệnh cảnh báo (payload chỉ có mã pháp nhân), các hóa đơn về nháp kèm câu báo, không gửi gì; phát
// hành tiếp bị từ chối. Nhập tài khoản mới, hãng nhận: phát hành lại được.
func TestIssue_AuthFailedMarksEntity(t *testing.T) {
	t.Parallel()
	e := newIssueEnv(t)
	e.deliveredOrder()
	e.deliveredOrder()
	all := e.list(invoice.InvoiceFilter{})
	e.mode(fake.ModeAuthFailed)
	e.issue(2, all[0].ID, all[1].ID)
	e.drain()
	ent := e.entity()
	if ent.Status != invoice.EntityAuthFailed || e.jobs(invoice.AuthAlertKind, "") != 1 || len(e.hook.docs()) != 0 {
		t.Fatalf("pháp nhân %s, %d lệnh cảnh báo, gửi hãng %d lần; muốn auth_failed, 1, 0", ent.Status, e.jobs(invoice.AuthAlertKind, ""), len(e.hook.docs()))
	}
	for _, inv := range e.list(invoice.InvoiceFilter{}) {
		if inv.Status != invoice.StatusDraft || !strings.Contains(inv.ErrorText, "Hãng không nhận tài khoản") {
			t.Errorf("hóa đơn %s: %s, lỗi %q", inv.Ref, inv.Status, inv.ErrorText)
		}
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM platform.jobs WHERE kind = $1 AND payload = jsonb_build_object('entityId', $2::text)`,
		invoice.AuthAlertKind, ent.ID.String()); n != 1 {
		t.Errorf("payload lệnh cảnh báo không chỉ có mã pháp nhân")
	}
	e.noBuyerInJobs()
	if _, err := e.tryIssue(all[0].ID); !errors.Is(err, invoice.ErrEntityInactive) {
		t.Errorf("phát hành khi hãng không nhận tài khoản: %v", err)
	}
	e.mode(fake.ModeOK)
	fixed := entInput("mat-khau-nhap-lai")
	fixed.Username = "tai-khoan-moi"
	if err := e.saveEntity(fixed); err != nil {
		t.Fatalf("nhập tài khoản mới: %v", err)
	}
	e.drain()
	e.issue(2, all[0].ID, all[1].ID)
	e.drain()
	if got := e.get(all[0].ID); got.Status != invoice.StatusIssued || len(e.hook.docs()) != 2 {
		t.Errorf("phát hành lại: %+v, gửi hãng %d lần", got.AuditFields(), len(e.hook.docs()))
	}
}

// Lệnh phát hành in_doubt bị bỏ tay ở màn việc nền (queue.AbandonJob → expired, không qua OnTerminal): hóa đơn còn Đang
// phát hành. Bấm Cập nhật thông tin, hãng trả lời chưa có → hóa đơn về nháp, phát hành lại được. Hãng có thì ra Đã phát
// hành (lịch hỏi lại đi cùng đường).
func TestRefresh_AbandonedCommandBackToDraft(t *testing.T) {
	t.Parallel()
	e := newIssueEnv(t)
	e.hook.setLose(true) // yêu cầu mất trên đường: hãng không có gì
	draft := e.issueOne(fake.ModeOK)
	abandon := func() {
		t.Helper()
		job := e.issueJob(queue.StatusInDoubt)
		e.app(func(tx pgx.Tx) error {
			_, _, err := queue.AbandonJob(t.Context(), tx, e.tenant, job)
			return err //nolint:wrapcheck // test
		})
	}
	abandon()
	if _, _, still := e.resolve(); still != 0 || e.get(draft.ID).Status != invoice.StatusIssuing {
		t.Fatalf("sau khi bỏ tay: còn in_doubt %d, hóa đơn %s", still, e.get(draft.ID).Status)
	}
	e.refresh(draft.ID)
	e.drain()
	if got := e.get(draft.ID); got.Status != invoice.StatusDraft || got.ErrorText == "" || !hasEvent(got, invoice.EventIssueNotSent) {
		t.Fatalf("hãng chưa có, lệnh đã bỏ: %+v, lỗi %q", got.AuditFields(), got.ErrorText)
	}
	e.hook.setLose(false)
	e.mode(fake.ModeTimeoutAfterSend) // lần này hãng nhận nhưng không trả lời
	e.issue(1, draft.ID)
	e.drain()
	abandon()
	e.ahead.Store(int64(3 * time.Minute))
	if n := e.poll(time.Now().UTC().Truncate(10 * time.Minute)); n != 1 {
		t.Fatalf("lịch hỏi lại ghi %d lệnh, muốn 1", n)
	}
	e.drain()
	if got := e.get(draft.ID); got.Status != invoice.StatusIssued || len(e.hook.docs()) != 2 {
		t.Fatalf("hãng có, lệnh đã bỏ: %+v, gửi hãng %d lần", got.AuditFields(), len(e.hook.docs()))
	}
}

// Lịch hỏi lại không bỏ đói: mỗi lượt chọn một hóa đơn thì hai hóa đơn mãi chưa có mã cơ quan thuế được hỏi luân phiên,
// không phải một hóa đơn bị chọn mãi. Pháp nhân auth_failed thì lịch nghỉ; lệnh hỏi gặp hãng không nhận tài khoản thì
// xong (không dead), pháp nhân sang auth_failed.
func TestPoll_RotatesAndPausesOnAuthFailed(t *testing.T) {
	t.Parallel()
	e := newIssueEnvBatch(t, 1)
	e.deliveredOrder()
	e.deliveredOrder()
	all := e.list(invoice.InvoiceFilter{})
	e.mode(fake.ModeNoTaxCode)
	e.issue(2, all[0].ID, all[1].ID)
	e.drain()
	slot := time.Now().UTC().Truncate(10 * time.Minute)
	for i := range 4 {
		if n := e.poll(slot.Add(time.Duration(i) * 10 * time.Minute)); n != 1 {
			t.Fatalf("kỳ %d ghi %d lệnh hỏi, muốn 1", i, n)
		}
	}
	for _, inv := range all {
		if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM platform.jobs WHERE kind = $1 AND payload->>'invoiceId' = $2`,
			invoice.LookupKindName, inv.ID.String()); n != 2 {
			t.Errorf("hóa đơn %s được hỏi %d lần trong bốn kỳ, muốn 2", inv.Ref, n)
		}
	}
	e.mode(fake.ModeAuthFailed)
	e.drain()
	if ent := e.entity(); ent.Status != invoice.EntityAuthFailed || e.jobs(invoice.LookupKindName, "done") != 4 ||
		e.jobs(invoice.AuthAlertKind, "") != 1 {
		t.Fatalf("lệnh hỏi gặp hãng không nhận tài khoản: pháp nhân %s, %d lệnh hỏi xong, %d cảnh báo", ent.Status,
			e.jobs(invoice.LookupKindName, "done"), e.jobs(invoice.AuthAlertKind, ""))
	}
	if n := e.poll(slot.Add(time.Hour)); n != 0 {
		t.Errorf("pháp nhân auth_failed mà lịch vẫn ghi %d lệnh hỏi", n)
	}
}

// Hãng phát hành xong chưa có mã cơ quan thuế: hóa đơn Đã phát hành, ô mã trống. Cập nhật thông tin khi hãng đã có mã →
// điền mã. Hóa đơn nháp hãng chưa có: không đổi; hóa đơn Cần xử lý: bỏ qua.
func TestRefresh_FillsTaxCode(t *testing.T) {
	t.Parallel()
	e := newIssueEnv(t)
	e.deliveredOrder()
	issued := e.only()
	e.mode(fake.ModeNoTaxCode)
	e.issue(1, issued.ID)
	e.drain()
	if got := e.get(issued.ID); got.Status != invoice.StatusIssued || got.TaxAuthCode != "" {
		t.Fatalf("phát hành chưa có mã: %+v, mã %q", got.AuditFields(), got.TaxAuthCode)
	}
	e.refresh(issued.ID)
	e.drain()
	if got := e.get(issued.ID); got.TaxAuthCode != "" {
		t.Fatalf("hãng chưa có mã mà hóa đơn đã có: %q", got.TaxAuthCode)
	}
	o := e.deliveredOrder()
	var draft invoice.Invoice
	for _, inv := range e.list(invoice.InvoiceFilter{}) {
		if inv.OrderID == o.ID {
			draft = inv
		}
	}
	e.mode(fake.ModeOK)
	if res := e.refresh(issued.ID, draft.ID); res.Done != 2 || e.jobs(invoice.LookupKindName, "") != 3 {
		t.Fatalf("Cập nhật thông tin: %+v, %d lệnh hỏi", res, e.jobs(invoice.LookupKindName, ""))
	}
	e.drain()
	got := e.get(issued.ID)
	if got.TaxAuthCode != "FAKE-"+issued.Ref || !hasEvent(got, invoice.EventTaxCode) || got.Number == "" {
		t.Errorf("sau khi hãng có mã: mã %q, số %q", got.TaxAuthCode, got.Number)
	}
	if got := e.get(draft.ID); got.Status != invoice.StatusDraft || got.Version != draft.Version {
		t.Errorf("hóa đơn nháp hãng chưa có bị đổi: %+v", got.AuditFields())
	}
	e.staff.ExecSQL(t, e.tenant, `UPDATE invoice.invoices SET status = 'todo' WHERE id = $1`, draft.ID)
	if res := e.refresh(draft.ID); res.Done != 0 || !slices.Equal(res.Skipped, []invoice.BulkSkip{{Ref: draft.Ref, Code: invoice.SkipNotIssued}}) {
		t.Errorf("Cập nhật thông tin hóa đơn Cần xử lý: %+v", res)
	}
}

// poll chạy lệnh của lịch invoice.poll cho kỳ slot như Ticker ghi, trả số lệnh hỏi mới.
func (e *issueEnv) poll(slot time.Time) int {
	e.t.Helper()
	ss := e.mod.Schedules()
	if len(ss) != 1 || ss[0].Name != invoice.PollScheduleName || ss[0].Every != 600*time.Second || !ss[0].PerTenant {
		e.t.Fatalf("lịch của module: %+v", ss)
	}
	i := slices.IndexFunc(e.mod.CommandHandlers(), func(h commands.Handler) bool { return h.Kind().Name == ss[0].Kind.Name })
	if i < 0 {
		e.t.Fatalf("không có lệnh cho lịch %s", ss[0].Name)
	}
	payload, err := json.Marshal(map[string]time.Time{"slot": slot.UTC()})
	if err != nil {
		e.t.Fatal(err)
	}
	job := queue.Job{ID: uuid.New(), Kind: ss[0].Kind.Name, TenantID: &e.tenant, Payload: payload}
	out, err := e.mod.CommandHandlers()[i].Execute(e.t.Context(), job)
	if err != nil || out.Status != commands.StatusDone {
		e.t.Fatalf("lệnh của lịch hỏi lại = %+v, %v", out, err)
	}
	var res map[string]int
	if err := json.Unmarshal(out.Result, &res); err != nil {
		e.t.Fatal(err)
	}
	return res["enqueued"]
}

// Lịch hỏi lại chỉ chọn hóa đơn Đang phát hành quá 2 phút và hóa đơn Đã phát hành chưa có mã cơ quan thuế; hóa đơn nháp,
// hóa đơn vừa bấm, hóa đơn đã đủ mã không bị hỏi. Cùng kỳ chạy lại không ghi trùng. Hỏi xong: hóa đơn kẹt ra Đã phát
// hành, hóa đơn thiếu mã có mã.
func TestPoll_PicksStuckOnly(t *testing.T) {
	t.Parallel()
	e := newIssueEnv(t)
	for range 4 {
		e.deliveredOrder()
	}
	all := e.list(invoice.InvoiceFilter{})
	stuck, noCode, full, draft := all[0], all[1], all[2], all[3]
	e.mode(fake.ModeNoTaxCode)
	e.issue(1, noCode.ID)
	e.drain()
	e.mode(fake.ModeOK)
	e.issue(1, full.ID)
	e.drain()
	e.mode(fake.ModeTimeoutAfterSend)
	e.issue(1, stuck.ID)
	e.drain()
	fullBefore := e.get(full.ID)
	slot := time.Now().UTC().Truncate(10 * time.Minute)
	if n := e.poll(slot); n != 1 { // hóa đơn kẹt mới dưới 2 phút: chỉ hỏi hóa đơn thiếu mã
		t.Fatalf("kỳ đầu ghi %d lệnh hỏi, muốn 1", n)
	}
	if n := e.poll(slot); n != 0 {
		t.Fatalf("chạy lại cùng kỳ ghi thêm %d lệnh", n)
	}
	e.ahead.Store(int64(3 * time.Minute))
	if n := e.poll(slot.Add(10 * time.Minute)); n != 2 {
		t.Fatalf("kỳ sau ghi %d lệnh hỏi, muốn 2 (kẹt và thiếu mã)", n)
	}
	e.mode(fake.ModeOK)
	e.drain()
	if got := e.get(stuck.ID); got.Status != invoice.StatusIssued || got.Number == "" || got.ErrorText != "" {
		t.Errorf("hóa đơn kẹt sau khi hỏi: %+v, số %q", got.AuditFields(), got.Number)
	}
	if got := e.get(noCode.ID); got.TaxAuthCode != "FAKE-"+noCode.Ref {
		t.Errorf("hóa đơn thiếu mã sau khi hỏi: %q", got.TaxAuthCode)
	}
	if got := e.get(draft.ID); got.Status != invoice.StatusDraft || got.Version != draft.Version {
		t.Errorf("hóa đơn nháp bị đụng: %+v", got.AuditFields())
	}
	if got := e.get(full.ID); got.Version != fullBefore.Version || got.TaxAuthCode != "FAKE-"+full.Ref {
		t.Errorf("hóa đơn đủ mã bị đổi: %+v", got.AuditFields())
	}
	if done, _, still := e.resolve(); done != 1 || still != 0 { // lệnh phát hành in_doubt thấy hóa đơn đã phát hành
		t.Errorf("tra lại lệnh phát hành kẹt: done %d, còn %d", done, still)
	}
	if n := e.poll(slot.Add(20 * time.Minute)); n != 0 || len(e.hook.docs()) != 3 {
		t.Errorf("mọi hóa đơn đã xong mà kỳ sau ghi %d lệnh; hãng nhận %d chứng từ, muốn 3", n, len(e.hook.docs()))
	}
}

// Cài đặt "tự động phát hành": đơn giao xong ra hóa đơn Đang phát hành kèm một lệnh (máy làm, không có người bấm); lệnh
// chạy xong → Đã phát hành. Sự kiện phát lại không thêm lệnh.
func TestAutoIssue_OnDelivered(t *testing.T) {
	t.Parallel()
	e := newIssueEnv(t)
	e.settings(func(s *invoice.Settings) { s.Apply = invoice.ApplyIssue })
	o := e.deliveredOrder()
	inv := e.get(e.only().ID)
	i := slices.IndexFunc(inv.Events, func(ev invoice.Event) bool { return ev.Kind == invoice.EventIssueRequested })
	if inv.Status != invoice.StatusIssuing || i < 0 || inv.Events[i].By != nil || e.jobs(invoice.IssueKindName, "pending") != 1 {
		t.Fatalf("đơn vừa giao: %+v, %d lệnh chờ", inv.AuditFields(), e.jobs(invoice.IssueKindName, "pending"))
	}
	e.delivered(o)
	e.drain()
	e.delivered(o)
	if got := e.only(); got.Status != invoice.StatusIssued || e.jobs(invoice.IssueKindName, "") != 1 || len(e.hook.docs()) != 1 {
		t.Fatalf("sau khi chạy lệnh: %+v, %d lệnh, hãng nhận %d lần", got.AuditFields(), e.jobs(invoice.IssueKindName, ""), len(e.hook.docs()))
	}
}

// Nội dung gửi hãng là bản đã lưu lúc bấm: hóa đơn Đang phát hành không tạo lại, không xóa được dù cài đặt đã đổi; hãng
// nhận đúng số dòng lúc bấm. Phát hành xong vẫn khóa.
func TestIssue_SendsSavedContent(t *testing.T) {
	t.Parallel()
	e := newIssueEnv(t)
	e.deliveredOrder()
	draft := e.only()
	e.issue(1, draft.ID)
	e.settings(func(s *invoice.Settings) { s.Ship = invoice.ShipLine })
	locked := []invoice.BulkSkip{{Ref: draft.Ref, Code: invoice.SkipIssuedLocked}}
	check := func(when string) {
		t.Helper()
		if res := e.rebuild(draft.ID); res.Done != 0 || !slices.Equal(res.Skipped, locked) {
			t.Errorf("%s, tạo lại: %+v", when, res)
		}
		if res := e.remove(draft.ID); res.Done != 0 || !slices.Equal(res.Skipped, locked) {
			t.Errorf("%s, xóa: %+v", when, res)
		}
	}
	check("đang phát hành")
	e.drain()
	check("đã phát hành")
	docs := e.hook.docs()
	if len(docs) != 1 || len(docs[0].Lines) != len(draft.Lines) || docs[0].Total != draft.Total {
		t.Fatalf("hãng nhận %d chứng từ; dòng và tổng phải như lúc bấm", len(docs))
	}
	if got := e.get(draft.ID); got.Status != invoice.StatusIssued || got.Total != draft.Total || len(got.Lines) != len(draft.Lines) {
		t.Errorf("hóa đơn đã phát hành bị đổi nội dung: %+v", got.AuditFields())
	}
}

// Tệp hóa đơn: hóa đơn hãng đã có trả tệp PDF; hãng chưa có → ErrProviderUnavailable, không lộ lỗi của hãng.
func TestFile_FromProvider(t *testing.T) {
	t.Parallel()
	e := newIssueEnv(t)
	e.deliveredOrder()
	draft := e.only()
	if _, _, err := e.mod.Service.File(t.Context(), e.tenant, draft.Ref); !errors.Is(err, invoice.ErrProviderUnavailable) {
		t.Fatalf("tệp của hóa đơn hãng chưa có: %v", err)
	}
	e.issue(1, draft.ID)
	e.drain()
	name, body, err := e.mod.Service.File(t.Context(), e.tenant, draft.Ref)
	if err != nil || name != draft.Ref+".pdf" || !bytes.HasPrefix(body, []byte("%PDF")) {
		t.Fatalf("tệp hóa đơn: %q, %d byte, %v", name, len(body), err)
	}
	if _, _, err := e.mod.Service.File(t.Context(), e.b, draft.Ref); !errors.Is(err, invoice.ErrEntityMissing) {
		t.Errorf("shop khác tải tệp: %v", err)
	}
}

// recNotifier ghi các cảnh báo được gửi; fail bật thì trả lỗi.
type recNotifier struct {
	keys []string
	text []string
	fail bool
}

func (n *recNotifier) Notify(_ context.Context, key, _, text string) error {
	if n.fail {
		return errors.New("telegram lỗi")
	}
	n.keys, n.text = append(n.keys, key), append(n.text, text)
	return nil
}

// Lệnh cảnh báo tài khoản hãng: gửi một tin theo khóa invoice-auth:<pháp nhân>; gửi lỗi → not_sent (tự gửi lại); payload
// hỏng hoặc chưa nối Alerter → rejected.
func TestAuthAlertCommand(t *testing.T) {
	t.Parallel()
	id := uuid.New()
	payload, err := json.Marshal(map[string]string{"entityId": id.String()})
	if err != nil {
		t.Fatal(err)
	}
	n := &recNotifier{}
	h := invoice.NewAuthAlertCommand(n, nil)
	run := func(h commands.Handler, payload []byte) string {
		t.Helper()
		out, err := h.Execute(t.Context(), queue.Job{ID: uuid.New(), Kind: invoice.AuthAlertKind, Payload: payload})
		if err != nil {
			t.Fatal(err)
		}
		return out.Status
	}
	if got := run(h, payload); got != commands.StatusDone || !slices.Equal(n.keys, []string{"invoice-auth:" + id.String()}) ||
		!strings.Contains(n.text[0], id.String()) {
		t.Errorf("gửi cảnh báo: %s, %v", got, n.keys)
	}
	if got := run(h, []byte(`{}`)); got != commands.StatusRejected {
		t.Errorf("payload hỏng: %s", got)
	}
	n.fail = true
	if got := run(h, payload); got != commands.StatusNotSent || !h.AutoRetryNotSent() {
		t.Errorf("gửi lỗi: %s", got)
	}
	if got := run(invoice.NewAuthAlertCommand(nil, nil), payload); got != commands.StatusRejected {
		t.Errorf("chưa nối Alerter: %s", got)
	}
}
