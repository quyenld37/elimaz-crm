package identity

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/identity/internal/store"
)

// ErrFunctionLocked là lỗi khi dòng của bảng tích là dòng tiêu đề, đang khóa hay đang chờ: không tích, không bỏ tích được.
var ErrFunctionLocked = errors.New("identity: chức năng này chưa tích được")

// RoleConflictError là ErrVersionConflict của SetRoleFunction, kèm bản mới của nhóm để màn cập nhật cột mà không tải lại.
type RoleConflictError struct{ Current RoleRow }

func (e *RoleConflictError) Error() string {
	return fmt.Sprintf("nhóm %s đang ở version %d: %v", e.Current.Key, e.Current.Version, ErrVersionConflict)
}

// Unwrap để errors.Is(err, ErrVersionConflict) đúng.
func (*RoleConflictError) Unwrap() error { return ErrVersionConflict }

// SetRoleFunction bật (on) hay tắt dòng rowID của nhóm roleKey khi version còn khớp; version tăng 1, customized = true. Quyền
// của nhóm tính lại toàn bộ từ các dòng đang tích, nên khóa kèm dùng chung chỉ mất khi không còn dòng nào cần, và khóa không
// thuộc dòng đang tích nào thì bỏ. Luật (vùng rủi ro cao), theo thứ tự:
//  1. actor không có identity.roles.manage → ErrGrantExceedsActor;
//  2. dòng lạ → ErrInvalidInput; dòng tiêu đề, khóa hay chờ → ErrFunctionLocked;
//  3. nhóm Chủ → ErrOwnerRoleLocked; nhóm lạ hay không có cột → ErrRoleNotFound; version khác → *RoleConflictError;
//  4. actor, đọc lại sau khi đã khóa dòng nhóm: bị khóa → ErrLocked; không còn quyền quản nhóm, hay thiếu một quyền được
//     thêm vào nhóm → ErrGrantExceedsActor (nên không ai tự nâng quyền qua nhóm mình đang ở). Quyền bớt đi không xét.
//
// Khóa: dòng roles FOR UPDATE → role_permissions (ADR-46 nhóm 2), không khóa users.
func SetRoleFunction(ctx context.Context, tx pgx.Tx, actor AuthUser, roleKey string, version int64, rowID string, on bool) (RoleChange, error) {
	if !Can(actor, permRolesManage, nil) {
		return RoleChange{}, ErrGrantExceedsActor
	}
	if err := checkRows([]string{rowID}); err != nil {
		return RoleChange{}, err
	}
	switch {
	case roleKey == RoleKeyOwner:
		return RoleChange{}, ErrOwnerRoleLocked
	case !HasColumn(roleKey):
		return RoleChange{}, ErrRoleNotFound
	}
	role, err := findRole(ctx, tx, ErrRoleNotFound, func(r RoleRow) bool { return r.Key == roleKey })
	if err != nil {
		return RoleChange{}, err
	}
	q := store.New(tx)
	before, err := lockRole(ctx, tx, q, role.ID, version)
	if errors.Is(err, ErrVersionConflict) {
		current, err := getRole(ctx, tx, role.ID)
		if err != nil {
			return RoleChange{}, err
		}
		return RoleChange{}, &RoleConflictError{Current: current}
	}
	if err != nil {
		return RoleChange{}, err
	}
	fresh, err := checkRolesManager(ctx, q, actor)
	if err != nil {
		return RoleChange{}, err
	}
	ticked := slices.DeleteFunc(TickedRows(before.Permissions), func(id string) bool { return id == rowID })
	if on {
		ticked = append(ticked, rowID)
	}
	want := PermissionsOf(ticked)
	if !addsWithin(fresh, before.Permissions, want) {
		return RoleChange{}, ErrGrantExceedsActor
	}
	if err := writeRolePermissions(ctx, q, actor.TenantID, before, want); err != nil {
		return RoleChange{}, err
	}
	if _, err := q.UpdateRoleRow(ctx, store.UpdateRoleRowParams{ID: role.ID, Name: before.Name}); err != nil {
		return RoleChange{}, fmt.Errorf("sửa nhóm quyền: %w", err)
	}
	after, err := getRole(ctx, tx, role.ID)
	if err != nil {
		return RoleChange{}, err
	}
	return RoleChange{Before: before, After: after}, nil
}

