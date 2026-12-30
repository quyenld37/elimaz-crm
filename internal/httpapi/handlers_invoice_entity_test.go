package httpapi

import (
	"bytes"
	"encoding/base64"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/adapters/cfaccess/cfaccesstest"
	invoicefake "elimaz.com.vn/crm/internal/adapters/invoice/fake"
	"elimaz.com.vn/crm/internal/modules/invoice"
	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/testkit"
)

const (
	einvManager     = "hoa-don@elimaz.test"
	einvOther       = "len-don@elimaz.test"
	einvEntityPath  = "/api/v1/invoice/entity"
	einvCheckPath   = "/api/v1/invoice/entity/check"
	einvProvsPath   = "/api/v1/invoice/providers"
	einvUsername    = "elimaz-thu"
	einvPassword    = "mat-khau-cua-hang"
	einvNewPassword = "mat-khau-moi-cua-hang"
)

// einvEntityEnv: máy chủ thử có module hóa đơn (hãng giả, khóa mã hóa k1), một người có invoice.settings.manage và một
// người chỉ có quyền đơn hàng.
type einvEntityEnv struct {
	t      *testing.T
	staff  *testkit.Staff
	keys   *cfaccesstest.AccessKeys
	tenant uuid.UUID
	srv    http.Handler
	put    func(email, body string) (int, map[string]any)
}

// newEinvEntityEnv dựng máy chủ thử; wired false thì không nối module hóa đơn (Deps.Invoice nil).
func newEinvEntityEnv(t *testing.T, wired bool) *einvEntityEnv {
	t.Helper()
	e := &einvEntityEnv{t: t, staff: testkit.OpenStaff(t), keys: cfaccesstest.AccessKeyServer(t)}
	e.tenant = e.staff.Tenant(t, "A")
	for email, perms := range map[string][]string{
		einvManager: {"invoice.settings.manage"}, einvOther: {"order.read", "order.settings.manage"},
	} {
		e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, email, "active"), perms, "all", "")
	}
	deps := testServerDeps(t, e.staff, e.keys, 0)
	if wired {
		deps.Invoice = einvService(t, e.staff)
	}
	e.srv = NewServer(deps)
	e.put = putAs(t, e.srv, e.keys, einvEntityPath, "invoice-entity")
	return e
}

// einvService là invoice.Service với hãng giả và khóa mã hóa k1 trên database thử.
func einvService(t *testing.T, staff *testkit.Staff) *invoice.Service {
	t.Helper()
	return einvModule(t, staff).Service
}

// einvModule là module hóa đơn với hãng giả và khóa mã hóa k1 trên database thử (Service và lệnh nền).
func einvModule(t *testing.T, staff *testkit.Staff) *invoice.Module {
	t.Helper()
	ring, err := fieldcrypt.ParseKeyring(logging.Secret("k1:" + base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{7}, 32))))
	if err != nil {
		t.Fatal(err)
	}
	reg, err := invoice.NewRegistry(invoicefake.New(staff.App).Named())
	if err != nil {
		t.Fatal(err)
	}
	return invoice.New(invoice.Deps{DB: staff.App, Keys: ring, Providers: reg})
}

// send gửi yêu cầu bằng thẻ của email; key khác rỗng là Idempotency-Key.
func (e *einvEntityEnv) send(method, path, email, key, body string) *httptest.ResponseRecorder {
	return serveAs(e.srv, e.keys, method, path, email, key, body)
}

// checkJobs đếm lệnh kiểm kết nối của tenant.
func (e *einvEntityEnv) checkJobs() int {
	e.t.Helper()
	return e.staff.CountIn(e.t, e.tenant, `SELECT count(*) FROM platform.jobs WHERE kind = $1`, invoice.CheckKindName)
}

// einvEntityBody là thân PUT pháp nhân; pass rỗng thì không gửi ô password.
func einvEntityBody(version int, taxCode, provider, series, pass string) string {
	b := fmt.Sprintf(`{"version":%d,"kind":"household","active":true,"name":"Hộ kinh doanh ELIMAZ","taxCode":%q,`+
		`"address":"12 Hàng Bài, Hà Nội","place":"Kho Hà Nội","provider":%q,"username":%q,"series":%q`,
		version, taxCode, provider, einvUsername, series)
	if pass != "" {
		b += fmt.Sprintf(`,"password":%q`, pass)
	}
	return b + "}"
}

