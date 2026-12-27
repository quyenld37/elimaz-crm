package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Bảng tích quyền của nhóm và quyền riêng từng người (PQ-4, ADR-50). Mọi route cần identity.roles.manage; luật ghi ở
// identity.SetRoleFunction, ResetRoles, SetOwnPermissions, ClearOwnPermissions.

// GetPermissionMatrix (GET /api/v1/identity/permission-matrix): mọi dòng chức năng và ô đang tích của từng nhóm.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetPermissionMatrix(ctx context.Context) (gen.GetPermissionMatrixRes, error) {
	return identityRead(ctx, h, "đọc bảng phân quyền", permissionMatrix)
}

// SetRoleFunction (PUT /api/v1/identity/roles/{key}/functions/{rowId}): tích hay bỏ tích một dòng của một nhóm.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) SetRoleFunction(ctx context.Context, req *gen.SetRoleFunctionRequest, params gen.SetRoleFunctionParams) (gen.SetRoleFunctionRes, error) {
	return identityWrite(ctx, h, http.StatusOK, "identity.role.function", "identity.role",
		func(tx pgx.Tx, u identity.AuthUser) (written[gen.PermissionMatrixRole], error) {
			c, err := identity.SetRoleFunction(ctx, tx, u, params.Key, req.Version, params.RowId, req.On)
			return roleRowsWritten(c), err
		})
}

// ResetPermissionMatrix (POST /api/v1/identity/permission-matrix/reset): mọi nhóm có cột về ô tích mặc định; mỗi nhóm có
// thay đổi một dòng audit. Trả lại cả bảng.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ResetPermissionMatrix(ctx context.Context, _ gen.ResetPermissionMatrixParams) (gen.ResetPermissionMatrixRes, error) {
	const action = "identity.role.reset"
	out, err := h.refusableWrite(ctx, http.StatusOK, isStaffRefusal, action, func(tx pgx.Tx, u identity.AuthUser) (any, error) {
		changes, err := identity.ResetRoles(ctx, tx, u)
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của identity
		}
		for _, c := range changes {
			if err := roleRowsWritten(c).record(ctx, tx, u, action, "identity.role"); err != nil {
				return nil, err
			}
		}
		return permissionMatrix(ctx, tx)
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.PermissionMatrix), nil //nolint:forcetypeassert // change ở trên luôn trả kiểu này
}

// ListStaffBasic (GET /api/v1/identity/users/basic): nhân viên cho tab Phân quyền, chỉ mã, tên hiển thị, nhóm, có quyền
// riêng, là chủ, trạng thái. Route riêng vì guard chỉ nhận một quyền mỗi route (như ListRolesToManage), và người chỉ quản
// lý phân quyền không được thấy email, kho.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListStaffBasic(ctx context.Context) (gen.ListStaffBasicRes, error) {
	return identityRead(ctx, h, "liệt kê nhân viên rút gọn", func(ctx context.Context, tx pgx.Tx) (*gen.ListStaffBasicOKApplicationJSON, error) {
		rows, err := identity.ListStaff(ctx, tx)
		if err != nil {
			return nil, err //nolint:wrapcheck // identity đã bọc
		}
		out := make(gen.ListStaffBasicOKApplicationJSON, 0, len(rows))
		for _, r := range rows {
			out = append(out, staffBasicOut(r))
		}
		return &out, nil
	})
}

// GetStaffPermissions (GET /api/v1/identity/staff/{id}/permissions): quyền riêng của một nhân viên và các dòng của nhóm.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetStaffPermissions(ctx context.Context, params gen.GetStaffPermissionsParams) (gen.GetStaffPermissionsRes, error) {
	return identityRead(ctx, h, "đọc quyền của nhân viên", func(ctx context.Context, tx pgx.Tx) (*gen.StaffPermissions, error) {
		p, err := identity.GetStaffPermissions(ctx, tx, params.ID)
		return staffPermissionsOut(p), err
	})
}

// SetStaffPermissions (PUT /api/v1/identity/staff/{id}/permissions): đặt quyền riêng; có hiệu lực từ yêu cầu kế tiếp.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) SetStaffPermissions(ctx context.Context, req *gen.SetStaffPermissionsRequest, params gen.SetStaffPermissionsParams) (gen.SetStaffPermissionsRes, error) {
	return h.ownWrite(ctx, func(tx pgx.Tx, u identity.AuthUser) (identity.OwnChange, error) {
		return identity.SetOwnPermissions(ctx, tx, u, params.ID, req.Version, req.Ticked)
	})
}

// ClearStaffPermissions (DELETE /api/v1/identity/staff/{id}/permissions?version=): bỏ quyền riêng, về theo nhóm.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ClearStaffPermissions(ctx context.Context, params gen.ClearStaffPermissionsParams) (gen.ClearStaffPermissionsRes, error) {
	return h.ownWrite(ctx, func(tx pgx.Tx, u identity.AuthUser) (identity.OwnChange, error) {
		return identity.ClearOwnPermissions(ctx, tx, u, params.ID, params.Version)
	})
}

