package httpapi

import (
	"encoding/json"
	"net/http"
	"strconv"
	"testing"
	"time"

	"elimaz.com.vn/crm/internal/adapters/cfaccess/cfaccesstest"
	"elimaz.com.vn/crm/internal/modules/reporting"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// newStockRunsEnv mở máy chủ thử với các nhân viên users (email → quyền, phạm vi all) và bộ dựng dữ liệu của tenant.
func newStockRunsEnv(t *testing.T, users map[string][]string) (runsHTTPEnv, *reportseed.Seed) {
	t.Helper()
	staff, keys := testkit.OpenStaff(t), cfaccesstest.AccessKeyServer(t)
	tenant := staff.Tenant(t, "A")
	for email, perms := range users {
		staff.Grant(t, tenant, staff.User(t, tenant, email, "active"), perms, "all", "")
	}
	e := runsHTTPEnv{t: t, staff: staff, tenant: tenant, srv: NewServer(testServerDeps(t, staff, keys, 0)), keys: keys}
	return e, reportseed.New(t, staff.Owner, tenant)
}

// stockRun tạo lần chạy nền báo cáo tồn với tham số params (JSON), chạy xong rồi trả đường GET của lần chạy.
func (e runsHTTPEnv) stockRun(email, key, params string) string {
	e.t.Helper()
	rec := e.do(http.MethodPost, "/api/v1/reports/inventory/runs", email, key,
		`{"report":"stock","format":"json","params":`+params+`}`)
	if rec.Code != http.StatusAccepted {
		e.t.Fatalf("%s tạo lần chạy: %d %s", email, rec.Code, rec.Body.String())
	}
	id, _ := decodeJSON(e.t, rec)["id"].(string)
	e.drain()
	return "/api/v1/reports/inventory/runs/" + id
}

// GET /api/v1/reports/inventory/stock và lần chạy nền: người có catalog.cost.read nhận costValue; người thiếu quyền không
// thấy chuỗi costValue ở cả hai, kể cả khi mở lần chạy của người có quyền (report.exports.manage).
func TestStockAPI_CostHidden(t *testing.T) {
	t.Parallel()
	e, seed := newStockRunsEnv(t, map[string][]string{
		"chu@elimaz.test":      {"report.inventory.read", "catalog.cost.read"},
		"khonggia@elimaz.test": {"report.inventory.read"},
		"ql@elimaz.test":       {"report.inventory.read", "report.exports.manage"},
	})
	staff, tenant := e.staff, e.tenant
	wh, a := seed.Warehouse("Kho 1"), seed.Variant(seed.Own(), "Đầm Lụa", "DL-1")
	staff.ExecSQL(t, tenant, "INSERT INTO inventory.variant_costs (tenant_id, variant_id, avg_cost) VALUES ($1, $2, 60000)", tenant, a)
	seed.Ledger(a, wh, "on_hand", 2, "import", time.Date(2026, 11, 15, 10, 0, 0, 0, reporting.VN))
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

	const params = `{"search":"dam lua"}`
	ownerRun, otherRun := e.stockRun("chu@elimaz.test", "ton-1", params), e.stockRun("khonggia@elimaz.test", "ton-2", params)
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

// stockLevel qua HTTP: all hiện dòng mọi ngăn bằng 0 ở trang, tổng và lần chạy nền; on_hand, available bỏ; dòng Có thể
// bán ≤ 0 không có saleValue, costValue; mức lạ → 400.
func TestStockAPI_Level(t *testing.T) {
	t.Parallel()
	e, seed := newStockRunsEnv(t, map[string][]string{"chu@elimaz.test": {"report.inventory.read", "catalog.cost.read"}})
	wh, a := seed.Warehouse("Kho 1"), seed.Variant(seed.Own(), "Áo A", "AO-A")
	at := time.Date(2026, 11, 15, 10, 0, 0, 0, reporting.VN)
	seed.Ledger(a, wh, "on_hand", 1, "import", at)
	seed.Ledger(a, wh, "on_hand", -1, "export", at)
	type page struct {
		Rows []map[string]any `json:"rows"`
	}
	get := func(path string, v any) {
		decodeOK(t, e.do(http.MethodGet, path, "chu@elimaz.test", "", ""), v)
	}
	for i, c := range []struct {
		level string
		rows  int
	}{{"all", 1}, {"on_hand", 0}, {"available", 0}} {
		var live page
		get("/api/v1/reports/inventory/stock?stockLevel="+c.level, &live)
		var total struct {
			RowCount int `json:"rowCount"`
		}
		get("/api/v1/reports/inventory/stock/totals?stockLevel="+c.level, &total)
		path := e.stockRun("chu@elimaz.test", "muc-"+strconv.Itoa(i), `{"stockLevel":"`+c.level+`"}`)
		var run struct {
			Result page `json:"result"`
		}
		get(path, &run)
		if len(live.Rows) != c.rows || total.RowCount != c.rows || len(run.Result.Rows) != c.rows {
			t.Errorf("%s: trang %d, tổng %d, chạy nền %d, mong %d", c.level, len(live.Rows), total.RowCount, len(run.Result.Rows), c.rows)
		}
		for _, row := range append(live.Rows, run.Result.Rows...) {
			if _, ok := row["saleValue"]; ok || row["costValue"] != nil {
				t.Errorf("%s: dòng Có thể bán 0 mà có giá trị: %v", c.level, row)
			}
		}
	}
	expect(t, "mức lạ", e.do(http.MethodGet, "/api/v1/reports/inventory/stock?stockLevel=het", "chu@elimaz.test", "", ""),
		http.StatusBadRequest, "bad_params")
}
