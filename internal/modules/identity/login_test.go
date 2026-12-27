package identity

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"log/slog"
	"net/netip"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/metrics"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit"
)

const (
	goodPassword = "cầu vồng 7 sắc!" // mật khẩu của mọi người dùng thử
	badPassword  = "sai hoàn toàn 9?"
	lanName      = "lan.kho"
)

// loginEnv: database thật, một shop có người lanName, đồng hồ giả, chờ mốc giả (chỉ ghi lại độ dài).
type loginEnv struct {
	t      *testing.T
	s      *testkit.Staff
	a      *Authenticator
	reg    *metrics.Registry
	logs   *bytes.Buffer
	tenant uuid.UUID
	lan    uuid.UUID
	hash   string

	mu     sync.Mutex
	now    time.Time
	waits  []time.Duration
	onHash func()

	hashes atomic.Int64
}

func newLoginEnv(t *testing.T, mod ...func(*AuthenticatorOptions)) *loginEnv {
	t.Helper()
	e := &loginEnv{
		t: t, s: testkit.OpenStaff(t), reg: metrics.NewRegistry(), logs: &bytes.Buffer{},
		now: time.Now().UTC().Truncate(time.Microsecond),
	}
	h := NewHasher(HasherOptions{Wait: 30 * time.Second, OnHash: func() {
		e.hashes.Add(1)
		e.mu.Lock()
		f := e.onHash
		e.mu.Unlock()
		if f != nil {
			f()
		}
	}})
	o := AuthenticatorOptions{
		DB: e.s.App, Tokens: testTokens(t, 1), Hasher: h, Logger: slog.New(slog.NewJSONHandler(e.logs, nil)), Metrics: e.reg,
		Now: e.clock, TxTimeout: 20 * time.Second, LockTimeout: 10 * time.Second,
		Wait: func(_ context.Context, d time.Duration) {
			e.mu.Lock()
			defer e.mu.Unlock()
			e.waits = append(e.waits, d)
		},
	}
	for _, m := range mod {
		m(&o)
	}
	e.a = NewAuthenticator(o)
	e.hash = NewHasher(HasherOptions{}).hash(normalizePassword(goodPassword))
	e.tenant = e.s.Tenant(t, "A")
	e.lan = e.user(e.tenant, lanName)
	return e
}

func (e *loginEnv) clock() time.Time {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.now
}

func (e *loginEnv) advance(d time.Duration) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.now = e.now.Add(d)
}

// duringHash đặt việc chạy bên trong mỗi lần băm (nil: bỏ).
func (e *loginEnv) duringHash(f func()) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.onHash = f
}

func (e *loginEnv) takeWaits() []time.Duration {
	e.mu.Lock()
	defer e.mu.Unlock()
	w := e.waits
	e.waits = nil
	return w
}

// user tạo người có tên đăng nhập và mật khẩu goodPassword.
func (e *loginEnv) user(tenant uuid.UUID, name string) uuid.UUID {
	e.t.Helper()
	id := e.s.User(e.t, tenant, name+"@elimaz.test", "active")
	e.s.Login(e.t, tenant, id, name, e.hash)
	return id
}

func (e *loginEnv) input(name, pw, ip string) LoginInput {
	e.t.Helper()
	return LoginInput{Username: logging.Secret(name), Password: logging.Secret(pw), IP: netip.MustParseAddr(ip), RequestID: "r1"}
}

func (e *loginEnv) login(in LoginInput) (LoginResult, error) { return e.a.Login(e.t.Context(), in) }

// must đăng nhập phải đúng.
func (e *loginEnv) must(in LoginInput) LoginResult {
	e.t.Helper()
	res, err := e.login(in)
	if err != nil {
		e.t.Fatalf("đăng nhập phải đúng: %v\n%s", err, e.logs.String())
	}
	return res
}

func (e *loginEnv) wantFail(name string, in LoginInput) {
	e.t.Helper()
	if _, err := e.login(in); !errors.Is(err, ErrLoginFailed) {
		e.t.Fatalf("%s: %v, mong ErrLoginFailed", name, err)
	}
}

func (e *loginEnv) wantLimited(name string, in LoginInput) {
	e.t.Helper()
	_, err := e.login(in)
	var limited *RateLimitedError
	if !errors.As(err, &limited) || limited.RetryAfter <= 0 || limited.RetryAfter > attemptWindow {
		e.t.Fatalf("%s: %v, mong RateLimitedError", name, err)
	}
}

func (e *loginEnv) count(q string, args ...any) int {
	e.t.Helper()
	return e.s.CountIn(e.t, e.tenant, q, args...)
}

// failed là bộ đếm chung của lanName.
func (e *loginEnv) failed() int {
	e.t.Helper()
	return e.count("SELECT failed_count FROM identity.user_credentials WHERE user_id = $1", e.lan)
}

