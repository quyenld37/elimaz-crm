package identity

import (
	"context"
	"errors"
	"fmt"
	"net/netip"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity/internal/store"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// ErrWrongPassword là lỗi mật khẩu hiện tại gõ lúc tự đổi mật khẩu không đúng, hoặc vừa bị người khác đổi.
var ErrWrongPassword = errors.New("identity: mật khẩu hiện tại không đúng")

// PasswordChangeInput là một lần tự đổi mật khẩu. DeviceCookie là cookie máy quen trình duyệt đang có (rỗng khi không có).
type PasswordChangeInput struct {
	Current, Next logging.Secret
	DeviceCookie  logging.Secret
	IP            netip.Addr
}

// String che mật khẩu khi lỡ in bằng fmt.
func (PasswordChangeInput) String() string { return "[Redacted]" }

// PasswordChange là một lần đổi đã so đúng mật khẩu cũ và đã băm mật khẩu mới, chờ Apply trong transaction của bên gọi.
type PasswordChange struct {
	user             AuthUser
	oldHash, newHash string
	try              *loginTry
}

// String che hai chuỗi băm khi lỡ in bằng fmt.
func (*PasswordChange) String() string { return "[Redacted]" }

// PreparePasswordChange làm phần nằm ngoài transaction ghi của việc tự đổi mật khẩu: kiểm luật mật khẩu mới (kể cả không được trùng mật khẩu cũ), tính trước
// một lần thử vào đúng các bộ đếm của đăng nhập (máy quen thì bộ đếm riêng, không thì địa chỉ và bộ đếm chung), so mật
// khẩu cũ, băm mật khẩu mới trong cùng một chỗ băm. Lỗi: ErrPasswordPolicy (chưa tính lần nào), *RateLimitedError,
// ErrHashBusy, ErrWrongPassword, lỗi database.
func (a *Authenticator) PreparePasswordChange(ctx context.Context, u AuthUser, in PasswordChangeInput) (*PasswordChange, error) {
	next := normalizePassword(string(in.Next))
	if next == normalizePassword(string(in.Current)) { // chỉ so hai ô vừa gõ, không cho biết ô cũ đúng hay sai
		return nil, fmt.Errorf("%w: trùng mật khẩu hiện tại", ErrPasswordPolicy)
	}
	username, err := a.usernameOf(ctx, u)
	if err != nil {
		return nil, err
	}
	if err := checkPassword(username, next); err != nil {
		return nil, err
	}
	t := &loginTry{in: LoginInput{Password: in.Current, DeviceCookie: in.DeviceCookie, IP: in.IP}, now: a.Now(), tenantID: u.TenantID}
	if err := a.reserve(t); err != nil {
		return nil, err
	}
	release, err := a.Hasher.acquire(ctx)
	if err != nil {
		t.giveBack()
		return nil, err
	}
	defer release()
	// Từ đây chạy tới hết dù khách ngắt kết nối: không thì gửi rồi ngắt là đoán miễn phí.
	ctx = context.WithoutCancel(ctx)
	t.now = a.Now()
	if err := a.tx(ctx, t.tenantID, func(ctx context.Context, tx pgx.Tx) error { return a.count(ctx, tx, t, username) }); err != nil {
		return nil, err
	}
	if !t.evaluated {
		a.Count(MetricLoginRateLimited)
		return nil, &RateLimitedError{RetryAfter: t.lockedUntil.Time.Sub(t.now)}
	}
	if match, _ := a.Hasher.verify(t.hash, normalizePassword(string(in.Current))); !match || t.userID != u.UserID {
		a.recordFailure(ctx, t, false)
		a.countFailure(ctx, t)
		return nil, ErrWrongPassword
	}
	return &PasswordChange{user: u, oldHash: t.hash, newHash: a.Hasher.hash(next), try: t}, nil
}

func (a *Authenticator) usernameOf(ctx context.Context, u AuthUser) (string, error) {
	var name string
	err := tenancy.WithTenant(ctx, a.DB, u.TenantID, func(tx pgx.Tx) error {
		acc, err := GetAccount(ctx, tx, u.UserID)
		name = acc.Username
		return err
	}, db.TxAPIRead)
	if err != nil {
		return "", fmt.Errorf("đọc tên đăng nhập: %w", err)
	}
	return name, nil
}

// Apply ghi mật khẩu mới, đóng các phiên khác và xóa các máy quen khác, giữ phiên và máy đang dùng, kèm nhật ký. Mật khẩu
// lưu đã khác lúc so (vừa bị đặt lại) → ErrWrongPassword; người vừa bị khóa → ErrLocked. Chạy lại được trong RetryTx.
func (c *PasswordChange) Apply(ctx context.Context, tx pgx.Tx, now time.Time, requestID string) error {
	q := store.New(tx)
	if err := lockActive(ctx, q, c.user.UserID); err != nil {
		return err
	}
	n, err := q.ReplacePassword(ctx, store.ReplacePasswordParams{
		NewHash: c.newHash, Now: now, UserID: c.user.UserID, OldHash: c.oldHash,
	})
	if err != nil {
		return fmt.Errorf("ghi mật khẩu mới: %w", err)
	}
	if n == 0 {
		return ErrWrongPassword
	}
	keep := c.try.deviceHash // nil: trình duyệt không có cookie máy, xóa hết
	if err := q.DeleteUserDevices(ctx, store.DeleteUserDevicesParams{UserID: c.user.UserID, KeepHash: keep}); err != nil {
		return fmt.Errorf("xóa máy quen khác: %w", err)
	}
	if keep != nil {
		if err := q.ClearDeviceAttempts(ctx, store.ClearDeviceAttemptsParams{UserID: c.user.UserID, CodeHash: keep}); err != nil {
			return fmt.Errorf("xóa bộ đếm của máy đang dùng: %w", err)
		}
	}
	var except *uuid.UUID
	if c.user.SessionID != uuid.Nil {
		except = &c.user.SessionID
	}
	if err := RevokeSessions(ctx, tx, c.user.UserID, except, revokeReasonChanged, now); err != nil {
		return err
	}
	return RecordAudit(ctx, tx, AuditEntry{
		TenantID: c.user.TenantID, ActorType: "staff", ActorID: c.user.UserID.String(), Action: "identity.password.change",
		EntityType: "identity.user", EntityID: c.user.UserID.String(), IP: c.try.in.ip(), RequestID: requestID, At: now,
	})
}

// Done trả lại chỗ đã giữ trong bộ đếm địa chỉ, máy: chỉ gọi khi đã đổi xong.
func (c *PasswordChange) Done() { c.try.giveBack() }
