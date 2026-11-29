package httpapi

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/identity"
)

// Cầu dao tự gửi theo hãng trên màn (Task 602): đọc trạng thái (fulfillment.auto_dispatch.manage) và mở lại bằng tay
// (fulfillment.auto_dispatch.go_live = chỉ Chủ; quyền kiểm ở middleware theo x-permission). Audit ghi cùng tx.

// GetAutoDispatchBreakers (GET /api/v1/fulfillment-auto-dispatch/breakers).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetAutoDispatchBreakers(ctx context.Context) (gen.GetAutoDispatchBreakersRes, error) {
	var rows []fulfillment.BreakerState
	if err := h.catalogRead(ctx, func(tx pgx.Tx) (err error) {
		rows, err = fulfillment.ReadAutoDispatchBreakers(ctx, tx)
		return err //nolint:wrapcheck // fulfillment đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đọc cầu dao tự gửi: %w", err)
	}
	now := time.Now().UTC()
	out := &gen.AutoDispatchBreakerList{
		Items:     make([]gen.AutoDispatchBreaker, 0, len(rows)),
		Threshold: fulfillment.BreakerThreshold, OpenForMinutes: int32(fulfillment.BreakerOpenFor / time.Minute),
	}
	for _, b := range rows {
		out.Items = append(out.Items, *breakerOut(b, now))
	}
	return out, nil
}

// ResetAutoDispatchBreaker (POST /api/v1/fulfillment-auto-dispatch/breakers/{carrierKey}/reset): đóng cầu dao của hãng.
// Hãng chưa có dòng là câu trả lời không đổi gì: không lưu vào khóa chống trùng.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ResetAutoDispatchBreaker(ctx context.Context, params gen.ResetAutoDispatchBreakerParams) (gen.ResetAutoDispatchBreakerRes, error) {
	out, err := h.refusableWrite(ctx, http.StatusOK, isBreakerRefusal, "mở lại cầu dao tự gửi",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			before, err := fulfillment.ResetAutoDispatchBreaker(ctx, tx, params.CarrierKey)
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của fulfillment
			}
			if err := h.audit(ctx, tx, u, "fulfillment.auto_dispatch.breaker_reset", "fulfillment.auto_dispatch_breaker", u.TenantID,
				map[string]any{"carrier": before.CarrierKey, "failures": before.Failures, "lastFailure": before.LastFailure},
				map[string]any{"carrier": before.CarrierKey, "failures": 0}); err != nil {
				return nil, err
			}
			return breakerOut(fulfillment.BreakerState{CarrierKey: before.CarrierKey}, time.Now().UTC()), nil
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.AutoDispatchBreaker), nil //nolint:forcetypeassert // fn trên trả *gen.AutoDispatchBreaker
}

func isBreakerRefusal(err error) bool { return errors.Is(err, fulfillment.ErrBreakerNotFound) }

func breakerOut(b fulfillment.BreakerState, now time.Time) *gen.AutoDispatchBreaker {
	out := &gen.AutoDispatchBreaker{
		CarrierKey: b.CarrierKey, Status: gen.AutoDispatchBreakerStatus(b.Status(now)),
		Failures: int32(min(b.Failures, 1<<30)), //nolint:gosec // đã chặn
	}
	if b.OpenedAt != nil {
		out.OpenedAt = gen.NewOptDateTime(*b.OpenedAt)
	}
	if b.OpenUntil != nil {
		out.OpenUntil = gen.NewOptDateTime(*b.OpenUntil)
	}
	if b.LastFailure != "" {
		out.LastFailure = gen.NewOptString(b.LastFailure)
	}
	return out
}
