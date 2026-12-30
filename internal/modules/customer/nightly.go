package customer

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/schedules"
)

// Hai lịch đêm của module (áp quy tắc nhãn, tính lại hạng) duyệt mọi khách gốc theo lô, mỗi lô một việc trong một
// transaction, lô đầy thì xếp lô kế.

const nightlyEvery = 86400 * time.Second

// batchSize đổi cỡ lô sang kiểu của câu SQL; ngoài 1 … 2^31−1 → ErrInvalidInput.
func batchSize(limit int) (int32, error) {
	if limit <= 0 || limit > math.MaxInt32 {
		return 0, ErrInvalidInput
	}
	return int32(limit), nil
}

// nightlyKind: việc của lịch đêm name (và các lô nối tiếp); quá một kỳ chưa chạy thì expired (kỳ sau duyệt lại từ đầu).
func nightlyKind(name string) queue.Kind {
	return queue.Kind{Name: "task." + name, Policy: queue.Policy{MaxAttempts: 3, ExpiresAfter: nightlyEvery}}
}

func nightlySchedule(name string) schedules.Schedule {
	return schedules.Schedule{Name: name, Every: nightlyEvery, PerTenant: true, Kind: nightlyKind(name)}
}

// nightlyPayload: kỳ của lịch (do schedules ghi) và gốc cuối của lô trước (nil: lô đầu).
type nightlyPayload struct {
	Slot  time.Time  `json:"slot"`
	After *uuid.UUID `json:"after,omitempty"`
}

// nightlyHandler chạy một lô run của lịch name; lô đầy thì ghi việc nối tiếp (cùng kỳ, after = gốc cuối) trong cùng tx.
type nightlyHandler struct {
	name  string
	run   func(ctx context.Context, tx pgx.Tx, after uuid.UUID, limit int, now time.Time) (last uuid.UUID, n int, err error)
	q     queue.JobQueue
	now   func() time.Time
	batch int
}

func (h nightlyHandler) Kind() queue.Kind { return nightlyKind(h.name) }

// Handle chạy một lô gốc; kết quả {"processed": n}.
func (h nightlyHandler) Handle(ctx context.Context, j queue.Job, tx pgx.Tx) (json.RawMessage, error) {
	var p nightlyPayload
	if err := json.Unmarshal(j.Payload, &p); err != nil || j.TenantID == nil {
		return nil, fmt.Errorf("việc %s: payload hoặc tenant không hợp lệ: %w", j.ID, queue.ErrPermanent)
	}
	after := uuid.Nil
	if p.After != nil {
		after = *p.After
	}
	last, n, err := h.run(ctx, tx, after, h.batch, h.now())
	if err != nil {
		return nil, err
	}
	if n == h.batch {
		next := nightlyPayload{Slot: p.Slot, After: &last}
		if _, _, err := h.q.Enqueue(ctx, tx, h.Kind(), queue.NewJob{
			TenantID: j.TenantID, Payload: next,
			DedupeKey: h.name + ":" + p.Slot.UTC().Format(time.RFC3339Nano) + ":" + last.String(),
		}); err != nil {
			return nil, fmt.Errorf("ghi lô nối tiếp của lịch %s: %w", h.name, err)
		}
	}
	out, err := json.Marshal(map[string]int{"processed": n})
	if err != nil {
		return nil, fmt.Errorf("mã hóa kết quả lịch %s: %w", h.name, err)
	}
	return out, nil
}

// runNightlySoon xếp ngay một lượt duyệt mọi khách của lịch name, như một kỳ của lịch; trả mã việc của lô đầu.
func (w Writer) runNightlySoon(ctx context.Context, tx pgx.Tx, name string, tenantID uuid.UUID, now time.Time) (uuid.UUID, error) {
	if err := w.check(); err != nil {
		return uuid.Nil, err
	}
	id, _, err := w.Queue.Enqueue(ctx, tx, nightlyKind(name), queue.NewJob{
		TenantID: &tenantID, Payload: nightlyPayload{Slot: now.UTC()}, DedupeKey: name + ":save:" + uuid.NewString(),
	})
	if err != nil {
		return uuid.Nil, fmt.Errorf("xếp lượt chạy ngay của lịch %s: %w", name, err)
	}
	return id, nil
}
