package httpapi

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/google/uuid"
)

// Đơn trả hàng qua API (ADR-52): createReturn có returnFee → phiếu trỏ đơn trả; getOrder, listOrders?orderType trả kind,
// đơn gốc, thu người nhận âm; đơn gốc trả returnOrders; phí quá tiền hàng → 400; hủy, xóa đơn trả → 422 invalid_transition;
// audit có phí, không có lý do trả.
func TestReturnOrderAPI(t *testing.T) {
	t.Parallel()
	e := newReturnAPIEnv(t)
	o := e.deliveredAPIOrder("d1", e.variant(e.shop.Seller, 250000, 3))
	path := fmt.Sprintf("/api/v1/orders/%s/returns", o["id"])
	body := `{"kind":"customer_return","reason":"khách đổi ý","returnFee":%d,"lines":[{"orderItemId":"` + firstItem(o) + `","qty":1}]}`
	expect(t, "phí quá tiền hàng", e.returnPost(returnSale, "r0", path, fmt.Sprintf(body, 250001)), http.StatusBadRequest,
		"invalid_input")
	rec := e.returnPost(returnSale, "r1", path, fmt.Sprintf(body, 20000))
	r := decodeJSON(t, rec)
	if rec.Code != http.StatusCreated || r["returnFee"] != float64(20000) || r["refundAmount"] != float64(230000) ||
		r["returnOrderId"] == nil || r["returnOrderCode"] == nil {
		t.Fatalf("createReturn: %d %s", rec.Code, rec.Body.String())
	}
	id := r["returnOrderId"].(string)
	get := func(path string) map[string]any {
		rec := serveAs(e.srv, e.keys, http.MethodGet, path, orderViewer, "", "")
		if rec.Code != http.StatusOK {
			t.Fatalf("%s: %d %s", path, rec.Code, rec.Body.String())
		}
		return decodeJSON(t, rec)
	}
	page := get("/api/v1/orders?orderType=customer_return")["items"].([]any)
	if len(page) != 1 {
		t.Fatalf("danh sách đơn trả: %v", page)
	}
	ro := get("/api/v1/orders/" + id)
	for name, got := range map[string]map[string]any{"chi tiết": ro, "danh sách": page[0].(map[string]any)} {
		if got["id"] != id || got["kind"] != "customer_return" || got["label"] != "shipping" || got["sourceOrderId"] != o["id"] ||
			got["sourceOrderCode"] != o["code"] || got["collectAmount"] != float64(-230000) || got["codAmount"] != float64(0) {
			t.Errorf("%s đơn trả: %v", name, got)
		}
	}
	src := get("/api/v1/orders/" + o["id"].(string))
	if refs, _ := src["returnOrders"].([]any); len(refs) != 1 || refs[0].(map[string]any)["id"] != id || src["kind"] != nil ||
		src["collectAmount"] != nil {
		t.Errorf("đơn gốc: %v", src)
	}
	expect(t, "sửa đơn trả", e.patchOrder(returnSale, "e1", id, fmt.Sprintf(`{"version":%v,"carrierNote":"x"}`, ro["version"])),
		http.StatusUnprocessableEntity, "invalid_transition")
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'order.return.create'
		AND (after->>'returnFee')::bigint = 20000 AND after->>'returnOrderId' = $1 AND after::text NOT LIKE '%khách đổi ý%'`, id); n != 1 {
		t.Errorf("audit: %d dòng", n)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders WHERE id = $1 AND version = 1`, uuid.MustParse(id)); n != 1 {
		t.Error("đơn trả đổi sau lệnh bị từ chối")
	}
}
