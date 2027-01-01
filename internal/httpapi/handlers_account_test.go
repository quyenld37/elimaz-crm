package httpapi

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/idempotency"
)

const (
	usersURL    = "/api/v1/identity/users"
	accountURL  = "/api/v1/me/account"
	passwordURL = "/api/v1/me/password"
	newPassword = "con mèo thứ 8 ngủ"
)

// newOwnerPwEnv: chế độ password, staffName là Chủ và đã đăng nhập.
func newOwnerPwEnv(t *testing.T) (e *pwEnv, session, device *http.Cookie) {
	t.Helper()
	e = newPwEnv(t)
	e.s.Exec(t, e.tenant, func(tx pgx.Tx) error { return identity.EnsureDefaultRoles(t.Context(), tx, e.tenant) })
	assignRole(t, e.s, e.tenant, e.user, "owner")
	session, device = e.login()
	return e, session, device
}

func (e *pwEnv) call(method, path, body string, cs ...*http.Cookie) *httptest.ResponseRecorder {
	e.t.Helper()
	return serve(e.srv, jsonRequest(e.t, method, path, body, withCookies(cs...), setHeader("Idempotency-Key", uuid.NewString())))
}

// signIn đăng nhập bằng name, pw và trả cookie phiên, cookie máy.
func (e *pwEnv) signIn(name, pw string) (session, device *http.Cookie) {
	e.t.Helper()
	rec := serve(e.srv, jsonRequest(e.t, http.MethodPost, loginPath, loginBody(name, pw)))
	expect(e.t, "đăng nhập", rec, http.StatusNoContent, "")
	res := rec.Result()
	defer func() { _ = res.Body.Close() }()
	if cs := res.Cookies(); len(cs) == 2 {
		return cs[0], cs[1]
	}
	e.t.Fatalf("đăng nhập thiếu cookie: %d", rec.Code)
	return nil, nil
}

// hoaBan tạo nhân viên bán hàng hoa.ban bằng phiên owner rồi đăng nhập; trả mã người và cookie phiên.
func (e *pwEnv) hoaBan(owner *http.Cookie) (id string, session *http.Cookie) {
	e.t.Helper()
	id, _ = mustOK(e.t, "tạo", e.call(http.MethodPost, usersURL, accountBody("hoa.ban", nil), owner), http.StatusCreated)["id"].(string)
	session, _ = e.signIn("hoa.ban", newPassword)
	return id, session
}

// accountBody là thân tạo tài khoản; mod đổi hay bỏ trường (giá trị nil trong mod.drop).
func accountBody(username string, mod map[string]any, drop ...string) string {
	b := map[string]any{
		"username": username, "password": newPassword, "displayName": "Người mới", "roleKey": "sales", "warehouseIds": nil,
	}
	for k, v := range mod {
		b[k] = v
	}
	for _, k := range drop {
		delete(b, k)
	}
	raw, _ := json.Marshal(b) //nolint:errchkjson // chuỗi, không lỗi
	return string(raw)
}

func passwordsBody(current, next string) string {
	raw, _ := json.Marshal(map[string]string{"current": current, "next": next}) //nolint:errchkjson // chuỗi, không lỗi
	return string(raw)
}

func staffPasswordPath(id string) string { return "/api/v1/identity/staff/" + id + "/password" }

func resetBody(pw string) string {
	raw, _ := json.Marshal(map[string]string{"password": pw}) //nolint:errchkjson // chuỗi, không lỗi
	return string(raw)
}

func (e *pwEnv) users() int {
	e.t.Helper()
	return e.s.CountIn(e.t, e.tenant, "SELECT count(*) FROM identity.users")
}

