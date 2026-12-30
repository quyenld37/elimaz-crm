package httpapi

import (
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/inventory/invtest"
)

const posSalesPath = "/api/v1/pos/sales"

// saleBody là thân lệnh bán một dòng, trả đủ bằng tiền mặt; extra là các trường thêm (bắt đầu bằng dấu phẩy).
func saleBody(v uuid.UUID, qty, price int64, extra string) string {
	total := qty * price
	return fmt.Sprintf(`{"lines":[{"variantId":%q,"qty":%d,"unitPrice":%d,"lineDiscount":0}],"orderDiscount":0,"couponDiscount":0,
		"grandTotal":%d,"payment":{"cash":%d,"bankTransfer":0,"tendered":%d}%s}`, v, qty, price, total, total, total+50_000, extra)
}

// posSale mở ca (nếu chưa mở) rồi bán một cái v cho khách có SĐT phone; trả mã hóa đơn.
func (e *orderViewEnv) posSale(v uuid.UUID, phone string) string {
	e.t.Helper()
	if e.staff.CountIn(e.t, e.shop.Tenant, "SELECT count(*) FROM pos.shifts WHERE closed_at IS NULL") == 0 {
		e.ok("mở ca", viewSeller, http.MethodPost, posShiftsPath, `{"openingCash":0}`, http.StatusCreated)
	}
	s := e.ok("bán hàng", viewSeller, http.MethodPost, posSalesPath,
		saleBody(v, 1, 100_000, `,"customer":{"phone":"`+phone+`","name":"Chị Hồng"}`), http.StatusCreated)
	return fmt.Sprint(s["orderId"])
}

// Bán, đọc chi tiết đúng từng số, ghi chú, khách, ca; audit có tiền mà không có tên, SĐT khách, ghi chú; gửi lại cùng khóa trả
// đúng hóa đơn cũ.
func TestPosSale_Flow(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	body := saleBody(e.v, 2, 100_000, `,"note":"Gói quà tặng mẹ","customer":{"phone":"0912345678","name":"Chị Hồng","gender":"female","address":"12 Lê Lợi","note":"Thích màu đỏ"}`)
	expect(t, "chưa mở ca", e.as(viewSeller, http.MethodPost, posSalesPath, body), http.StatusConflict, "shift_not_open")
	shift := e.ok("mở ca", viewSeller, http.MethodPost, posShiftsPath, `{"openingCash":0}`, http.StatusCreated)
	key := e.key()
	sell := func() map[string]any {
		return mustOK(t, "bán", serveAs(e.srv, e.shipAPIEnv.keys, http.MethodPost, posSalesPath, viewSeller, key, body), http.StatusCreated)
	}
	s := sell()
	if again := sell(); again["orderId"] != s["orderId"] || s["grandTotal"] != 200_000.0 || s["code"] == "" {
		t.Errorf("bán rồi gửi lại: %v, %v", s, again)
	}
	b := e.ok("chi tiết", viewSeller, http.MethodGet, posSalesPath+"/"+fmt.Sprint(s["orderId"]), "", http.StatusOK)
	for field, want := range map[string]any{
		"id": s["orderId"], "code": s["code"], "customerName": "Chị Hồng", "goods": 200_000.0, "orderDiscount": 0.0, "couponDiscount": 0.0,
		"grandTotal": 200_000.0, "note": "Gói quà tặng mẹ", "shiftId": shift["id"], "returnState": "none",
	} {
		if b[field] != want {
			t.Errorf("%s = %v, muốn %v", field, b[field], want)
		}
	}
	if phone := fmt.Sprint(b["customerPhone"]); !strings.HasSuffix(phone, "912345678") || b["customerId"] == nil || b["couponCode"] != nil {
		t.Errorf("khách: %v, SĐT %s", b["customerId"], phone)
	}
	if p := mapOf(b["payment"]); p["cash"] != 200_000.0 || p["tendered"] != 250_000.0 || p["change"] != 50_000.0 || p["bankTransfer"] != 0.0 || p["returnCredit"] != 0.0 {
		t.Errorf("thanh toán: %v", p)
	}
	l := firstObj(t, b["lines"])
	if l["variantId"] != e.v.String() || l["qty"] != 2.0 || l["unitPrice"] != 100_000.0 || l["total"] != 200_000.0 || l["netTotal"] != 200_000.0 ||
		l["discount"] != 0.0 || l["returnedQty"] != 0.0 || l["name"] == "" || l["sku"] == "" {
		t.Errorf("dòng hàng: %v", l)
	}
	if h := firstObj(t, b["history"]); h["text"] != "Lập hóa đơn" || h["byName"] != b["createdByName"] || h["at"] != b["createdAt"] {
		t.Errorf("lịch sử: %v", h)
	}
	audits := func(where string) int {
		return e.staff.CountIn(t, e.shop.Tenant, "SELECT count(*) FROM identity.audit_logs WHERE action = 'pos.sale.create' AND "+where)
	}
	if audits("true") != 1 || audits("(after ->> 'cash')::bigint = 200000") != 1 {
		t.Error("audit của lần bán sai")
	}
	if n := audits("after::text ~ 'Hồng|912345678|Gói quà|Thích màu|Lê Lợi'"); n != 0 {
		t.Error("audit có dữ liệu khách hay ghi chú")
	}
	expect(t, "hóa đơn lạ", e.as(viewSeller, http.MethodGet, posSalesPath+"/"+uuid.NewString(), ""), http.StatusNotFound, "not_found")
	expect(t, "đơn online không phải hóa đơn quầy",
		e.as(viewSeller, http.MethodGet, posSalesPath+"/"+e.order(viewSeller).String(), ""), http.StatusNotFound, "not_found")
}