// ResetRoles đưa mọi nhóm có cột về quyền mẫu và bỏ cờ customized (nhóm lại nhận quyền mẫu mới khi đồng bộ); quyền riêng,
// nhóm Chủ và nhóm không cột giữ nguyên. Trả các nhóm có thay đổi, version của chúng tăng 1; nhóm đang đúng mẫu thì không
// ghi. Luật như SetRoleFunction: identity.roles.manage, và actor đọc lại sau khi đã khóa các nhóm phải có mọi quyền được
// thêm vào nhóm nào đó, không thì ErrGrantExceedsActor (không lấy lại được quyền chủ đã gỡ khỏi nhóm của mình).
func ResetRoles(ctx context.Context, tx pgx.Tx, actor AuthUser) ([]RoleChange, error) {
	if !Can(actor, permRolesManage, nil) {
		return nil, ErrGrantExceedsActor
	}
	defaults := map[string][]Permission{}
	for _, r := range DefaultRoles {
		if HasColumn(r.Key) {
			defaults[r.Key] = r.Permissions
		}
	}
	q := store.New(tx)
	if _, err := q.LockRolesByKey(ctx, slices.Sorted(maps.Keys(defaults))); err != nil {
		return nil, fmt.Errorf("khóa các nhóm quyền: %w", err)
	}
	fresh, err := checkRolesManager(ctx, q, actor)
	if err != nil {
		return nil, err
	}
	roles, err := ListRoles(ctx, tx)
	if err != nil {
		return nil, err
	}
	changed := map[uuid.UUID]RoleRow{}
	for _, r := range roles {
		want, ok := defaults[r.Key]
		if !ok || !r.Customized && samePermissions(r.Permissions, want) {
			continue
		}
		if err := resetRole(ctx, q, fresh, r, want); err != nil {
			return nil, err
		}
		changed[r.ID] = r
	}
	if roles, err = ListRoles(ctx, tx); err != nil {
		return nil, err
	}
	out := make([]RoleChange, 0, len(changed))
	for _, r := range roles {
		if before, ok := changed[r.ID]; ok {
			out = append(out, RoleChange{Before: before, After: r})
		}
	}
	return out, nil
}

// resetRole đưa một nhóm đã khóa dòng về quyền mẫu want, theo luật không cấp quá quyền của actor.
func resetRole(ctx context.Context, q *store.Queries, actor AuthUser, r RoleRow, want []Permission) error {
	if !addsWithin(actor, r.Permissions, want) {
		return ErrGrantExceedsActor
	}
	if err := writeRolePermissions(ctx, q, actor.TenantID, r, want); err != nil {
		return err
	}
	if err := q.ResetRoleRow(ctx, r.ID); err != nil {
		return fmt.Errorf("khởi tạo nhóm quyền %s: %w", r.Key, err)
	}
	return nil
}

// StaffPermissions là quyền riêng và quyền nhóm của một nhân viên, theo mã dòng của bảng tích. Own nil: theo nhóm; rỗng:
// không quyền nào. ExtraKeys: khóa quyền riêng đang có hiệu lực mà không dòng nào của Own thể hiện; MissingKeys: khóa kèm
// của các dòng ở Own mà người đó chưa có. Hai danh sách này chỉ khác rỗng ở người chuyển từ mô hình cũ, và mất đi khi lưu
// lại quyền riêng.
type StaffPermissions struct {
	Own, Role              []string
	ExtraKeys, MissingKeys []string
	Version                int64
}

// GetStaffPermissions trả quyền riêng và quyền nhóm của userID; không có nhân viên → ErrStaffNotFound.
func GetStaffPermissions(ctx context.Context, tx pgx.Tx, userID uuid.UUID) (StaffPermissions, error) {
	s, err := GetStaff(ctx, tx, userID)
	if err != nil {
		return StaffPermissions{}, err
	}
	return staffPermissions(ctx, tx, s)
}

func staffPermissions(ctx context.Context, tx pgx.Tx, s StaffRow) (StaffPermissions, error) {
	out := StaffPermissions{Role: []string{}, ExtraKeys: []string{}, MissingKeys: []string{}, Version: s.Version}
	if s.HasOwn {
		out.Own, out.ExtraKeys, out.MissingKeys = ownView(s.OwnPermissions)
	}
	if s.RoleKey == "" {
		return out, nil
	}
	role, err := findRole(ctx, tx, ErrRoleNotFound, func(r RoleRow) bool { return r.Key == s.RoleKey })
	if err != nil {
		return StaffPermissions{}, err
	}
	out.Role = TickedRows(role.Permissions)
	return out, nil
}

