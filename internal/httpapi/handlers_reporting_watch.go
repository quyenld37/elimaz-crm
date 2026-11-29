package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/reporting"
)

// Theo dõi sát 14 ngày sau mở bán (Task M7-26 = 271). Handler mỏng: mọi việc ở reporting (watch.go); lỗi đổi mã ở
// errors_reports.go. Đường ghi qua refusableWrite: lỗi nghiệp vụ không lưu vào khóa chống trùng. Audit: entity
// "launch_run" (lượt live), action reporting.watch.close.

// GetWatch (GET /api/v1/reports/watch, reporting.launch.read).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetWatch(ctx context.Context) (gen.GetWatchRes, error) {
	var w reporting.Watch
	if err := h.catalogRead(ctx, func(tx pgx.Tx) (err error) {
		w, err = reporting.GetWatch(ctx, tx, h.now())
		return err //nolint:wrapcheck // sentinel của reporting
	}); err != nil {
		return nil, fmt.Errorf("đọc theo dõi sát: %w", err)
	}
	return watchOut(w), nil
}

// CloseWatch (POST /api/v1/reports/watch/close, reporting.launch.decide, Idempotency-Key): chỉ người quyết của lượt
// live; chưa đủ tiêu chí → 409 exit_not_met. Ghi chú (văn bản tự do) không vào audit.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CloseWatch(ctx context.Context, _ *gen.CloseWatchRequest, _ gen.CloseWatchParams) (gen.CloseWatchRes, error) {
	out, err := h.refusableWrite(ctx, http.StatusOK, isReportsRefusal, "đóng theo dõi sát", func(tx pgx.Tx, u identity.AuthUser) (any, error) {
		w, err := reporting.CloseWatch(ctx, tx, u.UserID, h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của reporting
		}
		return watchOut(w), h.audit(ctx, tx, u, "reporting.watch.close", launchRunEntity, *w.RunID, nil,
			map[string]any{"daysSinceOpen": w.DaysSinceOpen, "consecutiveGreen": w.ConsecutiveGreen})
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.Watch), nil //nolint:forcetypeassert // change trên trả *gen.Watch
}

func watchOut(w reporting.Watch) *gen.Watch {
	days := make([]gen.WatchDay, 0, len(w.Days))
	for _, d := range w.Days {
		day, _ := time.Parse(time.DateOnly, d.Day)
		days = append(days, gen.WatchDay{
			Day: day, StockOk: optOf(d.StockOK, gen.NewOptBool), CodOk: optOf(d.CodOK, gen.NewOptBool),
			InDoubtOver24h: int32(d.InDoubtOver24h), DeadOpen: int32(d.DeadOpen), UrgentAlerts: int32(d.UrgentAlerts), //nolint:gosec // số đếm
			InboxP95Ms: optOf(d.InboxP95Ms, func(v int) gen.OptInt32 { return gen.NewOptInt32(int32(v)) }),                                  //nolint:gosec // p95 ≤ 5000
			MsgMissing: int32(d.MsgMissing), UnmatchedCarrierEvents: int32(d.UnmatchedCarrierEvents), LegacyReturns: int32(d.LegacyReturns), //nolint:gosec // số đếm
			AdjustmentsSinceOpening: int32(d.AdjustmentsSinceOpening), Orders: int32(d.Orders), Green: d.Green, //nolint:gosec // số đếm
		})
	}
	out := &gen.Watch{
		Days: days, DaysSinceOpen: int32(w.DaysSinceOpen), ConsecutiveGreen: int32(w.ConsecutiveGreen), ExitReady: w.ExitReady, //nolint:gosec // ≤ vài trăm
		ClosedAt: optOf(w.ClosedAt, gen.NewOptDateTime),
	}
	if w.RunID != nil {
		out.RunId = gen.NewOptUUID(*w.RunID)
	}
	return out
}
