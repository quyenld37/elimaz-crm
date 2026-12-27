package httpapi

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
)

// oldAreaOf đọc phần địa chỉ cũ của một địa chỉ trong thân trả về: "xã|quận|tỉnh" ("" khi không có).
func oldAreaOf(addr any) string {
	a, _ := addr.(map[string]any)
	o, ok := a["oldArea"].(map[string]any)
	if !ok {
		return ""
	}
	return fmt.Sprintf("%v|%v|%v", o["wardName"], o["districtName"], o["provinceName"])
}

// Nhập đơn theo địa chỉ cũ: danh mục cũ đọc được khi chỉ cần đăng nhập; đơn giữ cả hai địa chỉ ở chi tiết và danh sách;
// xã cũ không khớp xã mới → 422, xã cũ mà không có xã mới → 400; địa chỉ mặc định của khách mang cả xã cũ sang đơn.
func TestOrderAPI_OldAddress(t *testing.T) {
	t.Parallel()
	e := newOrderConfirmEnv(t)
	const dichVong = "Phường Dịch Vọng|Quận Cầu Giấy|Thành phố Hà Nội"

	units := mustOK(t, "listOldAdminUnits", e.get(orderViewer, "/api/v1/old-admin-units?parent=005"), http.StatusOK)
	var found bool
	for _, it := range units["items"].([]any) { //nolint:forcetypeassert // test
		u := it.(map[string]any) //nolint:forcetypeassert // test
		areas, _ := u["newAreas"].([]any)
		if u["code"] == "00166" {
			found = u["name"] == "Phường Dịch Vọng" && len(areas) == 2
		}
	}
	if !found {
		t.Errorf("thiếu Phường Dịch Vọng với hai xã mới: %v", units)
	}

	v := e.variant(e.shop.Seller, 250000, 9)
	addr := func(ward, old string) string {
		s := `{"name":"Chị Lan","phone":"0901000002","line":"8 Trần Đăng Ninh","provinceCode":"01"`
		if ward != "" {
			s += `,"wardCode":"` + ward + `"`
		}
		return s + `,"oldWardCode":"` + old + `"}`
	}
	o := e.mustCreate("old1", m2Body("new", addr("00160", "00166"), 0, m2Line(v, 1, 0)))
	got := mustOK(t, "getOrder", e.get(confirmSale, "/api/v1/orders/"+fmt.Sprint(o["id"])), http.StatusOK)
	if a := oldAreaOf(got["shipAddress"]); a != dichVong {
		t.Errorf("chi tiết đơn: %q", a)
	}
	if a, _ := got["shipAddress"].(map[string]any); a["wardName"] != "Phường Nghĩa Đô" {
		t.Errorf("địa chỉ mới của đơn: %v", a)
	}
	expect(t, "xã cũ không nhập vào xã mới", e.post("old-bad1", m2Body("new", addr("00160", "26740"), 0, m2Line(v, 1, 0))),
		http.StatusUnprocessableEntity, "unknown_admin_unit")
	expect(t, "xã cũ mà chưa có xã mới", e.post("old-bad2", m2Body("new", addr("", "00166"), 0, m2Line(v, 1, 0))),
		http.StatusBadRequest, "invalid_input")
	noProvince := strings.Replace(addr("00160", "00166"), `,"provinceCode":"01"`, "", 1)
	expect(t, "xã cũ mà thiếu tỉnh mới", e.post("old-bad3", m2Body("new", noProvince, 0, m2Line(v, 1, 0))),
		http.StatusBadRequest, "invalid_input")
	list := mustOK(t, "listOrders", e.get(confirmSale, "/api/v1/orders"), http.StatusOK)
	row := list["items"].([]any)[0].(map[string]any) //nolint:forcetypeassert // test
	if a := oldAreaOf(row["shipAddress"]); a != dichVong {
		t.Errorf("danh sách đơn: %q", a)
	}

	e.staff.ExecSQL(t, e.shop.Tenant, `INSERT INTO customer.customer_addresses
		(tenant_id, customer_id, recipient_name, phone, province_code, ward_code, old_ward_code, street, is_default)
		SELECT tenant_id, id, 'Chị Lan', '0901000002', '01', '00160', '00166', '8 Trần Đăng Ninh', true
		FROM customer.customers WHERE id = $1`, fmt.Sprint(o["customerId"]))
	bare := e.mustCreate("old2", `{"customerId":"`+fmt.Sprint(o["customerId"])+`","intent":"new","items":[`+m2Line(v, 1, 0)+`],"shippingFee":0}`)
	got = mustOK(t, "getOrder", e.get(confirmSale, "/api/v1/orders/"+fmt.Sprint(bare["id"])), http.StatusOK)
	if a := oldAreaOf(got["suggestedAddress"]); a != dichVong {
		t.Errorf("địa chỉ gợi ý: %q", a)
	}
}
