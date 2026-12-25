package httpapi

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/adapters/cfaccess/cfaccesstest"
	"elimaz.com.vn/crm/internal/platform/files/filestest"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// Số liệu cho màn rà UI 29/11 vòng 2 qua HTTP (Task 576). Đủ ca của định nghĩa nằm ở test của gói queries, customer,
// promotion, reporting; ở đây là quyền, phạm vi, hình dạng JSON và nối tham số.

// labelCounts đọc labels của OrderCounts thành map nhãn → số; đòi đủ 17 nhãn và total bằng tổng.
func labelCounts(t *testing.T, body map[string]any) map[string]float64 {
	t.Helper()
	items, _ := body["labels"].([]any)
	out := map[string]float64{}
	var sum float64
	for _, it := range items {
		m, _ := it.(map[string]any)
		n, _ := m["count"].(float64)
		out[fmt.Sprint(m["label"])] = n
		sum += n
	}
	if len(items) != 17 || body["total"] != sum {
		t.Fatalf("OrderCounts sai hình dạng: %v", body)
	}
	return out
}

// countOrders: số theo nhãn (đơn có giảm cả đơn chờ duyệt), q theo mã đơn, kênh không khớp → 0, q 2 chữ số → 422,
// không có order.read → 403; dòng danh sách có lineCount, thumbnails (mẫu chưa ảnh → rỗng).
func TestCountsAPI_Orders(t *testing.T) {
	t.Parallel()
	e := newOrderReadEnv(t)
	v := e.variant(e.shop.Seller, 1000000, 50)
	o1 := e.mustCreate("c1", m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0)))
	e.mustCreatePending("c2", withFields(m2Body("new", fullAddr, 0, m2Line(v, 2, 0)), `"orderDiscount":500000`))
	e.mustCreate("c3", m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0)))

	all := labelCounts(t, mustOK(t, "countOrders", e.get(orderViewer, "/api/v1/orders/counts"), http.StatusOK))
	if all["confirmed"] != 2 || all["awaiting_discount_approval"] != 1 {
		t.Errorf("số theo nhãn: %v", all)
	}
	one := labelCounts(t, mustOK(t, "q mã đơn", e.get(orderViewer, "/api/v1/orders/counts?q="+fmt.Sprint(o1["code"])), http.StatusOK))
	if one["confirmed"] != 1 {
		t.Errorf("q mã đơn: %v", one)
	}
	none := labelCounts(t, mustOK(t, "kênh web", e.get(orderViewer, "/api/v1/orders/counts?channel=web"), http.StatusOK))
	for l, n := range none {
		if n != 0 {
			t.Errorf("kênh web: nhãn %s = %v", l, n)
		}
	}
	expect(t, "q 2 chữ số", e.get(orderViewer, "/api/v1/orders/counts?q=56"), http.StatusUnprocessableEntity, "query_too_short")
	expect(t, "không có order.read", e.get(readNoPerm, "/api/v1/orders/counts"), http.StatusForbidden, "forbidden")

	lst := mustOK(t, "listOrders", e.get(orderViewer, "/api/v1/orders"), http.StatusOK)
	for _, it := range lst["items"].([]any) { //nolint:forcetypeassert // test
		m, _ := it.(map[string]any)
		thumbs, ok := m["thumbnails"].([]any)
		if m["lineCount"] != float64(1) || !ok || len(thumbs) != 0 {
			t.Errorf("dòng đơn: lineCount %v, thumbnails %v", m["lineCount"], m["thumbnails"])
		}
	}
}

// todoItems đọc items của Todo thành map loại → (số, quá hạn).
func todoItems(t *testing.T, body map[string]any) map[string][2]any {
	t.Helper()
	out := map[string][2]any{}
	for _, it := range body["items"].([]any) { //nolint:forcetypeassert // test
		m, _ := it.(map[string]any)
		out[fmt.Sprint(m["kind"])] = [2]any{m["count"], m["overdue"]}
	}
	return out
}

