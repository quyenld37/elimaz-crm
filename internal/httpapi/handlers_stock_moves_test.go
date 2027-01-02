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

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/queries"
)

const (
	moveSeller   = "ban-hang-kho@elimaz.test" // inventory.read ở w1, customer.read; không có catalog.cost.read
	moveCustomer = "Khách Phiếu Kho"
)

// deliveredOrder tạo đơn nhập tay 2 cái v ở kho w1 của khách moveCustomer rồi giữ, gửi, giao thành công phần tồn.
func (e *invAPIEnv) deliveredOrder(v uuid.UUID) order.Order {
	e.t.Helper()
	var o order.Order
	if err := tenancy.WithTenant(e.t.Context(), e.staff.App, e.tenant, func(tx pgx.Tx) error {
		ctx := e.t.Context()
		c, err := customer.Create(ctx, tx, moveCustomer)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if o, err = (order.Writer{Events: events.NewRegistry(), Queue: queue.NewQueue()}).CreateManual(ctx, tx, order.CreateManualInput{
			IdempotencyKey: uuid.New(), SellerID: e.seller, CustomerID: c, WarehouseID: e.w1,
			Items:       []order.ItemInput{{VariantID: v, Qty: 2}},
			ShipAddress: order.ShipAddress{Name: moveCustomer, Phone: testPhone, Line: "1 Lê Lợi"},
		}, order.Actor{TenantID: e.tenant}); err != nil {
			return err //nolint:wrapcheck // test
		}
		w := inventory.Writer{Events: events.NewRegistry(), Queue: queue.NewQueue()}
		items, a := []uuid.UUID{o.Items[0].ID}, inventory.Actor{Type: inventory.ActorCarrier}
		if err := w.StartTransitByItems(ctx, tx, items, a); err != nil {
			return err //nolint:wrapcheck // test
		}
		return w.ConsumeByItems(ctx, tx, items, a)
	}); err != nil {
		e.t.Fatal(err)
	}
	return o
}

func (e *invAPIEnv) moves(email, query string) (items map[string]map[string]any, body map[string]any) {
	e.t.Helper()
	return e.movePage(email, "/api/v1/inventory/moves"+query, "key")
}

func (e *invAPIEnv) moveLines(email, query string) (items map[string]map[string]any, body map[string]any) {
	e.t.Helper()
	return e.movePage(email, "/api/v1/inventory/move-lines"+query, "id")
}

func (e *invAPIEnv) movePage(email, path, id string) (items map[string]map[string]any, body map[string]any) {
	e.t.Helper()
	body = mustOK(e.t, path, e.do(http.MethodGet, path, email, "", ""), http.StatusOK)
	items = map[string]map[string]any{}
	for _, it := range body["items"].([]any) {
		m := it.(map[string]any)
		items[m[id].(string)] = m
	}
	return items, body
}

// checkLineScope (PR KHO-4): listStockMoveLines giữ đúng phạm vi kho, quyền giá, quyền khách như listStockMoves. in1,
// in2 là khóa phiếu nhập ở kho 1, kho 2; out là phiếu giao ở kho 1; v là biến thể duy nhất.
func (e *invAPIEnv) checkLineScope(v uuid.UUID, in1, in2, out, code string, orderID uuid.UUID) {
	t := e.t
	t.Helper()
	doc, inOther, sale := in1+":"+v.String(), in2+":"+v.String(), out+":"+v.String()
	line := map[string]any{
		"moveKey": in1, "direction": "in", "source": "other", "variantId": v.String(), "quantity": 10.0, "sku": "QK01-1",
		"productName": "Quần kho", "createdByName": invManager, "warehouseId": e.w1.String(),
	}
	sold := map[string]any{
		"moveKey": out, "direction": "out", "source": "delivery", "code": code, "orderCode": code,
		"orderId": orderID.String(), "quantity": 2.0, "unitPrice": 100000.0, "total": 200000.0,
	}
	all, body := e.moveLines(invManager, "")
	if len(all) != 3 || body["total"] != 3.0 || all[inOther] == nil {
		t.Fatalf("mọi kho: %v", body)
	}
	wantFields(t, "dòng có quyền giá", all[doc], map[string]any{"unitPrice": 50000.0, "total": 500000.0})
	wantFields(t, "dòng giao", all[sale], sold, "customerName")
	for _, email := range []string{invPostW1, moveSeller} {
		mine, body := e.moveLines(email, "?variantId="+v.String())
		if len(mine) != 2 || body["total"] != 2.0 || mine[inOther] != nil {
			t.Errorf("%s thấy dòng ngoài kho 1: %v", email, body)
		}
		wantFields(t, email+" dòng nhập", mine[doc], line, "unitPrice", "total")
		wantFields(t, email+" dòng giao", mine[sale], sold)
		expect(t, email+" dòng lọc kho 2", e.do(http.MethodGet, "/api/v1/inventory/move-lines?warehouseId="+e.w2.String(),
			email, "", ""), http.StatusForbidden, "forbidden")
	}
	mine, _ := e.moveLines(moveSeller, "")
	wantFields(t, "dòng, có customer.read", mine[sale], map[string]any{"customerName": moveCustomer})
	mine, _ = e.moveLines(invPostW1, "")
	wantFields(t, "dòng, không customer.read", mine[sale], nil, "customerName")
	product := e.move(invManager, in1)["lines"].([]any)[0].(map[string]any)["productId"].(string)
	if got, _ := e.moveLines(invManager, "?productId="+product); len(got) != 3 {
		t.Errorf("lọc theo mẫu: %v", got)
	}
	if got, body := e.moveLines(invManager, "?productId="+uuid.NewString()); len(got) != 0 || body["total"] != 0.0 {
		t.Errorf("mẫu không có: %v", body)
	}
	if got, body := e.moveLines(invOtherB, "?variantId="+v.String()); len(got) != 0 || body["total"] != 0.0 {
		t.Errorf("tenant B thấy dòng của A: %v", body)
	}
}

