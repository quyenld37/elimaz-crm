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

	"elimaz.com.vn/crm/internal/modules/inventory/invtest"
)

const posReturnsPath = "/api/v1/pos/returns"

// returnBody là thân lệnh trả qty cái ở dòng đầu của hóa đơn bill, tiền mặt; extra là các trường thêm (bắt đầu bằng dấu phẩy).
func returnBody(t *testing.T, bill map[string]any, qty, fee, refund int64, extra string) string {
	t.Helper()
	return fmt.Sprintf(`{"saleId":%q,"lines":[{"saleLineId":%q,"qty":%d}],"fee":%d,"refundAmount":%d,"method":"cash"%s}`,
		bill["id"], firstObj(t, bill["lines"])["id"], qty, fee, refund, extra)
}

// bill đọc chi tiết hóa đơn id.
func (e *orderViewEnv) bill(id string) map[string]any {
	e.t.Helper()
	return e.ok("chi tiết hóa đơn", viewSeller, http.MethodGet, posSalesPath+"/"+id, "", http.StatusOK)
}

// posReturn bán một cái v cho khách phone rồi trả lại; trả mã phiếu trả.
func (e *orderViewEnv) posReturn(v uuid.UUID, phone string) string {
	e.t.Helper()
	b := e.bill(e.posSale(v, phone))
	return fmt.Sprint(e.ok("trả hàng", viewSeller, http.MethodPost, posReturnsPath, returnBody(e.t, b, 1, 0, 100_000, ""), http.StatusCreated)["id"])
}

// hasFields so các trường của got với want.
func hasFields(t *testing.T, name string, got, want map[string]any) {
	t.Helper()
	for field, w := range want {
		if got[field] != w {
			t.Errorf("%s: %s = %v, muốn %v", name, field, got[field], w)
		}
	}
}

