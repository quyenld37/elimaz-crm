package httpapi

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"net/http"
	"net/http/httptest"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/queries"
	"elimaz.com.vn/crm/internal/testkit"
)

// Giới hạn xem đơn qua API (PR PQ-5; docs/plan/ky-thuat/phan-quyen-may-chu.md).

const (
	viewSeller = "nguoi-ban-gioi-han@elimaz.test"
	viewReturn = "nguoi-lap-don-tra@elimaz.test"
)

// orderViewEnv: máy chủ có vận đơn, tiền; viewSeller có mọi quyền ở toàn shop, là người bị giới hạn; orderClerk là người khác.
type orderViewEnv struct {
	*shipAPIEnv
	seller uuid.UUID // mã nhân viên của viewSeller
	v      uuid.UUID // biến thể còn nhiều hàng
	keys   int
}

func newOrderViewEnv(t *testing.T) *orderViewEnv {
	t.Helper()
	e := &orderViewEnv{shipAPIEnv: newShipAPIEnv(t)}
	e.m2Prepare()
	e.v = e.variant(e.shop.Seller, 100000, 200)
	e.serveCash(shipDeps(t, e.orderAPIEnv))
	e.seller = e.staff.User(t, e.shop.Tenant, viewSeller, "active")
	e.staff.Grant(t, e.shop.Tenant, e.seller, allBut(""), "all", "")
	return e
}

// limit lưu cài đặt giới hạn xem đơn, bất kể version đang có.
func (e *orderViewEnv) limit(l identity.ViewLimits) {
	e.t.Helper()
	e.staff.Exec(e.t, e.shop.Tenant, func(tx pgx.Tx) error {
		_, version, err := identity.GetViewLimits(e.t.Context(), tx)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		return identity.PutViewLimits(e.t.Context(), tx, e.seller, version, l)
	})
}

func (e *orderViewEnv) key() string {
	e.keys++
	return fmt.Sprintf("view-%d", e.keys)
}

// as gửi yêu cầu bằng email; yêu cầu ghi có khóa mới.
func (e *orderViewEnv) as(email, method, path, body string) *httptest.ResponseRecorder {
	key := ""
	if method != http.MethodGet {
		key = e.key()
	}
	return serveAs(e.srv, e.shipAPIEnv.keys, method, path, email, key, body)
}

// order tạo một đơn bằng email, trả mã.
func (e *orderViewEnv) order(email string) uuid.UUID {
	e.t.Helper()
	o := mustOK(e.t, "tạo đơn", e.createAs(email, e.key(), orderBody(0, line(e.v, 1))), http.StatusCreated)
	return uuid.MustParse(fmt.Sprint(o["id"]))
}

func (e *orderViewEnv) set(id uuid.UUID, column string, value any) {
	e.t.Helper()
	e.staff.ExecSQL(e.t, e.shop.Tenant, "UPDATE ord.orders SET "+column+" = $2 WHERE id = $1", id, value)
}

// ids là các mã ở trường id của mọi dòng items mà path trả cho email, xếp theo chữ.
func (e *orderViewEnv) ids(email, path string) []string {
	e.t.Helper()
	items, _ := mustOK(e.t, path, e.as(email, http.MethodGet, path, ""), http.StatusOK)["items"].([]any)
	out := make([]string, 0, len(items))
	for _, it := range items {
		m, _ := it.(map[string]any)
		out = append(out, fmt.Sprint(m["id"]))
	}
	slices.Sort(out)
	return out
}

func idStrings(ids ...uuid.UUID) []string {
	out := make([]string, 0, len(ids))
	for _, id := range ids {
		out = append(out, id.String())
	}
	slices.Sort(out)
	return out
}

// 5 đơn của mình, 7 đơn người khác, 2 đơn website (không người tạo). Chưa lưu cài đặt: thấy cả 14 như trước. Bật "Chỉ
// thấy đơn do mình tạo": danh sách, tổng các tab, Việc cần làm, đơn đã xóa, lịch sử mua đều chỉ còn đơn của mình.
func TestOrderView_ListAndCounts(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	var mine, others []uuid.UUID
	for range 5 {
		mine = append(mine, e.order(viewSeller))
	}
	for i := range 9 {
		id := e.order(orderClerk)
		if i >= 7 {
			e.set(id, "created_by", nil)
		}
		others = append(others, id)
	}
	check := func(name string, want []string) {
		t.Helper()
		if got := e.ids(viewSeller, "/api/v1/orders"); !slices.Equal(got, want) {
			t.Errorf("%s: danh sách %d đơn, muốn %d", name, len(got), len(want))
		}
		n := float64(len(want))
		if got := mustOK(t, name, e.as(viewSeller, http.MethodGet, "/api/v1/orders/counts", ""), http.StatusOK)["total"]; got != n {
			t.Errorf("%s: tổng các tab %v, muốn %v", name, got, n)
		}
		todo := todoItems(t, mustOK(t, name, e.as(viewSeller, http.MethodGet, "/api/v1/todo", ""), http.StatusOK))
		if got := todo["awaiting_shipment"][0]; got != n {
			t.Errorf("%s: chờ gửi hãng %v, muốn %v", name, got, n)
		}
	}
	check("chưa lưu cài đặt", idStrings(append(slices.Clone(mine), others...)...))
	e.limit(identity.ViewLimits{OwnOrders: true})
	check("chỉ đơn mình tạo", idStrings(mine...))
	if got := e.ids(orderClerk, "/api/v1/orders"); !slices.Equal(got, idStrings(others[:7]...)) {
		t.Errorf("người kia thấy %d đơn, muốn 7", len(got))
	}

	for _, id := range []uuid.UUID{mine[0], others[0]} {
		e.staff.ExecSQL(t, e.shop.Tenant, `UPDATE ord.orders SET status = 'cancelled', cancelled_at = now(),
			cancel_reason = 'deleted', deleted_at = now(), deleted_label = 'confirmed' WHERE id = $1`, id)
	}
	if got := e.ids(viewSeller, "/api/v1/deleted-orders"); !slices.Equal(got, idStrings(mine[0])) {
		t.Errorf("đơn đã xóa: %v, muốn chỉ đơn của mình", got)
	}
	expect(t, "đơn đã xóa của người khác", e.as(viewSeller, http.MethodGet, "/api/v1/orders/"+others[0].String(), ""),
		http.StatusForbidden, "forbidden")
}

