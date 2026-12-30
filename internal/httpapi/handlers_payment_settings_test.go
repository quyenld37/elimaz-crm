package httpapi

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/adapters/cfaccess/cfaccesstest"
	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
	"elimaz.com.vn/crm/internal/testkit"
)

const (
	payManager      = "chu-shop@elimaz.test"
	payOther        = "thu-ngan@elimaz.test"
	paySettingsPath = "/api/v1/settings/payment"
	payAccountsPath = "/api/v1/payment-accounts"
	paySecretAPI    = "khoa-api-bi-mat"
	paySecretHook   = "khoa-webhook-bi-mat"
	payAccountNo    = "0123456789012"
)

// paySetEnv: máy chủ thử có module tiền và khóa mã hóa, một người có payment.settings.manage, một người chỉ có các quyền
// tiền, đơn khác.
type paySetEnv struct {
	t      *testing.T
	staff  *testkit.Staff
	keys   *cfaccesstest.AccessKeys
	tenant uuid.UUID
	srv    http.Handler
	n      int
}

func newPaySetEnv(t *testing.T) *paySetEnv {
	t.Helper()
	e := &paySetEnv{t: t, staff: testkit.OpenStaff(t), keys: cfaccesstest.AccessKeyServer(t)}
	e.tenant = e.staff.Tenant(t, "A")
	for email, perms := range map[string][]string{
		payManager: {"payment.settings.manage"}, payOther: {"cash.payments.record", "order.settings.manage", "invoice.settings.manage"},
	} {
		e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, email, "active"), perms, "all", "")
	}
	ring, err := fieldcrypt.ParseKeyring("k1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=")
	if err != nil {
		t.Fatal(err)
	}
	deps := testServerDeps(t, e.staff, e.keys, 0)
	deps.Cash = cash.New(cash.Deps{DB: e.staff.App, Keys: ring}).Service
	e.srv = NewServer(deps)
	return e
}

// send gửi yêu cầu dưới tên email, mỗi lần một khóa chống trùng mới.
func (e *paySetEnv) send(email, method, path, body string) *httptest.ResponseRecorder {
	e.n++
	key := ""
	if method != http.MethodGet {
		key = fmt.Sprintf("pay-settings-%d", e.n)
	}
	return serveAs(e.srv, e.keys, method, path, email, key, body)
}

// want gửi yêu cầu dưới tên người có quyền, đòi mã status và mã lỗi code (rỗng: không kiểm); trả thân.
func (e *paySetEnv) want(status int, code, method, path, body string) map[string]any {
	e.t.Helper()
	out := mustOK(e.t, method+" "+path, e.send(payManager, method, path, body), status)
	if code != "" && out["error"] != code {
		e.t.Errorf("%s %s: %v, muốn %s", method, path, out, code)
	}
	return out
}

func payAccountBody(version int, number string) string {
	b := fmt.Sprintf(`{"provider":"sepay","bankBin":"970422","bankName":"MB","accountNumber":%q,"accountName":"HKD ELIMAZ","status":"active"`, number)
	if version > 0 {
		b += fmt.Sprintf(`,"version":%d`, version)
	}
	return b + "}"
}

func paySettingsBody(version, minutes int, web bool) string {
	return fmt.Sprintf(`{"version":%d,"webCheckoutEnabled":%v,"orderLinkEnabled":false,"expiresMinutes":%d}`, version, web, minutes)
}

