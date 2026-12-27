package identity

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/identity/internal/store"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// Hạn của phiên và máy quen (ADR-53 quyết định 5, 7).
const (
	SessionMaxAge = 7 * 24 * time.Hour
	DeviceMaxAge  = 90 * 24 * time.Hour

	sessionIdle  = 12 * time.Hour
	touchEvery   = 5 * time.Minute
	maxSessions  = 5
	maxDevices   = 10
	sessionsKept = 30 * 24 * time.Hour
	cleanupRows  = 5000
)

// Lý do đóng phiên (identity.user_sessions.revoke_reason).
const (
	RevokeReasonLogout = "logout"
	RevokeReasonByUser = "by_user"
)

// Lỗi của phiên.
var (
	// ErrNoSession: cookie phiên thiếu, sai, hết hạn, đã đóng, hay người dùng không còn hoạt động.
	ErrNoSession = errors.New("identity: chưa đăng nhập hoặc phiên đã hết")
	// ErrSessionNotFound: không có phiên này trong các phiên đang mở của chính người gọi.
	ErrSessionNotFound = errors.New("identity: không có phiên này")
)

// createSession tạo phiên trong một transaction, khóa theo ADR-46: users → user_credentials (chỉ đường thường) →
// user_devices → user_sessions. Kiểm lại người dùng còn hoạt động và chuỗi băm đúng là chuỗi vừa so, nên quản lý vừa đặt
// lại mật khẩu thì lần đăng nhập đang chạy dở bằng mật khẩu cũ không tạo được phiên (errStale).
func (a *Authenticator) createSession(ctx context.Context, t *loginTry, newHash string) (LoginResult, error) {
	session := a.Tokens.newSession(t.tenantID)
	var device string
	err := a.tx(ctx, t.tenantID, func(ctx context.Context, tx pgx.Tx) error {
		q := store.New(tx)
		status, err := q.LockLoginUser(ctx, t.userID)
		if err != nil {
			return fmt.Errorf("khóa người đăng nhập: %w", err)
		}
		if status != statusActive {
			return errStale
		}
		if t.deviceID != uuid.Nil {
			device, err = a.renewDevice(ctx, q, t)
		} else {
			device, err = a.addDevice(ctx, q, t, newHash)
		}
		if err != nil {
			return err
		}
		return a.insertSession(ctx, tx, t, session)
	})
	if err != nil {
		return LoginResult{}, err
	}
	return LoginResult{Session: logging.Secret(session), Device: logging.Secret(device)}, nil
}

// renewDevice (đường máy quen): không khóa user_credentials để không phải chờ người đang gõ sai; chỉ xóa bộ đếm của máy.
func (a *Authenticator) renewDevice(ctx context.Context, q *store.Queries, t *loginTry) (string, error) {
	hash, err := q.GetPasswordHash(ctx, t.userID)
	if err != nil {
		return "", fmt.Errorf("đọc lại mật khẩu băm: %w", err)
	}
	if hash != t.hash {
		return "", errStale
	}
	n, err := q.RenewLoginDevice(ctx, store.RenewLoginDeviceParams{
		Now: t.now, ExpiresAt: t.now.Add(DeviceMaxAge), ID: t.deviceID, LockedUntil: t.lockedUntil,
	})
	if err != nil {
		return "", fmt.Errorf("gia hạn máy quen: %w", err)
	}
	if n == 0 {
		return "", errStale
	}
	return a.Tokens.signDevice(t.deviceBody), nil
}

// addDevice (đường thường): xóa bộ đếm chung, rồi thêm máy này vào máy quen. Mã trình duyệt gửi lên chỉ dùng tiếp khi
// database đang có mã đó (hai người chung một máy); không thì cấp mã mới.
func (a *Authenticator) addDevice(ctx context.Context, q *store.Queries, t *loginTry, newHash string) (string, error) {
	n, err := q.ClearCredentialAttempts(ctx, store.ClearCredentialAttemptsParams{
		NewHash: newHash, UserID: t.userID, PasswordHash: t.hash, LockedUntil: t.lockedUntil,
	})
	if err != nil {
		return "", fmt.Errorf("xóa bộ đếm lần sai: %w", err)
	}
	if n == 0 {
		return "", errStale
	}
	reuse := false
	if t.deviceHash != nil {
		if reuse, err = q.DeviceCodeExists(ctx, store.DeviceCodeExistsParams{CodeHash: t.deviceHash, Now: t.now}); err != nil {
			return "", fmt.Errorf("tìm mã máy: %w", err)
		}
	}
	token, hash := a.Tokens.newDevice()
	if reuse {
		token, hash = a.Tokens.signDevice(t.deviceBody), t.deviceHash
	}
	id, err := q.PutDevice(ctx, store.PutDeviceParams{
		TenantID: t.tenantID, UserID: t.userID, CodeHash: hash, Now: t.now, ExpiresAt: t.now.Add(DeviceMaxAge),
	})
	if err != nil {
		return "", fmt.Errorf("ghi máy quen: %w", err)
	}
	if err := q.EvictDevices(ctx, store.EvictDevicesParams{UserID: t.userID, KeepID: id, Others: maxDevices - 1}); err != nil {
		return "", fmt.Errorf("bỏ máy lâu không dùng: %w", err)
	}
	return token, nil
}

