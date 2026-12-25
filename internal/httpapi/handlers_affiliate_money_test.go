package httpapi

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"elimaz.com.vn/crm/internal/modules/identity"
)

// affiliateOnWeb tạo một CTV đang hoạt động qua API, gắn tài khoản web account; trả mã CTV.
func (e *reqAPIEnv) affiliateOnWeb(account string) string {
	e.t.Helper()
	post := func(path, body string, status int) map[string]any {
		e.t.Helper()
		return e.ok(path, serveAs(e.srv, e.keys, http.MethodPost, path, reqOwner, e.nextKey(), body), status)
	}
	id := fmt.Sprint(post("/api/v1/affiliates", `{"fullName":"Nguyễn Văn Nam","phone":"0912345678"}`, http.StatusCreated)["id"])
	post("/api/v1/affiliates/"+id+"/verify-identity", `{"version":1,"method":"in_person","note":"gặp ở shop"}`, http.StatusOK)
	post("/api/v1/affiliates/"+id+"/approve", `{"version":2}`, http.StatusOK)
	e.staff.ExecSQL(e.t, e.shop.Tenant, `UPDATE affiliate.affiliates SET web_account_id = $2 WHERE id = $1`, id, account)
	return id
}

// Lý do nhân viên nhập khi gắn CTV rồi khi loại đơn tạm giữ: nhân viên đọc lại được cùng tên người và lúc xử lý; audit và
// trang CTV trên website không có; dài quá 500 ký tự là yêu cầu sai, không phải lỗi máy chủ.
func TestAffiliateAttributionAPI_Note(t *testing.T) {
	t.Parallel()
	const setNote, rejectNote = "khách Hoa 0987111222 xác nhận", "trùng địa chỉ nhà 12 Lê Lợi"
	e := newReqAPIEnv(t, nil)
	affiliateID := e.affiliateOnWeb("wa_1")
	byOrder := "/api/v1/affiliate-attributions/by-order/" + e.webOrder("W-LYDO", e.variant(e.shop.Seller, 199000, 3), 1, false).String()
	send := func(method, path, body string) *httptest.ResponseRecorder {
		return serveAs(e.srv, e.keys, method, path, reqOwner, e.nextKey(), body)
	}
	wantNote := func(label string, a map[string]any, note, status string) {
		t.Helper()
		if a["reviewNote"] != note || a["reviewStatus"] != status || a["reviewedBy"] == nil || a["reviewedByName"] == nil || a["reviewedAt"] == nil {
			t.Fatalf("%s: %v", label, a)
		}
	}

	setBody := func(reason string) string { return fmt.Sprintf(`{"affiliateId":%q,"reason":%q}`, affiliateID, reason) }
	expect(t, "gắn, lý do 501 ký tự", send(http.MethodPut, byOrder, setBody(strings.Repeat("ố", 501))), http.StatusBadRequest, codeBadRequest)
	a := e.ok("gắn CTV", send(http.MethodPut, byOrder, setBody(setNote)), http.StatusOK)
	wantNote("gắn CTV", a, setNote, "ok")

	e.staff.ExecSQL(t, e.shop.Tenant, `UPDATE affiliate.affiliate_attributions SET review_status = 'held', review_reason = 'burst' WHERE id = $1`, a["id"])
	review := fmt.Sprintf("/api/v1/affiliate-attributions/%s/review", a["id"])
	reviewBody := func(reason string) string {
		return fmt.Sprintf(`{"version":%v,"release":false,"reason":%q}`, a["version"], reason)
	}
	expect(t, "loại, lý do 501 ký tự", send(http.MethodPost, review, reviewBody(strings.Repeat("ố", 501))), http.StatusBadRequest, codeBadRequest)
	wantNote("loại đơn", e.ok("loại đơn", send(http.MethodPost, review, reviewBody(rejectNote)), http.StatusOK), rejectNote, "rejected")
	wantNote("đọc lại", e.ok("đọc lại", e.get(reqOwner, byOrder), http.StatusOK), rejectNote, "rejected")

	const audits = `SELECT count(*) FROM identity.audit_logs WHERE action IN ('affiliate.attribution.set', 'affiliate.attribution.review')`
	if n := e.count(audits); n != 2 {
		t.Fatalf("audit: %d dòng, muốn 2", n)
	}
	for _, note := range []string{setNote, rejectNote} {
		if n := e.count(`SELECT count(*) FROM identity.audit_logs AS l WHERE to_jsonb(l)::text LIKE '%' || $1 || '%'`, note); n != 0 {
			t.Fatalf("lý do %q lọt vào audit", note)
		}
	}
	e.wantPortalHidesNote("wa_1", rejectNote)
}

