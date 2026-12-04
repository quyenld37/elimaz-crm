package zalo_test

import (
	"crypto/sha256"
	"encoding/base64"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"elimaz.com.vn/crm/internal/adapters/zalo"
	"elimaz.com.vn/crm/internal/modules/channel"
)

var _ channel.OAConnector = (*zalo.Channel)(nil)

const testAppSecret = "app-secret-for-test"

// oauthEnv: máy OAuth giả ghi form và header secret_key của mỗi lần gọi access_token; reply là thân trả lời.
type oauthEnv struct {
	mu     sync.Mutex
	forms  []url.Values
	keys   []string
	reply  string
	ch     *zalo.Channel
	now    time.Time
	oaSrv  *fakeZalo
	server *httptest.Server
}

func newOAuthEnv(t *testing.T) *oauthEnv {
	t.Helper()
	e := &oauthEnv{now: time.Date(2026, 12, 4, 10, 0, 0, 0, time.UTC)}
	e.server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = r.ParseForm()
		e.mu.Lock()
		e.forms = append(e.forms, r.PostForm)
		e.keys = append(e.keys, r.Header.Get("secret_key"))
		reply := e.reply
		e.mu.Unlock()
		if r.URL.Path != "/v4/oa/access_token" || r.Method != http.MethodPost {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		_, _ = io.WriteString(w, reply)
	}))
	t.Cleanup(e.server.Close)
	e.oaSrv = newFakeZalo(t)
	e.ch = zalo.New(zalo.Options{
		OpenAPIBaseURL: e.oaSrv.srv.URL, OAuthBaseURL: e.server.URL, AppID: testAppID, AppSecret: testAppSecret,
		OAuthRedirectURL: "https://hooks.test/hooks/zalo/oauth", Now: func() time.Time { return e.now },
	})
	return e
}

// Địa chỉ xin quyền: app_id, redirect_uri, state, code_challenge = base64url(sha256(verifier)) không đệm; verifier 43
// ký tự, cố định theo state, khác giữa hai state.
func TestAuthorizeURL(t *testing.T) {
	t.Parallel()
	e := newOAuthEnv(t)
	raw, err := e.ch.AuthorizeURL("state-1")
	if err != nil {
		t.Fatal(err)
	}
	u, _ := url.Parse(raw)
	q := u.Query()
	v := e.ch.Verifier("state-1")
	sum := sha256.Sum256([]byte(v))
	if u.Path != "/v4/oa/permission" || q.Get("app_id") != testAppID || q.Get("redirect_uri") != "https://hooks.test/hooks/zalo/oauth" ||
		q.Get("state") != "state-1" || q.Get("code_challenge") != base64.RawURLEncoding.EncodeToString(sum[:]) {
		t.Errorf("địa chỉ: %s", raw)
	}
	if len(v) != 43 || v != e.ch.Verifier("state-1") || v == e.ch.Verifier("state-2") {
		t.Errorf("verifier: %q", v)
	}
	if _, err := zalo.New(zalo.Options{AppID: testAppID}).AuthorizeURL("s"); err == nil {
		t.Error("thiếu bí mật, Callback Url: mong lỗi")
	}
}

