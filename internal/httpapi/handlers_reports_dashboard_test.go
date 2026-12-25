package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/adapters/cfaccess/cfaccesstest"
	"elimaz.com.vn/crm/internal/modules/reporting"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// Khung chạy tại chỗ của GET /api/v1/reports/sales/dashboard (kế hoạch M6, Task 228; phần tính số là Task 229): hết
// chỗ → 200 run_in_background/busy; quá hạn → 200 run_in_background/timeout; ngày sai dạng, thiếu, from sau to → 400
// bad_date; 367 ngày → 400 range_too_long; người chỉ có report.inventory.read → 403.
func TestReportsDashboard_RunInBackground(t *testing.T) {
	t.Parallel()
	staff, keys := testkit.OpenStaff(t), cfaccesstest.AccessKeyServer(t)
	tenant := staff.Tenant(t, "A")
	staff.ChannelAccount(t, tenant, "facebook", "page-1", "Page 1") // người bán own của tenant
	staff.Grant(t, tenant, staff.User(t, tenant, "banhang@elimaz.test", "active"), []string{"report.sales.read", "report.revenue.read"}, "all", "")
	staff.Grant(t, tenant, staff.User(t, tenant, "kho@elimaz.test", "active"), []string{"report.inventory.read"}, "all", "")

	started, release := make(chan struct{}), make(chan struct{})
	block := reporting.Def{
		Key: reporting.KeyDashboard, Family: reporting.FamilySales, Read: "report.sales.read",
		NewParams: func() reporting.Params { return &reporting.DashboardParams{} },
		JSON: func(ctx context.Context, _ pgx.Tx, _ reporting.DataScope, p reporting.Params) (any, error) {
			if dp, ok := p.(*reporting.DashboardParams); ok && dp.From == "2026-11-05" {
				close(started)
				select {
				case <-release:
				case <-ctx.Done():
				}
			} else {
				<-ctx.Done() // ca quá hạn: chờ tới hết hạn
			}
			return nil, ctx.Err()
		},
	}
	busyDeps := testServerDeps(t, staff, keys, 0)
	busyDeps.Reports = reporting.NewInteractive(staff.App, reporting.InteractiveOptions{
		Slots: 1, Timeout: 5 * time.Second, LockTimeout: time.Second, Defs: map[reporting.Key]reporting.Def{block.Key: block},
	})
	srv := NewServer(busyDeps)
	const path = "/api/v1/reports/sales/dashboard"

	first := make(chan *httptest.ResponseRecorder, 1)
	go func() {
		first <- serveAs(srv, keys, http.MethodGet, path+"?from=2026-11-05&to=2026-11-06", "banhang@elimaz.test", "", "")
	}()
	<-started
	rec := serveAs(srv, keys, http.MethodGet, path+"?from=2026-11-01&to=2026-11-02", "banhang@elimaz.test", "", "")
	expectRunInBackground(t, "hết chỗ", rec, "busy")
	close(release)
	<-first

	timeoutDeps := testServerDeps(t, staff, keys, 0)
	timeoutDeps.Reports = reporting.NewInteractive(staff.App, reporting.InteractiveOptions{
		Slots: 1, Timeout: 150 * time.Millisecond, LockTimeout: time.Second, Defs: map[reporting.Key]reporting.Def{block.Key: block},
	})
	rec = serveAs(NewServer(timeoutDeps), keys, http.MethodGet, path+"?from=2026-11-01&to=2026-11-02", "banhang@elimaz.test", "", "")
	expectRunInBackground(t, "quá hạn", rec, "timeout")

	for _, c := range []struct {
		name, query, email string
		status             int
		code               string
	}{
		{"from sai dạng", "?from=2026-13-01&to=2026-11-02", "banhang@elimaz.test", http.StatusBadRequest, "bad_date"},
		{"to không có trên lịch", "?from=2026-02-01&to=2026-02-30", "banhang@elimaz.test", http.StatusBadRequest, "bad_date"},
		{"thiếu from", "?to=2026-11-02", "banhang@elimaz.test", http.StatusBadRequest, "bad_date"},
		{"from sau to", "?from=2026-11-03&to=2026-11-02", "banhang@elimaz.test", http.StatusBadRequest, "bad_date"},
		{"367 ngày", "?from=2026-01-01&to=2027-01-02", "banhang@elimaz.test", http.StatusBadRequest, "range_too_long"},
		{"chỉ có quyền tồn", "?from=2026-11-01&to=2026-11-02", "kho@elimaz.test", http.StatusForbidden, "forbidden"},
	} {
		expect(t, c.name, serveAs(srv, keys, http.MethodGet, path+c.query, c.email, "", ""), c.status, c.code)
	}
}

