package identity

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/identity/internal/store"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Lỗi của tài khoản đăng nhập (PQ-8, ADR-53). Lỗi không mang tên đăng nhập, email hay mật khẩu.
var (
	// ErrAccountInput: thiếu hay sai tên đăng nhập, tên hiển thị, nhóm, kho, email.
	ErrAccountInput = errors.New("identity: dữ liệu tài khoản không hợp lệ")
	// ErrUsernameTaken: tên đăng nhập đã có người dùng (ở shop này hay shop khác), không phân biệt hoa thường.
	ErrUsernameTaken = errors.New("identity: tên đăng nhập đã được dùng")
	// ErrNoUsername: người này chưa có tên đăng nhập nên chưa đặt mật khẩu được.
	ErrNoUsername = errors.New("identity: nhân viên chưa có tên đăng nhập")
	// ErrUsernameFixed: người này đã có tên đăng nhập khác; tên không đổi được.
	ErrUsernameFixed = errors.New("identity: nhân viên đã có tên đăng nhập khác")
)

// Lý do đóng phiên của các việc ở tệp này.
const (
	revokeReasonLocked  = "user_locked"
	revokeReasonReset   = "password_reset"
	revokeReasonChanged = "password_changed"
	revokeReasonServer  = "server_command"
)

// AccountInput là một tài khoản muốn tạo, chưa có mật khẩu. HasWarehouses: thân yêu cầu có trường kho (kể cả null là
// toàn shop); thiếu trường là lỗi, không ngầm hiểu thành toàn shop.
type AccountInput struct {
	Username, DisplayName string
	AccessInput
	HasWarehouses bool
}

// CheckAccount kiểm quyền của actor rồi chuẩn hóa in, trước khi tốn một lần băm. Lỗi: ErrGrantExceedsActor,
// ErrAccountInput, ErrOwnerRoleLocked (nhóm Chủ).
func CheckAccount(actor AuthUser, in AccountInput) (AccountInput, error) {
	if !Can(actor, permUsersManage, nil) {
		return AccountInput{}, ErrGrantExceedsActor
	}
	var okName, okDisplay bool
	in.Username, okName = NormalizeUsername(in.Username)
	in.DisplayName, okDisplay = cleanDisplayName(in.DisplayName)
	warehouses, err := normalizeWarehouses(in.WarehouseIDs)
	switch {
	case in.RoleKey == RoleKeyOwner:
		return AccountInput{}, ErrOwnerRoleLocked
	case !okName || !okDisplay || err != nil || !in.HasWarehouses || in.RoleKey == "":
		return AccountInput{}, ErrAccountInput
	}
	in.WarehouseIDs = warehouses
	return in, nil
}

// cleanDisplayName cắt khoảng trắng hai đầu và cho biết tên có dùng được không.
func cleanDisplayName(s string) (string, bool) {
	s = strings.TrimSpace(s)
	return s, s != "" && utf8.RuneCountInString(s) <= maxDisplayName
}

// CreateAccount tạo người, tên đăng nhập, mật khẩu (chuỗi băm hash), nhóm và kho trong tx; in đã qua CheckAccount. Lỗi thì
// tx phải lùi: không để lại người thiếu nhóm hay thiếu mật khẩu. Lỗi: ErrUsernameTaken, ErrAccountInput (nhóm lạ),
// ErrRoleArchived, ErrGrantExceedsActor (nhóm hay kho vượt quyền actor), ErrLocked.
func CreateAccount(ctx context.Context, tx pgx.Tx, actor AuthUser, in AccountInput, hash string) (Change, error) {
	role, err := findRole(ctx, tx, ErrAccountInput, func(r RoleRow) bool { return r.Key == in.RoleKey })
	if err != nil {
		return Change{}, err
	}
	q := store.New(tx)
	id, err := q.InsertStaffAccount(ctx, store.InsertStaffAccountParams{
		TenantID: actor.TenantID, Username: in.Username, DisplayName: in.DisplayName,
	})
	if err != nil {
		return Change{}, takenError("ghi nhân viên", err, ErrUsernameTaken)
	}
	if err := q.AddUsernameRoute(ctx, in.Username); err != nil {
		return Change{}, takenError("ghi tuyến tên đăng nhập", err, ErrUsernameTaken)
	}
	st, err := beginStaff(ctx, tx, actor, id)
	if err != nil {
		return Change{}, err
	}
	if err := st.assign(ctx, role, in.WarehouseIDs); err != nil {
		return Change{}, err
	}
	if err := putPassword(ctx, q, actor.TenantID, id, hash, time.Now()); err != nil {
		return Change{}, err
	}
	c, err := st.finish(ctx, tx)
	return Change{After: c.After}, err
}

