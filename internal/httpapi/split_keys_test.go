package httpapi

import (
	"context"
	"fmt"
	"io/fs"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/migrations"
)

// Tách khóa quyền Đơn hàng, Khách hàng, Báo cáo (PR PQ-1; docs/plan/ky-thuat/phan-quyen-may-chu.md, "Khóa quyền mới").

// splitRoute là một dòng (khóa chính, operationId) của bảng: route tự kiểm khóa đó.
type splitRoute struct {
	key identity.Permission
	op  string
}

func splitRoutes() []splitRoute {
	return append(append(splitStockRoutes(), splitCareRoutes()...), []splitRoute{
		{"order.read", "listOrders"},
		{"order.create", "createOrder"},
		{"order.update", "updateOrder"},
		{"order.note", "addOrderNote"},
		{"order.update", "claimOrder"},
		{"order.confirm", "confirmOrder"},
		{"order.confirm", "reopenOrder"},
		{"order.cancel", "cancelOrder"},
		{"order.cancel", "setOrderPending"},
		{"order.deleted.read", "listDeletedOrders"},
		{"order.return.read", "listReturns"},
		{"order.return.read", "getReturn"},
		{"customer.read", "listCustomers"},
		{"customer.detail", "getCustomer"},
		{"customer.detail", "getCustomerTimeline"},
		{"customer.detail", "listCustomerPurchases"},
		{"customer.detail", "listCustomerPointEntries"},
		{"customer.detail", "getCustomerDeliveryStats"},
		{"customer.detail", "getCustomerBankAccount"},
		{"customer.create", "createCustomer"},
		{"customer.write", "updateCustomer"},
		{"customer.write", "addCustomerIdentity"},
		{"customer.write", "removeCustomerIdentity"},
		{"customer.write", "addCustomerAddress"},
		{"customer.write", "updateCustomerAddress"},
		{"customer.write", "deleteCustomerAddress"},
		{"customer.write", "addCustomerNote"},
		{"customer.write", "addCustomerTag"},
		{"customer.write", "removeCustomerTag"},
		{"customer.write", "setCustomerDoNotContact"},
		{"customer.delete", "deleteCustomer"},
		{"customer.delete", "restoreCustomer"},
		{"customer.delete", "listDeletedCustomers"},
		{"report.revenue.read", "getSalesOverview"},
		{"report.revenue.read", "getSalesDashboard"},
		{"report.revenue.read", "getSalesOrdersReport"},
		{"report.revenue.read", "listSalesOrdersDrilldown"},
		{"report.revenue.read", "getSalesCarriersReport"},
		{"report.revenue.read", "getSalesDiscountsReport"},
		{"report.revenue.read", "getSalesRevenue"},
		{"report.revenue.read", "getSalesLedger"},
		{"report.order_status.read", "getOrderStatusMatrix"},
		{"report.best_sellers.read", "getSalesBestSellers"},
		{"report.best_sellers.read", "listTopSellers"},
		// Dùng chung cho nhiều dòng: route giữ khóa kèm, khóa chính kiểm trong handler (báo cáo nguồn, kênh; lần chạy nền).
		{"report.sales.read", "getOrderSourceFunnel"},
		{"report.sales.read", "getSalesReportFilters"},
		{"report.sales.read", "createSalesReportRun"},
		{"report.sales.read", "listSalesReportRuns"},
		{"report.sales.read", "getSalesReportRun"},
		{"report.sales.read", "getSalesReportRunFile"},
	}...)
}

// splitCareRoutes là phần Yêu cầu của khách, Gọi lại, Chăm sóc khách, Góp ý của bảng (khóa, operationId).
func splitCareRoutes() []splitRoute {
	var out []splitRoute
	for _, g := range []struct {
		key identity.Permission
		ops []string
	}{
		{"order.requests.read", []string{"listOrderRequests", "countOrderRequests", "getOrderRequest"}},
		{"order.requests.manage", []string{"setOrderRequestStatus", "replyOrderRequest"}},
		{"fulfillment.callbacks.work", []string{
			"listCallbackTasks", "assignCallbackTask", "listCallbackTaskCalls", "recordCallbackOutcome",
		}},
		{"fulfillment.cancel", []string{"markShipmentReturnMessaged"}},
		{"customer.care.read", []string{
			"listCareGroups", "listCareHistory", "listCareReasons", "getCareReport", "listCareReportRows", "listCareRules",
			"listCareStaff", "listCareTasks", "countCareTasks", "getCareTask", "listCareWaits", "getCareProfile",
		}},
		{"customer.care.work", []string{
			"recordCareResult", "editCareResult", "createCareTask", "touchCareTask", "createCareWait", "cancelCareWait",
		}},
		{"customer.care.manage", []string{
			"previewCareGroup", "createCareGroup", "deleteCareGroup", "updateCareGroup", "orderCareReasons",
			"createCareReason", "updateCareReason", "updateCareRule", "previewCareRule", "setCareWeeklyMax",
		}},
		{"promotion.manage", []string{"previewCareGift", "giveCareGift"}},
		{"customer.write", []string{"setCareFlags"}},
		{"customer.feedback.read", []string{"listFeedback", "countFeedback"}},
		{"customer.feedback.manage", []string{"updateFeedback"}},
	} {
		for _, op := range g.ops {
			out = append(out, splitRoute{g.key, op})
		}
	}
	return out
}

func routeOf(t *testing.T, op string) Route {
	t.Helper()
	i := slices.IndexFunc(Routes, func(r Route) bool { return r.OperationID == op })
	if i < 0 {
		t.Fatalf("không có route %s", op)
	}
	return Routes[i]
}

// allBut là mọi quyền của hệ thống trừ skip.
func allBut(skip identity.Permission) []string {
	var out []string
	for _, d := range identity.Permissions {
		if d.Key != skip {
			out = append(out, string(d.Key))
		}
	}
	return out
}

