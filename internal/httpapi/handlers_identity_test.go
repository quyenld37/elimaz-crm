package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/adapters/cfaccess/cfaccesstest"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/testkit"
)

// staffAPIEnv: máy chủ thật trên database thật; tenant có nhóm mẫu, Chủ A, Chủ B, Giám đốc M (có thêm
// identity.users.manage) và Nhân viên kho K (kho w1).
type staffAPIEnv struct {
	t      *testing.T
	staff  *testkit.Staff
	keys   *cfaccesstest.AccessKeys
	srv    http.Handler
	tenant uuid.UUID
	ids    map[string]uuid.UUID
	w1, w2 uuid.UUID
}

const (
	staffA = "a@elimaz.test"
	staffB = "b@elimaz.test"
	staffM = "m@elimaz.test"
	staffK = "k@elimaz.test"
)

func newStaffAPIEnv(t *testing.T) *staffAPIEnv {
	t.Helper()
	e := &staffAPIEnv{t: t, staff: testkit.OpenStaff(t), keys: cfaccesstest.AccessKeyServer(t), ids: map[string]uuid.UUID{}, w1: uuid.New(), w2: uuid.New()}
	e.tenant = e.staff.Tenant(t, "A")
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error { return identity.EnsureDefaultRoles(t.Context(), tx, e.tenant) })
	for email, role := range map[string]string{staffA: "owner", staffB: "owner", staffM: "director", staffK: "stock_staff"} {
		e.ids[email] = e.staff.User(t, e.tenant, email, "active")
		var warehouses []uuid.UUID
		if email == staffK {
			warehouses = []uuid.UUID{e.w1}
		}
		assignRole(t, e.staff, e.tenant, e.ids[email], role, warehouses...)
	}
	e.staff.Grant(t, e.tenant, e.ids[staffM], []string{"identity.users.manage"}, "all", "")
	e.srv = testServer(t, e.staff, e.keys, 0)
	return e
}

func (e *staffAPIEnv) do(method, path, email, key, body string) *httptest.ResponseRecorder {
	e.t.Helper()
	return serveAs(e.srv, e.keys, method, path, email, key, body)
}

func (e *staffAPIEnv) member(id uuid.UUID) map[string]any {
	e.t.Helper()
	rec := e.do(http.MethodGet, "/api/v1/identity/users", staffA, "", "")
	if rec.Code != http.StatusOK {
		e.t.Fatalf("listStaff: %d %s", rec.Code, rec.Body.String())
	}
	var all []map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &all); err != nil {
		e.t.Fatal(err)
	}
	for _, m := range all {
		if m["id"] == id.String() {
			return m
		}
	}
	e.t.Fatalf("không thấy %s trong listStaff", id)
	return nil
}

func (e *staffAPIEnv) version(id uuid.UUID) int64 {
	return int64(e.member(id)["version"].(float64)) //nolint:forcetypeassert // test
}

func accessBody(version int64, roleKey string, warehouses ...uuid.UUID) string {
	b, _ := json.Marshal(map[string]any{"version": version, "roleKey": roleKey, "warehouseIds": warehouses}) //nolint:errchkjson // test
	return string(b)
}

// grantsBody là thân của replaceStaffGrants (dạng cũ); mỗi gán viết "<nhóm>@<phạm vi>[:<đích>]".
func grantsBody(version int64, grants ...string) string {
	parts := make([]string, 0, len(grants))
	for _, g := range grants {
		role, scope, _ := strings.Cut(g, "@")
		typ, id, _ := strings.Cut(scope, ":")
		parts = append(parts, fmt.Sprintf(`{"roleKey":%q,"scopeType":%q,"scopeId":%q}`, role, typ, id))
	}
	return fmt.Sprintf(`{"version":%d,"grants":[%s]}`, version, strings.Join(parts, ","))
}

func accessPath(id uuid.UUID) string { return "/api/v1/identity/staff/" + id.String() + "/access" }

func (e *staffAPIEnv) audits(entity uuid.UUID) int {
	e.t.Helper()
	var n int
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(context.Background(), "SELECT count(*) FROM identity.audit_logs WHERE entity_id = $1", entity.String()).Scan(&n)
	})
	return n
}

