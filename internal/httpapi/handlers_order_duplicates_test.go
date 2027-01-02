package httpapi

import (
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// orderDupResolver có order.read, order.duplicates.resolve.
const orderDupResolver = "xu-ly-trung@elimaz.test"

// detectDuplicates giao sự kiện order.created của đơn id cho consumer order_duplicates (như worker, crm_app).
func (e *orderAPIEnv) detectDuplicates(id any) {
	e.t.Helper()
	oid := uuid.MustParse(fmt.Sprint(id))
	ev := events.StoredEvent{
		ID: uuid.New(), TenantID: e.shop.Tenant, AggregateType: "order", AggregateID: oid.String(), Seq: 1,
		Topic:   order.TopicOrderCreated,
		Payload: []byte(`{"orderId":"` + oid.String() + `","sellerId":"` + e.shop.Seller.String() + `"}`),
	}
	if err := tenancy.WithTenant(e.t.Context(), e.staff.App, e.shop.Tenant, func(tx pgx.Tx) error {
		return order.DuplicatesConsumer{Now: time.Now}.Handle(e.t.Context(), ev, tx)
	}); err != nil {
		e.t.Fatal(err)
	}
}

// Ba operation đơn trùng qua API: check (order.create) trả hai đơn cùng SĐT, cùng biến thể; list (order.read) một cặp
// matchedBy phone; cả ba trả người phụ trách (careBy: mã, tên hiển thị; Task M2-24) của đơn có người phụ trách; resolve
// (order.duplicates.resolve) cancel_other thiếu version → 400, version cũ → 409 version_conflict (Task 432); đúng version
// → 200 resolution cancelled, đơn kia cancelled, audit; gửi lại cùng khóa → cùng kết quả; khóa khác → 422 invalid_transition; không quyền → 403; cặp không có → 404;
// con trỏ hỏng → 400.
func TestOrderAPI_Duplicates(t *testing.T) {
	t.Parallel()
	e := newOrderAPIEnv(t)
	e.m2Prepare()
	r := e.staff.User(t, e.shop.Tenant, orderDupResolver, "active")
	e.staff.Grant(t, e.shop.Tenant, r, []string{"order.read", "order.duplicates.resolve"}, "all", "")
	v := e.variant(e.shop.Seller, 250000, 10)
	o1Body := m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0))
	o1 := e.mustCreate("d1", strings.TrimSuffix(o1Body, "}")+`,"careBy":"`+r.String()+`"}`)
	o2 := e.mustCreate("d2", m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0)))

	q := url.Values{"phone": {"0901234567"}, "variantIds": {v.String()}}
	rec := serveAs(e.srv, e.keys, http.MethodGet, "/api/v1/order-duplicate-check?"+q.Encode(), orderClerk, "", "")
	got := decodeJSON(t, rec)
	if rec.Code != http.StatusOK || len(got["items"].([]any)) != 2 {
		t.Fatalf("check: %d %s", rec.Code, rec.Body.String())
	}
	checkCareBy(t, "check", got["items"].([]any), o1["id"], r)
	expect(t, "check không quyền tạo", serveAs(e.srv, e.keys, http.MethodGet,
		"/api/v1/order-duplicate-check?"+q.Encode(), orderViewer, "", ""), http.StatusForbidden, "forbidden")

	e.detectDuplicates(o2["id"])
	rec = serveAs(e.srv, e.keys, http.MethodGet, "/api/v1/order-duplicates", orderViewer, "", "")
	got = decodeJSON(t, rec)
	items, _ := got["items"].([]any)
	if rec.Code != http.StatusOK || len(items) != 1 || items[0].(map[string]any)["matchedBy"] != "phone" {
		t.Fatalf("list: %d %s", rec.Code, rec.Body.String())
	}
	pair := items[0].(map[string]any)
	checkCareBy(t, "list", []any{pair["order"], pair["otherOrder"]}, o1["id"], r)
	expect(t, "con trỏ hỏng", serveAs(e.srv, e.keys, http.MethodGet, "/api/v1/order-duplicates?cursor=xx", orderViewer,
		"", ""), http.StatusBadRequest, "invalid_input")

	path := fmt.Sprintf("/api/v1/order-duplicates/%v/%v/resolve", o1["id"], o2["id"])
	expect(t, "hủy thiếu version", serveAs(e.srv, e.keys, http.MethodPost, path, orderDupResolver, "r-nv",
		`{"action":"cancel_other"}`), http.StatusBadRequest, "invalid_input")
	expect(t, "hủy version cũ", serveAs(e.srv, e.keys, http.MethodPost, path, orderDupResolver, "r-old",
		fmt.Sprintf(`{"action":"cancel_other","version":%v}`, o2["version"].(float64)-1)), http.StatusConflict,
		"version_conflict")
	body := fmt.Sprintf(`{"action":"cancel_other","version":%v}`, o2["version"])
	expect(t, "resolve không quyền", serveAs(e.srv, e.keys, http.MethodPost, path, orderViewer, "r0", body),
		http.StatusForbidden, "forbidden")
	expect(t, "cặp không có", serveAs(e.srv, e.keys, http.MethodPost,
		fmt.Sprintf("/api/v1/order-duplicates/%v/%v/resolve", o1["id"], uuid.New()), orderDupResolver, "r1", body),
		http.StatusNotFound, "not_found")
	rec = serveAs(e.srv, e.keys, http.MethodPost, path, orderDupResolver, "r2", body)
	got = decodeJSON(t, rec)
	if rec.Code != http.StatusOK || got["resolution"] != "cancelled" ||
		got["otherOrder"].(map[string]any)["status"] != "cancelled" || got["order"].(map[string]any)["id"] != o1["id"] {
		t.Fatalf("resolve: %d %s", rec.Code, rec.Body.String())
	}
	checkCareBy(t, "resolve", []any{got["order"], got["otherOrder"]}, o1["id"], r)
	if again := serveAs(e.srv, e.keys, http.MethodPost, path, orderDupResolver, "r2", body); again.Code != http.StatusOK ||
		again.Body.String() != rec.Body.String() {
		t.Errorf("gửi lại cùng khóa: %d %s", again.Code, again.Body.String())
	}
	expect(t, "xử lý lại", serveAs(e.srv, e.keys, http.MethodPost, path, orderDupResolver, "r3",
		`{"action":"not_duplicate"}`), http.StatusUnprocessableEntity, "invalid_transition")
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'order.duplicate.resolve'
		AND entity_id = $1`, fmt.Sprint(o1["id"])); n != 1 {
		t.Errorf("audit: %d", n)
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'order.duplicate.resolve'
		AND (before::text LIKE '%0901234567%' OR after::text LIKE '%0901234567%' OR after::text LIKE '%84901234567%')`); n != 0 {
		t.Errorf("SĐT lọt vào audit")
	}
}