func (h *handler) ownWrite(ctx context.Context, change func(tx pgx.Tx, u identity.AuthUser) (identity.OwnChange, error)) (*gen.StaffPermissions, error) {
	return identityWrite(ctx, h, http.StatusOK, "identity.user.permissions", "identity.user",
		func(tx pgx.Tx, u identity.AuthUser) (written[gen.StaffPermissions], error) {
			c, err := change(tx, u)
			w := written[gen.StaffPermissions]{entityID: c.After.ID, out: staffPermissionsOut(c.Result)}
			w.before, w.after = rowsAudit(staffAudit(c.Before), staffAudit(c.After), c.RowsBefore, c.RowsAfter)
			return w, err
		})
}

// identityRead chạy read trong tx chỉ đọc của tenant người gọi.
func identityRead[O any](ctx context.Context, h *handler, what string, read func(context.Context, pgx.Tx) (*O, error)) (*O, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	var out *O
	err := tenancy.WithTenant(ctx, h.d.DB, u.TenantID, func(tx pgx.Tx) (err error) {
		out, err = read(ctx, tx)
		return err
	}, db.TxAPIRead)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", what, err)
	}
	return out, nil
}

// permissionMatrix dựng bảng: mọi dòng của identity.Functions; nhóm theo thứ tự của DefaultRoles, trừ Chủ.
func permissionMatrix(ctx context.Context, tx pgx.Tx) (*gen.PermissionMatrix, error) {
	roles, err := identity.ListRoles(ctx, tx)
	if err != nil {
		return nil, err //nolint:wrapcheck // identity đã bọc
	}
	functions := identity.Functions()
	out := &gen.PermissionMatrix{
		Rows:  make([]gen.PermissionMatrixRow, 0, len(functions)),
		Roles: make([]gen.PermissionMatrixRole, 0, len(identity.DefaultRoles)),
	}
	for _, f := range functions {
		row := gen.PermissionMatrixRow{ID: f.ID, Level: int32(f.Level), Name: f.Name, State: gen.PermissionMatrixRowState(f.State)} //nolint:gosec // cấp 1 tới 3
		row.ParentId.SetToNull()
		if f.ParentID != "" {
			row.ParentId.SetTo(f.ParentID)
		}
		out.Rows = append(out.Rows, row)
	}
	for _, d := range identity.DefaultRoles {
		i := slices.IndexFunc(roles, func(r identity.RoleRow) bool { return r.Key == d.Key })
		if d.Key != identity.RoleKeyOwner && i >= 0 {
			out.Roles = append(out.Roles, *matrixRoleOut(roles[i]))
		}
	}
	return out, nil
}

func matrixRoleOut(r identity.RoleRow) *gen.PermissionMatrixRole {
	return &gen.PermissionMatrixRole{
		Key: r.Key, Name: r.Name, Version: r.Version, Ticked: identity.TickedRows(r.Permissions), HasColumn: identity.HasColumn(r.Key),
	}
}

func staffBasicOut(r identity.StaffRow) gen.StaffBasic {
	out := gen.StaffBasic{ID: r.ID, DisplayName: r.DisplayName, HasOwnPermissions: r.HasOwn, IsOwner: r.IsOwner, Status: gen.StaffBasicStatus(r.Status)}
	out.RoleKey.SetToNull()
	if r.RoleKey != "" {
		out.RoleKey.SetTo(r.RoleKey)
	}
	return out
}

func staffPermissionsOut(p identity.StaffPermissions) *gen.StaffPermissions {
	return &gen.StaffPermissions{Own: p.Own, Role: p.Role, Version: p.Version, ExtraKeys: p.ExtraKeys, MissingKeys: p.MissingKeys}
}

// roleRowsWritten: kết quả đổi ô tích của một nhóm; audit như roleAudit kèm các dòng (rowsAudit).
func roleRowsWritten(c identity.RoleChange) written[gen.PermissionMatrixRole] {
	w := written[gen.PermissionMatrixRole]{entityID: c.After.ID, out: matrixRoleOut(c.After)}
	w.before, w.after = rowsAudit(roleAudit(c.Before), roleAudit(c.After), identity.TickedRows(c.Before.Permissions), identity.TickedRows(c.After.Permissions))
	return w
}

// rowsAudit thêm vào trạng thái trước và sau các dòng có hiệu lực (rows), và vào trạng thái sau các dòng vừa bật (rowsOn),
// vừa tắt (rowsOff).
func rowsAudit(before, after map[string]any, rowsBefore, rowsAfter []string) (map[string]any, map[string]any) {
	before["rows"], after["rows"] = rowsBefore, rowsAfter
	after["rowsOn"], after["rowsOff"] = missingFrom(rowsBefore, rowsAfter), missingFrom(rowsAfter, rowsBefore)
	return before, after
}

// missingFrom trả các phần tử của b không có trong a.
func missingFrom(a, b []string) []string {
	out := []string{}
	for _, v := range b {
		if !slices.Contains(a, v) {
			out = append(out, v)
		}
	}
	return out
}

// roleConflictBody: thân 409 version_conflict của setRoleFunction kèm bản mới của nhóm, để màn cập nhật cột đó.
func roleConflictBody(e *identity.RoleConflictError) errorBody {
	raw, err := json.Marshal(matrixRoleOut(e.Current))
	if err != nil {
		return errorBody{Error: codeVersionConflict}
	}
	return errorBody{Error: codeVersionConflict, Role: raw}
}
