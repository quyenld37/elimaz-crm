package httpapi

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"maps"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/config"
	"elimaz.com.vn/crm/internal/platform/metrics"
	"elimaz.com.vn/crm/internal/platform/realtime"
	"elimaz.com.vn/crm/internal/testkit"
)

const (
	staffName     = "lan.kho"
	staffPassword = "cầu vồng 7 sắc!"
	staffIP       = "203.0.113.1"
)

// neverVerifier là bộ kiểm thẻ Access nhận mọi thẻ; test đòi nó không được gọi ở chế độ password.
type neverVerifier struct{ calls atomic.Int64 }

func (v *neverVerifier) Verify(context.Context, string) (string, error) {
	v.calls.Add(1)
	return "la@elimaz.test", nil
}

// passwordDeps: Deps ở chế độ password, không có database (đủ cho các bước đứng trước database).
func passwordDeps(t *testing.T, logs io.Writer) Deps {
	t.Helper()
	tokens, err := identity.NewTokens("ka:" + base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{7}, 32)))
	if err != nil {
		t.Fatal(err)
	}
	logger := slog.New(slog.NewJSONHandler(logs, nil))
	return Deps{
		Config: config.Config{ConsoleOrigins: []string{testOrigin}, StaffAuth: config.StaffAuthPassword, Env: "test"}, Logger: logger,
		StaffLogin: identity.NewAuthenticator(identity.AuthenticatorOptions{
			Tokens: tokens, Hasher: identity.NewHasher(identity.HasherOptions{}), Logger: logger,
		}),
	}
}

func jsonRequest(t *testing.T, method, path, body string, mod ...func(*http.Request)) *http.Request {
	t.Helper()
	req := httptest.NewRequestWithContext(t.Context(), method, path, strings.NewReader(body))
	req.Header.Set("Origin", testOrigin)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set(clientIPHeader, staffIP)
	for _, m := range mod {
		m(req)
	}
	return req
}

func serve(h http.Handler, req *http.Request) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func setHeader(name, value string) func(*http.Request) {
	return func(r *http.Request) { r.Header.Set(name, value) }
}

func dropHeader(name string) func(*http.Request) {
	return func(r *http.Request) { r.Header.Del(name) }
}

func loginBody(name, pw string) string {
	b, _ := json.Marshal(map[string]string{"username": name, "password": pw}) //nolint:errchkjson // chuỗi, không lỗi
	return string(b)
}

const loginPath = "/api/v1/auth/login"

// Chế độ access (mặc định): các đường của chế độ password y như đường không có, kể cả khi thiếu Origin.
func TestAccessMode_LoginRoutesNotFound(t *testing.T) {
	t.Parallel()
	for _, mode := range []string{"", config.StaffAuthAccess} {
		d := passwordDeps(t, io.Discard)
		d.Config.StaffAuth = mode
		d.Access = &neverVerifier{}
		srv := NewServer(d)
		unknown := serve(srv, jsonRequest(t, http.MethodPost, "/api/v1/khong-co", "{}"))
		for _, r := range [][2]string{
			{http.MethodPost, loginPath},
			{http.MethodPost, "/api/v1/auth/logout"},
			{http.MethodGet, "/api/v1/auth/sessions"},
			{http.MethodDelete, "/api/v1/auth/sessions/" + uuid.NewString()},
			{http.MethodGet, accountURL}, {http.MethodPut, accountURL}, {http.MethodPut, passwordURL},
		} {
			for name, mod := range map[string]func(*http.Request){"có Origin": setHeader("X", "1"), "thiếu Origin": dropHeader("Origin")} {
				rec := serve(srv, jsonRequest(t, r[0], r[1], loginBody("a", "b"), mod))
				expect(t, mode+" "+r[1]+" "+name, rec, http.StatusNotFound, "not_found")
				if !slices.Equal(headerNames(rec), headerNames(unknown)) {
					t.Errorf("%s: header %v, đường không có %v", r[1], headerNames(rec), headerNames(unknown))
				}
			}
		}
	}
}