// [CTV-4] Sổ hoa hồng tìm theo mã CTV hoặc mã đơn, trả total; chi tiết kèm tên quy tắc đã áp dụng, chưa có quy tắc thì
// không có trường đó.
func TestAffiliateCommissionAPI_SearchAndRuleName(t *testing.T) {
	t.Parallel()
	e := newReqAPIEnv(t, nil)
	affiliateID := e.affiliateOnWeb("wa_1")
	order := e.webOrder("W-TIM", e.variant(e.shop.Seller, 199000, 3), 1, false)
	send := func(method, path, body string) *httptest.ResponseRecorder {
		return serveAs(e.srv, e.keys, method, path, reqOwner, e.nextKey(), body)
	}
	e.ok("gắn CTV", send(http.MethodPut, "/api/v1/affiliate-attributions/by-order/"+order.String(),
		fmt.Sprintf(`{"affiliateId":%q,"reason":"khách xác nhận"}`, affiliateID)), http.StatusOK)

	var id string
	for q, total := range map[string]int{"nam001": 1, "%25": 0} {
		l := e.ok("tìm "+q, e.get(reqOwner, "/api/v1/affiliate-commissions?q="+q), http.StatusOK)
		items, _ := l["items"].([]any)
		if l["total"] != float64(total) || len(items) != total {
			t.Fatalf("tìm %q: %v", q, l)
		}
		if total == 1 {
			id = fmt.Sprint(items[0].(map[string]any)["id"]) //nolint:forcetypeassert // test
		}
	}
	detail := func() map[string]any {
		return e.ok("chi tiết", e.get(reqOwner, "/api/v1/affiliate-commissions/"+id), http.StatusOK)
	}
	if d := detail(); d["ruleName"] != nil {
		t.Fatalf("chưa có quy tắc: %v", d["ruleName"])
	}
	rule := e.ok("soạn quy tắc", send(http.MethodPost, "/api/v1/affiliate-commission-rules",
		`{"name":"Mặc định","scope":"default","rateBp":300}`), http.StatusCreated)
	e.staff.ExecSQL(t, e.shop.Tenant, `UPDATE affiliate.commissions SET rule_id = $2, rate_bp = 300, amount = 0 WHERE id = $1`, id, rule["id"])
	if d := detail(); d["ruleName"] != "Mặc định" {
		t.Fatalf("tên quy tắc: %v", d["ruleName"])
	}
}

// wantPortalHidesNote: trang CTV thấy đơn không được tính với mã lý do, không thấy chữ nhân viên nhập.
func (e *reqAPIEnv) wantPortalHidesNote(account, note string) {
	e.t.Helper()
	owner, err := identity.LoadUser(e.t.Context(), e.staff.App, reqOwner)
	if err != nil {
		e.t.Fatal(err)
	}
	req := httptest.NewRequestWithContext(e.t.Context(), http.MethodGet, "/api/v1/web/affiliate/me/orders", http.NoBody)
	req.Header.Set("Authorization", "Bearer "+e.serviceKey(owner, "web.affiliate.portal"))
	req.Header.Set("X-Web-Account-Id", account)
	rec := httptest.NewRecorder()
	e.srv.ServeHTTP(rec, req)
	if raw := rec.Body.String(); rec.Code != http.StatusOK || !strings.Contains(raw, `"reason":"manual"`) || strings.Contains(raw, note) {
		e.t.Fatalf("trang CTV: %d %s", rec.Code, raw)
	}
}