// Không cần database: chốt quyền của từng route trong bảng chặn người chỉ thiếu đúng khóa đó, cho người đủ khóa qua.
func TestSplitKeys_Guard(t *testing.T) {
	t.Parallel()
	pass := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusNoContent) })
	for _, c := range splitRoutes() {
		if !identity.IsKnown(c.key) {
			t.Errorf("%s: khóa %s chưa có trong identity.Permissions", c.op, c.key)
		}
		rt := routeOf(t, c.op)
		if rt.Permission != string(c.key) {
			t.Errorf("%s: route kiểm %q, mong %q", c.op, rt.Permission, c.key)
		}
		for _, who := range []struct {
			perms []string
			want  int
		}{{allBut(c.key), http.StatusForbidden}, {allBut(""), http.StatusNoContent}} {
			u := identity.AuthUser{}
			for _, p := range who.perms {
				u.Grants = append(u.Grants, identity.Grant{Permission: identity.Permission(p), Scope: identity.Scope{Type: identity.ScopeAll}})
			}
			rec := httptest.NewRecorder()
			req := httptest.NewRequestWithContext(context.WithValue(t.Context(), authUserKey{}, u), rt.Method, "/", http.NoBody)
			guard(rt, pass).ServeHTTP(rec, req)
			if rec.Code != who.want {
				t.Errorf("%s, %d quyền: mã %d, mong %d", c.op, len(who.perms), rec.Code, who.want)
			}
		}
	}
	if rt := routeOf(t, "listTrafficSources"); !rt.Authenticated || rt.Permission != "" {
		t.Errorf("listTrafficSources phải chỉ cần đăng nhập: %+v", rt)
	}
}

const (
	splitAll     = "du-quyen@elimaz.test"     // mọi quyền
	splitLimited = "ban-hang-han@elimaz.test" // order.create, order.read, order.update; không copy, không chiết khấu, không sửa giá
	splitCopier  = "sao-chep@elimaz.test"     // thêm order.copy, không chiết khấu, không sửa giá
)

// grantUser tạo nhân viên email có đúng perms toàn shop.
func (e *orderAPIEnv) grantUser(email string, perms ...string) {
	e.t.Helper()
	e.staff.Grant(e.t, e.shop.Tenant, e.staff.User(e.t, e.shop.Tenant, email, "active"), perms, "all", "")
}

// createAs gửi createOrder bằng nhân viên email.
func (e *orderAPIEnv) createAs(email, key, body string) *httptest.ResponseRecorder {
	return serveAs(e.srv, e.keys, http.MethodPost, "/api/v1/orders", email, key, body)
}

// newSplitEnv: orderAPIEnv có danh mục, cài đặt đơn, splitLimited và splitCopier.
func newSplitEnv(t *testing.T) *orderAPIEnv {
	t.Helper()
	e := newOrderAPIEnv(t)
	e.m2Prepare()
	e.grantUser(splitLimited, "order.create", "order.read", "order.update")
	e.grantUser(splitCopier, "order.create", "order.read", "order.copy")
	return e
}

// Qua HTTP, mỗi dòng của bảng (kể cả các khóa kiểm trong handler): người có mọi quyền trừ khóa đó → 403 forbidden, người
// đủ quyền → không 403. listTrafficSources: tài khoản không có quyền nào vẫn đọc được.
func TestSplitKeys_RouteTable(t *testing.T) {
	t.Parallel()
	e := newSplitEnv(t)
	e.grantUser(splitAll, allBut("")...)
	e.staff.User(t, e.shop.Tenant, "khong-quyen@elimaz.test", "active")
	v := e.variant(e.shop.Seller, 250000, 5)
	param := regexp.MustCompile(`\{[^}]+\}`)

	type call struct {
		key                identity.Permission
		method, path, body string
	}
	const funnel = "/api/v1/reports/sales/source-funnel" + statusDays
	calls := []call{
		{"order.copy", http.MethodPost, "/api/v1/orders", withFields(m2Body("new", fullAddr, 0, m2Line(v, 1, 0)),
			`"copiedFromOrderId":"`+uuid.NewString()+`"`)},
		{"order.discount", http.MethodPost, "/api/v1/orders", withFields(m2Body("new", fullAddr, 0, m2Line(v, 1, 0)), `"orderDiscount":1000`)},
		{"order.price", http.MethodPost, "/api/v1/orders", m2Body("new", fullAddr, 0, pricedLine(v, 1, 240000))},
		{"report.source.read", http.MethodGet, funnel + "&sourceId=" + uuid.NewString(), ""},
		{"report.channel.read", http.MethodGet, funnel + "&channel=facebook", ""},
	}
	for kind, key := range map[string]identity.Permission{"import": "inventory.receipt.create", "export": "inventory.supplier_return.create"} {
		calls = append(calls, call{key, http.MethodPost, "/api/v1/inventory/documents", supplierDocBody(kind, e.shop.Warehouse)})
	}
	for _, r := range splitRoutes() {
		rt := routeOf(t, r.op)
		_, path, _ := strings.Cut(rt.Pattern, " ")
		calls = append(calls, call{r.key, rt.Method, param.ReplaceAllString(path, uuid.NewString()), ""})
	}
	missing := map[identity.Permission]string{}
	for i, c := range calls {
		name := fmt.Sprintf("%s %s thiếu %s", c.method, c.path, c.key)
		if missing[c.key] == "" {
			missing[c.key] = fmt.Sprintf("thieu-%d@elimaz.test", i)
			e.grantUser(missing[c.key], allBut(c.key)...)
		}
		key := ""
		if c.method != http.MethodGet {
			key = fmt.Sprintf("split-%d-", i)
		}
		expect(t, name, serveAs(e.srv, e.keys, c.method, c.path, missing[c.key], suffixed(key, "thieu"), c.body), http.StatusForbidden, "forbidden")
		if rec := serveAs(e.srv, e.keys, c.method, c.path, splitAll, suffixed(key, "du"), c.body); rec.Code == http.StatusForbidden {
			t.Errorf("%s %s: đủ quyền mà 403 %s", c.method, c.path, rec.Body.String())
		}
	}
	if rec := e.get("khong-quyen@elimaz.test", "/api/v1/traffic-sources"); rec.Code != http.StatusOK {
		t.Errorf("listTrafficSources không cần quyền: %d %s", rec.Code, rec.Body.String())
	}
}