func headerNames(rec *httptest.ResponseRecorder) []string {
	return slices.Sorted(maps.Keys(rec.Header()))
}

// Mỗi chế độ chỉ nhận đúng loại của nó: thẻ Access ở chế độ password, cookie phiên ở chế độ access đều không được đọc.
func TestAuthMode_OnlyOne(t *testing.T) {
	t.Parallel()
	v := &neverVerifier{}
	d := passwordDeps(t, io.Discard)
	d.Access = v
	srv := NewServer(d)
	get := func(mod ...func(*http.Request)) *http.Request {
		return jsonRequest(t, http.MethodGet, "/api/v1/me", "", mod...)
	}
	expect(t, "password: chỉ có thẻ Access", serve(srv, get(setHeader("Cf-Access-Jwt-Assertion", "the"))), 401, "login_required")
	expect(t, "password: không có gì", serve(srv, get()), 401, "login_required")
	expect(t, "password: cookie rác", serve(srv, get(setHeader("Cookie", sessionCookie+"=abc"))), 401, "login_required")
	d.Config.StaffAuth = config.StaffAuthAccess
	expect(t, "access: chỉ có cookie phiên", serve(NewServer(d), get(setHeader("Cookie", sessionCookie+"=abc"))), 401, "unauthenticated")
	if n := v.calls.Load(); n != 0 {
		t.Errorf("bộ kiểm thẻ bị gọi %d lần", n)
	}
	// Quên nối bộ đăng nhập: đóng, không mở cửa.
	d.Config.StaffAuth, d.StaffLogin = config.StaffAuthPassword, nil
	srv = NewServer(d)
	expect(t, "thiếu bộ đăng nhập, route nhân viên", serve(srv, get(setHeader("Cookie", sessionCookie+"=abc"))), 401, "login_required")
	expect(t, "thiếu bộ đăng nhập, login", serve(srv, jsonRequest(t, http.MethodPost, loginPath, loginBody("a", "b"))), 503, "retry_later")
}

func TestLogin_NeedsOrigin(t *testing.T) {
	t.Parallel()
	srv := NewServer(passwordDeps(t, io.Discard))
	send := func(body string, mod ...func(*http.Request)) *httptest.ResponseRecorder {
		return serve(srv, jsonRequest(t, http.MethodPost, loginPath, body, mod...))
	}
	ok := loginBody(staffName, staffPassword)
	expect(t, "thiếu Origin", send(ok, dropHeader("Origin")), 403, "bad_origin")
	expect(t, "Origin lạ", send(ok, setHeader("Origin", "https://elimaz.test")), 403, "bad_origin")
	expect(t, "không phải JSON", send(ok, setHeader("Content-Type", "text/plain")), 403, "bad_origin")
	expect(t, "JSON hỏng", send(`{"username":`), 400, "bad_request")
	expect(t, "thiếu mật khẩu", send(`{"username":"a"}`), 400, "bad_request")
	expect(t, "quá 4 KiB", send(loginBody(staffName, strings.Repeat("x", 5000))), 413, "body_too_large")
	expect(t, "quá 4 KiB, không khai độ dài", send(loginBody(staffName, strings.Repeat("x", 5000)),
		func(r *http.Request) { r.ContentLength = -1 }), 413, "body_too_large")
}

// Lệnh ghi của nhân viên có cookie vẫn phải có Origin của CRM.
func TestSession_OriginRequired(t *testing.T) {
	t.Parallel()
	srv := NewServer(passwordDeps(t, io.Discard))
	for name, mod := range map[string]func(*http.Request){
		"thiếu": dropHeader("Origin"), "lạ": setHeader("Origin", "https://crm.elimaz.test.xau.test"),
	} {
		expect(t, name, serve(srv, jsonRequest(t, http.MethodPost, "/api/v1/auth/logout", "{}", mod,
			setHeader("Cookie", sessionCookie+"=abc"))), 403, "bad_origin")
	}
}