// Trả một trong hai cái có phí, rồi đổi sang hóa đơn mới, rồi trả nốt: phiếu, hóa đơn gốc (none → partial → full), hóa đơn mới, danh
// sách phiếu và số của ca đều ra số thật; ghi chú, tên, SĐT không vào audit, log.
func TestPosReturn_Flow(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	shift := e.ok("mở ca", viewSeller, http.MethodPost, posShiftsPath, `{"openingCash":0}`, http.StatusCreated)
	sale := e.ok("bán", viewSeller, http.MethodPost, posSalesPath,
		saleBody(e.v, 2, 100_000, `,"customer":{"phone":"0912345678","name":"Chị Hồng"}`), http.StatusCreated)
	id := fmt.Sprint(sale["orderId"])
	b := e.bill(id)
	hasFields(t, "chưa trả", b, map[string]any{"returnState": "none", "creditFrom": nil})

	r := e.ok("trả một cái", viewSeller, http.MethodPost, posReturnsPath, returnBody(t, b, 1, 20_000, 80_000, `,"note":"Khách chê rộng"`), http.StatusCreated)
	hasFields(t, "phiếu trả", r, map[string]any{
		"saleId": id, "saleCode": b["code"], "customerName": "Chị Hồng", "customerId": b["customerId"], "customerCode": b["customerCode"],
		"customerPhone": b["customerPhone"], "goods": 100_000.0, "fee": 20_000.0, "refundAmount": 80_000.0, "method": "cash",
		"note": "Khách chê rộng", "shiftId": shift["id"], "createdByName": b["createdByName"], "creditUsedBy": nil,
	})
	l, sold := firstObj(t, r["lines"]), firstObj(t, b["lines"])
	hasFields(t, "dòng phiếu trả", l, map[string]any{
		"saleLineId": sold["id"], "sku": sold["sku"], "name": sold["name"], "color": sold["color"], "size": sold["size"],
		"unitPrice": 100_000.0, "qty": 1.0, "discount": 0.0, "refund": 100_000.0,
	})

	credit := fmt.Sprintf(`,"returnCredit":{"returnId":%q,"amount":80000}`, r["id"])
	body := strings.Replace(saleBody(e.v, 1, 100_000, credit), `"cash":100000`, `"cash":20000`, 1)
	next := e.ok("đổi hàng", viewSeller, http.MethodPost, posSalesPath, body, http.StatusCreated)
	expect(t, "trừ lần hai", e.as(viewSeller, http.MethodPost, posSalesPath, body), http.StatusConflict, "return_credit_used")
	nb := e.bill(fmt.Sprint(next["orderId"]))
	hasFields(t, "tiền hóa đơn mới", mapOf(nb["payment"]), map[string]any{"cash": 20_000.0, "bankTransfer": 0.0, "returnCredit": 80_000.0})
	hasFields(t, "phiếu đã trừ", mapOf(nb["creditFrom"]), map[string]any{"id": r["id"], "code": r["code"]})

	b = e.bill(id)
	hasFields(t, "trả một phần", b, map[string]any{"returnState": "partial"})
	hasFields(t, "dòng trả một phần", firstObj(t, b["lines"]), map[string]any{"returnedQty": 1.0, "refunded": 100_000.0})
	hasFields(t, "phiếu của hóa đơn", firstObj(t, b["returns"]), map[string]any{
		"id": r["id"], "code": r["code"], "refundAmount": 80_000.0, "createdAt": r["createdAt"],
	})
	if h, _ := b["history"].([]any); len(h) != 2 || mapOf(h[1])["text"] != "Trả hàng, phiếu "+fmt.Sprint(r["code"]) || mapOf(h[1])["byName"] != r["createdByName"] {
		t.Errorf("lịch sử: %v", b["history"])
	}
	e.ok("trả nốt", viewSeller, http.MethodPost, posReturnsPath, returnBody(t, b, 1, 0, 100_000, ""), http.StatusCreated)
	b = e.bill(id)
	hasFields(t, "trả hết", b, map[string]any{"returnState": "full"})
	hasFields(t, "dòng trả hết", firstObj(t, b["lines"]), map[string]any{"returnedQty": 2.0, "refunded": 200_000.0})
	expect(t, "đã trả hết", e.as(viewSeller, http.MethodPost, posReturnsPath, returnBody(t, b, 1, 0, 100_000, "")), http.StatusConflict, "sale_fully_returned")

	page := e.ok("danh sách", viewSeller, http.MethodGet, posReturnsPath+"?code="+fmt.Sprint(r["code"]), "", http.StatusOK)
	hasFields(t, "hóa đơn đã trừ", mapOf(firstObj(t, page["items"])["creditUsedBy"]), map[string]any{"id": next["orderId"], "code": next["code"]})
	sum := e.ok("số của ca", viewSeller, http.MethodGet, posShiftsPath+"/"+fmt.Sprint(shift["id"]), "", http.StatusOK)
	hasFields(t, "số của ca", mapOf(sum["totals"]), map[string]any{
		"saleCount": 2.0, "revenue": 300_000.0, "cashSales": 300_000.0, "cashRefunds": 180_000.0, "bankRefunds": 0.0,
	})

	audits := func(where string) int {
		return e.staff.CountIn(t, e.shop.Tenant, "SELECT count(*) FROM identity.audit_logs WHERE "+where)
	}
	if audits("action = 'pos.return.create'") != 2 || audits("action = 'pos.return.create' AND (after ->> 'refundAmount')::bigint = 80000") != 1 ||
		audits("action = 'pos.sale.create' AND (after ->> 'returnCredit')::bigint = 80000") != 1 {
		t.Error("audit của lần trả, lần đổi sai")
	}
	if n := audits("action LIKE 'pos.%' AND after::text ~ 'Hồng|912345678|chê rộng'"); n != 0 {
		t.Error("audit có dữ liệu khách hay ghi chú")
	}
}