// Cả sáu route đều cần payment.settings.manage: quyền ghi tiền, cài đặt khác không đủ.
func TestPaymentSettings_Forbidden(t *testing.T) {
	t.Parallel()
	e := newPaySetEnv(t)
	one := payAccountsPath + "/" + uuid.NewString()
	for _, c := range []struct{ method, path, body string }{
		{http.MethodGet, paySettingsPath, ""},
		{http.MethodPut, paySettingsPath, paySettingsBody(0, 45, false)},
		{http.MethodGet, payAccountsPath, ""},
		{http.MethodPost, payAccountsPath, payAccountBody(0, payAccountNo)},
		{http.MethodPut, one, payAccountBody(1, payAccountNo)},
		{http.MethodPut, one + "/credentials", `{"version":1,"apiKey":"x"}`},
	} {
		if rec := e.send(payOther, c.method, c.path, c.body); rec.Code != http.StatusForbidden {
			t.Errorf("%s %s không quyền: %d %s", c.method, c.path, rec.Code, rec.Body)
		}
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM cash.payment_provider_accounts`); n != 0 {
		t.Errorf("không quyền mà đã lưu %d tài khoản", n)
	}
}

// Trọn luồng của màn Tài khoản ngân hàng: thêm tài khoản, ghi khóa, bật công tắc; mã lỗi của từng ca.
func TestPaymentSettings_HTTP(t *testing.T) {
	t.Parallel()
	e := newPaySetEnv(t)
	if b := e.want(200, "", http.MethodGet, paySettingsPath, ""); b["webCheckoutEnabled"] != false || b["orderLinkEnabled"] != false ||
		b["expiresMinutes"] != float64(30) || b["version"] != float64(0) {
		t.Fatalf("mặc định: %v", b)
	}
	if b := e.want(200, "", http.MethodGet, payAccountsPath, ""); fmt.Sprint(b["items"]) != "[]" {
		t.Fatalf("chưa có tài khoản: %v", b)
	}
	e.want(409, "payment_account_not_ready", http.MethodPut, paySettingsPath, paySettingsBody(0, 30, true))
	e.want(422, "invalid_input", http.MethodPut, paySettingsPath, paySettingsBody(0, 9, false))
	e.want(422, "invalid_input", http.MethodPost, payAccountsPath, payAccountBody(0, "12345"))

	acc := e.want(201, "", http.MethodPost, payAccountsPath, payAccountBody(0, payAccountNo))
	one := payAccountsPath + "/" + fmt.Sprint(acc["id"])
	if acc["hasApiKey"] != false || acc["version"] != float64(1) || !strings.HasPrefix(fmt.Sprint(acc["webhookUrl"]), "/hooks/sepay/") {
		t.Fatalf("thêm: %v", acc)
	}
	e.want(409, "already_exists", http.MethodPost, payAccountsPath, payAccountBody(0, payAccountNo))
	e.want(404, "not_found", http.MethodPut, payAccountsPath+"/"+uuid.NewString(), payAccountBody(1, payAccountNo))
	e.want(422, "invalid_input", http.MethodPut, one+"/credentials", `{"version":1}`)
	saved := e.want(200, "", http.MethodPut, one+"/credentials",
		fmt.Sprintf(`{"version":1,"apiKey":%q,"webhookKey":%q}`, paySecretAPI, paySecretHook))
	if saved["hasApiKey"] != true || saved["hasWebhookKey"] != true || saved["version"] != float64(2) {
		t.Fatalf("ghi khóa: %v", saved)
	}
	e.want(409, "version_conflict", http.MethodPut, one, payAccountBody(1, payAccountNo))
	if b := e.want(200, "", http.MethodPut, one, payAccountBody(2, "999988887777")); b["accountNumber"] != "999988887777" ||
		b["hasApiKey"] != true || b["version"] != float64(3) {
		t.Fatalf("sửa: %v", b)
	}
	if b := e.want(200, "", http.MethodPut, paySettingsPath, paySettingsBody(0, 45, true)); b["webCheckoutEnabled"] != true ||
		b["expiresMinutes"] != float64(45) || b["version"] != float64(1) {
		t.Fatalf("bật: %v", b)
	}
	e.want(409, "version_conflict", http.MethodPut, paySettingsPath, paySettingsBody(0, 60, true))
	e.noSecretLeft()
}

// noSecretLeft: câu trả lời, audit và kết quả lưu cùng khóa chống trùng không có khóa; audit chỉ có tên ô, không có số
// tài khoản.
func (e *paySetEnv) noSecretLeft() {
	e.t.Helper()
	list := e.send(payManager, http.MethodGet, payAccountsPath, "").Body.String()
	for _, secret := range []string{paySecretAPI, paySecretHook, "_enc"} {
		if strings.Contains(list, secret) {
			e.t.Errorf("câu trả lời lộ khóa: %s", list)
		}
	}
	audit := func(where string, args ...any) int {
		return e.staff.CountIn(e.t, e.tenant, `SELECT count(*) FROM identity.audit_logs a WHERE action LIKE 'cash.payment_%' AND `+where, args...)
	}
	if n := audit(`true`); n != 4 {
		e.t.Errorf("audit = %d dòng, muốn 4 (thêm, ghi khóa, sửa, cài đặt)", n)
	}
	for action, changed := range map[string]string{
		"cash.payment_account.credentials": `["apiKey", "webhookKey"]`,
		"cash.payment_account.update":      `["accountNumber"]`,
		"cash.payment_settings.update":     `["webCheckoutEnabled", "expiresMinutes"]`,
	} {
		if n := audit(`action = $1 AND after->'changed' = $2::jsonb`, action, changed); n != 1 {
			e.t.Errorf("audit %s với ô đổi %s: %d dòng", action, changed, n)
		}
	}
	for _, secret := range []string{paySecretAPI, paySecretHook, payAccountNo, "999988887777"} {
		if n := audit(`a::text LIKE '%' || $1 || '%'`, secret); n != 0 {
			e.t.Errorf("audit có khóa hoặc số tài khoản: %d dòng", n)
		}
	}
	if n := e.staff.CountIn(e.t, e.tenant, `SELECT count(*) FROM platform.idempotency_keys k
		WHERE k::text LIKE '%' || $1 || '%' OR k::text LIKE '%' || $2 || '%'`, paySecretAPI, paySecretHook); n != 0 {
		e.t.Errorf("bảng khóa chống trùng có khóa: %d dòng", n)
	}
}