func TestLogin_BusyAndLimited(t *testing.T) {
	t.Parallel()
	d := passwordDeps(t, io.Discard)
	for _, c := range []struct {
		err         error
		status      int
		code, after string
	}{
		{identity.ErrHashBusy, 503, "retry_later", "1"},
		{&identity.RateLimitedError{RetryAfter: 90 * time.Second}, 429, "rate_limited", "90"},
	} {
		rec := httptest.NewRecorder()
		requestID(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { writeLoginError(d, w, r, c.err) })).
			ServeHTTP(rec, jsonRequest(t, http.MethodPost, loginPath, ""))
		expect(t, c.code, rec, c.status, c.code)
		if got := rec.Header().Get("Retry-After"); got != c.after {
			t.Errorf("%s: Retry-After %q, mong %q", c.code, got, c.after)
		}
	}
}

func TestClientIP_MissingInProduction(t *testing.T) {
	t.Parallel()
	for _, c := range []struct{ env, header, want string }{
		{"production", staffIP, staffIP},
		{"production", "", ""},
		{"staging", "", ""},
		{"", "", ""},
		{"production", "khong-phai-ip", ""},
		{"dev", "", "192.0.2.1"},
		{"test", "", "192.0.2.1"},
		{"dev", staffIP, staffIP},
	} {
		reg := metrics.NewRegistry()
		d := Deps{Config: config.Config{Env: c.env}, StaffLogin: identity.NewAuthenticator(identity.AuthenticatorOptions{Metrics: reg})}
		req := jsonRequest(t, http.MethodPost, loginPath, "", setHeader(clientIPHeader, c.header), setHeader("X-Forwarded-For", "198.51.100.9"))
		req.RemoteAddr = "192.0.2.1:1234"
		var want netip.Addr
		if c.want != "" {
			want = netip.MustParseAddr(c.want)
		}
		if got := loginIP(d, req); got != want {
			t.Errorf("%+v: %v", c, got)
		}
		if n := len(reg.Drain()); (n == 1) != (c.want == "") {
			t.Errorf("%+v: %d chỉ số thiếu địa chỉ", c, n)
		}
	}
}

// pwEnv: database thật, một shop có staffName (chưa có quyền nào), máy chủ ở chế độ password.
type pwEnv struct {
	t      *testing.T
	s      *testkit.Staff
	d      Deps
	srv    http.Handler
	logs   *bytes.Buffer
	tenant uuid.UUID
	user   uuid.UUID

	offset atomic.Int64 // đồng hồ đăng nhập = giờ thật + offset
	ticks  atomic.Int64 // số lần đồng hồ được hỏi
}

func newPwEnv(t *testing.T) *pwEnv {
	t.Helper()
	e := &pwEnv{t: t, s: testkit.OpenStaff(t), logs: &bytes.Buffer{}}
	e.d = passwordDeps(t, &lockedBuffer{buf: e.logs})
	o := e.d.StaffLogin.AuthenticatorOptions
	o.DB, o.TxTimeout, o.LockTimeout = e.s.App, 20*time.Second, 10*time.Second
	o.Wait = func(context.Context, time.Duration) {}
	o.Now = func() time.Time {
		e.ticks.Add(1)
		return time.Now().Add(time.Duration(e.offset.Load())).Truncate(time.Microsecond)
	}
	e.d.DB, e.d.StaffLogin = e.s.App, identity.NewAuthenticator(o)
	e.srv = NewServer(e.d)
	e.tenant = e.s.Tenant(t, "A")
	e.user = e.s.User(t, e.tenant, "lan@elimaz.test", "active")
	hash, err := o.Hasher.HashPassword(t.Context(), staffName, staffPassword)
	if err != nil {
		t.Fatal(err)
	}
	e.s.Login(t, e.tenant, e.user, staffName, hash)
	return e
}

