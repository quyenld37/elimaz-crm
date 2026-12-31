package identity

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/identity/internal/store"
)

// Lỗi của quản lý nhân viên (PQ07). Lớp HTTP đổi sang mã ở internal/httpapi/errors.go. Lỗi không mang email.
var (
	// ErrSelfModify: người thao tác đổi nhóm, kho, khóa hay mở chính mình.
	ErrSelfModify = errors.New("identity: không được sửa quyền hay trạng thái của chính mình")
	// ErrGrantExceedsActor: người thao tác thiếu một quyền hay một kho mà người bị đổi có trước hoặc sau khi đổi, thiếu
	// quyền mà người bị khóa, mở đang có, hoặc không có identity.users.manage.
	ErrGrantExceedsActor = errors.New("identity: thao tác vượt quá quyền của người thao tác")
	// ErrLastOwner: thao tác kết thúc mà không còn Chủ hoạt động (lớp chặn cuối, sau ErrOwnerRoleLocked).
	ErrLastOwner = errors.New("identity: không được khóa hay gỡ quyền của Chủ còn hoạt động cuối cùng")
	// ErrEmailTaken: email đã là nhân viên (ở tenant này hay tenant khác).
	ErrEmailTaken = errors.New("identity: email đã được dùng")
	// ErrVersionConflict: version gửi lên khác version hiện tại (người khác vừa sửa).
	ErrVersionConflict = errors.New("identity: nhân viên vừa được người khác sửa")
	// ErrStaffNotFound: không có nhân viên với mã này trong tenant.
	ErrStaffNotFound = errors.New("identity: không có nhân viên này")
	// ErrInvalidInput: email, tên, vai trò hay phạm vi không hợp lệ.
	ErrInvalidInput = errors.New("identity: dữ liệu nhân viên không hợp lệ")
)

const permUsersManage Permission = "identity.users.manage"

const (
	maxEmailLen         = 254
	maxDisplayName      = 200
	maxWarehouses       = 100
	statusLocked        = "locked"
	codeUniqueViolation = "23505"
)

// User là một nhân viên (không kèm grant).
type User struct {
	ID          uuid.UUID
	Email       string // rỗng: chỉ có tên đăng nhập
	Username    string // rỗng: chưa có tên đăng nhập; chỉ ListStaff, GetStaff điền
	DisplayName string
	Status      string // active, locked
	Version     int64
	CreatedAt   time.Time
}

// StaffRow là nhân viên kèm nhóm và kho. RoleKey, RoleName rỗng: chưa xếp nhóm. WarehouseIDs nil: toàn shop. HasOwn:
// người này có quyền riêng OwnPermissions (có thể rỗng), không theo nhóm. PageIDs khác nil chỉ ở người chuyển từ mô hình cũ còn giới hạn Page.
type StaffRow struct {
	User
	RoleKey, RoleName string
	WarehouseIDs      []uuid.UUID
	PageIDs           []string
	HasOwn, IsOwner   bool
	OwnPermissions    []string
}

// Change là trạng thái trước và sau của một thao tác lên nhân viên (để ghi audit).
type Change struct {
	Before, After StaffRow
}

// ListStaff trả mọi nhân viên của tenant trong ngữ cảnh của tx, kèm nhóm và kho, theo thứ tự tạo.
func ListStaff(ctx context.Context, tx pgx.Tx) ([]StaffRow, error) {
	return staffRows(ctx, store.New(tx), pgtype.UUID{})
}

// GetStaff trả một nhân viên kèm nhóm và kho; không có (hay của tenant khác) → ErrStaffNotFound.
func GetStaff(ctx context.Context, tx pgx.Tx, userID uuid.UUID) (StaffRow, error) {
	rows, err := staffRows(ctx, store.New(tx), pgtype.UUID{Bytes: userID, Valid: true})
	if err != nil {
		return StaffRow{}, err
	}
	if len(rows) == 0 {
		return StaffRow{}, ErrStaffNotFound
	}
	return rows[0], nil
}