// GET tổng quan trên kịch bản chín đơn (Task 229): 200 đúng hình dạng SalesDashboardReport, tiền là số nguyên JSON;
// người chỉ có P1 thấy số của P1; ngày không đơn → avgGoodsAmount null; kỳ 3 ngày → byDay 3 dòng.
func TestReportsDashboard_Ready(t *testing.T) {
	t.Parallel()
	staff, keys := testkit.OpenStaff(t), cfaccesstest.AccessKeyServer(t)
	tenant := staff.Tenant(t, "A")
	sc := reportseed.NineOrders(reportseed.New(t, staff.Owner, tenant), "2026-11-17")
	staff.Grant(t, tenant, staff.User(t, tenant, "banhang@elimaz.test", "active"), []string{"report.sales.read", "report.revenue.read", "catalog.cost.read"}, "all", "")
	staff.Grant(t, tenant, staff.User(t, tenant, "p1@elimaz.test", "active"), []string{"report.sales.read", "report.revenue.read"}, "page", sc.P1.String())
	srv := testServer(t, staff, keys, 0)
	const path = "/api/v1/reports/sales/dashboard"

	get := func(query, email string) map[string]any {
		t.Helper()
		rec := serveAs(srv, keys, http.MethodGet, path+query, email, "", "")
		if rec.Code != http.StatusOK {
			t.Fatalf("%s: mã %d (%s)", query, rec.Code, rec.Body.String())
		}
		var body map[string]any
		dec := json.NewDecoder(rec.Body)
		dec.UseNumber()
		if err := dec.Decode(&body); err != nil {
			t.Fatal(err)
		}
		return body
	}
	num := func(v any) string {
		n, ok := v.(json.Number)
		if !ok {
			t.Fatalf("%v (%T) không phải số JSON", v, v)
		}
		return n.String()
	}
	amounts := func(v any) string {
		m, ok := v.(map[string]any)
		if !ok || len(m) != 3 {
			t.Fatalf("ReportAmounts sai hình dạng: %v", v)
		}
		return num(m["orders"]) + "/" + num(m["goodsAmount"]) + "/" + num(m["shippingFeeCharged"])
	}

	checkDashboardAll(t, get("?from=2026-11-17&to=2026-11-17", "banhang@elimaz.test"), num, amounts)

	p1 := get("?from=2026-11-17&to=2026-11-17", "p1@elimaz.test")
	if amounts(p1["placed"]) != "4/1150000/120000" || amounts(p1["active"]) != "4/1150000/120000" {
		t.Errorf("P1: placed %v, active %v", p1["placed"], p1["active"])
	}
	if pd, _ := p1["pending"].(map[string]any); num(pd["confirm"]) != "0" || num(pd["ship"]) != "0" || num(pd["cancelRequested"]) != "1" {
		t.Errorf("P1 pending = %v", p1["pending"])
	}

	empty := get("?from=2026-11-20&to=2026-11-20", "banhang@elimaz.test")
	if empty["avgGoodsAmount"] != nil || amounts(empty["placed"]) != "0/0/0" {
		t.Errorf("ngày không đơn: avg %v, placed %v", empty["avgGoodsAmount"], empty["placed"])
	}
	three := get("?from=2026-11-16&to=2026-11-18", "banhang@elimaz.test")
	days, _ := three["byDay"].([]any)
	if len(days) != 3 {
		t.Fatalf("byDay = %v", three["byDay"])
	}
	if d, _ := days[1].(map[string]any); d["day"] != "2026-11-17" || amounts(d["active"]) != "7/1910000/150000" ||
		amounts(d["delivered"]) != "2/750000/60000" {
		t.Errorf("byDay[1] = %v", days[1])
	}
}

