package httpapi

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// Số đếm thẻ lọc và tìm mã vận đơn của bảng kê COD (Task 647, B7), kế toán đọc qua HTTP: chưa có bảng kê → mọi số 0;
// nhập một bảng kê → imported 1, total 1; sau khi lệnh đọc tệp chạy → parsed 1, imported 0 (số khớp danh sách lọc
// cùng trạng thái); lọc theo tài khoản hãng khác → 0; Kho (không có cash.cod.read) → 403. Tìm mã trong bảng kê 3 dòng
// (FK0001, FK0002, NHANH9999): "fk00" → 2 dòng, "nhanh" (chữ thường) → 1 dòng, "%" và "_" không là mẫu → 0 dòng,
// không khớp → 0 dòng nhưng tổng theo kết quả khớp vẫn đủ 3 dòng, khoảng trắng đầu cuối bỏ, quá 64 ký tự → 400.
func TestCodStatementsAPI_CountsAndSearch(t *testing.T) {
	t.Parallel()
	e := newM3Env(t)
	account := e.shopAccount()
	counts := func(query string) map[string]any {
		t.Helper()
		code, got := e.send(http.MethodGet, "/api/v1/cod-statements/counts"+query, m3Accounter, "")
		if code != http.StatusOK {
			t.Fatalf("đếm bảng kê %q: %d %v", query, code, got)
		}
		return got
	}
	if got := counts(""); got["total"] != float64(0) || got["confirmed"] != float64(0) {
		t.Errorf("chưa có bảng kê: %v", got)
	}
	code, st := e.send(http.MethodPost, "/api/v1/cod-statements", m3Accounter,
		importBody(account, e.uploadStatement("dem.csv", []byte(statementCSV)), ""))
	if code != http.StatusAccepted {
		t.Fatalf("nhập: %d %v", code, st)
	}
	id, _ := st["id"].(string)
	if got := counts(""); got["total"] != float64(1) || got["imported"] != float64(1) || got["parsed"] != float64(0) {
		t.Errorf("sau khi nhập: %v", got)
	}
	e.drainCashCommands()
	got := counts("")
	if got["total"] != float64(1) || got["imported"] != float64(0) || got["parsed"] != float64(1) ||
		got["parsing"] != float64(0) || got["parseFailed"] != float64(0) || got["matched"] != float64(0) || got["confirmed"] != float64(0) {
		t.Errorf("sau khi đọc tệp: %v", got)
	}
	_, list := e.send(http.MethodGet, "/api/v1/cod-statements?status=parsed", m3Accounter, "")
	if items, _ := list["items"].([]any); len(items) != 1 {
		t.Errorf("danh sách parsed không khớp số đếm: %v", list)
	}
	if got := counts("?carrierAccountId=" + account.String()); got["total"] != float64(1) {
		t.Errorf("đúng tài khoản hãng: %v", got)
	}
	if got := counts("?carrierAccountId=" + uuid.NewString()); got["total"] != float64(0) {
		t.Errorf("tài khoản hãng khác: %v", got)
	}
	if code, b := e.send(http.MethodGet, "/api/v1/cod-statements/counts", m3Warehouse, ""); code != http.StatusForbidden || b["error"] != "forbidden" {
		t.Errorf("Kho đếm: %d %v", code, b)
	}
	checkStatementTrackingSearch(t, e, id)
}

