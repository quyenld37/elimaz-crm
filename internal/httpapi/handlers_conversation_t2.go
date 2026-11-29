package httpapi

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/conversation"
	"elimaz.com.vn/crm/internal/modules/identity"
)

// Hộp chat: báo cáo chạy chỉ xem T2 (MO03, Task 266).

// GetT2Report (GET /api/v1/channels/{id}/t2-report, conversation.t2.read trên Page): báo cáo từng ngày giờ Việt Nam từ
// from tới to (tối đa 31 ngày): đối chiếu tin mỗi giờ, p95 tin tới màn, gửi bị chặn, Page chỉ xem cả ngày, kèm 7 ngày
// liền gần nhất đều đạt. from sau to → 400 bad_date; quá 31 ngày → 400 range_too_long; Page không có hay người gọi
// không có quyền ở Page → 404.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetT2Report(ctx context.Context, params gen.GetT2ReportParams) (gen.GetT2ReportRes, error) {
	var r conversation.T2Report
	if err := h.inventoryRead(ctx, func(tx pgx.Tx, u identity.AuthUser) (err error) {
		r, err = conversation.GetT2Report(ctx, tx, h.d.DB, u, params.ID, params.From, params.To)
		return err //nolint:wrapcheck // conversation đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đọc báo cáo T2: %w", err)
	}
	out := &gen.T2Report{Days: make([]gen.T2Day, 0, len(r.Days)), Pass7Days: r.Pass7Days}
	for _, d := range r.Days {
		day, err := time.Parse(time.DateOnly, d.Day)
		if err != nil {
			return nil, fmt.Errorf("ngày báo cáo T2 %q: %w", d.Day, err)
		}
		out.Days = append(out.Days, gen.T2Day{
			Day: day, AuditsExpected: int32(d.AuditsExpected), AuditsDone: int32(d.AuditsDone), AuditsFailed: int32(d.AuditsFailed), //nolint:gosec // ≤ 24
			Checked: int32(d.Checked), Missing: int32(d.Missing), P95Ms: d.P95Ms, ReadOnlyAllDay: d.ReadOnlyAllDay, //nolint:gosec // ≤ 20.000 × 24
			BlockedSends: d.BlockedSends, Pass: d.Pass,
		})
	}
	return out, nil
}
