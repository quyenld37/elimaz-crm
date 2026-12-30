package httpapi

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/adapters/cfaccess/cfaccesstest"
	"elimaz.com.vn/crm/internal/platform/config"
	"elimaz.com.vn/crm/internal/testkit"
)

const (
	posShiftsPath = "/api/v1/pos/shifts"
	posKeeper     = "ketca@elimaz.test"   // pos.shift
	posSeller     = "banhang@elimaz.test" // pos.sell
	posStranger   = "kho@elimaz.test"     // không quyền nào của quầy
	posSecret     = "Mua túi cho chị Hồng"
)

type posAPIEnv struct {
	t      *testing.T
	staff  *testkit.Staff
	keys   *cfaccesstest.AccessKeys
	srv    http.Handler
	tenant uuid.UUID
	logs   fmt.Stringer
}

func newPosAPIEnv(t *testing.T) *posAPIEnv {
	t.Helper()
	e := &posAPIEnv{t: t, staff: testkit.OpenStaff(t), keys: cfaccesstest.AccessKeyServer(t)}
	e.tenant = e.staff.Tenant(t, "A")
	for email, perm := range map[string]string{posKeeper: "pos.shift", posSeller: "pos.sell", posStranger: "order.read"} {
		e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, email, "active"), []string{perm}, "all", "")
	}
	logger, logs := testkit.CaptureLog(t)
	e.logs = logs
	authE := &authEnv{t: t, keys: e.keys}
	e.srv = NewServer(Deps{
		Config: config.Config{ConsoleOrigins: []string{testOrigin}}, DB: e.staff.App, Logger: logger, Access: authE.verifier(),
	})
	return e
}

func (e *posAPIEnv) get(path, email string) *httptest.ResponseRecorder {
	return serveAs(e.srv, e.keys, http.MethodGet, path, email, "", "")
}

// post gửi lệnh ghi; key rỗng là khóa chống trùng mới.
func (e *posAPIEnv) post(path, email, key, body string) *httptest.ResponseRecorder {
	if key == "" {
		key = "quay-" + uuid.NewString()
	}
	return serveAs(e.srv, e.keys, http.MethodPost, path, email, key, body)
}

func (e *posAPIEnv) open() string {
	e.t.Helper()
	s := mustOK(e.t, "mở ca", e.post(posShiftsPath, posKeeper, "", `{"openingCash":500000}`), http.StatusCreated)
	id, _ := s["id"].(string)
	if id == "" || s["openingCash"] != 500_000.0 || s["openedByName"] != posKeeper || s["openedAt"] == nil {
		e.t.Fatalf("ca vừa mở: %v", s)
	}
	return id
}

// Thiếu pos.shift → 403 ở mọi đường của sổ ca; riêng ca đang mở xem được với pos.sell hoặc pos.shift.
func TestPosShifts_Permissions(t *testing.T) {
	t.Parallel()
	e := newPosAPIEnv(t)
	one := posShiftsPath + "/" + e.open()
	for _, who := range []string{posSeller, posStranger} {
		expect(t, who+" lịch sử", e.get(posShiftsPath, who), http.StatusForbidden, "forbidden")
		expect(t, who+" số của ca", e.get(one, who), http.StatusForbidden, "forbidden")
		expect(t, who+" mở ca", e.post(posShiftsPath, who, "", `{"openingCash":0}`), http.StatusForbidden, "forbidden")
		expect(t, who+" chi phí", e.post(one+"/expenses", who, "", `{"amount":1,"reason":"x"}`), http.StatusForbidden, "forbidden")
		expect(t, who+" kết ca", e.post(one+"/close", who, "", `{"countedCash":500000,"expectedCash":500000}`), http.StatusForbidden, "forbidden")
	}
	expect(t, "ca đang mở, không quyền", e.get(posShiftsPath+"/current", posStranger), http.StatusForbidden, "forbidden")
	for _, who := range []string{posSeller, posKeeper} {
		if s := mapOf(mustOK(t, who, e.get(posShiftsPath+"/current", who), http.StatusOK)["shift"]); one != posShiftsPath+"/"+fmt.Sprint(s["id"]) {
			t.Errorf("%s: ca đang mở %v", who, s)
		}
	}
}