// suffixed nối s vào khóa chống trùng key; lệnh đọc (key rỗng) giữ rỗng.
func suffixed(key, s string) string {
	if key == "" {
		return ""
	}
	return key + s
}

// Migration 0824, 0827: vai trò cũ có customer.write xóa được khách sau khi chạy; mỗi khóa cũ sinh đúng các khóa mới của bảng
// cặp; order.confirm, order.cancel không sinh khóa nào (không tự cấp quyền hủy); chạy lại không đổi gì.
func TestSplitKeys_MigrationKeepsAccess(t *testing.T) {
	t.Parallel()
	e := newCustomerAPIEnv(t)
	pairs := map[string][]string{
		"order.create": {"order.copy", "order.discount", "order.price"},
		"order.update": {"order.discount", "order.note", "order.price"},
		"order.read":   {"order.deleted.read", "order.return.read"}, "customer.read": {"customer.detail"},
		"customer.write": {"customer.create", "customer.delete"},
		"report.sales.read": {
			"report.best_sellers.read", "report.channel.read", "report.order_status.read", "report.revenue.read",
			"report.source.read",
		},
		"order.confirm": nil, "order.cancel": nil,
	}
	users := oldRoleUsers(t, e.staff, e.tenant, pairs)
	made := mustOK(t, "createCustomer", e.send(http.MethodPost, "/api/v1/customers", customerWriter, `{"fullName":"Khách cũ"}`),
		http.StatusCreated)
	path, body := fmt.Sprintf("/api/v1/customers/%v/delete", made["id"]), versionBody(made["version"])
	const oldWriter = "cu-customer.write@elimaz.test"
	expect(t, "trước migration", e.send(http.MethodPost, path, oldWriter, body), http.StatusForbidden, "forbidden")

	runSplitBackfill(t, e.staff, "0824_split_permissions_sales.sql", "0827_split_permission_order_price.sql")
	wantSplitKeys(t, e.staff, e.tenant, users, pairs)
	mustOK(t, "deleteCustomer sau migration", e.send(http.MethodPost, path, oldWriter, body), http.StatusOK)
}

// oldRoleUsers tạo cho mỗi khóa cũ của pairs một nhân viên cu-<khóa>@elimaz.test giữ vai trò chỉ có khóa đó.
func oldRoleUsers(t *testing.T, staff *testkit.Staff, tenant uuid.UUID, pairs map[string][]string) map[string]uuid.UUID {
	t.Helper()
	users := map[string]uuid.UUID{}
	for old := range pairs {
		users[old] = staff.User(t, tenant, "cu-"+old+"@elimaz.test", "active")
		staff.GrantOld(t, tenant, users[old], []string{old}, "all", "")
	}
	return users
}

// runSplitBackfill chạy khối điền của các tệp migration hai lượt (lượt sau không được đổi gì, không được lỗi), rồi các bước
// sau migrate như vai trò migrate: đồng bộ nhóm mẫu, chuyển người của mô hình cũ.
func runSplitBackfill(t *testing.T, staff *testkit.Staff, files ...string) {
	t.Helper()
	for range 2 {
		for _, file := range files {
			if _, err := staff.Owner.Pool.Exec(t.Context(), splitBackfillSQL(t, file)); err != nil {
				t.Fatalf("chạy khối điền của %s: %v", file, err)
			}
		}
	}
	if _, err := identity.SyncDefaultRoles(t.Context(), staff.Owner); err != nil {
		t.Fatal(err)
	}
	if err := identity.ConvertAccess(t.Context(), staff.Owner, slog.New(slog.DiscardHandler)); err != nil {
		t.Fatal(err)
	}
}

// wantSplitKeys: vai trò của mỗi người trong users (oldRoleUsers) có đúng khóa cũ và các khóa mới của pairs.
func wantSplitKeys(t *testing.T, staff *testkit.Staff, tenant uuid.UUID, users map[string]uuid.UUID, pairs map[string][]string) {
	t.Helper()
	for old, added := range pairs {
		var got []string
		staff.Exec(t, tenant, func(tx pgx.Tx) error {
			rows, err := tx.Query(t.Context(), `SELECT rp.permission FROM identity.role_permissions rp
				JOIN identity.user_role_grants g ON g.tenant_id = rp.tenant_id AND g.role_id = rp.role_id
				WHERE g.user_id = $1`, users[old])
			if err != nil {
				return err //nolint:wrapcheck // test
			}
			got, err = pgx.CollectRows(rows, pgx.RowTo[string])
			return err //nolint:wrapcheck // test
		})
		slices.Sort(got)
		if want := slices.Sorted(slices.Values(append([]string{old}, added...))); !slices.Equal(got, want) {
			t.Errorf("vai trò cũ chỉ có %s: %v, mong %v", old, got, want)
		}
	}
}

// splitBackfillSQL: khối DO của tệp migration file.
func splitBackfillSQL(t *testing.T, file string) string {
	t.Helper()
	raw, err := fs.ReadFile(migrations.FS, file)
	if err != nil {
		t.Fatal(err)
	}
	const begin, end = "DO $backfill$", "$backfill$;"
	_, rest, ok := strings.Cut(string(raw), begin)
	block, _, closed := strings.Cut(rest, end)
	if !ok || !closed {
		t.Fatalf("không thấy khối điền trong %s", file)
	}
	return begin + block + end
}

