package invoice

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/invoice/internal/store"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Lệnh invoice.issue gửi một hóa đơn Đang phát hành tới hãng (plan hoa-don-dien-tu-may-chu, PR HD-4; mẫu
// fulfillment/create_shipment.go). Payload chỉ có mã hóa đơn và lần phát hành; nội dung đọc từ bản đã lưu lúc bấm.
//   - Hãng cấp số → done, OnDone ghi số, ngày, mã cơ quan thuế, hóa đơn sang Đã phát hành.
//   - Hãng từ chối → hóa đơn về Cần xử lý kèm câu hãng trả; hãng không nhận tài khoản → pháp nhân auth_failed, hóa đơn
//     về nháp, ghi lệnh cảnh báo. Lệnh dead.
//   - Chắc chắn chưa gửi → lệnh dead (không tự gửi lại), OnTerminal đưa hóa đơn về nháp.
//   - Không rõ → lệnh in_doubt, hóa đơn giữ Đang phát hành kèm câu "chưa rõ kết quả". Lịch tra lại gọi Lookup theo mã
//     tham chiếu: hãng có → Đã phát hành; hãng chắc chắn chưa có → lệnh dead, hóa đơn về nháp.
//
// Không bao giờ gửi khi chưa hỏi: mọi lượt chạy của lệnh (kể cả lượt đầu, lượt người bấm chạy lại lệnh in_doubt) hỏi hãng
// theo mã tham chiếu trước khi gửi; hỏi lỗi thì lệnh in_doubt, không gửi. Hãng và mã số thuế của pháp nhân
// không đổi được khi còn hóa đơn Đang phát hành (entity.go; tên đăng nhập, mật khẩu vẫn đổi được), nên lần hỏi luôn tới
// đúng sổ của đơn vị đã gửi.

const (
	// IssueKindName là tên loại lệnh phát hành hóa đơn.
	IssueKindName = "invoice.issue"
	issueTimeout  = 25 * time.Second
	settleTimeout = 5 * time.Second

	reasonInvoiceGone  = "invoice_gone"
	reasonStale        = "invoice_not_issuing"
	reasonSettleFailed = "settle_failed"
	reasonRejected     = "provider_rejected"
	reasonLookupFailed = "lookup_failed"
)

var reasonCodeRe = regexp.MustCompile(`^[a-z0-9_]{1,40}$`)

// IssueKind là Kind của lệnh phát hành: không hết hạn khi chờ, mỗi lần gọi hãng tối đa 25 s. Thứ tự best_effort: lệnh
// dead của lần phát hành trước không chặn lần sau của cùng hóa đơn; chỉ lệnh đang chạy chặn.
func IssueKind() queue.Kind {
	k := commands.CommandKind(IssueKindName, 0, issueTimeout)
	k.Policy.OrderMode = queue.OrderBestEffort
	return k
}

// issuePayload là payload của lệnh phát hành: chỉ mã, không dữ liệu người mua.
type issuePayload struct {
	InvoiceID uuid.UUID `json:"invoiceId"`
	Attempt   int32     `json:"attempt"`
}

// issueResult là Outcome.Result của lệnh phát hành và lệnh hỏi hãng.
type issueResult struct {
	Number      string    `json:"number"`
	TaxAuthCode string    `json:"taxAuthCode,omitempty"`
	IssuedAt    time.Time `json:"issuedAt"`
}

func (r issueResult) issued() Issued {
	return Issued{Number: r.Number, TaxAuthCode: r.TaxAuthCode, IssuedAt: r.IssuedAt}
}

func parseIssue(j queue.Job) (issuePayload, bool) {
	var p issuePayload
	err := json.Unmarshal(j.Payload, &p)
	return p, err == nil && p.InvoiceID != uuid.Nil && p.Attempt > 0 && j.TenantID != nil
}

// sendTarget là điều một lệnh gọi hãng cần: hóa đơn, chứng từ dựng từ bản đã lưu, tài khoản đã mở, hãng, mốc tài khoản.
type sendTarget struct {
	inv      store.IssueTargetRow
	doc      Document
	acc      Account
	provider Provider
	credAt   time.Time
}