// Trọn một ca: chưa mở thì shift null; mở lần hai 409; chi phí; số của ca; kết với số cũ 409, lệch thiếu ghi chú 422, kết
// được 201; danh sách và tổng. Lý do chi phí, ghi chú kết ca không vào log, audit.
func TestPosShifts_Flow(t *testing.T) {
	t.Parallel()
	e := newPosAPIEnv(t)
	cur := mustOK(t, "chưa mở ca", e.get(posShiftsPath+"/current", posSeller), http.StatusOK)
	if s, ok := cur["shift"]; !ok || s != nil {
		t.Errorf("chưa mở ca: %v", cur)
	}
	empty := mustOK(t, "chưa kết ca nào", e.get(posShiftsPath, posKeeper), http.StatusOK)
	if items, ok := empty["items"].([]any); !ok || len(items) != 0 || mapOf(empty["summary"])["shiftCount"] != 0.0 {
		t.Errorf("chưa kết ca nào: %v", empty)
	}
	one := posShiftsPath + "/" + e.open()
	expect(t, "mở lần hai", e.post(posShiftsPath, posKeeper, "", `{"openingCash":0}`), http.StatusConflict, "shift_already_open")

	x := mustOK(t, "chi phí", e.post(one+"/expenses", posKeeper, "", `{"amount":30000,"reason":"`+posSecret+`"}`), http.StatusCreated)
	if x["amount"] != 30_000.0 || x["reason"] != posSecret || x["byName"] != posKeeper || x["id"] == nil || x["at"] == nil {
		t.Errorf("chi phí: %v", x)
	}
	expect(t, "lý do trống", e.post(one+"/expenses", posKeeper, "", `{"amount":1,"reason":"  "}`), http.StatusUnprocessableEntity, "invalid_input")
	sum := mustOK(t, "số của ca", e.get(one, posKeeper), http.StatusOK)
	if xs, _ := sum["expenses"].([]any); len(xs) != 1 || mapOf(sum["totals"])["expenses"] != 30_000.0 || mapOf(sum["shift"])["openingCash"] != 500_000.0 {
		t.Errorf("số của ca: %v", sum)
	}

	expect(t, "số cũ", e.post(one+"/close", posKeeper, "", `{"countedCash":500000,"expectedCash":500000}`), http.StatusConflict, "shift_changed")
	expect(t, "lệch thiếu ghi chú", e.post(one+"/close", posKeeper, "", `{"countedCash":460000,"expectedCash":470000}`),
		http.StatusUnprocessableEntity, "note_required")
	c := mustOK(t, "kết ca", e.post(one+"/close", posKeeper, "", `{"countedCash":460000,"expectedCash":470000,"note":"`+posSecret+`"}`), http.StatusCreated)
	if c["countedCash"] != 460_000.0 || c["note"] != posSecret || c["cashierName"] != posKeeper || c["closedAt"] == nil ||
		mapOf(c["totals"])["expenses"] != 30_000.0 {
		t.Errorf("ca vừa kết: %v", c)
	}
	expect(t, "chi phí vào ca đã kết", e.post(one+"/expenses", posKeeper, "", `{"amount":1,"reason":"x"}`), http.StatusConflict, "shift_closed")
	expect(t, "số của ca đã kết", e.get(one, posKeeper), http.StatusNotFound, "not_found")

	page := mustOK(t, "lịch sử", e.get(posShiftsPath+"?limit=1", posKeeper), http.StatusOK)
	if items, _ := page["items"].([]any); len(items) != 1 || mapOf(items[0])["id"] != c["id"] || page["nextCursor"] != nil {
		t.Errorf("lịch sử: %v", page)
	}
	if s := mapOf(page["summary"]); s["shiftCount"] != 1.0 || s["variance"] != -10_000.0 || s["expenses"] != 30_000.0 {
		t.Errorf("tổng: %v", s)
	}
	old := mustOK(t, "ngày khác", e.get(posShiftsPath+"?from=2020-01-01&to=2020-01-31", posKeeper), http.StatusOK)
	if items, _ := old["items"].([]any); len(items) != 0 {
		t.Errorf("lọc ngày khác: %v", old)
	}
	expect(t, "con trỏ hỏng", e.get(posShiftsPath+"?cursor=xyz", posKeeper), http.StatusBadRequest, "invalid_input")

	if n := e.staff.CountIn(t, e.tenant, "SELECT count(*) FROM identity.audit_logs WHERE action LIKE 'pos.shift.%'"); n != 3 {
		t.Errorf("%d dòng audit, muốn 3 (mở, chi phí, kết)", n)
	}
	if n := e.staff.CountIn(t, e.tenant, "SELECT count(*) FROM identity.audit_logs a WHERE a::text LIKE '%' || $1 || '%'", posSecret); n != 0 {
		t.Error("chữ tự do của nhân viên lọt vào audit")
	}
	if strings.Contains(e.logs.String(), posSecret) {
		t.Error("chữ tự do của nhân viên lọt vào log")
	}
}

// Gửi lại cùng khóa chống trùng (mất mạng lúc bấm Kết ca) → đúng câu trả lời cũ, một lần kết; khóa mới → 409 shift_closed.
func TestClose_Replay(t *testing.T) {
	t.Parallel()
	e := newPosAPIEnv(t)
	path := posShiftsPath + "/" + e.open() + "/close"
	const body = `{"countedCash":500000,"expectedCash":500000}`
	first := e.post(path, posKeeper, "ket-ca-1", body)
	mustOK(t, "kết ca", first, http.StatusCreated)
	again := e.post(path, posKeeper, "ket-ca-1", body)
	mustOK(t, "gửi lại", again, http.StatusCreated)
	if first.Body.String() != again.Body.String() {
		t.Errorf("gửi lại ra %s, mong %s", again.Body, first.Body)
	}
	expect(t, "khóa mới", e.post(path, posKeeper, "ket-ca-2", body), http.StatusConflict, "shift_closed")
	if n := e.staff.CountIn(t, e.tenant, "SELECT count(*) FROM identity.audit_logs WHERE action = 'pos.shift.close'"); n != 1 {
		t.Errorf("%d lần kết ca trong audit, muốn 1", n)
	}
}