// ownView đổi các khóa quyền riêng đang lưu thành dòng của bảng tích, khóa thừa và khóa thiếu (StaffPermissions). Khóa lạ
// không cho quyền gì nên không kể; "realtime.subscribe" ai cũng có nên không kể.
func ownView(own []string) (ticked, extra, missing []string) {
	perms := make([]Permission, 0, len(own))
	for _, p := range own {
		perms = append(perms, Permission(p))
	}
	ticked = TickedRows(perms)
	shown := PermissionsOf(ticked)
	extra, missing = []string{}, []string{}
	for _, p := range perms {
		if IsKnown(p) && !slices.Contains(shown, p) {
			extra = append(extra, string(p))
		}
	}
	for _, p := range shown {
		if p != permRealtime && !slices.Contains(perms, p) {
			missing = append(missing, string(p))
		}
	}
	return ticked, extra, missing
}

// OwnChange là một lần đổi quyền riêng (để ghi audit và trả cho màn). RowsBefore, RowsAfter: các dòng có hiệu lực trước và
// sau (của quyền riêng, hay của nhóm khi không có quyền riêng).
type OwnChange struct {
	Change
	RowsBefore, RowsAfter []string
	Result                StaffPermissions
}

// SetOwnPermissions đặt quyền riêng của userID đúng bằng các dòng ticked, thay hẳn quyền nhóm, khi version còn khớp; version
// tăng 1. ticked rỗng: không quyền nào. Khóa cũ không thuộc dòng nào được tích thì mất, kể cả khóa chuyển từ mô hình cũ.
// Luật (vùng rủi ro cao), theo thứ tự:
//  1. actor không có identity.roles.manage → ErrGrantExceedsActor; userID là chính actor → ErrSelfModify; dòng lạ →
//     ErrInvalidInput; dòng tiêu đề, khóa hay chờ → ErrFunctionLocked;
//  2. không có nhân viên → ErrStaffNotFound; actor vừa bị khóa → ErrLocked; userID là tài khoản chủ → ErrOwnerRoleLocked,
//     kể cả khi actor là Chủ khác; version khác → ErrVersionConflict;
//  3. quyền thêm so với quyền đang có phải nằm trong quyền và kho của actor, theo cả quyền lúc vào và quyền đọc lại dưới
//     khóa → ngược lại ErrGrantExceedsActor. Quyền bớt đi không xét.
//
// Khóa dòng users như SetAccess (beginStaff).
func SetOwnPermissions(ctx context.Context, tx pgx.Tx, actor AuthUser, userID uuid.UUID, version int64, ticked []string) (OwnChange, error) {
	if err := checkActor(actor, permRolesManage, userID); err != nil {
		return OwnChange{}, err
	}
	if err := checkRows(ticked); err != nil {
		return OwnChange{}, err
	}
	own := []string{}
	if len(ticked) > 0 {
		for _, p := range PermissionsOf(ticked) {
			own = append(own, string(p))
		}
	}
	return writeOwn(ctx, tx, actor, userID, version, own)
}

// ClearOwnPermissions bỏ quyền riêng của userID, người đó về đúng quyền nhóm (chưa xếp nhóm: không quyền nào). Luật như
// SetOwnPermissions; quyền nhóm có mà quyền riêng không có thì tính là quyền thêm.
func ClearOwnPermissions(ctx context.Context, tx pgx.Tx, actor AuthUser, userID uuid.UUID, version int64) (OwnChange, error) {
	if err := checkActor(actor, permRolesManage, userID); err != nil {
		return OwnChange{}, err
	}
	return writeOwn(ctx, tx, actor, userID, version, nil)
}

