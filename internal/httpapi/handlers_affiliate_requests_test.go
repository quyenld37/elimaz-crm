package httpapi

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Đề nghị và người thứ hai qua API (CTV-8). Chủ shop là reqOwner (nhóm thật, makeOwner).
const (
	reqProposer = "de-nghi-ctv@elimaz.test" // đủ quyền đề nghị, không quyền quyết
	reqDecider  = "duyet-ctv@elimaz.test"   // chỉ quyền quyết
	requestsURL = "/api/v1/affiliate-change-requests"
	whyPhone    = "khách Hoa 0987111222 giới thiệu"
)

// newRequestsEnv dựng một CTV đang hoạt động (mã id), một đơn web chưa gắn CTV và hai nhân viên có quyền tách nhau.
func newRequestsEnv(t *testing.T) (e *reqAPIEnv, affiliateID, orderID string) {
	t.Helper()
	e = newReqAPIEnv(t, nil)
	affiliateID = e.affiliateOnWeb("wa_1")
	tenant := e.shop.Tenant
	for email, perms := range map[string][]string{
		reqProposer: {"affiliate.read", "affiliate.attribution.manage", "affiliate.attribution.override", "affiliate.adjust"},
		reqDecider:  {"affiliate.read", "affiliate.attribution.release", "affiliate.payout.approve"},
	} {
		e.staff.Grant(t, tenant, e.staff.User(t, tenant, email, "active"), perms, "all", "")
	}
	return e, affiliateID, e.webOrder("W-DENGHI", e.variant(e.shop.Seller, 199000, 3), 1, false).String()
}

func (e *reqAPIEnv) send(email, method, path, body string) *httptest.ResponseRecorder {
	return serveAs(e.srv, e.keys, method, path, email, e.nextKey(), body)
}

func attributionBody(affiliateID, orderID string) string {
	return fmt.Sprintf(`{"kind":"attribution","affiliateId":%q,"orderId":%q,"reason":%q}`, affiliateID, orderID, whyPhone)
}

func adjustmentBody(affiliateID string, amount int) string {
	return fmt.Sprintf(`{"kind":"adjustment","affiliateId":%q,"amount":%d,"reason":%q}`, affiliateID, amount, whyPhone)
}

func (e *reqAPIEnv) wantLedger(label string, rows int) {
	e.t.Helper()
	if n := e.count("SELECT count(*) FROM affiliate.affiliate_ledger_entries"); n != rows {
		e.t.Fatalf("%s: sổ có %d dòng, muốn %d", label, n, rows)
	}
}

// wantCleanAudit: lý do (whyPhone, có SĐT) không ở dòng audit nào.
func (e *reqAPIEnv) wantCleanAudit() {
	e.t.Helper()
	if n := e.count(`SELECT count(*) FROM identity.audit_logs AS l WHERE to_jsonb(l)::text LIKE '%0987111222%'`); n != 0 {
		e.t.Fatal("lý do lọt vào audit")
	}
}

