package httpapi

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity"
)

// makeOwner xếp reqOwner vào nhóm Chủ shop thật: luật người thứ hai (CTV-8) nhận ra chủ bằng nhóm, không bằng quyền.
func (e *reqAPIEnv) makeOwner() {
	e.t.Helper()
	tenant := e.shop.Tenant
	e.staff.Exec(e.t, tenant, func(tx pgx.Tx) error { return identity.EnsureDefaultRoles(e.t.Context(), tx, tenant) })
	e.staff.ExecSQL(e.t, tenant, `UPDATE identity.staff_access SET role_id = (SELECT id FROM identity.roles WHERE key = 'owner')
		WHERE user_id = (SELECT id FROM identity.users WHERE email = $1)`, reqOwner)
}

// affiliateOnWeb tạo một CTV đang hoạt động qua API, gắn tài khoản web account; trả mã CTV.
func (e *reqAPIEnv) affiliateOnWeb(account string) string {
	e.t.Helper()
	e.makeOwner()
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

// Bấm Cho tính trên số cũ: 409, nhưng kết quả xét mới đã lưu nên tải lại là thấy, không kẹt mãi. Đơn 199.000đ đang giữ theo
// luật cũ, xét lại thì hết dấu hiệu.
func TestAffiliateAttributionAPI_StaleRelease(t *testing.T) {
	t.Parallel()
	e := newReqAPIEnv(t, nil)
	affiliateID := e.affiliateOnWeb("wa_1")
	byOrder := "/api/v1/affiliate-attributions/by-order/" + e.webOrder("W-SOCU", e.variant(e.shop.Seller, 199000, 3), 1, false).String()
	a := e.ok("gắn CTV", serveAs(e.srv, e.keys, http.MethodPut, byOrder, reqOwner, e.nextKey(),
		fmt.Sprintf(`{"affiliateId":%q,"reason":"khách xác nhận"}`, affiliateID)), http.StatusOK)
	e.staff.ExecSQL(t, e.shop.Tenant, `UPDATE affiliate.affiliate_attributions
		SET review_status = 'held', review_reason = 'burst', judged_key = NULL, judged_amount = NULL WHERE id = $1`, a["id"])
	expect(t, "bấm trên số cũ", serveAs(e.srv, e.keys, http.MethodPost, fmt.Sprintf("/api/v1/affiliate-attributions/%s/review", a["id"]),
		reqOwner, e.nextKey(), fmt.Sprintf(`{"version":%v,"release":true}`, a["version"])), http.StatusConflict, codeVersionConflict)
	got := e.ok("tải lại", e.get(reqOwner, byOrder), http.StatusOK)
	if got["reviewStatus"] != "ok" || got["version"] == a["version"] {
		t.Fatalf("sau khi tải lại: %v", got)
	}
}

// Trang CTV không nói vì sao đơn bị giữ hay không tính: CTV biết luật nào chặn thì biết cách lách.
func TestPortal_HeldHidesReason(t *testing.T) {
	t.Parallel()
	e := newReqAPIEnv(t, nil)
	affiliateID := e.affiliateOnWeb("wa_1")
	byOrder := "/api/v1/affiliate-attributions/by-order/" + e.webOrder("W-GIU", e.variant(e.shop.Seller, 199000, 3), 1, false).String()
	a := e.ok("gắn CTV", serveAs(e.srv, e.keys, http.MethodPut, byOrder, reqOwner, e.nextKey(),
		fmt.Sprintf(`{"affiliateId":%q,"reason":"khách xác nhận"}`, affiliateID)), http.StatusOK)
	for _, c := range []struct{ review, reason, state, shown string }{
		{"held", "buyer_total", "held", ""},
		{"held", "self_purchase", "held", ""},
		{"rejected", "self_purchase", "not_counted", "not_counted"},
		{"rejected", "buyer_is_affiliate", "not_counted", "not_counted"},
	} {
		e.staff.ExecSQL(t, e.shop.Tenant, `UPDATE affiliate.affiliate_attributions SET review_status = $2, review_reason = $3 WHERE id = $1`,
			a["id"], c.review, c.reason)
		raw := e.portal("wa_1", "me/orders")
		if !strings.Contains(raw, fmt.Sprintf(`"state":%q,"reason":%q`, c.state, c.shown)) || strings.Contains(raw, c.reason) {
			t.Errorf("%s/%s: %s", c.review, c.reason, raw)
		}
		if got := e.ok("nhân viên đọc", e.get(reqOwner, byOrder), http.StatusOK); got["reviewReason"] != c.reason {
			t.Errorf("nhân viên vẫn phải thấy lý do: %v", got["reviewReason"])
		}
	}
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

// Lý do duyệt hồ sơ nhận tiền khác tên: nhân viên đọc lại được cùng ai duyệt, lúc nào; audit và trang CTV trên website không
// có; hồ sơ CTV đã xóa thì không trả nữa dù database còn.
func TestAffiliatePayoutProfileAPI_ApproveNote(t *testing.T) {
	t.Parallel()
	const note = "Chị Hoa là vợ, đã gọi video xác nhận"
	e := newReqAPIEnv(t, nil)
	path := "/api/v1/affiliates/" + e.affiliateOnWeb("wa_1")
	e.staff.ExecSQL(t, e.shop.Tenant, `INSERT INTO affiliate.affiliate_payout_profiles
			(tenant_id, affiliate_id, bank_bin, bank_name, account_holder, holder_matches, updated_at)
		SELECT tenant_id, id, '970436', 'Vietcombank', 'TRAN THI HOA', false, now() FROM affiliate.affiliates`)
	post := func(path, body string) *httptest.ResponseRecorder {
		return serveAs(e.srv, e.keys, http.MethodPost, path, reqOwner, e.nextKey(), body)
	}
	verify := func(reason string) *httptest.ResponseRecorder {
		return post(path+"/payout-profile/verify", fmt.Sprintf(`{"version":1,"reason":%q}`, reason))
	}
	expect(t, "501 ký tự", verify(strings.Repeat("ố", 501)), http.StatusBadRequest, codeBadRequest)
	expect(t, "số giấy tờ", verify("CCCD của vợ 001.090.012.345"), http.StatusUnprocessableEntity, codeInvalidInput)
	expect(t, "9 ký tự", verify(strings.Repeat("ố", 9)), http.StatusUnprocessableEntity, codeHolderMismatch)

	profile := func() map[string]any {
		p, _ := e.ok("hồ sơ CTV", e.get(reqOwner, path), http.StatusOK)["profile"].(map[string]any)
		return p
	}
	if p := profile(); p["exists"] != true || p["approveNote"] != nil || p["verifiedBy"] != nil || p["verifiedByName"] != nil {
		t.Fatalf("chưa duyệt: %v", p)
	}
	for label, p := range map[string]map[string]any{"duyệt": e.ok("duyệt", verify(note), http.StatusOK), "đọc lại": profile()} {
		if p["approveNote"] != note || p["verified"] != true || p["verifiedAt"] == nil || p["verifiedBy"] == nil || p["verifiedByName"] == nil {
			t.Fatalf("%s: %v", label, p)
		}
	}

	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'affiliate.payout_profile.verify' AND after ->> 'hasReason' = 'true'`); n != 1 {
		t.Fatalf("audit duyệt: %d dòng, muốn 1", n)
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs AS l WHERE to_jsonb(l)::text LIKE '%' || $1 || '%'`, note); n != 0 {
		t.Fatal("lý do lọt vào audit")
	}
	if raw := e.portal("wa_1", "me"); !strings.Contains(raw, `"accountHolder":"TRAN THI HOA"`) || strings.Contains(raw, note) ||
		strings.Contains(raw, "approveNote") || strings.Contains(raw, "verifiedBy") {
		t.Fatalf("trang CTV: %s", raw)
	}

	e.ok("đóng", post(path+"/status", `{"version":3,"status":"closed","reason":"CTV xin nghỉ"}`), http.StatusOK)
	e.ok("xóa", post(path+"/erase-personal-data", `{"version":4}`), http.StatusOK)
	if p := profile(); p["verified"] != true || p["approveNote"] != nil {
		t.Fatalf("hồ sơ đã xóa: %v", p)
	}
	if n := e.count(`SELECT count(*) FROM affiliate.affiliate_payout_profiles WHERE approve_note = $1`, note); n != 1 {
		t.Fatal("lý do phải còn trong database")
	}
}

// Danh sách và chi tiết kỳ chi trả cùng ba tổng; khoản bị chặn, dồn kỳ sau, chuyển lỗi không tính.
func TestAffiliatePayoutRunAPI_Totals(t *testing.T) {
	t.Parallel()
	e := newReqAPIEnv(t, nil)
	run := e.writeID(`INSERT INTO affiliate.payout_runs (tenant_id, period, kind, status, cutoff_at, threshold, tax_policy, prepared_by, prepared_at)
		SELECT tenant_id, '2026-11', 'real', 'approved', now(), 200000, '{"rateBp":1000,"threshold":5000000}', id, now()
		FROM identity.users WHERE email = $1 RETURNING id::text`, reqOwner)
	for i, p := range []struct {
		status     string
		gross, tax int64
	}{
		{"draft", 6_000_000, 600_000},
		{"approved", 300_000, 0},
		{"paid", 5_000_000, 500_000},
		{"blocked", 7_000_000, 0},
		{"carried", -50_000, 0},
		{"failed", 8_000_000, 800_000},
	} {
		f := e.ok("tạo CTV", serveAs(e.srv, e.keys, http.MethodPost, "/api/v1/affiliates", reqOwner, e.nextKey(),
			fmt.Sprintf(`{"fullName":"Nguyễn Văn Nam","phone":"091234560%d"}`, i)), http.StatusCreated)
		e.staff.ExecSQL(t, e.shop.Tenant, `INSERT INTO affiliate.payouts
				(tenant_id, run_id, affiliate_id, trial, gross, tax_withheld, net, status, bank_reference, paid_at, recorded_by)
			SELECT tenant_id, id, $2::uuid, false, $3::bigint, $4::bigint, $3::bigint - $4::bigint, $5::text,
			       CASE WHEN $5::text = 'paid' THEN 'FT1' END, CASE WHEN $5::text = 'paid' THEN now() END,
			       CASE WHEN $5::text = 'paid' THEN prepared_by END
			FROM affiliate.payout_runs WHERE id = $1`, run, f["id"], p.gross, p.tax, p.status)
	}
	const path = "/api/v1/affiliate-payout-runs"
	items, _ := e.ok("danh sách", e.get(reqOwner, path), http.StatusOK)["items"].([]any)
	if len(items) != 1 {
		t.Fatalf("danh sách: %v", items)
	}
	for label, got := range map[string]any{
		"danh sách": items[0], "chi tiết": e.ok("chi tiết", e.get(reqOwner, path+"/"+run), http.StatusOK)["run"],
	} {
		r, _ := got.(map[string]any)
		if r["grossTotal"] != float64(11_300_000) || r["taxTotal"] != float64(1_100_000) || r["netTotal"] != float64(10_200_000) ||
			r["payable"] != float64(3) || r["paidCount"] != float64(1) {
			t.Fatalf("%s: %v", label, r)
		}
	}
}

// writeID chạy câu ghi q có RETURNING một cột chữ trong shop, trả giá trị đó.
func (e *reqAPIEnv) writeID(q string, args ...any) string {
	e.t.Helper()
	var id string
	e.staff.Exec(e.t, e.shop.Tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(e.t.Context(), q, args...).Scan(&id)
	})
	return id
}