// refSeed là mã của từng loại đối tượng, đều thuộc một đơn của orderClerk; phiếu trả do viewReturn lập.
func (e *orderViewEnv) refSeed() map[orderRefKind]uuid.UUID {
	e.t.Helper()
	orderID := e.order(orderClerk)
	e.deliver(orderID)
	e.grantUser(viewReturn, "order.read", "order.return", "order.return.read")
	item := firstItem(mustOK(e.t, "đọc đơn", e.as(viewReturn, http.MethodGet, "/api/v1/orders/"+orderID.String(), ""), http.StatusOK))
	ret := mustOK(e.t, "lập phiếu trả", e.as(viewReturn, http.MethodPost, "/api/v1/orders/"+orderID.String()+"/returns",
		`{"kind":"customer_return","lines":[{"orderItemId":"`+item+`","qty":1}]}`), http.StatusCreated)
	out := map[orderRefKind]uuid.UUID{refOrder: orderID, refReturn: uuid.MustParse(fmt.Sprint(ret["id"]))}
	var shipment, task, request, refund, attribution uuid.UUID
	e.staff.Exec(e.t, e.shop.Tenant, func(tx pgx.Tx) error {
		ctx := e.t.Context()
		if err := tx.QueryRow(ctx, "SELECT id FROM fulfillment.shipments WHERE order_id = $1", orderID).Scan(&shipment); err != nil {
			return err //nolint:wrapcheck // test
		}
		if err := tx.QueryRow(ctx, `INSERT INTO fulfillment.callback_tasks (tenant_id, shipment_id, order_id, attempt_no, failed_at, due_at)
			VALUES ($1, $2, $3, 1, now(), now()) RETURNING id`, e.shop.Tenant, shipment, orderID).Scan(&task); err != nil {
			return err //nolint:wrapcheck // test
		}
		if err := tx.QueryRow(ctx, `INSERT INTO ord.order_requests (tenant_id, order_id, ref, kind, reason_code, source)
			VALUES ($1, $2, 'YC-0000VIEW', 'question', 'OTHER', 'web') RETURNING id`, e.shop.Tenant, orderID).Scan(&request); err != nil {
			return err //nolint:wrapcheck // test
		}
		return tx.QueryRow(ctx, `WITH a AS (
				INSERT INTO affiliate.affiliates (tenant_id, full_name, phone, applied_via) VALUES ($1, 'CTV thử', '0900000111', 'staff')
				RETURNING id)
			INSERT INTO affiliate.affiliate_attributions (tenant_id, seller_id, order_id, affiliate_id, source_type, model, window_days,
				attributed_at, rule_at, updated_at)
			SELECT $1, $2, $3, a.id, 'staff', 'last_click', 7, now(), now(), now() FROM a RETURNING id`,
			e.shop.Tenant, e.shop.Seller, orderID).Scan(&attribution)
	})
	e.staff.ExecSQL(e.t, e.shop.Tenant, `INSERT INTO affiliate.change_requests
			(tenant_id, kind, affiliate_id, order_id, attribution_version, reason, requested_by, requested_at)
		SELECT tenant_id, 'attribution', affiliate_id, order_id, version, 'khách nói CTV này giới thiệu', $2, now()
		FROM affiliate.affiliate_attributions WHERE id = $1`, attribution, e.seller)
	refund = e.refund(orderID, 50000)
	out[refShipment], out[refShipWork], out[refRequest], out[refRefund], out[refAffiliate] = shipment, task, request, refund, attribution
	out[refInvoice] = e.invoice(orderID)
	return out
}

// invoice chèn pháp nhân xuất hóa đơn, một hóa đơn nháp của đơn và thông tin xuất hóa đơn của đơn, đều mang SĐT thử
// 0901234567 (HD-3).
func (e *orderViewEnv) invoice(orderID uuid.UUID) uuid.UUID {
	e.t.Helper()
	var id uuid.UUID
	e.staff.Exec(e.t, e.shop.Tenant, func(tx pgx.Tx) error {
		ctx := e.t.Context()
		if _, err := tx.Exec(ctx, `INSERT INTO invoice.entities (tenant_id, name, tax_code, address, provider, username, series, status)
			VALUES ($1, 'Hộ kinh doanh thử', '0100000001', '1 Phố Thử', 'fake', 'thu', 'C26TEL', 'active')
			ON CONFLICT (tenant_id) DO NOTHING`, e.shop.Tenant); err != nil {
			return err //nolint:wrapcheck // test
		}
		if _, err := tx.Exec(ctx, `INSERT INTO invoice.order_buyers (tenant_id, order_id, wants_invoice, kind, name, phone)
			VALUES ($1, $2, true, 'person', 'Khách Thử', '0901234567')`, e.shop.Tenant, orderID); err != nil {
			return err //nolint:wrapcheck // test
		}
		return tx.QueryRow(ctx, `INSERT INTO invoice.invoices (tenant_id, entity_id, ref, order_id, order_code, status,
				buyer_name, buyer_phone, total, sold_at)
			SELECT o.tenant_id, en.id, o.code, o.id, o.code, 'draft', 'Khách Thử', '0901234567', o.grand_total, o.created_at
			FROM ord.orders AS o, invoice.entities AS en WHERE o.id = $1 RETURNING id`, orderID).Scan(&id)
	})
	return id
}

// refund mở một nghĩa vụ hoàn amount đồng cho đơn.
func (e *orderViewEnv) refund(orderID uuid.UUID, amount int64) uuid.UUID {
	e.t.Helper()
	var id uuid.UUID
	e.staff.Exec(e.t, e.shop.Tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(e.t.Context(), `INSERT INTO cash.refund_obligations (tenant_id, order_id, source, amount)
			VALUES ($1, $2, 'order_cancel', $3) RETURNING id`, e.shop.Tenant, orderID, amount).Scan(&id)
	})
	return id
}

var pathParamRe = regexp.MustCompile(`\{\w+\}`)

