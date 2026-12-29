package httpapi

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/affiliate"
	"elimaz.com.vn/crm/internal/platform/config"
	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
	"elimaz.com.vn/crm/internal/platform/logging"
)

const (
	affOwner = "chu-ctv@elimaz.test"
	affMgr   = "quan-ly-ctv@elimaz.test"
)

// affEnv: couponEnv cộng một Chủ (đủ quyền CTV) và một Quản lý CTV.
func newAffEnv(t *testing.T) *couponEnv {
	t.Helper()
	e := newCouponEnv(t)
	keys, err := fieldcrypt.ParseKeyring(logging.Secret("k1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="))
	if err != nil {
		t.Fatal(err)
	}
	authE := &authEnv{t: t, keys: e.keys}
	e.srv = NewServer(Deps{
		Config: config.Config{ConsoleOrigins: []string{testOrigin}}, DB: e.staff.App,
		Logger: slog.New(slog.DiscardHandler), Access: authE.verifier(), Now: func() time.Time { return e.now }, ChannelKeys: keys,
	})
	e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, affOwner, "active"), rolePerms(t, "owner"), "all", "")
	e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, affMgr, "active"), rolePerms(t, "affiliate_manager"), "all", "")
	return e
}

// [Task 282–301] Đường nhân viên của module CTV đi trọn: bán hàng không có quyền; mở chương trình đòi quy tắc mặc định và
// điều khoản; soạn, phát hành điều khoản; soạn, duyệt quy tắc; đổi chế độ pilot; tạo CTV, xác thực, duyệt ra mã;
// danh sách đếm theo trạng thái; Quản lý CTV không duyệt được quy tắc, không xem được hồ
// sơ đầy đủ; hồ sơ nhập xong chỉ trả 4 số cuối; xem đầy đủ no-replay: gửi lại cùng khóa → already_processed.
func TestAffiliateAPI_StaffFlow(t *testing.T) { //nolint:gocognit,funlen // một kịch bản đọc liền
	t.Parallel()
	e := newAffEnv(t)
	expect(t, "bán hàng", e.do(http.MethodGet, "/api/v1/affiliates", couponSale, "", ""), http.StatusForbidden, "forbidden")
	s := e.ok("cài đặt mặc định", e.do(http.MethodGet, "/api/v1/affiliate-settings", affMgr, "", ""), http.StatusOK)
	if s["mode"] != "off" || s["windowDays"] != float64(7) || s["payoutThreshold"] != float64(200000) {
		t.Fatalf("mặc định: %v", s)
	}
	s["mode"] = "pilot"
	body := jsonBody(t, s)
	expect(t, "mở khi thiếu điều kiện", e.do(http.MethodPut, "/api/v1/affiliate-settings", affOwner, "s1", body),
		http.StatusUnprocessableEntity, "policy_incomplete")
	expect(t, "quản lý CTV sửa cài đặt", e.do(http.MethodPut, "/api/v1/affiliate-settings", affMgr, "s2", body),
		http.StatusForbidden, "forbidden")

	terms := e.ok("soạn điều khoản", e.do(http.MethodPost, "/api/v1/affiliate-terms", affOwner, "t1",
		`{"version":"2027-01-01","title":"Điều khoản CTV","body":"Một tầng."}`), http.StatusCreated)
	e.ok("phát hành", e.do(http.MethodPost, fmt.Sprintf("/api/v1/affiliate-terms/%s/publish", terms["id"]), affOwner, "t2", ""), http.StatusOK)
	rule := e.ok("soạn quy tắc", e.do(http.MethodPost, "/api/v1/affiliate-commission-rules", affMgr, "r1",
		`{"name":"Mặc định","scope":"default","rateBp":300}`), http.StatusCreated)
	expect(t, "quản lý CTV duyệt quy tắc", e.do(http.MethodPost, fmt.Sprintf("/api/v1/affiliate-commission-rules/%s/approve", rule["id"]), affMgr, "r2", ""),
		http.StatusForbidden, "forbidden")
	e.ok("chủ duyệt quy tắc", e.do(http.MethodPost, fmt.Sprintf("/api/v1/affiliate-commission-rules/%s/approve", rule["id"]), affOwner, "r3", ""), http.StatusOK)
	s = e.ok("mở pilot", e.do(http.MethodPut, "/api/v1/affiliate-settings", affOwner, "s3", body), http.StatusOK)
	if s["mode"] != "pilot" {
		t.Fatalf("chế độ: %v", s["mode"])
	}

	f := e.ok("tạo CTV", e.do(http.MethodPost, "/api/v1/affiliates", affMgr, "a1",
		`{"fullName":"Nguyễn Văn Nam","phone":"0912 345 678","email":"nam@example.com"}`), http.StatusCreated)
	id := f["id"].(string) //nolint:forcetypeassert // test
	if f["phone"] != "+84912345678" || f["status"] != "pending" {
		t.Fatalf("CTV mới: %v", f)
	}
	expect(t, "ghi chú có số giấy tờ", e.do(http.MethodPost, "/api/v1/affiliates/"+id+"/verify-identity", affMgr, "a3",
		`{"version":1,"method":"vneid","note":"CCCD 001234567890"}`), http.StatusUnprocessableEntity, "invalid_input")
	e.ok("xác thực", e.do(http.MethodPost, "/api/v1/affiliates/"+id+"/verify-identity", affMgr, "a4",
		`{"version":1,"method":"video_call","note":"gọi video khớp ảnh"}`), http.StatusOK)
	expect(t, "version cũ", e.do(http.MethodPost, "/api/v1/affiliates/"+id+"/approve", affMgr, "a5", `{"version":1}`),
		http.StatusConflict, "version_conflict")
	f = e.ok("duyệt", e.do(http.MethodPost, "/api/v1/affiliates/"+id+"/approve", affMgr, "a6", `{"version":2,"tier":"koc"}`), http.StatusOK)
	if f["code"] != "NAM001" || f["status"] != "active" || f["tier"] != "koc" {
		t.Fatalf("sau duyệt: %v", f)
	}
	e.staff.ExecSQL(t, e.tenant, `UPDATE platform.websites SET domain = 'web.shop.test' WHERE is_default`)
	if d := e.ok("chi tiết CTV", e.do(http.MethodGet, "/api/v1/affiliates/"+id, affMgr, "", ""), http.StatusOK); d["websiteDomain"] != "web.shop.test" {
		t.Fatalf("tên miền dựng link: %v", d["websiteDomain"])
	}
	list := e.ok("danh sách", e.do(http.MethodGet, "/api/v1/affiliates?q=nam", affMgr, "", ""), http.StatusOK)
	counts, _ := list["counts"].(map[string]any)
	if items, _ := list["items"].([]any); len(items) != 1 || counts["active"] != float64(1) {
		t.Fatalf("danh sách: %v", list)
	}
	if m, _ := list["summary"].(map[string]any); m == nil || m["approvedTotal"] != float64(0) || m["readyCount"] != float64(0) {
		t.Fatalf("ô số danh sách (trang đầu có summary): %v", list["summary"])
	}
	if items, _ := list["items"].([]any); len(items) == 1 {
		if row, _ := items[0].(map[string]any); row["ordersRecent"] != float64(0) || row["deliveredRecent"] != float64(0) {
			t.Fatalf("số đơn 30 ngày của CTV mới: %v", row)
		}
	}
	if w := e.do(http.MethodGet, "/api/v1/affiliate-commissions/export", affMgr, "", ""); w.Code != http.StatusOK ||
		!strings.Contains(w.Header().Get("Content-Disposition"), "so-hoa-hong-") || w.Body.Len() == 0 {
		t.Fatalf("xuất sổ hoa hồng: %d %q", w.Code, w.Header().Get("Content-Disposition"))
	}

	expect(t, "xem đầy đủ khi chưa có hồ sơ", e.do(http.MethodPost, "/api/v1/affiliates/"+id+"/payout-profile/reveal", affOwner, "p0", ""),
		http.StatusNotFound, "not_found")
	expect(t, "quản lý CTV xem đầy đủ", e.do(http.MethodPost, "/api/v1/affiliates/"+id+"/payout-profile/reveal", affMgr, "p1", ""),
		http.StatusForbidden, "forbidden")
	p := e.ok("nhập hồ sơ", e.do(http.MethodPut, "/api/v1/affiliates/"+id+"/payout-profile", affMgr, "p2",
		`{"idNumber":"001090012345","bankBin":"970436","bankName":"Vietcombank","bankAccount":"0123456789012","accountHolder":"NGUYEN VAN NAM"}`), http.StatusOK)
	if p["bankLast4"] != "9012" || p["holderMatches"] != true || p["verified"] != false {
		t.Fatalf("hồ sơ che: %v", p)
	}
	for k, v := range p {
		if sv, ok := v.(string); ok && (sv == "0123456789012" || sv == "001090012345") {
			t.Fatalf("hồ sơ che lộ số đầy đủ ở %s", k)
		}
	}
	full := e.ok("xem đầy đủ", e.do(http.MethodPost, "/api/v1/affiliates/"+id+"/payout-profile/reveal", affOwner, "p3", ""), http.StatusOK)
	if full["bankAccount"] != "0123456789012" || full["idNumber"] != "001090012345" {
		t.Fatalf("xem đầy đủ: %v", full)
	}
	expect(t, "xem lại cùng khóa", e.do(http.MethodPost, "/api/v1/affiliates/"+id+"/payout-profile/reveal", affOwner, "p3", ""),
		http.StatusConflict, "already_processed")
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs WHERE action = 'affiliate.payout_profile.revealed'`); n != 1 {
		t.Fatalf("audit xem đầy đủ: %d dòng", n)
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs WHERE before::text LIKE '%0912345678%' OR after::text LIKE '%0912345678%'`); n != 0 {
		t.Fatalf("SĐT lọt vào audit")
	}
	d := e.ok("hồ sơ CTV", e.do(http.MethodGet, "/api/v1/affiliates/"+id, affMgr, "", ""), http.StatusOK)
	if a, _ := d["affiliate"].(map[string]any); a["code"] != "NAM001" {
		t.Fatalf("chi tiết: %v", d)
	}
	runs := e.ok("kỳ chi rỗng", e.do(http.MethodGet, "/api/v1/affiliate-payout-runs", affMgr, "", ""), http.StatusOK)
	if items, _ := runs["items"].([]any); len(items) != 0 {
		t.Fatalf("kỳ chi: %v", runs)
	}
	expect(t, "lập kỳ tháng chưa hết", e.do(http.MethodPost, "/api/v1/affiliate-payout-runs", affMgr, "k1", `{"period":"2026-12","kind":"trial"}`),
		http.StatusUnprocessableEntity, "period_not_ended")
}

