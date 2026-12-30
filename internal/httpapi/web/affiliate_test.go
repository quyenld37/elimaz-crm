package web_test

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi"
	"elimaz.com.vn/crm/internal/modules/affiliate"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/realtime/realtimetest"
)

// openProgram mở chương trình CTV: điều khoản phát hành, quy tắc mặc định đã duyệt, chế độ pilot. Trả mã điều khoản.
func (e *env) openProgram(t *testing.T) uuid.UUID {
	t.Helper()
	w := affiliate.Writer{Queue: queue.NewQueue(), Realtime: &realtimetest.RecordingBus{}}
	a := affiliate.Actor{TenantID: e.tenant, StaffID: e.owner.UserID}
	now := time.Date(2027, 1, 5, 3, 0, 0, 0, time.UTC)
	var terms affiliate.Terms
	e.app(func(tx pgx.Tx) error {
		ctx := t.Context()
		tv, err := w.CreateTerms(ctx, tx, "2027-01-01", "Điều khoản", "Một tầng.", a, now)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if terms, err = w.PublishTerms(ctx, tx, tv.ID, a, now); err != nil {
			return err //nolint:wrapcheck // test
		}
		r, err := w.CreateRule(ctx, tx, affiliate.RuleInput{Name: "Mặc định", Scope: "default", RateBP: 300}, a, now)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if _, err := w.ApproveRule(ctx, tx, r.ID, a, now); err != nil {
			return err //nolint:wrapcheck // test
		}
		s, v, err := affiliate.LoadSettings(ctx, tx)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		s.Mode = affiliate.ModePilot
		_, _, err = w.SaveSettings(ctx, tx, s, v, a, now)
		return err //nolint:wrapcheck // test
	})
	return terms.ID
}

func (e *env) webJSON(method, path, key, idem, account, body string) *httptest.ResponseRecorder {
	e.t.Helper()
	req := httptest.NewRequestWithContext(e.t.Context(), method, path, strings.NewReader(body))
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	hdr := []string{}
	if idem != "" {
		hdr = append(hdr, "Idempotency-Key", idem)
	}
	if account != "" {
		hdr = append(hdr, "X-Web-Account-Id", account)
	}
	return e.send(req, key, hdr...)
}

func body(t *testing.T, rec *httptest.ResponseRecorder, want int) map[string]any {
	t.Helper()
	if rec.Code != want {
		t.Fatalf("mã %d, muốn %d: %s", rec.Code, want, rec.Body.String())
	}
	var m map[string]any
	if rec.Body.Len() > 0 && json.Unmarshal(rec.Body.Bytes(), &m) != nil {
		t.Fatalf("thân không phải JSON: %s", rec.Body.String())
	}
	return m
}