// Sao chép đơn: thiếu order.copy → 403, không đơn mới; đơn gốc không có hay đã xóa → 422 source_order_not_found, không
// đơn mới; đủ → 201, mã đơn gốc chỉ nằm trong audit; tạo đơn thường thì audit không có trường đó.
func TestCreateOrder_CopyNeedsKey(t *testing.T) {
	t.Parallel()
	e := newSplitEnv(t)
	v := e.variant(e.shop.Seller, 250000, 10)
	plain := m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0))
	src, gone := e.mustCreate("goc", plain), e.mustCreate("goc-xoa", plain)
	e.grantUser(orderDeleter, "order.read", "order.delete")
	if rec := e.deleteOrder(orderDeleter, "xoa", gone["id"], gone["version"]); rec.Code != http.StatusNoContent {
		t.Fatalf("xóa đơn: %d %s", rec.Code, rec.Body.String())
	}
	from := func(id any) string { return withFields(plain, fmt.Sprintf(`"copiedFromOrderId":"%v"`, id)) }
	orders := e.count(`SELECT count(*) FROM ord.orders`)
	expect(t, "thiếu order.copy", e.createAs(splitLimited, "c1", from(src["id"])), http.StatusForbidden, "forbidden")
	expect(t, "đơn gốc không có", e.createAs(splitCopier, "c2", from(uuid.New())), http.StatusUnprocessableEntity, "source_order_not_found")
	expect(t, "đơn gốc đã xóa", e.createAs(splitCopier, "c3", from(gone["id"])), http.StatusUnprocessableEntity, "source_order_not_found")
	if n := e.count(`SELECT count(*) FROM ord.orders`); n != orders {
		t.Errorf("bị từ chối mà có đơn mới: %d → %d", orders, n)
	}
	got := mustOK(t, "sao chép", e.createAs(splitCopier, "c4", from(src["id"])), http.StatusCreated)
	if _, has := got["copiedFromOrderId"]; has {
		t.Errorf("thân đơn không có đơn gốc: %v", got)
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'order.create' AND entity_id = $1
		AND after->>'copiedFromOrderId' = $2`, got["id"], src["id"]); n != 1 {
		t.Errorf("audit thiếu đơn gốc: %d dòng", n)
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'order.create' AND after ? 'copiedFromOrderId'`); n != 1 {
		t.Errorf("%d dòng audit có đơn gốc, mong 1", n)
	}
}

// Tạo đơn không có order.discount: giảm đơn hay giảm dòng khác 0 → 403; giảm 0 kèm mã giảm giá → 201.
func TestCreateOrder_DiscountNeedsKey(t *testing.T) {
	t.Parallel()
	e := newSplitEnv(t)
	e.couponNow("SALE10", 0, -24, 24)
	v := e.variant(e.shop.Seller, 250000, 10)
	expect(t, "giảm đơn", e.createAs(splitLimited, "d1", withFields(m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0)), `"orderDiscount":20000`)),
		http.StatusForbidden, "forbidden")
	expect(t, "giảm dòng", e.createAs(splitLimited, "d2", m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 20000))),
		http.StatusForbidden, "forbidden")
	if n := e.count(`SELECT count(*) FROM ord.orders`); n != 0 {
		t.Errorf("bị từ chối mà có %d đơn", n)
	}
	o := mustOK(t, "mã giảm giá", e.createAs(splitLimited, "d3",
		withFields(m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0)), `"orderDiscount":0,"couponCode":"SALE10"`)), http.StatusCreated)
	if o["couponDiscount"] != float64(25000) {
		t.Errorf("đơn có mã: %v", o)
	}
}

// discountedOrder tạo đơn 2 × v giảm đơn 20.000đ, giảm dòng 5.000đ bằng người có order.discount.
func (e *orderAPIEnv) discountedOrder(v uuid.UUID) map[string]any {
	e.t.Helper()
	return e.mustCreate("giam", withFields(m2Body("confirmed", fullAddr, 0, m2Line(v, 2, 5000)), `"orderDiscount":20000`))
}

// Đơn đang giảm tay 20.000đ: người không có order.discount sửa ghi chú, gửi lại đúng giảm cũ → 200; đổi số lượng mà
// giữ giảm dòng → 200. Giảm tay không đổi.
func TestUpdateOrder_DiscountUnchanged(t *testing.T) {
	t.Parallel()
	e := newSplitEnv(t)
	v := e.variant(e.shop.Seller, 250000, 10)
	o := e.discountedOrder(v)
	got := mustOK(t, "sửa ghi chú", e.patchOrder(splitLimited, "u1", o["id"], fmt.Sprintf(
		`{"version":%v,"carrierNote":"gọi trước","orderDiscount":20000,"lines":[{"itemId":"%v","variantId":"%s","qty":2,"lineDiscount":5000}]}`,
		o["version"], firstItemID(t, o), v)), http.StatusOK)
	if got["orderDiscount"] != float64(20000) || got["carrierNote"] != "gọi trước" {
		t.Errorf("sau sửa ghi chú: %v", got)
	}
	got = mustOK(t, "đổi số lượng", e.patchOrder(splitLimited, "u2", o["id"], fmt.Sprintf(
		`{"version":%v,"lines":[{"itemId":"%v","variantId":"%s","qty":3,"lineDiscount":5000}]}`,
		got["version"], firstItemID(t, o), v)), http.StatusOK)
	if got["orderDiscount"] != float64(20000) || got["lineDiscountTotal"] != float64(5000) || got["grandTotal"] != float64(725000) {
		t.Errorf("sau đổi số lượng: %v", got)
	}
}

