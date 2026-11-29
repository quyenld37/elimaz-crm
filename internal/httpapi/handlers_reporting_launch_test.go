package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/adapters/cfaccess/cfaccesstest"
	"elimaz.com.vn/crm/internal/testkit"
)

// Sổ đêm mở qua HTTP (Task 270): quyền theo x-permission, người quyết, mã lỗi, chống trùng, audit.

const launchBase = "/api/v1/reports/launch-runs"

type launchAPI struct {
	t            *testing.T
	staff        *testkit.Staff
	tenant       uuid.UUID
	srv          http.Handler
	keys         *cfaccesstest.AccessKeys
	decider, run uuid.UUID
}

func newLaunchAPI(t *testing.T) *launchAPI {
	t.Helper()
	staff := testkit.OpenStaff(t)
	tenant := staff.Tenant(t, "A")
	keys := cfaccesstest.AccessKeyServer(t)
	all := []string{"reporting.launch.decide", "reporting.launch.run", "reporting.launch.read"}
	decider := staff.User(t, tenant, "quyet@elimaz.test", "active")
	staff.Grant(t, tenant, decider, all, "all", "")
	staff.Grant(t, tenant, staff.User(t, tenant, "khac@elimaz.test", "active"), all, "all", "")
	runner := staff.User(t, tenant, "chay@elimaz.test", "active")
	staff.Grant(t, tenant, runner, all[1:], "all", "")
	staff.Grant(t, tenant, staff.User(t, tenant, "xem@elimaz.test", "active"), all[2:], "all", "")
	return &launchAPI{t: t, staff: staff, tenant: tenant, srv: testServer(t, staff, keys, 0), keys: keys, decider: decider, run: runner}
}

func (a *launchAPI) do(method, path, email, key, body string) *httptest.ResponseRecorder {
	return serveAs(a.srv, a.keys, method, path, email, key, body)
}

func (a *launchAPI) createBody(decider uuid.UUID) string {
	return `{"mode":"drill","plannedStartAt":"2026-12-01T20:00:00Z","plannedWindowMinutes":240,"deciderUserId":"` + decider.String() + `"}`
}

// create tạo lượt bằng người quyết; trả đường dẫn của lượt.
func (a *launchAPI) create() (string, *httptest.ResponseRecorder) {
	a.t.Helper()
	rec := a.do(http.MethodPost, launchBase, "quyet@elimaz.test", "c2", a.createBody(a.decider))
	if rec.Code != http.StatusCreated {
		a.t.Fatalf("tạo: %d %s", rec.Code, rec.Body.String())
	}
	id, _ := decodeJSON(a.t, rec)["id"].(string)
	return launchBase + "/" + id, rec
}

func TestLaunchRunsAPI_Create(t *testing.T) {
	t.Parallel()
	a := newLaunchAPI(t)
	expect(t, "tạo không có quyền decide", a.do(http.MethodPost, launchBase, "chay@elimaz.test", "c0", a.createBody(a.decider)), http.StatusForbidden, "forbidden")
	expect(t, "người quyết không có quyền decide", a.do(http.MethodPost, launchBase, "quyet@elimaz.test", "c1", a.createBody(a.run)),
		http.StatusUnprocessableEntity, "decider_invalid")
	_, rec := a.create()
	run := decodeJSON(t, rec)
	if steps, _ := run["steps"].([]any); len(steps) != 7 || run["status"] != "planned" || run["drillPassed"] != false {
		t.Fatalf("lượt tạo: %s", rec.Body.String())
	}
	if again := a.do(http.MethodPost, launchBase, "quyet@elimaz.test", "c2", a.createBody(a.decider)); again.Code != http.StatusCreated || again.Body.String() != rec.Body.String() {
		t.Errorf("gửi lại cùng khóa phải phát lại: %d", again.Code)
	}
	list := a.do(http.MethodGet, launchBase+"?limit=5", "xem@elimaz.test", "", "")
	if got := decodeJSON(t, list); list.Code != http.StatusOK || len(got["items"].([]any)) != 1 {
		t.Errorf("danh sách: %d %s", list.Code, list.Body.String())
	}
	expect(t, "không có lượt", a.do(http.MethodGet, launchBase+"/"+uuid.NewString(), "xem@elimaz.test", "", ""), http.StatusNotFound, "run_not_found")
	expect(t, "con trỏ hỏng", a.do(http.MethodGet, launchBase+"?cursor=abc", "xem@elimaz.test", "", ""), http.StatusBadRequest, "bad_params")
}