func (e *invAPIEnv) move(email, key string) map[string]any {
	e.t.Helper()
	return mustOK(e.t, "getStockMove", e.do(http.MethodGet, "/api/v1/inventory/moves/"+key, email, "", ""), http.StatusOK)
}

func wantFields(t *testing.T, name string, got, want map[string]any, absent ...string) {
	t.Helper()
	for k, v := range want {
		if got[k] != v {
			t.Errorf("%s: %s = %v, muốn %v", name, k, got[k], v)
		}
	}
	for _, k := range absent {
		if v, has := got[k]; has {
			t.Errorf("%s: không được có %s (%v)", name, k, v)
		}
	}
}

// TestStockMovesAPI_Scope (plan kho hàng máy chủ, PR KHO-3): người của kho 1 không thấy phiếu kho 2, mở thẳng khóa của
// kho 2 → 404; thiếu catalog.cost.read thì phiếu lập tay không có tiền, thiếu customer.read thì không có tên khách; tiền
// của phiếu giao hàng ai xem được phiếu cũng thấy. SĐT, tên khách không vào log.
func TestStockMovesAPI_Scope(t *testing.T) {
	t.Parallel()
	e := newInvAPIEnv(t)
	seller := e.staff.User(t, e.tenant, moveSeller, "active")
	e.staff.Grant(t, e.tenant, seller, withSplit("inventory.read"), "warehouse", e.w1.String())
	e.staff.Grant(t, e.tenant, seller, []string{"customer.read"}, "all", "")
	v := e.variant(e.w1, 0)
	keys := map[uuid.UUID]string{}
	for _, wh := range []uuid.UUID{e.w1, e.w2} {
		id, ver := e.draft(invManager, "import", wh, "", fmt.Sprintf(`[{"variantId":%q,"quantity":10,"unitCost":50000}]`, v))
		mustOK(t, "postStockDocument", e.post(id, ver, invManager, "p-"+id), http.StatusOK)
		keys[wh] = "doc:" + id
	}
	o := e.deliveredOrder(v)
	doc := map[string]any{
		"direction": "in", "source": "other", "skus": 1.0, "units": 10.0, "editable": true, "createdByName": invManager,
		"warehouseId": e.w1.String(),
	}
	sale := map[string]any{
		"direction": "out", "source": "delivery", "code": o.Code, "orderCode": o.Code, "orderId": o.ID.String(),
		"units": 2.0, "total": 200000.0, "editable": false,
	}

	all, body := e.moves(invManager, "")
	if len(all) != 3 || body["total"] != 3.0 {
		t.Fatalf("mọi kho: %v", body)
	}
	var out string
	for k := range all {
		if strings.HasPrefix(k, "out:") {
			out = k
		}
	}
	wantFields(t, "có quyền giá", all[keys[e.w1]], map[string]any{"total": 500000.0})
	wantFields(t, "có quyền giá, không customer.read", all[out], sale, "customerName", "createdByName")

	for _, email := range []string{invPostW1, moveSeller} {
		mine, body := e.moves(email, "")
		if len(mine) != 2 || body["total"] != 2.0 || mine[keys[e.w2]] != nil {
			t.Errorf("%s thấy phiếu ngoài kho 1: %v", email, body)
		}
		wantFields(t, email+" phiếu nhập", mine[keys[e.w1]], doc, "total")
		wantFields(t, email+" phiếu giao", mine[out], sale)
		expect(t, email+" lọc kho 2", e.do(http.MethodGet, "/api/v1/inventory/moves?warehouseId="+e.w2.String(), email, "", ""),
			http.StatusForbidden, "forbidden")
		expect(t, email+" mở phiếu kho 2", e.do(http.MethodGet, "/api/v1/inventory/moves/"+keys[e.w2], email, "", ""),
			http.StatusNotFound, "not_found")
		detail := e.move(email, keys[e.w1])
		wantFields(t, email+" một phiếu nhập", detail, doc, "total")
		wantFields(t, email+" dòng phiếu nhập", detail["lines"].([]any)[0].(map[string]any),
			map[string]any{"variantId": v.String(), "quantity": 10.0, "sku": "QK01-1", "productName": "Quần kho"}, "unitPrice", "total")
	}
	mine, _ := e.moves(moveSeller, "")
	wantFields(t, "có customer.read", mine[out], map[string]any{"customerName": moveCustomer})
	mine, _ = e.moves(invPostW1, "")
	wantFields(t, "không customer.read", mine[out], nil, "customerName")
	wantFields(t, "không customer.read, một phiếu", e.move(invPostW1, out), sale, "customerName")

	detail := e.move(invManager, keys[e.w1])
	if _, has := detail["version"]; !has {
		t.Error("phiếu sửa được phải có version")
	}
	wantFields(t, "dòng có giá", detail["lines"].([]any)[0].(map[string]any),
		map[string]any{"unitPrice": 50000.0, "total": 500000.0})
	wantFields(t, "dòng phiếu giao", e.move(invPostW1, out)["lines"].([]any)[0].(map[string]any),
		map[string]any{"unitPrice": 100000.0, "total": 200000.0})
	expect(t, "tenant B mở phiếu của A", e.do(http.MethodGet, "/api/v1/inventory/moves/"+out, invOtherB, "", ""),
		http.StatusNotFound, "not_found")
	e.checkLineScope(v, keys[e.w1], keys[e.w2], out, o.Code, o.ID)
	for _, secret := range []string{moveCustomer, testPhone} {
		if strings.Contains(e.logs.text(), secret) {
			t.Errorf("log có dữ liệu khách %q", secret)
		}
	}
}