// requestOf dựng đường và thân của route rt với mã trong ids ở mọi chỗ rule khai; tham số khác là mã lạ.
func requestOf(rt Route, rule orderRule, ids map[orderRefKind]uuid.UUID) (path, body string) {
	path = strings.TrimPrefix(rt.Pattern, rt.Method+" ")
	body = "{}"
	for _, ref := range rule.refs {
		id := ids[ref.kind].String()
		switch {
		case ref.path != "":
			path = strings.ReplaceAll(path, "{"+ref.path+"}", id)
		case ref.query != "":
			path += "?" + ref.query + "=" + id
		case strings.HasSuffix(ref.body, "Ids"):
			body = fmt.Sprintf(`{%q:[%q]}`, ref.body, id)
		default:
			body = fmt.Sprintf(`{%q:%q}`, ref.body, id)
		}
	}
	return pathParamRe.ReplaceAllLiteralString(path, uuid.NewString()), body
}

// moveKeyRe: khóa phiếu kho và mã dòng phiếu có mã đối tượng gốc; không phải thông tin của đơn.
var moveKeyRe = regexp.MustCompile(`"(key|moveKey|id)":"(out|ret|back|adj):[^"]*"`)

// Danh sách, số đếm, tệp JSON: gọi không tham số (kể cả mã đơn tùy chọn) bằng người bị giới hạn thì thân trả không có mã,
// số của đơn người khác hay đối tượng nào của đơn đó; tắt giới hạn thì các danh sách có dữ liệu thử phải có. Route nhận mã
// đơn ở tham số query tùy chọn bắt buộc nằm trong nhóm sau: gọi thiếu tham số là đi vòng qua cổng kiểm.
func TestOrderView_ListsHideOthers(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	ids := e.refSeed()
	e.twin(ids[refOrder], e.order(orderClerk))
	var code, customer string
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), "SELECT code, customer_id::text FROM ord.orders WHERE id = $1", ids[refOrder]).Scan(&code, &customer)
	})
	e.staff.ExecSQL(t, e.shop.Tenant, `INSERT INTO promotion.point_entries (tenant_id, customer_id, order_id, kind, points)
		VALUES ($1, $2, $3, 'earn', 9)`, e.shop.Tenant, customer, ids[refOrder])
	seeded := map[string]bool{
		"listOrders": true, "listReturns": true, "listOrderRequests": true, "listCallbackTasks": true, "listStockMoves": true,
		"listStockMoveLines": true, "listAffiliateAttributions": true, "listCustomerPurchases": true,
		"listAffiliateChangeRequests": true, "listCustomerPointEntries": true, "listInvoices": true,
	}
	lists := orderLists(t, seeded)
	leak := func(rt Route) string {
		path := pathParamRe.ReplaceAllLiteralString(strings.TrimPrefix(rt.Pattern, rt.Method+" "), customer)
		rec := e.as(viewSeller, rt.Method, path, "")
		if rec.Code == http.StatusForbidden || rec.Code >= http.StatusInternalServerError {
			t.Errorf("%s: HTTP %d %s", rt.OperationID, rec.Code, rec.Body.String())
		}
		body := moveKeyRe.ReplaceAllString(rec.Body.String(), "")
		if strings.Contains(body, code) {
			return "mã đơn " + code
		}
		for kind, id := range ids {
			if strings.Contains(body, id.String()) {
				return string(kind)
			}
		}
		return ""
	}
	e.limit(identity.ViewLimits{OwnOrders: true})
	for _, rt := range lists {
		if got := leak(rt); got != "" {
			t.Errorf("%s: người bị giới hạn thấy %s của đơn người khác", rt.OperationID, got)
		}
	}
	e.limit(identity.ViewLimits{})
	for _, rt := range lists {
		if seeded[rt.OperationID] && leak(rt) == "" {
			t.Errorf("%s: không giới hạn mà danh sách không có đơn thử, phép thử ở trên không chứng minh gì", rt.OperationID)
		}
	}
}

// orderLists là các route đọc gọi được mà không cần mã đơn nào; route có mã đơn tùy chọn ở query được thêm vào seeded.
func orderLists(t *testing.T, seeded map[string]bool) []Route {
	t.Helper()
	contract, rules := readOrderContract(t), orderRoutes()
	var lists []Route
	for _, op := range slices.Sorted(maps.Keys(rules)) {
		rt := routeOf(t, op)
		optional := contract.optionalQuery(t, rt, rules[op])
		// checkCoupon chỉ trả số giảm của mã, không có dữ liệu đơn; gọi thiếu orderId là xét mã như đơn mới.
		if optional && op != "checkCoupon" {
			seeded[op] = true
		}
		if rt.Method == http.MethodGet && (optional || len(rules[op].refs) == 0) {
			lists = append(lists, rt)
		}
	}
	return lists
}

// Khóa phiếu kho có mã đơn (out:<đơn>:<giờ>) của đơn ngoài phạm vi: mở phiếu được, không có thông tin đơn; mã đơn lấy từ
// khóa không đọc được gì ở các route khác.
func TestOrderView_StockMoveKey(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	id := e.order(orderClerk)
	e.deliver(id)
	e.limit(identity.ViewLimits{OwnOrders: true})
	key := ""
	items, _ := mustOK(t, "sổ kho", e.as(viewSeller, http.MethodGet, "/api/v1/inventory/moves", ""), http.StatusOK)["items"].([]any)
	for _, it := range items {
		m, _ := it.(map[string]any)
		if k := fmt.Sprint(m["key"]); strings.HasPrefix(k, "out:"+id.String()) {
			key = k
		}
	}
	if key == "" {
		t.Fatalf("sổ kho thiếu phiếu của đơn ngoài phạm vi: %v", items)
	}
	m := mustOK(t, "mở phiếu", e.as(viewSeller, http.MethodGet, "/api/v1/inventory/moves/"+key, ""), http.StatusOK)
	if m["units"] != float64(1) || m["code"] != "" || m["orderId"] != nil || m["orderCode"] != nil || m["customerName"] != nil || m["total"] != nil {
		t.Errorf("phiếu: %v", m)
	}
	base := "/api/v1/orders/" + strings.Split(key, ":")[1]
	for _, path := range []string{base, base + "/timeline", base + "/shipments", base + "/payments"} {
		expect(t, path, e.as(viewSeller, http.MethodGet, path, ""), http.StatusForbidden, "forbidden")
	}
}

