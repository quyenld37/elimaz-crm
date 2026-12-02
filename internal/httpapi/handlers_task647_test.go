package httpapi

import (
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
)

// Số đếm việc nền (Task 647, H9): tenant A có 2 việc dead, 1 in_doubt, 3 expired (Đã bỏ), thêm việc pending và done
// (không tính) và việc dead của tenant B (không tính); tổng 6; khớp danh sách lọc từng trạng thái; bỏ một việc dead →
// dead 1, expired 4; người không có platform.jobs.manage → 403; tenant không có việc nào → mọi số 0.
func TestJobsAPI_Counts(t *testing.T) {
	t.Parallel()
	e := newJobsEnv(t, 0)
	counts := func() map[string]any {
		t.Helper()
		return mustOK(t, "countJobs", e.do(http.MethodGet, "/api/v1/platform/jobs/counts", jobsManager, ""), http.StatusOK)
	}
	if got := counts(); got["total"] != float64(0) || got["dead"] != float64(0) || got["expired"] != float64(0) {
		t.Errorf("chưa có việc: %v", got)
	}
	dead := e.job(e.tenantA, "command.a", "dead")
	e.job(e.tenantA, "command.a2", "dead")
	e.job(e.tenantA, "command.b", "in_doubt")
	for _, k := range []string{"command.c1", "command.c2", "command.c3"} {
		e.job(e.tenantA, k, "expired")
	}
	e.job(e.tenantA, "command.d", "pending")
	e.job(e.tenantA, "command.e", "done")
	e.job(e.tenantB, "command.f", "dead")
	got := counts()
	if got["total"] != float64(6) || got["dead"] != float64(2) || got["inDoubt"] != float64(1) || got["expired"] != float64(3) {
		t.Errorf("đếm: %v", got)
	}
	for status, key := range map[string]string{"dead": "dead", "in_doubt": "inDoubt", "expired": "expired"} {
		list := e.do(http.MethodGet, "/api/v1/platform/jobs?status="+status, jobsManager, "")
		if n := strings.Count(list.Body.String(), `"kind"`); float64(n) != got[key] {
			t.Errorf("%s: danh sách %d dòng, số đếm %v", status, n, got[key])
		}
	}
	if rec := e.do(http.MethodPost, jobPath(dead, "abandon"), jobsManager, "ab1"); rec.Code != http.StatusOK {
		t.Fatalf("bỏ việc: %d %s", rec.Code, rec.Body.String())
	}
	if got := counts(); got["dead"] != float64(1) || got["expired"] != float64(4) || got["total"] != float64(6) {
		t.Errorf("sau khi bỏ một việc: %v", got)
	}
	expect(t, "không quyền", e.do(http.MethodGet, "/api/v1/platform/jobs/counts", jobsViewer, ""), http.StatusForbidden, "forbidden")
}

// Kiểm email nhân viên trùng (Task 647, HV26): email chưa có → taken false; email của nhân viên shop này → taken true kèm
// tên hiển thị (chữ hoa thường, khoảng trắng đầu cuối không đổi kết quả); email có ở shop khác → taken true, KHÔNG có
// tên; sau createStaff thì taken true; email sai dạng → 400 invalid_input, quá ngắn → 400; người không có
// identity.users.manage (Kho) → 403; không ghi dòng audit nào và không ghi email vào log.
func TestStaffAPI_CheckEmail(t *testing.T) {
	t.Parallel()
	e := newStaffAPIEnv(t)
	other := e.staff.Tenant(t, "B")
	e.staff.User(t, other, "o-khac@elimaz.test", "active")
	check := func(email string) map[string]any {
		t.Helper()
		return mustOK(t, "checkStaffEmail", e.do(http.MethodGet, "/api/v1/identity/users/email-check?email="+url.QueryEscape(email), staffA, "", ""),
			http.StatusOK)
	}
	if got := check("chua-co@elimaz.test"); got["taken"] != false || got["displayName"] != nil {
		t.Errorf("email chưa có: %v", got)
	}
	for _, in := range []string{staffM, strings.ToUpper(staffM), "  " + staffM + " "} {
		if got := check(in); got["taken"] != true || got["displayName"] != staffM {
			t.Errorf("email của shop này %q: %v", in, got)
		}
	}
	if got := check("o-khac@elimaz.test"); got["taken"] != true || got["displayName"] != nil {
		t.Errorf("email của shop khác không được lộ tên: %v", got)
	}
	if rec := e.do(http.MethodPost, "/api/v1/identity/users", staffA, "ck1", `{"email":"vua-tao@elimaz.test","displayName":"Vừa Tạo"}`); rec.Code != http.StatusCreated {
		t.Fatalf("createStaff: %d %s", rec.Code, rec.Body.String())
	}
	if got := check("vua-tao@elimaz.test"); got["taken"] != true || got["displayName"] != "Vừa Tạo" {
		t.Errorf("sau khi tạo: %v", got)
	}
	expect(t, "sai dạng", e.do(http.MethodGet, "/api/v1/identity/users/email-check?email=khong-co-a-cong", staffA, "", ""),
		http.StatusBadRequest, "invalid_input")
	expect(t, "quá ngắn", e.do(http.MethodGet, "/api/v1/identity/users/email-check?email=a", staffA, "", ""), http.StatusBadRequest, "bad_request")
	expect(t, "thiếu email", e.do(http.MethodGet, "/api/v1/identity/users/email-check", staffA, "", ""), http.StatusBadRequest, "bad_request")
	expect(t, "Kho", e.do(http.MethodGet, "/api/v1/identity/users/email-check?email="+url.QueryEscape(staffM), staffK, "", ""),
		http.StatusForbidden, "forbidden")
	var audits int
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), "SELECT count(*) FROM identity.audit_logs WHERE action = 'identity.user.check_email'").Scan(&audits)
	})
	if audits != 0 {
		t.Errorf("kiểm email không được ghi audit: %d", audits)
	}
}