// checkStatementTrackingSearch: tìm theo chữ trong mã vận đơn của bảng kê id (xem TestCodStatementsAPI_CountsAndSearch).
func checkStatementTrackingSearch(t *testing.T, e *m3Env, id string) {
	t.Helper()
	find := func(query string) (lines []any, totals []any, code int) {
		t.Helper()
		code, got := e.send(http.MethodGet, "/api/v1/cod-statements/"+id+query, m3Accounter, "")
		lines, _ = got["lines"].([]any)
		totals, _ = got["totals"].([]any)
		return lines, totals, code
	}
	for _, c := range []struct {
		name, query string
		lines       int
	}{
		{"chữ đầu mã", "?trackingCode=fk00", 2},
		{"chữ thường khớp mã in hoa", "?trackingCode=nhanh", 1},
		{"đủ cả mã", "?trackingCode=FK0002", 1},
		{"chữ giữa mã", "?trackingCode=9999", 1},
		{"khoảng trắng đầu cuối bỏ", "?trackingCode=%20fk0001%20", 1},
		{"không khớp", "?trackingCode=ZZZ", 0},
		{"% không là mẫu", "?trackingCode=%25", 0},
		{"_ không là mẫu", "?trackingCode=_", 0},
		{"kèm lọc kết quả khớp", "?trackingCode=fk&matchStatus=matched", 0},
	} {
		lines, totals, code := find(c.query)
		if code != http.StatusOK || len(lines) != c.lines || len(totals) != 1 {
			t.Errorf("%s: %d, %d dòng, %d nhóm tổng, mong %d dòng", c.name, code, len(lines), len(totals), c.lines)
		}
		if tot, _ := totals[0].(map[string]any); tot["count"] != float64(3) {
			t.Errorf("%s: tổng phải tính mọi dòng: %v", c.name, tot)
		}
	}
	if lines, _, _ := find("?trackingCode=fk&limit=1"); len(lines) != 1 {
		t.Errorf("trang 1 dòng: %v", lines)
	}
	long := make([]byte, 65)
	for i := range long {
		long[i] = 'a'
	}
	if _, _, code := find("?trackingCode=" + string(long)); code != http.StatusBadRequest {
		t.Errorf("quá 64 ký tự: %d", code)
	}
}

// drainCashCommands chạy hết lệnh nền của module tiền (đọc tệp bảng kê).
func (e *m3Env) drainCashCommands() {
	e.t.Helper()
	e.staff.DrainJobs(e.t, queue.NewWorker(e.staff.App, nil, queue.WorkerOptions{
		WorkerID: "w-" + uuid.NewString(), Poll: 50 * time.Millisecond,
		Commands: commands.NewRunner(e.staff.App, e.cash.CommandHandlers()),
	}))
}