// Lệnh bán bị từ chối trả đúng mã; người thiếu quyền bị 403.
func TestPosSale_Refusals(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	const cashier = "chi-ban@elimaz.test"
	e.grantUser(cashier, "pos.sell")
	e.grantUser(posStranger, "order.read", "order.create")
	e.ok("mở ca", viewSeller, http.MethodPost, posShiftsPath, `{"openingCash":0}`, http.StatusCreated)
	body := saleBody(e.v, 1, 100_000, "")
	for name, c := range map[string]struct {
		who, body string
		status    int
		code      string
	}{
		"thiếu pos.sell":       {posStranger, body, http.StatusForbidden, "forbidden"},
		"giảm tay thiếu quyền": {cashier, strings.Replace(body, `"orderDiscount":0`, `"orderDiscount":1000`, 1), http.StatusForbidden, "forbidden"},
		"gõ giá thiếu quyền":   {cashier, strings.Replace(saleBody(e.v, 1, 90_000, ""), `"lineDiscount"`, `"priceTyped":true,"lineDiscount"`, 1), http.StatusForbidden, "forbidden"},
		"đưa thiếu tiền":       {cashier, strings.Replace(body, `"tendered":150000`, `"tendered":90000`, 1), http.StatusUnprocessableEntity, "payment_short"},
		"tổng tiền đã đổi":     {cashier, strings.Replace(body, `"grandTotal":100000`, `"grandTotal":90000`, 1), http.StatusConflict, "quote_changed"},
		"nhân viên bán lạ":     {cashier, saleBody(e.v, 1, 100_000, `,"sellerId":"`+uuid.NewString()+`"`), http.StatusUnprocessableEntity, "invalid_input"},
		"kênh gửi kèm bị chặn": {cashier, saleBody(e.v, 1, 100_000, `,"channel":"web"`), http.StatusBadRequest, "invalid_input"},
		"SĐT đang che":         {cashier, saleBody(e.v, 1, 100_000, `,"customer":{"phone":"******4567"}`), http.StatusUnprocessableEntity, "phone_masked"},
		"SĐT sai dạng":         {cashier, saleBody(e.v, 1, 100_000, `,"customer":{"phone":"12345678"}`), http.StatusUnprocessableEntity, "invalid_phone"},
	} {
		expect(t, name, e.as(c.who, http.MethodPost, posSalesPath, c.body), c.status, c.code)
	}
	// Hai lỗi này trả kèm chi tiết ngoài error, request_id nên không dùng expect.
	for name, c := range map[string]struct{ body, code, detail string }{
		"giá đã đổi": {saleBody(e.v, 1, 90_000, ""), "campaign_changed", "campaignPrices"},
		"hết hàng":   {saleBody(e.v, 1_000, 100_000, ""), "out_of_stock", ""},
	} {
		rec := e.as(cashier, http.MethodPost, posSalesPath, c.body)
		if got := decodeJSON(t, rec); rec.Code != http.StatusConflict || got["error"] != c.code || (c.detail != "" && got[c.detail] == nil) {
			t.Errorf("%s: %d %v", name, rec.Code, got)
		}
	}
	if n := e.staff.CountIn(t, e.shop.Tenant, "SELECT count(*) FROM pos.sales"); n != 0 {
		t.Errorf("%d hóa đơn sau các lần bị từ chối", n)
	}
	mustOK(t, "thu ngân chỉ có pos.sell bán được", e.as(cashier, http.MethodPost, posSalesPath, body), http.StatusCreated)
}

