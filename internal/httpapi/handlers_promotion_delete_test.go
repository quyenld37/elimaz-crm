package httpapi

import (
	"net/http"
	"testing"

	"github.com/google/uuid"
)

// createSale tạo đợt flash sale với khóa chống trùng key, thân body (người quản lý) và trả mã đợt.
func (e *flashEnv) createSale(key, body string) string {
	e.t.Helper()
	s := e.ok("tạo", e.do(http.MethodPost, "/api/v1/flash-sales", couponManager, key, body), http.StatusCreated)
	sale, _ := s["sale"].(map[string]any)
	id, _ := sale["id"].(string)
	return id
}

// Xóa đợt flash sale nháp (Task 637) qua HTTP: đợt nháp có món → 204, đọc lại 404, món của nó mất, một dòng audit;
// đợt đã lên lịch → 422 not_editable, còn nguyên; đợt không có → 404; chỉ có quyền xem → 403; tenant khác → 404;
// khóa chống trùng: gửi lại cùng khóa không xóa hai lần.
func TestFlashSaleAPI_DeleteDraft(t *testing.T) {
	t.Parallel()
	e := newFlashEnv(t)
	e.seedStock(t, 10)
	mk := e.createSale
	draft := mk("d1", flashSaleBody)
	e.ok("thêm món", e.do(http.MethodPost, "/api/v1/flash-sales/"+draft+"/items", couponManager, "d2", e.item(199000, 5)),
		http.StatusCreated)
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM promotion.flash_sale_items WHERE flash_sale_id = $1`, draft); n != 1 {
		t.Fatalf("món trước khi xóa: %d", n)
	}

	expect(t, "chỉ đọc xóa", e.do(http.MethodDelete, "/api/v1/flash-sales/"+draft, flashReader, "d3", ""),
		http.StatusForbidden, "")
	tb := e.staff.Tenant(t, "B")
	mb := e.staff.User(t, tb, "quan-ly-xoa-flash-b@elimaz.test", "active")
	e.staff.Grant(t, tb, mb, rolePerms(t, "manager"), "all", "")
	expect(t, "tenant khác xóa", e.do(http.MethodDelete, "/api/v1/flash-sales/"+draft, "quan-ly-xoa-flash-b@elimaz.test", "d4", ""),
		http.StatusNotFound, "not_found")

	if rec := e.do(http.MethodDelete, "/api/v1/flash-sales/"+draft, couponManager, "d5", ""); rec.Code != http.StatusNoContent {
		t.Fatalf("xóa đợt nháp: %d %s", rec.Code, rec.Body.String())
	}
	if rec := e.do(http.MethodDelete, "/api/v1/flash-sales/"+draft, couponManager, "d5", ""); rec.Code != http.StatusNoContent {
		t.Errorf("gửi lại cùng khóa: %d, mong 204 (kết quả cũ)", rec.Code)
	}
	expect(t, "đọc sau xóa", e.do(http.MethodGet, "/api/v1/flash-sales/"+draft, couponManager, "", ""),
		http.StatusNotFound, "not_found")
	expect(t, "xóa lần hai khác khóa", e.do(http.MethodDelete, "/api/v1/flash-sales/"+draft, couponManager, "d6", ""),
		http.StatusNotFound, "not_found")
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM promotion.flash_sale_items WHERE flash_sale_id = $1`, draft); n != 0 {
		t.Errorf("món còn lại sau xóa: %d", n)
	}
	if n := e.auditCount("promotion.flash_sale.delete"); n != 1 {
		t.Errorf("audit xóa: %d, mong 1", n)
	}
	expect(t, "đợt không có", e.do(http.MethodDelete, "/api/v1/flash-sales/"+uuid.NewString(), couponManager, "d7", ""),
		http.StatusNotFound, "not_found")

	sched := mk("d8", futureFlashBody)
	e.ok("thêm món", e.do(http.MethodPost, "/api/v1/flash-sales/"+sched+"/items", couponManager, "d9", e.item(199000, 5)),
		http.StatusCreated)
	e.ok("lên lịch", e.do(http.MethodPost, "/api/v1/flash-sales/"+sched+"/schedule", couponManager, "d10", `{"version":1}`),
		http.StatusOK)
	expect(t, "xóa đợt đã lên lịch", e.do(http.MethodDelete, "/api/v1/flash-sales/"+sched, couponManager, "d11", ""),
		http.StatusUnprocessableEntity, "not_editable")
	e.ok("đợt còn nguyên", e.do(http.MethodGet, "/api/v1/flash-sales/"+sched, couponManager, "", ""), http.StatusOK)
}

