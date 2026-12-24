package httpapi

import (
	"fmt"
	"net/http"
	"net/url"
	"testing"
)

// statusGroups đọc statusGroups của OrderCounts thành "nhóm=số" theo thứ tự trả về; nil khi không có trường.
func statusGroups(body map[string]any) []string {
	items, ok := body["statusGroups"].([]any)
	if !ok {
		return nil
	}
	out := make([]string, 0, len(items))
	for _, it := range items {
		m, _ := it.(map[string]any)
		out = append(out, fmt.Sprintf("%v=%v", m["group"], m["count"]))
	}
	return out
}

// statusGroup, orderType của listOrders và countOrders (plan TQ-2): statusGroups chỉ có khi gửi createdFrom (đủ 4 nhóm,
// cả khi q không khớp đơn nào); danh sách lọc nhóm khớp số đếm; giá trị lạ → 400 invalid_input.
func TestOrderAPI_StatusGroup(t *testing.T) {
	t.Parallel()
	e := newOrderReadEnv(t)
	v := e.variant(e.shop.Seller, 1000000, 50)
	fresh := e.mustCreatePending("g1", withFields(m2Body("new", fullAddr, 0, m2Line(v, 1, 0)), `"orderDiscount":500000`))
	e.mustCreate("g2", m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0)))
	e.mustCreate("g3", m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0)))

	since := "createdFrom=" + url.QueryEscape("2020-01-01T00:00:00+07:00")
	want := "[new=1 packing=2 shipping=0 cancelled_returned=0]"
	all := mustOK(t, "countOrders", e.get(orderViewer, "/api/v1/orders/counts?orderType=ship&"+since), http.StatusOK)
	if got := fmt.Sprint(statusGroups(all)); got != want {
		t.Errorf("statusGroups %s, muốn %s", got, want)
	}
	if got := statusGroups(mustOK(t, "không createdFrom", e.get(orderViewer, "/api/v1/orders/counts"), http.StatusOK)); got != nil {
		t.Errorf("không gửi createdFrom mà có statusGroups: %v", got)
	}
	empty := mustOK(t, "q không khớp", e.get(orderViewer, "/api/v1/orders/counts?q=DH9999999&"+since), http.StatusOK)
	if got := fmt.Sprint(statusGroups(empty)); got != "[new=0 packing=0 shipping=0 cancelled_returned=0]" {
		t.Errorf("q không khớp: %s", got)
	}

	list := mustOK(t, "listOrders", e.get(orderViewer, "/api/v1/orders?statusGroup=new&orderType=ship&"+since), http.StatusOK)
	if codes := listCodes(t, list); len(codes) != 1 || codes[0] != fresh["code"] {
		t.Errorf("lọc nhóm new: %v", codes)
	}
	packing := mustOK(t, "packing", e.get(orderViewer, "/api/v1/orders?statusGroup=packing"), http.StatusOK)
	if n := len(listCodes(t, packing)); n != 2 {
		t.Errorf("lọc nhóm packing: %d dòng, muốn 2", n)
	}
	exchange := mustOK(t, "exchange", e.get(orderViewer, "/api/v1/orders?orderType=exchange"), http.StatusOK)
	if n := len(listCodes(t, exchange)); n != 0 {
		t.Errorf("đơn đổi: %d dòng, muốn 0", n)
	}
	for _, path := range []string{
		"/api/v1/orders?statusGroup=la", "/api/v1/orders?orderType=la",
		"/api/v1/orders/counts?statusGroup=la", "/api/v1/orders/counts?orderType=la",
	} {
		expect(t, path, e.get(orderViewer, path), http.StatusBadRequest, "invalid_input")
	}
}