// takenError đổi lỗi trùng khóa thành taken (ErrUsernameTaken, ErrEmailTaken).
func takenError(what string, err, taken error) error {
	if isUniqueViolation(err) {
		return taken
	}
	return fmt.Errorf("%s: %w", what, err)
}

func putPassword(ctx context.Context, q *store.Queries, tenantID, userID uuid.UUID, hash string, now time.Time) error {
	if err := q.PutPassword(ctx, store.PutPasswordParams{TenantID: tenantID, UserID: userID, PasswordHash: hash, Now: now}); err != nil {
		return fmt.Errorf("ghi mật khẩu băm: %w", err)
	}
	return nil
}

// endLogins xóa mọi máy quen và đóng mọi phiên của userID; bên gọi đã khóa dòng users (ADR-46).
func endLogins(ctx context.Context, tx pgx.Tx, userID uuid.UUID, reason string, now time.Time) error {
	if err := store.New(tx).DeleteUserDevices(ctx, store.DeleteUserDevicesParams{UserID: userID}); err != nil {
		return fmt.Errorf("xóa máy quen: %w", err)
	}
	return RevokeSessions(ctx, tx, userID, nil, reason, now)
}

// CheckReset cho biết actor có được đặt lại mật khẩu của userID không, và trả tên đăng nhập (luật mật khẩu cần) trước khi
// băm. Lỗi: ErrGrantExceedsActor, ErrSelfModify, ErrStaffNotFound, ErrOwnerRoleLocked, ErrNoUsername.
func CheckReset(ctx context.Context, tx pgx.Tx, actor AuthUser, userID uuid.UUID) (string, error) {
	if err := checkActor(actor, permUsersManage, userID); err != nil {
		return "", err
	}
	r, err := GetStaff(ctx, tx, userID)
	if err != nil {
		return "", err
	}
	return r.Username, resettable(r)
}

func resettable(r StaffRow) error {
	switch {
	case r.IsOwner:
		return ErrOwnerRoleLocked
	case r.Username == "":
		return ErrNoUsername
	}
	return nil
}

// ResetPassword đặt mật khẩu mới (chuỗi băm hash) cho userID, xóa khóa tạm, đóng mọi phiên và xóa mọi máy quen. Kiểm lại
// mọi luật của CheckReset trên dữ liệu đã khóa, và actor phải có mọi quyền, mọi kho của người đó (ErrGrantExceedsActor).
func ResetPassword(ctx context.Context, tx pgx.Tx, actor AuthUser, userID uuid.UUID, hash string) (Change, error) {
	st, err := manageStaff(ctx, tx, actor, userID)
	if err != nil {
		return Change{}, err
	}
	if err := resettable(st.before); err != nil {
		return Change{}, err
	}
	now := time.Now()
	if err := putPassword(ctx, st.q, actor.TenantID, userID, hash, now); err != nil {
		return Change{}, err
	}
	if err := endLogins(ctx, tx, userID, revokeReasonReset, now); err != nil {
		return Change{}, err
	}
	return st.finish(ctx, tx)
}

// CheckUsername cho biết CreateAccount với tên này có gặp ErrUsernameTaken không; luật như CheckEmail. Tên sai dạng →
// ErrAccountInput.
func CheckUsername(ctx context.Context, tx pgx.Tx, actor AuthUser, username string) (LoginNameCheck, error) {
	if !Can(actor, permUsersManage, nil) {
		return LoginNameCheck{}, ErrGrantExceedsActor
	}
	key, ok := NormalizeUsername(username)
	if !ok {
		return LoginNameCheck{}, ErrAccountInput
	}
	return checkLoginName(ctx, tx, actor, RouteKindStaffUsername, key, store.New(tx).StaffNameByUsername)
}

// checkLoginName đọc tuyến key của loại kind; nameOf đọc tên hiển thị khi tuyến thuộc shop của actor.
func checkLoginName(ctx context.Context, tx pgx.Tx, actor AuthUser, kind, key string,
	nameOf func(context.Context, string) (string, error),
) (LoginNameCheck, error) {
	tenantID, found, err := tenancy.ResolveTx(ctx, tx, kind, key)
	if err != nil {
		return LoginNameCheck{}, fmt.Errorf("kiểm %s: %w", kind, err)
	}
	if !found {
		return LoginNameCheck{}, nil
	}
	out := LoginNameCheck{Taken: true}
	if tenantID != actor.TenantID {
		return out, nil
	}
	name, err := nameOf(ctx, key)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return LoginNameCheck{}, fmt.Errorf("đọc tên nhân viên theo %s: %w", kind, err)
	}
	out.DisplayName = name
	return out, nil
}