func usersPath(id uuid.UUID, action string) string {
	return "/api/v1/identity/users/" + id.String() + "/" + action
}

func TestStaffAPI_SetAccess(t *testing.T) {
	t.Parallel()
	e := newStaffAPIEnv(t)
	k := e.ids[staffK]
	v := e.version(k)
	put := func(who, key string, id uuid.UUID, body string) *httptest.ResponseRecorder {
		return e.do(http.MethodPut, accessPath(id), who, key, body)
	}
	expect(t, "M xếp K vào nhóm có quyền M thiếu", put(staffM, "g1", k, accessBody(v, "controller")), http.StatusForbidden, "grant_exceeds_actor")
	m := mustOK(t, "M xếp K vào Bán hàng ở hai kho", put(staffM, "g2", k, accessBody(v, "sales", e.w1, e.w2)), http.StatusOK)
	if m["version"] != float64(v+1) || m["roleKey"] != "sales" || m["isOwner"] != false || m["hasOwnPermissions"] != false ||
		len(listOf(t, m, "warehouseIds")) != 2 || len(listOf(t, m, "grants")) != 2 {
		t.Fatalf("thân sau khi xếp: %v", m)
	}
	m = mustOK(t, "A bỏ giới hạn kho của K", put(staffA, "g3", k, accessBody(v+1, "sales")), http.StatusOK)
	if wh, ok := m["warehouseIds"]; !ok || wh != nil {
		t.Fatalf("toàn shop: warehouseIds = %v (có %v), mong null", wh, ok)
	}
	expect(t, "version cũ", put(staffA, "g4", k, accessBody(v, "sales")), http.StatusConflict, "version_conflict")
	expect(t, "nhóm lạ", put(staffA, "g5", k, accessBody(v+2, "khong-co")), http.StatusBadRequest, "invalid_input")
	expect(t, "danh sách kho rỗng", put(staffA, "g6", k, fmt.Sprintf(`{"version":%d,"roleKey":"sales","warehouseIds":[]}`, v+2)),
		http.StatusBadRequest, "")
	expect(t, "không có", put(staffA, "g7", uuid.New(), accessBody(1, "sales")), http.StatusNotFound, "not_found")
	expect(t, "A sửa A", put(staffA, "g8", e.ids[staffA], accessBody(1, "sales")), http.StatusForbidden, "cannot_modify_self")
	expect(t, "gán nhóm Chủ", put(staffA, "g9", k, accessBody(v+2, "owner")), http.StatusConflict, "owner_role_locked")
	expect(t, "đổi nhóm của chủ", put(staffA, "g10", e.ids[staffB], accessBody(1, "sales")), http.StatusConflict, "owner_role_locked")
	expect(t, "K không có quyền", put(staffK, "g11", e.ids[staffM], accessBody(1, "sales")), http.StatusForbidden, "forbidden")
	if n := e.audits(k); n != 2 {
		t.Fatalf("mong 2 dòng audit cho K (chỉ lần thành công), có %d", n)
	}
}

// replaceStaffGrants (dạng cũ, màn cũ còn gọi) là cách gọi khác của setStaffAccess: nhận đúng một nhóm, toàn shop hay theo
// kho; hai nhóm, theo Page, không gán nào → 400.
func TestStaffAPI_ReplaceGrants(t *testing.T) {
	t.Parallel()
	e := newStaffAPIEnv(t)
	k := e.ids[staffK]
	v := e.version(k)
	w1, w2 := "@warehouse:"+e.w1.String(), "@warehouse:"+e.w2.String()
	put := func(key string, body string) *httptest.ResponseRecorder {
		return e.do(http.MethodPut, usersPath(k, "grants"), staffA, key, body)
	}
	for i, bad := range [][]string{{}, {"sales@all", "vendor@all"}, {"sales" + w1, "vendor" + w1}, {"sales@page:p1"}, {"sales@warehouse:w1"}} {
		expect(t, fmt.Sprint(bad), put(fmt.Sprintf("b%d", i), grantsBody(v, bad...)), http.StatusBadRequest, "invalid_input")
	}
	m := mustOK(t, "hai kho", put("g1", grantsBody(v, "sales"+w1, "sales"+w2)), http.StatusOK)
	if m["roleKey"] != "sales" || len(listOf(t, m, "warehouseIds")) != 2 {
		t.Fatalf("sau khi gán: %v", m)
	}
	if m = mustOK(t, "toàn shop", put("g2", grantsBody(v+1, "cashier@all")), http.StatusOK); m["roleKey"] != "cashier" || m["warehouseIds"] != nil {
		t.Fatalf("sau khi gán toàn shop: %v", m)
	}
}

