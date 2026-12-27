package httpapi

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/inventory/invtest"
)

// Người dùng của Task M2-24: sale (vai trò mẫu: đọc, sửa, xác nhận đơn), người không có order.read.
const (
	readSale   = "ban-hang-m224@elimaz.test"
	readNoPerm = "khong-xem-don@elimaz.test"
)

func newOrderReadEnv(t *testing.T) *orderAPIEnv {
	t.Helper()
	e := newOrderConfirmEnv(t)
	e.staff.Grant(t, e.shop.Tenant, e.staff.User(t, e.shop.Tenant, readSale, "active"), rolePerms(t, "sale"), "all", "")
	e.staff.Grant(t, e.shop.Tenant, e.staff.User(t, e.shop.Tenant, readNoPerm, "active"), []string{"customer.read"}, "all", "")
	return e
}

func (e *orderAPIEnv) get(email, path string) *httptest.ResponseRecorder {
	return serveAs(e.srv, e.keys, http.MethodGet, path, email, "", "")
}

// soleListRow gọi GET /orders?limit=10 (người chỉ xem), đòi 200 và đúng một dòng, trả dòng đó.
func (e *orderAPIEnv) soleListRow() map[string]any {
	e.t.Helper()
	rec := e.get(orderViewer, "/api/v1/orders?limit=10")
	items, _ := decodeJSON(e.t, rec)["items"].([]any)
	if rec.Code != http.StatusOK || len(items) != 1 {
		e.t.Fatalf("danh sách: %d %s", rec.Code, rec.Body.String())
	}
	row, _ := items[0].(map[string]any)
	return row
}

func listCodes(t *testing.T, body map[string]any) []string {
	t.Helper()
	items, _ := body["items"].([]any)
	out := make([]string, 0, len(items))
	for _, it := range items {
		out = append(out, fmt.Sprint(it.(map[string]any)["code"]))
	}
	return out
}

// listOrders qua HTTP: lọc nhãn, kênh, q (mã), phân trang bằng nextCursor; nhãn vận đơn lọc được (M3); q 2 chữ
// số → 422 query_too_short; con trỏ hỏng → 400 invalid_input; không có order.read → 403.
func TestOrderRead_List(t *testing.T) {
	t.Parallel()
	e := newOrderReadEnv(t)
	v := e.variant(e.shop.Seller, 1000000, 50)
	o1 := e.mustCreate("l1", m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0)))
	o2 := e.mustCreatePending("l2", withFields(m2Body("new", fullAddr, 0, m2Line(v, 2, 0)), `"orderDiscount":500000`))
	o3 := e.mustCreate("l3", m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0)))

	rec := e.get(orderViewer, "/api/v1/orders?label=awaiting_discount_approval")
	body := decodeJSON(t, rec)
	if rec.Code != http.StatusOK || strings.Join(listCodes(t, body), ",") != o2["code"] {
		t.Fatalf("lọc nhãn chờ duyệt: %d %s", rec.Code, rec.Body.String())
	}
	item := body["items"].([]any)[0].(map[string]any)
	if item["label"] != "awaiting_discount_approval" || item["customerName"] != "Chị Lan" || item["itemCount"] != float64(2) ||
		item["shipPhone"] != "+84901234567" || item["channel"] != "manual" || item["pendingReason"] != "discount_approval" {
		t.Errorf("dòng danh sách: %v", item)
	}
	rec = e.get(orderViewer, "/api/v1/orders?channel=manual&limit=2")
	page1 := decodeJSON(t, rec)
	next, _ := page1["nextCursor"].(string)
	if rec.Code != http.StatusOK || strings.Join(listCodes(t, page1), ",") != fmt.Sprint(o3["code"], ",", o2["code"]) || next == "" {
		t.Fatalf("trang 1: %d %s", rec.Code, rec.Body.String())
	}
	rec = e.get(orderViewer, "/api/v1/orders?channel=manual&limit=2&cursor="+url.QueryEscape(next))
	page2 := decodeJSON(t, rec)
	if rec.Code != http.StatusOK || strings.Join(listCodes(t, page2), ",") != o1["code"] || page2["nextCursor"] != nil {
		t.Fatalf("trang 2: %d %s", rec.Code, rec.Body.String())
	}
	rec = e.get(orderViewer, "/api/v1/orders?q="+fmt.Sprint(o1["code"]))
	if got := listCodes(t, decodeJSON(t, rec)); rec.Code != http.StatusOK || len(got) != 1 || got[0] != o1["code"] {
		t.Errorf("q mã đơn: %d %s", rec.Code, rec.Body.String())
	}
	// M3 (Task M3-28): nhãn vận đơn lọc được (trước 422); không đơn nào có vận đơn → rỗng.
	rec = e.get(orderViewer, "/api/v1/orders?label=shipping")
	if got := listCodes(t, decodeJSON(t, rec)); rec.Code != http.StatusOK || len(got) != 0 {
		t.Errorf("nhãn vận đơn: %d %s", rec.Code, rec.Body.String())
	}
	expect(t, "q 2 chữ số", e.get(orderViewer, "/api/v1/orders?q=56"), http.StatusUnprocessableEntity, "query_too_short")
	expect(t, "con trỏ hỏng", e.get(orderViewer, "/api/v1/orders?cursor=abc"), http.StatusBadRequest, "invalid_input")
	expect(t, "không order.read", e.get(readNoPerm, "/api/v1/orders"), http.StatusForbidden, "forbidden")
}