// login đăng nhập đúng và trả hai cookie.
func (e *pwEnv) login(mod ...func(*http.Request)) (session, device *http.Cookie) {
	e.t.Helper()
	rec := serve(e.srv, jsonRequest(e.t, http.MethodPost, loginPath, loginBody(staffName, staffPassword), mod...))
	res := rec.Result()
	defer func() { _ = res.Body.Close() }()
	cs := res.Cookies()
	if rec.Code != http.StatusNoContent || rec.Body.Len() != 0 || len(cs) != 2 || cs[0].Name != sessionCookie || cs[1].Name != deviceCookie {
		e.t.Fatalf("đăng nhập: mã %d, %d cookie, thân %s", rec.Code, len(cs), rec.Body.String())
	}
	return cs[0], cs[1]
}

func withCookies(cs ...*http.Cookie) func(*http.Request) {
	return func(r *http.Request) {
		for _, c := range cs {
			r.AddCookie(c)
		}
	}
}

func (e *pwEnv) send(method, path string, cs ...*http.Cookie) *httptest.ResponseRecorder {
	e.t.Helper()
	return serve(e.srv, jsonRequest(e.t, method, path, "{}", withCookies(cs...), setHeader("Idempotency-Key", uuid.NewString())))
}

// Người chưa có quyền nào vẫn đăng nhập, xem mình, xem và đóng phiên, thoát ra được.
func TestLogin_SessionLifecycle(t *testing.T) {
	t.Parallel()
	e := newPwEnv(t)
	session, device := e.login()
	const flags = "; Path=/; Max-Age=%d; HttpOnly; Secure; SameSite=Strict"
	if got, want := session.Raw, sessionCookie+"="+session.Value+fmt.Sprintf(flags, 7*24*3600); got != want {
		t.Errorf("cookie phiên:\n%s\nmong\n%s", got, want)
	}
	if got, want := device.Raw, deviceCookie+"="+device.Value+fmt.Sprintf(flags, 90*24*3600); got != want {
		t.Errorf("cookie máy:\n%s\nmong\n%s", got, want)
	}
	me := e.send(http.MethodGet, "/api/v1/me", session)
	if me.Code != http.StatusOK || !strings.Contains(me.Body.String(), `"authMode":"password"`) {
		t.Fatalf("me: %d %s", me.Code, me.Body.String())
	}
	other, _ := e.login()
	var list struct {
		Sessions []struct {
			ID      string `json:"id"`
			Current bool   `json:"current"`
			IP      string `json:"ip"`
		} `json:"sessions"`
	}
	rec := e.send(http.MethodGet, "/api/v1/auth/sessions", session)
	if err := json.Unmarshal(rec.Body.Bytes(), &list); err != nil || rec.Code != http.StatusOK || len(list.Sessions) != 2 {
		t.Fatalf("danh sách phiên: %d %v %s", rec.Code, err, rec.Body.String())
	}
	for _, s := range list.Sessions {
		if s.IP != staffIP {
			t.Errorf("phiên ghi địa chỉ %q", s.IP)
		}
		if !s.Current {
			expect(t, "đóng phiên kia", e.send(http.MethodDelete, "/api/v1/auth/sessions/"+s.ID, session), 204, "")
		}
	}
	expect(t, "phiên kia đã đóng", e.send(http.MethodGet, "/api/v1/me", other), 401, "login_required")
	expect(t, "phiên không có", e.send(http.MethodDelete, "/api/v1/auth/sessions/"+uuid.NewString(), session), 404, "not_found")

	out := e.send(http.MethodPost, "/api/v1/auth/logout", session, device)
	expect(t, "đăng xuất", out, 204, "")
	if got := out.Header().Values("Set-Cookie"); len(got) != 1 || got[0] != sessionCookie+"=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict" {
		t.Errorf("đăng xuất phải xóa đúng cookie phiên: %v", got)
	}
	expect(t, "sau đăng xuất", e.send(http.MethodGet, "/api/v1/me", session), 401, "login_required")
	expect(t, "lệnh ghi sau đăng xuất", e.send(http.MethodPost, "/api/v1/auth/logout", session), 401, "login_required")
	if n := e.s.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs
		WHERE action IN ('identity.login', 'identity.logout', 'identity.session.revoke')`); n != 4 {
		t.Errorf("%d dòng nhật ký, mong 4", n)
	}
}

// Máy quen còn dùng được sau khi đăng xuất: khóa chung đang bật mà vẫn vào.
func TestDevice_KeptAfterLogout(t *testing.T) {
	t.Parallel()
	e := newPwEnv(t)
	session, device := e.login()
	expect(t, "đăng xuất", e.send(http.MethodPost, "/api/v1/auth/logout", session), 204, "")
	bad := func() *httptest.ResponseRecorder {
		return serve(e.srv, jsonRequest(t, http.MethodPost, loginPath, loginBody(staffName, "sai hoàn toàn 9?")))
	}
	for range 5 {
		expect(t, "sai", bad(), 401, "login_failed")
	}
	expect(t, "máy lạ", serve(e.srv, jsonRequest(t, http.MethodPost, loginPath, loginBody(staffName, staffPassword))), 401, "login_failed")
	if _, again := e.login(withCookies(device)); again.Value != device.Value {
		t.Error("máy quen phải giữ mã cũ")
	}
}

// Tên lạ, sai mật khẩu, đang khóa: câu trả lời giống nhau từng byte trừ mã yêu cầu; quá 20 lần thì 429.
func TestLogin_SameResponse(t *testing.T) {
	t.Parallel()
	e := newPwEnv(t)
	try := func(name, pw string) *httptest.ResponseRecorder {
		return serve(e.srv, jsonRequest(t, http.MethodPost, loginPath, loginBody(name, pw), setHeader("X-Request-Id", "r1")))
	}
	first := try("khong.co", staffPassword)
	expect(t, "tên lạ", first, 401, "login_failed")
	answers := map[string]*httptest.ResponseRecorder{"tên sai dạng": try("Lạ!", staffPassword)}
	for i := range 5 {
		answers[fmt.Sprintf("sai lần %d", i+1)] = try(staffName, "sai hoàn toàn 9?")
	}
	answers["đang khóa, đúng mật khẩu"] = try(staffName, staffPassword)
	for name, rec := range answers {
		if rec.Code != first.Code || rec.Body.String() != first.Body.String() || !maps.EqualFunc(rec.Header(), first.Header(), slices.Equal) {
			t.Errorf("%s: %d %s %v\ntên lạ: %d %s %v", name, rec.Code, rec.Body.String(), rec.Header(), first.Code, first.Body.String(), first.Header())
		}
	}
	for range 20 - 1 - len(answers) {
		expect(t, "chưa đủ 20", try("khong.co", staffPassword), 401, "login_failed")
	}
	limited := try("khong.co", staffPassword)
	expect(t, "lần 21", limited, 429, "rate_limited")
	if limited.Header().Get("Retry-After") == "" {
		t.Error("429 thiếu Retry-After")
	}
}

// Log, cả khi khóa tạm và khi database hỏng, không có tên đăng nhập, mật khẩu hay cookie.
func TestLogs_NoCredentials(t *testing.T) {
	t.Parallel()
	e := newPwEnv(t)
	session, device := e.login()
	wrong := "Sai-Mat-Khau-9"
	bad := func() *httptest.ResponseRecorder {
		return serve(e.srv, jsonRequest(t, http.MethodPost, loginPath, loginBody(staffName, wrong), withCookies(session)))
	}
	for range 5 {
		expect(t, "sai", bad(), 401, "login_failed")
	}
	owner := withCookies(session)
	e.s.Exec(t, e.tenant, func(tx pgx.Tx) error { return identity.EnsureDefaultRoles(t.Context(), tx, e.tenant) })
	assignRole(t, e.s, e.tenant, e.user, "owner")
	for _, r := range []struct{ method, path, body string }{
		{http.MethodPost, usersURL, accountBody("hoa.ban", nil)},
		{http.MethodPost, usersURL, accountBody("hoa.ban", map[string]any{"password": wrong})},
		{http.MethodPost, usersURL, `{"username":"hoa.ban","password":["` + wrong + `"],"displayName":"x"}`},
		{http.MethodPut, staffPasswordPath(e.user.String()), resetBody(newPassword)},
		{http.MethodPut, passwordURL, passwordsBody(wrong, newPassword)},
		{http.MethodPut, passwordURL, `{"current":"` + wrong + `","next":7}`},
		{http.MethodGet, usersURL + "/username-check?username=hoa.ban", ""},
	} {
		rec := serve(e.srv, jsonRequest(t, r.method, r.path, r.body, owner, setHeader("Idempotency-Key", uuid.NewString())))
		for _, secret := range []string{wrong, newPassword, "hoa.ban"} {
			if strings.Contains(rec.Body.String(), secret) {
				t.Errorf("%s %s: câu trả lời có %q", r.method, r.path, secret)
			}
		}
	}
	if !strings.Contains(e.logs.String(), "khóa tạm đăng nhập") {
		t.Fatalf("phải có log khóa tạm: %s", e.logs.String())
	}
	e.s.App.Pool.Close()
	if rec := bad(); rec.Code < 500 {
		t.Errorf("database hỏng: mã %d", rec.Code)
	}
	if rec := e.call(http.MethodPut, passwordURL, passwordsBody(wrong, newPassword), session); rec.Code < 500 {
		t.Errorf("database hỏng, đổi mật khẩu: mã %d", rec.Code)
	}
	if rec := e.send(http.MethodGet, "/api/v1/me", session, device); rec.Code < 500 {
		t.Errorf("database hỏng, đọc phiên: mã %d", rec.Code)
	}
	logs := e.logs.String()
	for _, secret := range []string{staffName, staffPassword, wrong, newPassword, "hoa.ban", session.Value, device.Value} {
		if strings.Contains(logs, secret) {
			t.Errorf("log có %q", secret)
		}
	}
	for _, in := range []any{identity.LoginInput{Password: "bi-mat-1"}, identity.LoginResult{Session: "bi-mat-1", Device: "bi-mat-1"},
		identity.PasswordChangeInput{Current: "bi-mat-1", Next: "bi-mat-1"}, identity.ServerPassword{Hash: "bi-mat-1"}} {
		if s := fmt.Sprintf("%v %+v", in, in); strings.Contains(s, "bi-mat-1") {
			t.Errorf("in ra lộ bí mật: %s", s)
		}
	}
}

// idleBus là Bus không có báo hiệu nào.
type idleBus struct{ realtime.Bus }

func (idleBus) Subscribe(identity.AuthUser, func(realtime.Frame)) func() { return func() {} }
func (idleBus) Status() (bool, int)                                      { return true, 1 }

// openStream mở luồng SSE thật bằng cookie; kênh trả về đóng khi máy chủ đóng luồng.
func (e *pwEnv) openStream(session *http.Cookie) <-chan struct{} {
	e.t.Helper()
	d := e.d
	d.Realtime, d.SSE = idleBus{}, realtime.SSEOptions{CheckEvery: 20 * time.Millisecond}
	srv := httptest.NewServer(NewServer(d))
	e.t.Cleanup(srv.Close)
	ctx, cancel := context.WithCancel(e.t.Context())
	e.t.Cleanup(cancel)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, srv.URL+"/api/v1/stream", nil)
	if err != nil {
		e.t.Fatal(err)
	}
	req.AddCookie(session)
	res, err := srv.Client().Do(req) //nolint:bodyclose // đóng trong goroutine đọc luồng bên dưới
	if err != nil {
		e.t.Fatal(err)
	}
	if res.StatusCode != http.StatusOK {
		_ = res.Body.Close()
		e.t.Fatalf("mở luồng: mã %d", res.StatusCode)
	}
	closed := make(chan struct{})
	go func() {
		defer close(closed)
		defer func() { _ = res.Body.Close() }()
		_, _ = io.Copy(io.Discard, res.Body)
	}()
	return closed
}

// waitChecks chờ luồng kiểm lại thêm ít nhất n lần (mỗi lần hỏi đồng hồ một lần).
func (e *pwEnv) waitChecks(n int64) {
	e.t.Helper()
	from := e.ticks.Load()
	for deadline := time.Now().Add(20 * time.Second); e.ticks.Load() < from+n; time.Sleep(5 * time.Millisecond) {
		if time.Now().After(deadline) {
			e.t.Fatal("luồng không kiểm lại phiên")
		}
	}
}

func wantClosed(t *testing.T, name string, closed <-chan struct{}) {
	t.Helper()
	select {
	case <-closed:
	case <-time.After(20 * time.Second):
		t.Fatalf("%s: luồng phải đóng", name)
	}
}

// newStreamEnv: người đã đăng nhập và được mở luồng.
func newStreamEnv(t *testing.T) (*pwEnv, *http.Cookie) {
	t.Helper()
	e := newPwEnv(t)
	e.s.Grant(t, e.tenant, e.user, []string{"realtime.subscribe"}, "all", "")
	session, _ := e.login()
	return e, session
}

func TestStream_ClosesOnRevoke(t *testing.T) {
	t.Parallel()
	e, session := newStreamEnv(t)
	closed := e.openStream(session)
	e.waitChecks(2)
	expect(t, "đăng xuất", e.send(http.MethodPost, "/api/v1/auth/logout", session), 204, "")
	wantClosed(t, "đăng xuất", closed)

	session, _ = e.login()
	closed = e.openStream(session)
	e.s.SetStatus(t, e.tenant, e.user, "locked")
	wantClosed(t, "khóa người dùng", closed)
}

func TestStream_ClosesOnPermissionChange(t *testing.T) {
	t.Parallel()
	e, session := newStreamEnv(t)
	closed := e.openStream(session)
	e.waitChecks(3)
	select {
	case <-closed:
		t.Fatal("chưa đổi gì mà luồng đã đóng")
	default:
	}
	e.s.Grant(t, e.tenant, e.user, []string{"conversation.read"}, "page", "p1")
	wantClosed(t, "thêm quyền", closed)
	expect(t, "phiên vẫn còn", e.send(http.MethodGet, "/api/v1/me", session), 200, "")
}

func TestStream_DoesNotTouchSession(t *testing.T) {
	t.Parallel()
	e, session := newStreamEnv(t)
	seen := func() time.Time { return e.s.SessionSeen(t, e.tenant) }
	closed := e.openStream(session)
	before := seen()
	e.offset.Store(int64(10 * time.Minute))
	e.waitChecks(4)
	if !seen().Equal(before) {
		t.Fatal("luồng kiểm lại không được tính là đang dùng")
	}
	e.offset.Store(int64(12*time.Hour + time.Minute))
	wantClosed(t, "12 giờ không dùng", closed)
}

// Database lỗi tạm thì giữ luồng, quá 30 giây thì đóng.
func TestStream_ToleratesDatabaseError(t *testing.T) {
	t.Parallel()
	e := newPwEnv(t)
	session, _ := e.login()
	u, err := e.d.StaffLogin.LoadSession(t.Context(), session.Value)
	if err != nil {
		t.Fatal(err)
	}
	var offset time.Duration
	d := e.d
	d.Now = func() time.Time { return time.Now().Add(offset) }
	check := streamCheck(d, session.Value, u)
	if !check(t.Context()) {
		t.Fatal("phiên còn sống phải giữ luồng")
	}
	e.s.App.Pool.Close()
	if !check(t.Context()) {
		t.Fatal("database vừa lỗi: phải giữ luồng")
	}
	offset = streamErrorGrace + time.Second
	if check(t.Context()) {
		t.Fatal("database lỗi quá 30 giây: phải đóng luồng")
	}
}