// 50 yêu cầu song song cùng Idempotency-Key → một lần ghi, một dòng audit; mỗi câu trả lời 200 hoặc 409
// request_in_progress.
func TestStaffAPI_SetAccessIdempotent(t *testing.T) {
	t.Parallel()
	e := newStaffAPIEnv(t)
	k := e.ids[staffK]
	body := accessBody(e.version(k), "sales")
	recs := make([]*httptest.ResponseRecorder, 50)
	var wg sync.WaitGroup
	for i := range recs {
		wg.Go(func() { recs[i] = e.do(http.MethodPut, accessPath(k), staffA, "same-key", body) })
	}
	wg.Wait()
	ok := 0
	for _, rec := range recs {
		switch rec.Code {
		case http.StatusOK:
			ok++
		case http.StatusConflict:
			expect(t, "song song", rec, http.StatusConflict, "request_in_progress")
		default:
			t.Errorf("mã lạ %d %s", rec.Code, rec.Body.String())
		}
	}
	if ok == 0 || e.audits(k) != 1 {
		t.Fatalf("%d câu 200, %d dòng audit; mong ≥ 1 và đúng 1", ok, e.audits(k))
	}
}

func TestStaffAPI_LockAndCreate(t *testing.T) {
	t.Parallel()
	e := newStaffAPIEnv(t)
	a, b := e.ids[staffA], e.ids[staffB]
	expect(t, "A khóa A", e.do(http.MethodPost, usersPath(a, "lock"), staffA, "l1", "{}"), http.StatusForbidden, "cannot_modify_self")
	expect(t, "M khóa A", e.do(http.MethodPost, usersPath(a, "lock"), staffM, "l2", "{}"), http.StatusConflict, "owner_role_locked")
	expect(t, "A khóa B", e.do(http.MethodPost, usersPath(b, "lock"), staffA, "l3", "{}"), http.StatusConflict, "owner_role_locked")
	if n := e.audits(b); n != 0 {
		t.Fatalf("khóa chủ bị từ chối mà có %d dòng audit", n)
	}
	k := e.ids[staffK]
	rec := e.do(http.MethodPost, usersPath(k, "lock"), staffA, "l5", "{}")
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"status":"locked"`) {
		t.Fatalf("A khóa K: %d %s", rec.Code, rec.Body.String())
	}
	expect(t, "K đã bị khóa", e.do(http.MethodGet, "/api/v1/me", staffK, "", ""), http.StatusForbidden, "forbidden")
	// Tài khoản chủ bị khóa từ trước: Chủ khác mở được.
	e.staff.SetStatus(t, e.tenant, b, "locked")
	expect(t, "B đã bị khóa", e.do(http.MethodGet, "/api/v1/identity/users", staffB, "", ""), http.StatusForbidden, "forbidden")
	if rec := e.do(http.MethodPost, usersPath(b, "unlock"), staffA, "l4", "{}"); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"status":"active"`) {
		t.Fatalf("A mở B: %d %s", rec.Code, rec.Body.String())
	}

	// Tạo nhân viên: 201; email đã có tuyến ở tenant khác → 409 email_taken.
	other := e.staff.Tenant(t, "B")
	e.staff.User(t, other, "taken@elimaz.test", "active")
	rec = e.do(http.MethodPost, "/api/v1/identity/users", staffA, "c1", `{"email":"Moi@Elimaz.test","displayName":"Mới"}`)
	if rec.Code != http.StatusCreated || !strings.Contains(rec.Body.String(), `"email":"moi@elimaz.test"`) ||
		!strings.Contains(rec.Body.String(), `"grants":[]`) {
		t.Fatalf("createStaff: %d %s", rec.Code, rec.Body.String())
	}
	expect(t, "email trùng", e.do(http.MethodPost, "/api/v1/identity/users", staffA, "c2", `{"email":"taken@elimaz.test","displayName":"x"}`),
		http.StatusConflict, "email_taken")
	expect(t, "email sai", e.do(http.MethodPost, "/api/v1/identity/users", staffA, "c3", `{"email":"x","displayName":"x"}`),
		http.StatusBadRequest, "")
	// Nhân viên mới chưa có grant: /me 200 với grants [] (Task 315: chỉ cần đăng nhập), mọi route khác 403 (PQ03).
	if rec := e.do(http.MethodGet, "/api/v1/me", "moi@elimaz.test", "", ""); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"grants":[]`) {
		t.Errorf("nhân viên mới /me: %d %s", rec.Code, rec.Body.String())
	}
	for _, p := range []string{"/api/v1/identity/users", "/api/v1/identity/roles", "/api/v1/platform/jobs"} {
		expect(t, "nhân viên mới "+p, e.do(http.MethodGet, p, "moi@elimaz.test", "", ""), http.StatusForbidden, "forbidden")
	}
}

func TestStaffAPI_Permissions(t *testing.T) {
	t.Parallel()
	e := newStaffAPIEnv(t)
	k := e.ids[staffK]
	// K không có identity.users.manage: mọi operation 403.
	for _, c := range []struct{ method, path, body string }{
		{http.MethodGet, "/api/v1/identity/users", ""},
		{http.MethodGet, "/api/v1/identity/roles", ""},
		{http.MethodPost, "/api/v1/identity/users", `{"email":"z@elimaz.test","displayName":"z"}`},
		{http.MethodPut, usersPath(e.ids[staffM], "grants"), grantsBody(1)},
		{http.MethodPut, accessPath(e.ids[staffM]), accessBody(1, "sales")},
		{http.MethodPost, usersPath(e.ids[staffM], "lock"), "{}"},
		{http.MethodPost, usersPath(e.ids[staffM], "unlock"), "{}"},
	} {
		expect(t, "K "+c.method+" "+c.path, e.do(c.method, c.path, staffK, "p-"+uuid.NewString(), c.body), http.StatusForbidden, "forbidden")
	}
	rec := e.do(http.MethodGet, "/api/v1/identity/roles", staffA, "", "")
	var roles []map[string]any
	// Các nhóm mẫu, cộng vai trò phụ testkit.Grant dựng để cấp identity.users.manage cho M.
	if err := json.Unmarshal(rec.Body.Bytes(), &roles); err != nil || rec.Code != http.StatusOK || len(roles) != len(identity.DefaultRoles)+1 {
		t.Fatalf("listRoles: %d %s", rec.Code, rec.Body.String())
	}
	for i, r := range identity.DefaultRoles {
		if roles[i]["key"] != r.Key || roles[i]["hasColumn"] != (r.Key != "owner" && r.Key != "shipper") || len(roles[i]["permissions"].([]any)) != len(r.Permissions) { //nolint:forcetypeassert // test
			t.Errorf("vai trò %d: %v, mong %s", i, roles[i], r.Key)
		}
	}
	m := e.member(k)
	if m["email"] != staffK || m["status"] != "active" {
		t.Fatalf("listStaff dòng K: %v", m)
	}
}

// Audit của nhân viên tra lại được quyền riêng và Page (khóa quyền, mã), không có email, tên.
func TestStaffAudit(t *testing.T) {
	t.Parallel()
	id := uuid.New()
	for name, c := range map[string]struct {
		warehouses []uuid.UUID
		pages, own []string
		want       string
	}{
		"có giá trị": {
			[]uuid.UUID{id},
			[]string{"p1"},
			[]string{"order.read"},
			`{"ownPermissions":["order.read"],"pages":["p1"],"role":"","status":"active","version":3,"warehouses":["` + id.String() + `"]}`,
		},
		"nil: theo nhóm, toàn shop": {
			nil, nil, nil,
			`{"ownPermissions":null,"pages":null,"role":"","status":"active","version":3,"warehouses":null}`,
		},
		"rỗng: không có gì": {
			[]uuid.UUID{},
			[]string{},
			[]string{},
			`{"ownPermissions":[],"pages":[],"role":"","status":"active","version":3,"warehouses":[]}`,
		},
	} {
		// Qua logging.Redact như RecordAudit: Redact dựng lại slice nil thành [].
		got, err := json.Marshal(logging.Redact(staffAudit(identity.StaffRow{
			User:         identity.User{Email: staffK, DisplayName: "Tên K", Status: "active", Version: 3},
			WarehouseIDs: c.warehouses, PageIDs: c.pages, HasOwn: c.own != nil, OwnPermissions: c.own,
		}), logging.DefaultDepth))
		if err != nil {
			t.Fatal(err)
		}
		if string(got) != c.want {
			t.Errorf("%s: audit = %s, mong %s", name, got, c.want)
		}
	}
}

// Xếp nhóm cho người chuyển từ mô hình cũ: dòng audit giữ quyền riêng và Page vừa mất.
func TestStaffAPI_AccessAuditKeepsOwn(t *testing.T) {
	t.Parallel()
	e := newStaffAPIEnv(t)
	id := e.staff.User(t, e.tenant, "cu@elimaz.test", "active")
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `INSERT INTO identity.staff_access (tenant_id, user_id, page_ids, own_permissions)
			VALUES ($1, $2, '{p1}', '{conversation.read,order.read}')`, e.tenant, id)
		return err //nolint:wrapcheck // test
	})
	mustOK(t, "A xếp nhóm", e.do(http.MethodPut, accessPath(id), staffA, "au1", accessBody(1, "sales")), http.StatusOK)
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs WHERE action = 'identity.user.access' AND entity_id = $1
		AND before->'ownPermissions' = '["conversation.read", "order.read"]' AND before->'pages' = '["p1"]' AND before->>'role' = ''
		AND after->>'role' = 'sales' AND after->>'ownPermissions' IS NULL AND after->>'pages' IS NULL`, id.String()); n != 1 {
		t.Fatalf("%d dòng audit giữ đủ quyền riêng và Page, mong 1", n)
	}
}

