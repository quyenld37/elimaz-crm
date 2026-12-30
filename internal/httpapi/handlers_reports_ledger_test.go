package httpapi

import (
	"net/http"
	"testing"
)

const (
	ledgerPath = "/api/v1/reports/sales/ledger?from=2026-11-01&to=2026-11-30"
	ledgerRun  = `{"report":"ledger","format":"json","params":{"from":"2026-11-01","to":"2026-11-30","vatRate":100}}`
)

// checkLedgerBody kiểm thân sổ của newRevenueEnv (một đơn 200.000đ giao 17/11/2026): một dòng bán và Tổng; vat là thuế mong
// đợi, âm là không được có khóa vat. Không có thuế suất TNCN nên không bao giờ có khóa pit.
func checkLedgerBody(t *testing.T, name string, body map[string]any, vat float64) {
	t.Helper()
	rows, _ := body["rows"].([]any)
	if body["status"] != "ready" || len(rows) != 1 {
		t.Fatalf("%s: %v", name, body)
	}
	row, _ := rows[0].(map[string]any)
	if row["kind"] != "sale" || row["date"] != "2026-11-17" || row["channel"] != "manual" || row["id"] != row["orderId"] || row["code"] == "" {
		t.Errorf("%s: dòng %v", name, row)
	}
	for _, v := range []any{rows[0], body["total"]} {
		m, _ := v.(map[string]any)
		if m["amount"] != 200_000.0 || m["shipping"] != 0.0 {
			t.Errorf("%s: tiền %v, ship %v, mong 200000 và 0", name, m["amount"], m["shipping"])
		}
		if got, ok := m["vat"]; ok != (vat >= 0) || (ok && got != vat) {
			t.Errorf("%s: vat %v (có: %v), mong %v", name, got, ok, vat)
		}
		if _, ok := m["pit"]; ok {
			t.Errorf("%s: có khóa pit khi không có thuế suất TNCN", name)
		}
	}
}

// Đọc thẳng không thuế, có thuế, lọc kênh; chạy nền cho cùng thân kết quả.
func TestReportsLedger(t *testing.T) {
	t.Parallel()
	e := newRevenueEnv(t)
	get := func(path string) map[string]any {
		t.Helper()
		return mustOK(t, path, e.do(http.MethodGet, path, "khonggia@elimaz.test", "", ""), http.StatusOK)
	}
	checkLedgerBody(t, "không thuế", get(ledgerPath), -1)
	checkLedgerBody(t, "GTGT 1%", get(ledgerPath+"&vatRate=100"), 2_000)
	checkLedgerBody(t, "kênh nhập tay", get(ledgerPath+"&channel=manual&channel=web"), -1)
	if other := get(ledgerPath + "&channel=web"); len(other["rows"].([]any)) != 0 { //nolint:forcetypeassert // test
		t.Errorf("kênh web: %v", other)
	}

	run := mustOK(t, "tạo lần chạy", e.do(http.MethodPost, "/api/v1/reports/sales/runs", "khonggia@elimaz.test", "so-1", ledgerRun),
		http.StatusAccepted)
	id, _ := run["id"].(string)
	e.drain()
	result, ok := get("/api/v1/reports/sales/runs/" + id)["result"].(map[string]any)
	if !ok {
		t.Fatal("lần chạy chưa có result")
	}
	checkLedgerBody(t, "chạy nền", result, 2_000)
}

// Quyền tồn, thiếu report.revenue.read → 403 cả đọc thẳng lẫn chạy nền; kênh lạ, thuế suất quá 100%, ngày ngược → 400.
func TestReportsLedger_Errors(t *testing.T) {
	t.Parallel()
	e := newRevenueEnv(t)
	expect(t, "không quyền", e.do(http.MethodGet, ledgerPath, "kho@elimaz.test", "", ""), http.StatusForbidden, "forbidden")
	expect(t, "thiếu khóa doanh thu", e.do(http.MethodGet, ledgerPath, "khoacu@elimaz.test", "", ""), http.StatusForbidden, "forbidden")
	expect(t, "thiếu khóa doanh thu, chạy nền", e.do(http.MethodPost, "/api/v1/reports/sales/runs", "khoacu@elimaz.test", "so-khoa-cu",
		ledgerRun), http.StatusForbidden, "forbidden")
	for name, query := range map[string]string{"kênh lạ": "&channel=zalo", "thuế suất quá 100%": "&vatRate=10001", "thuế suất âm": "&pitRate=-1"} {
		if rec := e.do(http.MethodGet, ledgerPath+query, "chu@elimaz.test", "", ""); rec.Code != http.StatusBadRequest {
			t.Errorf("%s: %d %s", name, rec.Code, rec.Body.String())
		}
	}
	expect(t, "ngày ngược", e.do(http.MethodGet, "/api/v1/reports/sales/ledger?from=2026-11-30&to=2026-11-01",
		"chu@elimaz.test", "", ""), http.StatusBadRequest, "bad_date")
}