// Trọn luồng: đề nghị, người khác duyệt; người đề nghị không tự duyệt; lý do không vào audit.
func TestChangeRequestAPI_Flow(t *testing.T) {
	t.Parallel()
	e, ctv, order := newRequestsEnv(t)
	r := e.ok("đề nghị", e.send(reqProposer, http.MethodPost, requestsURL, attributionBody(ctv, order)), http.StatusCreated)
	if r["status"] != "open" || r["canDecide"] != false || r["overThreshold"] != false || r["orderId"] != order || r["orderCode"] == nil ||
		r["affiliateName"] == nil || r["requestedByName"] == nil || r["reason"] != whyPhone || r["buyerTotal"] != float64(199000) || r["amount"] != nil || r["currentAffiliateId"] != nil {
		t.Fatalf("đề nghị: %v", r)
	}
	expect(t, "đơn đã có đề nghị", e.send(reqProposer, http.MethodPost, requestsURL, attributionBody(ctv, order)), http.StatusConflict, codeRequestOpen)

	l := e.ok("danh sách", e.get(reqDecider, requestsURL+"?status=open&kind=attribution&orderId="+order), http.StatusOK)
	items, _ := l["items"].([]any)
	if l["total"] != float64(1) || len(items) != 1 || items[0].(map[string]any)["canDecide"] != true { //nolint:forcetypeassert // test
		t.Fatalf("danh sách của người duyệt: %v", l)
	}
	path := fmt.Sprintf("%s/%s", requestsURL, r["id"])
	expect(t, "không quyền quyết", e.send(reqProposer, http.MethodPost, path+"/decide", `{"decision":"approve","version":1}`), http.StatusForbidden, codeForbidden)
	expect(t, "từ chối không lý do", e.send(reqDecider, http.MethodPost, path+"/decide", `{"decision":"reject","version":1}`), http.StatusUnprocessableEntity, codeInvalidInput)
	expect(t, "người khác hủy", e.send(reqDecider, http.MethodPost, path+"/cancel", `{"version":1}`), http.StatusForbidden, codeForbidden)
	expect(t, "duyệt không gửi tổng", e.send(reqDecider, http.MethodPost, path+"/decide", `{"decision":"approve","version":1}`), http.StatusUnprocessableEntity, codeInvalidInput)
	expect(t, "duyệt với tổng cũ", e.send(reqDecider, http.MethodPost, path+"/decide", `{"decision":"approve","version":1,"buyerTotal":198999}`), http.StatusConflict, codeVersionConflict)
	got := e.ok("duyệt", e.send(reqDecider, http.MethodPost, path+"/decide", `{"decision":"approve","version":1,"buyerTotal":199000}`), http.StatusOK)
	if got["status"] != "approved" || got["decidedByName"] == nil || got["decidedAt"] == nil || got["canDecide"] != false || got["buyerTotal"] != nil || got["version"] != float64(2) {
		t.Fatalf("sau khi duyệt: %v", got)
	}
	a := e.ok("ghi nhận", e.get(reqOwner, "/api/v1/affiliate-attributions/by-order/"+order), http.StatusOK)
	if a["affiliateId"] != ctv || a["sourceType"] != "staff" || a["reviewStatus"] != "ok" {
		t.Fatalf("ghi nhận: %v", a)
	}

	r = e.ok("đề nghị cộng", e.send(reqProposer, http.MethodPost, requestsURL, adjustmentBody(ctv, 200000)), http.StatusCreated)
	if r["amount"] != float64(200000) || r["overThreshold"] != nil || r["buyerTotal"] != nil || r["orderId"] != nil {
		t.Fatalf("đề nghị cộng: %v", r)
	}
	e.wantLedger("chờ duyệt", 0)
	e.ok("hủy", e.send(reqProposer, http.MethodPost, fmt.Sprintf("%s/%s/cancel", requestsURL, r["id"]), `{"version":1}`), http.StatusOK)
	e.wantLedger("đã hủy", 0)

	if n := e.count(`SELECT count(DISTINCT action) FROM identity.audit_logs WHERE action LIKE 'affiliate.change_request.%'`); n != 3 {
		t.Fatalf("audit có %d loại việc, muốn create, approve, cancel", n)
	}
	e.wantCleanAudit()
}

// API cũ: nhân viên bị chặn, Chủ shop dùng như trước; số âm như trước.
func TestChangeRequestAPI_OldRoutes(t *testing.T) {
	t.Parallel()
	e, ctv, order := newRequestsEnv(t)
	byOrder, adjust := "/api/v1/affiliate-attributions/by-order/"+order, "/api/v1/affiliates/"+ctv+"/adjustments"
	set := fmt.Sprintf(`{"affiliateId":%q,"reason":%q}`, ctv, whyPhone)
	money := func(n int) string { return fmt.Sprintf(`{"amount":%d,"reason":%q}`, n, whyPhone) }
	expect(t, "nhân viên gắn", e.send(reqProposer, http.MethodPut, byOrder, set), http.StatusConflict, codeApprovalRequired)
	expect(t, "nhân viên cộng", e.send(reqProposer, http.MethodPost, adjust, money(50000)), http.StatusConflict, codeApprovalRequired)
	e.wantLedger("bị chặn", 0)
	e.ok("nhân viên trừ", e.send(reqProposer, http.MethodPost, adjust, money(-50000)), http.StatusCreated)
	e.wantLedger("số âm", 2)
	e.ok("chủ gắn", e.send(reqOwner, http.MethodPut, byOrder, set), http.StatusOK)
	e.ok("chủ cộng", e.send(reqOwner, http.MethodPost, adjust, money(50000)), http.StatusCreated)
	e.wantLedger("chủ cộng", 4)
	if r := e.ok("chủ đề nghị", e.send(reqOwner, http.MethodPost, requestsURL, adjustmentBody(ctv, 1000)), http.StatusCreated); r["status"] != "approved" {
		t.Fatalf("đề nghị của chủ: %v", r)
	}
	e.wantLedger("chủ đề nghị", 6)
	if n := e.count("SELECT count(*) FROM affiliate.change_requests WHERE status = 'approved' AND decided_by = requested_by"); n != 3 {
		t.Fatalf("có %d đề nghị đã duyệt của chủ, muốn 3", n)
	}
	e.wantCleanAudit()
}

