package identity

import (
	"context"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"net/netip"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/identity/internal/store"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/metrics"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// RouteKindStaffUsername là loại khóa của platform.tenant_routes dùng cho tên đăng nhập (đã chuẩn hóa chữ thường).
const RouteKindStaffUsername = "staff_username"

// Số của một lần đăng nhập (ADR-53 quyết định 4, 5).
const (
	// loginFloor: mọi thất bại chỉ được trả ở bội số của mốc này, tính từ lúc có chỗ băm.
	loginFloor = 500 * time.Millisecond
	// maxLoginFails lần sai trong lockWindow thì khóa lockFor.
	maxLoginFails = 5
	lockWindow    = 15 * time.Minute
	lockFor       = 15 * time.Minute

	resolveTimeout = 2 * time.Second
	// Hạn mặc định của mỗi transaction lúc đăng nhập và của một lần chờ khóa trong đó.
	loginTxTimeout   = 300 * time.Millisecond
	loginLockTimeout = 100 * time.Millisecond
)

// Tên chỉ số của đăng nhập (platform.metrics_minute); luật cảnh báo đọc ở internal/platform/observability/rules.go.
const (
	MetricLoginFailed      = "login_failed"       // mọi thất bại, gồm tên lạ
	MetricLoginLocked      = "login_locked"       // một bộ đếm (chung hay của một máy) vừa bị khóa
	MetricLoginError       = "login_error"        // lỗi máy chủ được trả như thất bại thường
	MetricLoginRateLimited = "login_rate_limited" // 429
	MetricLoginTableFull   = "login_ip_table_full"
	MetricLoginNoIP        = "login_ip_missing" // máy thật thiếu Cf-Connecting-Ip
	// MetricPasswordServer: đặt mật khẩu bằng lệnh trên máy chủ, đếm trước khi ghi; mỗi lần đều cảnh báo gấp.
	MetricPasswordServer = "login_password_server"
)

// ErrLoginFailed là câu trả lời duy nhất cho mọi kiểu đăng nhập hỏng: tên lạ, sai mật khẩu, đang khóa, chưa có mật khẩu,
// lỗi máy chủ ở giữa chừng.
var ErrLoginFailed = errors.New("identity: tên đăng nhập hoặc mật khẩu không đúng")

// RateLimitedError là lỗi hết lượt thử theo IP; thử lại sau RetryAfter.
type RateLimitedError struct{ RetryAfter time.Duration }

func (*RateLimitedError) Error() string { return "identity: thử đăng nhập quá nhiều lần" }

// errStale: lúc tạo phiên thì mật khẩu, trạng thái hay bộ đếm đã khác lúc so mật khẩu.
var errStale = errors.New("identity: dữ liệu đăng nhập vừa đổi")

var usernamePattern = regexp.MustCompile(`^[a-z0-9._-]{3,50}$`)

// NormalizeUsername cắt khoảng trắng hai đầu, đổi chữ thường và cho biết tên có đúng dạng không.
func NormalizeUsername(s string) (string, bool) {
	s = strings.ToLower(strings.TrimSpace(s))
	return s, usernamePattern.MatchString(s)
}

// AuthenticatorOptions là đầu vào của NewAuthenticator. Now, Wait trống: đồng hồ thật.
type AuthenticatorOptions struct {
	DB      *db.DB
	Tokens  *Tokens
	Hasher  *Hasher
	Logger  *slog.Logger
	Metrics *metrics.Registry
	Now     func() time.Time
	// Wait chờ d hoặc tới khi ctx hủy (chờ mốc trả lời của một lần thất bại).
	Wait func(ctx context.Context, d time.Duration)
	// TxTimeout, LockTimeout trống: 300 ms, 100 ms. Test nới ra để máy chậm không làm đỏ ca khác.
	TxTimeout, LockTimeout time.Duration
}

// Authenticator là đăng nhập bằng tên và mật khẩu, và phiên đăng nhập (STAFF_AUTH=password). Một tiến trình dùng một bản:
// bộ đếm IP và máy nằm trong bộ nhớ.
type Authenticator struct {
	AuthenticatorOptions

	addresses, devices *attemptLimiter
}

// NewAuthenticator dựng Authenticator.
func NewAuthenticator(o AuthenticatorOptions) *Authenticator {
	if o.Now == nil {
		o.Now = time.Now
	}
	if o.TxTimeout <= 0 {
		o.TxTimeout = loginTxTimeout
	}
	if o.LockTimeout <= 0 {
		o.LockTimeout = loginLockTimeout
	}
	if o.Wait == nil {
		o.Wait = func(ctx context.Context, d time.Duration) {
			t := time.NewTimer(d)
			defer t.Stop()
			select {
			case <-t.C:
			case <-ctx.Done():
			}
		}
	}
	return &Authenticator{
		AuthenticatorOptions: o,
		addresses:            newAttemptLimiter(maxAttemptKeys), devices: newAttemptLimiter(maxAttemptKeys),
	}
}

// Count cộng một vào chỉ số name.
func (a *Authenticator) Count(name string) {
	if a.Metrics != nil {
		a.Metrics.Inc(name, "", 1)
	}
}

// LoginInput là một lần đăng nhập. IP không hợp lệ: thiếu địa chỉ thật, dùng chung một chỗ đếm. DeviceCookie,
// SessionCookie là hai cookie trình duyệt đang có (rỗng khi không có).
type LoginInput struct {
	Username, Password          logging.Secret
	DeviceCookie, SessionCookie logging.Secret
	IP                          netip.Addr
	RequestID                   string
}

// String che mật khẩu và cookie khi lỡ in bằng fmt: logging.Secret chỉ tự che trong slog.
func (LoginInput) String() string { return "[Redacted]" }

func (in LoginInput) ip() string {
	if !in.IP.IsValid() {
		return ""
	}
	return in.IP.Unmap().WithZone("").String()
}

// LoginResult là giá trị hai cookie của một lần đăng nhập đúng; chỉ đi vào Set-Cookie.
type LoginResult struct{ Session, Device logging.Secret }

// String che hai cookie khi lỡ in bằng fmt.
func (LoginResult) String() string { return "[Redacted]" }

// loginTry là trạng thái của một lần thử.
type loginTry struct {
	in  LoginInput
	now time.Time

	deviceBody string
	deviceHash []byte
	address    *attemptSlot // chỗ theo IP
	device     *attemptSlot // chỗ theo mã máy

	tenantID, userID uuid.UUID // userID uuid.Nil: tên lạ
	status, hash     string
	deviceID         uuid.UUID // khác uuid.Nil: đi đường máy quen
	evaluated        bool      // lần này được xét (bộ đếm chưa khóa)
	failed           int32
	lockedUntil      pgtype.Timestamptz
}

func (t *loginTry) giveBack() {
	t.address.giveBack()
	t.device.giveBack()
}

// Login chạy một lần đăng nhập theo đúng thứ tự của ADR-53 quyết định 4. Lỗi: ErrLoginFailed, *RateLimitedError,
// ErrHashBusy, lỗi database khi chưa tra được shop, lỗi của ctx khi khách bỏ đi lúc chờ chỗ băm.
//
// Từ khi có chỗ băm, việc chạy tới hết dù khách ngắt kết nối, và lần sai vẫn tính: không thì gửi rồi ngắt là đoán miễn phí.
func (a *Authenticator) Login(ctx context.Context, in LoginInput) (LoginResult, error) {
	t := &loginTry{in: in, now: a.Now()}
	if err := a.reserve(t); err != nil {
		return LoginResult{}, err
	}
	release, err := a.Hasher.acquire(ctx)
	if err != nil {
		t.giveBack()
		return LoginResult{}, err
	}
	defer release()
	start := a.Now()
	t.now = start
	work := context.WithoutCancel(ctx)

	name, known, err := a.resolve(work, t)
	if err != nil {
		t.giveBack()
		return LoginResult{}, err
	}
	res, err := a.attempt(work, t, name, known, release)
	if err == nil {
		t.giveBack()
		return res, nil
	}
	release()
	elapsed := a.Now().Sub(start)
	a.Wait(ctx, loginFloor-elapsed%loginFloor)
	return LoginResult{}, err
}

// reserve giữ chỗ trong bộ nhớ trước khi lấy chỗ băm: theo mã máy khi cookie máy đúng HMAC, không thì theo IP.
func (a *Authenticator) reserve(t *loginTry) error {
	if body, hash, ok := a.Tokens.parseDevice(string(t.in.DeviceCookie)); ok {
		t.deviceBody, t.deviceHash = body, hash
		s, _, free := a.devices.reserve(t.now, attemptTier{hex.EncodeToString(hash), attemptsPerDevice})
		if free && s.counted {
			t.device = s
			return nil
		}
	}
	return a.reserveAddress(t)
}

func (a *Authenticator) reserveAddress(t *loginTry) error {
	if t.address != nil {
		return nil
	}
	s, wait, ok := a.addresses.reserve(t.now, ipTiers(t.in.IP)...)
	if !ok {
		a.Count(MetricLoginRateLimited)
		return &RateLimitedError{RetryAfter: wait}
	}
	if !s.counted {
		a.Count(MetricLoginTableFull)
	}
	t.address = s
	return nil
}

// resolve tìm shop theo tên. Tên lạ hay sai dạng vẫn tra (một khóa không bao giờ có) và nhận một mã shop ngẫu nhiên, để
// bước sau cũng mở transaction như tên thật.
func (a *Authenticator) resolve(ctx context.Context, t *loginTry) (name string, known bool, err error) {
	ctx, cancel := context.WithTimeout(ctx, resolveTimeout)
	defer cancel()
	name, valid := NormalizeUsername(string(t.in.Username))
	if !valid {
		name = "?"
	}
	t.tenantID, known, err = tenancy.Resolve(ctx, a.DB, RouteKindStaffUsername, name)
	if err != nil {
		return "", false, fmt.Errorf("tra shop lúc đăng nhập: %w", err)
	}
	if !known {
		t.tenantID = uuid.New()
	}
	return name, known, nil
}

// attempt: tính trước một lần thử, băm đúng một lần ngoài transaction, rồi tạo phiên hoặc ghi lần sai. Lỗi trả về chỉ là
// ErrLoginFailed hoặc *RateLimitedError.
func (a *Authenticator) attempt(ctx context.Context, t *loginTry, name string, known bool, release func()) (LoginResult, error) {
	err := a.tx(ctx, t.tenantID, func(ctx context.Context, tx pgx.Tx) error { return a.count(ctx, tx, t, name) })
	if _, limited := errors.AsType[*RateLimitedError](err); limited {
		return LoginResult{}, err
	}
	if err != nil { // vẫn băm đúng một lần, và luôn là thất bại dù mật khẩu đúng
		a.failure(ctx, err)
		t.evaluated, t.hash = false, ""
	}
	pw := normalizePassword(string(t.in.Password))
	match, outdated := a.Hasher.verify(t.hash, pw)
	if known && match && t.evaluated && t.status == statusActive {
		newHash := t.hash
		if outdated && t.deviceID == uuid.Nil {
			newHash = a.Hasher.hash(pw)
		}
		release()
		res, err := a.createSession(ctx, t, newHash)
		if err == nil {
			return res, nil
		}
		if !errors.Is(err, errStale) {
			a.failure(ctx, err)
		}
	} else {
		release()
		a.recordFailure(ctx, t, match)
	}
	a.countFailure(ctx, t)
	return LoginResult{}, ErrLoginFailed
}

// countFailure ghi chỉ số của một lần sai, và một dòng log khi chính lần này làm khóa bộ đếm.
func (a *Authenticator) countFailure(ctx context.Context, t *loginTry) {
	a.Count(MetricLoginFailed)
	if t.evaluated && t.lockedUntil.Valid {
		a.Count(MetricLoginLocked)
		a.Logger.LogAttrs(ctx, slog.LevelWarn, "khóa tạm đăng nhập",
			slog.String("user", "U-"+t.userID.String()[:8]), slog.Bool("known_device", t.deviceID != uuid.Nil))
	}
}

// failure: lỗi máy chủ trả như thất bại thường (lỗi khác mặt là lộ tên có thật), nên phải thấy được ở chỉ số và log.
func (a *Authenticator) failure(ctx context.Context, err error) {
	a.Count(MetricLoginError)
	a.Logger.LogAttrs(ctx, slog.LevelError, "lỗi giữa lúc đăng nhập", logging.Err(err))
}

// tx chạy fn đúng một lần, chờ khóa và cả bước đều có hạn, để lỗi không trượt sang mốc trả lời sau.
func (a *Authenticator) tx(ctx context.Context, tenantID uuid.UUID, fn func(context.Context, pgx.Tx) error) error {
	ctx, cancel := context.WithTimeout(ctx, a.TxTimeout)
	defer cancel()
	return tenancy.WithTenant(ctx, a.DB, tenantID, func(tx pgx.Tx) error { return fn(ctx, tx) }, //nolint:wrapcheck // fn đã bọc
		db.TxOptions{LockTimeout: a.LockTimeout, StatementTimeout: a.TxTimeout, Once: true})
}

// count: (a) có phải máy quen đang không bị khóa của người này → (b) không thì giữ chỗ theo IP nếu chưa giữ → (c) rồi mới
// tăng đúng một bộ đếm. Hết chỗ IP thì chưa bộ đếm nào tăng, nên IP đã bị chặn không khóa được người khác.
func (a *Authenticator) count(ctx context.Context, tx pgx.Tx, t *loginTry, name string) error {
	q := store.New(tx)
	u, err := q.GetLoginUser(ctx, name)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return fmt.Errorf("đọc người đăng nhập: %w", err)
	}
	t.userID, t.status, t.hash = u.ID, u.Status, u.PasswordHash
	var dev store.GetLoginDeviceRow
	if t.userID != uuid.Nil && t.deviceHash != nil {
		dev, err = q.GetLoginDevice(ctx, store.GetLoginDeviceParams{Now: t.now, UserID: t.userID, CodeHash: t.deviceHash})
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("đọc máy quen: %w", err)
		}
	}
	if dev.ID == uuid.Nil || dev.Locked {
		if err := a.reserveAddress(t); err != nil {
			return err
		}
	}
	if t.userID == uuid.Nil {
		return nil
	}
	return t.countUser(ctx, q, dev.ID)
}