func (e *loginEnv) exec(q string, args ...any) {
	e.t.Helper()
	e.s.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(e.t.Context(), q, args...)
		return err //nolint:wrapcheck // Exec báo lỗi kèm ngữ cảnh
	})
}

// hold giữ khóa của câu q trong một transaction khác tới khi gọi hàm trả về.
func (e *loginEnv) hold(q string, args ...any) func() {
	e.t.Helper()
	ctx := context.WithoutCancel(e.t.Context())
	tx, err := e.s.Owner.Pool.Begin(ctx)
	if err != nil {
		e.t.Fatal(err)
	}
	release := sync.OnceFunc(func() { _ = tx.Rollback(ctx) })
	e.t.Cleanup(release)
	if _, err := tx.Exec(ctx, "SELECT set_config('app.tenant_id', $1, true)", e.tenant.String()); err != nil {
		e.t.Fatal(err)
	}
	tag, err := tx.Exec(ctx, q, args...)
	if err != nil || tag.RowsAffected() != 1 {
		e.t.Fatalf("giữ khóa: %d dòng, %v", tag.RowsAffected(), err)
	}
	return release
}

// counters là tổng từng chỉ số từ lần đọc trước.
func (e *loginEnv) counters() map[string]int64 {
	out := map[string]int64{}
	for _, r := range e.reg.Drain() {
		out[r.Name] += r.Count
	}
	return out
}

func TestLogin_LockAfterFive(t *testing.T) {
	t.Parallel()
	e := newLoginEnv(t)
	for range 5 {
		e.wantFail("sai", e.input(lanName, badPassword, "203.0.113.1"))
	}
	if c := e.counters(); c[MetricLoginLocked] != 1 || c[MetricLoginFailed] != 5 {
		t.Fatalf("chỉ số %v, mong một lần khóa và 5 lần sai", c)
	}
	e.advance(10 * time.Minute)
	e.wantFail("lần 6 đúng mật khẩu trong lúc khóa", e.input(lanName, goodPassword, "203.0.113.2"))
	if c := e.counters(); c[MetricLoginLocked] != 0 {
		t.Fatal("gõ trong lúc khóa không được báo khóa lần nữa")
	}
	// Gõ trong lúc khóa không kéo dài khóa: 16 phút sau lần thứ 5 là vào được.
	e.advance(6 * time.Minute)
	e.must(e.input(" LAN.Kho ", goodPassword, "203.0.113.2"))
	if n := e.failed(); n != 0 {
		t.Fatalf("đăng nhập đúng phải xóa bộ đếm, còn %d", n)
	}
	// Cửa sổ 15 phút: 4 lần sai rồi nghỉ 16 phút thì đếm lại từ 1.
	for range 4 {
		e.wantFail("sai", e.input(lanName, badPassword, "203.0.113.3"))
	}
	e.advance(16 * time.Minute)
	e.wantFail("sai", e.input(lanName, badPassword, "203.0.113.3"))
	if n := e.failed(); n != 1 {
		t.Fatalf("hết cửa sổ phải đếm lại từ 1, có %d", n)
	}
}

// 20 lần sai cùng lúc: đếm đủ 20, mà chỉ 5 mật khẩu được xét (chỉ lần được xét có dòng nhật ký).
func TestLogin_ParallelEvaluatesFive(t *testing.T) {
	t.Parallel()
	e := newLoginEnv(t)
	errs := make([]error, 20)
	var wg sync.WaitGroup
	for i := range errs {
		in := e.input(lanName, badPassword, fmt.Sprintf("203.0.113.%d", i+1))
		wg.Go(func() { _, errs[i] = e.a.Login(t.Context(), in) })
	}
	wg.Wait()
	for i, err := range errs {
		if !errors.Is(err, ErrLoginFailed) {
			t.Errorf("lần %d: %v", i, err)
		}
	}
	if n := e.failed(); n != 20 {
		t.Errorf("failed_count = %d, mong 20", n)
	}
	if n := e.count("SELECT count(*) FROM identity.login_attempts WHERE outcome = 'wrong_password'"); n != 5 {
		t.Errorf("%d lần được xét, mong 5", n)
	}
	if n := e.hashes.Load(); n != 20 {
		t.Errorf("%d lần băm, mong 20", n)
	}
}