// checkDashboardAll kiểm thân tổng quan ngày 17/11 của người phạm vi all trên kịch bản chín đơn.
func checkDashboardAll(t *testing.T, all map[string]any, num func(any) string, amounts func(any) string) {
	t.Helper()
	// 13 khóa của Task 229 + previous (kỳ liền trước, Task 576) + byHour (kỳ một ngày, Task 587) + returnRate30 (Task 601)
	// + profit (Lợi nhuận gộp, 12/12/2026).
	if len(all) != 17 || all["status"] != "ready" || all["previous"] == nil || all["profit"] == nil {
		t.Fatalf("thân: %v", all)
	}
	if h, _ := all["byHour"].([]any); len(h) != 24 {
		t.Errorf("byHour = %v", all["byHour"])
	}
	if p, _ := all["previous"].(map[string]any); p == nil || len(p["byHour"].([]any)) != 24 { //nolint:forcetypeassert // test
		t.Errorf("previous.byHour = %v", all["previous"])
	}
	checkReturnRate30(t, all, num)
	if p, _ := all["period"].(map[string]any); p["from"] != "2026-11-17" || p["to"] != "2026-11-17" {
		t.Errorf("period = %v", all["period"])
	}
	if _, err := time.Parse(time.RFC3339, all["generatedAt"].(string)); err != nil {
		t.Errorf("generatedAt: %v", err)
	}
	for k, want := range map[string]string{
		"placed": "8/2110000/150000", "active": "7/1910000/150000", "cancelled": "1/200000/0",
		"delivered": "2/750000/60000", "returned": "1/250000/30000",
	} {
		if got := amounts(all[k]); got != want {
			t.Errorf("%s = %s, mong %s", k, got, want)
		}
	}
	if got := num(all["avgGoodsAmount"]); got != "272857" {
		t.Errorf("avgGoodsAmount = %s", got)
	}
	cr, _ := all["customerReturns"].(map[string]any)
	pd, _ := all["pending"].(map[string]any)
	if num(cr["items"]) != "1" || num(cr["refundAmount"]) != "150000" ||
		num(pd["confirm"]) != "1" || num(pd["ship"]) != "1" || num(pd["cancelRequested"]) != "1" {
		t.Errorf("customerReturns = %v, pending = %v", cr, pd)
	}
	ch, _ := all["byChannel"].([]any)
	if len(ch) != 3 {
		t.Fatalf("byChannel = %v", all["byChannel"])
	}
	if row, _ := ch[0].(map[string]any); row["channel"] != "facebook" || amounts(row["placed"]) != "6/1500000/120000" ||
		amounts(row["active"]) != "5/1300000/120000" {
		t.Errorf("byChannel[0] = %v", ch[0])
	}
	if d, _ := all["byDay"].([]any); d == nil || len(d) != 0 {
		t.Errorf("byDay kỳ một ngày = %v", all["byDay"])
	}
}

func expectRunInBackground(t *testing.T, name string, rec *httptest.ResponseRecorder, reason string) {
	t.Helper()
	if rec.Code != http.StatusOK {
		t.Fatalf("%s: mã %d (%s)", name, rec.Code, rec.Body.String())
	}
	var body map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if len(body) != 2 || body["status"] != "run_in_background" || body["reason"] != reason {
		t.Fatalf("%s: thân %s, mong run_in_background/%s", name, rec.Body.String(), reason)
	}
}

// checkReturnRate30: 30 ngày 19/10–17/11 chứa 2 đơn thành công, 1 hoàn; 30 ngày trước đó trống.
func checkReturnRate30(t *testing.T, all map[string]any, num func(any) string) {
	t.Helper()
	rr, _ := all["returnRate30"].(map[string]any)
	if rp, _ := rr["period"].(map[string]any); rp["from"] != "2026-10-19" || rp["to"] != "2026-11-17" ||
		num(rr["delivered"]) != "2" || num(rr["returned"]) != "1" ||
		num(rr["previousDelivered"]) != "0" || num(rr["previousReturned"]) != "0" {
		t.Errorf("returnRate30 = %v", all["returnRate30"])
	}
}

