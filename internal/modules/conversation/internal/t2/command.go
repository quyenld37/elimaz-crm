package t2

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/deps"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/store"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Lý do (last_error) của lệnh; không chứa token, nội dung tin.
const (
	reasonBadPayload  = "bad_payload"
	reasonNoAudit     = "audit_missing"
	reasonNoAccount   = "account_missing"
	reasonDisconnect  = "account_disconnected"
	reasonNoCreds     = "no_credentials"
	reasonCredsBroken = "credentials_unreadable"
	reasonNoAdapter   = "no_adapter"
	reasonReadFailed  = "read_failed"
)

func commandsOf(d deps.Deps) []commands.Handler {
	return []commands.Handler{auditCommand{d: d}, alertCommand{d: d}}
}

// auditResult là Outcome.Result của lệnh đối chiếu: mã ngoài (tin, comment) Meta có trong khung, tối đa MaxChecked.
type auditResult struct {
	IDs       []string `json:"ids"`
	Truncated bool     `json:"truncated,omitempty"`
	// Skipped: khung đã xong hay hỏng từ trước (lệnh chạy lại), không còn gì để ghi.
	Skipped bool `json:"skipped,omitempty"`
}

// auditCommand là lệnh chỉ đọc command.conversation.delivery_audit.
type auditCommand struct{ d deps.Deps }

func (auditCommand) Kind() queue.Kind       { return auditCommandKind() }
func (auditCommand) AutoRetryNotSent() bool { return true }

// Lookup: lệnh chỉ đọc, chạy lại không có tác dụng phụ → not_sent.
func (auditCommand) Lookup(context.Context, queue.Job) (string, error) {
	return commands.StatusNotSent, nil
}

// target là mọi thứ cần để đọc Meta, đọc trong một transaction ngắn chỉ đọc.
type target struct {
	audit store.GetDeliveryAuditRow
	acc   channel.ChannelAccount
	cred  channel.Credentials
}

// auditIDOf đọc mã khung từ payload của lệnh j; ok = false khi payload hỏng hay việc không có tenant.
func auditIDOf(j queue.Job) (uuid.UUID, bool) {
	var p auditPayload
	if err := json.Unmarshal(j.Payload, &p); err != nil || p.AuditID == uuid.Nil || j.TenantID == nil {
		return uuid.Nil, false
	}
	return p.AuditID, true
}

// load đọc khung, tài khoản, token; out khác nil là kết quả cuối Execute trả ngay.
func (c auditCommand) load(ctx context.Context, j queue.Job) (target, *commands.Outcome) {
	auditID, ok := auditIDOf(j)
	if !ok {
		return target{}, &commands.Outcome{Status: commands.StatusRejected, Reason: reasonBadPayload}
	}
	tg, reason := target{}, ""
	err := tenancy.WithTenant(ctx, c.d.DB, *j.TenantID, func(tx pgx.Tx) error {
		tg, reason = target{}, "" // chạy lại được
		a, err := store.New(tx).GetDeliveryAudit(ctx, auditID)
		if errors.Is(err, pgx.ErrNoRows) {
			reason = reasonNoAudit
			return nil
		}
		if err != nil {
			return fmt.Errorf("đọc khung đối chiếu: %w", err)
		}
		tg.audit = a
		if a.Status != "pending" {
			return nil
		}
		tg.acc, err = channel.Account(ctx, tx, a.ChannelAccountID)
		switch {
		case errors.Is(err, channel.ErrAccountNotFound):
			reason = reasonNoAccount
			return nil
		case err != nil:
			return err //nolint:wrapcheck // channel đã bọc việc đang làm
		case tg.acc.Status == channel.StatusDisconnected:
			reason = reasonDisconnect
			return nil
		}
		tg.cred, err = channel.CredentialsFor(ctx, tx, c.d.Keys, tg.acc.ID)
		reason = credentialReason(err)
		return nil
	})
	switch {
	case err != nil:
		return target{}, &commands.Outcome{Status: commands.StatusNotSent, Reason: reasonReadFailed}
	case reason != "":
		return target{}, &commands.Outcome{Status: commands.StatusRejected, Reason: reason}
	case tg.audit.Status != "pending":
		return target{}, &commands.Outcome{Status: commands.StatusDone, Result: mustJSON(auditResult{Skipped: true})}
	}
	return tg, nil
}

