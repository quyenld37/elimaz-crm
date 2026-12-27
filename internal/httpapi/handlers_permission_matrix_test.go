package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/logging"
)

const (
	matrixPath    = "/api/v1/identity/permission-matrix"
	rowOrderList  = "don-hang/quan-ly-don-hang/danh-sach-don-dat-hang" // order.read, kèm fulfillment.read
	rowPrintLabel = "don-hang/quan-ly-don-hang/in-nhan-don-hang"       // fulfillment.print
)

func functionPath(role, row string) string {
	return "/api/v1/identity/roles/" + role + "/functions/" + url.PathEscape(row)
}

func ownPath(id uuid.UUID) string { return "/api/v1/identity/staff/" + id.String() + "/permissions" }

func onBody(on bool, version any) string { return fmt.Sprintf(`{"on":%v,"version":%v}`, on, version) }

func tickedBody(version any, rows ...string) string {
	b, _ := json.Marshal(map[string]any{"ticked": append([]string{}, rows...), "version": version}) //nolint:errchkjson // test
	return string(b)
}

// capturedParams là handler ogen giả chỉ ghi lại tham số của setRoleFunction.
type capturedParams struct {
	gen.UnimplementedHandler
	got gen.SetRoleFunctionParams
}

func (c *capturedParams) SetRoleFunction(_ context.Context, _ *gen.SetRoleFunctionRequest, params gen.SetRoleFunctionParams) (gen.SetRoleFunctionRes, error) { //nolint:ireturn // chữ ký do ogen sinh
	c.got = params
	return &gen.PermissionMatrixRole{Ticked: []string{}}, nil
}

// Không cần database: mã dòng có dấu / gửi thành %2F đi qua ServeMux (mẫu của Routes) và router ogen vẫn ra đúng mã.
func TestSetRoleFunction_EscapedRowID(t *testing.T) {
	t.Parallel()
	h := &capturedParams{}
	api, err := gen.NewServer(h)
	if err != nil {
		t.Fatal(err)
	}
	i := slices.IndexFunc(Routes, func(rt Route) bool { return rt.OperationID == "setRoleFunction" })
	mux := http.NewServeMux()
	mux.Handle(Routes[i].Pattern, api)
	req := httptest.NewRequestWithContext(t.Context(), http.MethodPut, functionPath("vendor", rowOrderList), strings.NewReader(onBody(true, 1)))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Idempotency-Key", "k1")
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || h.got.Key != "vendor" || h.got.RowId != rowOrderList {
		t.Fatalf("mã %d (%s), tham số %+v", rec.Code, rec.Body.String(), h.got)
	}
}

// Không cần database: 409 của setRoleFunction kèm bản mới của nhóm, đúng dạng PermissionMatrixRole.
func TestRoleConflictBody(t *testing.T) {
	t.Parallel()
	err := fmt.Errorf("bọc: %w", &identity.RoleConflictError{Current: identity.RoleRow{
		Key: "vendor", Name: "Nhà cung cấp", Version: 7, Permissions: []identity.Permission{"fulfillment.read", "order.read"},
	}})
	body, status, ok := detailedError(err)
	if !ok || status != http.StatusConflict || body.Error != "version_conflict" {
		t.Fatalf("%v %d %+v", ok, status, body)
	}
	const want = `{"key":"vendor","name":"Nhà cung cấp","version":7,"ticked":["` + rowOrderList + `"],"hasColumn":true}`
	if string(body.Role) != want {
		t.Errorf("role = %s, mong %s", body.Role, want)
	}
}

