package httpapi

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"
)

const careBoss = "truong-cskh@elimaz.test"

// newCareAPIEnv: chatSaleA làm được việc chăm sóc; quyền của careBoss do từng test cấp.
func newCareAPIEnv(t *testing.T) *chatAPIEnv {
	t.Helper()
	e := newChatAPIEnv(t)
	e.staff.Grant(t, e.tenant, e.saleA, []string{"customer.care.read", "customer.care.work"}, "all", "")
	return e
}

// Nhóm khách, tặng mã, chờ hàng, báo cáo qua HTTP: quyền từng việc; nhóm VIP không xóa được khi kịch bản VIP đang bật; tặng
// hai lần thì lần sau khách bị bỏ qua vì còn mã; đông hơn số đã xem thì không tạo mã.
func TestCareGroupsAPI(t *testing.T) {
	t.Parallel()
	e := newCareAPIEnv(t)
	e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, careBoss, "active"),
		[]string{"customer.care.read", "customer.care.manage", "customer.tags.manage", "promotion.manage"}, "all", "")
	e.staff.ExecSQL(t, e.tenant, `SELECT customer.seed_care_groups()`)
	e.staff.ExecSQL(t, e.tenant, `UPDATE customer.customers SET total_spent = 4500000 WHERE id = $1`, e.ka)
	e.staff.ExecSQL(t, e.tenant, `INSERT INTO customer.customer_identities (tenant_id, customer_id, kind, scope, value, value_reversed, source)
		VALUES (current_setting('app.tenant_id')::uuid, $1, 'phone', '', '+84901234599', '99543210948', 'staff')`, e.kb)
	const groups = "/api/v1/care/groups"
	body := func(more, name string, spent int) string {
		return fmt.Sprintf(`{%s"name":%q,"enabled":true,"conditions":[{"field":"total_spent","op":"gte","value":%d}],"discount":{"kind":"percent","value":10}}`, more, name, spent)
	}
	var vip map[string]any
	items, _ := mustOK(t, "đọc nhóm", e.send(http.MethodGet, groups, chatSaleA, ""), http.StatusOK)["items"].([]any)
	for _, i := range items {
		if g, _ := i.(map[string]any); g["name"] == "VIP" {
			vip = g
		}
	}
	if len(items) != 5 || vip["enabled"] != false || vip["customerCount"] != float64(0) {
		t.Fatalf("nhóm gợi ý: %v", items)
	}
	path := groups + "/" + fmt.Sprint(vip["id"])
	expect(t, "người làm sửa nhóm", e.send(http.MethodPut, path, chatSaleA, body(`"version":1,`, "VIP", 4000000)), http.StatusForbidden, "forbidden")
	expect(t, "nhóm tắt thì chưa tặng được", e.send(http.MethodGet, path+"/gift", careBoss, ""), http.StatusConflict, "version_conflict")
	if n := mustOK(t, "đếm trước", e.send(http.MethodGet, "/api/v1/care/group-preview?conditions=total_spent:gte:4000000", careBoss, ""), http.StatusOK); n["customerCount"] != float64(1) {
		t.Errorf("đếm trước: %v", n)
	}
	edit := body(fmt.Sprintf(`"version":%v,`, vip["version"]), "VIP", 4000000)
	if g := mustOK(t, "sửa VIP", e.send(http.MethodPut, path, careBoss, edit), http.StatusOK); g["customerCount"] != float64(1) || g["usedBy"] != nil {
		t.Errorf("sửa VIP: %v", g)
	}
	expect(t, "version cũ", e.send(http.MethodPut, path, careBoss, edit), http.StatusConflict, "version_conflict")
	expect(t, "trùng tên", e.send(http.MethodPost, groups, careBoss, body("", "Quen", 1)), http.StatusConflict, "already_exists")
	made := mustOK(t, "thêm nhóm", e.send(http.MethodPost, groups, careBoss, body("", "Nhóm thử", 1)), http.StatusCreated)

	mustOK(t, "bật kịch bản VIP", e.send(http.MethodPut, "/api/v1/care/rules/vip", careBoss, `{"enabled":true,"days":45,"hint":"","closeOpen":false}`), http.StatusOK)
	expect(t, "xóa nhóm đang dùng", e.send(http.MethodDelete, path, careBoss, ""), http.StatusConflict, "tag_in_use")
	expect(t, "xóa nhãn đang dùng", e.send(http.MethodDelete, "/api/v1/customer-tags/"+fmt.Sprint(vip["id"]), careBoss, ""), http.StatusConflict, "tag_in_use")
	if rec := e.send(http.MethodDelete, groups+"/"+fmt.Sprint(made["id"]), careBoss, ""); rec.Code != http.StatusNoContent {
		t.Errorf("xóa nhóm: HTTP %d %s", rec.Code, rec.Body)
	}

	gift := `{"discount":{"kind":"percent","value":10},"maxDiscount":50000,"minSubtotal":300000,"days":30,"expected":1}`
	expect(t, "người làm tặng mã", e.send(http.MethodPost, path+"/gift", chatSaleA, gift), http.StatusForbidden, "forbidden")
	e.staff.ExecSQL(t, e.tenant, `UPDATE customer.customers SET total_spent = 9000000`)
	e.staff.ExecSQL(t, e.tenant, `WITH c AS (INSERT INTO customer.customers (tenant_id, full_name, name_search, total_spent)
			VALUES (current_setting('app.tenant_id')::uuid, 'Chị Mai', 'chi mai', 9000000) RETURNING tenant_id, id)
		INSERT INTO customer.customer_identities (tenant_id, customer_id, kind, scope, value, value_reversed, source)
		SELECT tenant_id, id, 'phone', '', '+84901234588', '88543210948', 'staff' FROM c`)
	expect(t, "đông hơn số đã xem", e.send(http.MethodPost, path+"/gift", careBoss, gift), http.StatusConflict, "version_conflict")
	e.staff.ExecSQL(t, e.tenant, `UPDATE customer.customers SET no_ads = true WHERE full_name = 'Chị Mai'`)
	if g := mustOK(t, "tặng mã", e.send(http.MethodPost, path+"/gift", careBoss, gift), http.StatusOK); g["give"] != float64(1) {
		t.Errorf("tặng mã: %v", g)
	}
	if g := mustOK(t, "tặng lần hai", e.send(http.MethodPost, path+"/gift", careBoss, gift), http.StatusOK); g["give"] != float64(0) || len(g["skipped"].([]any)) != 2 {
		t.Errorf("tặng lần hai: %v", g)
	}
	list, _ := mustOK(t, "việc báo mã", e.send(http.MethodGet, "/api/v1/care/tasks", chatSaleA, ""), http.StatusOK)["items"].([]any)
	if len(list) != 1 || !strings.Contains(fmt.Sprint(list[0]), "Báo mã cho khách: TANG") {
		t.Errorf("việc báo mã: %v", list)
	}

	expect(t, "món không có", e.send(http.MethodPost, "/api/v1/care/waits", chatSaleA,
		fmt.Sprintf(`{"customerId":%q,"variantId":%q}`, e.ka, e.ka)), http.StatusNotFound, "not_found")
	if r := mustOK(t, "báo cáo", e.send(http.MethodGet, "/api/v1/care/report?days=30", chatSaleA, ""), http.StatusOK); r["total"] != float64(0) {
		t.Errorf("báo cáo: %v", r)
	}
	mustOK(t, "dòng báo cáo", e.send(http.MethodGet, "/api/v1/care/report/rows?days=30&metric=late", chatSaleA, ""), http.StatusOK)
}