// einvGoodBody là thân PUT hợp lệ với hãng giả.
func einvGoodBody(version int, pass string) string {
	return einvEntityBody(version, "8123456789", invoicefake.Key, "2C26MAA", pass)
}

// Pháp nhân xuất hóa đơn qua HTTP (HD-1): bốn route đều cần invoice.settings.manage; câu trả lời và audit không bao giờ
// có mật khẩu, audit không có tên đăng nhập; mã lỗi invoice_entity_missing, invoice_tax_code_invalid,
// invoice_series_invalid, invoice_provider_unknown, version_conflict; gửi lại cùng khóa chống trùng không lưu hai lần.
func TestInvoiceEntity_HTTP(t *testing.T) {
	t.Parallel()
	e := newEinvEntityEnv(t, true)
	e.forbiddenWithoutPermission()
	e.providersAndMissingEntity()
	e.badInput()
	first, id := e.createAndReplay()
	e.editAndCheck()
	e.noSecretInResponses(first, id)
	e.auditHasNoSecret(id)
}

// forbiddenWithoutPermission: người không có invoice.settings.manage nhận 403 ở cả bốn route.
func (e *einvEntityEnv) forbiddenWithoutPermission() {
	e.t.Helper()
	for _, c := range []struct{ method, path, key, body string }{
		{http.MethodGet, einvEntityPath, "", ""},
		{http.MethodPut, einvEntityPath, "khong-quyen-put", einvGoodBody(0, einvPassword)},
		{http.MethodPost, einvCheckPath, "khong-quyen-post", ""},
		{http.MethodGet, einvProvsPath, "", ""},
	} {
		if rec := e.send(c.method, c.path, einvOther, c.key, c.body); rec.Code != http.StatusForbidden {
			e.t.Fatalf("%s %s không quyền: %d %s", c.method, c.path, rec.Code, rec.Body.String())
		}
	}
}

// providersAndMissingEntity: danh sách hãng có đúng hãng giả; chưa có pháp nhân thì đọc, kiểm, sửa đều 404
// invoice_entity_missing.
func (e *einvEntityEnv) providersAndMissingEntity() {
	e.t.Helper()
	list := mustOK(e.t, "hãng", e.send(http.MethodGet, einvProvsPath, einvManager, "", ""), http.StatusOK)
	want := fmt.Sprint([]any{map[string]any{"key": invoicefake.Key, "name": invoicefake.Name}})
	if got := fmt.Sprint(list["items"]); got != want {
		e.t.Fatalf("danh sách hãng: %s, muốn %s", got, want)
	}
	const missing = "invoice_entity_missing"
	if b := mustOK(e.t, "đọc khi chưa có", e.send(http.MethodGet, einvEntityPath, einvManager, "", ""), http.StatusNotFound); b["error"] != missing {
		e.t.Fatalf("đọc khi chưa có: %v", b)
	}
	if b := mustOK(e.t, "kiểm khi chưa có", e.send(http.MethodPost, einvCheckPath, einvManager, "check-0", ""), http.StatusNotFound); b["error"] != missing {
		e.t.Fatalf("kiểm khi chưa có: %v", b)
	}
	if code, b := e.put(einvManager, einvGoodBody(3, "")); code != http.StatusNotFound || b["error"] != missing {
		e.t.Errorf("sửa khi chưa có: %d %v", code, b)
	}
}

