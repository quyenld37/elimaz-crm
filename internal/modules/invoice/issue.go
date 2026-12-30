package invoice

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/invoice/internal/store"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// Phát hành và Cập nhật thông tin (plan hoa-don-dien-tu-may-chu, PR HD-4). Hai hàm ở đây chạy trong tx của bên gọi
// (tenancy.WithTenant), chỉ đổi trạng thái và ghi lệnh; việc gọi hãng nằm ở issue_command.go và poll.go. Một hóa đơn chỉ
// có một lần phát hành đang chạy: bấm Phát hành khóa dòng hóa đơn, chỉ nháp mới sang Đang phát hành, nên hai người bấm
// cùng lúc hay bấm hai lần ra đúng một lệnh. Thứ tự khóa: ADR-46 nhóm 12e (pháp nhân chỉ đọc, hóa đơn theo mã tăng dần),
// lệnh ghi vào platform.jobs sau cùng (nhóm 13).

const (
	// SkipBlocked là mã bỏ qua của hóa đơn Cần xử lý, Không xuất hóa đơn khi bấm Phát hành: còn lý do chặn, sửa rồi
	// Tạo lại trước.
	SkipBlocked = "invoice_blocked"
	// SkipNotIssued là mã bỏ qua của hóa đơn Cần xử lý, Không xuất hóa đơn khi bấm Cập nhật thông tin: chưa từng gửi hãng.
	SkipNotIssued = "invoice_not_issued"
)

// Loại dòng lịch sử của việc phát hành (invoice.invoice_events.kind).
const (
	EventIssueRequested = "issue_requested" // đã xếp lệnh gửi hãng (By nil: máy tự phát hành)
	EventIssued         = "issued"          // hãng đã cấp số
	EventIssueRejected  = "issue_rejected"  // hãng từ chối hoặc không nhận tài khoản
	EventIssueNotSent   = "issue_not_sent"  // chắc chắn chưa gửi được, hóa đơn về nháp
	EventIssueUnknown   = "issue_unknown"   // chưa rõ hãng đã nhận chưa
	EventTaxCode        = "tax_code"        // nhận mã cơ quan thuế
)

// Câu ghi vào ô Lỗi của hóa đơn (error_text) khi lần phát hành không xong.
const (
	textIssueUnknown  = "Chưa rõ kết quả, bấm Cập nhật thông tin."
	textIssueNotSent  = "Chưa gửi được tới hãng. Bấm Phát hành hóa đơn điện tử để gửi lại."
	textIssueAuth     = "Hãng không nhận tài khoản. Kiểm tra tài khoản hãng ở tab Cài đặt rồi phát hành lại."
	textIssueRejected = "Hãng từ chối hóa đơn này."
	maxErrorText      = 1000
)

func invoiceOrderKey(id uuid.UUID) string { return "invoice:" + id.String() }

// Issue đưa các hóa đơn nháp ids sang Đang phát hành và xếp mỗi hóa đơn một lệnh gửi hãng (DedupeKey là mã hóa đơn kèm
// lần phát hành), trong tx của bên gọi; by là nhân viên bấm. Nội dung gửi hãng là bản đang lưu: hóa đơn Đang phát hành
// không dựng lại, không sửa được. Bỏ qua kèm lý do: hóa đơn Cần xử lý, Không xuất hóa đơn (SkipBlocked),
// đang hoặc đã phát hành (SkipIssuedLocked), không có (SkipNotFound). Lỗi: ErrEntityMissing, ErrEntityInactive (pháp nhân
// tắt hoặc hãng chưa nhận tài khoản), ErrTooMany.
func (s *Service) Issue(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, ids []uuid.UUID, by uuid.UUID) (BulkResult, error) {
	ent, err := shareEntity(ctx, tx) // giữ pháp nhân trước khi khóa hóa đơn: lệnh lưu pháp nhân chờ transaction này
	if err != nil {
		return BulkResult{}, err
	}
	if !ent.usable() {
		return BulkResult{}, ErrEntityInactive
	}
	rows, res, err := lockForBulk(ctx, tx, ids)
	if err != nil {
		return BulkResult{}, err
	}
	for _, r := range rows {
		if code := issueSkip(r.Status); code != "" {
			res.Skipped = append(res.Skipped, BulkSkip{Ref: r.Ref, Code: code})
			continue
		}
		if _, err := startIssue(ctx, tx, s.d.Queue, tenantID, r.ID, &by); err != nil {
			return BulkResult{}, err
		}
		res.Done++
	}
	return res, nil
}