// Trang theo con trỏ, tìm theo mã, và các tham số sai của listStockMoves.
func TestStockMovesAPI_Params(t *testing.T) {
	t.Parallel()
	e := newInvAPIEnv(t)
	v := e.variant(e.w1, 0)
	var codes []string
	for range 3 {
		id, ver := e.draft(invManager, "import", e.w1, "", fmt.Sprintf(`[{"variantId":%q,"quantity":1}]`, v))
		codes = append(codes, mustOK(t, "postStockDocument", e.post(id, ver, invManager, "p-"+id), http.StatusOK)["code"].(string))
	}
	first, body := e.moves(invManager, "?limit=2")
	next, _ := body["nextCursor"].(string)
	second, rest := e.moves(invManager, "?limit=2&cursor="+url.QueryEscape(next))
	if len(first) != 2 || len(second) != 1 || body["total"] != 3.0 || rest["total"] != 3.0 || rest["nextCursor"] != nil {
		t.Errorf("hai trang: %v, %v", body, rest)
	}
	if got, _ := e.moves(invManager, "?code="+strings.ToLower(codes[0])+"&from=2020-01-01T00:00:00Z"); len(got) != 1 {
		t.Errorf("tìm theo mã: %v", got)
	}
	lines, body := e.moveLines(invManager, "?limit=2")
	next, _ = body["nextCursor"].(string)
	last, rest := e.moveLines(invManager, "?limit=2&cursor="+url.QueryEscape(next))
	if len(lines) != 2 || len(last) != 1 || body["total"] != 3.0 || rest["nextCursor"] != nil {
		t.Errorf("hai trang dòng: %v, %v", body, rest)
	}
	for query, code := range map[string]string{"variantId=la": "bad_request", "productId=la": "bad_request", "cursor=hong": "invalid_input"} {
		expect(t, query, e.do(http.MethodGet, "/api/v1/inventory/move-lines?"+query, invManager, "", ""), http.StatusBadRequest, code)
	}
	for query, code := range map[string]string{
		"direction=ngang": "bad_request", "source=la": "bad_request", "limit=0": "bad_request", "cursor=hong": "invalid_input",
		"from=2026-01-02T00:00:00Z&to=2026-01-01T00:00:00Z": "invalid_input",
		"from=2025-01-01T00:00:00Z&to=2026-06-01T00:00:00Z": "invalid_input",
	} {
		expect(t, query, e.do(http.MethodGet, "/api/v1/inventory/moves?"+query, invManager, "", ""), http.StatusBadRequest, code)
	}
	for _, key := range []string{"khong-phai", "doc:" + uuid.NewString()} {
		expect(t, key, e.do(http.MethodGet, "/api/v1/inventory/moves/"+key, invManager, "", ""), http.StatusNotFound, "not_found")
	}
}

