package httpapi

import (
	"fmt"
	"net/http"
	"testing"
	"time"
)

// Chăm sóc khách qua HTTP: thiếu customer.care.* → 403; thêm việc, ghi kết quả, sửa, mã lỗi; người chỉ được làm việc không
// sửa được kịch bản, phản hồi.
func TestCareAPI(t *testing.T) {
	t.Parallel()
	e := newChatAPIEnv(t)
	const boss = "truong-cskh@elimaz.test"
	e.staff.Grant(t, e.tenant, e.saleA, []string{"customer.care.read", "customer.care.work"}, "all", "")
	e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, boss, "active"), []string{"customer.care.read", "customer.care.manage"}, "all", "")
	const tasks, results = "/api/v1/care/tasks", "/api/v1/care/results"
	expect(t, "thiếu quyền xem", e.send(http.MethodGet, tasks, chatSaleA2, ""), http.StatusForbidden, "forbidden")
	expect(t, "thiếu quyền làm", e.send(http.MethodPost, results, boss,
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
	mustOK(t, "sửa kịch bản", e.send(http.MethodPut, rule, boss, ruleBody), http.StatusOK)
	mustOK(t, "ước số việc", e.send(http.MethodGet, rule+"/preview?days=4", boss, ""), http.StatusOK)
	mustOK(t, "số lần mỗi tuần", e.send(http.MethodPut, "/api/v1/care/weekly-max", boss, `{"weeklyMax":3}`), http.StatusOK)
	if got := mustOK(t, "đọc kịch bản", e.send(http.MethodGet, "/api/v1/care/rules", chatSaleA, ""), http.StatusOK); got["weeklyMax"] != float64(3) {
		t.Errorf("kịch bản: %v", got)
	}
	mustOK(t, "thêm phản hồi", e.send(http.MethodPost, reasons, boss, `{"name":"Giao chậm","happy":false,"active":true}`), http.StatusCreated)
	expect(t, "phản hồi trùng", e.send(http.MethodPost, reasons, boss, `{"name":"giao CHẬM","happy":false,"active":true}`), http.StatusConflict, "already_exists")
	mustOK(t, "sửa phản hồi", e.send(http.MethodPut, reasons+"/khac", boss, `{"name":"Khác","happy":true,"active":false}`), http.StatusOK)
	expect(t, "xếp thiếu mục", e.send(http.MethodPut, "/api/v1/care/reason-order", boss, `{"ids":["khac"]}`), http.StatusUnprocessableEntity, "invalid_input")
	if s := mustOK(t, "người làm", e.send(http.MethodGet, "/api/v1/care/staff", chatSaleA, ""), http.StatusOK); len(s["items"].([]any)) != 1 {
		t.Errorf("người làm: %v", s)
	}
	expect(t, "tìm SĐT quá ngắn", e.send(http.MethodGet, "/api/v1/care/history?q=9", chatSaleA, ""), http.StatusUnprocessableEntity, "query_too_short")
}