// Mã lỗi của các sentinel identity (một chỗ: errors.go), kể cả last_owner (lớp chặn cuối, không gặp khi shop còn Chủ).
func TestStaffErrorCodes(t *testing.T) {
	t.Parallel()
	for err, want := range map[error][2]any{
		identity.ErrSelfModify:        {http.StatusForbidden, "cannot_modify_self"},
		identity.ErrGrantExceedsActor: {http.StatusForbidden, "grant_exceeds_actor"},
		identity.ErrLocked:            {http.StatusForbidden, "forbidden"},
		identity.ErrLastOwner:         {http.StatusConflict, "last_owner"},
		identity.ErrEmailTaken:        {http.StatusConflict, "email_taken"},
		identity.ErrVersionConflict:   {http.StatusConflict, "version_conflict"},
		identity.ErrStaffNotFound:     {http.StatusNotFound, "not_found"},
		identity.ErrInvalidInput:      {http.StatusBadRequest, "invalid_input"},
		identity.ErrOwnerRoleLocked:   {http.StatusConflict, "owner_role_locked"},
		identity.ErrRolesFixed:        {http.StatusUnprocessableEntity, "roles_fixed"},
		identity.ErrRoleArchived:      {http.StatusConflict, "role_archived"},
		identity.ErrRoleNameTaken:     {http.StatusConflict, "role_name_taken"},
		identity.ErrUnknownPermission: {http.StatusUnprocessableEntity, "unknown_permission"},
		identity.ErrRoleNotFound:      {http.StatusNotFound, "not_found"},
	} {
		var buf bytes.Buffer
		rec := httptest.NewRecorder()
		req := httptest.NewRequestWithContext(t.Context(), http.MethodPost, "/x", nil)
		requestID(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			writeHandlerError(unitDeps(&buf), w, r, fmt.Errorf("việc: %w", err))
		})).ServeHTTP(rec, req)
		expect(t, err.Error(), rec, want[0].(int), want[1].(string)) //nolint:forcetypeassert // test
	}
}