// Nghĩa vụ hoàn tiền: danh sách không gửi orderId chỉ có nghĩa vụ của đơn mình; số đếm và tổng còn phải hoàn khớp danh
// sách; chi, miễn nghĩa vụ của đơn người khác → 403, của đơn mình thì được.
func TestOrderView_Refunds(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	mine, other := e.refund(e.order(viewSeller), 30000), e.refund(e.order(orderClerk), 70000)
	const list = "/api/v1/refund-obligations"
	check := func(name string, open, remaining float64, want []string) {
		t.Helper()
		if got := e.ids(viewSeller, list); !slices.Equal(got, want) {
			t.Errorf("%s: danh sách %v, muốn %v", name, got, want)
		}
		c := mustOK(t, name, e.as(viewSeller, http.MethodGet, list+"/counts", ""), http.StatusOK)
		if c["total"] != open || c["open"] != open || c["openRemaining"] != remaining {
			t.Errorf("%s: số đếm %v, muốn %v nghĩa vụ, còn %v", name, c, open, remaining)
		}
	}
	check("không giới hạn", 2, 100000, idStrings(mine, other))
	e.limit(identity.ViewLimits{OwnOrders: true, OpenOtherOrders: true})
	check("chỉ đơn mình tạo", 1, 30000, idStrings(mine))
	for path, body := range map[string]string{"/payments": `{"amount":1000}`, "/waive": `{"reason":"khách không nhận"}`} {
		expect(t, "đơn người khác "+path, e.as(viewSeller, http.MethodPost, list+"/"+other.String()+path, body), http.StatusForbidden, "forbidden")
	}
	mustOK(t, "chi hoàn đơn mình", e.as(viewSeller, http.MethodPost, list+"/"+mine.String()+"/payments", `{"amount":1000}`), http.StatusOK)
}

// Đề nghị đổi CTV của đơn ngoài phạm vi, gọi thẳng theo mã đề nghị: quyết, hủy đều 403, đề nghị không đổi.
func TestOrderView_ChangeRequest(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	e.refSeed()
	var id uuid.UUID
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), "SELECT id FROM affiliate.change_requests").Scan(&id)
	})
	e.limit(identity.ViewLimits{OwnOrders: true, OpenOtherOrders: true})
	for path, body := range map[string]string{"/decide": `{"decision":"approve","version":1}`, "/cancel": `{"version":1}`} {
		expect(t, path, e.as(viewSeller, http.MethodPost, "/api/v1/affiliate-change-requests/"+id.String()+path, body), http.StatusForbidden, "forbidden")
	}
	if n := e.count("SELECT count(*) FROM affiliate.change_requests WHERE status = 'open'"); n != 1 {
		t.Fatal("đề nghị bị đổi")
	}
}

// Mọi route nhận mã đơn, vận đơn, phiếu trả, yêu cầu, việc gọi lại: đối tượng của đơn ngoài phạm vi → 403 forbidden, thân
// giống nhau; riêng đơn gốc của createOrder → 422 source_order_not_found; không lưu theo khóa. Tắt giới hạn thì route đọc không còn 403. Route nào phải có trong bảng:
// TestOrderRoutes_Declared.
func TestOrderView_EveryOrderRoute(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	ids := e.refSeed()
	rules := orderRoutes()
	try := func(rt Route) *httptest.ResponseRecorder {
		path, body := requestOf(rt, rules[rt.OperationID], ids)
		if rt.Method == http.MethodGet {
			body = ""
		}
		return e.as(viewSeller, rt.Method, path, body)
	}
	var tried []Route
	for _, op := range slices.Sorted(maps.Keys(rules)) {
		if len(rules[op].refs) > 0 {
			tried = append(tried, routeOf(t, op))
		}
	}
	e.limit(identity.ViewLimits{OwnOrders: true})
	stored := e.count("SELECT count(*) FROM platform.idempotency_keys")
	for _, rt := range tried {
		rec := try(rt)
		status, code := http.StatusForbidden, "forbidden"
		if rt.OperationID == "createOrder" { // đơn gốc ngoài phạm vi trả như đơn gốc không có (PQ-6)
			status, code = http.StatusUnprocessableEntity, "source_order_not_found"
		}
		expect(t, rt.OperationID, rec, status, code)
		if b := decodeJSON(t, rec); len(b) != 2 {
			t.Errorf("%s: thân lỗi có thêm trường: %v", rt.OperationID, b)
		}
	}
	if n := e.count("SELECT count(*) FROM platform.idempotency_keys"); n != stored {
		t.Errorf("yêu cầu bị chặn vẫn lưu %d khóa", n-stored)
	}
	e.limit(identity.ViewLimits{})
	for _, rt := range tried {
		if rt.Method != http.MethodGet {
			continue
		}
		if rec := try(rt); rec.Code == http.StatusForbidden {
			t.Errorf("%s: không giới hạn mà vẫn 403 %s", rt.OperationID, rec.Body.String())
		}
	}
	expect(t, "đơn không có", e.as(viewSeller, http.MethodGet, "/api/v1/orders/"+uuid.NewString(), ""), http.StatusNotFound, "not_found")
}

// "Chi tiết đơn hàng" bật: đọc được chi tiết đơn người khác kèm readOnly, vẫn không ghi, không nhận đơn được, danh sách
// vẫn chỉ đơn của mình; đơn của mình không có readOnly.
func TestOrderView_OpenOthers(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	mine, other := e.order(viewSeller), e.order(orderClerk)
	path := "/api/v1/orders/" + other.String()
	e.limit(identity.ViewLimits{OwnOrders: true, OpenOtherOrders: true})
	if o := mustOK(t, "đơn người khác", e.as(viewSeller, http.MethodGet, path, ""), http.StatusOK); o["readOnly"] != true {
		t.Errorf("readOnly = %v, muốn true", o["readOnly"])
	}
	if o := mustOK(t, "đơn của mình", e.as(viewSeller, http.MethodGet, "/api/v1/orders/"+mine.String(), ""), http.StatusOK); o["readOnly"] != nil {
		t.Errorf("đơn của mình: readOnly = %v, muốn vắng", o["readOnly"])
	}
	expect(t, "sửa đơn người khác", e.as(viewSeller, http.MethodPatch, path, `{"version":1,"carrierNote":"x"}`), http.StatusForbidden, "forbidden")
	expect(t, "nhận đơn người khác", e.as(viewSeller, http.MethodPost, path+"/claim", ""), http.StatusForbidden, "forbidden")
	if got := e.ids(viewSeller, "/api/v1/orders"); !slices.Equal(got, idStrings(mine)) {
		t.Errorf("danh sách %v, muốn chỉ đơn của mình", got)
	}
}

