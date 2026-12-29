package care

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/conversation/internal/store"
	"elimaz.com.vn/crm/internal/modules/identity"
)

// Gift là một mã vừa tặng cho khách (hồ sơ gốc). Note là dữ liệu của khách: có mã.
type Gift struct {
	CustomerID uuid.UUID
	Note       string
}

// AddGiftTasks thêm việc báo mã trong hôm nay cho từng khách. Bên gọi đã bỏ khách không muốn liên hệ, không nhận quảng cáo.
func (w Writer) AddGiftTasks(ctx context.Context, tx pgx.Tx, u identity.AuthUser, gifts []Gift, now time.Time) error {
	customers, notes := make([]uuid.UUID, len(gifts)), make([]string, len(gifts))
	for i, g := range gifts {
		customers[i], notes[i] = g.CustomerID, g.Note
	}
	if _, err := store.New(tx).InsertGiftCareTasks(ctx, store.InsertGiftCareTasksParams{
		Customers: customers, Notes: notes, DueAt: dayEnd(now, 0), CreatedBy: u.UserID, Now: now,
	}); err != nil {
		return fmt.Errorf("thêm việc báo mã: %w", err)
	}
	return signal(ctx, tx, w.Bus, u.TenantID, uuid.Nil)
}
