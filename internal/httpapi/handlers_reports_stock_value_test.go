package httpapi

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"elimaz.com.vn/crm/internal/adapters/cfaccess/cfaccesstest"
	"elimaz.com.vn/crm/internal/modules/reporting"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// GET /api/v1/reports/inventory/stock và lần chạy nền: người có catalog.cost.read nhận costValue; người thiếu quyền không
// thấy chuỗi costValue ở cả hai, kể cả khi mở lần chạy của người có quyền (report.exports.manage).
func TestStockAPI_CostHidden(t *testing.T) {
	t.Parallel()
	staff, keys := testkit.OpenStaff(t), cfaccesstest.AccessKeyServer(t)
	tenant := staff.Tenant(t, "A")
	seed := reportseed.New(t, staff.Owner, tenant)
	wh, a := seed.Warehouse("Kho 1"), seed.Variant(seed.Own(), "Đầm Lụa", "DL-1")
	staff.ExecSQL(t, tenant, "INSERT INTO inventory.variant_costs (tenant_id, variant_id, avg_cost) VALUES ($1, $2, 60000)", tenant, a)
	seed.Ledger(a, wh, "on_hand", 2, "import", time.Date(2026, 11, 15, 10, 0, 0, 0, reporting.VN))
	for email, perms := range map[string][]string{
		"chu@elimaz.test":      {"report.inventory.read", "catalog.cost.read"},
		"khonggia@elimaz.test": {"report.inventory.read"},
		"ql@elimaz.test":       {"report.inventory.read", "report.exports.manage"},
	} {
		staff.Grant(t, tenant, staff.User(t, tenant, email, "active"), perms, "all", "")
	}
	e := runsHTTPEnv{t: t, staff: staff, tenant: tenant, srv: NewServer(testServerDeps(t, staff, keys, 0)), keys: keys}
	get := func(path, email string) string {
		rec := e.do(http.MethodGet, path, email, "", "")
		if rec.Code != http.StatusOK {
			t.Fatalf("%s %s: %d %s", email, path, rec.Code, rec.Body.String())
		}
		return rec.Body.String()
	}
	const live = "/api/v1/reports/inventory/stock?search=dam%20lua"
	// check giải mã thân rồi so số: kết quả chạy nền qua jsonb có dấu cách khác thân GET.
	check := func(name, body string, seeCost bool) {
		var got struct {
			Rows []map[string]any `json:"rows"`
		}
		if err := json.Unmarshal([]byte(body), &got); err != nil || len(got.Rows) != 1 {
			t.Fatalf("%s: %v %s", name, err, body)
		}
		row := got.Rows[0]
		cost, has := row["costValue"]
		if row["saleValue"] != 200000.0 || row["productId"] == nil || has != seeCost || seeCost && cost != 120000.0 {
			t.Errorf("%s (xem giá vốn %v): %s", name, seeCost, body)
		}
	}
	check("người có quyền giá", get(live, "chu@elimaz.test"), true)
	check("người thiếu quyền giá", get(live, "khonggia@elimaz.test"), false)

	run := func(email, key string) string {
		rec := e.do(http.MethodPost, "/api/v1/reports/inventory/runs", email, key,
			`{"report":"stock","format":"json","params":{"search":"dam lua"}}`)
		if rec.Code != http.StatusAccepted {
			t.Fatalf("%s tạo lần chạy: %d %s", email, rec.Code, rec.Body.String())
		}
		id, _ := decodeJSON(t, rec)["id"].(string)
		e.drain()
		return "/api/v1/reports/inventory/runs/" + id
	}
	ownerRun, otherRun := run("chu@elimaz.test", "ton-1"), run("khonggia@elimaz.test", "ton-2")
	result := func(path, email string) string {
		var got struct {
			Status string          `json:"status"`
			Result json.RawMessage `json:"result"`
		}
		body := get(path, email)
		if err := json.Unmarshal([]byte(body), &got); err != nil || got.Status != "ready" {
			t.Fatalf("%s: %v %s", email, err, body)
		}
		return string(got.Result)
	}
	check("kết quả nền của người có quyền giá", result(ownerRun, "chu@elimaz.test"), true)
	check("lần chạy của chính mình, thiếu quyền giá", result(otherRun, "khonggia@elimaz.test"), false)
	check("người thiếu quyền giá mở lần chạy của người có", result(ownerRun, "ql@elimaz.test"), false)
}