// [CTV-3] Xóa CTV: gắn cờ, dữ liệu còn trong database nhưng API không trả SĐT, email; bấm lại không đổi gì; đúng một dòng
// audit, không có SĐT; tạo lại được CTV cùng SĐT.
// Hồ sơ đã xóa còn đủ dữ liệu trong database, nhưng API không trả SĐT, email, link kênh, ghi chú xác thực cho ai.
func TestAffiliateOut_ErasedHidesPersonalData(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 12, 25, 9, 0, 0, 0, time.UTC)
	f := affiliate.Affiliate{Phone: "+84900000001", Email: "a@example.com", Channels: "https://example.com/kenh", IdentityNote: "gặp ở shop"}
	if out := affiliateOut(f, true, nil); !out.Phone.Set || !out.Email.Set || !out.Channels.Set || !out.IdentityNote.Set {
		t.Fatalf("hồ sơ chưa xóa phải đủ: %+v", out)
	}
	f.ErasedAt = &now
	if out := affiliateOut(f, true, nil); out.Phone.Set || out.Email.Set || out.Channels.Set || out.IdentityNote.Set || !out.ErasedAt.Set {
		t.Fatalf("hồ sơ đã xóa còn lộ: %+v", out)
	}
}

// Lý do duyệt hồ sơ nhận tiền chỉ có ở hồ sơ cho nhân viên của CTV chưa xóa.
func TestStaffProfileOut_ErasedHidesNote(t *testing.T) {
	t.Parallel()
	p := affiliate.StaffProfile{ApproveNote: "Chị Hoa là vợ của CTV", VerifiedByName: "Lan"}
	if out := staffProfileOut(p, false); out.ApproveNote.Value != p.ApproveNote || out.VerifiedByName.Value != "Lan" {
		t.Fatalf("chưa xóa phải đủ: %+v", out)
	}
	if out := staffProfileOut(p, true); out.ApproveNote.Set || !out.VerifiedByName.Set {
		t.Fatalf("đã xóa còn lộ: %+v", out)
	}
}