// credentialReason đổi lỗi đọc token sang lý do từ chối của lệnh ("" khi đọc được).
func credentialReason(err error) string {
	if err == nil {
		return ""
	}
	if errors.Is(err, channel.ErrNoCredentials) || errors.Is(err, channel.ErrNoKeyring) {
		return reasonNoCreds
	}
	return reasonCredsBroken
}

// Execute đọc tin, comment của khách trong khung từ Meta ngoài transaction (Backfill của adapter, chỉ đọc) và trả mã
// ngoài của chúng. Lỗi token, quyền, chính sách, lỗi vĩnh viễn → rejected (khung failed); lỗi còn lại → not_sent (đọc
// không có tác dụng phụ, thử lại tới hạn 6 giờ).
func (c auditCommand) Execute(ctx context.Context, j queue.Job) (commands.Outcome, error) {
	tg, out := c.load(ctx, j)
	if out != nil {
		return *out, nil
	}
	ad, ok := c.d.Registry.Get(tg.acc.Channel)
	if !ok {
		return commands.Outcome{Status: commands.StatusRejected, Reason: reasonNoAdapter}, nil
	}
	res, err := collect(ctx, ad, tg)
	tg.cred = channel.Credentials{}
	if err != nil {
		switch ad.ClassifyError(err) {
		case channel.ErrorAuth, channel.ErrorPolicy, channel.ErrorPermanent:
			return commands.Outcome{Status: commands.StatusRejected, Reason: reasonReadFailed}, nil
		default:
			return commands.Outcome{Status: commands.StatusNotSent, Reason: reasonReadFailed}, nil
		}
	}
	return commands.Outcome{Status: commands.StatusDone, Result: mustJSON(res)}, nil
}

// collect gom mã ngoài của tin khách (message.received) và comment khách thêm (comment.changed add) có giờ trong khung.
func collect(ctx context.Context, ad channel.MessagingAdapter, tg target) (auditResult, error) {
	res := auditResult{IDs: []string{}}
	seen := map[string]struct{}{}
	for ev, err := range ad.Backfill(ctx, tg.acc, tg.cred, tg.audit.WindowStart.Add(-sinceSlack)) {
		if err != nil {
			return auditResult{}, fmt.Errorf("đọc tin trong khung: %w", err)
		}
		if ev.OccurredAt.Before(tg.audit.WindowStart) || !ev.OccurredAt.Before(tg.audit.WindowEnd) {
			continue
		}
		id := externalIDOf(ev.Type, ev.Payload)
		if id == "" {
			continue
		}
		if _, dup := seen[id]; dup {
			continue
		}
		if len(res.IDs) >= MaxChecked {
			res.Truncated = true
			break
		}
		seen[id] = struct{}{}
		res.IDs = append(res.IDs, id)
	}
	return res, nil
}

func externalIDOf(typ string, payload json.RawMessage) string {
	switch typ {
	case channel.EventMessageReceived:
		var p channel.MessagePayload
		if json.Unmarshal(payload, &p) != nil {
			return ""
		}
		return p.MID
	case channel.EventCommentChanged:
		var p channel.CommentPayload
		if json.Unmarshal(payload, &p) != nil || p.Verb != "add" || p.FromPage {
			return ""
		}
		return p.CommentID
	}
	return ""
}