// Quyền tạo và quyết theo loại đề nghị: thiếu quyền của đúng loại đó thì 403.
func TestChangeRequestAPI_PermissionByKind(t *testing.T) {
	t.Parallel()
	e, ctv, order := newRequestsEnv(t)
	tenant := e.shop.Tenant
	grant := func(email string, perms ...string) {
		e.staff.Grant(t, tenant, e.staff.User(t, tenant, email, "active"), append(perms, "affiliate.read"), "all", "")
	}
	grant("chi-gan@elimaz.test", "affiliate.attribution.manage", "affiliate.attribution.release")
	grant("chi-cong@elimaz.test", "affiliate.adjust", "affiliate.payout.approve")
	bodies := map[string]string{"chi-gan@elimaz.test": attributionBody(ctv, order), "chi-cong@elimaz.test": adjustmentBody(ctv, 1000)}
	for who, other := range map[string]string{"chi-gan@elimaz.test": "chi-cong@elimaz.test", "chi-cong@elimaz.test": "chi-gan@elimaz.test"} {
		expect(t, who+" tạo loại kia", e.send(who, http.MethodPost, requestsURL, bodies[other]), http.StatusForbidden, codeForbidden)
		r := e.ok(who+" tạo", e.send(who, http.MethodPost, requestsURL, bodies[who]), http.StatusCreated)
		expect(t, other+" quyết loại kia", e.send(other, http.MethodPost, fmt.Sprintf("%s/%s/decide", requestsURL, r["id"]),
			`{"decision":"approve","version":1}`), http.StatusForbidden, codeForbidden)
		expect(t, who+" tự duyệt", e.send(who, http.MethodPost, fmt.Sprintf("%s/%s/decide", requestsURL, r["id"]),
			`{"decision":"approve","version":1}`), http.StatusForbidden, codeSelfApproval)
	}
	e.wantLedger("cuối", 0)
}

// Cho tính cần affiliate.attribution.release, Không tính cần affiliate.attribution.manage; người thiếu quyền không làm đổi gì,
// kể cả lần xét lại sau 409.
func TestRelease_NeedsPermission(t *testing.T) {
	t.Parallel()
	e, ctv, order := newRequestsEnv(t)
	byOrder := "/api/v1/affiliate-attributions/by-order/" + order
	a := e.ok("gắn", e.send(reqOwner, http.MethodPut, byOrder, fmt.Sprintf(`{"affiliateId":%q,"reason":%q}`, ctv, whyPhone)), http.StatusOK)
	e.staff.ExecSQL(t, e.shop.Tenant, `UPDATE affiliate.affiliate_attributions SET review_status = 'held', review_reason = 'buyer_total' WHERE id = $1`, a["id"])
	review := func(email string, release bool, version any) *httptest.ResponseRecorder {
		return e.send(email, http.MethodPost, fmt.Sprintf("/api/v1/affiliate-attributions/%s/review", a["id"]),
			fmt.Sprintf(`{"version":%v,"release":%t,"reason":%q}`, version, release, whyPhone))
	}
	expect(t, "thiếu quyền Cho tính", review(reqProposer, true, a["version"]), http.StatusForbidden, codeForbidden)
	expect(t, "thiếu quyền Cho tính, version cũ", review(reqProposer, true, 99), http.StatusForbidden, codeForbidden)
	expect(t, "thiếu quyền Không tính", review(reqDecider, false, a["version"]), http.StatusForbidden, codeForbidden)
	if got := e.ok("đọc lại", e.get(reqOwner, byOrder), http.StatusOK); got["reviewStatus"] != "held" || got["version"] != a["version"] {
		t.Fatalf("lần bị chặn vẫn đổi ghi nhận: %v", got)
	}
	got := e.ok("Cho tính", review(reqDecider, true, a["version"]), http.StatusOK)
	if got["reviewStatus"] != "ok" {
		t.Fatalf("Cho tính: %v", got)
	}
}

// Người mua của đơn: đủ số, không có SĐT hay địa chỉ; ghi nhận không có thì 404.
func TestAttributionBuyerAPI(t *testing.T) {
	t.Parallel()
	const path = "/api/v1/affiliate-attributions/buyer/"
	e, ctv, order := newRequestsEnv(t)
	a := e.ok("gắn", e.send(reqOwner, http.MethodPut, "/api/v1/affiliate-attributions/by-order/"+order,
		fmt.Sprintf(`{"affiliateId":%q,"reason":%q}`, ctv, whyPhone)), http.StatusOK)
	rec := e.get(reqDecider, path+fmt.Sprint(a["id"]))
	raw := rec.Body.String()
	b := e.ok("người mua", rec, http.StatusOK)
	orders, _ := b["orders"].([]any)
	if b["total"] != float64(199000) || b["holdAmount"] != float64(3_000_000) || b["holdDays"] != float64(30) || b["orderCount"] != float64(1) || len(orders) != 1 {
		t.Fatalf("người mua: %v", b)
	}
	if o, _ := orders[0].(map[string]any); o["orderId"] != order || o["orderCode"] == nil || o["amount"] != float64(199000) || o["samePhone"] != true ||
		o["sameAddress"] != true || o["reviewStatus"] != "ok" || o["isCurrent"] != true || o["createdAt"] == nil || len(o) != 8 {
		t.Fatalf("đơn: %v", orders[0])
	}
	var phone, line string
	e.staff.Exec(t, e.shop.Tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT right(ship_phone, 9), ship_address ->> 'line' FROM ord.orders WHERE id = $1`, order).Scan(&phone, &line)
	})
	if phone == "" || line == "" || strings.Contains(raw, phone) || strings.Contains(raw, line) {
		t.Fatalf("thân lộ SĐT hay địa chỉ (hoặc đơn thử thiếu): %s", raw)
	}
	expect(t, "không có", e.get(reqDecider, path+uuid.NewString()), http.StatusNotFound, codeNotFound)
}