// Lợi nhuận gộp (yêu cầu 12/12/2026): API trả profit của kỳ và của kỳ trước (bắt lỗi quên đổi trường ở tầng API, khi mà
// test của module đã đúng).
func TestReportsDashboard_Profit(t *testing.T) {
	t.Parallel()
	staff := testkit.OpenStaff(t)
	keys := cfaccesstest.AccessKeyServer(t)
	tenant := staff.Tenant(t, "A")
	seed := reportseed.New(t, staff.Owner, tenant)
	shirt := seed.Variant(seed.Own(), "Áo thun", "AO-PF")
	noCost := seed.Variant(seed.Own(), "Phụ kiện", "PK-PF")
	seed.SetCost(shirt, 180_000)
	day := time.Date(2026, 11, 17, 3, 0, 0, 0, time.UTC)
	seed.Order(reportseed.OrderSpec{
		Channel: "manual", Items: []reportseed.Item{{Variant: shirt, Qty: 2, Price: 300_000}, {Variant: noCost, Qty: 1, Price: 100_000}},
		History: []reportseed.Step{{To: "new", At: day}, {To: "confirmed", At: day.Add(time.Minute)}},
	})
	seed.Order(reportseed.OrderSpec{
		Channel: "manual", Items: []reportseed.Item{{Variant: shirt, Qty: 1, Price: 300_000}},
		History: []reportseed.Step{{To: "new", At: day.AddDate(0, 0, -1)}, {To: "confirmed", At: day.AddDate(0, 0, -1).Add(time.Minute)}},
	})
	staff.Grant(t, tenant, staff.User(t, tenant, "banhang@elimaz.test", "active"), []string{"report.sales.read", "report.revenue.read", "catalog.cost.read"}, "all", "")
	srv := testServer(t, staff, keys, 0)
	rec := serveAs(srv, keys, http.MethodGet, "/api/v1/reports/sales/dashboard?from=2026-11-17&to=2026-11-17", "banhang@elimaz.test", "", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("mã %d (%s)", rec.Code, rec.Body.String())
	}
	var body struct {
		Profit   map[string]int64 `json:"profit"`
		Previous struct {
			Profit map[string]int64 `json:"profit"`
		} `json:"previous"`
	}
	if err := json.NewDecoder(rec.Body).Decode(&body); err != nil {
		t.Fatal(err)
	}
	want := map[string]int64{"grossProfit": 240_000, "linesWithCost": 1, "linesMissingCost": 1}
	if fmt.Sprint(body.Profit) != fmt.Sprint(want) {
		t.Errorf("profit = %v, mong %v", body.Profit, want)
	}
	prev := map[string]int64{"grossProfit": 120_000, "linesWithCost": 1, "linesMissingCost": 0}
	if fmt.Sprint(body.Previous.Profit) != fmt.Sprint(prev) {
		t.Errorf("previous.profit = %v, mong %v", body.Previous.Profit, prev)
	}
}

// Người thiếu catalog.cost.read không nhận khóa profit của kỳ đang xem lẫn kỳ trước (chủ shop 25/12/2026), cả khi đọc
// thẳng, khi chạy nền, và khi mở lần chạy nền của người có quyền; các số khác giữ nguyên.
func TestDashboardProfit_HiddenWithoutCostRead(t *testing.T) {
	t.Parallel()
	e := newRunsHTTPEnv(t)
	const boss = "gia@elimaz.test" // xem được giá
	e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, boss, "active"), []string{"report.sales.read", "report.revenue.read", "catalog.cost.read"}, "all", "")
	const query = "/api/v1/reports/sales/dashboard?from=2026-11-17&to=2026-11-17"
	check := func(name string, body map[string]any, want bool) {
		t.Helper()
		prev, ok := body["previous"].(map[string]any)
		if !ok || body["placed"] == nil || prev["placed"] == nil {
			t.Fatalf("%s: thân thiếu số khác: %v", name, body)
		}
		if _, got := body["profit"]; got != want {
			t.Errorf("%s: có profit %v, mong %v", name, got, want)
		}
		if _, got := prev["profit"]; got != want {
			t.Errorf("%s: có previous.profit %v, mong %v", name, got, want)
		}
	}
	check("đọc thẳng, có quyền", mustOK(t, "tổng quan", e.do(http.MethodGet, query, boss, "", ""), http.StatusOK), true)
	check("đọc thẳng, thiếu quyền", mustOK(t, "tổng quan", e.do(http.MethodGet, query, "chu@elimaz.test", "", ""), http.StatusOK), false)

	start := func(email, key string) string {
		t.Helper()
		run := mustOK(t, "tạo lần chạy", e.do(http.MethodPost, "/api/v1/reports/sales/runs", email, key,
			`{"report":"dashboard","format":"json","params":{"from":"2026-11-17","to":"2026-11-17"}}`), http.StatusAccepted)
		return run["id"].(string) //nolint:forcetypeassert // test
	}
	byBoss, byBlind := start(boss, "gv-1"), start("chu@elimaz.test", "gv-2")
	e.drain()
	for _, c := range []struct {
		name, id, email string
		want            bool
	}{
		{"nền, có quyền", byBoss, boss, true},
		{"nền của người có quyền, người mở thiếu quyền", byBoss, "ql@elimaz.test", false},
		{"nền, thiếu quyền", byBlind, "chu@elimaz.test", false},
	} {
		run := mustOK(t, c.name, e.do(http.MethodGet, "/api/v1/reports/sales/runs/"+c.id, c.email, "", ""), http.StatusOK)
		result, ok := run["result"].(map[string]any)
		if !ok {
			t.Fatalf("%s: lần chạy chưa có result: %v", c.name, run)
		}
		check(c.name, result, c.want)
	}
}
