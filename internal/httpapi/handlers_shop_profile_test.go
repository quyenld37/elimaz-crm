package httpapi

import (
	"fmt"
	"net/http"
	"slices"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/adapters/cfaccess/cfaccesstest"
	"elimaz.com.vn/crm/internal/testkit"
)

const (
	shopManager = "cai-dat-shop@elimaz.test" // shop.settings.manage
	shopOther   = "in-phieu@elimaz.test"     // chỉ order.read
	shopPath    = "/api/v1/settings/shop"
)

type shopEnv struct {
	t      *testing.T
	staff  *testkit.Staff
	tenant uuid.UUID
	keys   *cfaccesstest.AccessKeys
	srv    http.Handler
	n      int
}

func newShopEnv(t *testing.T) *shopEnv {
	t.Helper()
	staff := testkit.OpenStaff(t)
	keys := cfaccesstest.AccessKeyServer(t)
	tenant := staff.Tenant(t, "A")
	staff.Grant(t, tenant, staff.User(t, tenant, shopManager, "active"), []string{"shop.settings.manage"}, "all", "")
	staff.Grant(t, tenant, staff.User(t, tenant, shopOther, "active"), []string{"order.read"}, "all", "")
	return &shopEnv{t: t, staff: staff, tenant: tenant, keys: keys, srv: testServer(t, staff, keys, 0)}
}

func (e *shopEnv) put(email, body string) (int, map[string]any) {
	e.t.Helper()
	e.n++
	rec := serveAs(e.srv, e.keys, http.MethodPut, shopPath, email, fmt.Sprintf("shop-%d", e.n), body)
	return rec.Code, decodeJSON(e.t, rec)
}