// Mọi kiểu sai ra đúng một lỗi, cùng một lần băm, đều chờ mốc.
func TestLogin_SameAnswer(t *testing.T) {
	t.Parallel()
	e := newLoginEnv(t)
	noPassword := e.s.User(t, e.tenant, "moi@elimaz.test", "active")
	e.s.Login(t, e.tenant, noPassword, "chua.dat", "")
	stopped := e.user(e.tenant, "da.nghi")
	e.s.SetStatus(t, e.tenant, stopped, "locked")
	e.user(e.tenant, "dang.khoa")
	for range 5 {
		e.wantFail("sai", e.input("dang.khoa", badPassword, "203.0.113.9"))
	}
	broken := e.user(e.tenant, "hong")
	e.exec("UPDATE identity.user_credentials SET password_hash = 'hong' WHERE user_id = $1", broken)
	e.takeWaits()
	for name, in := range map[string]LoginInput{
		"sai mật khẩu":        e.input(lanName, badPassword, "203.0.113.1"),
		"tên lạ":              e.input("khong.co", goodPassword, "203.0.113.1"),
		"tên sai dạng":        e.input("Tên có dấu!", goodPassword, "203.0.113.1"),
		"tên rỗng":            e.input("", goodPassword, "203.0.113.1"),
		"mật khẩu rỗng":       e.input(lanName, "", "203.0.113.1"),
		"chưa đặt mật khẩu":   e.input("chua.dat", goodPassword, "203.0.113.1"),
		"bị quản lý khóa":     e.input("da.nghi", goodPassword, "203.0.113.1"),
		"đang khóa tạm":       e.input("dang.khoa", goodPassword, "203.0.113.1"),
		"chuỗi băm lưu hỏng":  e.input("hong", goodPassword, "203.0.113.1"),
		"mật khẩu quá dài":    e.input(lanName, strings.Repeat("dài ", 500), "203.0.113.1"),
		"mật khẩu người khác": e.input("chua.dat", badPassword, "203.0.113.1"),
	} {
		before := e.hashes.Load()
		res, err := e.login(in)
		if err != ErrLoginFailed || res != (LoginResult{}) { //nolint:errorlint // phải đúng một giá trị lỗi, không kèm gì
			t.Errorf("%s: %v, mong đúng ErrLoginFailed", name, err)
		}
		if n := e.hashes.Load() - before; n != 1 {
			t.Errorf("%s: %d lần băm, mong 1", name, n)
		}
		if w := e.takeWaits(); len(w) != 1 || w[0] != loginFloor {
			t.Errorf("%s: chờ %v, mong một lần 500 ms", name, w)
		}
	}
	if n := e.count("SELECT count(*) FROM identity.user_sessions"); n != 0 {
		t.Errorf("có %d phiên được tạo", n)
	}
	if n := e.count("SELECT count(*) FROM identity.login_attempts WHERE outcome = 'user_locked' AND user_id = $1", stopped); n != 1 {
		t.Errorf("người bị quản lý khóa gõ đúng: %d dòng nhật ký, mong 1", n)
	}
}

func TestLogin_IPLimit(t *testing.T) {
	t.Parallel()
	e := newLoginEnv(t)
	const ip = "203.0.113.1"
	for range 3 {
		e.must(e.input(lanName, goodPassword, ip)) // đúng thì không tính
	}
	for i := range 20 {
		e.wantFail("sai", e.input(fmt.Sprintf("la.%d", i), badPassword, ip))
	}
	before := e.hashes.Load()
	e.wantLimited("lần 21", e.input(lanName, goodPassword, ip))
	if e.hashes.Load() != before {
		t.Fatal("429 không được băm")
	}
	if n := e.failed(); n != 0 {
		t.Fatalf("429 không được tăng bộ đếm tài khoản, có %d", n)
	}
	e.must(e.input(lanName, goodPassword, "203.0.113.2"))
	e.advance(attemptWindow)
	e.must(e.input(lanName, goodPassword, ip))
}

// Mốc 500 ms tính từ lúc có chỗ băm, không tính lúc chờ chỗ (người ngoài kéo dài được). Quá một mốc thì sang mốc kế.
func TestLogin_FailureFloor(t *testing.T) {
	t.Parallel()
	e := newLoginEnv(t)
	for _, c := range []struct{ took, wait time.Duration }{
		{120 * time.Millisecond, 380 * time.Millisecond},
		{620 * time.Millisecond, 380 * time.Millisecond},
	} {
		e.takeWaits()
		e.duringHash(func() { e.advance(c.took) })
		e.wantFail("sai", e.input(lanName, badPassword, "203.0.113.1"))
		if w := e.takeWaits(); len(w) != 1 || w[0] != c.wait {
			t.Fatalf("băm mất %v: chờ %v, mong %v", c.took, w, c.wait)
		}
	}
	var held []func()
	for range defaultHashSlots {
		r, err := e.a.Hasher.acquire(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		held = append(held, r)
	}
	e.duringHash(func() { e.advance(120 * time.Millisecond) })
	done := make(chan error, 1)
	in := e.input("la.hoan.toan", badPassword, "203.0.113.2")
	go func() {
		_, err := e.a.Login(context.WithoutCancel(t.Context()), in)
		done <- err
	}()
	for attemptsOf(e.a.addresses, "203.0.113.2") == 0 { // đã giữ chỗ IP: đang hoặc sắp chờ chỗ băm
		time.Sleep(time.Millisecond)
	}
	e.advance(1300 * time.Millisecond)
	for _, r := range held {
		r()
	}
	if err := <-done; !errors.Is(err, ErrLoginFailed) {
		t.Fatal(err)
	}
	if w := e.takeWaits(); len(w) != 1 || w[0] != 380*time.Millisecond {
		t.Fatalf("chờ chỗ băm 1,3 giây rồi băm 120 ms: chờ %v, mong 380 ms", w)
	}
}

func attemptsOf(l *attemptLimiter, key string) int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return len(l.hits[key])
}