// issueSkip trả mã bỏ qua của hóa đơn ở trạng thái status khi bấm Phát hành; rỗng: phát hành được.
func issueSkip(status string) string {
	switch status {
	case StatusDraft:
		return ""
	case StatusTodo, StatusSkipped:
		return SkipBlocked
	}
	return SkipIssuedLocked
}

// startIssue (bên gọi đã giữ dòng pháp nhân bằng shareEntity) đưa hóa đơn nháp id sang Đang phát hành, tăng lần phát hành và xếp lệnh invoice.issue trong tx; started
// false khi hóa đơn không còn là nháp (không đổi gì). by nil: máy tự phát hành.
func startIssue(ctx context.Context, tx pgx.Tx, jq queue.JobQueue, tenantID, id uuid.UUID, by *uuid.UUID) (started bool, err error) {
	q := store.New(tx)
	attempt, err := q.StartIssue(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("đưa hóa đơn sang đang phát hành: %w", err)
	}
	if err := addEvent(ctx, q, tenantID, id, EventIssueRequested, by); err != nil {
		return false, err
	}
	if _, _, err := enqueueIssue(ctx, tx, jq, tenantID, id, attempt); err != nil {
		return false, err
	}
	return true, nil
}

// enqueueIssue ghi lệnh phát hành lần attempt của hóa đơn id trong tx; lệnh của lần đó đã có thì trả mã lệnh cũ, created
// false (DedupeKey là mã hóa đơn kèm lần phát hành).
func enqueueIssue(ctx context.Context, tx pgx.Tx, jq queue.JobQueue, tenantID, id uuid.UUID, attempt int32,
) (jobID uuid.UUID, created bool, err error) {
	jobID, created, err = jq.Enqueue(ctx, tx, IssueKind(), queue.NewJob{
		TenantID: &tenantID, Payload: issuePayload{InvoiceID: id, Attempt: attempt},
		OrderKey: invoiceOrderKey(id), DedupeKey: fmt.Sprintf("%s:%d", id, attempt),
	})
	if err != nil {
		return uuid.Nil, false, fmt.Errorf("ghi lệnh phát hành hóa đơn: %w", err)
	}
	return jobID, created, nil
}

// releaseAbandoned xử lý hóa đơn id còn Đang phát hành khi hãng vừa trả lời "chưa có", trong tx: lệnh phát hành của lần
// này đã bị bỏ tay ở màn việc nền (expired, không qua OnTerminal) → hóa đơn về nháp kèm câu báo; không còn lệnh nào →
// ghi lại lệnh (lệnh luôn hỏi hãng trước khi gửi); lệnh còn chờ, đang chạy hay in_doubt → để lệnh tự kết thúc. Khóa
// dòng hóa đơn rồi mới đọc, ghi platform.jobs (ADR-46: nhóm 12e trước nhóm 13).
func releaseAbandoned(ctx context.Context, tx pgx.Tx, jq queue.JobQueue, tenantID, id uuid.UUID) error {
	q := store.New(tx)
	if _, err := q.LockInvoices(ctx, []uuid.UUID{id}); err != nil { // khóa dòng hóa đơn trước khi chạm platform.jobs
		return fmt.Errorf("khóa hóa đơn đang phát hành: %w", err)
	}
	inv, err := q.IssueTarget(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && inv.Status != StatusIssuing) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("đọc hóa đơn đang phát hành: %w", err)
	}
	jobID, created, err := enqueueIssue(ctx, tx, jq, tenantID, id, inv.IssueAttempt)
	if err != nil || created {
		return err
	}
	status, err := commands.Status(ctx, tx, jobID)
	if err != nil {
		return fmt.Errorf("đọc lệnh phát hành của hóa đơn: %w", err)
	}
	if status != queue.StatusExpired && status != queue.StatusDead {
		return nil
	}
	p := issuePayload{InvoiceID: id, Attempt: inv.IssueAttempt}
	return settleIssue(ctx, tx, tenantID, p, StatusDraft, textIssueNotSent, EventIssueNotSent)
}

func addEvent(ctx context.Context, q *store.Queries, tenantID, id uuid.UUID, kind string, by *uuid.UUID) error {
	if err := q.InsertInvoiceEvent(ctx, store.InsertInvoiceEventParams{TenantID: tenantID, InvoiceID: id, Kind: kind, By: by}); err != nil {
		return fmt.Errorf("ghi lịch sử hóa đơn: %w", err)
	}
	return nil
}

