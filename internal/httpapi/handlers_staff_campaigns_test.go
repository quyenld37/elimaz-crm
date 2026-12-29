package httpapi

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/google/uuid"
)

// allOrdersCampaign chèn chiến dịch đang bật percent % cả shop, áp mọi đơn.
func (e *orderAPIEnv) allOrdersCampaign(percent int) uuid.UUID {
	e.t.Helper()
	id := uuid.New()
	e.staff.ExecSQL(e.t, e.shop.Tenant, `INSERT INTO promotion.web_campaigns (id, tenant_id, seller_id, name, percent, scope, applies_to,
		state, starts_at, ends_at, created_by) VALUES ($1, $2, $3, 'Mọi đơn', $4, 'all', 'all_orders', 'enabled',
		now() - interval '1 hour', now() + interval '1 day', $5)`, id, e.shop.Tenant, e.shop.Seller, percent, uuid.New())
	return id
}

// firstObj là phần tử đầu của mảng đối tượng v.
func firstObj(t *testing.T, v any) map[string]any {
	t.Helper()
	list, _ := v.([]any)
	if len(list) == 0 {
		t.Fatalf("mảng rỗng: %v", v)
	}
	m, _ := list[0].(map[string]any)
	return m
}

func campLine(v uuid.UUID, q int, camp uuid.UUID, unit int64) string {
	return fmt.Sprintf(`{"variantId":"%s","qty":%d,"campaign":{"id":"%s","unitDiscount":%d}}`, v, q, camp, unit)
}

// KM-5: người không có order.discount, order.price vẫn hỏi được giá và lên được đơn có chiến dịch; lệch giá → 409
// campaign_changed kèm giá mới, không có đơn; getOrder trả chiến dịch của dòng để form sửa hiện và gửi lại.
func TestStaffCampaign_NoDiscountPermission(t *testing.T) {
	t.Parallel()
	e := newSplitEnv(t)
	v := e.variant(e.shop.Seller, 200000, 10)
	camp := e.allOrdersCampaign(20)

	q := mustOK(t, "hỏi giá", serveAs(e.srv, e.keys, http.MethodPost, "/api/v1/orders/campaign-prices", splitLimited, "",
		fmt.Sprintf(`{"variantIds":["%s"]}`, v)), http.StatusOK)
	price := firstObj(t, q["items"])
	c, _ := price["campaign"].(map[string]any)
	if price["listPrice"] != float64(200000) || c["id"] != camp.String() || c["unitDiscount"] != float64(40000) || c["name"] != "Mọi đơn" {
		t.Fatalf("giá chiến dịch: %v", q)
	}

	rec := e.createAs(splitLimited, "k1", m2Body("confirmed", fullAddr, 0, campLine(v, 1, camp, 50000)))
	body := decodeJSON(t, rec) // không dùng expect: lỗi này kèm campaignPrices, ngoài error và request_id
	if rec.Code != http.StatusConflict || body["error"] != "campaign_changed" {
		t.Fatalf("lệch giá: %d %v", rec.Code, body)
	}
	if got, _ := firstObj(t, body["campaignPrices"])["campaign"].(map[string]any); got["unitDiscount"] != float64(40000) {
		t.Fatalf("thân lỗi: %v", body)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders`); n != 0 {
		t.Fatalf("bị từ chối mà có %d đơn", n)
	}

	o := mustOK(t, "lên đơn", e.createAs(splitLimited, "k1", m2Body("confirmed", fullAddr, 0, campLine(v, 2, camp, 40000))), http.StatusCreated)
	if o["lineDiscountTotal"] != float64(80000) || o["grandTotal"] != float64(320000) {
		t.Fatalf("đơn: %v", o)
	}
	path := "/api/v1/orders/" + fmt.Sprint(o["id"])
	it := firstObj(t, mustOK(t, "đọc đơn", serveAs(e.srv, e.keys, http.MethodGet, path, splitLimited, "", ""), http.StatusOK)["items"])
	if got, _ := it["campaign"].(map[string]any); got["id"] != camp.String() || got["unitDiscount"] != float64(40000) || got["allowCoupon"] != false {
		t.Fatalf("dòng đơn: %v", it)
	}
	line := fmt.Sprintf(`{"itemId":"%v",%s`, it["id"], campLine(v, 3, camp, 40000)[1:])
	got := mustOK(t, "đổi số lượng", serveAs(e.srv, e.keys, http.MethodPatch, path, splitLimited, "k2",
		fmt.Sprintf(`{"version":%v,"lines":[%s]}`, o["version"], line)), http.StatusOK)
	if got["lineDiscountTotal"] != float64(120000) {
		t.Fatalf("sau khi sửa: %v", got)
	}
}