// badInput: đầu vào sai trả mã lỗi riêng (422, hoặc 400 khi sai hợp đồng), không lưu gì.
func (e *einvEntityEnv) badInput() {
	e.t.Helper()
	for name, c := range map[string]struct{ body, code, field string }{
		"mã số thuế":       {einvEntityBody(0, "81234", invoicefake.Key, "2C26MAA", einvPassword), "invoice_tax_code_invalid", ""},
		"ký hiệu":          {einvEntityBody(0, "8123456789", invoicefake.Key, "2C26-MA", einvPassword), "invoice_series_invalid", ""},
		"hãng không bật":   {einvEntityBody(0, "8123456789", "vnpt", "2C26MAA", einvPassword), "invoice_provider_unknown", ""},
		"thiếu mật khẩu":   {einvGoodBody(0, ""), "setting_out_of_range", "password"},
		"mật khẩu quá dài": {einvGoodBody(0, strings.Repeat("a", 201)), "setting_out_of_range", "password"},
	} {
		code, b := e.put(einvManager, c.body)
		if code != http.StatusUnprocessableEntity || b["error"] != c.code || fmt.Sprint(b["field"]) != fmt.Sprint(einvField(c.field)) {
			e.t.Errorf("%s: %d %v", name, code, b)
		}
	}
	company := strings.Replace(einvGoodBody(0, einvPassword), `"household"`, `"company"`, 1)
	if code, b := e.put(einvManager, company); code != http.StatusBadRequest || b["error"] != "bad_request" {
		e.t.Errorf("loại pháp nhân ngoài danh sách: %d %v", code, b)
	}
	if n := e.staff.CountIn(e.t, e.tenant, `SELECT count(*) FROM invoice.entities`); n != 0 {
		e.t.Fatalf("đầu vào sai đã lưu %d pháp nhân", n)
	}
}

// einvField: giá trị ô "field" mong đợi trong thân lỗi (nil khi lỗi không kèm tên ô).
func einvField(name string) any {
	if name == "" {
		return nil
	}
	return name
}

// createAndReplay: thêm pháp nhân (200, checking, một lệnh kiểm); gửi lại cùng khóa chống trùng trả kết quả cũ, cùng
// khóa mà thân khác thì 422; thêm lần nữa → 409. Trả câu trả lời của lần thêm và mã pháp nhân.
func (e *einvEntityEnv) createAndReplay() (first *httptest.ResponseRecorder, id string) {
	e.t.Helper()
	const key = "them-phap-nhan"
	first = e.send(http.MethodPut, einvEntityPath, einvManager, key, einvGoodBody(0, einvPassword))
	created := mustOK(e.t, "thêm", first, http.StatusOK)
	if created["status"] != "checking" || created["hasCredentials"] != true || created["version"] != float64(1) ||
		created["taxCode"] != "8123456789" || created["series"] != "2C26MAA" || created["kind"] != "household" {
		e.t.Fatalf("thêm: %v", created)
	}
	again := e.send(http.MethodPut, einvEntityPath, einvManager, key, einvGoodBody(0, einvPassword))
	if b := mustOK(e.t, "gửi lại cùng khóa", again, http.StatusOK); b["id"] != created["id"] || b["version"] != float64(1) {
		e.t.Errorf("gửi lại cùng khóa: %v", b)
	}
	if rec := e.send(http.MethodPut, einvEntityPath, einvManager, key, einvGoodBody(0, "mat-khau-khac")); rec.Code != http.StatusUnprocessableEntity {
		e.t.Errorf("cùng khóa, thân khác: %d %s", rec.Code, rec.Body.String())
	}
	if code, b := e.put(einvManager, einvGoodBody(0, einvPassword)); code != http.StatusConflict || b["error"] != "version_conflict" {
		e.t.Errorf("thêm khi đã có: %d %v", code, b)
	}
	if n := e.checkJobs(); n != 1 {
		e.t.Errorf("lệnh kiểm sau khi thêm = %d, muốn 1", n)
	}
	return first, fmt.Sprint(created["id"])
}

// editAndCheck: sửa không gõ mật khẩu giữ mật khẩu và không kiểm lại; version cũ → 409; đổi mật khẩu và bấm kiểm lại mỗi
// việc thêm một lệnh kiểm.
func (e *einvEntityEnv) editAndCheck() {
	e.t.Helper()
	code, edited := e.put(einvManager, strings.Replace(einvGoodBody(1, ""), "Kho Hà Nội", "Kho Sài Gòn", 1))
	if code != http.StatusOK || edited["place"] != "Kho Sài Gòn" || edited["hasCredentials"] != true || edited["version"] != float64(2) ||
		edited["status"] != "checking" {
		e.t.Fatalf("sửa: %d %v", code, edited)
	}
	if code, b := e.put(einvManager, einvGoodBody(1, "")); code != http.StatusConflict || b["error"] != "version_conflict" {
		e.t.Errorf("version cũ: %d %v", code, b)
	}
	if code, b := e.put(einvManager, einvGoodBody(2, einvNewPassword)); code != http.StatusOK || b["version"] != float64(3) {
		e.t.Fatalf("đổi mật khẩu: %d %v", code, b)
	}
	accepted := mustOK(e.t, "kiểm lại", e.send(http.MethodPost, einvCheckPath, einvManager, "check-1", ""), http.StatusAccepted)
	if job, ok := accepted["jobId"].(string); !ok || job == "" {
		e.t.Fatalf("kiểm lại: %v", accepted)
	}
	if n := e.checkJobs(); n != 3 {
		e.t.Errorf("lệnh kiểm = %d, muốn 3 (thêm, đổi mật khẩu, kiểm lại)", n)
	}
}