// getTodo: mỗi mục chỉ có khi người gọi có quyền của danh sách đó; gọi lại quá hạn theo kho đọc được (kho khác → 0);
// mã sắp hết theo kho có inventory.read; đơn chờ duyệt, chờ gửi hãng khớp countOrders; không order.read → 403.
func TestTodoAPI(t *testing.T) {
	t.Parallel()
	e, srv, _, _ := newCallbacksAPI(t)
	tenant, wh := e.shop.Tenant, e.shop.Warehouse
	e.variant(e.shop.Seller, 100000, 2) // biến thể còn 2 cái: sắp hết
	users := map[string][]string{
		"todo-all@elimaz.test":   {"order.read", "fulfillment.read", "inventory.read", "conversation.read"},
		"todo-order@elimaz.test": {"order.read"},
		"todo-none@elimaz.test":  {"fulfillment.read"},
	}
	for email, perms := range users {
		e.staff.Grant(t, tenant, e.staff.User(t, tenant, email, "active"), perms, "all", "")
	}
	other := e.staff.User(t, tenant, "todo-kho-khac@elimaz.test", "active")
	e.staff.Grant(t, tenant, other, []string{"order.read"}, "all", "")
	e.staff.Grant(t, tenant, other, []string{"fulfillment.read", "inventory.read"}, "warehouse", uuid.NewString())
	mine := e.staff.User(t, tenant, "todo-kho-nay@elimaz.test", "active")
	e.staff.Grant(t, tenant, mine, []string{"order.read"}, "all", "")
	e.staff.Grant(t, tenant, mine, []string{"fulfillment.read", "inventory.read"}, "warehouse", wh.String())

	get := func(email string) map[string][2]any {
		t.Helper()
		return todoItems(t, mustOK(t, "getTodo "+email, serveAs(srv, e.keys, http.MethodGet, "/api/v1/todo", email, "", ""), http.StatusOK))
	}
	labels := labelCounts(t, mustOK(t, "countOrders",
		serveAs(srv, e.keys, http.MethodGet, "/api/v1/orders/counts", "todo-order@elimaz.test", "", ""), http.StatusOK))
	awaiting := labels["confirmed"] + labels["packing"] + labels["packed"]

	all := get("todo-all@elimaz.test")
	if len(all) != 7 || all["callbacks"] != [2]any{float64(1), float64(1)} || all["stuck_shipments"][0] != float64(0) ||
		all["review_shipments"][0] != float64(0) || all["unread_conversations"][0] != float64(0) ||
		all["low_stock"][0] != float64(1) || all["discount_approval"][0] != labels["awaiting_discount_approval"] ||
		all["awaiting_shipment"][0] != awaiting {
		t.Errorf("đủ quyền: %v (nhãn %v)", all, labels)
	}
	if all["low_stock"][1] != nil || all["discount_approval"][1] != nil {
		t.Errorf("overdue chỉ ở callbacks: %v", all)
	}
	if got := get("todo-order@elimaz.test"); len(got) != 2 || got["discount_approval"][0] == nil || got["awaiting_shipment"][0] == nil {
		t.Errorf("chỉ order.read: %v", got)
	}
	if got := get("todo-kho-khac@elimaz.test"); got["callbacks"] != [2]any{float64(0), float64(0)} || got["low_stock"][0] != float64(0) {
		t.Errorf("quyền ở kho khác: %v", got)
	}
	if got := get("todo-kho-nay@elimaz.test"); got["callbacks"] != [2]any{float64(1), float64(1)} || got["low_stock"][0] != float64(1) {
		t.Errorf("quyền ở đúng kho: %v", got)
	}
	expect(t, "không order.read", serveAs(srv, e.keys, http.MethodGet, "/api/v1/todo", "todo-none@elimaz.test", "", ""),
		http.StatusForbidden, "forbidden")
}

// countProducts: số theo tồn chỉ khi có kho và cần inventory.read ở kho đó (kho khác → 403); lowStock bằng số dòng
// listProducts?stock=low cùng kho; stock không có kho → 400; dòng mẫu có sold30d.
func TestCountsAPI_Products(t *testing.T) {
	t.Parallel()
	e := newInvAPIEnv(t)
	e.variant(e.w1, 2)
	e.variant(e.w1, 9)
	e.listUsers(true, "catalog.read")
	noWh := mustOK(t, "countProducts", e.do(http.MethodGet, "/api/v1/catalog/products/counts", listCatalogOnly, "", ""), http.StatusOK)
	if _, ok := noWh["stock"]; ok || noWh["total"] == float64(0) || noWh["outOfStock"] != float64(0) {
		t.Errorf("không kho: %v", noWh)
	}
	expect(t, "kho w2 bằng quyền kho w1", e.do(http.MethodGet, "/api/v1/catalog/products/counts?warehouseId="+e.w2.String(),
		listReaderW1, "", ""), http.StatusForbidden, "forbidden")
	c := mustOK(t, "countProducts w1", e.do(http.MethodGet, "/api/v1/catalog/products/counts?warehouseId="+e.w1.String(),
		listReaderW1, "", ""), http.StatusOK)
	st, _ := c["stock"].(map[string]any)
	low := mustOK(t, "listProducts low", e.do(http.MethodGet, "/api/v1/catalog/products?stock=low&warehouseId="+e.w1.String(),
		listReaderW1, "", ""), http.StatusOK)
	if st == nil || st["lowStock"] != float64(len(low["items"].([]any))) { //nolint:forcetypeassert // test
		t.Errorf("lowStock %v, danh sách %v", st, low)
	}
	expect(t, "stock không kho", e.do(http.MethodGet, "/api/v1/catalog/products?stock=low", listReaderW1, "", ""),
		http.StatusBadRequest, "invalid_input")
	lst := mustOK(t, "listProducts", e.do(http.MethodGet, "/api/v1/catalog/products", listReaderW1, "", ""), http.StatusOK)
	for _, it := range lst["items"].([]any) { //nolint:forcetypeassert // test
		if m, _ := it.(map[string]any); m["sold30d"] != float64(0) {
			t.Errorf("sold30d: %v", m)
		}
	}
}

