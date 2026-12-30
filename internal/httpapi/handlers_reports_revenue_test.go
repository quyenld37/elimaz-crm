package httpapi

import (
	"fmt"
	"net/http"
	"testing"
	"time"

	"elimaz.com.vn/crm/internal/modules/reporting"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

const (
	revenuePath = "/api/v1/reports/sales/revenue?from=2026-11-01&to=2026-11-30&groupBy="
	revenueRun  = `{"report":"revenue","format":"%s","params":{"from":"2026-11-01","to":"2026-11-30","groupBy":"month"%s}}`
)

// newRevenueEnv: một đơn 200.000đ (tiền hàng 210.000đ, tiêu điểm 10.000đ) giao xong ngày 17/11/2026, chưa có Giá vốn lúc giao. chu@ xem được giá, khonggia@ không, ql@ mở
// được lần chạy của người khác và xuất được tệp nhưng không xem được giá, kho@ chỉ xem báo cáo tồn,
// khoacu@ thiếu report.revenue.read.
func newRevenueEnv(t *testing.T) runsHTTPEnv {
	t.Helper()
	e, seed := newStockRunsEnv(t, map[string][]string{
		"chu@elimaz.test":      {"report.sales.read", "report.revenue.read", "catalog.cost.read"},
		"khonggia@elimaz.test": {"report.sales.read", "report.revenue.read"},
		"ql@elimaz.test":       {"report.sales.read", "report.revenue.read", "report.exports.manage", "report.export"},
		"kho@elimaz.test":      {"report.inventory.read"},
		"khoacu@elimaz.test":   {"report.sales.read"},
	})
	at := time.Date(2026, 11, 17, 9, 0, 0, 0, reporting.VN)
	seed.Order(reportseed.OrderSpec{
		Items:   []reportseed.Item{{Variant: seed.Variant(seed.Own(), "Áo", "AO-DT"), Qty: 2, Price: 105_000}},
		Points:  10_000,
		History: []reportseed.Step{{To: "new", At: at}, {To: "confirmed", At: at}, {To: "delivered", At: at.Add(time.Hour)}},
	})
	return e
}

// oneReadyRow trả dòng duy nhất của một thân báo cáo đã xong.
func oneReadyRow(t *testing.T, name string, body map[string]any) map[string]any {
	t.Helper()
	rows, _ := body["rows"].([]any)
	if body["status"] != "ready" || len(rows) != 1 {
		t.Fatalf("%s: %v", name, body)
	}
	row, _ := rows[0].(map[string]any)
	return row
}

// checkRevenueBody kiểm số chung của một thân kết quả, và ba khóa về giá có hay không ở dòng tháng 11 và dòng Tổng.
func checkRevenueBody(t *testing.T, name string, body map[string]any, seeCost bool) {
	t.Helper()
	for _, v := range []any{oneReadyRow(t, name, body), body["total"]} {
		row, _ := v.(map[string]any)
		for k, want := range map[string]float64{
			"placed": 200_000, "delivered": 210_000, "discount": 0, "points": 10_000, "revenue": 200_000, "returnFee": 0,
		} {
			if row[k] != want {
				t.Errorf("%s: %s = %v, mong %v", name, k, row[k], want)
			}
		}
		for _, k := range []string{"cost", "profit", "missingCost"} {
			if _, ok := row[k]; ok != seeCost {
				t.Errorf("%s: có khóa %s là %v, mong %v", name, k, ok, seeCost)
			}
		}
	}
}

// Người thiếu catalog.cost.read không nhận khóa cost, profit, missingCost: đọc thẳng, chạy nền, và khi mở lần chạy nền của
// người có quyền.
func TestReportsAPI_CostHidden(t *testing.T) {
	t.Parallel()
	e := newRevenueEnv(t)
	get := func(path, email string) map[string]any {
		t.Helper()
		return mustOK(t, email+" "+path, e.do(http.MethodGet, path, email, "", ""), http.StatusOK)
	}
	checkRevenueBody(t, "đọc thẳng, có quyền", get(revenuePath+"month", "chu@elimaz.test"), true)
	checkRevenueBody(t, "đọc thẳng, thiếu quyền", get(revenuePath+"day", "khonggia@elimaz.test"), false)

	start := func(email, key string) string {
		t.Helper()
		run := mustOK(t, "tạo lần chạy", e.do(http.MethodPost, "/api/v1/reports/sales/runs", email, key,
			fmt.Sprintf(revenueRun, "json", "")), http.StatusAccepted)
		id, _ := run["id"].(string)
		return "/api/v1/reports/sales/runs/" + id
	}
	byBoss, byBlind := start("chu@elimaz.test", "dt-1"), start("khonggia@elimaz.test", "dt-2")
	e.drain()
	for _, c := range []struct {
		name, path, email string
		seeCost           bool
	}{
		{"nền, có quyền", byBoss, "chu@elimaz.test", true},
		{"nền của người có quyền, người mở thiếu quyền", byBoss, "ql@elimaz.test", false},
		{"nền, thiếu quyền", byBlind, "khonggia@elimaz.test", false},
	} {
		result, ok := get(c.path, c.email)["result"].(map[string]any)
		if !ok {
			t.Fatalf("%s: lần chạy chưa có result", c.name)
		}
		checkRevenueBody(t, c.name, result, c.seeCost)
	}
}

// Quyền tồn → 403; thiếu report.revenue.read → 403 cả đọc thẳng lẫn chạy nền; cách chia lạ, ngày ngược, trường lạ, xuất tệp Excel (chưa có) → 400.
func TestReportsRevenue_Errors(t *testing.T) {
	t.Parallel()
	e := newRevenueEnv(t)
	expect(t, "không quyền", e.do(http.MethodGet, revenuePath+"day", "kho@elimaz.test", "", ""), http.StatusForbidden, "forbidden")
	expect(t, "thiếu khóa doanh thu", e.do(http.MethodGet, revenuePath+"day", "khoacu@elimaz.test", "", ""), http.StatusForbidden, "forbidden")
	expect(t, "thiếu khóa doanh thu, chạy nền", e.do(http.MethodPost, "/api/v1/reports/sales/runs", "khoacu@elimaz.test", "khoa-cu",
		fmt.Sprintf(revenueRun, "json", "")), http.StatusForbidden, "forbidden")
	if rec := e.do(http.MethodGet, revenuePath+"staff", "chu@elimaz.test", "", ""); rec.Code != http.StatusBadRequest {
		t.Errorf("chia theo nhân viên: %d %s", rec.Code, rec.Body.String())
	}
	expect(t, "ngày ngược", e.do(http.MethodGet, "/api/v1/reports/sales/revenue?from=2026-11-30&to=2026-11-01&groupBy=day",
		"chu@elimaz.test", "", ""), http.StatusBadRequest, "bad_date")
	for key, body := range map[string]string{
		"truong-la": fmt.Sprintf(revenueRun, "json", `,"kind":"revenue"`), "xuat-tep": fmt.Sprintf(revenueRun, "xlsx", ""),
	} {
		expect(t, key, e.do(http.MethodPost, "/api/v1/reports/sales/runs", "ql@elimaz.test", key, body),
			http.StatusBadRequest, "bad_params")
	}
}