func TestCreateStaff_LoginWorks(t *testing.T) {
	t.Parallel()
	e, owner, _ := newOwnerPwEnv(t)
	kho := uuid.NewString()
	send := func(name string) *httptest.ResponseRecorder {
		return serve(e.srv, jsonRequest(t, http.MethodPost, usersURL, accountBody(name, map[string]any{"warehouseIds": []string{kho}}),
			withCookies(owner), setHeader("Idempotency-Key", "tao-1")))
	}
	rec := send("Hoa.Ban")
	m := mustOK(t, "tạo tài khoản", rec, http.StatusCreated)
	if m["roleKey"] != "sales" || m["email"] != "" || len(listOf(t, m, "warehouseIds")) != 1 || strings.Contains(rec.Body.String(), "hoa.ban") {
		t.Fatalf("thân sau khi tạo: %s", rec.Body.String())
	}
	if again := send("Hoa.Ban"); again.Code != http.StatusCreated || !bytes.Equal(again.Body.Bytes(), rec.Body.Bytes()) {
		t.Errorf("gửi lại cùng khóa: %d %s", again.Code, again.Body.String())
	}
	session, _ := e.signIn("HOA.ban", newPassword)
	me := mustOK(t, "getMe", e.call(http.MethodGet, "/api/v1/me", "", session), http.StatusOK)
	if me["username"] != "hoa.ban" || me["displayName"] != "Người mới" || me["roleKey"] != "sales" || me["roleName"] == "" ||
		me["isOwner"] != false || me["hasOwnPermissions"] != false || len(listOf(t, me, "warehouseIds")) != 1 {
		t.Errorf("getMe: %v", me)
	}
	if n := e.s.CountIn(t, e.tenant, `SELECT count(*) FROM platform.idempotency_keys WHERE response_body::text ILIKE '%hoa.ban%'
		OR request_hash = $1`, idempotency.RequestHash(http.MethodPost, usersURL,
		[]byte(accountBody("Hoa.Ban", map[string]any{"warehouseIds": []string{kho}})))); n != 0 {
		t.Error("khóa chống trùng giữ tên đăng nhập hay mã băm trần của thân có mật khẩu")
	}
	if n := e.s.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs WHERE action = 'identity.user.create' AND before IS NULL
		AND coalesce(after::text, '') NOT ILIKE '%hoa.ban%'`); n != 1 {
		t.Errorf("%d dòng nhật ký tạo tài khoản", n)
	}
	list := e.call(http.MethodGet, usersURL, "", owner)
	if !strings.Contains(list.Body.String(), `"username":"hoa.ban"`) {
		t.Errorf("listStaff thiếu username: %s", list.Body.String())
	}
	expect(t, "không có quyền tạo", e.call(http.MethodPost, usersURL, accountBody("x.y.z", nil), session), http.StatusForbidden, "forbidden")
}

func TestCreateStaff_UsernameTaken(t *testing.T) {
	t.Parallel()
	e, owner, _ := newOwnerPwEnv(t)
	other := e.s.Tenant(t, "B")
	e.s.Login(t, other, e.s.User(t, other, "b@elimaz.test", "active"), "shop.khac", "")
	before := e.users()
	for _, name := range []string{staffName, "LAN.Kho", " Lan.kho ", "Shop.Khac"} {
		expect(t, name, e.call(http.MethodPost, usersURL, accountBody(name, nil), owner), http.StatusConflict, "username_taken")
	}
	if n := e.users(); n != before {
		t.Errorf("%d người sau khi trùng tên, trước đó %d", n, before)
	}
	check := func(name string) map[string]any {
		return mustOK(t, name, e.call(http.MethodGet, usersURL+"/username-check?username="+name, "", owner), http.StatusOK)
	}
	if m := check("LAN.kho"); m["taken"] != true || m["displayName"] == nil {
		t.Errorf("tên trong shop: %v", m)
	}
	if m := check("shop.khac"); m["taken"] != true || m["displayName"] != nil {
		t.Errorf("tên ở shop khác không được lộ tên người: %v", m)
	}
	if m := check("chua.co"); m["taken"] != false {
		t.Errorf("tên chưa có: %v", m)
	}
	expect(t, "sai dạng", e.call(http.MethodGet, usersURL+"/username-check?username=a", "", owner), http.StatusUnprocessableEntity, "invalid_input")
}

// Thân sai hay thiếu: không để lại người, không giữ tên đăng nhập.
func TestCreateStaff_Atomic(t *testing.T) {
	t.Parallel()
	e, owner, _ := newOwnerPwEnv(t)
	before := e.users()
	for name, c := range map[string]struct {
		body   string
		status int
		code   string
	}{
		"nhóm sai":            {accountBody("hoa.ban", map[string]any{"roleKey": "khong-co"}), 422, "invalid_input"},
		"thiếu nhóm":          {accountBody("hoa.ban", nil, "roleKey"), 422, "invalid_input"},
		"nhóm Chủ":            {accountBody("hoa.ban", map[string]any{"roleKey": "owner"}), 409, "owner_role_locked"},
		"thiếu kho":           {accountBody("hoa.ban", nil, "warehouseIds"), 422, "invalid_input"},
		"kho rỗng":            {accountBody("hoa.ban", map[string]any{"warehouseIds": []string{}}), 422, "invalid_input"},
		"thiếu tên đăng nhập": {accountBody("", nil, "username"), 422, "invalid_input"},
		"tên có dấu":          {accountBody("hoa bán", nil), 422, "invalid_input"},
		"tên trắng":           {accountBody("hoa.ban", map[string]any{"displayName": "  "}), 422, "invalid_input"},
		"kèm email":           {accountBody("hoa.ban", map[string]any{"email": "h@elimaz.test"}), 422, "invalid_input"},
		"thiếu mật khẩu":      {accountBody("hoa.ban", nil, "password"), 422, "password_policy"},
		"mật khẩu ngắn":       {accountBody("hoa.ban", map[string]any{"password": "ngắn 9!"}), 422, "password_policy"},
		"mật khẩu chứa tên":   {accountBody("hoa.ban", map[string]any{"password": "xanh HOA.BAN tím 7"}), 422, "password_policy"},
	} {
		expect(t, name, e.call(http.MethodPost, usersURL, c.body, owner), c.status, c.code)
	}
	if n := e.users(); n != before {
		t.Fatalf("%d người sau các lần bị từ chối, trước đó %d", n, before)
	}
	mustOK(t, "tên chưa bị giữ", e.call(http.MethodPost, usersURL, accountBody("hoa.ban", nil), owner), http.StatusCreated)
}

// Chế độ access: tạo bằng tên đăng nhập và đặt lại mật khẩu chạy được để chuẩn bị trước khi chuyển; không cấp quá quyền mình.
func TestResetPassword_HigherRole(t *testing.T) {
	t.Parallel()
	e := newStaffAPIEnv(t)
	create := func(who, key, name, role string) *httptest.ResponseRecorder {
		return e.do(http.MethodPost, usersURL, who, key, accountBody(name, map[string]any{"roleKey": role}))
	}
	reset := func(who, key, id, pw string) *httptest.ResponseRecorder {
		return e.do(http.MethodPut, staffPasswordPath(id), who, key, resetBody(pw))
	}
	expect(t, "M tạo người có quyền M thiếu", create(staffM, "c1", "cao.hon", "accounting"), http.StatusForbidden, "grant_exceeds_actor")
	high, _ := mustOK(t, "A tạo", create(staffA, "c2", "cao.hon", "accounting"), http.StatusCreated)["id"].(string)
	low, _ := mustOK(t, "M tạo", create(staffM, "c3", "ban.hang", "sales"), http.StatusCreated)["id"].(string)

	expect(t, "M đặt cho người quyền cao hơn", reset(staffM, "r1", high, newPassword), http.StatusForbidden, "grant_exceeds_actor")
	expect(t, "M đặt cho Chủ", reset(staffM, "r2", e.ids[staffA].String(), newPassword), http.StatusConflict, "owner_role_locked")
	expect(t, "Chủ đặt cho Chủ khác", reset(staffA, "r3", e.ids[staffB].String(), newPassword), http.StatusConflict, "owner_role_locked")
	expect(t, "tự đặt cho mình", reset(staffA, "r4", e.ids[staffA].String(), newPassword), http.StatusForbidden, "cannot_modify_self")
	expect(t, "không có quyền", reset(staffK, "r5", low, newPassword), http.StatusForbidden, "forbidden")
	expect(t, "chưa có tên đăng nhập", reset(staffA, "r6", e.ids[staffK].String(), newPassword), http.StatusConflict, "username_missing")
	expect(t, "không có người này", reset(staffA, "r7", uuid.NewString(), newPassword), http.StatusNotFound, "not_found")
	expect(t, "mật khẩu chứa tên", reset(staffM, "r8", low, "cây BAN.HANG số 7"), http.StatusUnprocessableEntity, "password_policy")
	m := mustOK(t, "M đặt cho bán hàng", reset(staffM, "r9", low, "đồi chè xanh 27"), http.StatusOK)
	if m["version"] != float64(1) || m["username"] != nil {
		t.Errorf("thân sau khi đặt lại: %v", m)
	}
	if n := e.audits(uuid.MustParse(low)); n != 2 { // tạo, đặt lại
		t.Errorf("%d dòng nhật ký, mong 2", n)
	}
}

func TestResetPassword_ClosesLogins(t *testing.T) {
	t.Parallel()
	e, owner, _ := newOwnerPwEnv(t)
	id, session := e.hoaBan(owner)
	const again = "đồi chè xanh 27"
	mustOK(t, "đặt lại", e.call(http.MethodPut, staffPasswordPath(id), resetBody(again), owner), http.StatusOK)
	expect(t, "phiên cũ", e.call(http.MethodGet, "/api/v1/me", "", session), http.StatusUnauthorized, "login_required")
	expect(t, "mật khẩu cũ", serve(e.srv, jsonRequest(t, http.MethodPost, loginPath, loginBody("hoa.ban", newPassword))), 401, "login_failed")
	if n := e.s.CountIn(t, e.tenant, "SELECT count(*) FROM identity.user_devices WHERE user_id = $1", id); n != 0 {
		t.Errorf("còn %d máy quen", n)
	}
	e.signIn("hoa.ban", again)
	expect(t, "phiên của Chủ còn", e.call(http.MethodGet, "/api/v1/me", "", owner), http.StatusOK, "")
}

func TestLock_RevokesSessions(t *testing.T) {
	t.Parallel()
	e, owner, _ := newOwnerPwEnv(t)
	id, session := e.hoaBan(owner)
	mustOK(t, "khóa", e.call(http.MethodPost, usersURL+"/"+id+"/lock", "{}", owner), http.StatusOK)
	mustOK(t, "mở", e.call(http.MethodPost, usersURL+"/"+id+"/unlock", "{}", owner), http.StatusOK)
	expect(t, "phiên trước khi khóa không sống lại", e.call(http.MethodGet, "/api/v1/me", "", session), http.StatusUnauthorized, "login_required")
	if n := e.s.CountIn(t, e.tenant, `SELECT (SELECT count(*) FROM identity.user_devices WHERE user_id = $1)
		+ (SELECT count(*) FROM identity.user_sessions WHERE user_id = $1 AND revoked_at IS NULL)`, id); n != 0 {
		t.Errorf("còn %d máy quen và phiên mở", n)
	}
	e.signIn("hoa.ban", newPassword)
}

func TestChangePassword_KeepsCurrent(t *testing.T) {
	t.Parallel()
	e, session, device := newOwnerPwEnv(t)
	other, otherDevice := e.login()
	expect(t, "mật khẩu mới yếu", e.call(http.MethodPut, passwordURL, passwordsBody(staffPassword, "123456789012"), session, device), 422, "password_policy")
	expect(t, "mới trùng cũ", e.call(http.MethodPut, passwordURL, passwordsBody(staffPassword, staffPassword), session, device), 422, "password_policy")
	expect(t, "sai mật khẩu cũ", e.call(http.MethodPut, passwordURL, passwordsBody("sai hoàn toàn 9?", newPassword), session, device), 422, "wrong_password")
	expect(t, "thiếu trường", e.call(http.MethodPut, passwordURL, `{"current":"x"}`, session), 400, "bad_request")
	expect(t, "quá 4 KiB", e.call(http.MethodPut, passwordURL, passwordsBody(strings.Repeat("x", 5000), "y"), session), 413, "body_too_large")
	rec := e.call(http.MethodPut, passwordURL, passwordsBody(staffPassword, newPassword), session, device)
	expect(t, "đổi", rec, http.StatusNoContent, "")
	if rec.Body.Len() != 0 {
		t.Errorf("204 có thân %q", rec.Body.String())
	}
	expect(t, "phiên đang dùng còn", e.call(http.MethodGet, "/api/v1/me", "", session), http.StatusOK, "")
	expect(t, "phiên khác đóng", e.call(http.MethodGet, "/api/v1/me", "", other), http.StatusUnauthorized, "login_required")
	if n := e.s.CountIn(t, e.tenant, "SELECT count(*) FROM identity.user_devices WHERE failed_count = 0"); n != 1 {
		t.Errorf("%d máy quen, mong đúng máy đang dùng, bộ đếm về 0", n)
	}
	expect(t, "mật khẩu cũ", serve(e.srv, jsonRequest(t, http.MethodPost, loginPath, loginBody(staffName, staffPassword), withCookies(otherDevice))),
		401, "login_failed")
	e.signIn(staffName, newPassword)
}

// Gõ sai mật khẩu cũ dùng chung bộ đếm với đăng nhập: sai 5 lần thì đúng cũng bị chặn, và máy lạ cũng không đăng nhập được.
func TestChangePassword_Limited(t *testing.T) {
	t.Parallel()
	e, session, _ := newOwnerPwEnv(t)
	for range 5 {
		expect(t, "sai", e.call(http.MethodPut, passwordURL, passwordsBody("sai hoàn toàn 9?", newPassword), session), 422, "wrong_password")
	}
	rec := e.call(http.MethodPut, passwordURL, passwordsBody(staffPassword, newPassword), session)
	expect(t, "đang khóa", rec, http.StatusTooManyRequests, "rate_limited")
	if rec.Header().Get("Retry-After") == "" {
		t.Error("429 thiếu Retry-After")
	}
	expect(t, "đăng nhập máy lạ", serve(e.srv, jsonRequest(t, http.MethodPost, loginPath, loginBody(staffName, staffPassword))), 401, "login_failed")
	if n := e.s.CountIn(t, e.tenant, "SELECT count(*) FROM identity.login_attempts WHERE outcome = 'wrong_password'"); n != 5 {
		t.Errorf("%d dòng nhật ký gõ sai, mong 5", n)
	}
}

func TestMyAccount(t *testing.T) {
	t.Parallel()
	e, session, _ := newOwnerPwEnv(t)
	e.s.User(t, e.tenant, "khac@elimaz.test", "active")
	put := func(name, email, phone string) *httptest.ResponseRecorder {
		return e.call(http.MethodPut, accountURL, fmt.Sprintf(`{"displayName":%q,"email":%q,"phone":%q}`, name, email, phone), session)
	}
	m := mustOK(t, "đọc", e.call(http.MethodGet, accountURL, "", session), http.StatusOK)
	if m["username"] != staffName || m["email"] != "lan@elimaz.test" || m["phone"] != "" {
		t.Fatalf("tài khoản: %v", m)
	}
	m = mustOK(t, "sửa", put(" Lan Nguyễn ", "Lan2@Elimaz.test", "0912 000.345"), http.StatusOK)
	if m["username"] != staffName || m["displayName"] != "Lan Nguyễn" || m["email"] != "lan2@elimaz.test" || m["phone"] != "+84912000345" {
		t.Fatalf("sau khi sửa: %v", m)
	}
	if u, err := identity.LoadUser(t.Context(), e.s.App, "lan2@elimaz.test"); err != nil || u.UserID != e.user {
		t.Errorf("tuyến email mới: %v", err)
	}
	if _, err := identity.LoadUser(t.Context(), e.s.App, "lan@elimaz.test"); err == nil {
		t.Error("tuyến email cũ phải mất")
	}
	mustOK(t, "gửi lại y nguyên: không ghi nhật ký", put("Lan Nguyễn", "lan2@elimaz.test", "+84912000345"), http.StatusOK)
	expect(t, "email trùng", put("Lan", "khac@elimaz.test", ""), http.StatusConflict, "email_taken")
	expect(t, "email sai", put("Lan", "khong-phai", ""), http.StatusUnprocessableEntity, "invalid_input")
	expect(t, "SĐT sai", put("Lan", "lan2@elimaz.test", "12"), http.StatusUnprocessableEntity, "invalid_phone")
	expect(t, "tên rỗng", put(" ", "lan2@elimaz.test", ""), http.StatusUnprocessableEntity, "invalid_input")
	expect(t, "chủ bỏ email", put("Lan", "", ""), http.StatusUnprocessableEntity, "invalid_input")
	if n := e.s.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs WHERE action = 'identity.account.update'
		AND after = '{"fields": ["displayName", "email", "phone"]}'::jsonb`); n != 1 {
		t.Errorf("%d dòng nhật ký chỉ có tên trường, mong 1", n)
	}
	if n := e.s.CountIn(t, e.tenant, "SELECT count(*) FROM identity.audit_logs WHERE action = 'identity.account.update'"); n != 1 {
		t.Errorf("%d dòng nhật ký sửa tài khoản, mong 1", n)
	}
	if n := e.s.CountIn(t, e.tenant, "SELECT count(*) FROM platform.idempotency_keys WHERE response_body::text ILIKE '%lan%'"); n != 0 {
		t.Error("khóa chống trùng giữ thân tài khoản")
	}

	// Nhân viên thường có tên đăng nhập bỏ được email.
	_, hoa := e.hoaBan(session)
	for _, email := range []string{"hoa@elimaz.test", ""} {
		body := fmt.Sprintf(`{"displayName":"Hoa","email":%q,"phone":""}`, email)
		if m := mustOK(t, "hoa sửa", e.call(http.MethodPut, accountURL, body, hoa), http.StatusOK); m["email"] != email {
			t.Errorf("email %q: %v", email, m)
		}
	}
	if _, err := identity.LoadUser(t.Context(), e.s.App, "hoa@elimaz.test"); err == nil {
		t.Error("bỏ email thì tuyến phải mất")
	}
}