// Lỗi máy chủ chỉ xảy ra với tên có thật (bước 5) hay mật khẩu đúng (bước 7), nên phải trông như sai mật khẩu.
func TestLogin_LockTimeoutLooksFailed(t *testing.T) {
	t.Parallel()
	e := newLoginEnv(t, func(o *AuthenticatorOptions) { o.LockTimeout = 50 * time.Millisecond })
	for name, q := range map[string]string{
		"bước 5, bộ đếm đang bị khóa dòng":     "SELECT 1 FROM identity.user_credentials WHERE user_id = $1 FOR UPDATE",
		"bước 7, người dùng đang bị khóa dòng": "SELECT 1 FROM identity.users WHERE id = $1 FOR UPDATE",
	} {
		release := e.hold(q, e.lan)
		e.counters()
		before := e.hashes.Load()
		e.wantFail(name, e.input(lanName, goodPassword, "203.0.113.1"))
		if n := e.hashes.Load() - before; n != 1 {
			t.Errorf("%s: %d lần băm, mong 1", name, n)
		}
		if c := e.counters(); c[MetricLoginError] != 1 {
			t.Errorf("%s: chỉ số %v, mong một %s", name, c, MetricLoginError)
		}
		release()
	}
	if n := e.count("SELECT count(*) FROM identity.user_sessions"); n != 0 {
		t.Fatalf("có %d phiên được tạo", n)
	}
	e.must(e.input(lanName, goodPassword, "203.0.113.1"))
}

// Mật khẩu bị đặt lại, hay người dùng bị khóa, đúng lúc đang băm mật khẩu cũ: không được tạo phiên.
func TestLogin_PasswordChangedMidway(t *testing.T) {
	t.Parallel()
	e := newLoginEnv(t)
	first := e.must(e.input(lanName, goodPassword, "203.0.113.1"))
	known := e.input(lanName, goodPassword, "203.0.113.1")
	known.DeviceCookie = first.Device
	sessions := e.count("SELECT count(*) FROM identity.user_sessions")
	for name, in := range map[string]LoginInput{"đường thường": e.input(lanName, goodPassword, "203.0.113.1"), "máy quen": known} {
		for change, q := range map[string][2]string{
			"đổi mật khẩu": {
				"UPDATE identity.user_credentials SET password_hash = password_hash || 'x' WHERE user_id = $1",
				"UPDATE identity.user_credentials SET password_hash = rtrim(password_hash, 'x') WHERE user_id = $1",
			},
			"khóa người dùng": {
				"UPDATE identity.users SET status = 'locked' WHERE id = $1",
				"UPDATE identity.users SET status = 'active' WHERE id = $1",
			},
		} {
			e.duringHash(func() { e.exec(q[0], e.lan) })
			e.wantFail(name+", "+change, in)
			e.duringHash(nil)
			e.exec(q[1], e.lan)
		}
	}
	if n := e.count("SELECT count(*) FROM identity.user_sessions"); n != sessions {
		t.Fatalf("số phiên %d → %d", sessions, n)
	}
}

// Gửi rồi ngắt kết nối không phải là đoán miễn phí.
func TestLogin_DisconnectStillCounts(t *testing.T) {
	t.Parallel()
	e := newLoginEnv(t)
	ctx, cancel := context.WithCancel(t.Context())
	e.duringHash(cancel)
	if _, err := e.a.Login(ctx, e.input(lanName, badPassword, "203.0.113.1")); !errors.Is(err, ErrLoginFailed) {
		t.Fatal(err)
	}
	if n := e.failed(); n != 1 {
		t.Errorf("failed_count = %d, mong 1", n)
	}
	if n := e.count("SELECT count(*) FROM identity.login_attempts"); n != 1 {
		t.Errorf("%d dòng nhật ký, mong 1", n)
	}
	if n := attemptsOf(e.a.addresses, "203.0.113.1"); n != 1 {
		t.Errorf("%d lần tính cho IP, mong 1", n)
	}
}

