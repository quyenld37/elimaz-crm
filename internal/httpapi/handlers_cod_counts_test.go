package httpapi

import (
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"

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
	e.staff.DrainJobs(t, queue.NewWorker(e.staff.App, nil, queue.WorkerOptions{
		WorkerID: "w-" + uuid.NewString(), Poll: 50 * time.Millisecond,
		Commands: commands.NewRunner(e.staff.App, e.cash.CommandHandlers()),
	}))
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
