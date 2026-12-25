package identity

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/identity/internal/store"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Lỗi của LoadUser. Lớp HTTP đổi cả hai sang 403 (không cho biết email có tồn tại hay không).
var (
	// ErrUnknownUser: email không có định tuyến staff_email, hoặc tenant đó không có user với email này.
	ErrUnknownUser = errors.New("identity: không có nhân viên với email này")
	// ErrLocked: user ở trạng thái locked.
	ErrLocked = errors.New("identity: tài khoản đã bị khóa")
)

// RouteKindStaffEmail là loại khóa của platform.tenant_routes dùng cho email nhân viên.
const RouteKindStaffEmail = "staff_email"

const statusActive = "active"

// NormalizeEmail đưa email về dạng khóa định tuyến: bỏ khoảng trắng hai đầu, chữ thường.
func NormalizeEmail(email string) string { return strings.ToLower(strings.TrimSpace(email)) }

// LoadUser tìm tenant của email (tenancy.Resolve "staff_email"), rồi trong ngữ cảnh tenant đó nạp user và quyền hiệu lực.
// Trạng thái đọc ở mỗi lần gọi (không đệm), nên khóa tài khoản có hiệu lực ngay ở yêu cầu kế tiếp. Lỗi:
// ErrUnknownUser, ErrLocked, hoặc lỗi database (có thể bọc db.ErrRetryLater). Lỗi không mang email.
func LoadUser(ctx context.Context, d *db.DB, email string) (AuthUser, error) {
	key := NormalizeEmail(email)
	if key == "" {
		return AuthUser{}, ErrUnknownUser
	}
	tenantID, ok, err := tenancy.Resolve(ctx, d, RouteKindStaffEmail, key)
	if err != nil {
		return AuthUser{}, fmt.Errorf("nạp nhân viên: %w", err)
	}
	if !ok {
		return AuthUser{}, ErrUnknownUser
	}
	var u AuthUser
	err = tenancy.WithTenant(ctx, d, tenantID, func(tx pgx.Tx) error {
		q := store.New(tx)
		row, err := q.GetUserByEmail(ctx, key)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrUnknownUser
		}
		if err != nil {
			return fmt.Errorf("đọc nhân viên: %w", err)
		}
		if row.Status != statusActive {
			return ErrLocked
		}
		// Gán trọn ở cuối: fn có thể chạy lại (RetryTx), không cộng dồn.
		u, err = withAccess(ctx, q, AuthUser{UserID: row.ID, TenantID: tenantID, Email: row.Email, Kind: KindStaff})
		return err
	})
	if err != nil {
		return AuthUser{}, err //nolint:wrapcheck // lỗi sentinel của gói hoặc lỗi đã bọc ở trên
	}
	return u, nil
}

// LoadUserByID nạp nhân viên id và mọi grant trong tx của bên gọi (ngữ cảnh tenant, tenancy.WithTenant), như LoadUser
// nhưng theo mã: việc nền kiểm lại trạng thái và quyền của người đã yêu cầu ở lúc chạy (lần chạy nền báo cáo, kế hoạch
// M6 Task 235). TenantID là tenant của dòng user (RLS: chỉ tenant của tx). Lỗi: không có (hay của tenant khác) → ErrUnknownUser;
// không active → ErrLocked; lỗi database bọc.
func LoadUserByID(ctx context.Context, tx pgx.Tx, id uuid.UUID) (AuthUser, error) {
	q := store.New(tx)
	row, err := q.GetUserByID(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return AuthUser{}, ErrUnknownUser
	}
	if err != nil {
		return AuthUser{}, fmt.Errorf("đọc nhân viên theo mã: %w", err)
	}
	if row.Status != statusActive {
		return AuthUser{}, ErrLocked
	}
	return withAccess(ctx, q, AuthUser{UserID: row.ID, TenantID: row.TenantID, Email: row.Email, Kind: KindStaff})
}

// withAccess trả u kèm quyền hiệu lực và kho đọc lúc gọi (view identity.staff_permissions_v, ADR-50).
func withAccess(ctx context.Context, q *store.Queries, u AuthUser) (AuthUser, error) {
	rows, err := q.ListUserPermissions(ctx, u.UserID)
	if err != nil {
		return AuthUser{}, fmt.Errorf("đọc quyền của nhân viên: %w", err)
	}
	u.Grants = make([]Grant, 0, len(rows))
	for _, r := range rows {
		u.WarehouseIDs = r.WarehouseIds
		u.Grants = append(u.Grants, grantsOf(Permission(r.Permission), r.WarehouseIds, r.PageIds)...)
	}
	return u, nil
}

// grantsOf trả grant của một quyền hiệu lực: quyền theo đích kho ở từng kho được giao, quyền theo đích Page ở từng Page
// được giao, mọi quyền khác ở toàn shop. Danh sách nil: không giới hạn.
func grantsOf(p Permission, warehouses []uuid.UUID, pages []string) []Grant {
	var out []Grant
	switch target := targetType(p); {
	case target == ScopeWarehouse && warehouses != nil:
		for _, id := range warehouses {
			out = append(out, Grant{Permission: p, Scope: Scope{Type: ScopeWarehouse, ID: id.String()}})
		}
	case target == ScopePage && pages != nil:
		for _, id := range pages {
			out = append(out, Grant{Permission: p, Scope: Scope{Type: ScopePage, ID: id}})
		}
	default:
		out = append(out, Grant{Permission: p, Scope: Scope{Type: ScopeAll}})
	}
	return out
}

// SeedOwner (lệnh crm seed-dev, chạy bằng chủ bảng) dựng vai trò mẫu của tenant (EnsureDefaultRoles; owner có mọi
// quyền của Permissions), user theo email và xếp vào nhóm owner toàn shop. Chạy lại được: không thêm dòng trùng. Không tạo
// định tuyến email → tenant (bảng của platform: tenancy.AddRoute).
func SeedOwner(ctx context.Context, owner *db.DB, tenantID uuid.UUID, email string) error {
	key := NormalizeEmail(email)
	if key == "" {
		return ErrUnknownUser
	}
	err := tenancy.WithTenant(ctx, owner, tenantID, func(tx pgx.Tx) error {
		q := store.New(tx)
		// Thứ tự khóa ADR-46 nhóm 2: users → roles → role_permissions → staff_access.
		userID, err := q.UpsertUser(ctx, store.UpsertUserParams{TenantID: tenantID, Email: key, DisplayName: key})
		if err != nil {
			return fmt.Errorf("ghi user: %w", err)
		}
		if err := EnsureDefaultRoles(ctx, tx, tenantID); err != nil {
			return err
		}
		role, err := q.GetRoleByKey(ctx, RoleKeyOwner)
		if err != nil {
			return fmt.Errorf("đọc vai trò owner: %w", err)
		}
		if err := q.PutStaffAccess(ctx, store.PutStaffAccessParams{
			TenantID: tenantID, UserID: userID, RoleID: pgtype.UUID{Bytes: role.ID, Valid: true},
		}); err != nil {
			return fmt.Errorf("gán vai trò owner: %w", err)
		}
		return nil
	})
	if err != nil {
		return fmt.Errorf("seed chủ shop: %w", err)
	}
	return nil
}
