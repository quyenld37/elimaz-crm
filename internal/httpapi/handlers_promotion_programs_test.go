package httpapi

import (
	"net/http"
	"testing"

	"github.com/google/uuid"
)

func itemsOf(page map[string]any) []map[string]any {
	items, _ := page["items"].([]any)
	out := make([]map[string]any, 0, len(items))
	for _, it := range items {
		m, _ := it.(map[string]any)
		out = append(out, m)
	}
	return out
}

func (e *couponEnv) getOK(path string) map[string]any {
	e.t.Helper()
	return e.ok(path, e.do(http.MethodGet, path, couponSale, "", ""), http.StatusOK)
}

const programsPath = "/api/v1/promotion/programs"

// Danh sách gộp qua HTTP (KM-3): mã lẻ và đợt chung bảng, mã trong đợt không thành dòng; tab, ngày giờ Việt Nam, trang,
// số đếm, trạng thái từng mã; người không có promotion.read → 403.
func TestProgramAPI_ListAndCounts(t *testing.T) {
	t.Parallel()
	e := newCouponEnv(t) // giờ máy chủ: 15/12/2026 10:00
	single := e.createSale10()
	b := e.ok("đợt", e.do(http.MethodPost, "/api/v1/coupon-batches", couponManager, "b1", `{"name":"Tết","codes":["TET-01","TET-02"],
		"template":{"name":"Tết","discountKind":"fixed","value":50000,"maxUses":2,"validFrom":"2026-12-19T17:00:00Z","validTo":"2026-12-31T17:00:00Z"}}`),
		http.StatusCreated)
	batch, _ := b["id"].(string)

	items := itemsOf(e.getOK(programsPath))
	if len(items) != 2 || items[0]["id"] != batch || items[1]["id"] != single {
		t.Fatalf("mới nhất trước: %v", items)
	}
	if p := items[0]; p["kind"] != "batch" || p["state"] != "upcoming" || p["quantity"] != float64(2) || p["maxUses"] != float64(2) ||
		p["code"] != nil || p["purpose"] != "manual" || p["codeLength"] != float64(6) || p["version"] != float64(1) {
		t.Errorf("đợt: %v", p)
	}
	if p := items[1]; p["kind"] != "coupon" || p["code"] != "SALE10" || p["state"] != "running" || p["quantity"] != float64(1) {
		t.Errorf("mã lẻ: %v", p)
	}
	for query, want := range map[string]string{
		"?state=upcoming": batch, "?state=running": single, "?code=tet-02": batch, "?q=tet": batch,
	} {
		if got := itemsOf(e.getOK(programsPath + query)); len(got) != 1 || got[0]["id"] != want {
			t.Errorf("%s: %v", query, got)
		}
	}
	// Đợt bắt đầu 0 giờ 20/12 giờ Việt Nam (17 giờ 19/12 UTC): ngày 19 chưa có, ngày 20 có.
	if got := itemsOf(e.getOK(programsPath + "?q=tet&day=2026-12-19")); len(got) != 0 {
		t.Errorf("ngày 19: %v", got)
	}
	if got := itemsOf(e.getOK(programsPath + "?q=tet&day=2026-12-20")); len(got) != 1 {
		t.Errorf("ngày 20: %v", got)
	}
	first := e.getOK(programsPath + "?limit=1")
	cursor, _ := first["nextCursor"].(string)
	second := e.getOK(programsPath + "?limit=1&cursor=" + cursor)
	if got := itemsOf(second); cursor == "" || len(got) != 1 || got[0]["id"] != single || second["nextCursor"] != nil {
		t.Errorf("trang 2: %v", second)
	}
	if c := e.getOK(programsPath + "/counts"); c["all"] != float64(2) || c["running"] != float64(1) || c["upcoming"] != float64(1) ||
		c["disabled"] != float64(0) || c["ended"] != float64(0) {
		t.Errorf("số đếm: %v", c)
	}

	e.staff.ExecSQL(t, e.tenant, `UPDATE promotion.coupons SET used_count = 2 WHERE code = 'TET-01'`)
	codes := itemsOf(e.getOK("/api/v1/coupons?codeState=used&batchId=" + batch))
	if len(codes) != 1 || codes[0]["code"] != "TET-01" || codes[0]["codeState"] != "used" {
		t.Errorf("mã hết lượt: %v", codes)
	}

	for _, bad := range []string{"?state=nearly_used_up", "?day=25-12-2026", "?cursor=sai"} {
		expect(t, bad, e.do(http.MethodGet, programsPath+bad, couponSale, "", ""), http.StatusBadRequest, "")
	}
	e.staff.User(t, e.tenant, "khong-quyen@elimaz.test", "active")
	for _, path := range []string{"", "/counts", "/coupon/" + single} {
		expect(t, "không có quyền", e.do(http.MethodGet, programsPath+path, "khong-quyen@elimaz.test", "", ""),
			http.StatusForbidden, "forbidden")
	}
	expect(t, "id lạ", e.do(http.MethodGet, programsPath+"/batch/"+uuid.NewString(), couponSale, "", ""),
		http.StatusNotFound, "not_found")
	expect(t, "loại lạ", e.do(http.MethodGet, programsPath+"/flash/"+single, couponSale, "", ""), http.StatusBadRequest, "")
}