// Ngày đối soát, ghi chú và bộ lọc mới của danh sách bảng kê qua HTTP (DS-1), kế toán: nhập kèm statementDate, note →
// 202 trả đúng hai trường, ba tổng bằng 0; audit ghi "có ghi chú" mà không có nội dung ghi chú; ngày ở tương lai → 422
// invalid_input; ghi chú 501 ký tự → 400. Danh sách và số đếm nhận cùng bộ lọc: code là đuôi id (dưới 6 ký tự hay có
// ký tự lạ → 400), createdFrom/createdTo theo ngày Việt Nam, trackingCode khớp đúng mã, status cho số đếm; số đếm có
// feeTotal, netTotal bằng tổng các dòng của danh sách cùng bộ lọc.
func TestCodStatementsAPI_DateNoteAndFilters(t *testing.T) {
	t.Parallel()
	e := newM3Env(t)
	account := e.shopAccount()
	const note = "GHI-CHU-RIENG của kế toán"
	today := time.Now().In(time.FixedZone("ICT", 7*3600))
	day := func(offset int) string { return today.AddDate(0, 0, offset).Format("2006-01-02") }
	body := func(file uuid.UUID, date, note string) string {
		return fmt.Sprintf(`{"carrierAccountId":%q,"fileId":%q,"statementDate":%q,"note":%q}`, account, file, date, note)
	}
	file := e.uploadStatement("ngay.csv", []byte(statementCSV))
	if code, b := e.send(http.MethodPost, "/api/v1/cod-statements", m3Accounter, body(file, day(2), note)); code != http.StatusUnprocessableEntity || b["error"] != "invalid_input" {
		t.Errorf("ngày tương lai: %d %v", code, b)
	}
	if code, b := e.send(http.MethodPost, "/api/v1/cod-statements", m3Accounter, body(file, day(0), strings.Repeat("ễ", 501))); code != http.StatusBadRequest {
		t.Errorf("ghi chú 501 ký tự: %d %v", code, b)
	}
	code, st := e.send(http.MethodPost, "/api/v1/cod-statements", m3Accounter, body(file, day(0), note))
	if code != http.StatusAccepted || st["statementDate"] != day(0) || st["note"] != note ||
		st["orderCount"] != float64(0) || st["feeTotal"] != float64(0) || st["netTotal"] != float64(0) {
		t.Fatalf("nhập kèm ngày, ghi chú: %d %v", code, st)
	}
	id, _ := st["id"].(string)
	var audit string
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT after::text FROM identity.audit_logs WHERE action = 'cash.statement.import'
			AND entity_id = $1`, id).Scan(&audit)
	})
	if !strings.Contains(audit, `"has_memo": true`) || strings.Contains(audit, "GHI-CHU-RIENG") {
		t.Errorf("audit phải ghi có ghi chú mà không ghi nội dung: %s", audit)
	}
	e.drainCashCommands()
	for _, c := range []struct {
		name, query string
		status, n   int
	}{
		{"không lọc", "", http.StatusOK, 1},
		{"đuôi id", "?code=" + strings.ToUpper(id[len(id)-8:]), http.StatusOK, 1},
		{"đuôi id lạ", "?code=00000000", http.StatusOK, 0},
		{"đuôi id quá ngắn", "?code=" + id[len(id)-5:], http.StatusBadRequest, 0},
		{"đuôi id có ký tự lạ", "?code=abc%25def", http.StatusBadRequest, 0},
		{"tạo hôm nay", "?createdFrom=" + day(0) + "&createdTo=" + day(0), http.StatusOK, 1},
		{"tạo đến hôm qua", "?createdTo=" + day(-1), http.StatusOK, 0},
		{"tạo từ ngày mai", "?createdFrom=" + day(1), http.StatusOK, 0},
		{"đúng mã vận đơn, chữ thường", "?trackingCode=fk0001", http.StatusOK, 1},
		{"một phần mã vận đơn", "?trackingCode=fk00", http.StatusOK, 0},
		{"mã đơn lạ", "?orderCode=DH-KHONG-CO", http.StatusOK, 0},
		{"trạng thái khác", "?status=confirmed", http.StatusOK, 0},
	} {
		checkStatementFilter(t, e, c.name, c.query, c.status, c.n)
	}
	// Bảng kê 3 dòng của statementCSV: phí 32.000 + 25.000 + 30.000, thực nhận 598.000 - 25.000 + 420.000.
	_, counts := e.send(http.MethodGet, "/api/v1/cod-statements/counts", m3Accounter, "")
	if counts["feeTotal"] != float64(87000) || counts["netTotal"] != float64(993000) {
		t.Errorf("tổng sau khi đọc tệp: %v", counts)
	}
	_, got := e.send(http.MethodGet, "/api/v1/cod-statements/"+id, m3Accounter, "")
	if head, _ := got["statement"].(map[string]any); head["statementDate"] != day(0) || head["note"] != note ||
		head["feeTotal"] != float64(87000) || head["netTotal"] != float64(993000) || head["orderCount"] != float64(0) {
		t.Errorf("đọc một bảng kê: %v", got["statement"])
	}
}

// checkStatementFilter: danh sách và số đếm nhận cùng bộ lọc query → cùng mã status; khi 200, danh sách có n bảng kê
// và số đếm bằng n, feeTotal, netTotal bằng tổng các dòng của danh sách.
func checkStatementFilter(t *testing.T, e *m3Env, name, query string, status, n int) {
	t.Helper()
	code, list := e.send(http.MethodGet, "/api/v1/cod-statements"+query, m3Accounter, "")
	items, _ := list["items"].([]any)
	if code != status || len(items) != n {
		t.Errorf("danh sách, %s: %d, %d bảng kê; mong %d, %d", name, code, len(items), status, n)
	}
	ccode, counts := e.send(http.MethodGet, "/api/v1/cod-statements/counts"+query, m3Accounter, "")
	if ccode != status {
		t.Errorf("số đếm, %s: %d %v", name, ccode, counts)
		return
	}
	if status != http.StatusOK {
		return
	}
	var fee, net float64
	for _, it := range items {
		m, _ := it.(map[string]any)
		f, _ := m["feeTotal"].(float64)
		v, _ := m["netTotal"].(float64)
		fee, net = fee+f, net+v
	}
	if counts["total"] != float64(n) || counts["feeTotal"] != fee || counts["netTotal"] != net {
		t.Errorf("số đếm, %s: %v; mong %d bảng kê, phí %v, thực nhận %v", name, counts, n, fee, net)
	}
}