// [CT01, Task 291, 289, 294] Đường website: khóa thiếu quyền → 403; config phản ánh chế độ; đăng ký bằng tài khoản người
// mua, SĐT trùng → 409; chưa là CTV → 404 not_affiliate; mã chưa duyệt → không hiệu lực; sau duyệt: tra mã, ghi lượt bấm (gửi
// lại cùng clickId không thành lượt thứ hai), tạo link, danh sách link kèm lượt bấm, đơn rỗng, khoản rỗng.
func TestWebAffiliate_Portal(t *testing.T) {
	e := newEnv(t, nil)
	termsID := e.openProgram(t)
	track, portal := e.serviceKey("web.affiliate.track"), e.serviceKey("web.affiliate.portal")

	if rec := e.webJSON(http.MethodGet, "/api/v1/web/affiliate/config", portal, "", "", ""); rec.Code != http.StatusForbidden {
		t.Fatalf("khóa thiếu quyền: %d", rec.Code)
	}
	cfg := body(t, e.webJSON(http.MethodGet, "/api/v1/web/affiliate/config", track, "", "", ""), http.StatusOK)
	if cfg["enabled"] != true || cfg["windowDays"] != float64(7) || cfg["cookieName"] != "elz_ref" {
		t.Fatalf("config: %v", cfg)
	}
	body(t, e.webJSON(http.MethodGet, "/api/v1/web/affiliate/me", portal, "", "wa_1", ""), http.StatusNotFound)
	apply := fmt.Sprintf(`{"fullName":"Nguyễn Văn Nam","phone":"0912345678","termsId":%q}`, termsID)
	me := body(t, e.webJSON(http.MethodPost, "/api/v1/web/affiliate/applications", portal, "ap1", "wa_1", apply), http.StatusCreated)
	if me["status"] != "pending" {
		t.Fatalf("đăng ký: %v", me)
	}
	body(t, e.webJSON(http.MethodPost, "/api/v1/web/affiliate/applications", portal, "ap2", "wa_2", apply), http.StatusConflict)
	body(t, e.webJSON(http.MethodGet, "/api/v1/web/affiliate/codes/NAM001", track, "", "", ""), http.StatusOK)

	// Nhân viên xác thực và duyệt (qua module).
	w := affiliate.Writer{Queue: queue.NewQueue(), Realtime: &realtimetest.RecordingBus{}}
	a := affiliate.Actor{TenantID: e.tenant, StaffID: e.owner.UserID}
	now := time.Date(2027, 1, 6, 3, 0, 0, 0, time.UTC)
	e.app(func(tx pgx.Tx) error {
		f, err := affiliate.ByWebAccount(t.Context(), tx, "wa_1")
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err = verifyAndApprove(t, tx, w, f, a, now)
		return err
	})
	code := body(t, e.webJSON(http.MethodGet, "/api/v1/web/affiliate/codes/nam001", track, "", "", ""), http.StatusOK)
	if code["valid"] != true || code["code"] != "NAM001" {
		t.Fatalf("tra mã: %v", code)
	}
	me = body(t, e.webJSON(http.MethodGet, "/api/v1/web/affiliate/me", portal, "", "wa_1", ""), http.StatusOK)
	if me["status"] != "active" || me["code"] != "NAM001" {
		t.Fatalf("trang CTV: %v", me)
	}
	link := body(t, e.webJSON(http.MethodPost, "/api/v1/web/affiliate/me/links", portal, "l1", "wa_1",
		`{"landingPath":"/san-pham/vay-hoa?utm_source=fb&mau=do","label":"Váy hoa"}`), http.StatusCreated)
	if link["landingPath"] != "/san-pham/vay-hoa?mau=do" {
		t.Fatalf("link: %v", link)
	}
	body(t, e.webJSON(http.MethodPost, "/api/v1/web/affiliate/me/links", portal, "l2", "wa_1", `{"landingPath":"//evil.com"}`), http.StatusUnprocessableEntity)

	key := sha256.Sum256([]byte("phien-1"))
	clickID := uuid.NewString()
	click := fmt.Sprintf(`{"clickId":%q,"code":"NAM001","landingPath":"/san-pham/vay-hoa?mau=do","sessionKeyHash":%q,"userAgent":"Mozilla/5.0 (iPhone) Safari","occurredAt":%q}`,
		clickID, hex.EncodeToString(key[:]), time.Now().UTC().Format(time.RFC3339))
	r1 := body(t, e.webJSON(http.MethodPost, "/api/v1/web/affiliate/clicks", track, "c1", "", click), http.StatusCreated)
	if r1["valid"] != true || r1["counted"] != true {
		t.Fatalf("lượt bấm: %v", r1)
	}
	body(t, e.webJSON(http.MethodPost, "/api/v1/web/affiliate/clicks", track, "c2", "", click), http.StatusCreated)
	if n := e.staff.CountIn(t, e.tenant, "SELECT count(*) FROM affiliate.affiliate_clicks"); n != 1 {
		t.Fatalf("gửi lại cùng clickId: %d lượt", n)
	}
	links := body(t, e.webJSON(http.MethodGet, "/api/v1/web/affiliate/me/links", portal, "", "wa_1", ""), http.StatusOK)
	if items, _ := links["items"].([]any); len(items) != 1 || items[0].(map[string]any)["clicks30d"] != float64(1) { //nolint:forcetypeassert // test
		t.Fatalf("link kèm lượt bấm: %v", links)
	}
	orders := body(t, e.webJSON(http.MethodGet, "/api/v1/web/affiliate/me/orders", portal, "", "wa_1", ""), http.StatusOK)
	if items, _ := orders["items"].([]any); len(items) != 0 {
		t.Fatalf("đơn: %v", orders)
	}
	body(t, e.webJSON(http.MethodGet, "/api/v1/web/affiliate/me/payouts", portal, "", "wa_1", ""), http.StatusOK)
	body(t, e.webJSON(http.MethodGet, "/api/v1/web/affiliate/me/orders", portal, "", "wa_2", ""), http.StatusNotFound)
}

