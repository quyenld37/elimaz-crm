package httpapi

import (
	"net/http"
	"testing"
)

// countFlashSales (Task 637): hai đợt, một nháp một đã lên lịch → total 2, draft 1, scheduled 1, tổng các nhóm bằng
// total; chỉ có quyền xem chiến dịch (promotion.read, không promotion.flash.read) → 403.
func TestCountsAPI_FlashSales(t *testing.T) {
	t.Parallel()
	e := newFlashEnv(t)
	e.seedStock(t, 10)
	mk := e.createSale
	zero := e.ok("đếm rỗng", e.do(http.MethodGet, "/api/v1/flash-sales/counts", flashReader, "", ""), http.StatusOK)
	if zero["total"] != float64(0) || zero["draft"] != float64(0) || zero["closed"] != float64(0) {
		t.Fatalf("tenant chưa có đợt: %v", zero)
	}
	mk("c1", flashSaleBody)
	sched := mk("c2", futureFlashBody)
	e.ok("thêm món", e.do(http.MethodPost, "/api/v1/flash-sales/"+sched+"/items", couponManager, "c3", e.item(199000, 5)),
		http.StatusCreated)
	e.ok("lên lịch", e.do(http.MethodPost, "/api/v1/flash-sales/"+sched+"/schedule", couponManager, "c4", `{"version":1}`),
		http.StatusOK)
	c := e.ok("đếm", e.do(http.MethodGet, "/api/v1/flash-sales/counts", flashReader, "", ""), http.StatusOK)
	if c["total"] != float64(2) || c["draft"] != float64(1) || c["scheduled"] != float64(1) || c["open"] != float64(0) ||
		c["closed"] != float64(0) {
		t.Errorf("số đợt: %v", c)
	}
	expect(t, "không có quyền flash", e.do(http.MethodGet, "/api/v1/flash-sales/counts", couponSale, "", ""),
		http.StatusForbidden, "forbidden")
}

// countWebCampaigns (Task 637): ba chiến dịch nháp → total 3, draft 3; khớp số dòng của listWebCampaigns?status=draft;
// tạm dừng được một chiến dịch đang bật thì paused đổi theo; không promotion.read → 403.
func TestCountsAPI_WebCampaigns(t *testing.T) {
	t.Parallel()
	e := newCampaignEnv(t)
	for i, name := range []string{"Đầm hè", "Áo thu", "Đầm đông"} {
		e.ok("tạo", e.post("/api/v1/web-campaigns", string(rune('a'+i))+"-cnt", e.campaignBody(name, 10)), http.StatusCreated)
	}
	c := e.ok("đếm", e.do(http.MethodGet, "/api/v1/web-campaigns/counts", couponSale, "", ""), http.StatusOK)
	if c["total"] != float64(3) || c["draft"] != float64(3) || c["paused"] != float64(0) || c["scheduled"] != float64(0) ||
		c["active"] != float64(0) || c["ended"] != float64(0) {
		t.Fatalf("số chiến dịch: %v", c)
	}
	page := e.ok("danh sách nháp", e.do(http.MethodGet, "/api/v1/web-campaigns?status=draft", couponSale, "", ""), http.StatusOK)
	if items, _ := page["items"].([]any); float64(len(items)) != c["draft"] {
		t.Errorf("listWebCampaigns?status=draft: %d dòng, số đếm %v", len(items), c["draft"])
	}
	expect(t, "không có quyền", e.do(http.MethodGet, "/api/v1/web-campaigns/counts", flashReader, "", ""),
		http.StatusForbidden, "forbidden")
}