// portal gọi GET trang CTV của tài khoản web account, đòi 200, trả thân thô.
func (e *reqAPIEnv) portal(account, page string) string {
	e.t.Helper()
	owner, err := identity.LoadUser(e.t.Context(), e.staff.App, reqOwner)
	if err != nil {
		e.t.Fatal(err)
	}
	req := httptest.NewRequestWithContext(e.t.Context(), http.MethodGet, "/api/v1/web/affiliate/"+page, http.NoBody)
	req.Header.Set("Authorization", "Bearer "+e.serviceKey(owner, "web.affiliate.portal"))
	req.Header.Set("X-Web-Account-Id", account)
	rec := httptest.NewRecorder()
	e.srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		e.t.Fatalf("trang CTV %s: %d %s", page, rec.Code, rec.Body.String())
	}
	return rec.Body.String()
}

// wantPortalHidesNote: trang CTV thấy đơn không được tính với một mã chung, không thấy lý do thật hay chữ nhân viên nhập.
func (e *reqAPIEnv) wantPortalHidesNote(account, note string) {
	e.t.Helper()
	if raw := e.portal(account, "me/orders"); !strings.Contains(raw, `"reason":"not_counted"`) || strings.Contains(raw, note) ||
		strings.Contains(raw, "manual") {
		e.t.Fatalf("trang CTV: %s", raw)
	}
}