// countUser tăng bộ đếm của máy quen deviceID (kể cả khi nó đang khóa: không rơi về bộ đếm chung), hoặc bộ đếm chung.
func (t *loginTry) countUser(ctx context.Context, q *store.Queries, deviceID uuid.UUID) error {
	windowStart, lockUntil := t.now.Add(-lockWindow), t.now.Add(lockFor)
	if deviceID != uuid.Nil {
		c, err := q.CountDeviceAttempt(ctx, store.CountDeviceAttemptParams{
			Now: t.now, WindowStart: windowStart, MaxAttempts: maxLoginFails, LockUntil: lockUntil, ID: deviceID,
		})
		if err != nil {
			return fmt.Errorf("đếm lần thử của máy quen: %w", err)
		}
		t.deviceID, t.failed, t.lockedUntil = deviceID, c.FailedCount, c.LockedUntil
	} else {
		c, err := q.CountCredentialAttempt(ctx, store.CountCredentialAttemptParams{
			Now: t.now, WindowStart: windowStart, MaxAttempts: maxLoginFails, LockUntil: lockUntil, UserID: t.userID,
		})
		if errors.Is(err, pgx.ErrNoRows) { // chưa đặt mật khẩu: không có gì để khóa
			t.evaluated = true
			return nil
		}
		if err != nil {
			return fmt.Errorf("đếm lần thử: %w", err)
		}
		t.failed, t.lockedUntil = c.FailedCount, c.LockedUntil
	}
	t.evaluated = !t.lockedUntil.Valid || t.failed == maxLoginFails
	return nil
}

// recordFailure ghi một dòng login_attempts cho người có thật; lần gõ trong lúc khóa chỉ nằm ở chỉ số, để người ngoài
// không làm đầy bảng được.
func (a *Authenticator) recordFailure(ctx context.Context, t *loginTry, match bool) {
	if t.userID == uuid.Nil || !t.evaluated {
		return
	}
	outcome := "wrong_password"
	switch {
	case t.hash == "":
		outcome = "no_password"
	case match:
		outcome = "user_locked"
	}
	err := a.tx(ctx, t.tenantID, func(ctx context.Context, tx pgx.Tx) error { return t.record(ctx, store.New(tx), outcome) })
	if err != nil {
		a.failure(ctx, err)
	}
}

func (t *loginTry) record(ctx context.Context, q *store.Queries, outcome string) error {
	if err := q.InsertLoginAttempt(ctx, store.InsertLoginAttemptParams{
		TenantID: t.tenantID, UserID: t.userID, Outcome: outcome, KnownDevice: t.deviceID != uuid.Nil, Ip: t.in.ip(), Now: t.now,
	}); err != nil {
		return fmt.Errorf("ghi lần đăng nhập: %w", err)
	}
	return nil
}
