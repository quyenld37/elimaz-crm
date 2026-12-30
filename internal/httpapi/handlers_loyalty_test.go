package httpapi

import (
	"fmt"
	"net/http"
	"testing"

	"elimaz.com.vn/crm/internal/adapters/cfaccess/cfaccesstest"
	"elimaz.com.vn/crm/internal/testkit"
)

// Đọc chỉ cần đăng nhập (form lên đơn cần), ghi cần promotion.loyalty.manage; ô sai luật → 422 kèm tên ô; version cũ →
// 409; audit ghi số cũ và số mới.
func TestLoyaltySettings_PermissionRequired(t *testing.T) {
	t.Parallel()
	const (
		manager = "tich-diem@elimaz.test"
		other   = "len-don@elimaz.test"
		path    = "/api/v1/settings/loyalty"
	)
	staff := testkit.OpenStaff(t)
	keys := cfaccesstest.AccessKeyServer(t)
	tenant := staff.Tenant(t, "A")
	staff.Grant(t, tenant, staff.User(t, tenant, manager, "active"), []string{"promotion.loyalty.manage"}, "all", "")
	// promotion.manage (mã giảm giá) không đủ để sửa cài đặt tích điểm.
	staff.Grant(t, tenant, staff.User(t, tenant, other, "active"), []string{"order.read", "promotion.manage"}, "all", "")
	srv := testServer(t, staff, keys, 0)
	n := 0
	put := func(email, body string) (int, map[string]any) {
		t.Helper()
		n++
		rec := serveAs(srv, keys, http.MethodPut, path, email, fmt.Sprintf("loyalty-%d", n), body)
		return rec.Code, decodeJSON(t, rec)
	}
	body := func(version, earnUnit int) string {
		return fmt.Sprintf(`{"version":%d,"enabled":true,"earnUnit":%d,"redeemValue":100,"minRedeem":100,`+
			`"maxRedeemPct":20,"skipDiscounted":false,"skipRedeemed":true}`, version, earnUnit)
	}

	get := mustOK(t, "chưa lưu", serveAs(srv, keys, http.MethodGet, path, other, "", ""), http.StatusOK)
	if get["enabled"] != false || get["earnUnit"] != float64(10000) || get["maxRedeemPct"] != float64(20) || get["version"] != float64(0) {
		t.Fatalf("mặc định: %v", get)
	}
	if code, b := put(other, body(0, 20000)); code != http.StatusForbidden {
		t.Fatalf("không quyền: %d %v", code, b)
	}
	code, b := put(manager, body(0, 20000))
	if code != http.StatusOK || b["enabled"] != true || b["earnUnit"] != float64(20000) || b["skipRedeemed"] != true || b["version"] != float64(1) {
		t.Fatalf("ghi: %d %v", code, b)
	}
	if code, b := put(manager, body(0, 30000)); code != http.StatusConflict || b["error"] != "version_conflict" {
		t.Errorf("version cũ: %d %v", code, b)
	}
	if code, b := put(manager, body(-1, 20000)); code != http.StatusBadRequest || b["error"] != "bad_request" {
		t.Errorf("version âm: %d %v", code, b)
	}
	if code, b := put(manager, body(1, 0)); code != http.StatusUnprocessableEntity || b["error"] != "setting_out_of_range" || b["field"] != "earnUnit" {
		t.Errorf("ô sai: %d %v", code, b)
	}
	got := mustOK(t, "đọc lại", serveAs(srv, keys, http.MethodGet, path, other, "", ""), http.StatusOK)
	if got["earnUnit"] != float64(20000) || got["version"] != float64(1) {
		t.Errorf("đọc lại: %v", got)
	}
	count := func(where string) int {
		return staff.CountIn(t, tenant, `SELECT count(*) FROM identity.audit_logs
			WHERE action = 'promotion.loyalty.update' AND entity_id = $1 AND `+where, tenant.String())
	}
	total := count("true")
	values := count(`before->>'earnUnit' = '10000' AND after->>'earnUnit' = '20000'
		AND before->>'enabled' = 'false' AND after->>'enabled' = 'true'`)
	if total != 1 || values != 1 {
		t.Errorf("audit: %d dòng (mong 1), %d dòng đủ số cũ và mới", total, values)
	}
}