// noSecretInResponses: câu trả lời của lần thêm (first) và lần đọc lại không có mật khẩu, bản mã hay ô password.
func (e *einvEntityEnv) noSecretInResponses(first *httptest.ResponseRecorder, id string) {
	e.t.Helper()
	got := e.send(http.MethodGet, einvEntityPath, einvManager, "", "")
	read := mustOK(e.t, "đọc lại", got, http.StatusOK)
	if read["username"] != einvUsername || read["version"] != float64(3) || read["id"] != id {
		e.t.Errorf("đọc lại: %v", read)
	}
	if _, has := read["password"]; has {
		e.t.Errorf("câu trả lời có ô password")
	}
	for _, text := range []string{first.Body.String(), got.Body.String()} {
		for _, secret := range []string{einvPassword, einvNewPassword, "credential_enc"} {
			if strings.Contains(text, secret) {
				e.t.Errorf("câu trả lời lộ mật khẩu hoặc bản mã: %s", text)
			}
		}
	}
}

// auditHasNoSecret: một dòng audit thêm, hai dòng sửa, một dòng kiểm của pháp nhân id; không dòng nào có mật khẩu hay tên
// đăng nhập; kết quả đã lưu cùng khóa chống trùng cũng không có mật khẩu.
func (e *einvEntityEnv) auditHasNoSecret(id string) {
	e.t.Helper()
	audit := func(where string, args ...any) int {
		return e.staff.CountIn(e.t, e.tenant, `SELECT count(*) FROM identity.audit_logs a WHERE entity_type = 'invoice.entity' AND `+where, args...)
	}
	for action, want := range map[string]int{"invoice.entity.create": 1, "invoice.entity.update": 2, "invoice.entity.check": 1} {
		if n := audit(`action = $1 AND entity_id = $2`, action, id); n != want {
			e.t.Errorf("audit %s = %d dòng, muốn %d", action, n, want)
		}
	}
	if n := audit(`action = 'invoice.entity.update' AND before->>'place' = 'Kho Hà Nội' AND after->>'place' = 'Kho Sài Gòn'
		AND after->>'credentials' = 'set'`); n != 1 {
		e.t.Errorf("audit sửa thiếu giá trị cũ, mới: %d", n)
	}
	if n := audit(`action = 'invoice.entity.update' AND after->>'credentials' = 'changed'`); n != 1 {
		e.t.Errorf("audit đổi mật khẩu phải ghi credentials = changed: %d", n)
	}
	if n := audit(`(a::text LIKE '%' || $1 || '%' OR a::text LIKE '%' || $2 || '%' OR a::text LIKE '%' || $3 || '%')`,
		einvPassword, einvUsername, einvNewPassword); n != 0 {
		e.t.Errorf("audit có mật khẩu hoặc tên đăng nhập: %d dòng", n)
	}
	if n := e.staff.CountIn(e.t, e.tenant, `SELECT count(*) FROM platform.idempotency_keys k
		WHERE k::text LIKE '%' || $1 || '%' OR k::text LIKE '%' || $2 || '%'`, einvPassword, einvNewPassword); n != 0 {
		e.t.Errorf("bảng khóa chống trùng có mật khẩu: %d dòng", n)
	}
}

// Máy chủ chưa nối module hóa đơn (Deps.Invoice nil): danh sách hãng rỗng, không lỗi.
func TestInvoiceProviders_NotWired(t *testing.T) {
	t.Parallel()
	e := newEinvEntityEnv(t, false)
	list := mustOK(t, "hãng", e.send(http.MethodGet, einvProvsPath, einvManager, "", ""), http.StatusOK)
	if items, ok := list["items"].([]any); !ok || len(items) != 0 {
		t.Fatalf("danh sách hãng khi chưa nối: %v", list)
	}
}