// Chế độ access: getMe chỉ thêm trường, không có authMode; mọi trường cũ còn nguyên.
func TestGetMe_AccessModeAddsFields(t *testing.T) {
	t.Parallel()
	e := newStaffAPIEnv(t)
	owner := mustOK(t, "chủ", e.do(http.MethodGet, "/api/v1/me", staffA, "", ""), http.StatusOK)
	if owner["isOwner"] != true || owner["roleKey"] != "owner" || owner["email"] != staffA || owner["username"] != "" ||
		owner["userId"] != e.ids[staffA].String() || len(listOf(t, owner, "grants")) == 0 {
		t.Errorf("chủ: %v", owner)
	}
	if v, ok := owner["warehouseIds"]; !ok || v != nil {
		t.Errorf("toàn shop: warehouseIds phải là null, có %v", v)
	}
	if _, ok := owner["authMode"]; ok {
		t.Error("chế độ access không được có authMode")
	}
	k := mustOK(t, "nhân viên kho", e.do(http.MethodGet, "/api/v1/me", staffK, "", ""), http.StatusOK)
	if k["isOwner"] != false || !slices.Equal(listOf(t, k, "warehouseIds"), []any{e.w1.String()}) {
		t.Errorf("nhân viên kho: %v", k)
	}
}

