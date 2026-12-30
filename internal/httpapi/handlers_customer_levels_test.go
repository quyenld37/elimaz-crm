package httpapi

import (
	"fmt"
	"net/http"
	"net/url"
	"testing"
)

const (
	levelsPath    = "/api/v1/customer-levels"
	levelsManager = "sua-hang@elimaz.test" // customer.read, promotion.loyalty.manage
)

// levelIDs tạo năm hạng mặc định của tenant và trả mã theo thứ tự hạng.
func (e *customerAPIEnv) levelIDs() []string {
	e.t.Helper()
	e.sql(`SELECT customer.seed_levels()`)
	items, _ := e.levels()["items"].([]any)
	if len(items) != 5 {
		e.t.Fatalf("%d hạng, muốn 5", len(items))
	}
	return idsOf(e.t, items)
}

func (e *customerAPIEnv) levels() map[string]any {
	e.t.Helper()
	return mustOK(e.t, "listCustomerLevels", e.send(http.MethodGet, levelsPath, customerReader, ""), http.StatusOK)
}

// Xem cần customer.read; sửa, tính lại cần promotion.loyalty.manage. Sửa sai thứ tự → 422, lệch version → 409; bấm tính lại
// khi đang có lượt chờ → 202 cùng mã việc.
func TestCustomerLevelsAPI(t *testing.T) {
	t.Parallel()
	e := newCustomerAPIEnv(t)
	e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, levelsManager, "active"),
		[]string{"customer.read", "promotion.loyalty.manage"}, "all", "")
	ids := e.levelIDs()
	if got := e.levels(); got["recalcRunning"] != false {
		t.Errorf("chưa ai tính lại: %v", got["recalcRunning"])
	}
	silver := levelsPath + "/" + ids[1]
	for _, path := range []string{silver, levelsPath + "/recalc"} {
		method, body := http.MethodPatch, `{"version":1}`
		if path != silver {
			method, body = http.MethodPost, ""
		}
		expect(t, "không có quyền "+path, e.send(method, path, customerWriter, body), http.StatusForbidden, "forbidden")
	}
	expect(t, "bằng hạng trên", e.send(http.MethodPatch, silver, levelsManager, `{"version":1,"minSpent":5000000}`),
		http.StatusUnprocessableEntity, "level_order")
	got := mustOK(t, "updateCustomerLevel", e.send(http.MethodPatch, silver, levelsManager,
		`{"version":1,"name":"Bạc mới","minSpent":3000000,"multiplierPct":175}`), http.StatusOK)
	if got["name"] != "Bạc mới" || got["minSpent"] != float64(3_000_000) || got["multiplierPct"] != float64(175) ||
		got["version"] != float64(2) || got["position"] != float64(2) {
		t.Errorf("hạng sau khi sửa: %v", got)
	}
	expect(t, "version cũ", e.send(http.MethodPatch, silver, levelsManager, `{"version":1,"name":"Bạc"}`),
		http.StatusConflict, "version_conflict")
	if got := e.levels(); got["recalcRunning"] != true {
		t.Errorf("đổi mức tiền phải tính lại: %v", got["recalcRunning"])
	}
	var jobs [2]any
	for i := range jobs {
		jobs[i] = mustOK(t, "recalcCustomerLevels", e.send(http.MethodPost, levelsPath+"/recalc", levelsManager, ""),
			http.StatusAccepted)["jobId"]
	}
	if jobs[0] == nil || jobs[0] != jobs[1] {
		t.Errorf("hai lần bấm: %v", jobs)
	}
}

// levelId lọc danh sách và mọi số đếm; dòng khách và chi tiết mang hạng, tiền 12 tháng, số còn thiếu.
func TestCustomers_FilterLevel(t *testing.T) {
	t.Parallel()
	e := newCustomerAPIEnv(t)
	ids := e.levelIDs()
	gold := e.newCustomer(`{"fullName":"Lê Hồng","phone":"0903000111"}`)
	top := e.newCustomer(`{"fullName":"Trần Hồng","phone":"0912345678"}`)
	none := e.newCustomer(`{"fullName":"Chưa mua","phone":"0987655678"}`)
	const set = `UPDATE customer.customers SET order_count = 5, delivered_count = 5, spent_12m = $2, level_id = $3 WHERE id = $1`
	e.sql(set, gold, 6_000_000, ids[2])
	e.sql(set, top, 25_000_000, ids[4])

	for id, want := range map[string]string{ids[2]: gold, ids[4]: top, ids[1]: ""} {
		page := e.page(url.Values{"levelId": {id}})
		items, _ := page["items"].([]any)
		if want == "" {
			if len(items) != 0 || page["total"] != float64(0) {
				t.Errorf("hạng không có ai: %v", page)
			}
			continue
		}
		if len(items) != 1 || items[0].(map[string]any)["id"] != want || page["total"] != float64(1) { //nolint:forcetypeassert // test
			t.Errorf("lọc hạng: %v", page)
		}
	}
	counts := mustOK(t, "countCustomers", e.send(http.MethodGet, "/api/v1/customers/counts?levelId="+ids[2], customerReader, ""),
		http.StatusOK)
	if tabs, _ := counts["tabs"].(map[string]any); tabs["buyMany"] != float64(1) || counts["total"] != float64(1) {
		t.Errorf("số đếm theo hạng: %v", counts)
	}
	for id, want := range map[string]string{
		gold: ids[2] + " 6e+06 4e+06", top: ids[4] + " 2.5e+07 <nil>", none: "<nil> 0 <nil>",
	} {
		c := mustOK(t, "getCustomer", e.send(http.MethodGet, "/api/v1/customers/"+id, customerReader, ""), http.StatusOK)
		var level any
		if l, ok := c["level"].(map[string]any); ok {
			level = l["id"]
		}
		if got := fmt.Sprint(level, " ", c["spent12m"], " ", c["spentToNextLevel"]); got != want {
			t.Errorf("hạng của khách: %s, muốn %s", got, want)
		}
	}
	expect(t, "levelId đi cùng segment", e.send(http.MethodGet, "/api/v1/customers?segment=prospect&levelId="+ids[1], customerReader, ""),
		http.StatusBadRequest, "invalid_input")
}
