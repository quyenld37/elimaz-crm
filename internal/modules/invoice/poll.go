package invoice

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/invoice/internal/store"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/schedules"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Hỏi lại hãng (plan hoa-don-dien-tu-may-chu, PR HD-4; mẫu fulfillment/track_poll.go). Lệnh invoice.lookup hỏi một hóa
// đơn theo mã tham chiếu: nút Cập nhật thông tin (Service.Refresh) và lịch invoice.poll ghi lệnh này. Lịch chạy mỗi 600
// giây theo tenant, chọn hóa đơn Đang phát hành quá 2 phút và hóa đơn Đã phát hành chưa có mã cơ quan thuế, tối đa 50 mỗi
// lượt. Hỏi chỉ đọc ở hãng nên thử lại được; hãng chưa có thì không đổi hóa đơn (lần phát hành đang chạy tự kết thúc).

const (
	// LookupKindName là tên loại lệnh hỏi hãng một hóa đơn.
	LookupKindName = "invoice.lookup"
	// PollScheduleName là tên lịch hỏi lại định kỳ (và loại việc của nó).
	PollScheduleName = "invoice.poll"
	lookupExpiry     = 10 * time.Minute
	lookupTimeout    = 20 * time.Second
	pollEvery        = 600 * time.Second
	pollTimeout      = 20 * time.Second
	pollBatch        = 50
	pollStuckAfter   = 2 * time.Minute
)

// LookupKind là Kind của lệnh hỏi hãng: còn chờ quá 10 phút thì expired, mỗi lần gọi tối đa 20 s; thứ tự best_effort
// (một lần hỏi dead không chặn các lần sau của cùng hóa đơn).
func LookupKind() queue.Kind {
	k := commands.CommandKind(LookupKindName, lookupExpiry, lookupTimeout)
	k.Policy.OrderMode = queue.OrderBestEffort
	return k
}

type lookupPayload struct {
	InvoiceID uuid.UUID `json:"invoiceId"`
}

// lookupResult là Outcome.Result của lệnh hỏi hãng: Found false là hãng chưa có hóa đơn này; Unasked là chưa hỏi được
// (hãng không nhận tài khoản), không kết luận gì.
type lookupResult struct {
	Found   bool `json:"found"`
	Unasked bool `json:"unasked,omitempty"`
	issueResult
}

func enqueueLookup(ctx context.Context, tx pgx.Tx, jq queue.JobQueue, tenantID, id uuid.UUID, dedupe string) error {
	if _, _, err := jq.Enqueue(ctx, tx, LookupKind(), queue.NewJob{
		TenantID: &tenantID, Payload: lookupPayload{InvoiceID: id}, OrderKey: invoiceOrderKey(id), DedupeKey: dedupe,
	}); err != nil {
		return fmt.Errorf("ghi lệnh hỏi hãng hóa đơn: %w", err)
	}
	return nil
}

// lookupCommand là lệnh invoice.lookup của Service s.
type lookupCommand struct{ s *Service }

func (lookupCommand) Kind() queue.Kind       { return LookupKind() }
func (lookupCommand) AutoRetryNotSent() bool { return true }

// Lookup luôn trả not_sent: hỏi không để lại gì ở hãng; lệnh in_doubt luôn chạy lại được.
func (lookupCommand) Lookup(context.Context, queue.Job) (string, error) {
	return commands.StatusNotSent, nil
}