func TestRequestHash_PasswordBodies(t *testing.T) {
	t.Parallel()
	d1, d2 := prepare(Deps{}), prepare(Deps{})
	for _, c := range []struct {
		op, body string
		secret   bool
	}{
		{opCreateStaff, `{"email":"a@elimaz.test","displayName":"A"}`, false},
		{opCreateStaff, `{"password":"x"}`, true},
		{opCreateStaff, `{"\u0070assword":"x"}`, true},
		{opResetPassword, `{"password":"x"}`, true},
		{opPutInvoiceEntity, `{"version":1,"name":"Hộ A"}`, false},
		{opPutInvoiceEntity, `{"version":0,"password":"x"}`, true},
		{opChangeMyPassword, `{"current":"x","next":"y"}`, true},
		{opPutPaymentAccountKeys, `{"version":1,"apiKey":"x"}`, true},
		{opConnectPancakePage, `{"pageId":"1","token":"x","name":"A"}`, true},
		{opPutCustomerBankAccount, `{"bankAccount":"123456"}`, true},
		{opPutRefundBankAccount, `{"bankAccount":"123456"}`, true},
		{"lockStaff", `{}`, false},
	} {
		rt := Route{OperationID: c.op}
		plain := idempotency.RequestHash(http.MethodPut, "/x", []byte(c.body))
		a, b := requestHash(d1, rt, http.MethodPut, "/x", []byte(c.body)), requestHash(d2, rt, http.MethodPut, "/x", []byte(c.body))
		if again := requestHash(d1, rt, http.MethodPut, "/x", []byte(c.body)); !bytes.Equal(a, again) {
			t.Errorf("%s: cùng tiến trình phải ra cùng mã băm", c.op)
		}
		if bytes.Equal(a, plain) == c.secret || bytes.Equal(a, b) == c.secret {
			t.Errorf("%s %s: thân có mật khẩu = %v mà mã băm sai loại", c.op, c.body, c.secret)
		}
	}
}