func TestAffiliateAPI_Erase(t *testing.T) {
	t.Parallel()
	e := newAffEnv(t)
	create := `{"fullName":"Nguyễn Văn Nam","phone":"0912 345 678","email":"nam@example.com"}`
	f := e.ok("tạo CTV", e.do(http.MethodPost, "/api/v1/affiliates", affMgr, "x1", create), http.StatusCreated)
	path := fmt.Sprintf("/api/v1/affiliates/%s", f["id"])
	expect(t, "xóa khi chờ duyệt", e.do(http.MethodPost, path+"/erase-personal-data", affOwner, "x2", `{"version":1}`),
		http.StatusUnprocessableEntity, "invalid_transition")
	e.ok("từ chối", e.do(http.MethodPost, path+"/status", affMgr, "x3", `{"version":1,"status":"rejected","reason":"không phù hợp"}`), http.StatusOK)
	expect(t, "quản lý CTV xóa", e.do(http.MethodPost, path+"/erase-personal-data", affMgr, "x4", `{"version":2}`), http.StatusForbidden, "forbidden")
	for _, key := range []string{"x5", "x6"} { // hai lần bấm, hai khóa chống trùng
		f = e.ok("xóa "+key, e.do(http.MethodPost, path+"/erase-personal-data", affOwner, key, `{"version":2}`), http.StatusOK)
		if f["erasedAt"] == nil || f["version"] != float64(3) || f["phone"] != nil || f["email"] != nil {
			t.Fatalf("sau khi xóa (%s): %v", key, f)
		}
	}
	d := e.ok("xem hồ sơ đã xóa", e.do(http.MethodGet, path, affOwner, "", ""), http.StatusOK)
	if a, _ := d["affiliate"].(map[string]any); a["erasedAt"] == nil || a["phone"] != nil || a["email"] != nil {
		t.Fatalf("chi tiết hồ sơ đã xóa: %v", d)
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM affiliate.affiliates WHERE phone = '+84912345678' AND email = 'nam@example.com'`); n != 1 {
		t.Fatalf("SĐT, email phải còn trong database: %d dòng", n)
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs WHERE action = 'affiliate.erase_personal_data'`); n != 1 {
		t.Fatalf("audit xóa: %d dòng, muốn 1", n)
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs WHERE before::text LIKE '%912345678%' OR after::text LIKE '%912345678%'`); n != 0 {
		t.Fatal("SĐT lọt vào audit")
	}
	again := e.ok("tạo lại cùng SĐT", e.do(http.MethodPost, "/api/v1/affiliates", affMgr, "x7", create), http.StatusCreated)
	wantPhoneOwner(t, "hồ sơ thứ ba cùng SĐT", e.do(http.MethodPost, "/api/v1/affiliates", affMgr, "x8", create), again["id"])
}

// wantPhoneOwner đòi 409 affiliate_phone_taken chỉ gồm error, request_id và affiliateId của hồ sơ đang giữ SĐT.
func wantPhoneOwner(t *testing.T, label string, rec *httptest.ResponseRecorder, id any) {
	t.Helper()
	b := decodeJSON(t, rec)
	if rec.Code != http.StatusConflict || len(b) != 3 || b["error"] != "affiliate_phone_taken" || b["request_id"] == nil ||
		b["affiliateId"] != id {
		t.Fatalf("%s: %d %s", label, rec.Code, rec.Body.String())
	}
}

// [CTV-4] Lỗi trùng SĐT (thêm, sửa) kèm mã hồ sơ đang giữ, không kèm SĐT hay tên; danh sách lọc nhóm, lọc đã xóa, trả
// total.
func TestAffiliateAPI_ListFilters(t *testing.T) {
	t.Parallel()
	e := newAffEnv(t)
	create := func(key, body string) map[string]any {
		return e.ok("tạo "+key, e.do(http.MethodPost, "/api/v1/affiliates", affMgr, key, body), http.StatusCreated)
	}
	owner := create("l1", `{"fullName":"Nguyễn Văn Nam","phone":"0912345601"}`)
	other := create("l2", `{"fullName":"Trần Thị Hoa","phone":"0912345602","tier":"koc"}`)
	wantPhoneOwner(t, "thêm trùng", e.do(http.MethodPost, "/api/v1/affiliates", affMgr, "l3",
		`{"fullName":"Lê Văn Tám","phone":"0912345601"}`), owner["id"])
	wantPhoneOwner(t, "sửa trùng", e.do(http.MethodPatch, fmt.Sprintf("/api/v1/affiliates/%s", other["id"]), affMgr, "l4",
		`{"version":1,"fullName":"Trần Thị Hoa","phone":"0912345601"}`), owner["id"])

	for query, total := range map[string]int{"": 2, "?limit=1": 2, "?tier=koc": 1, "?erased=true": 0} {
		l := e.ok(query, e.do(http.MethodGet, "/api/v1/affiliates"+query, affMgr, "", ""), http.StatusOK)
		if l["total"] != float64(total) {
			t.Fatalf("%s: %v", query, l)
		}
	}
}

// Mốc giữ đơn: màn cũ không gửi hai trường mới thì giữ giá trị đang lưu; gửi ngoài khoảng, kể cả 0, thì từ chối.
func TestAffiliateSettingsAPI_BuyerHold(t *testing.T) {
	t.Parallel()
	e := newAffEnv(t)
	const path = "/api/v1/affiliate-settings"
	want := func(label string, s map[string]any, amount, days float64) {
		t.Helper()
		if s["buyerHoldAmount"] != amount || s["buyerHoldDays"] != days {
			t.Fatalf("%s: %v đồng, %v ngày", label, s["buyerHoldAmount"], s["buyerHoldDays"])
		}
	}
	s := e.ok("mặc định", e.do(http.MethodGet, path, affOwner, "", ""), http.StatusOK)
	want("mặc định", s, 3_000_000, 30)
	s["buyerHoldAmount"], s["buyerHoldDays"] = 5_000_000, 45
	s = e.ok("đổi mốc", e.do(http.MethodPut, path, affOwner, "h1", jsonBody(t, s)), http.StatusOK)
	want("đổi mốc", s, 5_000_000, 45)
	delete(s, "buyerHoldAmount")
	delete(s, "buyerHoldDays")
	s = e.ok("không gửi", e.do(http.MethodPut, path, affOwner, "h2", jsonBody(t, s)), http.StatusOK)
	want("không gửi", s, 5_000_000, 45)
	s["buyerHoldAmount"] = 0
	expect(t, "mốc 0", e.do(http.MethodPut, path, affOwner, "h3", jsonBody(t, s)), http.StatusUnprocessableEntity, "invalid_input")
	s["buyerHoldAmount"], s["buyerHoldDays"] = 5_000_000, 91
	expect(t, "91 ngày", e.do(http.MethodPut, path, affOwner, "h4", jsonBody(t, s)), http.StatusBadRequest, codeBadRequest)
	want("sau từ chối", e.ok("đọc lại", e.do(http.MethodGet, path, affOwner, "", ""), http.StatusOK), 5_000_000, 45)
}

func jsonBody(t *testing.T, v any) string {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// Trùng CCCD: từ chối kèm hồ sơ đang dùng số đó, số CCCD không vào thân lỗi hay audit. Trùng tài khoản ngân hàng: vẫn duyệt,
// cảnh báo có ở hồ sơ trước và sau khi duyệt.
func TestAffiliateAPI_DuplicateIdentity(t *testing.T) {
	t.Parallel()
	const cccd, account = "001090012345", "0123456789012"
	e := newAffEnv(t)
	create := func(key, phone, idNumber string) (id, path string) {
		t.Helper()
		f := e.ok("tạo "+key, e.do(http.MethodPost, "/api/v1/affiliates", affMgr, key,
			fmt.Sprintf(`{"fullName":"Nguyễn Văn Nam","phone":%q}`, phone)), http.StatusCreated)
		id = fmt.Sprint(f["id"])
		path = "/api/v1/affiliates/" + id
		e.ok("hồ sơ "+key, e.do(http.MethodPut, path+"/payout-profile", affMgr, key+"-hs", fmt.Sprintf(
			`{"idNumber":%q,"bankBin":"970436","bankName":"Vietcombank","bankAccount":%q,"accountHolder":"NGUYEN VAN NAM"}`, idNumber, account)), http.StatusOK)
		return id, path
	}
	first, _ := create("a", "0912345678", cccd)
	second, path := create("b", "0987654321", cccd)
	verify := func(key string, version int) *httptest.ResponseRecorder {
		return e.do(http.MethodPost, path+"/payout-profile/verify", affOwner, key, fmt.Sprintf(`{"version":%d}`, version))
	}
	rec := verify("v1", 1)
	if raw := rec.Body.String(); strings.Contains(raw, cccd) || strings.Contains(raw, account) {
		t.Fatalf("thân lỗi lộ số: %s", raw)
	}
	if b := decodeJSON(t, rec); rec.Code != http.StatusConflict || b["error"] != "duplicate_identity" || b["affiliateId"] != first ||
		b["affiliateCode"] != nil || b["debtAmount"] != nil {
		t.Fatalf("trùng CCCD: %d %v", rec.Code, b)
	}

	e.ok("sửa CCCD", e.do(http.MethodPut, path+"/payout-profile", affMgr, "b-hs2", fmt.Sprintf(
		`{"idNumber":"079190002345","bankBin":"970436","bankName":"Vietcombank","bankAccount":%q,"accountHolder":"NGUYEN VAN NAM"}`, account)), http.StatusOK)
	profile := func() map[string]any {
		p, _ := e.ok("hồ sơ CTV", e.do(http.MethodGet, path, affMgr, "", ""), http.StatusOK)["profile"].(map[string]any)
		return p
	}
	before := profile()
	approved := e.ok("duyệt", verify("v2", 2), http.StatusOK)
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs WHERE action = 'affiliate.payout_profile.verify' AND after ->> 'identityProven' = 'true'`); n != 1 {
		t.Fatalf("audit ghi đã xác thực danh tính: %d dòng", n)
	}
	for label, p := range map[string]map[string]any{"trước khi duyệt": before, "duyệt": approved, "sau khi duyệt": profile()} {
		shared, _ := p["sharedBank"].([]any)
		if len(shared) != 1 || shared[0].(map[string]any)["affiliateId"] != first { //nolint:forcetypeassert // test
			t.Fatalf("%s: %v", label, p["sharedBank"])
		}
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs AS l
		WHERE to_jsonb(l)::text LIKE '%001090012345%' OR to_jsonb(l)::text LIKE '%079190002345%' OR to_jsonb(l)::text LIKE '%0123456789012%'`); n != 0 {
		t.Fatalf("số giấy tờ lọt vào audit của %s: %d dòng", second, n)
	}
}

func TestAffiliateDetail_DebtAndCode(t *testing.T) {
	t.Parallel()
	id := uuid.New()
	body, status, ok := detailedError(fmt.Errorf("duyệt: %w", &affiliate.DuplicateIdentityError{AffiliateID: id, Code: "NAM001", Debt: 50000}))
	if !ok || status != http.StatusConflict || body.Error != "duplicate_identity" || *body.AffiliateID != id.String() ||
		*body.AffiliateCode != "NAM001" || *body.DebtAmount != 50000 {
		t.Fatalf("%v %d %+v", ok, status, body)
	}
}