// Đổi mã: form đúng (code, app_id, grant_type, code_verifier), header secret_key; expires_in chuỗi giây → mốc hết hạn;
// làm mới: grant_type refresh_token; Zalo trả lỗi → lỗi lớp auth, không token; thiếu refresh token → lỗi.
func TestExchangeAndRefresh(t *testing.T) {
	t.Parallel()
	e := newOAuthEnv(t)
	e.reply = `{"access_token":"acc-1","refresh_token":"ref-1","expires_in":"90000"}`
	tok, err := e.ch.ExchangeCode(t.Context(), "code-1", "state-1")
	if err != nil || tok.Access != "acc-1" || tok.Refresh != "ref-1" || !tok.AccessExpiresAt.Equal(e.now.Add(25*time.Hour)) ||
		!tok.RefreshExpiresAt.After(e.now.Add(80*24*time.Hour)) {
		t.Fatalf("đổi mã: %+v %v", tok, err)
	}
	f := e.forms[0]
	if f.Get("code") != "code-1" || f.Get("app_id") != testAppID || f.Get("grant_type") != "authorization_code" ||
		f.Get("code_verifier") != e.ch.Verifier("state-1") || e.keys[0] != testAppSecret {
		t.Errorf("form đổi mã: %v, secret_key %q", f, e.keys[0])
	}
	e.reply = `{"access_token":"acc-2","refresh_token":"ref-2","expires_in":"90000"}`
	if tok, err = e.ch.RefreshToken(t.Context(), "ref-1"); err != nil || tok.Access != "acc-2" {
		t.Fatalf("làm mới: %+v %v", tok, err)
	}
	if f := e.forms[1]; f.Get("refresh_token") != "ref-1" || f.Get("grant_type") != "refresh_token" || f.Get("app_id") != testAppID {
		t.Errorf("form làm mới: %v", f)
	}
	e.reply = `{"error":-14014,"message":"Invalid refresh token ref-9","error_name":"Invalid refresh token"}`
	_, err = e.ch.RefreshToken(t.Context(), "ref-9")
	if err == nil || strings.Contains(err.Error(), "ref-9") {
		t.Errorf("Zalo từ chối: %v", err)
	}
	if c := e.ch.ClassifyError(err); c != channel.ErrorPermanent && c != channel.ErrorAuth {
		t.Errorf("lớp lỗi từ chối: %s", c)
	}
	e.reply = `{"access_token":"acc-3","expires_in":"90000"}`
	if _, err := e.ch.ExchangeCode(t.Context(), "c", "s"); err == nil {
		t.Error("thiếu refresh token: mong lỗi")
	}
}

// OAInfo đọc mã OA ở oa_id hay oaid (tài liệu ghi cả hai), tên, ảnh.
func TestOAInfo(t *testing.T) {
	t.Parallel()
	e := newOAuthEnv(t)
	e.oaSrv.replies["/v2.0/oa/getoa"] = `{"data":{"oaid":"` + testOA + `","name":"Elimaz fashion","avatar":"https://s.zalo/a.jpg"},"error":0}`
	info, err := e.ch.OAInfo(t.Context(), "tok")
	if err != nil || info.PageID != testOA || info.Name != "Elimaz fashion" || info.PictureURL != "https://s.zalo/a.jpg" {
		t.Errorf("%+v %v", info, err)
	}
}

// Callback Url: chuyển 302 về màn Kênh với đúng code, oa_id, state (bỏ tham số khác); giá trị lạ → 400; chưa đặt màn
// Kênh → không có đường.
func TestOAuthCallback(t *testing.T) {
	t.Parallel()
	mux := http.NewServeMux()
	zalo.RegisterOAuthCallback(mux, "https://crm.test/settings/channels")
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequestWithContext(t.Context(), http.MethodGet,
		zalo.CallbackPath+"?code=abc_-1&oa_id="+testOA+"&state=st-1&x=evil", nil))
	loc, _ := url.Parse(rec.Header().Get("Location"))
	if rec.Code != http.StatusFound || loc.Host != "crm.test" || loc.Path != "/settings/channels" ||
		loc.Query().Get("code") != "abc_-1" || loc.Query().Get("oa_id") != testOA || loc.Query().Get("state") != "st-1" ||
		loc.Query().Has("x") {
		t.Errorf("chuyển: %d %s", rec.Code, rec.Header().Get("Location"))
	}
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequestWithContext(t.Context(), http.MethodGet, zalo.CallbackPath+"?code=%3Cscript%3E", nil))
	if rec.Code != http.StatusBadRequest {
		t.Errorf("giá trị lạ: %d", rec.Code)
	}
	empty := http.NewServeMux()
	zalo.RegisterOAuthCallback(empty, "")
	rec = httptest.NewRecorder()
	empty.ServeHTTP(rec, httptest.NewRequestWithContext(t.Context(), http.MethodGet, zalo.CallbackPath, nil))
	if rec.Code != http.StatusNotFound {
		t.Errorf("chưa đặt màn Kênh: %d", rec.Code)
	}
}
