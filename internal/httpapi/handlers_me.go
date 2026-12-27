package httpapi

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// errNoAuthUser: handler của route không công khai chạy mà ctx không có nhân viên (lỗi nối chuỗi, không phải lỗi
// của người gọi) → 500.
var errNoAuthUser = errors.New("httpapi: thiếu nhân viên đã xác thực trong ctx")

// GetMe (GET /api/v1/me, x-authenticated: chỉ cần đăng nhập, Task 315) trả nhân viên đang gọi và quyền có hiệu lực của họ,
// kèm tên, nhóm, kho (PQ-8). Mẫu đường đọc: hợp đồng → handler mỏng (AuthUser mà auth đã nạp, một câu đọc nhân viên) → kết quả.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetMe(ctx context.Context) (gen.GetMeRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	var s identity.StaffRow
	err := tenancy.WithTenant(ctx, h.d.DB, u.TenantID, func(tx pgx.Tx) (err error) {
		s, err = identity.GetStaff(ctx, tx, u.UserID)
		return err //nolint:wrapcheck // identity đã bọc
	}, db.TxAPIRead)
	if err != nil {
		return nil, fmt.Errorf("đọc nhân viên đang gọi: %w", err)
	}
	grants := make([]gen.Grant, 0, len(u.Grants))
	for _, g := range u.Grants {
		grants = append(grants, gen.Grant{
			Permission: string(g.Permission),
			Scope:      gen.Scope{Type: gen.ScopeType(g.Scope.Type), ID: g.Scope.ID},
		})
	}
	me := &gen.Me{
		UserId: u.UserID, Email: u.Email, Grants: grants, Warnings: []gen.ScopeWarning{},
		Username: gen.NewOptString(s.Username), DisplayName: gen.NewOptString(s.DisplayName),
		HasOwnPermissions: gen.NewOptBool(s.HasOwn), IsOwner: gen.NewOptBool(s.IsOwner),
	}
	me.RoleKey.SetToNull()
	me.RoleName.SetToNull()
	if s.RoleKey != "" {
		me.RoleKey.SetTo(s.RoleKey)
		me.RoleName.SetTo(s.RoleName)
	}
	me.WarehouseIds.SetToNull() // toàn shop
	if s.WarehouseIDs != nil {
		me.WarehouseIds.SetTo(s.WarehouseIDs)
	}
	if passwordMode(h.d) {
		me.AuthMode.SetTo(gen.MeAuthModePassword)
	}
	return me, nil
}
