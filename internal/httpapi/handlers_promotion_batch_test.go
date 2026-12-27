package httpapi

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/google/uuid"
)

func (e *couponEnv) auditCount(action string) int {
	e.t.Helper()
	return e.staff.CountIn(e.t, e.tenant, `SELECT count(*) FROM identity.audit_logs WHERE action = $1`, action)
}

// Sửa, tắt, xóa cả đợt mã qua HTTP (KM-2): quyền, version, bỏ trần bằng null, gửi lại cùng khóa, một dòng audit cho cả
// đợt; đã dùng thì khóa ô và không xóa được.
func TestCouponAPI_BatchManage(t *testing.T) {
	t.Parallel()
	e := newCouponEnv(t)
	b := e.ok("tạo", e.do(http.MethodPost, "/api/v1/coupon-batches", couponManager, "k1", `{"name":"Đợt","status":"disabled",
		"codes":["DOT-01","DOT-02","DOT-03"],"template":{"name":"Đợt","discountKind":"percent","value":1000,"maxDiscount":50000,
		"maxUses":2,"validFrom":"2026-12-01T00:00:00Z","validTo":"2027-01-01T00:00:00Z"}}`), http.StatusCreated)
	id, _ := b["id"].(string)
	if b["status"] != "disabled" || b["version"] != float64(1) {
		t.Fatalf("đợt tạo tắt: %v", b)
	}
	path := "/api/v1/coupon-batches/" + id
	patch := func(email, key, body string) *httptest.ResponseRecorder {
		return e.do(http.MethodPatch, path, email, key, body)
	}
	expect(t, "sale sửa", patch(couponSale, "p0", `{"version":1,"name":"x"}`), http.StatusForbidden, "forbidden")
	expect(t, "sale xóa", e.do(http.MethodDelete, path+"?version=1", couponSale, "d0", ""), http.StatusForbidden, "forbidden")

	body := `{"version":1,"name":"Đợt mới","maxDiscount":null,"status":"active"}`
	got := e.ok("sửa", patch(couponManager, "p1", body), http.StatusOK)
	tp, _ := got["template"].(map[string]any)
	if _, has := tp["maxDiscount"]; has || got["name"] != "Đợt mới" || got["status"] != "active" || got["version"] != float64(2) {
		t.Fatalf("sau khi sửa: %v", got)
	}
	if again := e.ok("gửi lại cùng khóa", patch(couponManager, "p1", body), http.StatusOK); again["version"] != float64(2) {
		t.Fatalf("gửi lại không sửa hai lần: %v", again)
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM promotion.coupons
		WHERE batch_id = $1 AND max_discount IS NULL AND status = 'active' AND name = 'Đợt mới'`, id); n != 3 {
		t.Fatalf("ghi xuống %d mã, mong 3", n)
	}
	if n := e.auditCount("promotion.coupon_batch.update"); n != 1 {
		t.Fatalf("audit sửa: %d dòng, mong 1", n)
	}
	expect(t, "version cũ", patch(couponManager, "p2", body), http.StatusConflict, "version_conflict")

	e.redeemOnNewOrder("DOT-01", "manual", "", vnTime(2026, 12, 15, 10))
	expect(t, "đổi mức giảm sau khi dùng", patch(couponManager, "p3", `{"version":2,"value":2000}`),
		http.StatusConflict, "coupon_locked_after_use")
	expect(t, "xóa đợt đã dùng", e.do(http.MethodDelete, path+"?version=2", couponManager, "d1", ""),
		http.StatusConflict, "coupon_locked_after_use")
	e.staff.ExecSQL(t, e.tenant, `UPDATE promotion.coupons SET used_count = 2 WHERE code = 'DOT-01'`)
	expect(t, "số lần dưới số đã dùng", patch(couponManager, "p4", `{"version":2,"maxUses":1}`),
		http.StatusUnprocessableEntity, "max_uses_below_used")
	expect(t, "đợt không có", e.do(http.MethodPatch, "/api/v1/coupon-batches/"+uuid.NewString(), couponManager, "p5",
		`{"version":1}`), http.StatusNotFound, "not_found")
}

func TestCouponAPI_BatchDelete(t *testing.T) {
	t.Parallel()
	e := newCouponEnv(t)
	create := func(key, name string) string {
		b := e.ok("tạo", e.do(http.MethodPost, "/api/v1/coupon-batches", couponManager, key, `{"name":"`+name+`","quantity":2,
			"template":{"name":"Đợt","discountKind":"fixed","value":1000,"validFrom":"2026-12-01T00:00:00Z","validTo":"2027-01-01T00:00:00Z"}}`),
			http.StatusCreated)
		id, _ := b["id"].(string)
		return id
	}
	path := "/api/v1/coupon-batches/" + create("k1", "Xóa")
	expect(t, "thiếu version", e.do(http.MethodDelete, path, couponManager, "d0", ""), http.StatusBadRequest, "")
	expect(t, "version sai", e.do(http.MethodDelete, path+"?version=9", couponManager, "d1", ""), http.StatusConflict, "version_conflict")
	for _, step := range []string{"xóa", "gửi lại cùng khóa"} {
		if rec := e.do(http.MethodDelete, path+"?version=1", couponManager, "d2", ""); rec.Code != http.StatusNoContent {
			t.Fatalf("%s: %d %s", step, rec.Code, rec.Body.String())
		}
	}
	expect(t, "đọc sau xóa", e.do(http.MethodGet, path, couponManager, "", ""), http.StatusNotFound, "not_found")
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM promotion.coupons`); n != 0 {
		t.Fatalf("còn %d mã", n)
	}
	if n := e.auditCount("promotion.coupon_batch.delete"); n != 1 {
		t.Fatalf("audit xóa: %d dòng, mong 1", n)
	}

	web := create("k2", "Website")
	e.staff.ExecSQL(t, e.tenant, `UPDATE promotion.coupon_batches SET purpose = 'birthday' WHERE id = $1`, web)
	expect(t, "sửa đợt website", e.do(http.MethodPatch, "/api/v1/coupon-batches/"+web, couponManager, "w1", `{"version":1,"status":"disabled"}`),
		http.StatusConflict, "batch_managed_by_website")
	expect(t, "xóa đợt website", e.do(http.MethodDelete, "/api/v1/coupon-batches/"+web+"?version=1", couponManager, "w2", ""),
		http.StatusConflict, "batch_managed_by_website")
}

