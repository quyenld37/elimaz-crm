package httpapi

import (
	"bytes"
	"encoding/base64"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"elimaz.com.vn/crm/internal/adapters/cfaccess/cfaccesstest"
	invoicefake "elimaz.com.vn/crm/internal/adapters/invoice/fake"
	"elimaz.com.vn/crm/internal/modules/invoice"
	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/testkit"
)

// Pháp nhân xuất hóa đơn qua HTTP (HD-1): bốn route đều cần invoice.settings.manage; câu trả lời và audit không bao giờ
// có mật khẩu, audit không có tên đăng nhập; mã lỗi invoice_entity_missing, invoice_tax_code_invalid,
// invoice_series_invalid, invoice_provider_unknown, version_conflict; gửi lại cùng khóa chống trùng không lưu hai lần.
func TestInvoiceEntity_HTTP(t *testing.T) {
	t.Parallel()
	const (
		manager  = "hoa-don@elimaz.test"
		other    = "len-don@elimaz.test"
		path     = "/api/v1/invoice/entity"
		check    = "/api/v1/invoice/entity/check"
		provs    = "/api/v1/invoice/providers"
		username = "elimaz-thu"
		password = "mat-khau-cua-hang"
	)
	staff := testkit.OpenStaff(t)
	keys := cfaccesstest.AccessKeyServer(t)
	tenant := staff.Tenant(t, "A")
	staff.Grant(t, tenant, staff.User(t, tenant, manager, "active"), []string{"invoice.settings.manage"}, "all", "")
	staff.Grant(t, tenant, staff.User(t, tenant, other, "active"), []string{"order.read", "order.settings.manage"}, "all", "")
	ring, err := fieldcrypt.ParseKeyring(logging.Secret("k1:" + base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{7}, 32))))
	if err != nil {
		t.Fatal(err)
	}
	reg, err := invoice.NewRegistry(invoicefake.New(staff.App).Named())
	if err != nil {
		t.Fatal(err)
	}
	deps := testServerDeps(t, staff, keys, 0)
	deps.Invoice = invoice.New(invoice.Deps{DB: staff.App, Keys: ring, Providers: reg}).Service
	srv := NewServer(deps)
	put := putAs(t, srv, keys, path, "invoice-entity")
	body := func(version int, taxCode, provider, series, pass string) string {
		b := fmt.Sprintf(`{"version":%d,"kind":"household","active":true,"name":"Hộ kinh doanh ELIMAZ","taxCode":%q,`+
			`"address":"12 Hàng Bài, Hà Nội","place":"Kho Hà Nội","provider":%q,"username":%q,"series":%q`,
			version, taxCode, provider, username, series)
		if pass != "" {
			b += fmt.Sprintf(`,"password":%q`, pass)
		}
		return b + "}"
	}
	good := func(version int, pass string) string {
		return body(version, "8123456789", invoicefake.Key, "2C26MAA", pass)
	}

	// Không quyền: cả bốn route 403.
	for _, c := range []struct{ method, path, body string }{
		{http.MethodGet, path, ""}, {http.MethodPut, path, good(0, password)}, {http.MethodPost, check, ""}, {http.MethodGet, provs, ""},
	} {
		key := ""
		if c.method != http.MethodGet {
			key = "khong-quyen-" + c.method
		}
		if rec := serveAs(srv, keys, c.method, c.path, other, key, c.body); rec.Code != http.StatusForbidden {
			t.Fatalf("%s %s không quyền: %d %s", c.method, c.path, rec.Code, rec.Body.String())
		}
	}

	list := mustOK(t, "hãng", serveAs(srv, keys, http.MethodGet, provs, manager, "", ""), http.StatusOK)
	if items, ok := list["items"].([]any); !ok || len(items) != 1 || fmt.Sprint(items[0]) != fmt.Sprint(map[string]any{"key": "fake", "name": invoicefake.Name}) {
		t.Fatalf("danh sách hãng: %v", list)
	}

	// Chưa có pháp nhân.
	if b := mustOK(t, "chưa có", serveAs(srv, keys, http.MethodGet, path, manager, "", ""), http.StatusNotFound); b["error"] != "invoice_entity_missing" {
		t.Fatalf("đọc khi chưa có: %v", b)
	}
	if b := mustOK(t, "kiểm khi chưa có", serveAs(srv, keys, http.MethodPost, check, manager, "check-0", ""), http.StatusNotFound); b["error"] != "invoice_entity_missing" {
		t.Fatalf("kiểm khi chưa có: %v", b)
	}
	if code, b := put(manager, good(3, "")); code != http.StatusNotFound || b["error"] != "invoice_entity_missing" {
		t.Errorf("sửa khi chưa có: %d %v", code, b)
	}

	// Đầu vào sai: mã lỗi riêng, không lưu gì.
	for name, c := range map[string]struct{ body, code, field string }{
		"mã số thuế":       {body(0, "81234", invoicefake.Key, "2C26MAA", password), "invoice_tax_code_invalid", ""},
		"ký hiệu":          {body(0, "8123456789", invoicefake.Key, "2C26-MA", password), "invoice_series_invalid", ""},
		"hãng không bật":   {body(0, "8123456789", "vnpt", "2C26MAA", password), "invoice_provider_unknown", ""},
		"thiếu mật khẩu":   {good(0, ""), "setting_out_of_range", "password"},
		"mật khẩu quá dài": {good(0, strings.Repeat("a", 201)), "setting_out_of_range", "password"},
	} {
		code, b := put(manager, c.body)
		if code != http.StatusUnprocessableEntity || b["error"] != c.code || (c.field != "" && b["field"] != c.field) {
			t.Errorf("%s: %d %v", name, code, b)
		}
	}
	if code, b := put(manager, strings.Replace(good(0, password), `"household"`, `"company"`, 1)); code != http.StatusBadRequest || b["error"] != "bad_request" {
		t.Errorf("loại pháp nhân ngoài danh sách: %d %v", code, b)
	}
	if n := staff.CountIn(t, tenant, `SELECT count(*) FROM invoice.entities`); n != 0 {
		t.Fatalf("đầu vào sai đã lưu %d pháp nhân", n)
	}

	// Thêm: 200, checking, có mật khẩu nhưng không trả mật khẩu; gửi lại cùng khóa chống trùng trả kết quả cũ.
	first := serveAs(srv, keys, http.MethodPut, path, manager, "them-phap-nhan", good(0, password))
	created := mustOK(t, "thêm", first, http.StatusOK)
	if created["status"] != "checking" || created["hasCredentials"] != true || created["version"] != float64(1) ||
		created["taxCode"] != "8123456789" || created["series"] != "2C26MAA" || created["kind"] != "household" {
		t.Fatalf("thêm: %v", created)
	}
	again := serveAs(srv, keys, http.MethodPut, path, manager, "them-phap-nhan", good(0, password))
	if b := mustOK(t, "gửi lại cùng khóa", again, http.StatusOK); b["id"] != created["id"] || b["version"] != float64(1) {
		t.Errorf("gửi lại cùng khóa: %v", b)
	}
	if rec := serveAs(srv, keys, http.MethodPut, path, manager, "them-phap-nhan", good(0, "mat-khau-khac")); rec.Code != http.StatusUnprocessableEntity {
		t.Errorf("cùng khóa, thân khác: %d %s", rec.Code, rec.Body.String())
	}
	if code, b := put(manager, good(0, password)); code != http.StatusConflict || b["error"] != "version_conflict" {
		t.Errorf("thêm khi đã có: %d %v", code, b)
	}
	if n := staff.CountIn(t, tenant, `SELECT count(*) FROM platform.jobs WHERE kind = $1`, invoice.CheckKindName); n != 1 {
		t.Errorf("lệnh kiểm sau khi thêm = %d, muốn 1", n)
	}

	// Sửa không gõ mật khẩu: giữ mật khẩu, không kiểm lại; version cũ → 409.
	code, edited := put(manager, strings.Replace(good(1, ""), "Kho Hà Nội", "Kho Sài Gòn", 1))
	if code != http.StatusOK || edited["place"] != "Kho Sài Gòn" || edited["hasCredentials"] != true || edited["version"] != float64(2) ||
		edited["status"] != "checking" {
		t.Fatalf("sửa: %d %v", code, edited)
	}
	if code, b := put(manager, good(1, "")); code != http.StatusConflict || b["error"] != "version_conflict" {
		t.Errorf("version cũ: %d %v", code, b)
	}
	// Đổi mật khẩu: kiểm lại.
	if code, b := put(manager, good(2, "mat-khau-moi-cua-hang")); code != http.StatusOK || b["version"] != float64(3) {
		t.Fatalf("đổi mật khẩu: %d %v", code, b)
	}
	accepted := mustOK(t, "kiểm lại", serveAs(srv, keys, http.MethodPost, check, manager, "check-1", ""), http.StatusAccepted)
	if id, ok := accepted["jobId"].(string); !ok || id == "" {
		t.Fatalf("kiểm lại: %v", accepted)
	}
	if n := staff.CountIn(t, tenant, `SELECT count(*) FROM platform.jobs WHERE kind = $1`, invoice.CheckKindName); n != 3 {
		t.Errorf("lệnh kiểm = %d, muốn 3 (thêm, đổi mật khẩu, kiểm lại)", n)
	}

	// Không câu trả lời nào có mật khẩu.
	got := serveAs(srv, keys, http.MethodGet, path, manager, "", "")
	read := mustOK(t, "đọc lại", got, http.StatusOK)
	if read["username"] != username || read["version"] != float64(3) || read["id"] != created["id"] {
		t.Errorf("đọc lại: %v", read)
	}
	if _, has := read["password"]; has {
		t.Errorf("câu trả lời có ô password")
	}
	for _, text := range []string{first.Body.String(), got.Body.String()} {
		if strings.Contains(text, password) || strings.Contains(text, "mat-khau-moi-cua-hang") || strings.Contains(text, "credential_enc") {
			t.Errorf("câu trả lời lộ mật khẩu hoặc bản mã: %s", text)
		}
	}

	// Audit: một dòng thêm, hai dòng sửa, một dòng kiểm; không mật khẩu, không tên đăng nhập; kết quả chống trùng đã lưu
	// cũng không có mật khẩu.
	audit := func(where string, args ...any) int {
		return staff.CountIn(t, tenant, `SELECT count(*) FROM identity.audit_logs a WHERE entity_type = 'invoice.entity' AND `+where, args...)
	}
	for action, want := range map[string]int{"invoice.entity.create": 1, "invoice.entity.update": 2, "invoice.entity.check": 1} {
		if n := audit(`action = $1 AND entity_id = $2`, action, created["id"]); n != want {
			t.Errorf("audit %s = %d dòng, muốn %d", action, n, want)
		}
	}
	if n := audit(`action = 'invoice.entity.update' AND before->>'place' = 'Kho Hà Nội' AND after->>'place' = 'Kho Sài Gòn'
		AND after->>'credentials' = 'set'`); n != 1 {
		t.Errorf("audit sửa thiếu giá trị cũ, mới: %d", n)
	}
	if n := audit(`action = 'invoice.entity.update' AND after->>'credentials' = 'changed'`); n != 1 {
		t.Errorf("audit đổi mật khẩu phải ghi credentials = changed: %d", n)
	}
	if n := audit(`(a::text LIKE '%' || $1 || '%' OR a::text LIKE '%' || $2 || '%' OR a::text LIKE '%mat-khau-moi-cua-hang%')`,
		password, username); n != 0 {
		t.Errorf("audit có mật khẩu hoặc tên đăng nhập: %d dòng", n)
	}
	if n := staff.CountIn(t, tenant, `SELECT count(*) FROM platform.idempotency_keys k
		WHERE k::text LIKE '%' || $1 || '%' OR k::text LIKE '%mat-khau-moi-cua-hang%'`, password); n != 0 {
		t.Errorf("bảng khóa chống trùng có mật khẩu: %d dòng", n)
	}
}

// Máy chủ chưa nối module hóa đơn (Deps.Invoice nil): danh sách hãng rỗng, không lỗi.
func TestInvoiceProviders_NotWired(t *testing.T) {
	t.Parallel()
	const manager = "hoa-don@elimaz.test"
	staff := testkit.OpenStaff(t)
	keys := cfaccesstest.AccessKeyServer(t)
	tenant := staff.Tenant(t, "A")
	staff.Grant(t, tenant, staff.User(t, tenant, manager, "active"), []string{"invoice.settings.manage"}, "all", "")
	srv := testServer(t, staff, keys, 0)
	list := mustOK(t, "hãng", serveAs(srv, keys, http.MethodGet, "/api/v1/invoice/providers", manager, "", ""), http.StatusOK)
	if items, ok := list["items"].([]any); !ok || len(items) != 0 {
		t.Fatalf("danh sách hãng khi chưa nối: %v", list)
	}
}
