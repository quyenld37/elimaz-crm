package invoice

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/invoice/internal/store"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// Cảnh báo "hãng hóa đơn không nhận tài khoản" (plan hoa-don-dien-tu-may-chu, PR HD-4; mẫu cảnh báo khóa API hãng vận
// chuyển của fulfillment): lệnh phát hành bị hãng từ chối tài khoản thì pháp nhân sang auth_failed và ghi một lệnh
// invoice.auth_alert; cmd/crm nối lệnh này với Alerter chung. Tin chỉ có mã pháp nhân và khóa hãng.

const (
	// AuthAlertKind là tên loại lệnh gửi cảnh báo hãng hóa đơn không nhận tài khoản (key invoice-auth:<pháp nhân>).
	AuthAlertKind    = "invoice.auth_alert"
	authAlertTimeout = 20 * time.Second
	alertSeverity    = "normal"
	reasonNoAlerter  = "alerter_missing"
	reasonAlertError = "alert_failed"
)

// Notifier gửi một cảnh báo vận hành (observability.Alerter thỏa interface này; cmd/crm nối).
type Notifier interface {
	Notify(ctx context.Context, key, severity, text string) error
}

type authAlertPayload struct {
	EntityID uuid.UUID `json:"entityId"`
}

func authAlertKind() queue.Kind { return commands.CommandKind(AuthAlertKind, 0, authAlertTimeout) }

// markAuthFailed đưa pháp nhân id sang auth_failed trong tx khi tài khoản chưa đổi từ mốc credAt; changed false khi pháp
// nhân đã auth_failed hoặc tài khoản đã được nhập lại (không đổi gì).
func markAuthFailed(ctx context.Context, tx pgx.Tx, id uuid.UUID, credAt time.Time) (changed bool, err error) {
	n, err := store.New(tx).MarkEntityAuthFailed(ctx, store.MarkEntityAuthFailedParams{ID: id, CredentialUpdatedAt: &credAt})
	if err != nil {
		return false, fmt.Errorf("đánh dấu pháp nhân auth_failed: %w", err)
	}
	return n == 1, nil
}

// enqueueAuthAlert ghi lệnh cảnh báo cho pháp nhân id trong tx (platform.jobs, sau mọi bảng của module).
func enqueueAuthAlert(ctx context.Context, tx pgx.Tx, jq queue.JobQueue, tenantID, id uuid.UUID) error {
	nonce, err := uuid.NewV7()
	if err != nil {
		return fmt.Errorf("sinh khóa lệnh cảnh báo: %w", err)
	}
	if _, _, err := jq.Enqueue(ctx, tx, authAlertKind(), queue.NewJob{
		TenantID: &tenantID, Payload: authAlertPayload{EntityID: id}, DedupeKey: "auth:" + id.String() + ":" + nonce.String(),
	}); err != nil {
		return fmt.Errorf("ghi lệnh cảnh báo tài khoản hãng hóa đơn: %w", err)
	}
	return nil
}

// authAlertCommand là lệnh AuthAlertKind: gửi tin qua notifier, lỗi thì ghi log bằng logger.
type authAlertCommand struct {
	notifier Notifier
	logger   *slog.Logger
}

// NewAuthAlertCommand trả lệnh AuthAlertKind: Notify(key "invoice-auth:<pháp nhân>", normal). Notify lỗi → log một lần ở
// đây (logger nil: không log), not_sent và tự gửi lại; n nil → rejected alerter_missing.
func NewAuthAlertCommand(n Notifier, logger *slog.Logger) commands.Handler { //nolint:ireturn // Runner nhận Handler
	return authAlertCommand{notifier: n, logger: logger}
}

func (authAlertCommand) AutoRetryNotSent() bool { return true }
func (authAlertCommand) Kind() queue.Kind       { return authAlertKind() }

func (a authAlertCommand) Execute(ctx context.Context, j queue.Job) (commands.Outcome, error) {
	var p authAlertPayload
	switch err := json.Unmarshal(j.Payload, &p); {
	case err != nil || p.EntityID == uuid.Nil:
		return commands.Outcome{Status: commands.StatusRejected, Reason: reasonBadPayload}, nil
	case a.notifier == nil:
		return commands.Outcome{Status: commands.StatusRejected, Reason: reasonNoAlerter}, nil
	}
	msg := fmt.Sprintf("Hãng hóa đơn điện tử không nhận tài khoản của pháp nhân %s: nhập lại mật khẩu ở tab Cài đặt rồi kiểm kết nối", p.EntityID)
	if err := a.notifier.Notify(ctx, "invoice-auth:"+p.EntityID.String(), alertSeverity, msg); err != nil {
		if a.logger != nil {
			a.logger.WarnContext(ctx, "gửi cảnh báo tài khoản hãng hóa đơn lỗi", slog.String("entity_id", p.EntityID.String()),
				slog.String("error", queue.ErrorText(err)))
		}
		return commands.Outcome{Status: commands.StatusNotSent, Reason: reasonAlertError}, nil
	}
	return commands.Outcome{Status: commands.StatusDone}, nil
}