// countCustomers, listCustomers?segment: ngưỡng mặc định trong kết quả; segment cùng q → 400; không quyền → 403.
func TestCountsAPI_Customers(t *testing.T) {
	t.Parallel()
	e := newCustomerAPIEnv(t)
	c := mustOK(t, "countCustomers", e.send(http.MethodGet, "/api/v1/customers/counts", customerReader, ""), http.StatusOK)
	th, _ := c["thresholds"].(map[string]any)
	if th["frequentMinDelivered"] != float64(3) || th["bigSpendMin"] != float64(5_000_000) || th["lapsedDays"] != float64(90) {
		t.Errorf("ngưỡng: %v", c)
	}
	if _, ok := c["tags"].([]any); !ok {
		t.Errorf("tags phải là mảng: %v", c)
	}
	for _, seg := range []string{"prospect", "common", "lapsed", "frequent", "big_spender"} {
		mustOK(t, "segment "+seg, e.send(http.MethodGet, "/api/v1/customers?segment="+seg, customerReader, ""), http.StatusOK)
	}
	expect(t, "nhóm cũ không còn", e.send(http.MethodGet, "/api/v1/customers?segment=regular", customerReader, ""),
		http.StatusBadRequest, "")
	expect(t, "segment cùng q", e.send(http.MethodGet, "/api/v1/customers?segment=prospect&q=5678", customerReader, ""),
		http.StatusBadRequest, "invalid_input")
	expect(t, "không customer.read", e.send(http.MethodGet, "/api/v1/customers/counts", customerNoRead, ""),
		http.StatusForbidden, "forbidden")
}

// countCoupons, listCoupons?state, revenue: mã vừa tạo đang chạy (giờ máy chủ của env); dòng có revenue 0; state lạ
// → 400.
func TestCountsAPI_Coupons(t *testing.T) {
	t.Parallel()
	e := newCouponEnv(t)
	e.createSale10()
	c := e.ok("countCoupons", e.do(http.MethodGet, "/api/v1/coupons/counts", couponSale, "", ""), http.StatusOK)
	if c["total"] != float64(1) || c["running"].(float64)+c["upcoming"].(float64)+c["ended"].(float64)+ //nolint:forcetypeassert // test
		c["disabled"].(float64) != 1 { //nolint:forcetypeassert // test
		t.Errorf("số mã: %v", c)
	}
	for _, st := range []string{"running", "upcoming", "ended"} {
		page := e.ok("state "+st, e.do(http.MethodGet, "/api/v1/coupons?state="+st, couponSale, "", ""), http.StatusOK)
		items, _ := page["items"].([]any)
		if float64(len(items)) != c[st] {
			t.Errorf("listCoupons?state=%s: %d dòng, số đếm %v", st, len(items), c[st])
		}
		for _, it := range items {
			if m, _ := it.(map[string]any); m["revenue"] != float64(0) {
				t.Errorf("revenue: %v", m)
			}
		}
	}
	expect(t, "state lạ", e.do(http.MethodGet, "/api/v1/coupons?state=soon", couponSale, "", ""), http.StatusBadRequest, "")
}

// getSalesDashboard có previous (kỳ liền trước cùng số ngày, cùng phạm vi Page): hôm 18/11 so với 17/11 (chín đơn).
func TestDashboardAPI_Previous(t *testing.T) {
	t.Parallel()
	staff, keys := testkit.OpenStaff(t), cfaccesstest.AccessKeyServer(t)
	tenant := staff.Tenant(t, "A")
	reportseed.NineOrders(reportseed.New(t, staff.Owner, tenant), "2026-11-17")
	staff.Grant(t, tenant, staff.User(t, tenant, "bc@elimaz.test", "active"), []string{"report.sales.read", "report.revenue.read"}, "all", "")
	srv := testServer(t, staff, keys, 0)
	body := mustOK(t, "dashboard", serveAs(srv, keys, http.MethodGet, "/api/v1/reports/sales/dashboard?from=2026-11-18&to=2026-11-18",
		"bc@elimaz.test", "", ""), http.StatusOK)
	prev, _ := body["previous"].(map[string]any)
	period, _ := prev["period"].(map[string]any)
	placed, _ := prev["placed"].(map[string]any)
	if period["from"] != "2026-11-17" || period["to"] != "2026-11-17" || placed["orders"] != float64(8) ||
		prev["avgGoodsAmount"] != float64(272857) {
		t.Errorf("previous: %v", prev)
	}
}