// Không cần database: audit ghi dòng nào bật, tắt; quyền riêng null (theo nhóm) khác [] (không quyền nào).
func TestRowsAudit(t *testing.T) {
	t.Parallel()
	before := staffAudit(identity.StaffRow{User: identity.User{Email: staffK, DisplayName: "Tên K"}})
	after := staffAudit(identity.StaffRow{HasOwn: true, OwnPermissions: []string{}})
	before, after = rowsAudit(before, after, []string{"a", "b"}, []string{"b", "c"})
	raw := make([]string, 0, 2)
	for _, m := range []map[string]any{before, after} {
		b, err := json.Marshal(logging.Redact(m, logging.DefaultDepth))
		if err != nil {
			t.Fatal(err)
		}
		raw = append(raw, string(b))
	}
	if !strings.Contains(raw[0], `"ownPermissions":null`) || !strings.Contains(raw[0], `"rows":["a","b"]`) || strings.Contains(raw[0], "Tên K") ||
		strings.Contains(raw[0], staffK) {
		t.Errorf("trước: %s", raw[0])
	}
	if !strings.Contains(raw[1], `"ownPermissions":[]`) || !strings.Contains(raw[1], `"rowsOff":["a"],"rowsOn":["c"]`) {
		t.Errorf("sau: %s", raw[1])
	}
}

// matrixRole đọc bảng và trả cột của nhóm key.
func (e *staffAPIEnv) matrixRole(key string) map[string]any {
	e.t.Helper()
	m := mustOK(e.t, "getPermissionMatrix", e.do(http.MethodGet, matrixPath, staffA, "", ""), http.StatusOK)
	for _, r := range listOf(e.t, m, "roles") {
		if role, _ := r.(map[string]any); role["key"] == key {
			return role
		}
	}
	e.t.Fatalf("bảng không có nhóm %s", key)
	return nil
}

func TestPermissionMatrixAPI_Get(t *testing.T) {
	t.Parallel()
	e := newStaffAPIEnv(t)
	m := mustOK(t, "getPermissionMatrix", e.do(http.MethodGet, matrixPath, staffA, "", ""), http.StatusOK)
	rows, roles := listOf(t, m, "rows"), listOf(t, m, "roles")
	if len(rows) != len(identity.Functions()) || len(roles) != len(identity.DefaultRoles)-1 {
		t.Fatalf("%d dòng, %d nhóm", len(rows), len(roles))
	}
	first, _ := rows[0].(map[string]any)
	if p, ok := first["parentId"]; !ok || p != nil || first["level"] != float64(1) {
		t.Errorf("dòng đầu: %v", first)
	}
	for i, d := range identity.DefaultRoles[1:] {
		r, _ := roles[i].(map[string]any)
		if r["key"] != d.Key || r["hasColumn"] != identity.HasColumn(d.Key) || len(listOf(t, r, "ticked")) != len(identity.TickedRows(d.Permissions)) {
			t.Errorf("nhóm %d: %v, mong %s", i, r["key"], d.Key)
		}
	}
}

