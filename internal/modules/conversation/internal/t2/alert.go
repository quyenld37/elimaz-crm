package t2

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/deps"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/observability/alertjobs"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// Loại cảnh báo của việc conversation.t2_alert.
const (
	alertMissing   = "missing"
	alertTruncated = "truncated"

	alertTimeout = 10 * time.Second
)

// alertPayload là payload việc cảnh báo: mã, tên Page (công khai), giờ khung, số đếm; không nội dung tin, không PSID.
type alertPayload struct {
	AccountID   uuid.UUID `json:"accountId"`
	PageName    string    `json:"pageName"`
	WindowStart time.Time `json:"windowStart"`
	Type        string    `json:"type"`
	Count       int       `json:"count"`
}

func alertKind() queue.Kind { return commands.CommandKind(AlertKind, 0, alertTimeout) }

// enqueueAlert ghi việc cảnh báo trong tx của OnDone (Alerter chỉ được gọi ở Execute, ngoài tx).
func (auditCommand) enqueueAlert(ctx context.Context, tx pgx.Tx, acc channel.ChannelAccount, windowStart time.Time, typ string,
	count int, dedupe string,
) error {
	tenant := acc.TenantID
	if _, _, err := queue.NewQueue().Enqueue(ctx, tx, alertKind(), queue.NewJob{
		TenantID: &tenant, DedupeKey: dedupe,
		Payload: alertPayload{AccountID: acc.ID, PageName: acc.Name, WindowStart: windowStart.UTC(), Type: typ, Count: count},
	}); err != nil {
		return fmt.Errorf("ghi việc cảnh báo đối chiếu tin nhắn: %w", err)
	}
	return nil
}

// alertCommand là việc conversation.t2_alert: gửi cảnh báo thường qua Alerter, ngoài transaction.
type alertCommand struct{ d deps.Deps }

func (alertCommand) Kind() queue.Kind       { return alertKind() }
func (alertCommand) AutoRetryNotSent() bool { return true }

// Execute: key "t2-missing:<mã Page>:<giờ đầu khung>" hay "t2-truncated:…", mức thường.
func (c alertCommand) Execute(ctx context.Context, j queue.Job) (commands.Outcome, error) {
	var p alertPayload
	if err := json.Unmarshal(j.Payload, &p); err != nil || p.AccountID == uuid.Nil || p.WindowStart.IsZero() {
		return commands.Outcome{Status: commands.StatusRejected, Reason: reasonBadPayload}, nil
	}
	ws := p.WindowStart.UTC().Format(time.RFC3339)
	var key, text string
	switch p.Type {
	case alertMissing:
		key = "t2-missing:" + p.AccountID.String() + ":" + ws
		text = fmt.Sprintf("Đối chiếu: %d tin có trên Meta mà chưa có trong CRM (Page %s, tài khoản %s, khung %s). "+
			"CRM đã hỏi bù.", p.Count, p.PageName, p.AccountID, ws)
	case alertTruncated:
		key = "t2-truncated:" + p.AccountID.String() + ":" + ws
		text = fmt.Sprintf("Đối chiếu: khung %s của Page %s (tài khoản %s) có hơn %d tin, chỉ kiểm %d tin đầu.",
			ws, p.PageName, p.AccountID, MaxChecked, p.Count)
	default:
		return commands.Outcome{Status: commands.StatusRejected, Reason: reasonBadPayload}, nil
	}
	return alertjobs.Notify(ctx, c.d.Alerter, slog.Default(), key, "normal", text), nil
}
