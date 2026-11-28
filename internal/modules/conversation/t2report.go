package conversation

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/conversation/internal/access"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/t2"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/db"
)

// Báo cáo chạy chỉ xem T2 (Task 266, MO03; hiện thực ở internal/t2).
type (
	// T2Day là kết quả một ngày giờ Việt Nam của báo cáo T2.
	T2Day = t2.Day
	// T2Report là báo cáo T2 của một Page: các ngày và Pass7Days (7 ngày cuối đều đạt).
	T2Report = t2.ReportResult
)

// Lỗi của báo cáo T2.
var (
	// ErrT2BadRange: from sau to (400 bad_date).
	ErrT2BadRange = t2.ErrBadRange
	// ErrT2RangeTooLong: khoảng quá 31 ngày (400 range_too_long).
	ErrT2RangeTooLong = t2.ErrRangeTooLong
)

const permT2Read identity.Permission = "conversation.t2.read"

// GetT2Report dựng báo cáo T2 của Page accID cho các ngày từ ngày của from tới ngày của to (giờ Việt Nam, tối đa 31
// ngày): đối chiếu tin mỗi giờ, p95 tin tới màn, số lần gửi bị chặn, Page chỉ xem cả ngày. Người gọi cần
// conversation.t2.read trên Page (không có → access.ErrNotFound như Page không tồn tại). d đọc chỉ số của hệ thống.
func GetT2Report(ctx context.Context, tx pgx.Tx, d *db.DB, u identity.AuthUser, accID uuid.UUID, from, to time.Time) (T2Report, error) {
	if err := access.Require(u, permT2Read, accID); err != nil {
		return T2Report{}, err //nolint:wrapcheck // access đã bọc việc đang làm
	}
	return t2.Report(ctx, tx, d, accID, from, to) //nolint:wrapcheck // t2 đã bọc việc đang làm
}