// Chăm sóc khách qua HTTP: thiếu customer.care.* → 403; thêm việc, ghi kết quả, sửa, mã lỗi; người chỉ được làm việc không
// sửa được kịch bản, phản hồi.
func TestCareAPI(t *testing.T) {
	t.Parallel()
	e := newCareAPIEnv(t)
	e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, careBoss, "active"), []string{"customer.care.read", "customer.care.manage"}, "all", "")
	const tasks, results = "/api/v1/care/tasks", "/api/v1/care/results"
	expect(t, "thiếu quyền xem", e.send(http.MethodGet, tasks, chatSaleA2, ""), http.StatusForbidden, "forbidden")
	expect(t, "thiếu quyền làm", e.send(http.MethodPost, results, careBoss,
		fmt.Sprintf(`{"customerId":%q,"contact":"no_answer","method":"call"}`, e.ka)), http.StatusForbidden, "forbidden")

	today := e.now.In(time.FixedZone("ICT", 7*3600)).Format(time.DateOnly)
	add := func(kind string) string {
		return fmt.Sprintf(`{"customerId":%q,"kind":%q,"dueDay":%q}`, e.ka, kind, today)
	}
	task := mustOK(t, "thêm việc", e.send(http.MethodPost, tasks, chatSaleA, add("ask")), http.StatusCreated)
	expect(t, "việc trùng", e.send(http.MethodPost, tasks, chatSaleA, add("ask")), http.StatusConflict, "care_task_exists")
	expect(t, "việc khác thiếu ghi chú", e.send(http.MethodPost, tasks, chatSaleA, add("other")), http.StatusUnprocessableEntity, "invalid_input")
	if c := mustOK(t, "đếm", e.send(http.MethodGet, tasks+"/count", chatSaleA, ""), http.StatusOK); c["today"] != float64(1) {
		t.Errorf("đếm: %v", c)
	}
	path := tasks + "/" + fmt.Sprint(task["id"])
	if rec := e.send(http.MethodPost, path+"/presence", chatSaleA, ""); rec.Code != http.StatusNoContent {
		t.Errorf("nhịp đang mở: HTTP %d %s", rec.Code, rec.Body)
	}
	body := func(rest string) string {
		return fmt.Sprintf(`{"taskId":%q,"customerId":%q,"method":"call",%s}`, task["id"], e.ka, rest)
	}
	saved := mustOK(t, "ghi kết quả", e.send(http.MethodPost, results, chatSaleA, body(`"contact":"reached","reasonId":"hai-long"`)), http.StatusCreated)
	r, _ := saved["result"].(map[string]any)
	if r["reasonName"] != "Hài lòng" || r["byName"] != chatSaleA || r["editable"] != true || saved["askReturn"] != false {
		t.Errorf("kết quả: %v", saved)
	}
	expect(t, "việc đã xong", e.send(http.MethodPost, results, chatSaleA, body(`"contact":"no_answer"`)), http.StatusConflict, "already_processed")
	if d := mustOK(t, "mở việc đã xong", e.send(http.MethodGet, path, chatSaleA, ""), http.StatusOK); d["status"] != "done" || d["last"] == nil {
		t.Errorf("việc đã xong: %v", d)
	}
	mustOK(t, "sửa", e.send(http.MethodPut, results+"/"+fmt.Sprint(r["id"]), chatSaleA, body(`"contact":"declined"`)), http.StatusOK)
	expect(t, "khách không muốn liên hệ", e.send(http.MethodPost, tasks, chatSaleA, add("ask")), http.StatusConflict, "customer_do_not_contact")
	flags := "/api/v1/customers/" + e.ka.String() + "/care-flags"
	if p := mustOK(t, "đặt cờ", e.send(http.MethodPut, flags, chatSaleA, `{"doNotContact":false,"noAds":true}`), http.StatusOK); p["doNotContact"] != false || p["noAds"] != true {
		t.Errorf("cờ: %v", p)
	}
	expect(t, "khách không nhận quảng cáo", e.send(http.MethodPost, tasks, chatSaleA, add("sell")), http.StatusConflict, "customer_no_ads")

	const rule, reasons = "/api/v1/care/rules/ask", "/api/v1/care/reasons"
	ruleBody := `{"enabled":true,"days":4,"hint":"Hỏi thăm","closeOpen":false}`
	expect(t, "người làm sửa kịch bản", e.send(http.MethodPut, rule, chatSaleA, ruleBody), http.StatusForbidden, "forbidden")
	mustOK(t, "sửa kịch bản", e.send(http.MethodPut, rule, careBoss, ruleBody), http.StatusOK)
	mustOK(t, "ước số việc", e.send(http.MethodGet, rule+"/preview?days=4", careBoss, ""), http.StatusOK)
	mustOK(t, "số lần mỗi tuần", e.send(http.MethodPut, "/api/v1/care/weekly-max", careBoss, `{"weeklyMax":3}`), http.StatusOK)
	if got := mustOK(t, "đọc kịch bản", e.send(http.MethodGet, "/api/v1/care/rules", chatSaleA, ""), http.StatusOK); got["weeklyMax"] != float64(3) {
		t.Errorf("kịch bản: %v", got)
	}
	mustOK(t, "thêm phản hồi", e.send(http.MethodPost, reasons, careBoss, `{"name":"Giao chậm","happy":false,"active":true}`), http.StatusCreated)
	expect(t, "phản hồi trùng", e.send(http.MethodPost, reasons, careBoss, `{"name":"giao CHẬM","happy":false,"active":true}`), http.StatusConflict, "already_exists")
	mustOK(t, "sửa phản hồi", e.send(http.MethodPut, reasons+"/khac", careBoss, `{"name":"Khác","happy":true,"active":false}`), http.StatusOK)
	expect(t, "xếp thiếu mục", e.send(http.MethodPut, "/api/v1/care/reason-order", careBoss, `{"ids":["khac"]}`), http.StatusUnprocessableEntity, "invalid_input")
	if s := mustOK(t, "người làm", e.send(http.MethodGet, "/api/v1/care/staff", chatSaleA, ""), http.StatusOK); len(s["items"].([]any)) != 1 {
		t.Errorf("người làm: %v", s)
	}
	expect(t, "tìm SĐT quá ngắn", e.send(http.MethodGet, "/api/v1/care/history?q=9", chatSaleA, ""), http.StatusUnprocessableEntity, "query_too_short")
}