// Doanh số mang về của đợt: đơn chưa giao chưa tính, giao xong thì tính tiền hàng sau giảm, đơn hủy không tính và trả
// lại lượt; ô vẫn khóa vì đã từng có người dùng.
func TestBatchRevenue_CancelledOrder(t *testing.T) {
	t.Parallel()
	e := newCouponEnv(t)
	b := e.ok("đợt", e.do(http.MethodPost, "/api/v1/coupon-batches", couponManager, "b1", `{"name":"Đợt","codes":["DS-01","DS-02"],
		"template":{"name":"Đợt","discountKind":"fixed","value":50000,"maxUses":2,"validFrom":"2026-12-01T00:00:00Z","validTo":"2027-01-01T00:00:00Z"}}`),
		http.StatusCreated)
	id, _ := b["id"].(string)
	check := func(name string, used, remaining, revenue float64, locked bool) {
		t.Helper()
		d := e.getOK(programsPath + "/batch/" + id)
		p, _ := d["program"].(map[string]any)
		if p["usedCount"] != used || d["remainingUses"] != remaining || d["revenue"] != revenue || d["lockedAfterUse"] != locked {
			t.Errorf("%s: %v", name, d)
		}
	}
	check("chưa dùng", 0, 4, 0, false)
	o := e.redeemOnNewOrder("DS-01", "manual", "", e.now)
	check("đơn chưa giao", 1, 3, 0, true)
	goods := float64(e.staff.CountIn(t, e.tenant, `SELECT (subtotal - discount_total)::int FROM ord.orders WHERE id = $1`, o.ID))
	if goods <= 0 {
		t.Fatalf("tiền hàng của đơn: %v", goods)
	}
	e.staff.ExecSQL(t, e.tenant, `UPDATE ord.orders SET status = 'delivered' WHERE id = $1`, o.ID)
	check("đã giao", 1, 3, goods, true)
	e.staff.ExecSQL(t, e.tenant, `UPDATE ord.orders SET status = 'cancelled' WHERE id = $1`, o.ID)
	check("đơn hủy, lượt chưa trả", 1, 3, 0, true)
	e.staff.ExecSQL(t, e.tenant, `UPDATE promotion.coupon_redemptions SET status = 'released', released_at = now(),
		release_reason = 'hủy đơn' WHERE order_id = $1`, o.ID)
	e.staff.ExecSQL(t, e.tenant, `UPDATE promotion.coupons SET used_count = 0 WHERE code = 'DS-01'`)
	check("đã trả lượt", 0, 4, 0, true)
}