// Không có order.discount: đổi hay bỏ giảm đơn, đổi hay bỏ giảm dòng, thêm dòng mới có giảm → 403 forbidden, đơn không
// đổi; version cũ vẫn là 409; người có order.discount gửi cùng thân → 200.
func TestUpdateOrder_DiscountChanged(t *testing.T) {
	t.Parallel()
	e := newSplitEnv(t)
	v, v2 := e.variant(e.shop.Seller, 250000, 10), e.variant(e.shop.Seller, 180000, 10)
	o := e.discountedOrder(v)
	keep := fmt.Sprintf(`{"itemId":"%v","variantId":"%s","qty":2,"lineDiscount":5000}`, firstItemID(t, o), v)
	body := func(version any, fields string) string { return fmt.Sprintf(`{"version":%v,%s}`, version, fields) }
	for i, c := range []struct{ name, fields string }{
		{"giảm thêm", `"orderDiscount":30000`},
		{"bỏ giảm đơn", `"orderDiscount":0`},
		{"đổi giảm dòng", `"lines":[` + strings.Replace(keep, `"lineDiscount":5000`, `"lineDiscount":6000`, 1) + `]`},
		{"bỏ giảm dòng", `"lines":[` + strings.Replace(keep, `,"lineDiscount":5000`, "", 1) + `]`},
		{"dòng mới có giảm", `"lines":[` + keep + `,` + m2Line(v2, 1, 1000) + `]`},
	} {
		expect(t, c.name, e.patchOrder(splitLimited, fmt.Sprintf("x%d", i), o["id"], body(o["version"], c.fields)), http.StatusForbidden, "forbidden")
	}
	expect(t, "version cũ", e.patchOrder(splitLimited, "cu", o["id"], body(99, `"orderDiscount":0`)), http.StatusConflict, "version_conflict")
	if n := e.count(`SELECT count(*) FROM ord.orders WHERE id = $1 AND version = $2 AND order_discount = 20000`,
		o["id"], o["version"]); n != 1 {
		t.Error("đơn đổi sau các lần bị từ chối")
	}
	e.grantUser("chiet-khau@elimaz.test", "order.read", "order.update", "order.discount")
	got := mustOK(t, "có order.discount", e.patchOrder("chiet-khau@elimaz.test", "ok", o["id"], body(o["version"], `"orderDiscount":30000`)), http.StatusOK)
	if got["orderDiscount"] != float64(30000) {
		t.Errorf("sau sửa: %v", got)
	}
}

// shipOrder gắn vận đơn giả vào đơn id như đường của hãng; trả version sau khi gắn.
func (e *orderAPIEnv) shipOrder(id uuid.UUID) any {
	e.t.Helper()
	w := order.Writer{Events: events.NewRegistry(), Queue: queue.NewQueue()}
	e.staff.Exec(e.t, e.shop.Tenant, func(tx pgx.Tx) error {
		s := uuid.New()
		testkit.StubShipment(e.t, tx, id, s)
		return w.AttachShipmentBy(e.t.Context(), tx, e.shop.Seller, id, s, order.Actor{TenantID: e.shop.Tenant, Type: "carrier"}, time.Now().UTC())
	})
	return decodeJSON(e.t, e.get(orderViewer, "/api/v1/orders/"+id.String()))["version"]
}

// Hủy đơn đã gửi hãng cần thêm fulfillment.cancel ở kho của đơn: chỉ có order.cancel, hay có fulfillment.cancel ở kho
// khác → 403, đơn vẫn confirmed, không audit; được cấp đúng kho rồi gửi lại cùng khóa → 200 cancel_requested. Đơn chưa
// gửi hãng: chỉ cần order.cancel.
func TestCancelOrder_ShippedNeedsCarrierKey(t *testing.T) {
	t.Parallel()
	e, v := newCancelAPIEnv(t, 5)
	o := e.mustCreate("s1", m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0)))
	id := uuid.MustParse(o["id"].(string)) //nolint:forcetypeassert // test
	version := e.shipOrder(id)
	var user uuid.UUID
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT id FROM identity.users WHERE email = $1`, orderCanceller).Scan(&user)
	})
	cancel := func() *httptest.ResponseRecorder {
		return e.cancelOrder(orderCanceller, "huy", id, version, "other", "")
	}
	expect(t, "chỉ có order.cancel", cancel(), http.StatusForbidden, "forbidden")
	e.staff.Grant(t, e.shop.Tenant, user, []string{"fulfillment.cancel"}, "warehouse", uuid.NewString())
	expect(t, "fulfillment.cancel ở kho khác", cancel(), http.StatusForbidden, "forbidden")
	if n := e.count(`SELECT count(*) FROM ord.orders WHERE id = $1 AND status = 'confirmed' AND version = $2 AND cancel_reason IS NULL`,
		id, version); n != 1 {
		t.Error("đơn đổi sau lần bị từ chối")
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'order.cancel'`); n != 0 {
		t.Errorf("bị từ chối mà có %d dòng audit", n)
	}
	e.staff.Grant(t, e.shop.Tenant, user, []string{"fulfillment.cancel"}, "warehouse", e.shop.Warehouse.String())
	if got := mustOK(t, "đúng kho", cancel(), http.StatusOK); got["status"] != "cancel_requested" {
		t.Errorf("sau hủy: %v", got)
	}

	free := e.mustCreate("s2", m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0)))
	e.grantUser("chi-huy@elimaz.test", "order.cancel")
	if got := mustOK(t, "chưa gửi hãng", e.cancelOrder("chi-huy@elimaz.test", "f1", free["id"], free["version"], "other", ""),
		http.StatusOK); got["status"] != "cancelled" {
		t.Errorf("đơn chưa gửi hãng: %v", got)
	}
}

// getOrderSourceFunnel trả đúng phần người gọi có quyền: chỉ report.source.read → toàn dòng nguồn, lọc kênh 403; chỉ
// report.channel.read → toàn dòng kênh, lọc nguồn 403; Tổng không đổi; không có cả hai → 403.
func TestSourceFunnel_RowsByKey(t *testing.T) {
	t.Parallel()
	e := newStatusEnv(t)
	tenant := e.tenant
	for email, perms := range map[string][]string{
		"nguon@elimaz.test": {"report.sales.read", "report.source.read"}, "kenh@elimaz.test": {"report.sales.read", "report.channel.read"},
		"khong@elimaz.test": {"report.sales.read"},
	} {
		e.staff.Grant(t, tenant, e.staff.User(t, tenant, email, "active"), perms, "all", "")
	}
	const path = "/reports/sales/source-funnel" + statusDays
	total := fmt.Sprint(e.get("bc@elimaz.test", path)["total"])
	for email, wantSource := range map[string]bool{"nguon@elimaz.test": true, "kenh@elimaz.test": false} {
		body := e.get(email, path)
		rows, _ := body["rows"].([]any)
		if len(rows) != 2 || fmt.Sprint(body["total"]) != total {
			t.Errorf("%s: %d dòng, tổng %v; mong 2 dòng, tổng %s", email, len(rows), body["total"], total)
		}
		for _, r := range rows {
			if row, _ := r.(map[string]any); (row["sourceId"] != nil) != wantSource {
				t.Errorf("%s thấy dòng %v", email, row)
			}
		}
	}
	expect(t, "chỉ nguồn mà lọc kênh", e.serve("nguon@elimaz.test", path+"&channel=facebook"), http.StatusForbidden, "forbidden")
	expect(t, "chỉ kênh mà lọc nguồn", e.serve("kenh@elimaz.test", path+"&sourceId="+e.src.String()), http.StatusForbidden, "forbidden")
	expect(t, "không có cả hai", e.serve("khong@elimaz.test", path), http.StatusForbidden, "forbidden")
}

