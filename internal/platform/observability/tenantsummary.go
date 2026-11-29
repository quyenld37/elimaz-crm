package observability

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/internal/store"
)

// OpsSummary là số liệu vận hành của một ngày cho theo dõi sát sau mở bán (kế hoạch M7, Task 271). Chỉ số đếm.
type OpsSummary struct {
	// InDoubtOver24h: việc của shop đang in_doubt từ ít nhất 24 giờ trước cuối khoảng.
	InDoubtOver24h int
	// DeadOpen: việc dead của shop tạo trước cuối khoảng (dead không tự hết).
	DeadOpen int
	// UrgentAlerts: cảnh báo gấp gửi trong khoảng, toàn hệ thống (cảnh báo không thuộc shop nào).
	UrgentAlerts int
}

// TenantOpsSummary đọc OpsSummary của shop tenantID cho khoảng [from, to). Hàm công khai của platform để module (reporting)
// không đọc bảng platform trực tiếp. to nên là cuối ngày đã qua: số in_doubt đo theo trạng thái hiện tại của việc.
//
// Khi nào không dùng: cần số cả hệ thống hiện tại thì dùng Summary.
func TenantOpsSummary(ctx context.Context, d *db.DB, tenantID uuid.UUID, from, to time.Time) (OpsSummary, error) {
	r, err := store.New(d.Pool).TenantOpsDay(ctx, store.TenantOpsDayParams{
		WantTenant: tenantID, FromAt: from.UTC(), ToAt: to.UTC(),
	})
	if err != nil {
		return OpsSummary{}, fmt.Errorf("đọc số liệu vận hành của shop: %w", err)
	}
	return OpsSummary{InDoubtOver24h: int(r.InDoubtOver24h), DeadOpen: int(r.DeadOpen), UrgentAlerts: int(r.UrgentAlerts)}, nil
}
