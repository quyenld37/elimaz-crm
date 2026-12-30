package httpapi

import (
	"net/http"
	"testing"

	"github.com/google/uuid"
)

const (
	savedLedgersPath = "/api/v1/reports/sales/ledgers"
	saveS2b          = `{"ledger":"s2b","from":"2026-11-01","to":"2026-11-30","vatRate":100,"industry":"Phân phối, cung cấp hàng hóa"}`
)

// checkSavedLedger kiểm phần tóm tắt của sổ S2b tháng 11/2026 của newRevenueEnv (một đơn 200.000đ, GTGT 1% là 2.000đ).
func checkSavedLedger(t *testing.T, name string, s map[string]any) {
	t.Helper()
	total := mapOf(s["total"])
	period := mapOf(s["period"])
	if s["ledger"] != "s2b" || s["rowCount"] != 1.0 || s["vatRate"] != 100.0 || s["industry"] != "Phân phối, cung cấp hàng hóa" ||
		period["from"] != "2026-11-01" || period["to"] != "2026-11-30" || total["amount"] != 200_000.0 || total["vat"] != 2_000.0 ||
		s["savedBy"] == "" || s["savedAt"] == "" || s["fullScope"] != true {
		t.Errorf("%s: %v", name, s)
	}
	for _, absent := range []string{"pitRate", "rows", "report"} {
		if _, ok := s[absent]; ok {
			t.Errorf("%s: có khóa %s", name, absent)
		}
	}
	if _, ok := total["pit"]; ok {
		t.Errorf("%s: total có pit ở sổ S2b", name)
	}
}

// Lưu sổ → 201 không kèm các dòng; gửi lại cùng khóa chống trùng → cùng sổ, không lưu thêm; danh sách có một sổ; mở sổ →
// đúng các dòng máy chủ tính lúc lưu.
func TestReportsSavedLedger(t *testing.T) {
	t.Parallel()
	e := newRevenueEnv(t)
	const who = "khonggia@elimaz.test"
	saved := mustOK(t, "lưu sổ", e.do(http.MethodPost, savedLedgersPath, who, "luu-so-1", saveS2b), http.StatusCreated)
	checkSavedLedger(t, "lưu sổ", saved)
	again := mustOK(t, "gửi lại cùng khóa", e.do(http.MethodPost, savedLedgersPath, who, "luu-so-1", saveS2b), http.StatusCreated)
	if again["id"] != saved["id"] {
		t.Errorf("gửi lại cùng khóa ra sổ %v, mong %v", again["id"], saved["id"])
	}
	items, _ := mustOK(t, "danh sách", e.do(http.MethodGet, savedLedgersPath, who, "", ""), http.StatusOK)["items"].([]any)
	if len(items) != 1 {
		t.Fatalf("danh sách có %d sổ, mong 1", len(items))
	}
	checkSavedLedger(t, "danh sách", mapOf(items[0]))

	id, _ := saved["id"].(string)
	detail := mustOK(t, "mở sổ", e.do(http.MethodGet, savedLedgersPath+"/"+id, who, "", ""), http.StatusOK)
	checkSavedLedger(t, "mở sổ", mapOf(detail["saved"]))
	checkLedgerBody(t, "các dòng đã lưu", mapOf(detail["report"]), 2_000)
}

// Thiếu quyền → 403; loại sổ không khớp thuế suất, thiếu ngành nghề → 400 bad_params; ngày ngược → 400 bad_date; mã lạ →
// 404 not_found.
func TestReportsSavedLedger_Errors(t *testing.T) {
	t.Parallel()
	e := newRevenueEnv(t)
	post := func(email, key, body string) (int, string) {
		rec := e.do(http.MethodPost, savedLedgersPath, email, key, body)
		code, _ := decodeJSON(t, rec)["error"].(string)
		return rec.Code, code
	}
	for name, c := range map[string]struct {
		email, body string
		status      int
		code        string
	}{
		"quyền kho":            {"kho@elimaz.test", saveS2b, http.StatusForbidden, "forbidden"},
		"thiếu khóa doanh thu": {"khoacu@elimaz.test", saveS2b, http.StatusForbidden, "forbidden"},
		"S1a có thuế":          {"chu@elimaz.test", `{"ledger":"s1a","from":"2026-11-01","to":"2026-11-30","vatRate":100}`, http.StatusBadRequest, "bad_params"},
		"S2a thiếu TNCN":       {"chu@elimaz.test", `{"ledger":"s2a","from":"2026-11-01","to":"2026-11-30","vatRate":100,"industry":"Hàng hóa"}`, http.StatusBadRequest, "bad_params"},
		"S2b thiếu ngành nghề": {"chu@elimaz.test", `{"ledger":"s2b","from":"2026-11-01","to":"2026-11-30","vatRate":100}`, http.StatusBadRequest, "bad_params"},
		"ngày ngược":           {"chu@elimaz.test", `{"ledger":"s1a","from":"2026-11-30","to":"2026-11-01"}`, http.StatusBadRequest, "bad_date"},
	} {
		if status, code := post(c.email, "loi-"+uuid.NewString(), c.body); status != c.status || code != c.code {
			t.Errorf("%s: %d %s, mong %d %s", name, status, code, c.status, c.code)
		}
	}
	expect(t, "mã lạ", e.do(http.MethodGet, savedLedgersPath+"/"+uuid.NewString(), "chu@elimaz.test", "", ""), http.StatusNotFound, "not_found")
	expect(t, "mở sổ không quyền", e.do(http.MethodGet, savedLedgersPath+"/"+uuid.NewString(), "kho@elimaz.test", "", ""),
		http.StatusForbidden, "forbidden")
	if items, _ := mustOK(t, "danh sách sau các lần lỗi", e.do(http.MethodGet, savedLedgersPath, "chu@elimaz.test", "", ""),
		http.StatusOK)["items"].([]any); len(items) != 0 {
		t.Errorf("lần lưu lỗi vẫn để lại %d sổ", len(items))
	}
}