// getOrder chi tiết (Task M2-24): khách, người tạo (tên), phạm vi sửa, mảng cảnh báo, phiếu trả; không có order.read →
// 403.
func TestOrderRead_Detail(t *testing.T) {
	t.Parallel()
	e := newOrderReadEnv(t)
	v := e.variant(e.shop.Seller, 250000, 5)
	o := e.mustCreate("d1", m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0)))
	rec := e.get(orderViewer, "/api/v1/orders/"+fmt.Sprint(o["id"]))
	d := decodeJSON(t, rec)
	if rec.Code != http.StatusOK {
		t.Fatalf("getOrder: %d %s", rec.Code, rec.Body.String())
	}
	c, _ := d["customer"].(map[string]any)
	created, _ := d["createdBy"].(map[string]any)
	scope, _ := d["editScope"].(map[string]any)
	if c == nil || c["fullName"] != "Chị Lan" || c["id"] != o["customerId"] || c["rootId"] != o["customerId"] || c["stats"] == nil {
		t.Errorf("khách: %v", d["customer"])
	}
	if created == nil || created["name"] != orderClerk {
		t.Errorf("người tạo: %v", d["createdBy"])
	}
	if scope == nil || scope["lines"] != true || scope["shipping"] != true || d["label"] != "confirmed" {
		t.Errorf("phạm vi sửa, nhãn: %v %v", scope, d["label"])
	}
	if w, ok := d["warnings"].([]any); !ok || len(w) != 0 {
		t.Errorf("cảnh báo: %v", d["warnings"])
	}
	if r, ok := d["returns"].([]any); !ok || len(r) != 0 {
		t.Errorf("phiếu trả: %v", d["returns"])
	}
	expect(t, "không order.read", e.get(readNoPerm, "/api/v1/orders/"+fmt.Sprint(o["id"])), http.StatusForbidden, "forbidden")
}