// Đơn mở được nhờ công tắc "Chi tiết đơn hàng": phần đi kèm theo mã đơn đó (nghĩa vụ hoàn tiền, ghi nhận CTV) phải đủ, không
// trả "không có"; danh sách chung vẫn chỉ có của đơn mình.
func TestOrderView_OpenOthersParts(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	ids := e.refSeed()
	order := ids[refOrder].String()
	const refunds = "/api/v1/refund-obligations"
	e.limit(identity.ViewLimits{OwnOrders: true, OpenOtherOrders: true})
	if got := e.ids(viewSeller, refunds+"?orderId="+order); !slices.Equal(got, idStrings(ids[refRefund])) {
		t.Errorf("hoàn tiền của đơn: %v, muốn %s", got, ids[refRefund])
	}
	if a := mustOK(t, "ghi nhận CTV", e.as(viewSeller, http.MethodGet, "/api/v1/affiliate-attributions/by-order/"+order, ""), http.StatusOK); a["id"] != ids[refAffiliate].String() {
		t.Errorf("ghi nhận CTV: %v, muốn %s", a["id"], ids[refAffiliate])
	}
	if got := e.ids(viewSeller, refunds); len(got) != 0 {
		t.Errorf("danh sách chung: %v, muốn trống", got)
	}
}

