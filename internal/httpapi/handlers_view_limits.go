package httpapi

import (
	"context"
	"errors"
	"fmt"
	"net/http"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/identity"
)

// Giới hạn xem đơn của shop (PR PQ-5, platform.settings khóa "identity.view_limits"); đọc và sửa cần
// identity.view_limits.manage (bảng route). Áp vào đơn ở order_view.go.

// GetViewLimits (GET /api/v1/identity/view-limits): chưa lưu → mọi công tắc tắt, version 0.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetViewLimits(ctx context.Context) (gen.GetViewLimitsRes, error) {
	var l identity.ViewLimits
	var version int64
	if err := h.catalogRead(ctx, func(tx pgx.Tx) (err error) {
		l, version, err = identity.GetViewLimits(ctx, tx)
		return err //nolint:wrapcheck // identity đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đọc giới hạn xem đơn: %w", err)
	}
	return viewLimitsOut(l, version), nil
}

// PutViewLimits (PUT /api/v1/identity/view-limits): thay cả cài đặt; version cũ → 409, số ngày ngoài 1..3650 → 422
// invalid_input. Audit ghi trước và sau.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) PutViewLimits(ctx context.Context, req *gen.ViewLimits, _ gen.PutViewLimitsParams) (gen.PutViewLimitsRes, error) {
	l := viewLimitsIn(req)
	out, err := h.refusableWrite(ctx, http.StatusOK, isViewLimitsRefusal, "ghi giới hạn xem đơn",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			before, _, err := identity.GetViewLimits(ctx, tx)
			if err != nil {
				return nil, err //nolint:wrapcheck // identity đã bọc
			}
			if err := identity.PutViewLimits(ctx, tx, u.UserID, req.Version, l); err != nil {
				return nil, err //nolint:wrapcheck // sentinel của identity
			}
			after, version, err := identity.GetViewLimits(ctx, tx)
			if err != nil {
				return nil, err //nolint:wrapcheck // identity đã bọc
			}
			return viewLimitsOut(after, version), h.audit(ctx, tx, u, "identity.view_limits.update", "identity.view_limits",
				u.TenantID, before.AuditFields(), after.AuditFields())
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.ViewLimits), nil //nolint:forcetypeassert // fn trên trả *gen.ViewLimits
}

func isViewLimitsRefusal(err error) bool {
	return errors.Is(err, identity.ErrViewLimits) || errors.Is(err, identity.ErrVersionConflict)
}

// viewLimitsIn: ô ngày null là 0 (để trống); số 0 người dùng gửi là sai nên đổi thành -1 cho Validate chặn.
func viewLimitsIn(in *gen.ViewLimits) identity.ViewLimits {
	days := func(v gen.NilInt32) int {
		n, ok := v.Get()
		switch {
		case !ok:
			return 0
		case n == 0:
			return -1
		}
		return int(n)
	}
	out := identity.ViewLimits{
		OwnOrders: in.OwnOrders, OwnOrdersDays: days(in.OwnOrdersDays), ByRole: map[string]identity.RoleDays{},
		SalesAssignedOnly: in.SalesAssignedOnly, OpenOtherOrders: in.OpenOtherOrders,
	}
	for key, r := range in.ByRole {
		out.ByRole[key] = identity.RoleDays{On: r.On, Days: days(r.Days)}
	}
	return out
}

func viewLimitsOut(l identity.ViewLimits, version int64) *gen.ViewLimits {
	days := func(n int) gen.NilInt32 {
		return gen.NilInt32{Value: int32n(n), Null: n == 0}
	}
	out := &gen.ViewLimits{
		OwnOrders: l.OwnOrders, OwnOrdersDays: days(l.OwnOrdersDays), ByRole: gen.ViewLimitsByRole{},
		SalesAssignedOnly: l.SalesAssignedOnly, OpenOtherOrders: l.OpenOtherOrders, Version: version,
	}
	for key, r := range l.ByRole {
		out.ByRole[key] = gen.ViewLimitRole{On: r.On, Days: days(r.Days)}
	}
	return out
}