// Mã lẻ: tạo ở trạng thái tắt, bỏ trần giảm bằng null; bỏ trường maxDiscount thì trần giữ nguyên.
func TestCouponAPI_StatusAndClearMaxDiscount(t *testing.T) {
	t.Parallel()
	e := newCouponEnv(t)
	c := e.ok("tạo tắt", e.do(http.MethodPost, "/api/v1/coupons", couponManager, "k1", `{"code":"TAT10","name":"Tắt","status":"disabled",
		"discountKind":"percent","value":1000,"maxDiscount":50000,"validFrom":"2026-12-01T00:00:00Z","validTo":"2027-01-01T00:00:00Z"}`),
		http.StatusCreated)
	if c["status"] != "disabled" {
		t.Fatalf("mã tạo tắt: %v", c)
	}
	id, _ := c["id"].(string)
	got := e.ok("sửa tên", e.do(http.MethodPatch, "/api/v1/coupons/"+id, couponManager, "p1", `{"version":1,"name":"Tên"}`), http.StatusOK)
	if got["maxDiscount"] != float64(50000) {
		t.Fatalf("không gửi thì giữ trần: %v", got)
	}
	got = e.ok("bỏ trần", e.do(http.MethodPatch, "/api/v1/coupons/"+id, couponManager, "p2", `{"version":2,"maxDiscount":null}`), http.StatusOK)
	if _, has := got["maxDiscount"]; has {
		t.Fatalf("bỏ trần: %v", got)
	}
}
