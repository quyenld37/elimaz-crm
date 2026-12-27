package httpapi

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

const (
	purchaseViewer = "xem-lich-su-mua@elimaz.test" // customer.detail, order.read
	purchaseNoCust = "xem-don-khong-khach@elimaz.test"
)

// TestCustomerPurchasesAPI (plan khách hàng máy chủ, PR KH-3): GET /customers/{id}/purchases cần cả customer.detail và
// order.read (thiếu một → 403); dòng mua, dòng trả đủ trường, dòng trả không có discount; con trỏ hỏng, type lạ → 400;
// khách không có hay của tenant khác → 404; không tên, SĐT khách trong log.
func TestCustomerPurchasesAPI(t *testing.T) {
	t.Parallel()
	e := newCustomerAPIEnv(t)
	e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, purchaseViewer, "active"), []string{"customer.detail", "order.read"},
		"all", "")
	e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, purchaseNoCust, "active"), []string{"order.read"}, "all", "")
	got := mustOK(t, "createCustomer", e.send(http.MethodPost, "/api/v1/customers", customerWriter,
		`{"fullName":"Khách Lịch Sử","phone":"0912000009"}`), http.StatusCreated)
	id := got["id"].(string) //nolint:forcetypeassert // test

	seed := reportseed.New(t, e.staff.Owner, e.tenant)
	dress := seed.Variant(seed.Own(), "Đầm", "D-S")
	at := time.Date(2026, 11, 20, 3, 0, 0, 0, time.UTC)
	received := at.Add(24 * time.Hour)
	order := seed.Order(reportseed.OrderSpec{
		Items:   []reportseed.Item{{Variant: dress, Qty: 2, Price: 100000}},
		History: []reportseed.Step{{To: "new", At: at}, {To: "delivered", At: at.Add(time.Hour)}},
		Returns: []reportseed.ReturnSpec{{
			Kind: "customer_return", Status: "restocked", ReceivedAt: &received, CreatedAt: at,
			Lines: []reportseed.ReturnLine{{Qty: 1, Sellable: 1, Refund: 100000}},
		}},
	})
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), "UPDATE ord.orders SET customer_id = $2 WHERE id = $1", order, id)
		return err //nolint:wrapcheck // test
	})
	path := "/api/v1/customers/" + id + "/purchases"

	body := mustOK(t, "purchases", e.send(http.MethodGet, path+"?limit=1", purchaseViewer, ""), http.StatusOK)
	items := body["items"].([]any) //nolint:forcetypeassert // test
	if body["total"] != float64(2) || len(items) != 1 {
		t.Fatalf("trang 1: %v", body)
	}
	ret := items[0].(map[string]any) //nolint:forcetypeassert // test
	if _, has := ret["discount"]; has || ret["type"] != "return" || ret["total"] != float64(-100000) ||
		ret["quantity"] != float64(1) || ret["orderId"] != order.String() {
		t.Errorf("dòng trả: %v", ret)
	}
	body = mustOK(t, "trang 2", e.send(http.MethodGet, path+"?limit=1&cursor="+body["nextCursor"].(string), //nolint:forcetypeassert // test
		purchaseViewer, ""), http.StatusOK)
	sale := body["items"].([]any)[0].(map[string]any) //nolint:forcetypeassert // test
	if _, more := body["nextCursor"]; more || sale["type"] != "sale" || sale["discount"] != float64(0) ||
		sale["total"] != float64(200000) || sale["unitPrice"] != float64(100000) || sale["sku"] != "D-S" ||
		sale["productName"] != "Đầm" || sale["color"] != "Mặc định" || sale["size"] != "D-S" ||
		sale["variantId"] != dress.String() || sale["code"] != sale["orderCode"] {
		t.Errorf("dòng mua: %v (%v)", sale, body)
	}
	body = mustOK(t, "lọc", e.send(http.MethodGet, path+"?type=sale&from=2026-11-20T00:00:00Z&to=2026-11-21T00:00:00Z",
		purchaseViewer, ""), http.StatusOK)
	if body["total"] != float64(1) {
		t.Errorf("lọc loại và ngày: %v", body)
	}

	expect(t, "thiếu order.read", e.send(http.MethodGet, path, customerReader, ""), http.StatusForbidden, "forbidden")
	expect(t, "thiếu customer.read", e.send(http.MethodGet, path, purchaseNoCust, ""), http.StatusForbidden, "forbidden")
	expect(t, "con trỏ hỏng", e.send(http.MethodGet, path+"?cursor=hong", purchaseViewer, ""),
		http.StatusBadRequest, "invalid_input")
	if rec := e.send(http.MethodGet, path+"?type=khac", purchaseViewer, ""); rec.Code != http.StatusBadRequest {
		t.Errorf("type lạ: %d", rec.Code)
	}
	expect(t, "khách không có", e.send(http.MethodGet, "/api/v1/customers/"+uuid.NewString()+"/purchases",
		purchaseViewer, ""), http.StatusNotFound, "not_found")
	e.staff.Grant(t, e.other, e.staff.User(t, e.other, "lich-su-b@elimaz.test", "active"),
		[]string{"customer.detail", "order.read"}, "all", "")
	expect(t, "khách của tenant khác", e.send(http.MethodGet, path, "lich-su-b@elimaz.test", ""),
		http.StatusNotFound, "not_found")

	for _, secret := range []string{"Khách Lịch Sử", "912000009"} {
		if strings.Contains(e.logs.String(), secret) {
			t.Errorf("log có dữ liệu khách %q", secret)
		}
	}
}