// Nhóm quyền (Task M1-56, ADR-50).

func roleBody(version int64, name string, perms ...string) string {
	b, _ := json.Marshal(map[string]any{"version": version, "name": name, "permissions": append([]string{}, perms...)}) //nolint:errchkjson // test
	return string(b)
}

func (e *staffAPIEnv) roleByKey(key string) map[string]any {
	e.t.Helper()
	rec := e.do(http.MethodGet, "/api/v1/identity/roles", staffA, "", "")
	var roles []map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &roles); err != nil || rec.Code != http.StatusOK {
		e.t.Fatalf("listRoles: %d %s", rec.Code, rec.Body.String())
	}
	for _, r := range roles {
		if r["key"] == key {
			return r
		}
	}
	e.t.Fatalf("không có vai trò %s", key)
	return nil
}

func rolePath(id any, action string) string {
	p := fmt.Sprintf("/api/v1/identity/roles/%v", id)
	if action != "" {
		p += "/" + action
	}
	return p
}

// Danh sách nhóm là cố định: tạo, lưu trữ nhóm luôn 422 roles_fixed, không ghi gì. Sửa quyền của nhóm vẫn được.
func TestRolesAPI_FixedAndUpdate(t *testing.T) {
	t.Parallel()
	e := newStaffAPIEnv(t)
	e.staff.Grant(t, e.tenant, e.ids[staffM], []string{"identity.roles.manage"}, "all", "")
	vendor, owner := e.roleByKey("vendor"), e.roleByKey("owner")
	count := func() int {
		return e.staff.CountIn(t, e.tenant, "SELECT count(*) FROM identity.roles WHERE status = 'active'")
	}
	before := count()
	expect(t, "tạo nhóm", e.do(http.MethodPost, "/api/v1/identity/roles", staffA, "r1", `{"name":"Kho phụ","permissions":["catalog.read"]}`),
		http.StatusUnprocessableEntity, "roles_fixed")
	expect(t, "lưu trữ nhóm", e.do(http.MethodPost, rolePath(vendor["id"], "archive"), staffA, "r2", `{"version":1}`),
		http.StatusUnprocessableEntity, "roles_fixed")
	expect(t, "K tạo nhóm", e.do(http.MethodPost, "/api/v1/identity/roles", staffK, "r3", `{"name":"K","permissions":["catalog.read"]}`),
		http.StatusForbidden, "forbidden")
	if n := count(); n != before {
		t.Fatalf("số nhóm %d → %d", before, n)
	}

	put := func(who, key string, id any, body string) *httptest.ResponseRecorder {
		return e.do(http.MethodPut, rolePath(id, ""), who, key, body)
	}
	id := vendor["id"]
	expect(t, "sửa owner", put(staffA, "u1", owner["id"], roleBody(1, "Chủ", "catalog.read")), http.StatusConflict, "owner_role_locked")
	expect(t, "version cũ", put(staffA, "u2", id, roleBody(9, "Nhà cung cấp", "catalog.read")), http.StatusConflict, "version_conflict")
	expect(t, "quyền lạ", put(staffA, "u3", id, roleBody(1, "Nhà cung cấp", "foo.bar")), http.StatusUnprocessableEntity, "unknown_permission")
	expect(t, "trùng tên", put(staffA, "u4", id, roleBody(1, "thủ kho", "catalog.read")), http.StatusConflict, "role_name_taken")
	expect(t, "tên rỗng", put(staffA, "u5", id, roleBody(1, " ", "catalog.read")), http.StatusBadRequest, "")
	expect(t, "M thêm quyền mình thiếu", put(staffM, "u6", id, roleBody(1, "Nhà cung cấp", "catalog.read", "audit.read")),
		http.StatusForbidden, "grant_exceeds_actor")
	expect(t, "không có nhóm", put(staffA, "u7", uuid.New(), roleBody(1, "x", "catalog.read")), http.StatusNotFound, "not_found")
	r := mustOK(t, "M sửa quyền của nhóm", put(staffM, "u8", id, roleBody(1, "Nhà cung cấp", "catalog.read", "order.read")), http.StatusOK)
	if r["version"] != float64(2) || r["customized"] != true || len(listOf(t, r, "permissions")) != 2 || r["holderCount"] != float64(0) {
		t.Fatalf("sau khi sửa: %v", r)
	}
	roleID, _ := uuid.Parse(fmt.Sprint(id))
	if n := e.audits(roleID); n != 1 {
		t.Fatalf("audit của nhóm: %d dòng, mong 1", n)
	}
}