// Lọc và lật trang; người không được xem SĐT không dò được số qua ô tìm; SĐT trong bộ lọc không vào log.
func TestListPosSales_FiltersAndPages(t *testing.T) {
	t.Parallel()
	e := newPhoneEnv(t)
	other := e.variant(e.shop.Seller, 100_000, 10)
	hong, lan := e.posSale(e.v, "0912345678"), e.posSale(other, "0987654321")
	walkIn := fmt.Sprint(e.ok("khách lẻ", viewSeller, http.MethodPost, posSalesPath, saleBody(e.v, 1, 100_000, ""), http.StatusCreated)["orderId"])
	online := e.order(viewSeller).String()
	bill := e.ok("chi tiết", viewSeller, http.MethodGet, posSalesPath+"/"+hong, "", http.StatusOK)
	list := func(query string) []string { return e.ids(viewSeller, posSalesPath+"?"+query) }
	sku := url.QueryEscape(fmt.Sprint(firstObj(t, bill["lines"])["sku"]))
	at := url.QueryEscape(fmt.Sprint(bill["createdAt"]))
	for query, want := range map[string][]string{
		"":                                    {hong, lan, walkIn},
		"code=" + fmt.Sprint(bill["code"]):    {hong},
		"phone=0912345678":                    {hong},
		"phone=0900000009":                    {},
		"customer=4321":                       {lan},
		"customer=" + url.QueryEscape("hồng"): {hong, lan},
		"customer=" + url.QueryEscape("khách lẻ"): {walkIn},
		"product=" + sku: {hong, walkIn},
		"product=" + url.QueryEscape("áo thử"): {hong, lan, walkIn},
		"product=" + url.QueryEscape("100%"):   {},
		"createdTo=" + at:                      {},
		"createdFrom=" + at:                    {hong, lan, walkIn},
		"phone=0912345678&product=khongco":     {},
	} {
		slices.Sort(want)
		if got := list(query); !slices.Equal(got, want) || slices.Contains(got, online) {
			t.Errorf("%q: %v, muốn %v", query, got, want)
		}
	}
	var seen []string
	next := ""
	for range 4 {
		p := e.ok("trang", viewSeller, http.MethodGet, posSalesPath+"?limit=1"+next, "", http.StatusOK)
		seen = append(seen, fmt.Sprint(firstObj(t, p["items"])["id"]))
		if p["nextCursor"] == nil {
			break
		}
		next = "&cursor=" + fmt.Sprint(p["nextCursor"])
	}
	if want := []string{walkIn, lan, hong}; !slices.Equal(seen, want) {
		t.Errorf("lật trang: %v, muốn %v", seen, want)
	}
	if b := e.ok("khách lẻ", viewSeller, http.MethodGet, posSalesPath+"/"+walkIn, "", http.StatusOK); b["customerName"] != "" || b["customerId"] != nil ||
		b["customerCode"] != nil || b["customerPhone"] != nil {
		t.Errorf("hóa đơn khách lẻ: %v", b)
	}
	expect(t, "SĐT thiếu số", e.as(viewSeller, http.MethodGet, posSalesPath+"?phone=09123", ""), http.StatusUnprocessableEntity, "invalid_phone")
	expect(t, "con trỏ hỏng", e.as(viewSeller, http.MethodGet, posSalesPath+"?cursor=xyz", ""), http.StatusBadRequest, "invalid_input")
	expect(t, "dò SĐT ở ô khách", e.as(phoneBlind, http.MethodGet, posSalesPath+"?customer=09123", ""), http.StatusUnprocessableEntity, "query_too_short")
}

// Người chỉ thấy đơn của mình, hay chỉ được giao một Page, vẫn thấy mọi hóa đơn quầy: xem theo pos.sell.
func TestListPosSales_PageLimitedStaff(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	id := e.posSale(e.v, "0912345678")
	page := e.staff.ChannelAccount(t, e.shop.Tenant, "fakechat", "page-quay", "Page thử")
	const limited = "mot-page@elimaz.test"
	u := e.staff.User(t, e.shop.Tenant, limited, "active")
	e.staff.Grant(t, e.shop.Tenant, u, []string{"pos.sell"}, "all", "")
	e.staff.Grant(t, e.shop.Tenant, u, []string{"conversation.read"}, "page", page.String())
	e.limit(identity.ViewLimits{OwnOrders: true, SalesAssignedOnly: true})
	if got := e.ids(limited, posSalesPath); !slices.Equal(got, []string{id}) {
		t.Errorf("danh sách: %v, muốn %s", got, id)
	}
	mustOK(t, "chi tiết", e.as(limited, http.MethodGet, posSalesPath+"/"+id, ""), http.StatusOK)
}

// Cửa hàng khác không thấy hóa đơn của cửa hàng này, ở danh sách lẫn chi tiết.
func TestGetPosSale_OtherTenant(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	id := e.posSale(e.v, "0912345678")
	other := e.staff.Tenant(t, "Shop khác")
	e.staff.Exec(t, other, func(tx pgx.Tx) error { invtest.NewShop(t, tx, other); return nil })
	const stranger = "shop-khac@elimaz.test"
	e.staff.Grant(t, other, e.staff.User(t, other, stranger, "active"), []string{"pos.sell"}, "all", "")
	expect(t, "chi tiết", e.as(stranger, http.MethodGet, posSalesPath+"/"+id, ""), http.StatusNotFound, "not_found")
	if got := e.ids(stranger, posSalesPath); len(got) != 0 {
		t.Errorf("shop khác thấy %v", got)
	}
}