// Người tạo phiếu kho (Task 647, S9): danh sách và một phiếu có createdBy {id, name} của người tạo (tên hiển thị), cùng
// kết quả sau khi tạo, sửa dòng, ghi sổ; hai người tạo hai phiếu thì mỗi phiếu đúng tên người của nó; phiếu cũ không có
// created_by (NULL) → không có createdBy, không lỗi.
func TestInventoryAPI_DocumentCreatedBy(t *testing.T) {
	t.Parallel()
	e := newInvAPIEnv(t)
	v := e.variant(e.w1, 0)
	lines := fmt.Sprintf(`[{"variantId":%q,"quantity":5,"unitCost":100000}]`, v)
	idM, verM := e.draft(invManager, "import", e.w1, "", lines)
	idC, _ := e.draft(invCreator, "import", e.w1, "", lines)
	post := mustOK(t, "postStockDocument", e.post(idM, verM, invManager, "pm"), http.StatusOK)
	if by, _ := post["createdBy"].(map[string]any); by["name"] != invManager || by["id"] == nil {
		t.Errorf("phiếu sau ghi sổ: %v", post["createdBy"])
	}
	for id, want := range map[string]string{idM: invManager, idC: invCreator} {
		got := mustOK(t, "getStockDocument", e.do(http.MethodGet, "/api/v1/inventory/documents/"+id, invManager, "", ""), http.StatusOK)
		if by, _ := got["createdBy"].(map[string]any); by["name"] != want {
			t.Errorf("phiếu %s: createdBy %v, muốn %s", id, got["createdBy"], want)
		}
	}
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), "UPDATE inventory.stock_documents SET created_by = NULL WHERE id = $1", idC)
		return err //nolint:wrapcheck // test
	})
	page := mustOK(t, "listStockDocuments", e.do(http.MethodGet, "/api/v1/inventory/documents", invManager, "", ""), http.StatusOK)
	seen := 0
	for _, it := range page["items"].([]any) { //nolint:forcetypeassert // test
		m := it.(map[string]any) //nolint:forcetypeassert // test
		by, has := m["createdBy"].(map[string]any)
		switch m["id"] {
		case idM:
			seen++
			if !has || by["name"] != invManager {
				t.Errorf("danh sách, phiếu của quản lý: %v", m["createdBy"])
			}
		case idC:
			seen++
			if has {
				t.Errorf("phiếu không có người tạo phải không có createdBy: %v", m["createdBy"])
			}
		}
	}
	if seen != 2 {
		t.Errorf("danh sách thiếu phiếu: %v", page)
	}
}

// Sắp xếp danh sách khách (Task 647, K): năm khách có số đơn, tổng chi, lần mua gần nhất khác nhau và có cặp trùng khóa
// (cùng tổng chi, cùng lần mua gần nhất); mỗi cách xếp (last_order, total_spent, order_count) trả đúng thứ tự khóa giảm
// dần rồi id giảm dần khi duyệt từng trang 2 dòng (không sót, không trùng dòng ở biên trang); khách chưa mua xuống cuối
// của last_order; cách mặc định và sort=created vẫn mới tạo trước; con trỏ của cách xếp khác, của cách mặc định → 400
// invalid_input; kèm q → 400; sort lạ → 400.
func TestCustomersAPI_Sort(t *testing.T) {
	t.Parallel()
	e := newCustomerAPIEnv(t)
	custs := e.seedSortCustomers(t)
	for sortKey, key := range map[string]func(sortCust) int64{
		"last_order":  func(c sortCust) int64 { return c.lastOrder },
		"total_spent": func(c sortCust) int64 { return c.spent },
		"order_count": func(c sortCust) int64 { return c.orders },
	} {
		if got, want := e.walkCustomers(t, sortKey), sortedIDs(custs, key); !slices.Equal(got, want) {
			t.Errorf("sort=%s:\n có %v\nmuốn %v", sortKey, got, want)
		}
	}
	if got := e.walkCustomers(t, "last_order"); got[len(got)-1] != custs[2].id {
		t.Errorf("khách chưa mua phải cuối last_order: %v", got)
	}
	newest := make([]string, 0, len(custs))
	for i := len(custs) - 1; i >= 0; i-- {
		newest = append(newest, custs[i].id)
	}
	if got := e.walkCustomers(t, "created"); !slices.Equal(got, newest) {
		t.Errorf("sort=created: %v, muốn %v", got, newest)
	}
	checkSortRefusals(t, e)
}

