package identity

import (
	"context"
	"fmt"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/identity/internal/store"
)

// AccessInput là nhóm và kho gán cho một nhân viên. WarehouseIDs nil: toàn shop; danh sách rỗng khác nil là sai.
type AccessInput struct {
	RoleKey      string
	WarehouseIDs []uuid.UUID
}

// SetAccess xếp userID vào nhóm và kho của in khi version còn khớp; version tăng 1. Đổi nhóm thì bỏ quyền riêng, chỉ đổi
// kho thì quyền riêng còn nguyên. Luật (PQ07, ADR-50; vùng rủi ro cao), theo thứ tự:
//  1. actor không có identity.users.manage → ErrGrantExceedsActor; userID là chính actor → ErrSelfModify;
//  2. nhóm lạ, danh sách kho rỗng hay quá dài → ErrInvalidInput; nhóm Chủ → ErrOwnerRoleLocked;
//  3. không có nhân viên → ErrStaffNotFound; version khác → ErrVersionConflict; userID là tài khoản chủ →
//     ErrOwnerRoleLocked; nhóm đã lưu trữ → ErrRoleArchived;
//  4. actor phải có mọi quyền, mọi kho mà userID có trước và sau khi đổi, theo cả quyền lúc vào và quyền đọc lại trong
//     transaction → ngược lại ErrGrantExceedsActor (actor vừa bị khóa → ErrLocked).
//
// Trước khi đọc, khóa dòng users của userID, actor và mọi Chủ còn hoạt động theo id tăng dần rồi dòng nhóm FOR SHARE
// (ADR-46 nhóm 2), nên hai người thao tác lên nhau cùng lúc thì bên sau thấy kết quả của bên trước. Lỗi trả về thì tx phải
// lùi (bên gọi trả lỗi từ hàm của WithTenant/WriteTx).
func SetAccess(ctx context.Context, tx pgx.Tx, actor AuthUser, userID uuid.UUID, version int64, in AccessInput) (Change, error) {
	if err := checkActor(actor, permUsersManage, userID); err != nil {
		return Change{}, err
	}
	warehouses, err := normalizeWarehouses(in.WarehouseIDs)
	if err != nil {
		return Change{}, err
	}
	role, err := assignableRole(ctx, tx, in.RoleKey)
	if err != nil {
		return Change{}, err
	}
	st, err := beginStaff(ctx, tx, actor, userID)
	if err != nil {
		return Change{}, err
	}
	switch {
	case st.before.Version != version:
		return Change{}, ErrVersionConflict
	case st.before.IsOwner:
		return Change{}, ErrOwnerRoleLocked
	}
	status, err := st.q.ShareLockRole(ctx, role.ID)
	if err != nil {
		return Change{}, fmt.Errorf("khóa nhóm được gán: %w", err)
	}
	if status == roleStatusArchived {
		return Change{}, ErrRoleArchived
	}
	if err := st.q.PutStaffAccess(ctx, store.PutStaffAccessParams{
		TenantID: actor.TenantID, UserID: userID, RoleID: pgtype.UUID{Bytes: role.ID, Valid: true},
		WarehouseIds: warehouses, UpdatedBy: pgtype.UUID{Bytes: actor.UserID, Valid: true},
	}); err != nil {
		return Change{}, fmt.Errorf("ghi nhóm của nhân viên: %w", err)
	}
	if _, err := st.q.BumpStaffVersion(ctx, store.BumpStaffVersionParams{ID: userID, Version: version}); err != nil {
		return Change{}, fmt.Errorf("tăng version của nhân viên: %w", err)
	}
	return st.finish(ctx, tx)
}

// SetLocked khóa (locked = true) hay mở userID; version tăng 1. Luật như SetAccess: identity.users.manage, không sửa chính
// mình (ErrSelfModify), không khóa tài khoản chủ (ErrOwnerRoleLocked; mở thì được), actor phải có mọi quyền, mọi kho của
// userID (ErrGrantExceedsActor), không kết thúc khi shop không còn Chủ hoạt động (ErrLastOwner, lớp chặn cuối), kiểm lại quyền của actor đọc trong transaction (ErrGrantExceedsActor, ErrLocked). Không có nhân
// viên → ErrStaffNotFound.
func SetLocked(ctx context.Context, tx pgx.Tx, actor AuthUser, userID uuid.UUID, locked bool) (Change, error) {
	if err := checkActor(actor, permUsersManage, userID); err != nil {
		return Change{}, err
	}
	st, err := beginStaff(ctx, tx, actor, userID)
	if err != nil {
		return Change{}, err
	}
	if err := checkLock(st.before, locked); err != nil {
		return Change{}, err
	}
	status := statusActive
	if locked {
		status = statusLocked
	}
	if _, err := st.q.SetStaffStatus(ctx, store.SetStaffStatusParams{ID: userID, Status: status}); err != nil {
		return Change{}, fmt.Errorf("đổi trạng thái nhân viên: %w", err)
	}
	return st.finish(ctx, tx)
}

// checkLock: không ai khóa được tài khoản chủ, kể cả Chủ khác (docs/plan/phan-quyen.md, việc 2); mở khóa thì được. target
// đọc sau khi đã khóa dòng.
func checkLock(target StaffRow, locked bool) error {
	if locked && target.IsOwner {
		return ErrOwnerRoleLocked
	}
	return nil
}