// staffRows đọc mọi nhân viên, hoặc một nhân viên khi userID hợp lệ.
func staffRows(ctx context.Context, q *store.Queries, userID pgtype.UUID) ([]StaffRow, error) {
	rows, err := q.ListStaffRows(ctx, userID)
	if err != nil {
		return nil, fmt.Errorf("đọc nhân viên: %w", err)
	}
	out := make([]StaffRow, 0, len(rows))
	for _, r := range rows {
		out = append(out, StaffRow{
			User:    User{ID: r.ID, Email: r.Email, Username: r.Username, DisplayName: r.DisplayName, Status: r.Status, Version: r.Version, CreatedAt: r.CreatedAt},
			RoleKey: r.RoleKey, RoleName: r.RoleName, WarehouseIDs: r.WarehouseIds, PageIDs: r.PageIds,
			HasOwn: r.OwnPermissions != nil, OwnPermissions: r.OwnPermissions, IsOwner: r.RoleKey == RoleKeyOwner,
		})
	}
	return out, nil
}

// CreateStaff tạo nhân viên active chưa xếp nhóm (PQ03: chưa thấy gì) và tuyến email → tenant của actor, trong tx
// của tenant đó. Email chuẩn hóa chữ thường. Lỗi: ErrGrantExceedsActor (actor thiếu identity.users.manage),
// ErrInvalidInput, ErrEmailTaken (email đã có ở tenant này hay tenant khác).
func CreateStaff(ctx context.Context, tx pgx.Tx, actor AuthUser, email, displayName string) (User, error) {
	if !Can(actor, permUsersManage, nil) {
		return User{}, ErrGrantExceedsActor
	}
	key := NormalizeEmail(email)
	name, ok := cleanDisplayName(displayName)
	if !validEmail(key) || !ok {
		return User{}, ErrInvalidInput
	}
	q := store.New(tx)
	u, err := q.InsertStaffUser(ctx, store.InsertStaffUserParams{TenantID: actor.TenantID, Email: key, DisplayName: name})
	if isUniqueViolation(err) {
		return User{}, ErrEmailTaken
	}
	if err != nil {
		return User{}, fmt.Errorf("ghi nhân viên: %w", err)
	}
	err = q.AddStaffRoute(ctx, key)
	if isUniqueViolation(err) {
		return User{}, ErrEmailTaken
	}
	if err != nil {
		return User{}, fmt.Errorf("ghi tuyến email nhân viên: %w", err)
	}
	return User{ID: u.ID, Email: u.Email, DisplayName: u.DisplayName, Status: u.Status, Version: u.Version, CreatedAt: u.CreatedAt}, nil
}

// LoginNameCheck là kết quả CheckEmail, CheckUsername: Taken khi email hay tên đã có tài khoản (ở shop này hay shop khác);
// DisplayName chỉ khi tài khoản thuộc shop của người hỏi (tên của shop khác không lộ).
type LoginNameCheck struct {
	Taken       bool
	DisplayName string
}

// CheckEmail cho biết CreateStaff với email này có gặp ErrEmailTaken không, dùng khi nhân viên rời ô email ở hộp Thêm
// nhân viên (Task 647). Đọc tuyến email (platform.tenant_routes, không RLS) trong tx của tenant của actor; không ghi.
// Lỗi: ErrGrantExceedsActor (actor thiếu identity.users.manage), ErrInvalidInput (email sai dạng).
func CheckEmail(ctx context.Context, tx pgx.Tx, actor AuthUser, email string) (LoginNameCheck, error) {
	if !Can(actor, permUsersManage, nil) {
		return LoginNameCheck{}, ErrGrantExceedsActor
	}
	key := NormalizeEmail(email)
	if !validEmail(key) {
		return LoginNameCheck{}, ErrInvalidInput
	}
	return checkLoginName(ctx, tx, actor, RouteKindStaffEmail, key, store.New(tx).StaffNameByEmail)
}