// Account là phần tài khoản mà chính nhân viên xem và sửa. Username chỉ đọc. Phone đã chuẩn hóa (+84…) hoặc rỗng.
type Account struct {
	Username, DisplayName, Email string
	Phone                        logging.Phone
}

// GetAccount đọc tài khoản của userID.
func GetAccount(ctx context.Context, tx pgx.Tx, userID uuid.UUID) (Account, error) {
	r, err := store.New(tx).GetAccount(ctx, userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Account{}, ErrStaffNotFound
	}
	if err != nil {
		return Account{}, fmt.Errorf("đọc tài khoản: %w", err)
	}
	return Account{Username: r.Username, DisplayName: r.DisplayName, Email: r.Email, Phone: logging.Phone(r.Phone)}, nil
}

// UpdateAccount sửa tên hiển thị, email, SĐT của chính u; trả tài khoản sau khi sửa và tên các trường đã đổi (cho nhật ký,
// không có giá trị). Email đổi thì tuyến staff_email đổi theo. Lỗi: ErrAccountInput (tên rỗng, email sai dạng, tài khoản
// chủ hay người chưa có tên đăng nhập bỏ email), ErrEmailTaken, ErrLocked.
func UpdateAccount(ctx context.Context, tx pgx.Tx, u AuthUser, in Account) (Account, []string, error) {
	var ok bool
	in.DisplayName, ok = cleanDisplayName(in.DisplayName)
	in.Email = NormalizeEmail(in.Email)
	if !ok || in.Email != "" && !validEmail(in.Email) {
		return Account{}, nil, ErrAccountInput
	}
	q := store.New(tx)
	if err := lockActive(ctx, q, u.UserID); err != nil {
		return Account{}, nil, err
	}
	before, err := GetStaff(ctx, tx, u.UserID)
	if err != nil {
		return Account{}, nil, err
	}
	// Chủ luôn phải có email: đường lui về đăng nhập bằng Access chỉ nhận email (docs/RUNBOOK.md).
	if in.Email == "" && (before.IsOwner || before.Username == "") {
		return Account{}, nil, ErrAccountInput
	}
	old, err := GetAccount(ctx, tx, u.UserID)
	if err != nil {
		return Account{}, nil, err
	}
	in.Username = old.Username
	fields := changedAccountFields(old, in)
	if len(fields) == 0 {
		return in, nil, nil
	}
	if err := q.UpdateAccount(ctx, store.UpdateAccountParams{
		DisplayName: in.DisplayName, Email: in.Email, Phone: string(in.Phone), ID: u.UserID,
	}); err != nil {
		return Account{}, nil, takenError("ghi tài khoản", err, ErrEmailTaken)
	}
	if NormalizeEmail(old.Email) != in.Email {
		if err := q.MoveStaffRoute(ctx, store.MoveStaffRouteParams{OldEmail: old.Email, NewEmail: in.Email}); err != nil {
			return Account{}, nil, takenError("đổi tuyến email", err, ErrEmailTaken)
		}
	}
	return in, fields, nil
}

func changedAccountFields(old, next Account) []string {
	var out []string
	if old.DisplayName != next.DisplayName {
		out = append(out, "displayName")
	}
	if NormalizeEmail(old.Email) != next.Email {
		out = append(out, "email")
	}
	if old.Phone != next.Phone {
		out = append(out, "phone")
	}
	return out
}

// lockActive khóa dòng users của userID; không còn hoạt động → ErrLocked.
func lockActive(ctx context.Context, q *store.Queries, userID uuid.UUID) error {
	status, err := q.LockLoginUser(ctx, userID)
	if err != nil {
		return fmt.Errorf("khóa dòng nhân viên: %w", err)
	}
	if status != statusActive {
		return ErrLocked
	}
	return nil
}

// ServerTarget là người sẽ được đặt mật khẩu bằng lệnh trên máy chủ. HasUsername: đã có tên đăng nhập Username; không thì
// Username sẽ được gán cho người này.
type ServerTarget struct {
	UserID                uuid.UUID
	Username, DisplayName string
	HasUsername           bool
}

