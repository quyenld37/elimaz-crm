package httpapi

import (
	"fmt"
	"net/http"
	"testing"

	"elimaz.com.vn/crm/internal/adapters/cfaccess/cfaccesstest"
	"elimaz.com.vn/crm/internal/testkit"
)

// Đọc và ghi cài đặt hóa đơn điện tử đều cần invoice.settings.manage; ô sai luật → 422 kèm tên ô; version cũ → 409; audit
// ghi lựa chọn cũ và mới, không ghi mẫu thông tin người mua.
func TestInvoiceSettings_PermissionRequired(t *testing.T) {
	t.Parallel()
	const (
		manager = "hoa-don@elimaz.test"
		other   = "len-don@elimaz.test"
		path    = "/api/v1/invoice/settings"
	)
	staff := testkit.OpenStaff(t)
	keys := cfaccesstest.AccessKeyServer(t)
	tenant := staff.Tenant(t, "A")
	staff.Grant(t, tenant, staff.User(t, tenant, manager, "active"), []string{"invoice.settings.manage"}, "all", "")
	// Quyền cài đặt đơn hàng không đủ để xem hay sửa cài đặt hóa đơn điện tử.
	staff.Grant(t, tenant, staff.User(t, tenant, other, "active"), []string{"order.read", "order.settings.manage"}, "all", "")
	srv := testServer(t, staff, keys, 0)
	put := putAs(t, srv, keys, path, "invoice-settings")
	body := func(version int, startDay, pay string) string {
		return fmt.Sprintf(`{"version":%d,"orders":true,"startDay":%q,"apply":"draft",`+
			`"block":{"noName":true,"noUnit":true,"belowCost":false,"negativeStock":false,"zeroTotal":true},`+
			`"parentName":false,"parentCode":false,"skipVariantIds":[],"zero":"show","zeroSuffix":"Hàng tặng","ship":"line",`+
			`"pay":%q,"buyerName":"CUSTOMER_NAME","buyerPhone":"CUSTOMER_MOBILE","buyerAddress":""}`, version, startDay, pay)
	}

	if rec := serveAs(srv, keys, http.MethodGet, path, other, "", ""); rec.Code != http.StatusForbidden {
		t.Fatalf("đọc không quyền: %d", rec.Code)
	}
	get := mustOK(t, "chưa lưu", serveAs(srv, keys, http.MethodGet, path, manager, "", ""), http.StatusOK)
	if get["orders"] != false || get["apply"] != "draft" || get["pay"] != "tmck" || get["version"] != float64(0) {
		t.Fatalf("mặc định: %v", get)
	}
	if ids, ok := get["skipVariantIds"].([]any); !ok || len(ids) != 0 {
		t.Fatalf("skipVariantIds mặc định phải là danh sách rỗng: %v", get["skipVariantIds"])
	}
	if code, b := put(other, body(0, "2026-12-30", "ck")); code != http.StatusForbidden {
		t.Fatalf("ghi không quyền: %d %v", code, b)
	}
	code, b := put(manager, body(0, "2026-12-30", "ck"))
	if code != http.StatusOK || b["orders"] != true || b["startDay"] != "2026-12-30" || b["ship"] != "line" || b["pay"] != "ck" ||
		b["version"] != float64(1) {
		t.Fatalf("ghi: %d %v", code, b)
	}
	if code, b := put(manager, body(0, "2026-12-31", "tm")); code != http.StatusConflict || b["error"] != "version_conflict" {
		t.Errorf("version cũ: %d %v", code, b)
	}
	if code, b := put(manager, body(1, "", "tm")); code != http.StatusUnprocessableEntity || b["error"] != "setting_out_of_range" ||
		b["field"] != "startDay" {
		t.Errorf("bật mà thiếu ngày: %d %v", code, b)
	}
	if code, b := put(manager, body(1, "2026-12-30", "cod")); code != http.StatusBadRequest || b["error"] != "bad_request" {
		t.Errorf("pay ngoài danh sách: %d %v", code, b)
	}
	got := mustOK(t, "đọc lại", serveAs(srv, keys, http.MethodGet, path, manager, "", ""), http.StatusOK)
	if got["pay"] != "ck" || got["buyerName"] != "CUSTOMER_NAME" || got["version"] != float64(1) {
		t.Errorf("đọc lại: %v", got)
	}
	count := auditCount(t, staff, tenant, "invoice.settings.update")
	if total := count("true"); total != 1 {
		t.Errorf("số dòng audit = %d, mong 1 (lần bị từ chối không ghi)", total)
	}
	if values := count(`before->>'orders' = 'false' AND after->>'orders' = 'true' AND before->>'pay' = 'tmck' AND after->>'pay' = 'ck'
		AND after->>'startDay' = '2026-12-30'`); values != 1 {
		t.Errorf("audit thiếu lựa chọn cũ, mới: %d", values)
	}
	if leaked := count(`after::text LIKE '%CUSTOMER_%' OR before::text LIKE '%Bán cho%'`); leaked != 0 {
		t.Errorf("audit có mẫu thông tin người mua: %d dòng", leaked)
	}
}