// Đọc chỉ cần đăng nhập, chưa nhập thì chuỗi rỗng; ghi cần shop.settings.manage; SĐT được chuẩn hóa; version cũ → 409;
// vắng business thì giữ; audit chỉ ghi tên ô, không SĐT, địa chỉ.
func TestShopProfile_AuditNoPhone(t *testing.T) {
	t.Parallel()
	e := newShopEnv(t)
	get := mustOK(t, "chưa nhập", serveAs(e.srv, e.keys, http.MethodGet, shopPath, shopOther, "", ""), http.StatusOK)
	if get["name"] != "" || get["phone"] != "" || get["address"] != "" || get["version"] != float64(0) {
		t.Fatalf("chưa nhập: %v", get)
	}
	first := `{"version":0,"name":" Shop thử ","phone":"0900 000 000","address":"Số 1 đường Thử",` +
		`"business":{"name":"Hộ thử","address":"","taxCode":"0123456789","place":""}}`
	if code, b := e.put(shopOther, first); code != http.StatusForbidden {
		t.Fatalf("không quyền: %d %v", code, b)
	}
	code, b := e.put(shopManager, first)
	if code != http.StatusOK || b["name"] != "Shop thử" || b["phone"] != "+84900000000" || b["version"] != float64(1) {
		t.Fatalf("ghi: %d %v", code, b)
	}
	if code, b := e.put(shopManager, `{"version":0,"name":"Đè","phone":"","address":""}`); code != http.StatusConflict || b["error"] != "version_conflict" {
		t.Errorf("version cũ: %d %v", code, b)
	}
	if code, b := e.put(shopManager, `{"version":1,"name":"X","phone":"12345678","address":""}`); code != http.StatusUnprocessableEntity || b["error"] != "invalid_phone" {
		t.Errorf("SĐT sai: %d %v", code, b)
	}
	if code, b := e.put(shopManager, `{"version":1,"name":" ","phone":"","address":""}`); code != http.StatusUnprocessableEntity || b["error"] != "setting_out_of_range" {
		t.Errorf("thiếu tên: %d %v", code, b)
	}
	code, b = e.put(shopManager, `{"version":1,"name":"Shop thử","phone":"","address":"Số 2 đường Thử"}`)
	if business, _ := b["business"].(map[string]any); code != http.StatusOK || b["phone"] != "" || business["taxCode"] != "0123456789" {
		t.Fatalf("vắng business phải giữ: %d %v", code, b)
	}
	count := func(where string) int {
		return e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs
			WHERE action = 'shop.profile.update' AND entity_id = $1 AND `+where, e.tenant.String())
	}
	total := count("true")
	leaked := count("concat(before::text, after::text) ~ '(90000|đường Thử|Hộ thử|0123456789)'")
	second := count("changed_fields @> ARRAY['address', 'phone'] AND NOT changed_fields @> ARRAY['name']")
	if total != 2 || leaked != 0 || second != 1 {
		t.Errorf("audit: %d dòng (mong 2), %d dòng lộ giá trị, %d dòng đúng tên ô của lần hai", total, leaked, second)
	}
}

// Thông tin hộ kinh doanh (mã số thuế…) chỉ trả cho người có shop.settings.manage; người khác không có trường business
// (không rỗng, không null) để màn không gửi khối rỗng đè dữ liệu. Tên, SĐT, địa chỉ shop trả cho mọi người đăng nhập.
func TestShopProfile_BusinessNeedsPermission(t *testing.T) {
	t.Parallel()
	e := newShopEnv(t)
	body := `{"version":0,"name":"Shop thử","phone":"0900000000","address":"Số 1 đường Thử",` +
		`"business":{"name":"Hộ thử","address":"","taxCode":"0123456789","place":""}}`
	if code, b := e.put(shopManager, body); code != http.StatusOK {
		t.Fatalf("ghi: %d %v", code, b)
	}
	manager := mustOK(t, "có quyền", serveAs(e.srv, e.keys, http.MethodGet, shopPath, shopManager, "", ""), http.StatusOK)
	if business, _ := manager["business"].(map[string]any); business["taxCode"] != "0123456789" {
		t.Errorf("người có quyền phải thấy business: %v", manager)
	}
	other := mustOK(t, "thiếu quyền", serveAs(e.srv, e.keys, http.MethodGet, shopPath, shopOther, "", ""), http.StatusOK)
	if _, ok := other["business"]; ok {
		t.Errorf("thiếu quyền mà có trường business: %v", other)
	}
	if other["name"] != "Shop thử" || other["phone"] != "+84900000000" || other["address"] != "Số 1 đường Thử" || other["version"] != float64(1) {
		t.Errorf("thiếu quyền vẫn thấy tên, SĐT, địa chỉ: %v", other)
	}
}

// Phiếu in lấy SĐT, địa chỉ theo kho: ai đăng nhập cũng đọc được địa chỉ kho viết đủ tên xã, tỉnh (kể cả kho không có
// quyền xem kho); kho đang dùng đứng trước, kho chưa nhập không có, không lẫn kho của tenant khác.
func TestShopProfile_Senders(t *testing.T) {
	t.Parallel()
	e := newShopEnv(t)
	e.staff.SeedAdminUnits(t)
	add := func(tenant uuid.UUID, code, status, address string) {
		e.staff.Exec(t, tenant, func(tx pgx.Tx) error {
			_, err := tx.Exec(t.Context(), `WITH s AS (INSERT INTO catalog.sellers (tenant_id, code, name, kind)
					VALUES ($1, 'S-' || $2::text, 'Người bán', 'own') RETURNING id)
				INSERT INTO inventory.warehouses
				(tenant_id, operated_by_seller_id, code, name, status, pickup_address, pickup_phone)
				SELECT $1, id, $2::text, $2::text, $3, $4, '+84900000001' FROM s`, tenant, code, status, address)
			return err //nolint:wrapcheck // test
		})
	}
	const full = `{"name":"Kho","line":"Số 1 đường Thử","province_code":"T01","ward_code":"T01001"}`
	add(e.tenant, "A-CU", "closed", full)
	add(e.tenant, "B-DUNG", "active", `{"name":"Kho","line":"Số 2 đường Thử","province_code":"T01","ward_code":"T01001"}`)
	add(e.tenant, "C-TRONG", "active", `{}`)
	add(e.staff.Tenant(t, "B"), "KHAC", "active", full)
	get := mustOK(t, "đọc", serveAs(e.srv, e.keys, http.MethodGet, shopPath, shopOther, "", ""), http.StatusOK)
	senders, _ := get["senders"].([]any)
	var got []string
	for _, s := range senders {
		m, _ := s.(map[string]any)
		got = append(got, fmt.Sprint(m["address"], "|", m["phone"]))
	}
	want := []string{
		"Số 2 đường Thử, Phường Bến Thử, Thành phố Thử Một|+84900000001",
		"Số 1 đường Thử, Phường Bến Thử, Thành phố Thử Một|+84900000001",
	}
	if !slices.Equal(got, want) {
		t.Errorf("kho để in: %q, mong %q", got, want)
	}
}