// Execute hỏi hãng theo mã tham chiếu của hóa đơn: hãng trả lời (có hoặc chưa có) → done kèm kết quả; hãng từ chối →
// rejected; chưa hỏi được → not_sent, tự thử lại. Hóa đơn Cần xử lý, Không xuất hóa đơn hay không còn → rejected.
func (c lookupCommand) Execute(ctx context.Context, j queue.Job) (commands.Outcome, error) {
	var p lookupPayload
	if err := json.Unmarshal(j.Payload, &p); err != nil || p.InvoiceID == uuid.Nil || j.TenantID == nil {
		return commands.Outcome{Status: commands.StatusRejected, Reason: reasonBadPayload}, nil
	}
	t, err := c.s.sendTarget(ctx, *j.TenantID, p.InvoiceID)
	switch skip, isSkip := errors.AsType[errCheckSkip](err); {
	case isSkip:
		return commands.Outcome{Status: commands.StatusRejected, Reason: skip.reason}, nil
	case err != nil: // đọc lỗi tạm: thử lại
		return commands.Outcome{Status: commands.StatusNotSent, Reason: reasonReadFailed}, nil
	}
	if !slices.Contains([]string{StatusDraft, StatusIssuing, StatusIssued}, t.inv.Status) {
		return commands.Outcome{Status: commands.StatusRejected, Reason: reasonStale}, nil
	}
	iss, found, err := t.provider.Lookup(ctx, t.acc, t.inv.Ref)
	switch {
	case errors.Is(err, ErrAuthFailed):
		return c.authFailed(ctx, *j.TenantID, t)
	case errors.Is(err, ErrRejected):
		return commands.Outcome{Status: commands.StatusRejected, Reason: reasonRejected}, nil
	case errors.Is(err, ErrNotSent):
		return commands.Outcome{Status: commands.StatusNotSent, Reason: reasonNotSent}, nil
	case err != nil:
		return commands.Outcome{Status: commands.StatusNotSent, Reason: reasonUnknownResult}, nil // chỉ đọc: thử lại
	}
	return lookupDone(lookupResult{Found: found, issueResult: issueResult{
		Number: iss.Number, TaxAuthCode: iss.TaxAuthCode, IssuedAt: iss.IssuedAt.UTC(),
	}})
}

// lookupDone là kết quả done của lệnh hỏi hãng mang r.
func lookupDone(r lookupResult) (out commands.Outcome, err error) {
	if out.Result, err = json.Marshal(r); err != nil {
		return commands.Outcome{}, fmt.Errorf("mã hóa kết quả hỏi hãng: %w", err)
	}
	out.Status = commands.StatusDone
	return out, nil
}

// authFailed: hãng không nhận tài khoản khi hỏi. Pháp nhân sang auth_failed kèm một lệnh cảnh báo; lệnh hỏi xong (done,
// "chưa hỏi được") thay vì dead, để mỗi hóa đơn không thành một cảnh báo; lịch hỏi lại nghỉ tới khi pháp nhân hết
// auth_failed. Không ghi được thì thử lại.
func (c lookupCommand) authFailed(ctx context.Context, tenantID uuid.UUID, t sendTarget) (commands.Outcome, error) {
	if err := c.s.rejectAccount(ctx, tenantID, t, nil); err != nil {
		return commands.Outcome{Status: commands.StatusNotSent, Reason: reasonSettleFailed}, nil // thử lại
	}
	return lookupDone(lookupResult{Unasked: true})
}

// OnDone ghi kết quả hỏi trong transaction đổi lệnh sang done: hãng có thì ghi Đã phát hành hoặc điền mã cơ quan thuế;
// hãng chưa có mà hóa đơn còn Đang phát hành thì xét lệnh phát hành bị bỏ tay (releaseAbandoned).
func (c lookupCommand) OnDone(ctx context.Context, j queue.Job, result json.RawMessage, tx pgx.Tx) error {
	if result == nil || j.TenantID == nil {
		return nil
	}
	var p lookupPayload
	var r lookupResult
	if err := errors.Join(json.Unmarshal(j.Payload, &p), json.Unmarshal(result, &r)); err != nil {
		return fmt.Errorf("đọc lệnh hỏi hãng hóa đơn: %w", err)
	}
	switch {
	case r.Unasked:
		return nil
	case r.Found:
		return applyIssued(ctx, tx, *j.TenantID, p.InvoiceID, r.issued())
	}
	return releaseAbandoned(ctx, tx, c.s.d.Queue, *j.TenantID, p.InvoiceID)
}

// pollKind: việc của lịch hỏi lại là một lệnh; còn chờ quá một kỳ thì expired.
func pollKind() queue.Kind { return commands.CommandKind(PollScheduleName, pollEvery, pollTimeout) }