// validEmail: kiểm hình thức tối thiểu (một @, hai phần khác rỗng, không khoảng trắng); Cloudflare Access mới là
// nơi xác minh email thật.
func validEmail(e string) bool {
	local, domain, ok := strings.Cut(e, "@")
	return ok && local != "" && domain != "" && !strings.Contains(domain, "@") && len(e) <= maxEmailLen &&
		!strings.ContainsAny(e, " \t\r\n")
}

func isUniqueViolation(err error) bool {
	pgErr, ok := errors.AsType[*pgconn.PgError](err)
	return ok && pgErr.Code == codeUniqueViolation
}

// nonNil: lát rỗng khác nil (để JSON và so sánh không phân biệt nil với rỗng).
func nonNil[T any](g []T) []T {
	if g == nil {
		return []T{}
	}
	return g
}

// StaffHas cho biết userID là nhân viên đang hoạt động của tenant trong tx và có quyền p trên phạm vi bất kỳ (đọc lại
// quyền hiệu lực trong tx; kiểm như Can không đích). Không có nhân viên, bị khóa → false, nil.
func StaffHas(ctx context.Context, tx pgx.Tx, userID uuid.UUID, p Permission) (bool, error) {
	q := store.New(tx)
	u, err := q.GetStaffUser(ctx, userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("đọc nhân viên: %w", err)
	}
	if u.Status != statusActive {
		return false, nil
	}
	fresh, err := withAccess(ctx, q, AuthUser{UserID: userID})
	if err != nil {
		return false, err
	}
	return Can(fresh, p, nil), nil
}

// StaffWithPermissionAt trả nhân viên đang hoạt động của tenant trong tx có quyền hiệu lực p trên đúng target, sắp theo
// tên hiển thị (Task 160: người được giao hội thoại của một Page). Đọc trong tx nên khóa tài khoản, đổi nhóm có hiệu lực
// ngay. Chỉ điền User và RoleName.
func StaffWithPermissionAt(ctx context.Context, tx pgx.Tx, p Permission, target Scope) ([]StaffRow, error) {
	rows, err := store.New(tx).ListStaffWithPermissionAt(ctx, store.ListStaffWithPermissionAtParams{
		Permission: string(p), ScopeID: target.ID,
		ByPage: targetType(p) == ScopePage, ByWarehouse: targetType(p) == ScopeWarehouse,
	})
	if err != nil {
		return nil, fmt.Errorf("liệt kê nhân viên có quyền %s: %w", p, err)
	}
	out := make([]StaffRow, 0, len(rows))
	for _, u := range rows {
		out = append(out, StaffRow{RoleName: u.RoleName, User: User{
			ID: u.ID, Email: u.Email, DisplayName: u.DisplayName, Status: u.Status, Version: u.Version, CreatedAt: u.CreatedAt,
		}})
	}
	return out, nil
}

// onlineMinutes: phiên dùng trong khoảng này coi là đang mở CRM; gấp đôi nhịp ghi lần dùng phiên (touchEvery) để tab đang mở
// không bị coi là đã đóng giữa hai nhịp.
const onlineMinutes = int32(2 * touchEvery / time.Minute)

// OnlineStaff trả mã những người đang mở CRM của tenant trong tx: có phiên còn sống vừa dùng.
func OnlineStaff(ctx context.Context, tx pgx.Tx) (map[uuid.UUID]bool, error) {
	ids, err := store.New(tx).ListOnlineStaff(ctx, onlineMinutes)
	if err != nil {
		return nil, fmt.Errorf("đọc người đang mở CRM: %w", err)
	}
	out := make(map[uuid.UUID]bool, len(ids))
	for _, id := range ids {
		out[id] = true
	}
	return out, nil
}