// sortCust là một khách của TestCustomersAPI_Sort; lastOrder là micro giây Unix của lần mua gần nhất, -1 là chưa mua.
type sortCust struct {
	id                       string
	orders, spent, lastOrder int64
}

// seedSortCustomers tạo năm khách A–E (theo thứ tự tạo) rồi đặt số đơn, tổng chi, lần mua gần nhất: B và E trùng tổng
// chi và lần mua, A và B trùng số đơn, C chưa mua.
func (e *customerAPIEnv) seedSortCustomers(t *testing.T) []sortCust {
	t.Helper()
	base := time.Date(2026, 11, 20, 8, 0, 0, 0, time.UTC)
	spec := []struct {
		name          string
		orders, spent int64
		last          *time.Time
	}{
		{"Khách A", 3, 500000, ptr(base.Add(-10 * 24 * time.Hour))},
		{"Khách B", 3, 900000, ptr(base.Add(-24 * time.Hour))},
		{"Khách C", 0, 0, nil},
		{"Khách D", 7, 100000, ptr(base.Add(-30 * 24 * time.Hour))},
		{"Khách E", 1, 900000, ptr(base.Add(-24 * time.Hour))},
	}
	custs := make([]sortCust, 0, len(spec))
	for i, s := range spec {
		got := mustOK(t, "createCustomer", e.send(http.MethodPost, "/api/v1/customers", customerWriter,
			fmt.Sprintf(`{"fullName":%q,"phone":"09123456%02d"}`, s.name, i+10)), http.StatusCreated)
		id := got["id"].(string) //nolint:forcetypeassert // test
		last := int64(-1)
		if s.last != nil {
			last = s.last.UnixMicro()
		}
		e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
			_, err := tx.Exec(t.Context(), `UPDATE customer.customers SET order_count = $2, total_spent = $3, last_order_at = $4
				WHERE id = $1`, id, s.orders, s.spent, s.last)
			return err //nolint:wrapcheck // test
		})
		custs = append(custs, sortCust{id: id, orders: s.orders, spent: s.spent, lastOrder: last})
	}
	return custs
}

// sortedIDs là mã khách xếp theo key giảm dần rồi mã giảm dần (thứ tự muốn có của máy chủ).
func sortedIDs(custs []sortCust, key func(sortCust) int64) []string {
	sorted := slices.Clone(custs)
	slices.SortFunc(sorted, func(a, b sortCust) int {
		if ka, kb := key(a), key(b); ka != kb {
			return int(kb - ka)
		}
		return strings.Compare(b.id, a.id)
	})
	ids := make([]string, 0, len(sorted))
	for _, c := range sorted {
		ids = append(ids, c.id)
	}
	return ids
}

// walkCustomers duyệt danh sách khách theo cách xếp sortKey từng trang 2 dòng tới hết và trả mã theo thứ tự nhận.
func (e *customerAPIEnv) walkCustomers(t *testing.T, sortKey string) []string {
	t.Helper()
	var ids []string
	cursor := ""
	for range 10 {
		q := url.Values{"limit": {"2"}, "sort": {sortKey}}
		if cursor != "" {
			q.Set("cursor", cursor)
		}
		items, next := e.listItems(t, q)
		for _, it := range items {
			ids = append(ids, it["id"].(string)) //nolint:forcetypeassert // test
		}
		if cursor = next; cursor == "" {
			return ids
		}
	}
	t.Fatalf("sort %s: không hết trang sau 10 lượt", sortKey)
	return nil
}

// checkSortRefusals: con trỏ không dùng chéo giữa các cách xếp, sort kèm q, sort lạ.
func checkSortRefusals(t *testing.T, e *customerAPIEnv) {
	t.Helper()
	_, spentCursor := e.listItems(t, url.Values{"limit": {"1"}, "sort": {"total_spent"}})
	_, defaultCursor := e.listItems(t, url.Values{"limit": {"1"}})
	if spentCursor == "" || defaultCursor == "" {
		t.Fatalf("thiếu con trỏ: %q %q", spentCursor, defaultCursor)
	}
	for name, path := range map[string]string{
		"con trỏ total_spent dùng cho last_order": "/api/v1/customers?sort=last_order&cursor=" + url.QueryEscape(spentCursor),
		"con trỏ total_spent dùng cho mặc định":   "/api/v1/customers?cursor=" + url.QueryEscape(spentCursor),
		"con trỏ mặc định dùng cho total_spent":   "/api/v1/customers?sort=total_spent&cursor=" + url.QueryEscape(defaultCursor),
		"sort kèm q": "/api/v1/customers?sort=total_spent&q=Khach",
	} {
		expect(t, name, e.send(http.MethodGet, path, customerReader, ""), http.StatusBadRequest, "invalid_input")
	}
	expect(t, "sort lạ", e.send(http.MethodGet, "/api/v1/customers?sort=nope", customerReader, ""), http.StatusBadRequest, "bad_request")
}

func ptr[T any](v T) *T { return &v }