// Gửi lại cùng khóa (mất mạng lúc bấm Lưu) → đúng câu trả lời cũ, một phiếu, một lần chi; khóa mới → đã trả hết.
func TestPosReturn_Replay(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	body := returnBody(t, e.bill(e.posSale(e.v, "0912345678")), 1, 0, 100_000, "")
	send := func(key string) (int, string) {
		rec := serveAs(e.srv, e.shipAPIEnv.keys, http.MethodPost, posReturnsPath, viewSeller, key, body)
		return rec.Code, rec.Body.String()
	}
	status, first := send("tra-hang-1")
	again, second := send("tra-hang-1")
	if status != http.StatusCreated || again != http.StatusCreated || first != second {
		t.Errorf("gửi lại ra %d %s, muốn %d %s", again, second, status, first)
	}
	if status, got := send("tra-hang-2"); status != http.StatusConflict || !strings.Contains(got, "sale_fully_returned") {
		t.Errorf("khóa mới: %d %s", status, got)
	}
	for _, q := range []string{"SELECT count(*) FROM pos.returns", "SELECT count(*) FROM cash.payments WHERE method = 'refund'"} {
		if n := e.staff.CountIn(t, e.shop.Tenant, q); n != 1 {
			t.Errorf("%s = %d, muốn 1", q, n)
		}
	}
}

// Lệnh trả bị từ chối trả đúng mã, không để lại phiếu nào.
func TestPosReturn_Refusals(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	b := e.bill(e.posSale(e.v, "0912345678"))
	online := e.ok("đơn online", viewSeller, http.MethodGet, "/api/v1/orders/"+e.order(viewSeller).String(), "", http.StatusOK)
	onlineBody := fmt.Sprintf(`{"saleId":%q,"lines":[{"saleLineId":%q,"qty":1}],"fee":0,"refundAmount":100000,"method":"cash"}`, online["id"], uuid.New())
	for name, c := range map[string]struct {
		body   string
		status int
		code   string
	}{
		"tiền khác máy chủ":  {returnBody(t, b, 1, 0, 99_999, ""), http.StatusUnprocessableEntity, "refund_mismatch"},
		"phí quá tiền hàng":  {returnBody(t, b, 1, 100_001, 0, ""), http.StatusUnprocessableEntity, "fee_exceeds"},
		"trả quá số còn lại": {returnBody(t, b, 2, 0, 200_000, ""), http.StatusUnprocessableEntity, "return_qty_exceeds"},
		"đơn online":         {onlineBody, http.StatusUnprocessableEntity, "return_not_allowed"},
		"hóa đơn lạ":         {returnBody(t, map[string]any{"id": uuid.NewString(), "lines": b["lines"]}, 1, 0, 100_000, ""), http.StatusNotFound, "not_found"},
		"hình thức lạ":       {strings.Replace(returnBody(t, b, 1, 0, 100_000, ""), `"cash"`, `"deposit"`, 1), http.StatusBadRequest, "bad_request"},
	} {
		expect(t, name, e.as(viewSeller, http.MethodPost, posReturnsPath, c.body), c.status, c.code)
	}
	if n := e.staff.CountIn(t, e.shop.Tenant, "SELECT count(*) FROM ord.returns"); n != 0 {
		t.Errorf("%d phiếu trả sau các lần bị từ chối", n)
	}
	credit := func(id any, amount int64) string {
		return saleBody(e.v, 1, 100_000, fmt.Sprintf(`,"returnCredit":{"returnId":%q,"amount":%d}`, id, amount))
	}
	r := e.ok("trả hàng", viewSeller, http.MethodPost, posReturnsPath, returnBody(t, b, 1, 0, 100_000, ""), http.StatusCreated)
	expect(t, "trừ quá tiền phiếu", e.as(viewSeller, http.MethodPost, posSalesPath, credit(r["id"], 100_001)), http.StatusUnprocessableEntity, "return_credit_exceeds")
	expect(t, "phiếu trả lạ", e.as(viewSeller, http.MethodPost, posSalesPath, credit(uuid.New(), 1)), http.StatusNotFound, "not_found")
}