func TestPermissionMatrixAPI_SetFunction(t *testing.T) {
	t.Parallel()
	e := newStaffAPIEnv(t)
	put := func(key, role, row string, on bool, version any) *httptest.ResponseRecorder {
		return e.do(http.MethodPut, functionPath(role, row), staffA, key, onBody(on, version))
	}
	r := mustOK(t, "tích", put("f1", "vendor", rowOrderList, true, 1), http.StatusOK)
	if r["key"] != "vendor" || r["version"] != float64(2) || !slices.Contains(listOf(t, r, "ticked"), any(rowOrderList)) {
		t.Fatalf("thân: %v", r)
	}
	rec := put("f2", "vendor", rowPrintLabel, true, 1)
	expect(t, "version cũ", rec, http.StatusConflict, "") // thân có thêm role nên không qua decodeErr
	body := decodeJSON(t, rec)
	if role, _ := body["role"].(map[string]any); body["error"] != "version_conflict" || role["version"] != float64(2) || !slices.Contains(listOf(t, role, "ticked"), any(rowOrderList)) {
		t.Errorf("409 phải kèm bản mới của nhóm: %s", rec.Body.String())
	}
	locked := slices.IndexFunc(identity.Functions(), func(f identity.FunctionRow) bool { return f.Level == 3 && f.State == identity.FunctionLocked })
	expect(t, "dòng khóa", put("f3", "vendor", identity.Functions()[locked].ID, true, 2), http.StatusUnprocessableEntity, "function_locked")
	expect(t, "dòng tiêu đề", put("f4", "vendor", "don-hang", true, 2), http.StatusUnprocessableEntity, "function_locked")
	expect(t, "dòng lạ", put("f5", "vendor", "khong-co", true, 2), http.StatusBadRequest, "invalid_input")
	expect(t, "nhóm Chủ", put("f6", "owner", rowOrderList, false, 1), http.StatusConflict, "owner_role_locked")
	expect(t, "nhóm không cột", put("f7", "shipper", rowOrderList, true, 1), http.StatusNotFound, "not_found")

	var id uuid.UUID
	var after string
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT r.id, (a.after - 'permissions' - 'rows')::text FROM identity.roles r
			JOIN identity.audit_logs a ON a.entity_id = r.id::text WHERE r.key = 'vendor' AND a.action = 'identity.role.function'`).Scan(&id, &after)
	})
	if e.audits(id) != 1 || !strings.Contains(after, rowOrderList) {
		t.Errorf("mong đúng 1 dòng audit có dòng vừa bật: %d, %s", e.audits(id), after)
	}
	m := mustOK(t, "khởi tạo mặc định", e.do(http.MethodPost, matrixPath+"/reset", staffA, "r1", ""), http.StatusOK)
	if len(listOf(t, m, "roles")) != len(identity.DefaultRoles)-1 {
		t.Errorf("reset phải trả cả bảng: %v", m["roles"])
	}
	if v := e.matrixRole("vendor"); v["version"] != float64(3) || slices.Contains(listOf(t, v, "ticked"), any(rowOrderList)) || e.audits(id) != 2 {
		t.Errorf("sau khởi tạo: %v, %d dòng audit", v, e.audits(id))
	}
}

// Quyền riêng thay hẳn quyền nhóm: người kho chỉ còn "In nhãn đơn hàng" thì listOrders 403; bỏ quyền riêng thì về nhóm.
func TestOwnPermissions_ReplaceRole(t *testing.T) {
	t.Parallel()
	e := newStaffAPIEnv(t)
	k := e.ids[staffK]
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error { // listOrders đọc theo người bán mặc định
		if _, err := catalog.EnsureDefaultSeller(t.Context(), tx, e.tenant); err != nil {
			return fmt.Errorf("tạo người bán mặc định: %w", err)
		}
		return nil
	})
	orders := func() int { return e.do(http.MethodGet, "/api/v1/orders", staffK, "", "").Code }
	if code := orders(); code != http.StatusOK {
		t.Fatalf("K theo nhóm: listOrders %d", code)
	}
	p := mustOK(t, "đọc", e.do(http.MethodGet, ownPath(k), staffA, "", ""), http.StatusOK)
	if own, ok := p["own"]; !ok || own != nil || len(listOf(t, p, "role")) == 0 {
		t.Fatalf("chưa có quyền riêng: %v", p)
	}
	p = mustOK(t, "đặt", e.do(http.MethodPut, ownPath(k), staffA, "o1", tickedBody(p["version"], rowPrintLabel)), http.StatusOK)
	if own := listOf(t, p, "own"); len(own) != 1 || own[0] != rowPrintLabel {
		t.Fatalf("own = %v", own)
	}
	if code := orders(); code != http.StatusForbidden {
		t.Errorf("K chỉ có In nhãn: listOrders %d, mong 403", code)
	}
	p = mustOK(t, "tích rỗng", e.do(http.MethodPut, ownPath(k), staffA, "o2", tickedBody(p["version"])), http.StatusOK)
	if len(listOf(t, p, "own")) != 0 {
		t.Errorf("tích rỗng: own = %v, mong []", p["own"])
	}
	expect(t, "version cũ", e.do(http.MethodDelete, ownPath(k)+"?version=1", staffA, "o3", ""), http.StatusConflict, "version_conflict")
	p = mustOK(t, "bỏ", e.do(http.MethodDelete, fmt.Sprintf("%s?version=%v", ownPath(k), p["version"]), staffA, "o4", ""), http.StatusOK)
	if p["own"] != nil || orders() != http.StatusOK {
		t.Errorf("về theo nhóm: own = %v, listOrders %d", p["own"], orders())
	}
	if n := e.audits(k); n != 3 {
		t.Errorf("%d dòng audit, mong 3", n)
	}
	expect(t, "A đặt cho A", e.do(http.MethodPut, ownPath(e.ids[staffA]), staffA, "o5", tickedBody(1)), http.StatusForbidden, "cannot_modify_self")
	expect(t, "A đặt cho B", e.do(http.MethodPut, ownPath(e.ids[staffB]), staffA, "o6", tickedBody(1)), http.StatusConflict, "owner_role_locked")
	expect(t, "không có người", e.do(http.MethodGet, ownPath(uuid.New()), staffA, "", ""), http.StatusNotFound, "not_found")
}

// Mọi API của bảng tích cần identity.roles.manage; người chỉ có identity.users.manage (M) cũng 403.
func TestPermissionMatrixAPI_Forbidden(t *testing.T) {
	t.Parallel()
	e := newStaffAPIEnv(t)
	k := e.ids[staffK]
	for _, c := range []struct{ method, path, body string }{
		{http.MethodGet, matrixPath, ""},
		{http.MethodPost, matrixPath + "/reset", ""},
		{http.MethodPut, functionPath("vendor", rowOrderList), onBody(true, 1)},
		{http.MethodGet, ownPath(k), ""},
		{http.MethodPut, ownPath(k), tickedBody(1)},
		{http.MethodDelete, ownPath(k) + "?version=1", ""},
		{http.MethodGet, "/api/v1/identity/users/basic", ""},
	} {
		for _, who := range []string{staffK, staffM} {
			expect(t, who+" "+c.method+" "+c.path, e.do(c.method, c.path, who, "p-"+uuid.NewString(), c.body), http.StatusForbidden, "forbidden")
		}
	}
}

// Người chỉ có identity.roles.manage lấy được danh sách rút gọn, không có email; danh sách đầy đủ vẫn 403.
func TestListStaffBasicAPI(t *testing.T) {
	t.Parallel()
	e := newStaffAPIEnv(t)
	const manager = "phan-quyen@elimaz.test"
	id := e.staff.User(t, e.tenant, manager, "active")
	e.staff.Grant(t, e.tenant, id, []string{"identity.roles.manage"}, "all", "")
	other := e.staff.Tenant(t, "B")
	theirs := e.staff.User(t, other, "nv-b@elimaz.test", "active")

	expect(t, "danh sách đầy đủ", e.do(http.MethodGet, "/api/v1/identity/users", manager, "", ""), http.StatusForbidden, "forbidden")
	rec := e.do(http.MethodGet, "/api/v1/identity/users/basic", manager, "", "")
	all := mustOKArray(t, "listStaffBasic", rec)
	if len(all) != 5 || strings.Contains(rec.Body.String(), theirs.String()) {
		t.Fatalf("%d nhân viên, mong 5 của shop A: %s", len(all), rec.Body.String())
	}
	want := []string{"displayName", "hasOwnPermissions", "id", "isOwner", "roleKey", "status"}
	for _, v := range all {
		m, _ := v.(map[string]any)
		keys := make([]string, 0, len(m))
		for key := range m {
			keys = append(keys, key)
		}
		slices.Sort(keys)
		if !slices.Equal(keys, want) {
			t.Fatalf("trường %v, mong %v", keys, want)
		}
		if m["id"] == id.String() && (m["roleKey"] != nil || m["hasOwnPermissions"] != true || m["isOwner"] != false) {
			t.Errorf("dòng người quản lý: %v", m)
		}
	}
}
