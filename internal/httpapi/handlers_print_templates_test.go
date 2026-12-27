package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/adapters/cfaccess/cfaccesstest"
	"elimaz.com.vn/crm/internal/testkit"
)

const (
	printManager = "sua-mau-in@elimaz.test" // print.templates.read, print.templates.manage
	printStaff   = "chi-in@elimaz.test"     // chỉ order.read
	printPath    = "/api/v1/settings/print-templates"
)

type printAPIEnv struct {
	t               *testing.T
	staff           *testkit.Staff
	tenant, manager uuid.UUID
	keys            *cfaccesstest.AccessKeys
	srv             http.Handler
	n               int
}

func newPrintAPIEnv(t *testing.T) *printAPIEnv {
	t.Helper()
	staff := testkit.OpenStaff(t)
	keys := cfaccesstest.AccessKeyServer(t)
	tenant := staff.Tenant(t, "A")
	manager := staff.User(t, tenant, printManager, "active")
	staff.Grant(t, tenant, manager, []string{"print.templates.read", "print.templates.manage"}, "all", "")
	staff.Grant(t, tenant, staff.User(t, tenant, printStaff, "active"), []string{"order.read"}, "all", "")
	return &printAPIEnv{t: t, staff: staff, tenant: tenant, manager: manager, keys: keys, srv: testServer(t, staff, keys, 0)}
}

func (e *printAPIEnv) get(path, email string) map[string]any {
	e.t.Helper()
	return mustOK(e.t, path, serveAs(e.srv, e.keys, http.MethodGet, path, email, "", ""), http.StatusOK)
}

// save lưu mẫu A5 bằng người có quyền, 2 bản in; body nil là về mẫu gốc.
func (e *printAPIEnv) save(body any, version int) (int, map[string]any) {
	e.t.Helper()
	b, err := json.Marshal(map[string]any{"body": body, "copies": 2, "version": version})
	if err != nil {
		e.t.Fatal(err)
	}
	e.n++
	rec := serveAs(e.srv, e.keys, http.MethodPut, printPath+"/a5", printManager, fmt.Sprintf("print-%d", e.n), string(b))
	return rec.Code, decodeJSON(e.t, rec)
}

const goodBody = "<p>Chào {{tenKhach}}</p>"

// Đọc mẫu chỉ cần đăng nhập; lưu và lịch sử cần khóa riêng.
func TestPrintTemplatesAPI_Permissions(t *testing.T) {
	t.Parallel()
	e := newPrintAPIEnv(t)
	items := e.get(printPath, printStaff)["items"].([]any) //nolint:forcetypeassert // test
	first := items[0].(map[string]any)                     //nolint:forcetypeassert // test
	if words, _ := first["keywords"].([]any); len(items) != 6 || first["body"] != nil || first["version"] != float64(0) || len(words) == 0 {
		t.Fatalf("chưa lưu: %d loại, %v", len(items), first)
	}
	expect(t, "lưu thiếu khóa", serveAs(e.srv, e.keys, http.MethodPut, printPath+"/a5", printStaff, "print-x",
		`{"body":"<p>a</p>","copies":1,"version":0}`), http.StatusForbidden, "forbidden")
	for _, path := range []string{"/history", "/history/" + uuid.NewString()} {
		expect(t, "thiếu khóa "+path, serveAs(e.srv, e.keys, http.MethodGet, printPath+path, printStaff, "", ""),
			http.StatusForbidden, "forbidden")
	}
}

// Mẫu xấu → 422 kèm chỗ sai; version cũ → 409; lưu trùng không thêm bản, không thêm audit; audit không có nội dung mẫu.
func TestPrintTemplatesAPI_Save(t *testing.T) {
	t.Parallel()
	e := newPrintAPIEnv(t)
	if code, b := e.save(goodBody, 0); code != http.StatusOK || b["version"] != float64(1) || b["body"] != goodBody {
		t.Fatalf("lưu: %d %v", code, b)
	}
	if code, b := e.save(goodBody, 1); code != http.StatusOK || b["version"] != float64(1) {
		t.Errorf("lưu trùng: %d %v", code, b)
	}
	if code, b := e.save("<p>Đè</p>", 0); code != http.StatusConflict || b["error"] != "version_conflict" {
		t.Errorf("version cũ: %d %v", code, b)
	}
	for body, want := range map[string][2]string{
		`<img src="https://evil.test/{{sdt}}">`: {"print_template_unsafe", "src=https://evil.test/{{sdt}}"},
		"<p>{{tenn}}</p>":                       {"print_template_keyword", "tenn"},
	} {
		if code, b := e.save(body, 1); code != http.StatusUnprocessableEntity || b["error"] != want[0] || b["name"] != want[1] {
			t.Errorf("%s: %d %v", body, code, b)
		}
	}
	total := e.staff.CountIn(t, e.tenant, "SELECT count(*) FROM identity.audit_logs WHERE action = 'print.template.save'")
	leaked := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs
		WHERE action = 'print.template.save' AND concat(before::text, after::text) LIKE '%Chào%'`)
	if total != 1 || leaked != 0 {
		t.Errorf("audit: %d dòng (mong 1), %d dòng có nội dung mẫu", total, leaked)
	}
}

// Về mẫu gốc là một bản mới; lịch sử lọc được theo loại, người tạo, ngày Việt Nam; xem một bản có nội dung bản trước.
func TestPrintTemplatesAPI_History(t *testing.T) {
	t.Parallel()
	e := newPrintAPIEnv(t)
	if code, b := e.save(goodBody, 0); code != http.StatusOK {
		t.Fatalf("lưu: %d %v", code, b)
	}
	if code, b := e.save(nil, 1); code != http.StatusOK || b["version"] != float64(2) || b["body"] != nil {
		t.Fatalf("về mẫu gốc: %d %v", code, b)
	}
	today := time.Now().In(vietnam)
	from, to := today.AddDate(0, 0, -1).Format(time.DateOnly), today.AddDate(0, 0, 1).Format(time.DateOnly)
	filter := printPath + "/history?kind=a5&createdBy=" + e.manager.String()
	history := e.get(filter+"&from="+from+"&to="+to, printManager)
	rows := history["items"].([]any) //nolint:forcetypeassert // test
	if len(rows) != 2 || history["hasMore"] != false {
		t.Fatalf("lịch sử: %v", history)
	}
	if old, _ := e.get(filter+"&to="+from, printManager)["items"].([]any); len(old) != 0 {
		t.Errorf("lọc tới hôm qua: %v", old)
	}
	latest := rows[0].(map[string]any) //nolint:forcetypeassert // test
	if latest["version"] != float64(2) || latest["createdBy"] != e.manager.String() || latest["createdByName"] == "" {
		t.Errorf("dòng mới nhất: %v", latest)
	}
	detail := e.get(fmt.Sprintf("%s/history/%v", printPath, latest["id"]), printManager)
	if detail["body"] != nil || detail["previous"] != goodBody || detail["previousCopies"] != float64(2) {
		t.Errorf("so hai bản: %v", detail)
	}
	expect(t, "bản không có", serveAs(e.srv, e.keys, http.MethodGet, printPath+"/history/"+uuid.NewString(), printManager, "", ""),
		http.StatusNotFound, "not_found")
}