// sendTarget đọc hóa đơn id, dòng hàng và pháp nhân của tenant trong một transaction ngắn rồi mở tài khoản hãng.
// errCheckSkip: hóa đơn không còn (reasonInvoiceGone), pháp nhân không còn hay chưa có mật khẩu, hãng không bật, không
// mở được mật khẩu; lỗi khác là lỗi đọc.
func (s *Service) sendTarget(ctx context.Context, tenantID, id uuid.UUID) (sendTarget, error) {
	var t sendTarget
	var ent store.GetEntityRow
	err := tenancy.WithTenant(ctx, s.d.DB, tenantID, func(tx pgx.Tx) (err error) {
		q := store.New(tx)
		if t.inv, err = q.IssueTarget(ctx, id); err != nil { // RetryTx có thể chạy lại: gán lại mọi biến
			return fmt.Errorf("đọc hóa đơn: %w", err)
		}
		lines, err := q.ListInvoiceLines(ctx, []uuid.UUID{id})
		if err != nil {
			return fmt.Errorf("đọc dòng hóa đơn: %w", err)
		}
		t.doc = documentOf(t.inv, lines)
		if ent, err = q.GetEntity(ctx); errors.Is(err, pgx.ErrNoRows) {
			return errCheckSkip{reasonEntityGone}
		} else if err != nil {
			return fmt.Errorf("đọc pháp nhân: %w", err)
		}
		return nil
	})
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return sendTarget{}, errCheckSkip{reasonInvoiceGone}
	case err != nil:
		return sendTarget{}, fmt.Errorf("đọc hóa đơn để gọi hãng: %w", err)
	case len(ent.CredentialEnc) == 0 || ent.CredentialUpdatedAt == nil:
		return sendTarget{}, errCheckSkip{reasonEntityGone}
	}
	if t.acc, t.provider, err = s.accountOf(tenantID, ent); err != nil {
		return sendTarget{}, err
	}
	t.credAt = *ent.CredentialUpdatedAt
	return t, nil
}

// documentOf dựng chứng từ gửi hãng từ hóa đơn và các dòng đã lưu.
func documentOf(inv store.IssueTargetRow, lines []store.ListInvoiceLinesRow) Document {
	d := Document{
		Ref: inv.Ref, Kind: inv.Kind, OriginRef: inv.OriginRef, PayMethod: inv.PayMethod, SoldAt: inv.SoldAt.UTC(),
		Total: inv.Total, Lines: make([]DocumentLine, 0, len(lines)),
		Buyer: DocumentBuyer{Name: inv.BuyerName, TaxCode: inv.BuyerTaxCode, Address: inv.BuyerAddress, Phone: inv.BuyerPhone},
	}
	for _, l := range lines {
		d.Lines = append(d.Lines, DocumentLine{
			Kind: l.Kind, Code: l.Code, Name: l.Name, Unit: l.Unit, Qty: int64(l.Qty), UnitPrice: l.UnitPrice, Amount: l.Amount,
		})
	}
	return d
}

// issueCommand là lệnh invoice.issue của Service s (commands.Handler, Looker, DoneHook, queue.TerminalHook).
type issueCommand struct{ s *Service }

func (issueCommand) Kind() queue.Kind { return IssueKind() }

// AutoRetryNotSent trả false: chắc chắn chưa gửi thì lệnh dead, hóa đơn về nháp chờ người bấm Phát hành lại.
func (issueCommand) AutoRetryNotSent() bool { return false }