// Lần chạy nền không phải đường vòng: người chỉ có report.best_sellers.read không tạo được lần chạy Báo cáo đơn, và
// không mở được kết quả Báo cáo đơn của người khác dù có report.exports.manage.
func TestReportRuns_NeedReportKey(t *testing.T) {
	t.Parallel()
	e := newRunsHTTPEnv(t)
	const best = "ban-chay@elimaz.test"
	e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, best, "active"),
		[]string{"report.sales.read", "report.best_sellers.read", "report.exports.manage"}, "all", "")
	const runs = "/api/v1/reports/sales/runs"
	expect(t, "tạo Báo cáo đơn", e.do(http.MethodPost, runs, best, "r1", ordersRunBody), http.StatusForbidden, "forbidden")
	run := mustOK(t, "người có quyền tạo", e.do(http.MethodPost, runs, "chu@elimaz.test", "r2", ordersRunBody), http.StatusAccepted)
	path := fmt.Sprintf("%s/%v", runs, run["id"])
	expect(t, "mở Báo cáo đơn", e.do(http.MethodGet, path, best, "", ""), http.StatusForbidden, "forbidden")
	mustOK(t, "quản lý có quyền mở", e.do(http.MethodGet, path, "ql@elimaz.test", "", ""), http.StatusOK)
}

// Xử lý đơn trùng bằng cách hủy đơn đã gửi hãng (cancel_other, cancel_this) cũng cần fulfillment.cancel ở kho của đơn bị
// hủy: thiếu, hay có ở kho khác → 403, đơn vẫn confirmed, cặp vẫn mở, không sự kiện order.cancel_requested (nguồn của
// lệnh hủy ra hãng), không audit; được cấp đúng kho rồi gửi lại cùng khóa → 200 cancel_requested. "Không trùng" không cần.
func TestResolveDuplicate_ShippedNeedsCarrierKey(t *testing.T) {
	t.Parallel()
	e := newOrderAPIEnv(t)
	e.m2Prepare()
	user := e.staff.User(t, e.shop.Tenant, orderDupResolver, "active")
	e.staff.Grant(t, e.shop.Tenant, user, []string{"order.read", "order.duplicates.resolve"}, "all", "")
	v := e.variant(e.shop.Seller, 250000, 10)
	body := m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0))
	kept, shipped := e.mustCreate("p1", body), e.mustCreate("p2", body)
	e.detectDuplicates(shipped["id"])
	version := e.shipOrder(uuid.MustParse(fmt.Sprint(shipped["id"])))
	resolve := func(key, action string, order, other any) *httptest.ResponseRecorder {
		return serveAs(e.srv, e.keys, http.MethodPost, fmt.Sprintf("/api/v1/order-duplicates/%v/%v/resolve", order, other),
			orderDupResolver, key, fmt.Sprintf(`{"action":"%s","version":%v}`, action, version))
	}
	other := func() *httptest.ResponseRecorder { return resolve("huy", "cancel_other", kept["id"], shipped["id"]) }
	expect(t, "cancel_other", other(), http.StatusForbidden, "forbidden")
	expect(t, "cancel_this", resolve("huy-nay", "cancel_this", shipped["id"], kept["id"]), http.StatusForbidden, "forbidden")
	e.staff.Grant(t, e.shop.Tenant, user, []string{"fulfillment.cancel"}, "warehouse", uuid.NewString())
	expect(t, "fulfillment.cancel ở kho khác", other(), http.StatusForbidden, "forbidden")
	if n := e.count(`SELECT count(*) FROM ord.orders WHERE id = $1 AND status = 'confirmed' AND version = $2 AND cancel_reason IS NULL`,
		shipped["id"], version); n != 1 {
		t.Error("đơn đổi sau lần bị từ chối")
	}
	if n := e.count(`SELECT (SELECT count(*) FROM platform.domain_events WHERE topic = 'order.cancel_requested')
		+ (SELECT count(*) FROM identity.audit_logs WHERE action = 'order.duplicate.resolve')`); n != 0 {
		t.Errorf("bị từ chối mà có %d sự kiện hủy, audit", n)
	}
	e.staff.Grant(t, e.shop.Tenant, user, []string{"fulfillment.cancel"}, "warehouse", e.shop.Warehouse.String())
	got := mustOK(t, "đúng kho", other(), http.StatusOK)
	if o, _ := got["otherOrder"].(map[string]any); o["status"] != "cancel_requested" || got["resolution"] != nil {
		t.Errorf("sau hủy: %v", got)
	}
}

// Đơn đang chờ hãng xác nhận hủy: kết luận "không trùng" không hủy gì nên không cần fulfillment.cancel.
func TestResolveDuplicate_NotDuplicateNeedsNoCarrierKey(t *testing.T) {
	t.Parallel()
	e, v := newCancelAPIEnv(t, 5)
	e.grantUser(orderDupResolver, "order.read", "order.duplicates.resolve")
	body := m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0))
	a, b := e.mustCreate("n1", body), e.mustCreate("n2", body)
	e.detectDuplicates(b["id"])
	version := e.shipOrder(uuid.MustParse(fmt.Sprint(b["id"])))
	e.grantUser("huy-hang@elimaz.test", "order.cancel", "fulfillment.cancel")
	mustOK(t, "hủy đơn đã gửi", e.cancelOrder("huy-hang@elimaz.test", "h1", b["id"], version, "other", ""), http.StatusOK)
	got := mustOK(t, "không trùng", serveAs(e.srv, e.keys, http.MethodPost,
		fmt.Sprintf("/api/v1/order-duplicates/%v/%v/resolve", a["id"], b["id"]), orderDupResolver, "h2",
		`{"action":"not_duplicate"}`), http.StatusOK)
	if got["resolution"] != "not_duplicate" {
		t.Errorf("sau kết luận: %v", got)
	}
}