func TestMoveWindow(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 12, 25, 3, 0, 0, 0, time.UTC)
	at := func(days int) gen.OptDateTime { return gen.NewOptDateTime(now.AddDate(0, 0, days)) }
	var none gen.OptDateTime
	for name, c := range map[string]struct {
		from, to gen.OptDateTime
		start    int // số ngày so với now
		openEnd  bool
		bad      bool
	}{
		"mặc định 30 ngày":       {none, none, -30, true, false},
		"chỉ có to":              {none, at(-10), -40, false, false},
		"chỉ có from":            {at(-100), none, -100, true, false},
		"đúng 366 ngày":          {at(-366), at(0), -366, false, false},
		"quá 366 ngày":           {at(-367), at(0), 0, false, true},
		"from quá xa":            {at(-400), none, 0, false, true},
		"from trùng to":          {at(-1), at(-1), 0, false, true},
		"from sau hiện tại":      {at(1), none, 0, false, true},
		"to là giờ không của Go": {gen.NewOptDateTime(time.Time{}.AddDate(0, -7, 0)), gen.NewOptDateTime(time.Time{}), 0, false, true},
	} {
		start, end, err := moveWindow(c.from, c.to, now)
		if (err != nil) != c.bad {
			t.Errorf("%s: lỗi %v", name, err)
			continue
		}
		if !c.bad && (!start.Equal(now.AddDate(0, 0, c.start)) || end.IsZero() != c.openEnd || !c.openEnd && !end.Equal(c.to.Value)) {
			t.Errorf("%s: %v đến %v", name, start, end)
		}
	}
}

// Tiền của phiếu bán lẻ, trả hàng tại quầy là tiền bán như phiếu giao hàng; phiếu khác là giá nhập.
func TestMoveAccess_SalePrice(t *testing.T) {
	t.Parallel()
	for source, want := range map[string]bool{
		queries.MoveDelivery: true, queries.MoveRetail: true, queries.MoveRetailReturn: true,
		queries.MoveSupplier: false, queries.MoveStocktake: false, queries.MoveOther: false,
	} {
		if got := (moveAccess{}).money(queries.Move{Source: source}); got != want {
			t.Errorf("%s không có quyền giá: thấy tiền = %v, muốn %v", source, got, want)
		}
	}
}

// Chi tiết phiếu xuất: chiết khấu ai xem được phiếu cũng thấy như tiền bán, lợi nhuận cần catalog.cost.read, ghi chú của đơn cần
// order.read. Một mã thiếu Giá vốn lúc giao thì không có lợi nhuận; phiếu nhập tay không có chiết khấu, lợi nhuận.
func TestMoveDetailOut_OrderFacts(t *testing.T) {
	t.Parallel()
	sale := queries.Move{Source: queries.MoveDelivery, Total: new(int64(315000)), Gross: new(int64(350000)), OrderNote: "Gói kỹ"}
	lines := []queries.MoveLineRow{
		{Quantity: 2, Total: new(int64(180000)), Gross: new(int64(200000)), Cost: new(int64(80000))},
		{Quantity: 1, Total: new(int64(135000)), Gross: new(int64(150000)), Cost: new(int64(150000))},
	}
	full := moveDetailOut(sale, lines, nil, moveAccess{cost: true, order: true})
	if full.Discount.Value != 35000 || full.Profit != gen.NewOptInt64(85000) || full.OrderNote.Value != "Gói kỹ" ||
		full.Lines[0].Discount.Value != 20000 || full.Lines[1].Discount.Value != 15000 {
		t.Errorf("đủ quyền: %+v", full)
	}
	if got := moveDetailOut(sale, lines, nil, moveAccess{}); got.Discount.Value != 35000 || got.Profit.Set || got.OrderNote.Set {
		t.Errorf("thiếu quyền giá vốn, xem đơn: %+v", got)
	}
	lines[1].Cost = nil
	if got := moveDetailOut(sale, lines, nil, moveAccess{cost: true}); got.Profit.Set {
		t.Errorf("có mã thiếu Giá vốn mà vẫn có lợi nhuận %d", got.Profit.Value)
	}
	stockIn := queries.Move{Source: queries.MoveSupplier, Total: new(int64(50000))}
	if got := moveDetailOut(stockIn, []queries.MoveLineRow{{Quantity: 1, Total: new(int64(50000))}}, nil, moveAccess{cost: true}); got.Discount.Set ||
		got.Profit.Set || got.Lines[0].Discount.Set || got.Total.Value != 50000 {
		t.Errorf("phiếu nhập: %+v", got)
	}
}
