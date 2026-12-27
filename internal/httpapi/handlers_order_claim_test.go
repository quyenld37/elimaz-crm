package httpapi

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"github.com/google/uuid"
)

// claimOrder: 10 lần bấm cùng lúc của một người chỉ ghi một mục "nhận đơn"; người khác nhận thêm một mục; đơn không đổi
// version; đơn không có → 404; người chỉ xem → 403.
func TestClaimOrder_OncePerUser(t *testing.T) {
	t.Parallel()
	e := newOrderReadEnv(t)
	o := e.mustCreate("k1", m2Body("confirmed", fullAddr, 0, m2Line(e.variant(e.shop.Seller, 250000, 5), 1, 0)))
	id := fmt.Sprint(o["id"])
	claim := func(email, key, id string) *httptest.ResponseRecorder {
		return serveAs(e.srv, e.keys, http.MethodPost, "/api/v1/orders/"+id+"/claim", email, key, "")
	}
	var wg sync.WaitGroup
	recs := make([]*httptest.ResponseRecorder, 10)
	for i := range recs {
		wg.Go(func() { recs[i] = claim(readSale, fmt.Sprintf("c%d", i), id) })
	}
	wg.Wait()
	for i, rec := range recs {
		if rec.Code != http.StatusNoContent {
			t.Fatalf("lần %d: %d %s", i, rec.Code, rec.Body.String())
		}
	}
	const second = "nhan-don-2@elimaz.test"
	e.staff.Grant(t, e.shop.Tenant, e.staff.User(t, e.shop.Tenant, second, "active"), []string{"order.update"}, "all", "")
	if rec := claim(second, "k2", id); rec.Code != http.StatusNoContent {
		t.Fatalf("người thứ hai: %d %s", rec.Code, rec.Body.String())
	}
	actors := map[any]bool{}
	n := 0
	for _, it := range decodeJSON(t, e.get(orderViewer, "/api/v1/orders/"+id+"/timeline"))["items"].([]any) {
		if m := it.(map[string]any); m["kind"] == "claim" {
			n++
			actors[m["actor"].(map[string]any)["id"]] = true
		}
	}
	if n != 2 || len(actors) != 2 {
		t.Errorf("mục nhận đơn: %d của %d người, mong 2 của 2", n, len(actors))
	}
	if got := decodeJSON(t, e.get(orderViewer, "/api/v1/orders/"+id)); got["version"] != o["version"] {
		t.Errorf("version đổi: %v → %v", o["version"], got["version"])
	}
	expect(t, "đơn không có", claim(readSale, "k3", uuid.NewString()), http.StatusNotFound, "not_found")
	expect(t, "người chỉ xem", claim(orderViewer, "k4", id), http.StatusForbidden, "forbidden")
}

// updateOrder careBy: null bỏ người phụ trách; không gửi thì giữ nguyên.
func TestOrderAPI_ClearCareBy(t *testing.T) {
	t.Parallel()
	e := newOrderReadEnv(t)
	o := e.mustCreate("k1", m2Body("confirmed", fullAddr, 0, m2Line(e.variant(e.shop.Seller, 250000, 5), 1, 0)))
	patch := func(key, body string) map[string]any {
		rec := serveAs(e.srv, e.keys, http.MethodPatch, fmt.Sprintf("/api/v1/orders/%v", o["id"]), readSale, key,
			fmt.Sprintf(`{"version":%v,%s}`, o["version"], body))
		if rec.Code != http.StatusOK {
			t.Fatalf("%s: %d %s", body, rec.Code, rec.Body.String())
		}
		o = decodeJSON(t, rec)
		return decodeJSON(t, e.get(orderViewer, fmt.Sprintf("/api/v1/orders/%v", o["id"])))
	}
	user := e.staff.User(t, e.shop.Tenant, "phu-trach@elimaz.test", "active")
	for i, c := range []struct {
		body string
		want bool
	}{{fmt.Sprintf(`"careBy":"%s"`, user), true}, {`"carrierNote":"gọi trước"`, true}, {`"careBy":null`, false}} {
		if _, has := patch(fmt.Sprintf("p%d", i), c.body)["careBy"]; has != c.want {
			t.Errorf("sau %s: có người phụ trách = %v, mong %v", c.body, has, c.want)
		}
	}
}