// OnDone (trong tx đổi lệnh sang done): khóa dòng khung, tìm mã đã có trong CRM, missing = mã Meta có − mã tìm thấy,
// ghi khung done. Thiếu tin → xếp lệnh hỏi bù (channel) và việc cảnh báo; quá 20.000 → việc cảnh báo "truncated". Không
// gọi Alerter trong tx (C21). Chạy lại được trong db.RetryTx; khung không còn pending (lệnh chạy lại) → không làm gì.
func (c auditCommand) OnDone(ctx context.Context, j queue.Job, result json.RawMessage, tx pgx.Tx) error {
	if len(result) == 0 || j.TenantID == nil {
		return nil
	}
	var res auditResult
	var p auditPayload
	if err := json.Unmarshal(result, &res); err != nil {
		return fmt.Errorf("đọc kết quả lệnh đối chiếu: %w", err)
	}
	if err := json.Unmarshal(j.Payload, &p); err != nil {
		return fmt.Errorf("đọc payload lệnh đối chiếu: %w", err)
	}
	if res.Skipped {
		return nil
	}
	q := store.New(tx)
	a, err := q.GetDeliveryAuditForUpdate(ctx, p.AuditID)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && a.Status != "pending") {
		return nil
	}
	if err != nil {
		return fmt.Errorf("khóa khung đối chiếu: %w", err)
	}
	found, err := q.ExistingExternalIDs(ctx, store.ExistingExternalIDsParams{ChannelAccountID: a.ChannelAccountID, Ids: res.IDs})
	if err != nil {
		return fmt.Errorf("đọc tin đã có trong CRM: %w", err)
	}
	missing := len(res.IDs) - len(found)
	n, err := q.FinishDeliveryAudit(ctx, store.FinishDeliveryAuditParams{
		ID: a.ID, Checked: int32(len(res.IDs)), Missing: int32(missing), //nolint:gosec // ≤ MaxChecked
		Truncated: res.Truncated, Now: c.d.Clock()().UTC(),
	})
	if err != nil {
		return fmt.Errorf("ghi kết quả đối chiếu: %w", err)
	}
	if n == 0 || (missing == 0 && !res.Truncated) {
		return nil
	}
	return c.followUp(ctx, tx, a, res, missing)
}

// followUp ghi việc theo sau một khung vừa done có thiếu tin hay bị cắt: lệnh hỏi bù và việc cảnh báo thiếu tin (thiếu
// tin), việc cảnh báo cắt (quá 20.000). Chỉ ghi việc; Alerter chỉ được gọi ở việc cảnh báo.
func (c auditCommand) followUp(ctx context.Context, tx pgx.Tx, a store.GetDeliveryAuditForUpdateRow, res auditResult, missing int) error {
	acc, err := channel.Account(ctx, tx, a.ChannelAccountID)
	if err != nil {
		return err //nolint:wrapcheck // channel đã bọc việc đang làm
	}
	if missing > 0 {
		if err := channel.EnqueueBackfill(ctx, tx, acc, a.WindowStart.Add(-sinceSlack), "t2:"+a.ID.String()); err != nil {
			return err //nolint:wrapcheck // channel đã bọc việc đang làm
		}
		if err := c.enqueueAlert(ctx, tx, acc, a.WindowStart, alertMissing, missing, "t2-missing:"+a.ID.String()); err != nil {
			return err
		}
	}
	if res.Truncated {
		return c.enqueueAlert(ctx, tx, acc, a.WindowStart, alertTruncated, len(res.IDs), "t2-truncated:"+a.ID.String())
	}
	return nil
}

// OnTerminal (lệnh expired, dead, in_doubt): khung đối chiếu failed (chỉ khi còn pending).
func (c auditCommand) OnTerminal(ctx context.Context, j queue.Job, _ string, tx pgx.Tx) error {
	var p auditPayload
	if err := json.Unmarshal(j.Payload, &p); err != nil || p.AuditID == uuid.Nil {
		return nil //nolint:nilerr // payload hỏng: không có khung để đánh dấu
	}
	if _, err := store.New(tx).FailDeliveryAudit(ctx, store.FailDeliveryAuditParams{ID: p.AuditID, Now: c.d.Clock()().UTC()}); err != nil {
		return fmt.Errorf("đánh dấu khung đối chiếu hỏng: %w", err)
	}
	return nil
}

func mustJSON(v any) json.RawMessage {
	b, err := json.Marshal(v)
	if err != nil {
		return json.RawMessage(`{}`)
	}
	return b
}