// Phiếu đổi có giảm dòng ở đơn thay thế là giảm tay: thiếu order.discount → 403, không phiếu, không đơn thay thế; đổi
// không giảm vẫn 201; được cấp order.discount rồi gửi lại cùng khóa → 201 đơn thay thế có giảm.
func TestCreateReturn_ExchangeDiscountNeedsKey(t *testing.T) {
	t.Parallel()
	e := newReturnAPIEnv(t)
	const changer = "doi-hang@elimaz.test"
	user := e.staff.User(t, e.shop.Tenant, changer, "active")
	e.staff.Grant(t, e.shop.Tenant, user, []string{"order.read", "order.create", "order.return"}, "all", "")
	v, l := e.variant(e.shop.Seller, 250000, 5), e.variant(e.shop.Seller, 250000, 5)
	exchange := func(key string, o map[string]any, discount int64) *httptest.ResponseRecorder {
		return e.returnPost(changer, key, fmt.Sprintf("/api/v1/orders/%s/returns", o["id"]), fmt.Sprintf(
			`{"kind":"exchange","lines":[{"orderItemId":"%s","qty":1}],"replacement":{"items":[%s]}}`, firstItem(o), m2Line(l, 1, discount)))
	}
	first, second := e.deliveredAPIOrder("d1", v), e.deliveredAPIOrder("d2", v)
	orders := e.count(`SELECT count(*) FROM ord.orders`)
	expect(t, "đổi có giảm dòng", exchange("x1", first, 20000), http.StatusForbidden, "forbidden")
	if n, r := e.count(`SELECT count(*) FROM ord.orders`), e.count(`SELECT count(*) FROM ord.returns`); n != orders || r != 0 {
		t.Errorf("bị từ chối mà có %d đơn (trước %d), %d phiếu", n, orders, r)
	}
	mustOK(t, "đổi không giảm", exchange("x2", second, 0), http.StatusCreated)
	e.staff.Grant(t, e.shop.Tenant, user, []string{"order.discount"}, "all", "")
	got := mustOK(t, "có order.discount", exchange("x1", first, 20000), http.StatusCreated)
	if n := e.count(`SELECT count(*) FROM ord.orders WHERE id = $1 AND line_discount_total = 20000`, got["replacementOrderId"]); n != 1 {
		t.Errorf("đơn thay thế thiếu giảm dòng: %v", got)
	}
}

// pricedLine là dòng đơn qty × v có giá bán gõ tay price.
func pricedLine(v uuid.UUID, qty int, price int64) string {
	return fmt.Sprintf(`{"variantId":"%s","qty":%d,"unitPrice":%d}`, v, qty, price)
}

// listPrice đổi giá niêm yết của biến thể v.
func (e *orderAPIEnv) listPrice(v uuid.UUID, price int64) {
	e.t.Helper()
	e.staff.ExecSQL(e.t, e.shop.Tenant, `UPDATE catalog.variants SET price = $2 WHERE id = $1`, v, price)
}

// Không cần database: tạo đơn và đơn thay thế của phiếu đổi dùng chung createOrderAllowed; thiếu order.price thì đặt
// KeepPrices để module order so với giá niêm yết, có khóa thì không.
func TestCreateOrderAllowed_KeepPrices(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		skip identity.Permission
		want bool
	}{{"order.price", true}, {"", false}} {
		u := identity.AuthUser{}
		for _, p := range allBut(c.skip) {
			u.Grants = append(u.Grants, identity.Grant{Permission: identity.Permission(p), Scope: identity.Scope{Type: identity.ScopeAll}})
		}
		var in order.CreateInput
		if err := createOrderAllowed(u, &in, order.PhoneSource{}); err != nil || in.KeepPrices != c.want {
			t.Errorf("thiếu %q: KeepPrices = %v, lỗi %v; mong %v", c.skip, in.KeepPrices, err, c.want)
		}
	}
}

// Tạo đơn không có order.price: giá gõ khác giá niêm yết (thấp hơn, cao hơn, 0 đồng) → 403, không đơn mới; đúng giá niêm
// yết → 201. Đơn sao chép mang giá đã sửa của đơn gốc, và giá niêm yết cũ sau khi đổi giá, cũng là lệch.
func TestCreateOrder_PriceNeedsKey(t *testing.T) {
	t.Parallel()
	e := newSplitEnv(t)
	v := e.variant(e.shop.Seller, 250000, 20)
	body := func(price int64) string { return m2Body("confirmed", fullAddr, 0, pricedLine(v, 1, price)) }
	src := e.mustCreate("goc", body(200000))
	from := func(price int64) string {
		return withFields(body(price), fmt.Sprintf(`"copiedFromOrderId":"%v"`, src["id"]))
	}
	for i, price := range []int64{240000, 260000, 0} {
		expect(t, fmt.Sprintf("giá %d", price), e.createAs(splitLimited, fmt.Sprintf("p%d", i), body(price)), http.StatusForbidden, "forbidden")
	}
	expect(t, "sao chép giá đã sửa", e.createAs(splitCopier, "c1", from(200000)), http.StatusForbidden, "forbidden")
	if n := e.count(`SELECT count(*) FROM ord.orders`); n != 1 {
		t.Errorf("bị từ chối mà có %d đơn, mong 1", n)
	}
	mustOK(t, "đúng giá niêm yết", e.createAs(splitLimited, "p9", body(250000)), http.StatusCreated)
	mustOK(t, "sao chép theo giá niêm yết", e.createAs(splitCopier, "c2", from(250000)), http.StatusCreated)
	e.listPrice(v, 270000)
	expect(t, "giá niêm yết vừa đổi", e.createAs(splitLimited, "p10", body(250000)), http.StatusForbidden, "forbidden")
	e.grantUser("sua-gia@elimaz.test", "order.create", "order.read", "order.price")
	got := mustOK(t, "có order.price", e.createAs("sua-gia@elimaz.test", "p11", body(240000)), http.StatusCreated)
	if got["grandTotal"] != float64(240000) {
		t.Errorf("đơn gõ giá: %v", got)
	}
}