// Refresh (Cập nhật thông tin) xếp mỗi hóa đơn ids một lệnh hỏi hãng theo mã tham chiếu, trong tx của bên gọi: hãng đã có
// thì nháp, Đang phát hành sang Đã phát hành; hóa đơn Đã phát hành chưa có mã cơ quan thuế thì điền mã. Hãng chưa có thì
// không đổi gì (lần phát hành đang chạy tự kết thúc theo lệnh của nó). Mỗi lần bấm một lệnh riêng. Hóa đơn Cần xử lý,
// Không xuất hóa đơn bỏ qua với SkipNotIssued; không có với SkipNotFound. Lỗi: ErrEntityMissing (chưa có pháp nhân hoặc
// chưa có tài khoản hãng), ErrTooMany.
func (s *Service) Refresh(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, ids []uuid.UUID) (BulkResult, error) {
	ent, err := GetEntity(ctx, tx)
	if err != nil {
		return BulkResult{}, err
	}
	if !ent.HasCredentials {
		return BulkResult{}, ErrEntityMissing
	}
	rows, res, err := lockForBulk(ctx, tx, ids)
	if err != nil {
		return BulkResult{}, err
	}
	for _, r := range rows {
		if r.Status == StatusTodo || r.Status == StatusSkipped {
			res.Skipped = append(res.Skipped, BulkSkip{Ref: r.Ref, Code: SkipNotIssued})
			continue
		}
		nonce, err := uuid.NewV7()
		if err != nil {
			return BulkResult{}, fmt.Errorf("sinh khóa lệnh hỏi hãng: %w", err)
		}
		if err := enqueueLookup(ctx, tx, s.d.Queue, tenantID, r.ID, "refresh:"+r.ID.String()+":"+nonce.String()); err != nil {
			return BulkResult{}, err
		}
		res.Done++
	}
	return res, nil
}

// applyIssued ghi kết quả hãng trả cho hóa đơn id trong tx: nháp hoặc Đang phát hành → Đã phát hành (số, ngày, mã cơ
// quan thuế nếu có); đã phát hành mà chưa có mã cơ quan thuế → điền mã. Gọi lại với cùng kết quả không đổi gì thêm.
func applyIssued(ctx context.Context, tx pgx.Tx, tenantID, id uuid.UUID, iss Issued) error {
	q := store.New(tx)
	at := iss.IssuedAt.UTC()
	n, err := q.MarkInvoiceIssued(ctx, store.MarkInvoiceIssuedParams{
		Number: text(iss.Number), TaxAuthCode: iss.TaxAuthCode, IssuedAt: &at, ID: id,
	})
	if err != nil {
		return fmt.Errorf("ghi hóa đơn đã phát hành: %w", err)
	}
	if n == 1 {
		return issuedEvent(ctx, q, tenantID, id, EventIssued)
	}
	if iss.TaxAuthCode == "" {
		return nil
	}
	n, err = q.SetInvoiceTaxAuthCode(ctx, store.SetInvoiceTaxAuthCodeParams{TaxAuthCode: text(iss.TaxAuthCode), ID: id})
	if err != nil {
		return fmt.Errorf("ghi mã cơ quan thuế của hóa đơn: %w", err)
	}
	if n == 1 {
		return issuedEvent(ctx, q, tenantID, id, EventTaxCode)
	}
	return nil
}

// issuedEvent ghi dòng lịch sử kind của hóa đơn id vừa phát hành hoặc vừa có mã cơ quan thuế, rồi chuyển các hóa đơn điều
// chỉnh đang chờ nó (adjust.go).
func issuedEvent(ctx context.Context, q *store.Queries, tenantID, id uuid.UUID, kind string) error {
	if err := addEvent(ctx, q, tenantID, id, kind, nil); err != nil {
		return err
	}
	return promoteAdjusts(ctx, q, id)
}

// settleIssue kết thúc lần phát hành attempt của hóa đơn id còn Đang phát hành trong tx: đổi sang status kèm câu lỗi
// msg và một dòng lịch sử loại event. Hóa đơn đã sang bước khác (lệnh cũ, đã phát hành) thì không đổi gì.
func settleIssue(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, p issuePayload, status, msg, event string) error {
	q := store.New(tx)
	n, err := q.SettleIssue(ctx, store.SettleIssueParams{Status: status, ErrorText: msg, ID: p.InvoiceID, Attempt: p.Attempt})
	if err != nil {
		return fmt.Errorf("ghi kết quả lần phát hành: %w", err)
	}
	if n == 0 {
		return nil
	}
	if status == StatusDraft { // có hàng trả, đơn lùi trạng thái trong lúc phát hành: giữ ở Cần xử lý tới khi Tạo lại
		if err := blockSale(ctx, q, p.InvoiceID); err != nil {
			return err
		}
	}
	return addEvent(ctx, q, tenantID, p.InvoiceID, event, nil)
}