// pollCommand là lệnh của lịch invoice.poll: chỉ ghi lệnh hỏi trong một transaction của chính nó, không gọi hãng.
type pollCommand struct{ s *Service }

// Lookup: lệnh hỏi có khóa chống trùng theo kỳ; chạy lại không tạo trùng.
func (pollCommand) Lookup(context.Context, queue.Job) (string, error) {
	return commands.StatusNotSent, nil
}

func (pollCommand) AutoRetryNotSent() bool { return true }
func (pollCommand) Kind() queue.Kind       { return pollKind() }

// Execute chọn hóa đơn cần hỏi lại của tenant (chưa được chọn lâu nhất đi trước, ghi mốc đã chọn; pháp nhân auth_failed
// thì không chọn gì) và ghi mỗi hóa đơn một lệnh invoice.lookup, DedupeKey poll:<mã>:<kỳ>. Kết
// quả {"enqueued": số lệnh mới}. Lỗi database → not_sent (kỳ còn hạn thì chạy lại).
func (c pollCommand) Execute(ctx context.Context, j queue.Job) (commands.Outcome, error) {
	var p struct { // việc của lịch: Ticker ghi kỳ vào payload
		Slot time.Time `json:"slot"`
	}
	if err := json.Unmarshal(j.Payload, &p); err != nil || p.Slot.IsZero() || j.TenantID == nil {
		return commands.Outcome{Status: commands.StatusRejected, Reason: reasonBadPayload}, nil // payload hỏng
	}
	created, slot := 0, p.Slot.UTC().Format(time.RFC3339)
	err := tenancy.WithTenant(ctx, c.s.d.DB, *j.TenantID, func(tx pgx.Tx) error {
		created = 0 // RetryTx có thể chạy lại
		q := store.New(tx)
		ent, err := q.GetEntity(ctx)
		if errors.Is(err, pgx.ErrNoRows) || (err == nil && ent.Status == EntityAuthFailed) {
			return nil // hãng chưa nhận tài khoản: nghỉ tới khi shop nhập lại và kiểm kết nối xong
		}
		if err != nil {
			return fmt.Errorf("đọc pháp nhân cho lịch hỏi lại: %w", err)
		}
		ids, err := q.PollInvoices(ctx, store.PollInvoicesParams{
			StuckBefore: c.s.d.Now().UTC().Add(-pollStuckAfter), Lim: c.s.d.PollBatch,
		})
		if err != nil {
			return fmt.Errorf("chọn hóa đơn cần hỏi lại hãng: %w", err)
		}
		for _, id := range ids {
			_, ok, err := c.s.d.Queue.Enqueue(ctx, tx, LookupKind(), queue.NewJob{
				TenantID: j.TenantID, Payload: lookupPayload{InvoiceID: id}, OrderKey: invoiceOrderKey(id),
				DedupeKey: "poll:" + id.String() + ":" + slot,
			})
			if err != nil {
				return fmt.Errorf("ghi lệnh hỏi lại hãng: %w", err)
			}
			if ok {
				created++
			}
		}
		return nil
	}, db.TxWorker)
	if err != nil {
		return commands.Outcome{Status: commands.StatusNotSent, Reason: reasonReadFailed}, nil // chạy lại trong kỳ
	}
	b, err := json.Marshal(map[string]int{"enqueued": created})
	if err != nil {
		return commands.Outcome{}, fmt.Errorf("mã hóa kết quả lịch hỏi lại: %w", err)
	}
	return commands.Outcome{Status: commands.StatusDone, Result: b}, nil
}

// Schedules trả lịch của module: invoice.poll mỗi 600 giây theo tenant; rỗng khi module dựng không có database.
func (m *Module) Schedules() []schedules.Schedule {
	if len(m.handlers) == 0 {
		return nil
	}
	return []schedules.Schedule{{Name: PollScheduleName, Every: pollEvery, PerTenant: true, Kind: pollKind()}}
}