// newPricedOrderEnv: đơn 2 × v gõ giá 200.000đ (giá niêm yết 250.000đ) và biến thể v2 giá niêm yết 180.000đ.
func newPricedOrderEnv(t *testing.T) (e *orderAPIEnv, o map[string]any, v, v2 uuid.UUID) {
	t.Helper()
	e = newSplitEnv(t)
	v, v2 = e.variant(e.shop.Seller, 250000, 20), e.variant(e.shop.Seller, 180000, 20)
	return e, e.mustCreate("gia", m2Body("confirmed", fullAddr, 0, pricedLine(v, 2, 200000))), v, v2
}

// Đơn có dòng đã sửa giá 200.000đ, giá niêm yết sau đó đổi: người không có order.price gửi lại đúng giá đang lưu, hay
// không gửi giá, để đổi ghi chú, đổi số lượng, thêm dòng mới theo giá niêm yết → 200, giá dòng cũ giữ nguyên.
func TestUpdateOrder_PriceUnchanged(t *testing.T) {
	t.Parallel()
	e, o, v, v2 := newPricedOrderEnv(t)
	e.listPrice(v, 270000)
	version := o["version"]
	for i, c := range []struct {
		name, fields string
		total        float64
	}{
		{"gửi lại giá đang lưu", `"carrierNote":"gọi trước","lines":[` + pricedLine(v, 2, 200000) + `]`, 400000},
		{"đổi số lượng, không gửi giá", `"lines":[` + m2Line(v, 3, 0) + `]`, 600000},
		{"dòng mới giá niêm yết", `"lines":[` + pricedLine(v, 3, 200000) + `,` + pricedLine(v2, 1, 180000) + `]`, 780000},
	} {
		got := mustOK(t, c.name, e.patchOrder(splitLimited, fmt.Sprintf("u%d", i), o["id"],
			fmt.Sprintf(`{"version":%v,%s}`, version, c.fields)), http.StatusOK)
		if got["grandTotal"] != c.total {
			t.Errorf("%s: %v, mong %v", c.name, got["grandTotal"], c.total)
		}
		version = got["version"]
	}
}

// Không có order.price: đổi giá dòng đang có (kể cả về giá niêm yết), dòng mới lệch giá niêm yết, đổi biến thể mà giữ giá
// của dòng cũ → 403 forbidden, đơn không đổi; người có order.price gửi cùng thân → 200.
func TestUpdateOrder_PriceChanged(t *testing.T) {
	t.Parallel()
	e, o, v, v2 := newPricedOrderEnv(t)
	body := func(lines ...string) string {
		return fmt.Sprintf(`{"version":%v,"lines":[%s]}`, o["version"], strings.Join(lines, ","))
	}
	for i, c := range []struct{ name, body string }{
		{"đổi giá", body(pricedLine(v, 2, 190000))},
		{"về giá niêm yết", body(pricedLine(v, 2, 250000))},
		{"dòng mới lệch giá", body(m2Line(v, 2, 0), pricedLine(v2, 1, 170000))},
		{"đổi biến thể giữ giá cũ", body(pricedLine(v2, 2, 200000))},
	} {
		expect(t, c.name, e.patchOrder(splitLimited, fmt.Sprintf("x%d", i), o["id"], c.body), http.StatusForbidden, "forbidden")
	}
	if n := e.count(`SELECT count(*) FROM ord.orders o JOIN ord.order_items i ON i.order_id = o.id
		WHERE o.id = $1 AND o.version = $2 AND i.variant_id = $3 AND i.unit_price = 200000`, o["id"], o["version"], v); n != 1 {
		t.Error("đơn đổi sau các lần bị từ chối")
	}
	e.grantUser("sua-gia@elimaz.test", "order.read", "order.update", "order.price")
	got := mustOK(t, "có order.price", e.patchOrder("sua-gia@elimaz.test", "ok", o["id"], body(pricedLine(v, 2, 190000))), http.StatusOK)
	if got["grandTotal"] != float64(380000) {
		t.Errorf("sau sửa giá: %v", got)
	}
}

// Đơn thay thế của phiếu đổi: hợp đồng chưa có ô giá, gửi unitPrice → 400, không phiếu; người không có order.price đổi
// hàng theo giá niêm yết → 201. Khóa của đơn thay thế kiểm chung createOrderAllowed (TestCreateOrderAllowed_KeepPrices),
// module từ chối giá lệch ở TestCreateReturn_ExchangeKeepPrices.
func TestCreateReturn_ExchangePriceNeedsKey(t *testing.T) {
	t.Parallel()
	e := newReturnAPIEnv(t)
	const changer = "doi-hang@elimaz.test"
	e.grantUser(changer, "order.read", "order.create", "order.return")
	v, l := e.variant(e.shop.Seller, 250000, 5), e.variant(e.shop.Seller, 250000, 5)
	o := e.deliveredAPIOrder("d1", v)
	exchange := func(key, item string) *httptest.ResponseRecorder {
		return e.returnPost(changer, key, fmt.Sprintf("/api/v1/orders/%s/returns", o["id"]), fmt.Sprintf(
			`{"kind":"exchange","lines":[{"orderItemId":"%s","qty":1}],"replacement":{"items":[%s]}}`, firstItem(o), item))
	}
	expect(t, "đổi có gõ giá", exchange("x1", pricedLine(l, 1, 200000)), http.StatusBadRequest, "")
	if n := e.count(`SELECT count(*) FROM ord.returns`); n != 0 {
		t.Errorf("bị từ chối mà có %d phiếu", n)
	}
	got := mustOK(t, "đổi theo giá niêm yết", exchange("x2", m2Line(l, 1, 0)), http.StatusCreated)
	if n := e.count(`SELECT count(*) FROM ord.orders WHERE id = $1 AND subtotal = 250000`, got["replacementOrderId"]); n != 1 {
		t.Errorf("đơn thay thế không theo giá niêm yết: %v", got)
	}
}
