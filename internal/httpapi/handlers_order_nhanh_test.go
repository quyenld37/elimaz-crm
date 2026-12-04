package httpapi

import (
	"fmt"
	"net/http"
	"slices"
	"testing"
)

// Nhóm và loại hủy theo Nhanh qua HTTP (Task 635). Đủ ca của định nghĩa ở test của gói orderview, queries; ở đây là
// hình dạng JSON và nối tham số: countOrders trả 6 nhóm theo thứ tự (số, số cần xử lý, nhãn con) cộng lại bằng total và
// 4 loại hủy cộng lại bằng nhãn cancelled; listOrders trả cancelKind chỉ ở đơn đã hủy và lọc theo cancelKind; loại lạ →
// 400.
func TestOrderAPI_NhanhGroups(t *testing.T) {
	t.Parallel()
	e := newOrderReadEnv(t)
	e.grantCanceller()
	v := e.variant(e.shop.Seller, 1000000, 50)
	e.mustCreate("g1", m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0)))
	e.mustCreate("g2", withFields(m2Body("confirmed", fullAddr, 0, m2Line(v, 2, 0)), `"orderDiscount":500000`))
	oos := e.mustCreate("g3", m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0)))
	cus := e.mustCreate("g4", m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0)))
	mustOK(t, "hủy hết hàng", e.cancelOrder(orderCanceller, "h1", oos["id"], oos["version"], "out_of_stock", ""), http.StatusOK)
	mustOK(t, "khách hủy", e.cancelOrder(orderCanceller, "h2", cus["id"], cus["version"], "customer_changed_mind", ""), http.StatusOK)

	body := mustOK(t, "countOrders", e.get(orderViewer, "/api/v1/orders/counts"), http.StatusOK)
	labels := labelCounts(t, body)
	groups := countGroups(t, body)
	if c := groups["confirm"]; c.count != 1 || c.attention != 1 || !slices.Equal(c.labels,
		[]string{"draft", "new", "awaiting_discount_approval", "awaiting_customer", "out_of_stock"}) {
		t.Errorf("nhóm Xác nhận: %+v", c)
	}
	if p, c := groups["pack"], groups["cancel"]; p.count != 1 || p.attention != 0 || c.count != 2 || c.attention != 0 ||
		!slices.Equal(c.labels, []string{"cancel_requested", "cancelled"}) {
		t.Errorf("nhóm Đóng gói %+v, Hủy %+v", p, c)
	}
	kinds, kindSum := countKinds(body)
	if len(kinds) != 4 || kinds["customer"] != 1 || kinds["out_of_stock"] != 1 || kinds["system"] != 0 ||
		kinds["carrier"] != 0 || kindSum != labels["cancelled"] {
		t.Errorf("loại hủy %v, nhãn cancelled %v", kinds, labels["cancelled"])
	}

	lst := mustOK(t, "lọc hết hàng", e.get(orderViewer, "/api/v1/orders?cancelKind=out_of_stock"), http.StatusOK)
	if codes := listCodes(t, lst); !slices.Equal(codes, []string{fmt.Sprint(oos["code"])}) {
		t.Errorf("lọc cancelKind=out_of_stock: %v", codes)
	}
	two := mustOK(t, "hai loại", e.get(orderViewer, "/api/v1/orders?cancelKind=customer&cancelKind=out_of_stock"), http.StatusOK)
	if n := len(listCodes(t, two)); n != 2 {
		t.Errorf("lọc hai loại hủy: %d đơn, muốn 2", n)
	}
	all := mustOK(t, "danh sách", e.get(orderViewer, "/api/v1/orders"), http.StatusOK)
	for _, it := range all["items"].([]any) { //nolint:forcetypeassert // test
		m, _ := it.(map[string]any)
		want := map[any]any{oos["code"]: "out_of_stock", cus["code"]: "customer"}[m["code"]]
		if m["cancelKind"] != want {
			t.Errorf("đơn %v (%v): cancelKind %v, muốn %v", m["code"], m["label"], m["cancelKind"], want)
		}
	}
	expect(t, "loại hủy lạ", e.get(orderViewer, "/api/v1/orders?cancelKind=la"), http.StatusBadRequest, "")
}

// countGroup là một nhóm của OrderCounts.groups.
type countGroup struct {
	count, attention float64
	labels           []string
}

// countGroups đọc groups của OrderCounts; đòi đủ 6 nhóm đúng thứ tự và tổng số nhóm bằng total.
func countGroups(t *testing.T, body map[string]any) map[string]countGroup {
	t.Helper()
	out := map[string]countGroup{}
	var order []string
	var sum float64
	items, _ := body["groups"].([]any)
	for _, it := range items {
		m, _ := it.(map[string]any)
		g := countGroup{}
		g.count, _ = m["count"].(float64)
		g.attention, _ = m["attention"].(float64)
		ls, _ := m["labels"].([]any)
		for _, l := range ls {
			g.labels = append(g.labels, fmt.Sprint(l))
		}
		order = append(order, fmt.Sprint(m["group"]))
		out[fmt.Sprint(m["group"])] = g
		sum += g.count
	}
	if !slices.Equal(order, []string{"confirm", "pack", "ship", "done", "returns", "cancel"}) || sum != body["total"] {
		t.Fatalf("nhóm %v, tổng nhóm %v, total %v", order, sum, body["total"])
	}
	return out
}

// countKinds đọc cancelKinds của OrderCounts thành map loại → số, kèm tổng.
func countKinds(body map[string]any) (map[string]float64, float64) {
	out := map[string]float64{}
	var sum float64
	items, _ := body["cancelKinds"].([]any)
	for _, it := range items {
		m, _ := it.(map[string]any)
		n, _ := m["count"].(float64)
		out[fmt.Sprint(m["kind"])] = n
		sum += n
	}
	return out, sum
}
