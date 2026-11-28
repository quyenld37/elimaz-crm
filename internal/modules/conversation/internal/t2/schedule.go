package t2

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/deps"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/store"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// scheduleJob là việc của lịch AuditSchedule (theo tenant): mỗi Page active (kênh có adapter) một khung giờ.
type scheduleJob struct{ d deps.Deps }

// Kind: lỗi thì không chạy lại (giờ sau có việc mới), quá một kỳ chưa chạy thì expired.
func (scheduleJob) Kind() queue.Kind {
	return queue.Kind{Name: "task." + AuditSchedule, Policy: queue.Policy{MaxAttempts: 1, ExpiresAfter: auditEvery}}
}

// Handle ghi khung và lệnh đối chiếu; kết quả {"enqueued": n}.
func (j scheduleJob) Handle(ctx context.Context, job queue.Job, tx pgx.Tx) (json.RawMessage, error) {
	if job.TenantID == nil {
		return nil, fmt.Errorf("đối chiếu tin nhắn: việc của lịch thiếu tenant: %w", queue.ErrPermanent)
	}
	n, err := enqueueAudits(ctx, j.d, tx, *job.TenantID, j.d.Clock()().UTC())
	if err != nil {
		return nil, err
	}
	out, err := json.Marshal(map[string]int{"enqueued": n})
	if err != nil {
		return nil, fmt.Errorf("mã hóa kết quả đối chiếu tin nhắn: %w", err)
	}
	return out, nil
}

// auditPayload là payload của lệnh đối chiếu: chỉ mã khung (mã Page, giờ nằm trong dòng audit).
type auditPayload struct {
	AuditID uuid.UUID `json:"auditId"`
}

// auditCommandKind là Kind của lệnh đối chiếu (chạy ngoài transaction, hạn 6 giờ, mỗi lần 30 s).
func auditCommandKind() queue.Kind { return commands.CommandKind(AuditKind, auditExpiry, auditTimeout) }

// enqueueAudits ghi khung của now cho mỗi Page active có adapter; dòng đã có (lịch chạy lại trong giờ) không thêm lệnh.
func enqueueAudits(ctx context.Context, d deps.Deps, tx pgx.Tx, tenant uuid.UUID, now time.Time) (int, error) {
	accs, err := channel.ListAccounts(ctx, tx, nil)
	if err != nil {
		return 0, err //nolint:wrapcheck // channel đã bọc việc đang làm
	}
	start, end := Window(now)
	q := store.New(tx)
	n := 0
	for _, a := range accs {
		if a.Status != channel.StatusActive {
			continue
		}
		if _, ok := d.Registry.Lookup(a.Channel); !ok {
			continue
		}
		id, err := q.InsertDeliveryAudit(ctx, store.InsertDeliveryAuditParams{
			TenantID: tenant, ChannelAccountID: a.ID, WindowStart: start, WindowEnd: end,
		})
		if errors.Is(err, pgx.ErrNoRows) {
			continue // khung đã ghi
		}
		if err != nil {
			return n, fmt.Errorf("ghi khung đối chiếu: %w", err)
		}
		if _, _, err := d.Queue.Enqueue(ctx, tx, auditCommandKind(), queue.NewJob{
			TenantID: &tenant, Payload: auditPayload{AuditID: id}, DedupeKey: id.String(),
		}); err != nil {
			return n, fmt.Errorf("ghi lệnh đối chiếu tin nhắn: %w", err)
		}
		n++
	}
	return n, nil
}