// insertSession đóng phiên cũ của trình duyệt và phiên vượt trần, rồi chèn phiên mới kèm nhật ký.
func (a *Authenticator) insertSession(ctx context.Context, tx pgx.Tx, t *loginTry, token string) error {
	q := store.New(tx)
	old := []byte{} // không NULL: câu so bằng <> với NULL sẽ bỏ mọi dòng
	// Phiên của shop khác để tự hết hạn: ngữ cảnh shop này không chạm tới được.
	if tenantID, hash, ok := a.Tokens.parseSession(string(t.in.SessionCookie)); ok && tenantID == t.tenantID {
		old = hash
	}
	if err := q.RevokeReplacedSessions(ctx, store.RevokeReplacedSessionsParams{
		Now: t.now, OldHash: old, UserID: t.userID, IdleSince: t.now.Add(-sessionIdle), Others: maxSessions - 1,
	}); err != nil {
		return fmt.Errorf("đóng phiên cũ: %w", err)
	}
	id, err := q.InsertSession(ctx, store.InsertSessionParams{
		TenantID: t.tenantID, UserID: t.userID, TokenHash: sum256(token), Ip: t.in.ip(), Now: t.now, ExpiresAt: t.now.Add(SessionMaxAge),
	})
	if err != nil {
		return fmt.Errorf("ghi phiên: %w", err)
	}
	if err := t.record(ctx, q, "success"); err != nil {
		return err
	}
	return RecordAudit(ctx, tx, AuditEntry{
		TenantID: t.tenantID, ActorType: "staff", ActorID: t.userID.String(), Action: "identity.login",
		EntityType: "identity.session", EntityID: id.String(), After: map[string]any{"knownDevice": t.deviceID != uuid.Nil},
		IP: t.in.ip(), RequestID: t.in.RequestID, At: t.now,
	})
}

// LoadSession đổi cookie phiên thành người gọi, và ghi "đang dùng" khi lần ghi trước đã quá 5 phút. Cookie rác bị loại
// trước khi chạm database. Trạng thái và quyền của người dùng nạp lại mỗi lần, không đệm. Lỗi: ErrNoSession, lỗi database.
func (a *Authenticator) LoadSession(ctx context.Context, cookie string) (AuthUser, error) {
	return a.loadSession(ctx, cookie, true)
}

// CheckSession như LoadSession nhưng không tính là đang dùng (luồng SSE kiểm lại mỗi 10 giây: không thì mở một tab là
// phiên không bao giờ nghỉ).
func (a *Authenticator) CheckSession(ctx context.Context, cookie string) (AuthUser, error) {
	return a.loadSession(ctx, cookie, false)
}

func (a *Authenticator) loadSession(ctx context.Context, cookie string, touch bool) (AuthUser, error) {
	tenantID, hash, ok := a.Tokens.parseSession(cookie)
	if !ok {
		return AuthUser{}, ErrNoSession
	}
	o := db.TxAPI
	o.ReadOnly = !touch
	now := a.Now()
	var u AuthUser
	err := tenancy.WithTenant(ctx, a.DB, tenantID, func(tx pgx.Tx) error {
		q := store.New(tx)
		s, err := q.GetLiveSession(ctx, store.GetLiveSessionParams{TokenHash: hash, Now: now, IdleSince: now.Add(-sessionIdle)})
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNoSession
		}
		if err != nil {
			return fmt.Errorf("đọc phiên: %w", err)
		}
		loaded, err := LoadUserByID(ctx, tx, s.UserID)
		if errors.Is(err, ErrLocked) || errors.Is(err, ErrUnknownUser) {
			return ErrNoSession
		}
		if err != nil {
			return err
		}
		if stale := now.Add(-touchEvery); touch && !s.LastSeenAt.After(stale) {
			if err := q.TouchSession(ctx, store.TouchSessionParams{Now: now, ID: s.ID, StaleBefore: stale}); err != nil {
				return fmt.Errorf("ghi lần dùng phiên: %w", err)
			}
		}
		loaded.SessionID = s.ID
		u = loaded
		return nil
	}, o)
	if err != nil {
		return AuthUser{}, err //nolint:wrapcheck // sentinel của gói hoặc lỗi đã bọc ở trên
	}
	return u, nil
}

