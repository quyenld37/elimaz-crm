package identity

import (
	"context"
	"fmt"
	"log/slog"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/identity/internal/store"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// retiredRoleKeys là năm vai trò mẫu của mô hình cũ (ADR-50): lưu trữ sau khi chuyển người, không dùng lại khóa.
func retiredRoleKeys() []string {
	return []string{"manager", "sale", "warehouse", "accountant", "affiliate_manager"}
}

// ConvertAccess (vai trò migrate, sau SyncDefaultRoles; chạy bằng chủ bảng) chuyển nhân viên của mô hình nhiều vai trò
// sang mỗi người một nhóm, rồi lưu trữ vai trò cũ, mỗi tenant một transaction. Không ai được thêm quyền; người phải xếp
// lại tay (các gán khác phạm vi nhau, mã kho không đúng dạng chuẩn) ghi vào log bằng mã người dùng. Chạy lại không đổi gì.
func ConvertAccess(ctx context.Context, owner *db.DB, logger *slog.Logger) error {
	ids, err := tenancy.ListTenantIDs(ctx, owner)
	if err != nil {
		return fmt.Errorf("chuyển nhóm quyền: %w", err)
	}
	for _, id := range ids {
		var res converted
		err := tenancy.WithTenant(ctx, owner, id, func(tx pgx.Tx) (err error) {
			res, err = convertTenant(ctx, tx, id)
			return err
		})
		if err != nil {
			return fmt.Errorf("chuyển nhóm quyền của tenant %s: %w", id, err)
		}
		if len(res.review) > 0 {
			logger.Warn("nhân viên phải xếp lại nhóm quyền: các vai trò cũ khác phạm vi nhau hoặc mã kho không đúng dạng chuẩn, đang không có quyền nào",
				slog.String("tenant_id", id.String()), slog.Int("staff", len(res.review)), slog.Any("user_ids", res.review))
		}
		logger.Info("chuyển nhóm quyền xong", slog.String("tenant_id", id.String()),
			slog.Int("staff", res.staff), slog.Int("roles_archived", res.archived))
	}
	return nil
}

// converted là kết quả chuyển của một tenant: số người, số vai trò lưu trữ, mã người phải xếp lại tay.
type converted struct {
	staff, archived int
	review          []string
}

// convertTenant chuyển các nhân viên chưa có dòng staff_access của tenant trong tx. Khóa theo ADR-46 nhóm 2: users → roles
// → staff_access; đọc vai trò cũ khi chúng còn active rồi mới lưu trữ.
func convertTenant(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID) (converted, error) {
	q := store.New(tx)
	ids, err := q.LockUnconvertedStaff(ctx)
	if err != nil {
		return converted{}, fmt.Errorf("khóa nhân viên chưa chuyển: %w", err)
	}
	retired, err := q.LockRetiredRoles(ctx, retiredRoleKeys())
	if err != nil {
		return converted{}, fmt.Errorf("khóa vai trò cũ: %w", err)
	}
	rows, err := q.ListOldGrants(ctx, ids)
	if err != nil {
		return converted{}, fmt.Errorf("đọc gán vai trò cũ: %w", err)
	}
	grants := make(map[uuid.UUID][]store.ListOldGrantsRow, len(ids))
	for _, r := range rows {
		grants[r.UserID] = append(grants[r.UserID], r)
	}
	var owner pgtype.UUID
	if len(ids) > 0 {
		role, err := q.GetRoleByKey(ctx, RoleKeyOwner)
		if err != nil {
			return converted{}, fmt.Errorf("đọc nhóm Chủ: %w", err)
		}
		owner = pgtype.UUID{Bytes: role.ID, Valid: true}
	}
	out := converted{staff: len(ids), archived: len(retired)}
	for _, id := range ids {
		a := convertAccess(grants[id])
		in := store.InsertConvertedAccessParams{
			TenantID: tenantID, UserID: id, WarehouseIds: a.warehouses, PageIds: a.pages, OwnPermissions: a.own,
		}
		if a.owner {
			in.RoleID = owner
		}
		if err := q.InsertConvertedAccess(ctx, in); err != nil {
			return converted{}, fmt.Errorf("ghi nhóm của nhân viên %s: %w", id, err)
		}
		if a.review {
			out.review = append(out.review, id.String())
		}
	}
	for _, r := range retired {
		if err := archiveRetired(ctx, tx, q, tenantID, r); err != nil {
			return converted{}, err
		}
	}
	return out, nil
}

// archiveRetired lưu trữ một vai trò cũ kèm dòng audit; đường lui về bản trước dựa vào dòng audit này (ADR-50).
func archiveRetired(ctx context.Context, tx pgx.Tx, q *store.Queries, tenantID uuid.UUID, r store.LockRetiredRolesRow) error {
	if err := q.ArchiveRetiredRole(ctx, r.ID); err != nil {
		return fmt.Errorf("lưu trữ vai trò %s: %w", r.Key, err)
	}
	return RecordAudit(ctx, tx, AuditEntry{
		TenantID: tenantID, ActorType: "system", ActorID: "migrate", Action: "identity.role.archive",
		EntityType: "identity.role", EntityID: r.ID.String(),
		Before: map[string]any{"key": r.Key, "status": statusActive, "version": r.Version},
		After:  map[string]any{"key": r.Key, "status": roleStatusArchived, "version": r.Version + 1},
	})
}

// oldAccess là quyền sau khi chuyển của một người. own nil: không có quyền riêng (chủ, người chưa từng được gán).
type oldAccess struct {
	owner, review bool
	warehouses    []uuid.UUID
	pages         []string
	own           []string
}

// convertAccess đổi các gán vai trò cũ của một người (ADR-50, "Chuyển người cũ"): Chủ toàn shop vào nhóm Chủ; các gán
// cùng một phạm vi giữ đúng quyền đang có hiệu lực; khác phạm vi nhau hay mã kho không đúng dạng chuẩn thì không quyền nào, chờ
// xếp lại.
func convertAccess(grants []store.ListOldGrantsRow) oldAccess {
	if len(grants) == 0 {
		return oldAccess{}
	}
	if slices.ContainsFunc(grants, func(g store.ListOldGrantsRow) bool { return g.RoleKey == RoleKeyOwner && g.ScopeType == ScopeAll }) {
		return oldAccess{owner: true}
	}
	review := oldAccess{review: true, own: []string{}}
	scope := Scope{Type: grants[0].ScopeType, ID: grants[0].ScopeID}
	out := oldAccess{own: []string{}}
	for _, g := range grants {
		if (Scope{Type: g.ScopeType, ID: g.ScopeID}) != scope {
			return review
		}
		for _, p := range g.Permissions {
			if keptAt(Permission(p), scope.Type) {
				out.own = append(out.own, p)
			}
		}
	}
	slices.Sort(out.own)
	out.own = slices.Compact(out.own)
	switch scope.Type {
	case ScopeWarehouse:
		id, err := uuid.Parse(scope.ID)
		if err != nil || id.String() != scope.ID { // mô hình cũ so mã nguyên văn: viết khác dạng chuẩn là không khớp kho nào
			return review
		}
		out.warehouses = []uuid.UUID{id}
	case ScopePage:
		out.pages = []string{scope.ID}
	}
	return out
}

// keptAt cho biết quyền p gán ở phạm vi scopeType của mô hình cũ có hiệu lực ở đâu đó không, tức có được giữ khi chuyển
// không. Gán theo kho hay Page: quyền toàn shop và quyền theo loại đích khác không có hiệu lực; order.create gán theo Page
// không tạo được đơn ở kho nào (Task 411).
func keptAt(p Permission, scopeType string) bool {
	switch {
	case !IsKnown(p):
		return false
	case scopeType == ScopeAll:
		return true
	case KindOf(p) == ScopeShop:
		return false
	case targetType(p) != "":
		return targetType(p) == scopeType
	}
	return scopeType != ScopePage || p != "order.create"
}