// Người mua của một đơn: người bị giới hạn kho, hay chỉ mở được đơn nhờ "Chi tiết đơn hàng", không thấy đơn khác ngoài phạm
// vi (kho khác, người khác tạo); đơn đang xét luôn có; tổng và số đơn vẫn tính đủ.
func TestOrderView_AttributionBuyer(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	var w2 uuid.UUID
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `INSERT INTO inventory.warehouses (tenant_id, operated_by_seller_id, code, name)
			VALUES ($1, $2, 'W2', 'Kho phụ') RETURNING id`, e.shop.Tenant, e.shop.Seller).Scan(&w2)
	})
	away, others, mine, current := e.order(orderClerk), e.order(orderClerk), e.order(viewSeller), e.order(orderClerk)
	e.set(away, "warehouse_id", w2)
	for i, id := range []uuid.UUID{away, others, mine, current} { // cùng người nhận, đơn đang xét mới nhất
		e.set(id, "created_at", time.Now().Add(time.Duration(i-10)*time.Minute))
	}
	e.staff.ExecSQL(t, e.shop.Tenant, `WITH a AS (
			INSERT INTO affiliate.affiliates (tenant_id, full_name, phone, applied_via)
			SELECT DISTINCT tenant_id, 'CTV thử', '0900000111', 'staff' FROM ord.orders RETURNING id)
		INSERT INTO affiliate.affiliate_attributions (tenant_id, seller_id, order_id, affiliate_id, source_type, model, window_days,
			attributed_at, rule_at, updated_at)
		SELECT o.tenant_id, o.seller_id, o.id, a.id, 'staff', 'last_click', 7, o.created_at, o.created_at, now() FROM ord.orders AS o, a`)
	var attribution, awayCode string
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT a.id::text, o.code FROM affiliate.affiliate_attributions AS a, ord.orders AS o
			WHERE a.order_id = $1 AND o.id = $2`, current, away).Scan(&attribution, &awayCode)
	})
	check := func(name string, want ...uuid.UUID) {
		t.Helper()
		rec := e.as(viewSeller, http.MethodGet, "/api/v1/affiliate-attributions/buyer/"+attribution, "")
		b := mustOK(t, name, rec, http.StatusOK)
		orders, _ := b["orders"].([]any)
		got := make([]string, 0, len(orders))
		for _, o := range orders {
			m, _ := o.(map[string]any)
			got = append(got, fmt.Sprint(m["orderId"]))
		}
		slices.Sort(got)
		if !slices.Equal(got, idStrings(want...)) || b["orderCount"] != float64(4) || b["total"] != float64(400000) {
			t.Errorf("%s: %v, muốn các đơn %v, đủ 4 đơn 400000", name, b, idStrings(want...))
		}
		if len(want) < 4 && strings.Contains(rec.Body.String(), awayCode) {
			t.Errorf("%s: lộ mã đơn ở kho khác", name)
		}
	}
	check("không giới hạn", away, others, mine, current)
	e.staff.ExecSQL(t, e.shop.Tenant, "UPDATE identity.staff_access SET warehouse_ids = ARRAY[$2::uuid] WHERE user_id = $1", e.seller, e.shop.Warehouse)
	check("giới hạn kho", others, mine, current)
	e.limit(identity.ViewLimits{OwnOrders: true, OpenOtherOrders: true})
	check("giới hạn kho, xem được đơn người khác", mine, current)
}

// Kiểm đơn trùng xét mọi đơn: đơn ngoài phạm vi chỉ có số lượng ở hiddenCount, không có mã; không giới hạn thì đủ đơn,
// không có hiddenCount.
func TestOrderView_DuplicateCheck(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	mine, other := e.order(viewSeller), e.order(orderClerk)
	path := "/api/v1/order-duplicate-check?phone=0901234567&variantIds=" + e.v.String()
	check := func(name string, hidden any, want []string) {
		t.Helper()
		if got := e.ids(viewSeller, path); !slices.Equal(got, want) {
			t.Errorf("%s: %v, muốn %v", name, got, want)
		}
		if b := mustOK(t, name, e.as(viewSeller, http.MethodGet, path, ""), http.StatusOK); b["hiddenCount"] != hidden {
			t.Errorf("%s: hiddenCount %v, muốn %v", name, b["hiddenCount"], hidden)
		}
	}
	check("không giới hạn", nil, idStrings(mine, other))
	e.limit(identity.ViewLimits{OwnOrders: true})
	check("chỉ đơn mình tạo", 1.0, idStrings(mine))
}

// Người bị giới hạn không nhận được đơn website chưa ai tạo; tắt giới hạn thì nhận được.
func TestOrderView_ClaimWebOrder(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	web := e.order(orderClerk)
	e.set(web, "created_by", nil)
	path := "/api/v1/orders/" + web.String() + "/claim"
	e.limit(identity.ViewLimits{OwnOrders: true})
	expect(t, "nhận đơn website", e.as(viewSeller, http.MethodPost, path, ""), http.StatusForbidden, "forbidden")
	e.limit(identity.ViewLimits{})
	expect(t, "không giới hạn", e.as(viewSeller, http.MethodPost, path, ""), http.StatusNoContent, "")
}

// n = 1: đơn hôm qua 23:59 giờ Việt Nam không thấy, đơn 0 giờ hôm nay thấy; n = 2 thấy cả hai.
func TestOrderView_Days(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	now := time.Now().In(time.FixedZone("VN", 7*3600))
	midnight := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	today, yesterday := e.order(viewSeller), e.order(viewSeller)
	e.set(today, "created_at", midnight)
	e.set(yesterday, "created_at", midnight.Add(-time.Minute))
	for days, want := range map[int][]string{1: idStrings(today), 2: idStrings(today, yesterday)} {
		e.limit(identity.ViewLimits{OwnOrders: true, OwnOrdersDays: days})
		if got := e.ids(viewSeller, "/api/v1/orders"); !slices.Equal(got, want) {
			t.Errorf("%d ngày: %v, muốn %v", days, got, want)
		}
	}
	e.limit(identity.ViewLimits{OwnOrders: true, OwnOrdersDays: 1})
	expect(t, "chi tiết đơn hôm qua", e.as(viewSeller, http.MethodGet, "/api/v1/orders/"+yesterday.String(), ""),
		http.StatusForbidden, "forbidden")
}

// "Nhân viên bán hàng chỉ thấy đơn gắn cho mình": áp nhóm Bán hàng theo người phụ trách; người ngoài nhóm không đổi.
func TestOrderView_SalesAssignedOnly(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	assigned, own := e.order(orderClerk), e.order(viewSeller)
	e.set(assigned, "care_by", e.seller)
	e.set(own, "care_by", nil)
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error { return identity.EnsureDefaultRoles(t.Context(), tx, e.shop.Tenant) })
	e.limit(identity.ViewLimits{SalesAssignedOnly: true})
	if got := e.ids(viewSeller, "/api/v1/orders"); len(got) != 2 {
		t.Errorf("chưa xếp nhóm Bán hàng: %d đơn, muốn 2", len(got))
	}
	e.staff.ExecSQL(t, e.shop.Tenant, `UPDATE identity.staff_access
		SET role_id = (SELECT id FROM identity.roles WHERE key = 'sales') WHERE user_id = $1`, e.seller)
	if got := e.ids(viewSeller, "/api/v1/orders"); !slices.Equal(got, idStrings(assigned)) {
		t.Errorf("nhóm Bán hàng: %v, muốn chỉ đơn gắn cho mình", got)
	}
}

// Đơn trả hàng: người tạo đơn gốc và người lập đơn trả đều thấy đơn trả và phiếu; người lập đơn trả không vì thế mở được
// đơn gốc; người thứ ba không thấy gì, lọc theo đơn gốc cũng không lộ.
func TestOrderView_ReturnOrder(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	ids := e.refSeed()
	var ret uuid.UUID
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), "SELECT return_order_id FROM ord.returns WHERE id = $1", ids[refReturn]).Scan(&ret)
	})
	e.staff.ExecSQL(t, e.shop.Tenant, `UPDATE ord.orders SET created_by = (SELECT id FROM identity.users WHERE email = $2)
		WHERE id = $1`, ids[refOrder], orderViewer)
	e.limit(identity.ViewLimits{OwnOrders: true})
	const list = "/api/v1/orders?orderType=customer_return"
	for _, who := range []string{orderViewer, viewReturn} {
		if got := e.ids(who, list); !slices.Equal(got, idStrings(ret)) {
			t.Errorf("%s: đơn trả %v, muốn %s", who, got, ret)
		}
		if got := e.ids(who, "/api/v1/returns"); !slices.Equal(got, idStrings(ids[refReturn])) {
			t.Errorf("%s: phiếu trả %v", who, got)
		}
		mustOK(t, who+" mở đơn trả", e.as(who, http.MethodGet, "/api/v1/orders/"+ret.String(), ""), http.StatusOK)
	}
	source := "/api/v1/orders/" + ids[refOrder].String()
	mustOK(t, "người tạo mở đơn gốc", e.as(orderViewer, http.MethodGet, source, ""), http.StatusOK)
	expect(t, "người lập đơn trả mở đơn gốc", e.as(viewReturn, http.MethodGet, source, ""), http.StatusForbidden, "forbidden")
	if got := e.ids(viewReturn, "/api/v1/returns?orderId="+ids[refOrder].String()); !slices.Equal(got, idStrings(ids[refReturn])) {
		t.Errorf("người lập lọc phiếu theo đơn gốc: %v", got)
	}
	var code string
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), "SELECT code FROM ord.returns WHERE id = $1", ids[refReturn]).Scan(&code)
	})
	for _, path := range []string{
		list, "/api/v1/returns", "/api/v1/returns?orderId=" + ids[refOrder].String(), "/api/v1/returns?orderId=" + ret.String(),
		"/api/v1/returns?q=" + code,
	} {
		if got := e.ids(viewSeller, path); len(got) != 0 {
			t.Errorf("người thứ ba thấy %v ở %s", got, path)
		}
	}
}

// Người được giao kho chỉ thấy, chỉ mở được đơn của kho đó dù mọi công tắc tắt; công tắc "Chi tiết đơn hàng" không nới.
func TestOrderView_Warehouse(t *testing.T) {
	t.Parallel()
	e := newOrderScopeEnv(t)
	created := func(wh uuid.UUID, key string) string {
		return fmt.Sprint(mustOK(t, "tạo đơn", e.post(key, e.bodyAt(wh)), http.StatusCreated)["id"])
	}
	inMain, inW2 := created(e.shop.Warehouse, "a"), created(e.w2, "b")
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error {
		return identity.PutViewLimits(t.Context(), tx, uuid.New(), 0, identity.ViewLimits{OpenOtherOrders: true})
	})
	get := func(path string) *httptest.ResponseRecorder {
		return serveAs(e.srv, e.keys, http.MethodGet, path, orderClerkMain, "", "")
	}
	items, _ := mustOK(t, "danh sách", get("/api/v1/orders"), http.StatusOK)["items"].([]any)
	if len(items) != 1 {
		t.Errorf("danh sách %d đơn, muốn 1", len(items))
	}
	mustOK(t, "đơn kho mình", get("/api/v1/orders/"+inMain), http.StatusOK)
	expect(t, "đơn kho khác", get("/api/v1/orders/"+inW2), http.StatusForbidden, "forbidden")
}

// Gửi lại cùng Idempotency-Key sau khi đơn ra ngoài phạm vi: 403, không phát lại kết quả đã lưu.
func TestOrderView_NoReplayOutOfScope(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	id := e.order(viewSeller)
	e.limit(identity.ViewLimits{OwnOrders: true})
	claim := func() *httptest.ResponseRecorder {
		return serveAs(e.srv, e.shipAPIEnv.keys, http.MethodPost, "/api/v1/orders/"+id.String()+"/claim", viewSeller, "gui-lai", "")
	}
	expect(t, "lần đầu", claim(), http.StatusNoContent, "")
	expect(t, "gửi lại", claim(), http.StatusNoContent, "")
	e.set(id, "created_by", nil)
	expect(t, "gửi lại khi đã ngoài phạm vi", claim(), http.StatusForbidden, "forbidden")
}

// Phạm vi được xét lại trong transaction ghi: đơn đổi người tạo sau lúc kiểm ở cổng thì lệnh ghi vẫn dừng.
func TestOrderView_RecheckInWriteTx(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	id := e.order(viewSeller)
	ctx := context.WithValue(t.Context(), orderScopeKey{}, &orderScope{
		view: queries.OrderView{CreatedBy: &e.seller}, ids: map[orderRefKind][]uuid.UUID{refOrder: {id}}, write: true,
	})
	check := func() error {
		return tenancy.WithTenant(ctx, e.staff.App, e.shop.Tenant, func(tx pgx.Tx) error { return checkOrderScope(ctx, tx) })
	}
	if err := check(); err != nil {
		t.Fatalf("đơn của mình: %v", err)
	}
	e.set(id, "created_by", uuid.New())
	if err := check(); !errors.Is(err, errOrderHidden) {
		t.Errorf("đơn đã đổi người tạo: %v, muốn errOrderHidden", err)
	}
}

// visibleBySQL là các đơn mà ord.order_visible cho thấy với phạm vi v; visibleByList là các đơn danh sách trả với v.
func visibleBySQL(t *testing.T, s *testkit.Staff, tenant uuid.UUID, v queries.OrderView) []string {
	t.Helper()
	value, err := v.SettingValue()
	if err != nil {
		t.Fatal(err)
	}
	ctx := tenancy.WithSetting(t.Context(), db.Setting{Name: queries.OrderViewSetting, Value: value})
	var out []string
	if err := tenancy.WithTenant(ctx, s.App, tenant, func(tx pgx.Tx) error {
		// Ép chạy trong tiến trình song song: hai hàm khai PARALLEL SAFE (0840) phải cho cùng kết quả ở đó.
		if _, err := tx.Exec(ctx, "SET LOCAL debug_parallel_query = on"); err != nil {
			return err //nolint:wrapcheck // test
		}
		return tx.QueryRow(ctx, `SELECT coalesce(array_agg(id::text ORDER BY id::text), '{}') FROM ord.orders WHERE ord.order_visible(id)`).Scan(&out)
	}); err != nil {
		t.Fatal(err)
	}
	return out
}

func (e *orderViewEnv) visibleByList(v queries.OrderView) []string {
	e.t.Helper()
	var out []uuid.UUID
	if err := tenancy.WithTenant(e.t.Context(), e.staff.App, e.shop.Tenant, func(tx pgx.Tx) error {
		out = nil
		rows, _, err := queries.OrderList(e.t.Context(), tx, queries.OrderFilter{SellerID: e.shop.Seller, View: v}, queries.OrderCursor{}, 100)
		for _, r := range rows {
			out = append(out, r.ID)
		}
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return idStrings(out...)
}

// Hàm ord.order_visible và điều kiện viết thẳng của danh sách phải cùng nghĩa trên mọi tổ hợp phạm vi, kể cả đơn trả.
func TestOrderView_SQLMatchesList(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	ids := e.refSeed()
	old := e.order(viewSeller)
	e.set(old, "created_at", time.Now().Add(-72*time.Hour))
	e.set(e.order(viewSeller), "care_by", e.seller)
	e.set(e.order(orderClerk), "care_by", e.seller)
	e.set(e.order(orderClerk), "created_by", nil)
	e.set(ids[refOrder], "created_by", e.seller) // đơn gốc của đơn trả
	since, none := time.Now().Add(-24*time.Hour), []uuid.UUID{}
	sizes := map[int]bool{}
	for _, by := range []*uuid.UUID{nil, &e.seller} {
		for _, care := range []*uuid.UUID{nil, &e.seller} {
			for _, from := range []*time.Time{nil, &since} {
				for _, wh := range [][]uuid.UUID{nil, {e.shop.Warehouse}, none} {
					v := queries.OrderView{CreatedBy: by, CareBy: care, Since: from, Warehouses: wh}
					fn, list := visibleBySQL(t, e.staff, e.shop.Tenant, v), e.visibleByList(v)
					if !slices.Equal(fn, list) {
						t.Errorf("phạm vi %+v: hàm %v, danh sách %v", v, fn, list)
					}
					sizes[len(list)] = true
				}
			}
		}
	}
	if len(sizes) < 4 {
		t.Errorf("dữ liệu thử không phân biệt các phạm vi: %v", sizes)
	}
}

// Hai hàm giới hạn xem đơn không được chặn kế hoạch song song của câu gọi chúng (migration 0840).
func TestOrderView_ParallelSafe(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	if n := e.count(`SELECT count(*) FROM pg_proc WHERE proparallel = 's'
		AND oid IN ('ord.order_visible(uuid)'::regprocedure, 'ord.order_in_view(uuid,jsonb)'::regprocedure)`); n != 2 {
		t.Errorf("%d hàm PARALLEL SAFE, muốn 2", n)
	}
}

// API cài đặt: chưa lưu → mọi công tắc tắt, version 0; lưu rồi đọc lại đúng thân (days null giữ null); version cũ → 409;
// ngày ngoài 1..3650 → 422; thiếu quyền → 403; audit có trước và sau.
func TestViewLimitsAPI(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	const path = "/api/v1/identity/view-limits"
	body := func(version, days, roleDays string) string {
		return `{"ownOrders":true,"ownOrdersDays":` + days + `,"byRole":{"sales":{"on":true,"days":` + roleDays +
			`}},"salesAssignedOnly":false,"openOtherOrders":true,"version":` + version + `}`
	}
	first := mustOK(t, "chưa lưu", e.as(viewSeller, http.MethodGet, path, ""), http.StatusOK)
	if first["version"] != float64(0) || first["ownOrders"] != false || first["ownOrdersDays"] != nil || first["openOtherOrders"] != false {
		t.Errorf("mặc định: %v", first)
	}
	for _, days := range []string{"0", "-1", "3651"} {
		expect(t, "số ngày "+days, e.as(viewSeller, http.MethodPut, path, body("0", days, "null")), http.StatusUnprocessableEntity, "invalid_input")
		expect(t, "số ngày nhóm "+days, e.as(viewSeller, http.MethodPut, path, body("0", "null", days)), http.StatusUnprocessableEntity, "invalid_input")
	}
	saved := mustOK(t, "lưu", e.as(viewSeller, http.MethodPut, path, body("0", "3650", "null")), http.StatusOK)
	got := mustOK(t, "đọc lại", e.as(viewSeller, http.MethodGet, path, ""), http.StatusOK)
	role, _ := got["byRole"].(map[string]any)["sales"].(map[string]any)
	if got["version"] != saved["version"] || got["version"] == float64(0) || got["ownOrdersDays"] != float64(3650) ||
		role["on"] != true || role["days"] != nil || got["openOtherOrders"] != true {
		t.Errorf("đọc lại: %v", got)
	}
	expect(t, "version cũ", e.as(viewSeller, http.MethodPut, path, body("0", "1", "null")), http.StatusConflict, "version_conflict")
	expect(t, "thiếu quyền", e.as(orderClerk, http.MethodGet, path, ""), http.StatusForbidden, "forbidden")
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'identity.view_limits.update'
		AND before->>'ownOrders' = 'false' AND after->>'ownOrders' = 'true'`); n != 1 {
		t.Errorf("audit: %d dòng, muốn 1", n)
	}
}

