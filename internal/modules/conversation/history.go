package conversation

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/conversation/internal/history"
	"elimaz.com.vn/crm/internal/platform/datadeletion"
)

// Lịch sử tin cũ và hạn giữ hội thoại (Task 164, Q33, Q17).
const (
	// FetchHistoryKind là lệnh chỉ đọc lấy 20 tin gần nhất của hội thoại hộp thư mới.
	FetchHistoryKind = history.FetchHistoryKind
	// RetentionSchedule là lịch dọn hội thoại quá hạn giữ (CONVERSATION_RETENTION_MONTHS).
	RetentionSchedule = history.RetentionSchedule
)

// EraseCustomers là hàm dọn theo tenant xóa dữ liệu chat (tin, tệp, lịch sử sửa, ghi chú cuộc gọi, hẹn gọi lại) của
// khách đã dọn 30 ngày (Task 607; ADR-49 mục 6); cmd/crm nối vào lịch platform.cleanup_tenant kèm audit.
func EraseCustomers(ctx context.Context, tx pgx.Tx, now time.Time, audit datadeletion.ErasureAudit) (int64, error) {
	return history.EraseCustomers(ctx, tx, now, audit) //nolint:wrapcheck // history đã bọc
}