// Execute (ngoài transaction) gửi hóa đơn của lệnh tới hãng. Lệnh của lần phát hành cũ, hóa đơn không còn Đang phát hành
// → rejected, không gọi hãng. Lần nào cũng hỏi hãng theo mã tham chiếu trước: hãng có thì nhận luôn kết quả đó, không
// gửi; hỏi không được (lỗi bất kỳ) thì không rõ, không gửi; chỉ khi hãng trả lời "chưa có" mới gửi.
func (c issueCommand) Execute(ctx context.Context, j queue.Job) (commands.Outcome, error) {
	p, ok := parseIssue(j)
	if !ok {
		return commands.Outcome{Status: commands.StatusRejected, Reason: reasonBadPayload}, nil
	}
	t, err := c.s.sendTarget(ctx, *j.TenantID, p.InvoiceID)
	if out, stop := targetOutcome(err); stop {
		return out, nil
	}
	if t.inv.Status != StatusIssuing || t.inv.IssueAttempt != p.Attempt {
		return commands.Outcome{Status: commands.StatusRejected, Reason: reasonStale}, nil
	}
	// Luôn hỏi trước khi gửi: không suy "chưa từng gửi" từ bộ đếm nào (chạy lại tay đặt lại số lượt của lệnh).
	iss, found, err := t.provider.Lookup(ctx, t.acc, t.inv.Ref)
	switch {
	case err != nil:
		return c.lookupFailed(ctx, *j.TenantID, p, t, err), nil
	case found:
		return doneOutcome(iss)
	}
	if iss, err = t.provider.Issue(ctx, t.acc, t.doc); err != nil {
		return c.failed(ctx, *j.TenantID, p, t, err), nil // lỗi của hãng đổi sang kết quả lệnh
	}
	return doneOutcome(iss)
}

// targetOutcome đổi lỗi của sendTarget sang kết quả lệnh (chưa gọi hãng): hóa đơn không còn → rejected; pháp nhân, hãng,
// mật khẩu không dùng được hay lỗi đọc → không rõ (in_doubt, hóa đơn giữ Đang phát hành): lệnh có thể đã gửi ở lượt trước
// mà chưa hỏi lại được, nên không được coi là "chưa gửi".
func targetOutcome(err error) (commands.Outcome, bool) {
	skip, isSkip := errors.AsType[errCheckSkip](err)
	switch {
	case err == nil:
		return commands.Outcome{}, false
	case isSkip && skip.reason == reasonInvoiceGone:
		return commands.Outcome{Status: commands.StatusRejected, Reason: skip.reason}, true
	case isSkip:
		return commands.Outcome{Status: commands.StatusUnknown, Reason: skip.reason}, true
	}
	return commands.Outcome{Status: commands.StatusUnknown, Reason: reasonReadFailed}, true
}

// lookupFailed là kết quả khi lần hỏi trước khi gửi lỗi. Không lỗi nào của lần hỏi được hiểu là "hãng chưa có": lệnh
// không rõ (in_doubt), hóa đơn giữ Đang phát hành, lịch tra lại hỏi tiếp. Riêng hãng không nhận tài khoản: pháp nhân sang
// auth_failed kèm lệnh cảnh báo; hóa đơn chưa từng có lần gửi không rõ kết quả (ô Lỗi chưa mang câu "chưa rõ kết quả",
// StartIssue đã xóa ô này) thì về nháp và lệnh rejected, để shop nhập tài khoản mới rồi phát hành lại (lần đó vẫn hỏi
// trước khi gửi); hóa đơn đã có lần gửi không rõ thì giữ in_doubt tới khi hỏi được.
func (c issueCommand) lookupFailed(ctx context.Context, tenantID uuid.UUID, p issuePayload, t sendTarget, err error) commands.Outcome {
	unknown := commands.Outcome{Status: commands.StatusUnknown, Reason: reasonLookupFailed}
	if !errors.Is(err, ErrAuthFailed) {
		return unknown
	}
	var settle func(context.Context, pgx.Tx) error
	if t.inv.ErrorText != textIssueUnknown {
		settle = func(ctx context.Context, tx pgx.Tx) error {
			return settleIssue(ctx, tx, tenantID, p, StatusDraft, textIssueAuth, EventIssueRejected)
		}
	}
	switch err := c.s.rejectAccount(ctx, tenantID, t, settle); {
	case err != nil:
		unknown.Reason = reasonSettleFailed
	case settle != nil:
		return commands.Outcome{Status: commands.StatusRejected, Reason: CodeAuthFailed}
	}
	return unknown
}