// countBalances, listBalances?stock và products (Task 597): quyền đúng kho (thiếu → 403, kho khác → 403); số tính trên
// mọi mã của kho; lowStock bằng số dòng stock=low; stock cùng onlyShort, stock lạ → 400; tổng theo mẫu của trang 1 dòng
// vẫn cộng đủ 3 mã của mẫu, kèm ảnh bìa; tenant khác 0.
func TestCountsAPI_Balances(t *testing.T) {
	t.Parallel()
	e := newInvAPIEnv(t)
	e.variant(e.w1, 2)
	e.variant(e.w1, 9)
	short := e.variant(e.w1, 1)
	e.variant(e.w2, 40)
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		if _, err := tx.Exec(t.Context(), `UPDATE inventory.stock_balances SET held = 3 WHERE variant_id = $1 AND warehouse_id = $2`,
			short, e.w1); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err := tx.Exec(t.Context(), `INSERT INTO catalog.product_images (tenant_id, product_id, file_id, position)
			VALUES ($1, $2, $3, 1)`, e.tenant, e.product, filestest.Image(t, tx, e.tenant, "product_image"))
		return err //nolint:wrapcheck // test
	})
	e.listUsers(false, "inventory.read")
	counts := "/api/v1/inventory/balances/counts?warehouseId="
	expect(t, "không có inventory.balance.read", e.do(http.MethodGet, counts+e.w1.String(), listCatalogOnly, "", ""),
		http.StatusForbidden, "forbidden")
	expect(t, "kho w2 bằng quyền kho w1", e.do(http.MethodGet, counts+e.w2.String(), listReaderW1, "", ""),
		http.StatusForbidden, "forbidden")
	c := mustOK(t, "countBalances w1", e.do(http.MethodGet, counts+e.w1.String(), listReaderW1, "", ""), http.StatusOK)
	want := map[string]any{
		"variants": float64(3), "availableUnits": float64(11), "availableVariants": float64(2), "heldUnits": float64(3),
		"lowStock": float64(1), "outOfStock": float64(0), "shortage": float64(1),
	}
	for k, v := range want {
		if c[k] != v {
			t.Errorf("countBalances %s = %v, muốn %v (%v)", k, c[k], v, c)
		}
	}
	base := "/api/v1/inventory/balances?warehouseId=" + e.w1.String()
	low := mustOK(t, "stock=low", e.do(http.MethodGet, base+"&stock=low", listReaderW1, "", ""), http.StatusOK)
	if items, _ := low["items"].([]any); len(items) != 1 {
		t.Errorf("stock=low: %v", low)
	}
	expect(t, "stock cùng onlyShort", e.do(http.MethodGet, base+"&stock=low&onlyShort=true", listReaderW1, "", ""),
		http.StatusBadRequest, "invalid_input")
	expect(t, "stock lạ", e.do(http.MethodGet, base+"&stock=x", listReaderW1, "", ""), http.StatusBadRequest, "bad_request")

	page := mustOK(t, "trang 1 dòng", e.do(http.MethodGet, base+"&limit=1", listReaderW1, "", ""), http.StatusOK)
	ps, _ := page["products"].([]any)
	if len(ps) != 1 {
		t.Fatalf("products của trang: %v", page)
	}
	p, _ := ps[0].(map[string]any)
	cover, _ := p["cover"].(map[string]any)
	if p["productId"] != e.product.String() || p["variantCount"] != float64(3) || p["onHand"] != float64(12) ||
		p["held"] != float64(3) || p["available"] != float64(9) || p["shortCount"] != float64(1) || p["discontinued"] != false ||
		cover == nil || cover["status"] != "ready" {
		t.Errorf("tổng theo mẫu phải cộng đủ 3 mã: %v", p)
	}

	b := mustOK(t, "tenant B", e.do(http.MethodGet, counts+e.w1.String(), listOtherB, "", ""), http.StatusOK)
	if b["variants"] != float64(0) || b["heldUnits"] != float64(0) {
		t.Errorf("tenant B thấy số dư của A: %v", b)
	}
}
