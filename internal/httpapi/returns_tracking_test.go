package httpapi

import (
	"fmt"
	"net/http"
	"net/url"
	"testing"

	"github.com/jackc/pgx/v5"
)

// listReturns lọc theo mã vận đơn (G11, Task 649): mã gõ thường, thừa khoảng trắng, chen khoảng trắng đều ra đúng phiếu
// của vận đơn; mã lạ hay chỉ khớp một phần → trang rỗng (không phải mọi phiếu); danh sách và chi tiết trả trackingCode
// nguyên văn; không lọc thì vẫn ra phiếu; thiếu order.read → 403.
func TestReturnAPI_TrackingFilter(t *testing.T) {
	t.Parallel()
	e := newShipAPIEnv(t)
	tenant := e.shop.Tenant
	for user, perm := range map[string]string{partialUser: "fulfillment.correct", receiver: "order.return.read"} {
		u := e.staff.User(t, tenant, user, "active")
		e.staff.Grant(t, tenant, u, []string{perm}, "all", "")
	}
	a, itemA := e.partialShipment("ta")
	b, itemB := e.partialShipment("tb")
	for key, c := range map[string]struct{ id, code string }{"a": {a, "SPX 12ab34"}, "b": {b, "SPX99ZZ01"}} {
		e.staff.Exec(t, tenant, func(tx pgx.Tx) error {
			_, err := tx.Exec(t.Context(), `UPDATE fulfillment.shipments SET tracking_code = $2 WHERE id = $1`, c.id, c.code)
			return err //nolint:wrapcheck // test
		})
		_ = key
	}
	for i, c := range []struct{ ship, item string }{{a, itemA.String()}, {b, itemB.String()}} {
		rec := serveAs(e.srv, e.keys, http.MethodPost, "/api/v1/shipments/"+c.ship+"/partial-delivery", partialUser,
			fmt.Sprint("p", i), fmt.Sprintf(`{"items":[{"orderItemId":"%s","deliveredQty":1}],"codCollected":280000,"reason":"x"}`, c.item))
		if rec.Code != http.StatusOK {
			t.Fatalf("giao một phần %d: %d %s", i, rec.Code, rec.Body.String())
		}
	}
	list := func(user, q string) (int, map[string]any) {
		rec := serveAs(e.srv, e.keys, http.MethodGet, "/api/v1/returns?"+q, user, "", "")
		return rec.Code, decodeJSON(t, rec)
	}
	idA, _ := e.returnOf(a, "partial_delivery")
	for _, code := range []string{"SPX12AB34", " spx 12ab34 ", "spx12 AB34"} {
		c, page := list(receiver, "trackingCode="+url.QueryEscape(code))
		items, _ := page["items"].([]any)
		if c != http.StatusOK || len(items) != 1 || items[0].(map[string]any)["id"] != idA ||
			items[0].(map[string]any)["trackingCode"] != "SPX 12ab34" {
			t.Errorf("mã %q: %d %v", code, c, page)
		}
	}
	for _, code := range []string{"KHONGCO", "SPX12AB3", "12AB34"} {
		if c, page := list(receiver, "trackingCode="+code); c != http.StatusOK || len(page["items"].([]any)) != 0 {
			t.Errorf("mã %q muốn trang rỗng: %d %v", code, c, page)
		}
	}
	if c, page := list(receiver, "trackingCode=%20%20"); c != http.StatusOK || len(page["items"].([]any)) != 2 {
		t.Errorf("mã toàn khoảng trắng = không lọc: %d %v", c, page)
	}
	c, page := list(receiver, "kind=partial_delivery")
	if items := page["items"].([]any); c != http.StatusOK || len(items) != 2 || items[0].(map[string]any)["trackingCode"] == nil {
		t.Errorf("không lọc: %d %v", c, page)
	}
	rec := serveAs(e.srv, e.keys, http.MethodGet, "/api/v1/returns/"+idA, receiver, "", "")
	if g := decodeJSON(t, rec); rec.Code != http.StatusOK || g["trackingCode"] != "SPX 12ab34" {
		t.Errorf("getReturn: %d %v", rec.Code, g)
	}
	if c, _ := list(partialUser, "trackingCode=SPX12AB34"); c != http.StatusForbidden {
		t.Errorf("thiếu order.return.read = %d, muốn 403", c)
	}
}