// settleTx chạy fn trong một transaction ngắn của tenantID với hạn riêng (không theo hạn của lời gọi hãng vừa hết).
func (s *Service) settleTx(ctx context.Context, tenantID uuid.UUID, fn func(context.Context, pgx.Tx) error) error {
	sctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), settleTimeout)
	defer cancel()
	if err := tenancy.WithTenant(sctx, s.d.DB, tenantID, func(tx pgx.Tx) error { return fn(sctx, tx) }); err != nil {
		return fmt.Errorf("ghi kết quả gọi hãng hóa đơn: %w", err)
	}
	return nil
}

// rejectAccount ghi "hãng không nhận tài khoản" trong một transaction ngắn, đúng thứ tự khóa ADR-46 nhóm 12e: pháp nhân
// sang auth_failed, rồi settle (nil: không đổi hóa đơn), cuối cùng lệnh cảnh báo vào platform.jobs khi pháp nhân vừa chuyển.
func (s *Service) rejectAccount(ctx context.Context, tenantID uuid.UUID, t sendTarget, settle func(context.Context, pgx.Tx) error) error {
	return s.settleTx(ctx, tenantID, func(ctx context.Context, tx pgx.Tx) error {
		changed, err := markAuthFailed(ctx, tx, t.acc.EntityID, t.credAt)
		if err != nil {
			return err
		}
		if settle != nil {
			if err := settle(ctx, tx); err != nil {
				return err
			}
		}
		if !changed {
			return nil
		}
		return enqueueAuthAlert(ctx, tx, s.d.Queue, tenantID, t.acc.EntityID)
	})
}

func doneOutcome(iss Issued) (commands.Outcome, error) {
	b, err := json.Marshal(issueResult{Number: iss.Number, TaxAuthCode: iss.TaxAuthCode, IssuedAt: iss.IssuedAt.UTC()})
	if err != nil {
		return commands.Outcome{}, fmt.Errorf("mã hóa kết quả phát hành: %w", err)
	}
	return commands.Outcome{Status: commands.StatusDone, Result: b}, nil
}

// failed phân loại lỗi hãng trả: chắc chắn chưa gửi → not_sent; hãng từ chối → ghi kết quả vào hóa đơn (và pháp nhân,
// khi hãng không nhận tài khoản) trong một transaction ngắn rồi rejected; còn lại là không rõ (in_doubt). Lý do của lệnh
// chỉ là mã: câu của hãng nằm ở ô Lỗi của hóa đơn, không vào platform.jobs.
func (c issueCommand) failed(ctx context.Context, tenantID uuid.UUID, p issuePayload, t sendTarget, err error) commands.Outcome {
	rejected, isRejected := errors.AsType[*RejectedError](err)
	switch {
	case errors.Is(err, ErrNotSent):
		return commands.Outcome{Status: commands.StatusNotSent, Reason: reasonNotSent}
	case !errors.Is(err, ErrRejected):
		return commands.Outcome{Status: commands.StatusUnknown, Reason: reasonUnknownResult}
	}
	status, msg, reason, auth := StatusTodo, textIssueRejected, reasonRejected, errors.Is(err, ErrAuthFailed)
	if isRejected {
		if rejected.Text != "" {
			msg = clip(rejected.Text, maxErrorText)
		}
		if reasonCodeRe.MatchString(rejected.Code) {
			reason = rejected.Code
		}
	}
	if auth {
		status, msg, reason = StatusDraft, textIssueAuth, CodeAuthFailed
	}
	settle := func(ctx context.Context, tx pgx.Tx) error {
		return settleIssue(ctx, tx, tenantID, p, status, msg, EventIssueRejected)
	}
	if auth {
		err = c.s.rejectAccount(ctx, tenantID, t, settle)
	} else {
		err = c.s.settleTx(ctx, tenantID, settle)
	}
	if err != nil { // hãng chắc chắn không tạo: lệnh dead, OnTerminal đưa hóa đơn về nháp
		return commands.Outcome{Status: commands.StatusNotSent, Reason: reasonSettleFailed}
	}
	return commands.Outcome{Status: commands.StatusRejected, Reason: reason}
}