// Trả hàng, xem phiếu trả cần pos.return; pos.sell, order.return không thay được.
func TestPosReturns_Permissions(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	const clerk, cashier = "tra-hang@elimaz.test", "chi-ban@elimaz.test"
	e.grantUser(clerk, "pos.return")
	e.grantUser(cashier, "pos.sell", "pos.shift")
	e.grantUser(posStranger, "order.read", "order.return")
	body := returnBody(t, e.bill(e.posSale(e.v, "0912345678")), 1, 0, 100_000, "")
	for _, who := range []string{cashier, posStranger} {
		expect(t, who+" trả hàng", e.as(who, http.MethodPost, posReturnsPath, body), http.StatusForbidden, "forbidden")
		expect(t, who+" danh sách", e.as(who, http.MethodGet, posReturnsPath, ""), http.StatusForbidden, "forbidden")
	}
	mustOK(t, "chỉ có pos.return trả được", e.as(clerk, http.MethodPost, posReturnsPath, body), http.StatusCreated)
	mustOK(t, "chỉ có pos.return xem được", e.as(clerk, http.MethodGet, posReturnsPath, ""), http.StatusOK)
}

// Lọc phiếu trả như danh sách hóa đơn, mã khớp cả mã phiếu lẫn mã hóa đơn, hàng khớp theo dòng trả; người không được xem SĐT không dò
// được số; cửa hàng khác không thấy.
func TestListPosReturns_Filters(t *testing.T) {
	t.Parallel()
	e := newPhoneEnv(t)
	other := e.variant(e.shop.Seller, 100_000, 10)
	hong, lan := e.posReturn(e.v, "0912345678"), e.posReturn(other, "0987654321")
	first := mapOf(e.ok("mọi phiếu", viewSeller, http.MethodGet, posReturnsPath, "", http.StatusOK)["items"].([]any)[1])
	sku := url.QueryEscape(fmt.Sprint(firstObj(t, first["lines"])["sku"]))
	at := url.QueryEscape(fmt.Sprint(first["createdAt"]))
	for query, want := range map[string][]string{
		"":                                      {hong, lan},
		"code=" + fmt.Sprint(first["code"]):     {hong},
		"code=" + fmt.Sprint(first["saleCode"]): {hong},
		"code=%25":                              {},
		"phone=0987654321":                      {lan},
		"customer=5678":                         {hong},
		"product=" + sku:                        {hong},
		"product=khongco":                       {},
		"createdTo=" + at:                       {},
		"createdFrom=" + at:                     {hong, lan},
	} {
		slices.Sort(want)
		if got := e.ids(viewSeller, posReturnsPath+"?"+query); !slices.Equal(got, want) {
			t.Errorf("%q: %v, muốn %v", query, got, want)
		}
	}
	page := e.ok("trang một", viewSeller, http.MethodGet, posReturnsPath+"?limit=1", "", http.StatusOK)
	if firstObj(t, page["items"])["id"] != lan || page["nextCursor"] == nil {
		t.Fatalf("trang một: %v", page)
	}
	page = e.ok("trang hai", viewSeller, http.MethodGet, posReturnsPath+"?limit=1&cursor="+fmt.Sprint(page["nextCursor"]), "", http.StatusOK)
	if firstObj(t, page["items"])["id"] != hong || page["nextCursor"] != nil {
		t.Errorf("trang hai: %v", page)
	}
	expect(t, "dò SĐT ở ô khách", e.as(phoneBlind, http.MethodGet, posReturnsPath+"?customer=09123", ""), http.StatusUnprocessableEntity, "query_too_short")

	tenant := e.staff.Tenant(t, "Shop khác")
	e.staff.Exec(t, tenant, func(tx pgx.Tx) error { invtest.NewShop(t, tx, tenant); return nil })
	const stranger = "shop-khac@elimaz.test"
	e.staff.Grant(t, tenant, e.staff.User(t, tenant, stranger, "active"), []string{"pos.return"}, "all", "")
	if got := e.ids(stranger, posReturnsPath); len(got) != 0 {
		t.Errorf("shop khác thấy %v", got)
	}
}