func TestLogin_HashBusy(t *testing.T) {
	t.Parallel()
	h := NewHasher(HasherOptions{Slots: 1, Wait: 10 * time.Millisecond})
	e := newLoginEnv(t, func(o *AuthenticatorOptions) { o.Hasher = h })
	release, err := h.acquire(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if _, err := e.login(e.input(lanName, badPassword, "203.0.113.1")); !errors.Is(err, ErrHashBusy) {
		t.Fatalf("%v, mong ErrHashBusy", err)
	}
	release()
	if n, m := e.failed(), attemptsOf(e.a.addresses, "203.0.113.1"); n != 0 || m != 0 {
		t.Fatalf("503 không được tính lần sai: tài khoản %d, IP %d", n, m)
	}
	e.must(e.input(lanName, goodPassword, "203.0.113.1"))
}

// Trình duyệt đang có phiên: cùng shop thì phiên cũ bị đóng (kể cả của người khác), khác shop thì để yên.
func TestLogin_OtherTenantCookie(t *testing.T) {
	t.Parallel()
	e := newLoginEnv(t)
	other := e.s.Tenant(t, "B")
	e.user(other, "nguoi.shop.b")
	e.user(e.tenant, "hoa")
	b := e.must(e.input("nguoi.shop.b", goodPassword, "203.0.113.1"))
	in := e.input("hoa", goodPassword, "203.0.113.1")
	in.SessionCookie = b.Session
	hoa := e.must(in)
	if u, err := e.a.LoadSession(t.Context(), string(b.Session)); err != nil || u.TenantID != other {
		t.Fatalf("phiên của shop khác phải còn: %v", err)
	}
	in = e.input(lanName, goodPassword, "203.0.113.1")
	in.SessionCookie = hoa.Session
	lan := e.must(in)
	if _, err := e.a.LoadSession(t.Context(), string(hoa.Session)); !errors.Is(err, ErrNoSession) {
		t.Fatalf("phiên cũ của trình duyệt phải đóng: %v", err)
	}
	if u, err := e.a.LoadSession(t.Context(), string(lan.Session)); err != nil || u.UserID != e.lan || u.TenantID != e.tenant {
		t.Fatalf("phiên mới: %+v, %v", u, err)
	}
	// Mã shop trong cookie chỉ chọn ngữ cảnh: phiên thật của A không mở được ở B dù ký lại đúng HMAC.
	parts := strings.Split(string(lan.Session), ".")
	forged := e.a.Tokens.sign(labelSession, parts[0]+"."+other.String()+"."+parts[2])
	if _, err := e.a.LoadSession(t.Context(), forged); !errors.Is(err, ErrNoSession) {
		t.Fatalf("đổi mã shop trong cookie: %v, mong ErrNoSession", err)
	}
}

// Chuỗi băm bằng thông số cũ được băm lại ở lần đăng nhập đúng đường thường.
func TestLogin_RehashOldParams(t *testing.T) {
	t.Parallel()
	e := newLoginEnv(t)
	old := phc{memory: 8192, time: 1, threads: 1, salt: randomBytes(saltLen)}
	old.sum = old.derive(normalizePassword(goodPassword), hashLen)
	e.exec("UPDATE identity.user_credentials SET password_hash = $2 WHERE user_id = $1", e.lan, old.String())
	e.must(e.input(lanName, goodPassword, "203.0.113.1"))
	if n := e.count("SELECT count(*) FROM identity.user_credentials WHERE user_id = $1 AND password_hash LIKE '$argon2id$v=19$m=19456,t=2,p=1$%'", e.lan); n != 1 {
		t.Fatal("chuỗi băm chưa được đổi sang thông số mới")
	}
	e.must(e.input(lanName, goodPassword, "203.0.113.1"))
}

func TestLoginAttempts_AppendOnly(t *testing.T) {
	t.Parallel()
	e := newLoginEnv(t)
	e.must(e.input(lanName, goodPassword, "203.0.113.1"))
	e.s.CheckOwnerAppendOnly(t, e.tenant,
		"UPDATE identity.login_attempts SET outcome = 'success'", "DELETE FROM identity.login_attempts", "TRUNCATE identity.login_attempts")
}

func TestDevice_BypassesSharedLock(t *testing.T) {
	t.Parallel()
	e := newLoginEnv(t)
	const ip = "203.0.113.1"
	dev := e.must(e.input(lanName, goodPassword, ip)).Device
	for range 5 {
		e.wantFail("người ngoài gõ sai", e.input(lanName, badPassword, ip))
	}
	for i := range 15 {
		e.wantFail("làm đầy IP", e.input(fmt.Sprintf("la.%d", i), badPassword, ip))
	}
	e.wantLimited("máy lạ cùng IP", e.input(lanName, goodPassword, ip))
	in := e.input(lanName, goodPassword, ip)
	in.DeviceCookie = dev
	res := e.must(in)
	if body, _, ok := e.a.Tokens.parseDevice(string(res.Device)); !ok || !strings.HasPrefix(string(dev), body+".") {
		t.Error("máy quen phải giữ nguyên mã")
	}
	if n := e.failed(); n != 5 {
		t.Errorf("vào từ máy quen không được xóa khóa chung: failed_count %d", n)
	}
	e.wantFail("máy lạ vẫn bị khóa chung chặn", e.input(lanName, goodPassword, "203.0.113.2"))
}

func TestDevice_OwnLock(t *testing.T) {
	t.Parallel()
	e := newLoginEnv(t)
	const ip = "203.0.113.1"
	in := e.input(lanName, badPassword, ip)
	in.DeviceCookie = e.must(e.input(lanName, goodPassword, ip)).Device
	for range 5 {
		e.wantFail("sai từ máy quen", in)
	}
	if n := attemptsOf(e.a.addresses, ip); n != 0 {
		t.Fatalf("máy quen chưa khóa không tính vào IP, có %d", n)
	}
	in.Password = goodPassword
	e.wantFail("lần 6 đúng", in)
	if n := e.failed(); n != 0 {
		t.Fatalf("máy quen bị khóa không được rơi về bộ đếm chung, có %d", n)
	}
	if n := attemptsOf(e.a.addresses, ip); n != 1 {
		t.Fatalf("máy quen đang khóa phải tính vào IP, có %d", n)
	}
	e.must(e.input(lanName, goodPassword, ip)) // máy khác của cùng người vẫn vào
	e.advance(16 * time.Minute)
	e.must(in)
}

// Cookie máy còn đúng HMAC mà dòng đã xóa: IP đầy là 429, không tăng bộ đếm tài khoản; quá 20 lần theo mã máy thì bị chặn
// trước khi lấy chỗ băm.
func TestDevice_DeletedRowLimited(t *testing.T) {
	t.Parallel()
	e := newLoginEnv(t)
	const ip = "203.0.113.1"
	in := e.input(lanName, badPassword, ip)
	in.DeviceCookie = e.must(e.input(lanName, goodPassword, "203.0.113.2")).Device
	e.exec("DELETE FROM identity.user_devices WHERE user_id = $1", e.lan)
	for i := range 20 {
		e.wantFail("làm đầy IP", e.input(fmt.Sprintf("la.%d", i), badPassword, ip))
	}
	before := e.hashes.Load()
	e.takeWaits()
	for range 20 {
		e.wantLimited("dòng máy đã xóa, IP đầy", in)
	}
	if w := e.takeWaits(); len(w) != 20 || w[0] != loginFloor {
		t.Errorf("429 sau khi tra database phải chờ mốc: %v", w)
	}
	e.wantLimited("quá 20 lần theo mã máy", in)
	if w := e.takeWaits(); len(w) != 0 {
		t.Errorf("hết chỗ theo mã máy phải bị chặn trước chỗ băm, có chờ %v", w)
	}
	if e.hashes.Load() != before {
		t.Error("429 không được băm")
	}
	if n := e.failed(); n != 0 {
		t.Errorf("429 không được tăng bộ đếm tài khoản, có %d", n)
	}
}

// Cookie máy sai, hết hạn, của người khác: như không có cookie (bộ đếm chung, tính vào IP).
func TestDevice_NotOwner(t *testing.T) {
	t.Parallel()
	e := newLoginEnv(t)
	hoa := e.user(e.tenant, "hoa")
	dev := string(e.must(e.input(lanName, goodPassword, "203.0.113.1")).Device)
	try := func(name, user string, id uuid.UUID, cookie string) {
		t.Helper()
		e.exec("UPDATE identity.user_credentials SET failed_count = 0, first_failed_at = NULL WHERE user_id = $1", id)
		e.a.addresses = newAttemptLimiter(maxAttemptKeys)
		in := e.input(user, badPassword, "203.0.113.5")
		in.DeviceCookie = logging.Secret(cookie)
		e.wantFail(name, in)
		if n := e.count("SELECT failed_count FROM identity.user_credentials WHERE user_id = $1", id); n != 1 {
			t.Errorf("%s: bộ đếm chung %d, mong 1", name, n)
		}
		if n := attemptsOf(e.a.addresses, "203.0.113.5"); n != 1 {
			t.Errorf("%s: IP %d, mong 1", name, n)
		}
	}
	try("của người khác", "hoa", hoa, dev)
	try("sai HMAC", lanName, e.lan, dev[:len(dev)-1]+"_")
	try("rác", lanName, e.lan, "abc")
	e.advance(DeviceMaxAge + time.Minute)
	try("hết hạn", lanName, e.lan, dev)
}

// Tối đa 10 máy mỗi người, bỏ máy lâu không dùng nhất; hai người chung một máy có hai dòng cùng mã.
func TestDevice_MaxTen(t *testing.T) {
	t.Parallel()
	e := newLoginEnv(t)
	hoa := e.user(e.tenant, "hoa")
	first := e.must(e.input(lanName, goodPassword, "203.0.113.1")).Device
	for range 10 {
		e.advance(time.Minute)
		e.must(e.input(lanName, goodPassword, "203.0.113.1"))
	}
	if n := e.count("SELECT count(*) FROM identity.user_devices WHERE user_id = $1", e.lan); n != 10 {
		t.Fatalf("%d máy, mong 10", n)
	}
	_, hash, _ := e.a.Tokens.parseDevice(string(first))
	if n := e.count("SELECT count(*) FROM identity.user_devices WHERE code_hash = $1", hash); n != 0 {
		t.Fatal("máy cũ nhất phải bị bỏ")
	}
	in := e.input(lanName, goodPassword, "203.0.113.1")
	in.DeviceCookie = first // mã không còn trong database: cấp mã mới
	again := e.must(in).Device
	if _, h, _ := e.a.Tokens.parseDevice(string(again)); bytes.Equal(h, hash) {
		t.Fatal("mã đã bị bỏ không được dùng lại")
	}
	shared := e.input("hoa", goodPassword, "203.0.113.1")
	shared.DeviceCookie = again
	_, hash, _ = e.a.Tokens.parseDevice(string(e.must(shared).Device))
	if n := e.count("SELECT count(*) FROM identity.user_devices WHERE code_hash = $1 AND user_id IN ($2, $3)", hash, e.lan, hoa); n != 2 {
		t.Fatalf("hai người chung một máy: %d dòng cùng mã, mong 2", n)
	}
}

func TestSession_Idle(t *testing.T) {
	t.Parallel()
	e := newLoginEnv(t)
	seen := func() (at time.Time) {
		e.s.Exec(t, e.tenant, func(tx pgx.Tx) error {
			return tx.QueryRow(t.Context(), "SELECT last_seen_at FROM identity.user_sessions").Scan(&at)
		})
		return at.UTC()
	}
	tok := string(e.must(e.input(lanName, goodPassword, "203.0.113.1")).Session)
	load := func(want error) {
		t.Helper()
		if _, err := e.a.LoadSession(t.Context(), tok); !errors.Is(err, want) {
			t.Fatalf("LoadSession: %v, mong %v", err, want)
		}
	}
	start := e.clock()
	e.advance(4 * time.Minute)
	load(nil)
	if !seen().Equal(start) {
		t.Fatal("chưa quá 5 phút thì không ghi lại last_seen_at")
	}
	e.advance(2 * time.Minute)
	if _, err := e.a.CheckSession(t.Context(), tok); err != nil || !seen().Equal(start) {
		t.Fatalf("CheckSession không được tính là đang dùng: %v, %v", err, seen())
	}
	load(nil)
	if !seen().Equal(e.clock()) {
		t.Fatal("quá 5 phút thì phải ghi last_seen_at")
	}
	e.advance(11*time.Hour + 59*time.Minute)
	load(nil)
	e.advance(12*time.Hour + time.Minute)
	load(ErrNoSession)
}

func TestSession_Max(t *testing.T) {
	t.Parallel()
	e := newLoginEnv(t)
	tok := string(e.must(e.input(lanName, goodPassword, "203.0.113.1")).Session)
	for range 27 { // 6 ngày 18 giờ, luôn đang dùng
		e.advance(6 * time.Hour)
		if _, err := e.a.LoadSession(t.Context(), tok); err != nil {
			t.Fatalf("còn trong 7 ngày: %v", err)
		}
	}
	e.advance(6*time.Hour + time.Minute)
	if _, err := e.a.LoadSession(t.Context(), tok); !errors.Is(err, ErrNoSession) {
		t.Fatalf("7 ngày 1 phút: %v, mong ErrNoSession", err)
	}
}

func TestSession_MaxFive(t *testing.T) {
	t.Parallel()
	e := newLoginEnv(t)
	e.user(e.tenant, "hoa")
	hoa := string(e.must(e.input("hoa", goodPassword, "203.0.113.9")).Session)
	toks := make([]string, 6)
	for i := range toks {
		e.advance(time.Minute)
		toks[i] = string(e.must(e.input(lanName, goodPassword, "203.0.113.1")).Session)
	}
	if _, err := e.a.LoadSession(t.Context(), toks[0]); !errors.Is(err, ErrNoSession) {
		t.Fatalf("phiên cũ nhất phải đóng: %v", err)
	}
	lan, err := e.a.LoadSession(t.Context(), toks[5])
	if err != nil {
		t.Fatal(err)
	}
	var list []SessionInfo
	inTx := func(fn func(tx pgx.Tx) error) error {
		return tenancy.WithTenant(t.Context(), e.s.App, e.tenant, fn) //nolint:wrapcheck // trả nguyên cho test
	}
	if err := inTx(func(tx pgx.Tx) (err error) { list, err = e.a.ListSessions(t.Context(), tx, lan); return err }); err != nil {
		t.Fatal(err)
	}
	if len(list) != 5 || !list[0].Current || list[0].ID != lan.SessionID || list[1].Current || list[0].IP != "203.0.113.1" {
		t.Fatalf("danh sách phiên: %+v", list)
	}
	other, err := e.a.LoadSession(t.Context(), hoa)
	if err != nil {
		t.Fatal(err)
	}
	revoke := func(id uuid.UUID) error {
		return inTx(func(tx pgx.Tx) error { return e.a.RevokeSession(t.Context(), tx, lan, id, RevokeReasonByUser, "", "r") })
	}
	if err := revoke(other.SessionID); !errors.Is(err, ErrSessionNotFound) {
		t.Fatalf("đóng phiên của người khác: %v", err)
	}
	if err := revoke(list[1].ID); err != nil {
		t.Fatal(err)
	}
	if err := revoke(list[1].ID); !errors.Is(err, ErrSessionNotFound) {
		t.Fatalf("đóng lần hai: %v", err)
	}
	if err := inTx(func(tx pgx.Tx) error {
		return RevokeSessions(t.Context(), tx, e.lan, &lan.SessionID, "password_changed", e.clock())
	}); err != nil {
		t.Fatal(err)
	}
	for i, tok := range toks {
		if _, err := e.a.LoadSession(t.Context(), tok); (err == nil) != (i == 5) {
			t.Errorf("phiên %d sau khi đóng mọi phiên khác: %v", i, err)
		}
	}
	if _, err := e.a.LoadSession(t.Context(), hoa); err != nil {
		t.Errorf("phiên của người khác phải còn: %v", err)
	}
}

// Database chỉ giữ sha256 của cookie, không giữ mã nào đọc lại được.
func TestSession_TokenHashed(t *testing.T) {
	t.Parallel()
	e := newLoginEnv(t)
	res := e.must(e.input(lanName, goodPassword, "203.0.113.1"))
	want := sha256.Sum256([]byte(res.Session))
	if n := e.count("SELECT count(*) FROM identity.user_sessions WHERE token_hash = $1", want[:]); n != 1 {
		t.Fatal("token_hash phải là sha256 của cả cookie")
	}
	for _, tok := range []logging.Secret{res.Session, res.Device} {
		random := strings.Split(string(tok), ".")
		for _, table := range []string{"identity.user_sessions", "identity.user_devices", "identity.login_attempts", "identity.audit_logs"} {
			if n := e.count("SELECT count(*) FROM "+table+" AS x WHERE x::text LIKE '%' || $1 || '%'", random[len(random)-2]); n != 0 {
				t.Errorf("%s có mã thật của cookie", table)
			}
		}
	}
}

// Cookie rác không mở kết nối nào: DB nil mà vẫn trả lời được.
func TestSession_BadCookieNoDB(t *testing.T) {
	t.Parallel()
	tk := testTokens(t, 1)
	a := NewAuthenticator(AuthenticatorOptions{Tokens: tk, Hasher: NewHasher(HasherOptions{})})
	good := tk.newSession(uuid.New())
	device, _ := tk.newDevice()
	for name, c := range map[string]string{
		"rỗng": "", "rác": "abc", "quá dài": good + "x", "sai HMAC": good[:len(good)-2] + "__",
		"khóa khác": testTokens(t, 2).newSession(uuid.New()), "mã shop toàn 0": tk.newSession(uuid.Nil), "cookie máy": device,
	} {
		if _, err := a.LoadSession(t.Context(), c); !errors.Is(err, ErrNoSession) {
			t.Errorf("%s: %v, mong ErrNoSession", name, err)
		}
	}
}

func TestCleanupLogin(t *testing.T) {
	t.Parallel()
	e := newLoginEnv(t)
	e.must(e.input(lanName, goodPassword, "203.0.113.1"))
	clean := func(at time.Time) (n int64) {
		t.Helper()
		if err := tenancy.WithTenant(t.Context(), e.s.App, e.tenant, func(tx pgx.Tx) (err error) {
			n, err = CleanupLogin(t.Context(), tx, at)
			return err
		}); err != nil {
			t.Fatal(err)
		}
		return n
	}
	end := e.clock().Add(SessionMaxAge)
	if n := clean(end.Add(29 * 24 * time.Hour)); n != 0 {
		t.Fatalf("hết hạn 29 ngày: xóa %d dòng, mong 0", n)
	}
	if n := clean(end.Add(31 * 24 * time.Hour)); n != 1 {
		t.Fatalf("hết hạn 31 ngày: xóa %d dòng, mong 1 phiên", n)
	}
	if n := clean(e.clock().Add(DeviceMaxAge + time.Hour)); n != 1 {
		t.Fatalf("máy quen hết hạn: xóa %d dòng, mong 1", n)
	}
	if n := e.count("SELECT count(*) FROM identity.login_attempts"); n != 1 {
		t.Fatalf("login_attempts không được dọn, còn %d", n)
	}
}