// clip cắt s còn tối đa n ký tự.
func clip(s string, n int) string {
	r := []rune(s)
	return string(r[:min(len(r), n)])
}

// Lookup (commands.Looker, lịch tra lại lệnh in_doubt) hỏi hãng theo mã tham chiếu: hãng có → ghi Đã phát hành rồi
// done; hãng chắc chắn chưa có → not_sent (lệnh dead, OnTerminal đưa hóa đơn về nháp); không hỏi được, lệnh của lần phát
// hành cũ → unknown (giữ in_doubt). Hóa đơn đã phát hành bằng đường khác (Cập nhật thông tin) → done.
func (c issueCommand) Lookup(ctx context.Context, j queue.Job) (string, error) {
	p, ok := parseIssue(j)
	if !ok {
		return commands.StatusUnknown, nil
	}
	t, err := c.s.sendTarget(ctx, *j.TenantID, p.InvoiceID)
	if err != nil {
		return commands.StatusUnknown, nil // không hỏi được: giữ in_doubt, lượt tra sau hỏi lại
	}
	switch {
	case t.inv.Status == StatusIssued:
		return commands.StatusDone, nil
	case t.inv.Status != StatusIssuing || t.inv.IssueAttempt != p.Attempt:
		return commands.StatusUnknown, nil
	}
	iss, found, err := t.provider.Lookup(ctx, t.acc, t.inv.Ref)
	switch {
	case err != nil:
		return commands.StatusUnknown, nil // lỗi của hãng có thể mang dữ liệu người mua: không chép lên
	case !found:
		return commands.StatusNotSent, nil
	}
	err = tenancy.WithTenant(ctx, c.s.d.DB, *j.TenantID, func(tx pgx.Tx) error {
		return applyIssued(ctx, tx, *j.TenantID, p.InvoiceID, iss)
	})
	if err != nil {
		return commands.StatusUnknown, fmt.Errorf("ghi hóa đơn hãng đã phát hành: %w", err)
	}
	return commands.StatusDone, nil
}

// OnDone ghi số, ngày, mã cơ quan thuế trong transaction đổi lệnh sang done. result nil (done do tra lại): Lookup đã ghi.
func (issueCommand) OnDone(ctx context.Context, j queue.Job, result json.RawMessage, tx pgx.Tx) error {
	p, ok := parseIssue(j)
	if result == nil || !ok {
		return nil
	}
	var r issueResult
	if err := json.Unmarshal(result, &r); err != nil {
		return fmt.Errorf("đọc kết quả phát hành: %w", err)
	}
	return applyIssued(ctx, tx, *j.TenantID, p.InvoiceID, r.issued())
}

// OnTerminal (trong transaction đổi lệnh sang trạng thái kết thúc): in_doubt → hóa đơn giữ Đang phát hành, ghi câu "chưa
// rõ kết quả"; dead, expired → chắc chắn hãng chưa có (chưa gửi được, tra lại xác nhận chưa có) nên hóa đơn về nháp. Hóa
// đơn đã có kết quả (hãng từ chối đã ghi ở Execute, lệnh của lần phát hành cũ) thì không đổi gì.
func (issueCommand) OnTerminal(ctx context.Context, j queue.Job, status string, tx pgx.Tx) error {
	p, ok := parseIssue(j)
	if !ok {
		return nil
	}
	if status == queue.StatusInDoubt {
		return settleIssue(ctx, tx, *j.TenantID, p, StatusIssuing, textIssueUnknown, EventIssueUnknown)
	}
	return settleIssue(ctx, tx, *j.TenantID, p, StatusDraft, textIssueNotSent, EventIssueNotSent)
}

func text(s string) pgtype.Text { return pgtype.Text{String: s, Valid: s != ""} }