// SessionInfo là một phiên đang mở của người gọi. Current: phiên của chính yêu cầu này.
type SessionInfo struct {
	ID                               uuid.UUID
	IP                               string
	CreatedAt, LastSeenAt, ExpiresAt time.Time
	Current                          bool
}

// ListSessions trả các phiên đang mở của u, dùng gần nhất đứng trước.
func (a *Authenticator) ListSessions(ctx context.Context, tx pgx.Tx, u AuthUser) ([]SessionInfo, error) {
	now := a.Now()
	rows, err := store.New(tx).ListLiveSessions(ctx, store.ListLiveSessionsParams{UserID: u.UserID, Now: now, IdleSince: now.Add(-sessionIdle)})
	if err != nil {
		return nil, fmt.Errorf("đọc các phiên đang mở: %w", err)
	}
	out := make([]SessionInfo, 0, len(rows))
	for _, r := range rows {
		out = append(out, SessionInfo{
			ID: r.ID, IP: r.Ip, CreatedAt: r.CreatedAt, LastSeenAt: r.LastSeenAt, ExpiresAt: r.ExpiresAt, Current: r.ID == u.SessionID,
		})
	}
	return out, nil
}

// RevokeSession đóng phiên id của chính u, kèm nhật ký. Phiên không có, đã đóng hay của người khác → ErrSessionNotFound.
func (a *Authenticator) RevokeSession(ctx context.Context, tx pgx.Tx, u AuthUser, id uuid.UUID, reason, ip, requestID string) error {
	now := a.Now()
	n, err := store.New(tx).RevokeSession(ctx, store.RevokeSessionParams{Now: now, Reason: reason, ID: id, UserID: u.UserID})
	if err != nil {
		return fmt.Errorf("đóng phiên: %w", err)
	}
	if n == 0 {
		return ErrSessionNotFound
	}
	action := "identity.session.revoke"
	if reason == RevokeReasonLogout {
		action = "identity.logout"
	}
	return RecordAudit(ctx, tx, AuditEntry{
		TenantID: u.TenantID, ActorType: "staff", ActorID: u.UserID.String(), Action: action,
		EntityType: "identity.session", EntityID: id.String(), IP: ip, RequestID: requestID, At: now,
	})
}

// RevokeSessions đóng mọi phiên của userID, trừ except khi khác nil (đổi mật khẩu giữ phiên đang dùng). Bên gọi khóa dòng
// identity.users trước (ADR-46) và tự ghi nhật ký của việc mình làm.
func RevokeSessions(ctx context.Context, tx pgx.Tx, userID uuid.UUID, except *uuid.UUID, reason string, now time.Time) error {
	var keep pgtype.UUID
	if except != nil {
		keep = pgtype.UUID{Bytes: *except, Valid: true}
	}
	if _, err := store.New(tx).RevokeUserSessions(ctx, store.RevokeUserSessionsParams{
		Now: now, Reason: reason, UserID: userID, ExceptID: keep,
	}); err != nil {
		return fmt.Errorf("đóng mọi phiên: %w", err)
	}
	return nil
}

// CleanupLogin xóa phiên hết hạn quá 30 ngày và máy quen hết hạn, mỗi bảng tối đa 5.000 dòng mỗi lần
// (schedules.CleanupFunc theo từng shop). login_attempts chỉ ghi thêm, không dọn.
func CleanupLogin(ctx context.Context, tx pgx.Tx, now time.Time) (int64, error) {
	q := store.New(tx)
	devices, err := q.DeleteExpiredDevices(ctx, store.DeleteExpiredDevicesParams{Before: now, MaxRows: cleanupRows})
	if err != nil {
		return 0, fmt.Errorf("dọn máy quen: %w", err)
	}
	sessions, err := q.DeleteOldSessions(ctx, store.DeleteOldSessionsParams{Before: now.Add(-sessionsKept), MaxRows: cleanupRows})
	if err != nil {
		return 0, fmt.Errorf("dọn phiên: %w", err)
	}
	return devices + sessions, nil
}