// Khách gõ tay mã CTV ở trang thanh toán (referralRef.typedCode): mã đúng → đơn gắn CTV, hoa hồng dự kiến 3% tiền hàng
// (350.000 → 10.500); mã không có → đơn vẫn tạo, không gắn ai.
func TestWebCreateOrder_TypedReferralCode(t *testing.T) {
	t.Parallel()
	o := newOrderEnv(t, nil)
	now := time.Date(2027, 1, 10, 3, 0, 0, 0, time.UTC) // sau khi chương trình và CTV đã duyệt
	o.serve(func(d *httpapi.Deps) { d.Now = func() time.Time { return now } })
	w := affiliate.Writer{Queue: queue.NewQueue(), Realtime: &realtimetest.RecordingBus{}}
	ctv := o.activeAffiliate(t, w)
	v := o.product("PCTV", "[]").Variants[0].ID
	o.stock(v, 5)
	for i, c := range []struct {
		name, code           string
		attributed, expected int
	}{
		{"mã đúng, gõ chữ thường có dấu cách", " " + strings.ToLower(ctv.Code.String) + " ", 1, 10500},
		{"mã không có", "KHONGCO999", 0, 0},
	} {
		t.Run(c.name, func(t *testing.T) {
			ord := o.order(phone(700+i), "", quoteLine(v, 1, 350000))
			raw := strings.Replace(ord.body(), `"note":`, fmt.Sprintf(`"referralRef":{"typedCode":%q},"note":`, c.code), 1)
			rec := o.placeRaw(o.key, ord.ref, raw)
			id := created(t, rec.Code, rec.Body.Bytes()).OrderID
			o.app(func(tx pgx.Tx) error { return w.OnOrderEvent(t.Context(), tx, o.tenant, id, now) }) // như consumer CTV
			if n := o.staff.CountIn(t, o.tenant, `SELECT count(*) FROM affiliate.affiliate_attributions
				WHERE order_id = $1 AND affiliate_id = $2 AND source_type = 'code' AND review_status = 'ok'`, id, ctv.ID); n != c.attributed {
				t.Errorf("ghi nhận cho CTV = %d, muốn %d", n, c.attributed)
			}
			if n := o.staff.CountIn(t, o.tenant, `SELECT coalesce(sum(amount), 0)::int FROM affiliate.commissions
				WHERE order_id = $1 AND status = 'estimated'`, id); n != c.expected {
				t.Errorf("hoa hồng dự kiến = %d, muốn %d", n, c.expected)
			}
		})
	}
}

// verifyAndApprove xác thực trực tiếp rồi duyệt CTV f, như nhân viên làm trên màn CTV.
func verifyAndApprove(t *testing.T, tx pgx.Tx, w affiliate.Writer, f affiliate.Affiliate, a affiliate.Actor, now time.Time) (affiliate.Affiliate, error) {
	t.Helper()
	f, err := w.VerifyIdentity(t.Context(), tx, f.ID, f.Version, "in_person", "gặp trực tiếp", a, now)
	if err != nil {
		return f, err //nolint:wrapcheck // test
	}
	return w.Approve(t.Context(), tx, f.ID, f.Version, "", "", a, now) //nolint:wrapcheck // test
}

// activeAffiliate mở chương trình rồi duyệt một CTV đang hoạt động.
func (e *env) activeAffiliate(t *testing.T, w affiliate.Writer) affiliate.Affiliate {
	t.Helper()
	terms := e.openProgram(t)
	a := affiliate.Actor{TenantID: e.tenant, StaffID: e.owner.UserID}
	now := time.Date(2027, 1, 6, 3, 0, 0, 0, time.UTC)
	ph, _ := customer.NormalizePhone("0912345678")
	var f affiliate.Affiliate
	e.app(func(tx pgx.Tx) (err error) {
		in := affiliate.Input{FullName: "Nguyễn Văn Nam", Phone: ph, WebAccountID: "wa_1"}
		if f, err = w.Apply(t.Context(), tx, in, terms, affiliate.Actor{TenantID: e.tenant}, now); err != nil {
			return err //nolint:wrapcheck // test
		}
		f, err = verifyAndApprove(t, tx, w, f, a, now)
		return err
	})
	return f
}