func TestLaunchRunsAPI_Steps(t *testing.T) {
	t.Parallel()
	a := newLaunchAPI(t)
	p, _ := a.create()
	expect(t, "bước 3 trước bước 2", a.do(http.MethodPost, p+"/steps/3/start", "chay@elimaz.test", "s0", ""), http.StatusConflict, "step_out_of_order")
	expect(t, "bỏ qua bước 2", a.do(http.MethodPost, p+"/steps/2/finish", "chay@elimaz.test", "s1", `{"outcome":"skipped"}`),
		http.StatusUnprocessableEntity, "step_not_skippable")
	expect(t, "xem không được bắt đầu bước", a.do(http.MethodPost, p+"/steps/1/start", "xem@elimaz.test", "s2", ""), http.StatusForbidden, "forbidden")
	st := a.do(http.MethodPost, p+"/steps/1/start", "chay@elimaz.test", "s3", "")
	if st.Code != http.StatusOK || decodeJSON(t, st)["status"] != "running" {
		t.Fatalf("bắt đầu bước 1: %d %s", st.Code, st.Body.String())
	}
	if again := a.do(http.MethodPost, p+"/steps/1/start", "chay@elimaz.test", "s3", ""); again.Code != http.StatusOK || again.Body.String() != st.Body.String() {
		t.Errorf("gửi lại cùng khóa bước: %d", again.Code)
	}
	expect(t, "bước 1 lần hai khác khóa", a.do(http.MethodPost, p+"/steps/1/start", "chay@elimaz.test", "s4", ""), http.StatusConflict, "step_out_of_order")

	cp := a.do(http.MethodPost, p+"/checkpoints/A/evaluate", "chay@elimaz.test", "k1", "")
	var cpb struct {
		Key    string `json:"key"`
		Passed bool   `json:"passed"`
	}
	if err := json.Unmarshal(cp.Body.Bytes(), &cpb); err != nil || cp.Code != http.StatusOK || cpb.Key != "A" || cpb.Passed {
		t.Fatalf("mốc A shop không kho: %d %s", cp.Code, cp.Body.String())
	}
	expect(t, "mốc lạ", a.do(http.MethodPost, p+"/checkpoints/Z/evaluate", "chay@elimaz.test", "k2", ""), http.StatusBadRequest, "")
}

func TestLaunchRunsAPI_DecisionAndOpenSales(t *testing.T) {
	t.Parallel()
	a := newLaunchAPI(t)
	p, _ := a.create()
	expect(t, "mở bán người không có quyền decide", a.do(http.MethodPost, p+"/open-sales", "chay@elimaz.test", "o0", ""), http.StatusForbidden, "forbidden")
	expect(t, "mở bán người khác quyết", a.do(http.MethodPost, p+"/open-sales", "khac@elimaz.test", "o1", ""), http.StatusForbidden, "not_decider")
	expect(t, "mở bán khi lượt chưa chạy", a.do(http.MethodPost, p+"/open-sales", "quyet@elimaz.test", "o2", ""), http.StatusConflict, "step_out_of_order")
	expect(t, "quyết bởi người khác", a.do(http.MethodPost, p+"/decision", "khac@elimaz.test", "d0", `{"decision":"stop","reason":"x"}`), http.StatusForbidden, "not_decider")
	expect(t, "stop thiếu lý do", a.do(http.MethodPost, p+"/decision", "quyet@elimaz.test", "d1", `{"decision":"stop"}`), http.StatusBadRequest, "bad_params")
	if r := a.do(http.MethodPost, p+"/decision", "quyet@elimaz.test", "d2", `{"decision":"go"}`); r.Code != http.StatusOK || decodeJSON(t, r)["status"] != "planned" {
		t.Errorf("go: %d %s", r.Code, r.Body.String())
	}
	stop := a.do(http.MethodPost, p+"/decision", "quyet@elimaz.test", "d3", `{"decision":"stop","reason":"thiếu hàng"}`)
	if got := decodeJSON(t, stop); stop.Code != http.StatusOK || got["status"] != "stopped" || got["stopReason"] != "thiếu hàng" {
		t.Fatalf("stop: %d %s", stop.Code, stop.Body.String())
	}
	expect(t, "mở bán sau stop", a.do(http.MethodPost, p+"/open-sales", "quyet@elimaz.test", "o3", ""), http.StatusConflict, "run_closed")
	expect(t, "bắt đầu bước sau stop", a.do(http.MethodPost, p+"/steps/1/start", "chay@elimaz.test", "s5", ""), http.StatusConflict, "run_closed")
	// lỗi nghiệp vụ không lưu vào khóa chống trùng: khóa o2 từng bị từ chối nay cho kết quả mới (lượt đã đóng).
	expect(t, "gửi lại khóa lỗi", a.do(http.MethodPost, p+"/open-sales", "quyet@elimaz.test", "o2", ""), http.StatusConflict, "run_closed")

	id := strings.TrimPrefix(p, launchBase+"/")
	n := a.staff.CountIn(t, a.tenant, `SELECT count(*) FROM identity.audit_logs WHERE entity_type = 'launch_run' AND entity_id = $1
		AND action IN ('reporting.launch.create', 'reporting.launch.decision')`, id)
	if n != 3 { // tạo, go, stop; từ chối không để lại audit
		t.Errorf("dòng audit = %d, mong 3", n)
	}
}