// Danh sách quyền có nhãn; sửa quyền của nhóm có hiệu lực ngay với người ở nhóm đó.
func TestRolesAPI_PermissionsAndEffect(t *testing.T) {
	t.Parallel()
	e := newStaffAPIEnv(t)
	expect(t, "K đọc danh sách quyền", e.do(http.MethodGet, "/api/v1/identity/permissions", staffK, "", ""), http.StatusForbidden, "forbidden")
	rec := e.do(http.MethodGet, "/api/v1/identity/permissions", staffA, "", "")
	var list []map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &list); err != nil || rec.Code != http.StatusOK || len(list) != len(identity.Permissions) {
		t.Fatalf("listPermissions: %d %s", rec.Code, rec.Body.String())
	}
	for i, p := range list {
		if !identity.IsKnown(identity.Permission(p["key"].(string))) || p["label"] == "" || p["group"] == "" || p["scopeType"] == "" { //nolint:forcetypeassert // test
			t.Errorf("quyền %d: %v", i, p)
		}
	}
	const x = "x@elimaz.test"
	xid := e.staff.User(t, e.tenant, x, "active")
	mustOK(t, "xếp X vào Nhà cung cấp", e.do(http.MethodPut, accessPath(xid), staffA, "c1", accessBody(1, "vendor")), http.StatusOK)
	expect(t, "X trước khi nhóm có quyền", e.do(http.MethodGet, "/api/v1/identity/permissions", x, "", ""), http.StatusForbidden, "forbidden")
	mustOK(t, "thêm quyền vào nhóm", e.do(http.MethodPut, rolePath(e.roleByKey("vendor")["id"], ""), staffA, "c2",
		roleBody(1, "Nhà cung cấp", "identity.roles.manage", "catalog.read")), http.StatusOK)
	expect(t, "X đọc danh sách quyền", e.do(http.MethodGet, "/api/v1/identity/permissions", x, "", ""), http.StatusOK, "")
	expect(t, "X liệt kê nhân viên", e.do(http.MethodGet, "/api/v1/identity/users", x, "", ""), http.StatusForbidden, "forbidden")
	// X chỉ có identity.roles.manage vẫn mở được danh sách nhóm của màn Vai trò; đường của màn Nhân viên (listRoles) vẫn đòi
	// identity.users.manage; K thiếu cả hai → 403.
	rec = e.do(http.MethodGet, "/api/v1/identity/roles/manage", x, "", "")
	var roles []map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &roles); err != nil || rec.Code != http.StatusOK {
		t.Fatalf("X liệt kê nhóm để quản lý: %d %s", rec.Code, rec.Body.String())
	}
	if !slices.ContainsFunc(roles, func(r map[string]any) bool { return r["key"] == "vendor" && r["holderCount"] == float64(1) }) ||
		!slices.ContainsFunc(roles, func(r map[string]any) bool { return r["key"] == "owner" }) {
		t.Fatalf("danh sách nhóm thiếu Nhà cung cấp (1 người) hoặc Chủ: %v", roles)
	}
	expect(t, "X liệt kê nhóm của màn Nhân viên", e.do(http.MethodGet, "/api/v1/identity/roles", x, "", ""), http.StatusForbidden, "forbidden")
	expect(t, "K liệt kê nhóm để quản lý", e.do(http.MethodGet, "/api/v1/identity/roles/manage", staffK, "", ""), http.StatusForbidden, "forbidden")
}