// FindServerTarget tìm người theo tên đăng nhập, hoặc theo email khi người đó chưa có tên đăng nhập; username, email đã
// chuẩn hóa. Lỗi: ErrStaffNotFound, ErrUsernameTaken (tên thuộc người khác với email), ErrUsernameFixed.
func FindServerTarget(ctx context.Context, tx pgx.Tx, username, email string) (ServerTarget, error) {
	id, err := findForServer(ctx, store.New(tx), username, email)
	if err != nil {
		return ServerTarget{}, err
	}
	acc, err := GetAccount(ctx, tx, id)
	if err != nil {
		return ServerTarget{}, err
	}
	if acc.Username != "" && acc.Username != username {
		return ServerTarget{}, ErrUsernameFixed
	}
	return ServerTarget{UserID: id, Username: username, DisplayName: acc.DisplayName, HasUsername: acc.Username != ""}, nil
}

// SetPasswordFromServer đặt mật khẩu (chuỗi băm hash) cho target của tenantID, xóa khóa tạm, đóng mọi phiên, xóa mọi máy
// quen, kèm nhật ký (người làm: system). Chạy bằng chủ bảng: crm_app không ghi được tên đăng nhập. Lỗi: ErrUsernameTaken,
// ErrUsernameFixed (vừa có người gán tên khác).
func SetPasswordFromServer(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, target ServerTarget, hash string) error {
	q := store.New(tx)
	if _, err := q.LockLoginUser(ctx, target.UserID); err != nil {
		return fmt.Errorf("khóa dòng nhân viên: %w", err)
	}
	if !target.HasUsername {
		if err := assignUsername(ctx, q, target.UserID, target.Username); err != nil {
			return err
		}
	}
	now := time.Now()
	if err := putPassword(ctx, q, tenantID, target.UserID, hash, now); err != nil {
		return err
	}
	if err := endLogins(ctx, tx, target.UserID, revokeReasonServer, now); err != nil {
		return err
	}
	return RecordAudit(ctx, tx, AuditEntry{
		TenantID: tenantID, ActorType: "system", Action: "identity.password.server", EntityType: "identity.user",
		EntityID: target.UserID.String(), After: map[string]any{"usernameAssigned": !target.HasUsername},
	})
}

func findForServer(ctx context.Context, q *store.Queries, username, email string) (uuid.UUID, error) {
	byName, err := q.GetLoginUser(ctx, username)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, fmt.Errorf("tìm theo tên đăng nhập: %w", err)
	}
	hasName := err == nil
	if email == "" {
		if !hasName {
			return uuid.Nil, ErrStaffNotFound
		}
		return byName.ID, nil
	}
	byEmail, err := q.GetUserByEmail(ctx, email)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return uuid.Nil, ErrStaffNotFound
	case err != nil:
		return uuid.Nil, fmt.Errorf("tìm theo email: %w", err)
	case hasName && byName.ID != byEmail.ID:
		return uuid.Nil, ErrUsernameTaken
	}
	return byEmail.ID, nil
}

func assignUsername(ctx context.Context, q *store.Queries, id uuid.UUID, username string) error {
	n, err := q.SetUsername(ctx, store.SetUsernameParams{Username: username, ID: id})
	if err != nil {
		return takenError("gán tên đăng nhập", err, ErrUsernameTaken)
	}
	if n == 0 {
		return ErrUsernameFixed
	}
	if err := q.AddUsernameRoute(ctx, username); err != nil {
		return takenError("ghi tuyến tên đăng nhập", err, ErrUsernameTaken)
	}
	return nil
}

// assign xếp người đang thao tác vào nhóm role và các kho: khóa dòng nhóm FOR SHARE rồi ghi staff_access.
func (st staffTx) assign(ctx context.Context, role RoleRow, warehouses []uuid.UUID) error {
	status, err := st.q.ShareLockRole(ctx, role.ID)
	if err != nil {
		return fmt.Errorf("khóa nhóm được gán: %w", err)
	}
	if status == roleStatusArchived {
		return ErrRoleArchived
	}
	if err := st.q.PutStaffAccess(ctx, store.PutStaffAccessParams{
		TenantID: st.actor.TenantID, UserID: st.before.ID, RoleID: pgtype.UUID{Bytes: role.ID, Valid: true},
		WarehouseIds: warehouses, UpdatedBy: pgtype.UUID{Bytes: st.actor.UserID, Valid: true},
	}); err != nil {
		return fmt.Errorf("ghi nhóm của nhân viên: %w", err)
	}
	return nil
}