// Xóa mã giảm giá chưa ai dùng (Task 637) qua HTTP: mã mới → 204, đọc lại 404, một dòng audit; mã đã có lượt dùng →
// 409 coupon_locked_after_use, còn nguyên; mã không có → 404; người bán hàng chỉ có quyền xem → 403; tenant khác → 404.
func TestCouponAPI_DeleteUnused(t *testing.T) {
	t.Parallel()
	e := newCouponEnv(t)
	id := e.createSale10()
	expect(t, "người bán hàng xóa", e.do(http.MethodDelete, "/api/v1/coupons/"+id, couponSale, "x1", ""),
		http.StatusForbidden, "")
	tb := e.staff.Tenant(t, "B")
	mb := e.staff.User(t, tb, "quan-ly-xoa-ma-b@elimaz.test", "active")
	e.staff.Grant(t, tb, mb, rolePerms(t, "manager"), "all", "")
	expect(t, "tenant khác xóa", e.do(http.MethodDelete, "/api/v1/coupons/"+id, "quan-ly-xoa-ma-b@elimaz.test", "x2", ""),
		http.StatusNotFound, "not_found")
	if rec := e.do(http.MethodDelete, "/api/v1/coupons/"+id, couponManager, "x3", ""); rec.Code != http.StatusNoContent {
		t.Fatalf("xóa mã chưa dùng: %d %s", rec.Code, rec.Body.String())
	}
	expect(t, "đọc sau xóa", e.do(http.MethodGet, "/api/v1/coupons/"+id, couponManager, "", ""), http.StatusNotFound, "not_found")
	expect(t, "xóa lần hai", e.do(http.MethodDelete, "/api/v1/coupons/"+id, couponManager, "x4", ""),
		http.StatusNotFound, "not_found")
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs WHERE action = 'promotion.coupon.delete'`); n != 1 {
		t.Errorf("audit xóa mã: %d, mong 1", n)
	}

	// Mã đã có lượt dùng: tạo lại SALE10 (mã vừa xóa nhường chỗ), dùng cho một đơn rồi thử xóa.
	id2 := e.createSale10Again("c2")
	e.redeemOnNewOrder("SALE10", "manual", "", vnTime(2026, 12, 15, 10))
	expect(t, "xóa mã đã dùng", e.do(http.MethodDelete, "/api/v1/coupons/"+id2, couponManager, "x5", ""),
		http.StatusConflict, "coupon_locked_after_use")
	e.ok("mã còn nguyên", e.do(http.MethodGet, "/api/v1/coupons/"+id2, couponManager, "", ""), http.StatusOK)
	expect(t, "mã không có", e.do(http.MethodDelete, "/api/v1/coupons/"+uuid.NewString(), couponManager, "x6", ""),
		http.StatusNotFound, "not_found")
}

// createSale10Again như createSale10 nhưng với khóa chống trùng key (mã cũ đã bị xóa).
func (e *couponEnv) createSale10Again(key string) string {
	e.t.Helper()
	c := e.ok("tạo lại", e.do(http.MethodPost, "/api/v1/coupons", couponManager, key, sale10Body), http.StatusCreated)
	id, _ := c["id"].(string)
	return id
}