// Lịch sử thao tác và ghi chú qua HTTP: tạo (lên đơn) → xác nhận (sale) → ghi chú (sale) → timeline có 3 mục mới nhất
// trước, tên người làm; audit của ghi chú không thành mục sửa và không chép nội dung; ghi chú thân trắng → 400; không
// order.read → 403; người chỉ xem không ghi chú được (order.update) → 403.
func TestOrderRead_TimelineNotes(t *testing.T) {
	t.Parallel()
	e := newOrderReadEnv(t)
	v := e.variant(e.shop.Seller, 250000, 5)
	o := e.mustCreate("t1", m2Body("new", fullAddr, 0, m2Line(v, 1, 0)))
	id := fmt.Sprint(o["id"])
	e.mustAction(readSale, "t2", id, "confirm", versionBody(o["version"]))
	rec := e.orderAction(readSale, "t3", id, "notes", `{"body":"Khách hẹn gọi 0901234567"}`)
	note := decodeJSON(t, rec)
	if rec.Code != http.StatusCreated || note["body"] != "Khách hẹn gọi 0901234567" ||
		note["author"].(map[string]any)["name"] != readSale {
		t.Fatalf("addOrderNote: %d %s", rec.Code, rec.Body.String())
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'order.add_note' AND entity_id = $1
		AND after::text NOT LIKE '%0901234567%'`, id); n != 1 {
		t.Errorf("audit order.add_note: %d", n)
	}
	expect(t, "thân trắng", e.orderAction(readSale, "t4", id, "notes", `{"body":"   "}`), http.StatusBadRequest, "invalid_input")
	expect(t, "chỉ xem không ghi chú", e.orderAction(orderViewer, "t5", id, "notes", `{"body":"x"}`), http.StatusForbidden, "")
	expect(t, "ghi chú đơn không có", e.orderAction(readSale, "t6", uuid.NewString(), "notes", `{"body":"x"}`),
		http.StatusNotFound, "not_found")

	rec = e.get(orderViewer, "/api/v1/orders/"+id+"/timeline")
	tl := decodeJSON(t, rec)
	items, _ := tl["items"].([]any)
	if rec.Code != http.StatusOK || len(items) != 3 {
		t.Fatalf("timeline: %d %s", rec.Code, rec.Body.String())
	}
	want := []struct{ kind, actor, to string }{{"note", readSale, ""}, {"status", readSale, "confirmed"}, {"status", orderClerk, "new"}}
	for i, w := range want {
		it := items[i].(map[string]any)
		actor, _ := it["actor"].(map[string]any)
		sum, _ := it["summary"].(map[string]any)
		if it["kind"] != w.kind || actor == nil || actor["name"] != w.actor || (w.to != "" && sum["to"] != w.to) {
			t.Errorf("mục %d: %v, muốn %+v", i, it, w)
		}
	}
	expect(t, "timeline không order.read", e.get(readNoPerm, "/api/v1/orders/"+id+"/timeline"), http.StatusForbidden, "forbidden")
	expect(t, "timeline đơn không có", e.get(orderViewer, "/api/v1/orders/"+uuid.NewString()+"/timeline"),
		http.StatusNotFound, "not_found")
}

// PQ08: đơn của tenant B → 404 ở getOrder, timeline, ghi chú (không lộ là có); danh sách của A không có đơn của B.
func TestOrderRead_TenantIsolation(t *testing.T) {
	t.Parallel()
	e := newOrderReadEnv(t)
	vA := e.variant(e.shop.Seller, 250000, 5)
	oA := e.mustCreate("a1", orderBody(0, line(vA, 1)))
	tenantB := e.staff.Tenant(t, "B")
	var shopB *invtest.Shop
	e.staff.Exec(t, tenantB, func(tx pgx.Tx) error {
		shopB = invtest.NewShop(t, tx, tenantB)
		return nil
	})
	const clerkB = "len-don-b@elimaz.test"
	e.staff.Grant(t, tenantB, e.staff.User(t, tenantB, clerkB, "active"), []string{"order.create", "order.read"}, "all", "")
	var vB uuid.UUID
	e.staff.Exec(t, tenantB, func(tx pgx.Tx) error {
		vB = shopB.Variant(t, tx, shopB.Seller, 100000, 5)
		return nil
	})
	rec := serveAs(e.srv, e.keys, http.MethodPost, "/api/v1/orders", clerkB, "b1", orderBody(0, line(vB, 1)))
	if rec.Code != http.StatusCreated {
		t.Fatalf("đơn của B: %d %s", rec.Code, rec.Body.String())
	}
	oB := decodeJSON(t, rec)
	idB := fmt.Sprint(oB["id"])
	expect(t, "getOrder đơn B", e.get(orderViewer, "/api/v1/orders/"+idB), http.StatusNotFound, "not_found")
	expect(t, "timeline đơn B", e.get(orderViewer, "/api/v1/orders/"+idB+"/timeline"), http.StatusNotFound, "not_found")
	expect(t, "ghi chú đơn B", e.orderAction(readSale, "n1", idB, "notes", `{"body":"x"}`), http.StatusNotFound, "not_found")
	rec = e.get(orderViewer, "/api/v1/orders")
	if got := listCodes(t, decodeJSON(t, rec)); rec.Code != http.StatusOK || len(got) != 1 || got[0] != oA["code"] {
		t.Errorf("danh sách của A: %d %v", rec.Code, got)
	}
	if n := e.staff.CountIn(t, tenantB, "SELECT count(*) FROM ord.order_notes"); n != 0 {
		t.Errorf("ghi chú lọt vào đơn B: %d", n)
	}
}

// DH06 qua HTTP (Task 77, 78 thật): tạo (lên đơn) → PATCH địa chỉ và số lượng (sale) → hủy có lý do, ghi chú (người hủy)
// → timeline mới nhất trước: hủy (lý do), sửa (lines, shipAddress "changed", tên người sửa), tạo; không địa chỉ, SĐT cũ
// hay mới trong timeline; getOrder trả cancelReason, cancelNote của lần hủy.
func TestOrderRead_EditCancelTimeline(t *testing.T) {
	t.Parallel()
	e := newOrderReadEnv(t)
	e.grantCanceller()
	v := e.variant(e.shop.Seller, 250000, 5)
	o := e.mustCreate("ec1", m2Body("new", fullAddr, 0, m2Line(v, 1, 0)))
	id := fmt.Sprint(o["id"])
	newAddr := `{"name":"Chị Lan","phone":"0987654321","line":"99 Hai Bà Trưng","provinceCode":"T01","wardCode":"T01001"}`
	rec := e.patchOrder(readSale, "ec2", id, fmt.Sprintf(`{"version":%v,"shipAddress":%s,"lines":[{"itemId":"%v",`+
		`"variantId":"%s","qty":2}]}`, o["version"], newAddr, firstItemID(t, o), v))
	edited := decodeJSON(t, rec)
	if rec.Code != http.StatusOK {
		t.Fatalf("sửa: %d %s", rec.Code, rec.Body.String())
	}
	if rec = e.cancelOrder(orderCanceller, "ec3", id, edited["version"], "wrong_info", "Khách nhầm địa chỉ"); rec.Code != http.StatusOK {
		t.Fatalf("hủy: %d %s", rec.Code, rec.Body.String())
	}

	rec = e.get(orderViewer, "/api/v1/orders/"+id+"/timeline")
	items, _ := decodeJSON(t, rec)["items"].([]any)
	if rec.Code != http.StatusOK || len(items) != 3 {
		t.Fatalf("timeline: %d %s", rec.Code, rec.Body.String())
	}
	checkTimelineItems(t, items, []timelineItemWant{
		{"status", orderCanceller, map[string]any{"to": "cancelled", "reason": "wrong_info"}},
		{"edit", readSale, map[string]any{"action": "order.update", "lines": "changed", "shipAddress": "changed"}},
		{"status", orderClerk, map[string]any{"to": "new"}},
	})
	for _, pii := range []string{"0901234567", "0987654321", "Lê Lợi", "Hai Bà Trưng", "Chị Lan", "nhầm địa chỉ"} {
		if strings.Contains(rec.Body.String(), pii) {
			t.Errorf("timeline lộ %q: %s", pii, rec.Body.String())
		}
	}

	rec = e.get(orderViewer, "/api/v1/orders/"+id)
	d := decodeJSON(t, rec)
	if rec.Code != http.StatusOK || d["status"] != "cancelled" || d["cancelReason"] != "wrong_info" ||
		d["cancelNote"] != "Khách nhầm địa chỉ" || d["cancelledAt"] == nil {
		t.Errorf("getOrder sau hủy: %d %s", rec.Code, rec.Body.String())
	}
}

// listOrders trả cancelReason của đơn hủy (Task 564, N1: màn đọc "Khách hủy / Hết hàng / Hệ thống hủy" từ lý do); đơn
// chưa hủy không có trường này; đơn hủy ở người bán/tenant khác không lọt vào.
func TestOrderRead_ListCancelReason(t *testing.T) {
	t.Parallel()
	e := newOrderReadEnv(t)
	e.grantCanceller()
	v := e.variant(e.shop.Seller, 250000, 5)
	live := e.mustCreate("cr1", m2Body("new", fullAddr, 0, m2Line(v, 1, 0)))
	gone := e.mustCreate("cr2", m2Body("new", fullAddr, 0, m2Line(v, 1, 0)))
	if rec := e.cancelOrder(orderCanceller, "cr3", fmt.Sprint(gone["id"]), gone["version"], "out_of_stock", ""); rec.Code != http.StatusOK {
		t.Fatalf("hủy: %d %s", rec.Code, rec.Body.String())
	}
	rec := e.get(orderViewer, "/api/v1/orders?limit=10")
	items, _ := decodeJSON(t, rec)["items"].([]any)
	if rec.Code != http.StatusOK || len(items) != 2 {
		t.Fatalf("danh sách: %d %s", rec.Code, rec.Body.String())
	}
	for _, it := range items {
		row := it.(map[string]any)
		switch row["code"] {
		case gone["code"]:
			if row["label"] != "cancelled" || row["cancelReason"] != "out_of_stock" {
				t.Errorf("đơn hủy: %v", row)
			}
		case live["code"]:
			if _, has := row["cancelReason"]; has {
				t.Errorf("đơn chưa hủy không được có cancelReason: %v", row)
			}
		}
	}
}

// timelineItemWant: một mục TimelineItem mong đợi: loại, tên người làm, các khóa summary (mục edit: đúng bằng các khóa đó).
type timelineItemWant struct {
	kind, actor string
	sum         map[string]any
}

func checkTimelineItems(t *testing.T, items []any, want []timelineItemWant) {
	t.Helper()
	for i, w := range want {
		it := items[i].(map[string]any)
		actor, _ := it["actor"].(map[string]any)
		sum, _ := it["summary"].(map[string]any)
		if it["kind"] != w.kind || actor == nil || actor["name"] != w.actor {
			t.Errorf("mục %d: %v, muốn %s của %s", i, it, w.kind, w.actor)
		}
		for k, v := range w.sum {
			if sum[k] != v {
				t.Errorf("mục %d summary[%s] = %v, muốn %v (%v)", i, k, sum[k], v, sum)
			}
		}
		if w.kind == "edit" && len(sum) != len(w.sum) {
			t.Errorf("mục sửa có trường thừa: %v", sum)
		}
	}
}

// listItemOf trả dòng của đơn id trong GET /api/v1/orders (không lọc).
func (e *orderAPIEnv) listItemOf(id any) map[string]any {
	e.t.Helper()
	body := mustOK(e.t, "listOrders", e.get(orderViewer, "/api/v1/orders"), http.StatusOK)
	items, _ := body["items"].([]any)
	for _, it := range items {
		if m, _ := it.(map[string]any); m["id"] == id {
			return m
		}
	}
	e.t.Fatalf("danh sách không có đơn %v", id)
	return nil
}

// Dòng danh sách có dòng sản phẩm (PR 4 của plan đơn hàng máy chủ): đơn 3 món → lines đủ 3 theo thứ tự, đúng qty,
// unitPrice, lineDiscount, tên và SKU; discountTotal bằng tổng giảm; có shipAddress, carrierNote; đơn thường không có
// labelBefore; lọc variantId, trackingCode qua tham số.
func TestOrderAPI_ListLines(t *testing.T) {
	t.Parallel()
	e := newOrderAPIEnv(t)
	e.m2Prepare()
	v1, v2, v3 := e.variant(e.shop.Seller, 250000, 9), e.variant(e.shop.Seller, 180000, 9), e.variant(e.shop.Seller, 90000, 9)
	o := e.mustCreate("c1", withFields(m2Body("confirmed", fullAddr, 0, m2Line(v1, 2, 20000), m2Line(v2, 1, 0), m2Line(v3, 3, 0)),
		`"carrierNote":"Gọi trước khi giao"`))
	other := e.mustCreate("c2", m2Body("confirmed", fullAddr, 0, m2Line(v2, 1, 0)))
	it := e.listItemOf(o["id"])
	lines, _ := it["lines"].([]any)
	if len(lines) != 3 || it["lineCount"] != float64(3) {
		t.Fatalf("lines: %v, lineCount %v", it["lines"], it["lineCount"])
	}
	for i, want := range []struct {
		qty, price, discount float64
	}{{2, 250000, 20000}, {1, 180000, 0}, {3, 90000, 0}} {
		l, _ := lines[i].(map[string]any)
		if l["qty"] != want.qty || l["unitPrice"] != want.price || l["lineDiscount"] != want.discount || l["name"] == "" ||
			l["name"] == nil || l["sku"] == "" || l["sku"] == nil {
			t.Errorf("dòng %d: %v, mong qty %v, unitPrice %v, lineDiscount %v", i+1, l, want.qty, want.price, want.discount)
		}
	}
	addr, _ := it["shipAddress"].(map[string]any)
	if it["discountTotal"] != float64(20000) || it["discountTotal"] != o["discountTotal"] || addr["name"] != "Chị Lan" ||
		addr["line"] != "12 Lê Lợi" || addr["provinceCode"] != "T01" || addr["provinceName"] != "Thành phố Thử Một" ||
		addr["wardCode"] != "T01001" || addr["wardName"] != "Phường Bến Thử" || it["carrierNote"] != "Gọi trước khi giao" ||
		it["labelBefore"] != nil {
		t.Errorf("dòng danh sách: discountTotal %v, shipAddress %v, carrierNote %v, labelBefore %v", it["discountTotal"],
			it["shipAddress"], it["carrierNote"], it["labelBefore"])
	}
	if x := e.listItemOf(other["id"]); x["carrierNote"] != nil || x["discountTotal"] != float64(0) {
		t.Errorf("đơn không ghi chú, không giảm: carrierNote %v, discountTotal %v", x["carrierNote"], x["discountTotal"])
	}
	// Mã xã không còn trong danh mục: vẫn trả mã, không có wardName; tên tỉnh vẫn tra được.
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `UPDATE ord.orders SET ship_address = jsonb_set(ship_address, '{wardCode}', '"KHONGCO"')
			WHERE id = $1`, other["id"])
		return err //nolint:wrapcheck // test
	})
	if a, _ := e.listItemOf(other["id"])["shipAddress"].(map[string]any); a["wardCode"] != "KHONGCO" || a["wardName"] != nil ||
		a["provinceName"] != "Thành phố Thử Một" {
		t.Errorf("mã xã lạ: %v, mong có wardCode, không wardName, còn provinceName", a)
	}

	// getOrder (chi tiết đơn, phiếu in) trả cùng tên tỉnh, xã như dòng danh sách.
	for id, ward := range map[any]any{o["id"]: "Phường Bến Thử", other["id"]: nil} {
		d := mustOK(t, "getOrder", e.get(orderViewer, fmt.Sprintf("/api/v1/orders/%v", id)), http.StatusOK)
		if a, _ := d["shipAddress"].(map[string]any); a["provinceName"] != "Thành phố Thử Một" || a["wardName"] != ward {
			t.Errorf("getOrder: shipAddress %v, mong provinceName và wardName %v", a, ward)
		}
	}

	byVariant := mustOK(t, "lọc variantId", e.get(orderViewer, fmt.Sprintf("/api/v1/orders?variantId=%s", v1)), http.StatusOK)
	if codes := listCodes(t, byVariant); len(codes) != 1 || codes[0] != o["code"] {
		t.Errorf("lọc variantId: %v, mong chỉ %v", codes, o["code"])
	}
	counts := labelCounts(t, mustOK(t, "đếm variantId", e.get(orderViewer, fmt.Sprintf("/api/v1/orders/counts?variantId=%s", v2)), http.StatusOK))
	if counts["confirmed"] != 2 {
		t.Errorf("đếm theo variantId v2: %v, mong confirmed 2", counts)
	}
	byTracking := mustOK(t, "lọc trackingCode", e.get(orderViewer, "/api/v1/orders?trackingCode=KHONGCO"), http.StatusOK)
	if codes := listCodes(t, byTracking); len(codes) != 0 {
		t.Errorf("mã vận đơn lạ: %v, mong rỗng", codes)
	}
	expect(t, "trackingCode quá dài", e.get(orderViewer, "/api/v1/orders?trackingCode="+strings.Repeat("A", 65)),
		http.StatusBadRequest, "bad_request")
}

// Đơn 25 món → lines chỉ 20 dòng đầu, lineCount vẫn 25, itemCount là tổng số lượng.
func TestOrderAPI_ListLinesCap(t *testing.T) {
	t.Parallel()
	e := newOrderAPIEnv(t)
	e.m2Prepare()
	items := make([]string, 0, 25)
	for i := range 25 {
		items = append(items, m2Line(e.variant(e.shop.Seller, int64(10000*(i+1)), 5), 1, 0))
	}
	o := e.mustCreate("c1", m2Body("confirmed", fullAddr, 0, items...))
	it := e.listItemOf(o["id"])
	lines, _ := it["lines"].([]any)
	if len(lines) != 20 || it["lineCount"] != float64(25) || it["itemCount"] != float64(25) {
		t.Fatalf("%d dòng, lineCount %v, itemCount %v; mong 20, 25, 25", len(lines), it["lineCount"], it["itemCount"])
	}
	first, _ := lines[0].(map[string]any)
	last, _ := lines[19].(map[string]any)
	if first["unitPrice"] != float64(10000) || last["unitPrice"] != float64(200000) {
		t.Errorf("dòng đầu %v, dòng thứ 20 %v: mong đơn giá 10.000 và 200.000 (đúng thứ tự dòng)", first, last)
	}
}