// writeOwn ghi quyền riêng (nil: theo nhóm) theo luật của SetOwnPermissions, từ bước 2.
func writeOwn(ctx context.Context, tx pgx.Tx, actor AuthUser, userID uuid.UUID, version int64, own []string) (OwnChange, error) {
	st, err := beginStaff(ctx, tx, actor, userID)
	if err != nil {
		return OwnChange{}, err
	}
	switch {
	case !Can(st.fresh, permRolesManage, nil):
		return OwnChange{}, ErrGrantExceedsActor
	case st.before.IsOwner:
		return OwnChange{}, ErrOwnerRoleLocked
	case st.before.Version != version:
		return OwnChange{}, ErrVersionConflict
	}
	if err := st.q.PutOwnPermissions(ctx, store.PutOwnPermissionsParams{
		TenantID: actor.TenantID, UserID: userID, OwnPermissions: own, UpdatedBy: pgtype.UUID{Bytes: actor.UserID, Valid: true},
	}); err != nil {
		return OwnChange{}, fmt.Errorf("ghi quyền riêng: %w", err)
	}
	if _, err := st.q.BumpStaffVersion(ctx, store.BumpStaffVersionParams{ID: userID, Version: version}); err != nil {
		return OwnChange{}, fmt.Errorf("tăng version nhân viên: %w", err)
	}
	next, err := withAccess(ctx, st.q, AuthUser{UserID: userID, TenantID: actor.TenantID})
	if err != nil {
		return OwnChange{}, err
	}
	if !coversAdded(actor, st.access, next) || !coversAdded(st.fresh, st.access, next) {
		return OwnChange{}, ErrGrantExceedsActor
	}
	after, err := GetStaff(ctx, tx, userID)
	if err != nil {
		return OwnChange{}, err
	}
	out := OwnChange{Change: Change{Before: st.before, After: after}, RowsBefore: grantedRows(st.access), RowsAfter: grantedRows(next)}
	out.Result, err = staffPermissions(ctx, tx, after)
	return out, err
}

// grantedRows trả các dòng của bảng tích mà u đang có, theo khóa chính.
func grantedRows(u AuthUser) []string {
	perms := make([]Permission, 0, len(u.Grants))
	for _, g := range u.Grants {
		perms = append(perms, g.Permission)
	}
	return TickedRows(perms)
}

// checkRows: mọi mã là dòng chức năng đang tích được.
func checkRows(ids []string) error {
	for _, id := range ids {
		i := slices.IndexFunc(loadFunctions(), func(r FunctionRow) bool { return r.ID == id })
		if i < 0 {
			return ErrInvalidInput
		}
		if r := loadFunctions()[i]; r.Level != functionLevelRow || r.State != FunctionReady {
			return ErrFunctionLocked
		}
	}
	return nil
}

// coversAdded: actor có mọi quyền mà after có thêm so với before ở đúng phạm vi đó, và khi có thêm thì actor phải có mọi
// kho của after. "realtime.subscribe" ai cũng có nên không xét.
func coversAdded(actor, before, after AuthUser) bool {
	added := false
	for _, g := range after.Grants {
		if g.Permission == permRealtime || !IsKnown(g.Permission) || slices.Contains(before.Grants, g) {
			continue
		}
		if !Can(actor, g.Permission, &g.Scope) {
			return false
		}
		added = true
	}
	return !added || coversWarehouses(actor, after.WarehouseIDs)
}

// addsWithin: mọi quyền thêm vào nhóm (có ở after, không có ở before) phải có ở actor phạm vi all; người của nhóm có thể ở
// kho bất kỳ. "order.create" không kiểm theo đích nhưng kho của đơn lấy theo người lên đơn, nên actor bị giới hạn kho không
// thêm được. "realtime.subscribe" ai cũng có nên không xét.
func addsWithin(actor AuthUser, before, after []Permission) bool {
	all := Scope{Type: ScopeAll}
	for _, p := range after {
		if p == permRealtime || slices.Contains(before, p) {
			continue
		}
		if !Can(actor, p, &all) || p == permOrderCreate && actor.WarehouseIDs != nil {
			return false
		}
	}
	return true
}

// writeRolePermissions đổi quyền của nhóm before thành đúng want. Dòng nhóm đã khóa FOR UPDATE.
func writeRolePermissions(ctx context.Context, q *store.Queries, tenantID uuid.UUID, before RoleRow, want []Permission) error {
	for _, p := range before.Permissions {
		if !slices.Contains(want, p) {
			if err := q.DeleteRolePermission(ctx, store.DeleteRolePermissionParams{RoleID: before.ID, Permission: string(p)}); err != nil {
				return fmt.Errorf("gỡ quyền %s khỏi nhóm: %w", p, err)
			}
		}
	}
	for _, p := range want {
		if !slices.Contains(before.Permissions, p) {
			if err := q.AddRolePermission(ctx, store.AddRolePermissionParams{TenantID: tenantID, RoleID: before.ID, Permission: string(p)}); err != nil {
				return fmt.Errorf("thêm quyền %s vào nhóm: %w", p, err)
			}
		}
	}
	return nil
}

// samePermissions so theo tập: thứ tự của database (collation) khác thứ tự của Go. Hai danh sách đều không trùng.
func samePermissions(a, b []Permission) bool {
	return len(a) == len(b) && !slices.ContainsFunc(a, func(p Permission) bool { return !slices.Contains(b, p) })
}