// checkCareBy: trong items (OrderListItem), đơn withID có careBy {id: who, name: orderDupResolver}; đơn khác không có.
func checkCareBy(t *testing.T, what string, items []any, withID any, who uuid.UUID) {
	t.Helper()
	for _, it := range items {
		m := it.(map[string]any)
		cb, has := m["careBy"].(map[string]any)
		switch {
		case m["id"] == withID && (!has || cb["id"] != who.String() || cb["name"] != orderDupResolver):
			t.Errorf("%s: careBy của đơn %v = %v, muốn %s %s", what, withID, m["careBy"], who, orderDupResolver)
		case m["id"] != withID && has:
			t.Errorf("%s: đơn %v không có người phụ trách mà careBy = %v", what, m["id"], cb)
		}
	}
}

// Hỏi theo đơn (popup Nghi trùng): order là chính đơn đó, mỗi đơn có đủ sản phẩm; đơn kia đã gửi hãng thì có vận đơn. Báo
// không trùng hết thì danh sách rỗng, nhãn nghi trùng mất. Đơn không có → 404, mã sai dạng → 400.
func TestOrderAPI_DuplicatesOfOrder(t *testing.T) {
	t.Parallel()
	e := newOrderAPIEnv(t)
	e.m2Prepare()
	e.grantUser(orderDupResolver, "order.read", "order.duplicates.resolve")
	v, l := e.variant(e.shop.Seller, 250000, 10), e.variant(e.shop.Seller, 100000, 10)
	o1 := e.mustCreate("t1", m2Body("confirmed", fullAddr, 0, m2Line(v, 1, 0)+","+m2Line(l, 1, 0)))
	o2 := e.mustCreate("t2", m2Body("confirmed", fullAddr, 0, m2Line(v, 2, 0)))
	e.detectDuplicates(o2["id"])
	e.shipOrder(uuid.MustParse(fmt.Sprint(o2["id"])))
	list := func(id any) map[string]any {
		return mustOK(t, "đơn trùng", e.get(orderDupResolver, fmt.Sprintf("/api/v1/order-duplicates?orderId=%v", id)), http.StatusOK)
	}
	for _, c := range []struct {
		name                   string
		id, other              any
		lines, otherLines, qty int
	}{{"hỏi đơn đầu", o1["id"], o2["id"], 2, 1, 2}, {"hỏi đơn sau", o2["id"], o1["id"], 1, 2, 1}} {
		got := list(c.id)
		items, _ := got["items"].([]any)
		if len(items) != 1 || got["hiddenCount"] != nil || got["nextCursor"] != nil {
			t.Fatalf("%s: %v", c.name, got)
		}
		pair, _ := items[0].(map[string]any)
		me, _ := pair["order"].(map[string]any)
		other, _ := pair["otherOrder"].(map[string]any)
		mine, _ := me["lines"].([]any)
		theirs, _ := other["lines"].([]any)
		if me["id"] != c.id || other["id"] != c.other || len(mine) != c.lines || len(theirs) != c.otherLines {
			t.Fatalf("%s: %v", c.name, pair)
		}
		if first, _ := theirs[0].(map[string]any); first["qty"] != float64(c.qty) || first["sku"] == "" {
			t.Errorf("%s: dòng đầu của đơn kia %v", c.name, first)
		}
		for _, o := range []map[string]any{me, other} {
			if (o["shipment"] != nil) != (o["id"] == o2["id"]) {
				t.Errorf("%s: vận đơn của %v = %v", c.name, o["id"], o["shipment"])
			}
		}
	}
	mustOK(t, "không trùng", serveAs(e.srv, e.keys, http.MethodPost,
		fmt.Sprintf("/api/v1/order-duplicates/%v/%v/resolve", o2["id"], o1["id"]), orderDupResolver, "k1",
		`{"action":"not_duplicate"}`), http.StatusOK)
	if items, _ := list(o1["id"])["items"].([]any); len(items) != 0 {
		t.Errorf("sau không trùng: %v", items)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders WHERE duplicate_suspect`); n != 0 {
		t.Errorf("còn %d đơn nghi trùng", n)
	}
	expect(t, "đơn không có", e.get(orderDupResolver, "/api/v1/order-duplicates?orderId="+uuid.NewString()), http.StatusNotFound, "not_found")
	if rec := e.get(orderDupResolver, "/api/v1/order-duplicates?orderId=xx"); rec.Code != http.StatusBadRequest {
		t.Errorf("mã sai dạng: %d %s", rec.Code, rec.Body.String())
	}
}