// twin ghi cặp nghi trùng chưa xử lý của hai đơn.
func (e *orderViewEnv) twin(a, b uuid.UUID) {
	e.t.Helper()
	e.staff.ExecSQL(e.t, e.shop.Tenant, `INSERT INTO ord.order_duplicate_links (tenant_id, order_id, other_order_id, matched_by)
		VALUES ($1, least($2::uuid, $3::uuid), greatest($2::uuid, $3::uuid), 'phone')`, e.shop.Tenant, a, b)
}

// Đơn nghi trùng của một đơn: đơn của người khác chỉ được đếm, không lộ mã; hỏi đơn người khác → 403, báo không trùng với đơn
// đó cũng 403. Bật "Chi tiết đơn hàng": hỏi được đơn người khác, đơn thứ ba ngoài phạm vi vẫn chỉ được đếm.
func TestOrderView_DuplicatesOfOrder(t *testing.T) {
	t.Parallel()
	e := newOrderViewEnv(t)
	mine, mineToo, other, third := e.order(viewSeller), e.order(viewSeller), e.order(orderClerk), e.order(orderClerk)
	e.twin(mine, mineToo)
	e.twin(mine, other)
	e.twin(other, third)
	check := func(name string, id uuid.UUID, hidden any, want uuid.UUID, secret uuid.UUID) {
		t.Helper()
		rec := e.as(viewSeller, http.MethodGet, "/api/v1/order-duplicates?orderId="+id.String(), "")
		got := mustOK(t, name, rec, http.StatusOK)
		items, _ := got["items"].([]any)
		if len(items) != 1 || got["hiddenCount"] != hidden {
			t.Fatalf("%s: %v", name, got)
		}
		pair, _ := items[0].(map[string]any)
		me, _ := pair["order"].(map[string]any)
		twin, _ := pair["otherOrder"].(map[string]any)
		if me["id"] != id.String() || twin["id"] != want.String() {
			t.Errorf("%s: cặp %v, %v; muốn %s, %s", name, me["id"], twin["id"], id, want)
		}
		if strings.Contains(rec.Body.String(), secret.String()) {
			t.Errorf("%s: lộ mã đơn ngoài phạm vi", name)
		}
	}
	e.limit(identity.ViewLimits{OwnOrders: true})
	check("đơn của mình", mine, float64(1), mineToo, other)
	expect(t, "đơn người khác", e.as(viewSeller, http.MethodGet, "/api/v1/order-duplicates?orderId="+other.String(), ""),
		http.StatusForbidden, "forbidden")
	expect(t, "không trùng với đơn người khác", e.as(viewSeller, http.MethodPost,
		"/api/v1/order-duplicates/"+mine.String()+"/"+other.String()+"/resolve", `{"action":"not_duplicate"}`),
		http.StatusForbidden, "forbidden")
	e.limit(identity.ViewLimits{OwnOrders: true, OpenOtherOrders: true})
	check("mở đơn người khác", other, float64(1), mine, third)
}