// checkActor: actor có quyền manage và không thao tác lên chính mình.
func checkActor(actor AuthUser, manage Permission, userID uuid.UUID) error {
	switch {
	case !Can(actor, manage, nil):
		return ErrGrantExceedsActor
	case userID == actor.UserID:
		return ErrSelfModify
	}
	return nil
}

// normalizeWarehouses sắp và bỏ trùng danh sách kho; nil giữ nguyên (toàn shop); rỗng, có mã rỗng hay quá dài →
// ErrInvalidInput.
func normalizeWarehouses(in []uuid.UUID) ([]uuid.UUID, error) {
	if in == nil {
		return nil, nil
	}
	if len(in) == 0 || len(in) > maxWarehouses || slices.Contains(in, uuid.Nil) {
		return nil, ErrInvalidInput
	}
	out := slices.Clone(in)
	slices.SortFunc(out, func(a, b uuid.UUID) int { return slices.Compare(a[:], b[:]) })
	return slices.Compact(out), nil
}

// assignableRole tìm nhóm theo khóa: nhóm Chủ → ErrOwnerRoleLocked, không có → ErrInvalidInput.
func assignableRole(ctx context.Context, tx pgx.Tx, key string) (RoleRow, error) {
	if key == RoleKeyOwner {
		return RoleRow{}, ErrOwnerRoleLocked
	}
	return findRole(ctx, tx, ErrInvalidInput, func(r RoleRow) bool { return r.Key == key })
}

// staffTx là trạng thái của một thao tác lên nhân viên sau khi đã khóa dòng users: người thao tác theo yêu cầu (actor) và
// đọc lại trong transaction (fresh), nhân viên trước khi đổi kèm quyền hiệu lực.
type staffTx struct {
	q            *store.Queries
	actor, fresh AuthUser
	before       StaffRow
	access       AuthUser
}

// beginStaff khóa dòng users của userID, actor và mọi Chủ còn hoạt động (LockStaffRows), rồi đọc trạng thái trước.
// Không có nhân viên → ErrStaffNotFound; actor vừa bị khóa → ErrLocked.
func beginStaff(ctx context.Context, tx pgx.Tx, actor AuthUser, userID uuid.UUID) (staffTx, error) {
	st := staffTx{q: store.New(tx), actor: actor}
	rows, err := st.q.LockStaffRows(ctx, []uuid.UUID{userID, actor.UserID})
	if err != nil {
		return staffTx{}, fmt.Errorf("khóa dòng nhân viên: %w", err)
	}
	if !slices.ContainsFunc(rows, func(r store.LockStaffRowsRow) bool { return r.ID == userID }) {
		return staffTx{}, ErrStaffNotFound
	}
	if !slices.ContainsFunc(rows, func(r store.LockStaffRowsRow) bool { return r.ID == actor.UserID && r.Status == statusActive }) {
		return staffTx{}, ErrLocked
	}
	if st.fresh, err = withAccess(ctx, st.q, actor); err != nil {
		return staffTx{}, err
	}
	if st.before, err = GetStaff(ctx, tx, userID); err != nil {
		return staffTx{}, err
	}
	st.access, err = withAccess(ctx, st.q, AuthUser{UserID: userID, TenantID: actor.TenantID})
	return st, err
}

// finish chạy sau khi đã đổi trong tx: luật Chủ cuối cùng, rồi luật không vượt quyền của người thao tác với quyền của nhân
// viên trước và sau khi đổi. Kho của trạng thái sau lấy từ dòng nhân viên: nhóm chưa có quyền nào vẫn không được nới kho.
func (st staffTx) finish(ctx context.Context, tx pgx.Tx) (Change, error) {
	owners, err := st.q.CountActiveOwners(ctx)
	if err != nil {
		return Change{}, fmt.Errorf("đếm Chủ còn hoạt động: %w", err)
	}
	if owners == 0 {
		return Change{}, ErrLastOwner
	}
	after, err := GetStaff(ctx, tx, st.before.ID)
	if err != nil {
		return Change{}, err
	}
	next, err := withAccess(ctx, st.q, AuthUser{UserID: st.before.ID, TenantID: st.actor.TenantID})
	if err != nil {
		return Change{}, err
	}
	for _, u := range []AuthUser{st.actor, st.fresh} {
		if !Can(u, permUsersManage, nil) || !covers(u, st.access) || !covers(u, next) ||
			after.RoleKey != "" && !coversWarehouses(u, after.WarehouseIDs) {
			return Change{}, ErrGrantExceedsActor
		}
	}
	return Change{Before: st.before, After: after}, nil
}

// covers: actor có mọi quyền của target ở đúng phạm vi đó, và mọi kho của target. Quyền lạ còn sót trong database không
// cho ai gì nên bỏ qua. target không có quyền nào thì ai cũng chạm được.
func covers(actor, target AuthUser) bool {
	for _, g := range target.Grants {
		if IsKnown(g.Permission) && !Can(actor, g.Permission, &g.Scope) {
			return false
		}
	}
	return len(target.Grants) == 0 || coversWarehouses(actor, target.WarehouseIDs)
}

// coversWarehouses: người bị giới hạn kho không chạm được phạm vi toàn shop hay kho ngoài danh sách của mình.
func coversWarehouses(actor AuthUser, warehouses []uuid.UUID) bool {
	if warehouses == nil {
		return actor.WarehouseIDs == nil
	}
	return !slices.ContainsFunc(warehouses, func(id uuid.UUID) bool { return !actor.InWarehouse(id) })
}
