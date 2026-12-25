package httpapi

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/adapters/cfaccess/cfaccesstest"
	"elimaz.com.vn/crm/internal/modules/reporting"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// GET /api/v1/reports/sales/discounts (Task 578): dạng JSON đúng hợp đồng trên hai đơn giảm tay (dòng manual, tổng,
// tỷ lệ làm tròn xuống), người chỉ có Page P2 chỉ thấy đơn của P2, tỷ lệ null khi kỳ rỗng, quyền tồn → 403, from sau
// to → 400 bad_date.
func TestReportsDiscounts_Report(t *testing.T) {
	t.Parallel()
	keys := cfaccesstest.AccessKeyServer(t)
	staff := testkit.OpenStaff(t)
	tenant := staff.Tenant(t, "chiết khấu")
	seed := reportseed.New(t, staff.Owner, tenant)
	p1, p2 := seed.Page("P1"), seed.Page("P2")
	at := time.Date(2026, 11, 3, 5, 0, 0, 0, time.UTC)
	for i, o := range []struct {
		page     uuid.UUID
		price, d int64
	}{{p1, 300_000, 10_000}, {p2, 200_000, 20_000}} {
		v := seed.Variant(seed.Own(), "Áo giảm", "AOGIAM"+string(rune('A'+i)))
		seed.Order(reportseed.OrderSpec{
			Page: o.page, Discount: o.d, Items: []reportseed.Item{{Variant: v, Qty: 1, Price: o.price}},
			History: []reportseed.Step{{To: "new", At: at}, {To: "confirmed", At: at.Add(time.Minute)}},
		})
	}
	staff.Grant(t, tenant, staff.User(t, tenant, "chu@elimaz.test", "active"), []string{"report.sales.read", "report.revenue.read"}, "all", "")
	staff.Grant(t, tenant, staff.User(t, tenant, "p2@elimaz.test", "active"), []string{"report.sales.read", "report.revenue.read"}, "page", p2.String())
	staff.Grant(t, tenant, staff.User(t, tenant, "kho@elimaz.test", "active"), []string{"report.inventory.read"}, "all", "")
	srv := testServer(t, staff, keys, 0)
	get := func(email, q string) map[string]any {
		t.Helper()
		rec := serveAs(srv, keys, http.MethodGet, "/api/v1/reports/sales/discounts?"+q, email, "", "")
		if rec.Code != http.StatusOK {
			t.Fatalf("%s: mã %d (%s)", email, rec.Code, rec.Body.String())
		}
		body := map[string]any{}
		if err := json.NewDecoder(rec.Body).Decode(&body); err != nil {
			t.Fatal(err)
		}
		return body
	}
	const day = "from=2026-11-03&to=2026-11-03"

	body := get("chu@elimaz.test", day)
	rows, _ := body["rows"].([]any)
	totals, _ := body["totals"].(map[string]any)
	if body["status"] != "ready" || len(rows) != 1 {
		t.Fatalf("trạng thái %v, số dòng %d: %v", body["status"], len(rows), body)
	}
	manual, _ := rows[0].(map[string]any)
	for k, v := range map[string]any{"kind": "manual", "key": "manual", "name": "", "orders": 2.0, "goods": 500_000.0, "discount": 30_000.0, "rateBp": 600.0, "avgDiscount": 15_000.0} {
		if manual[k] != v {
			t.Errorf("dòng manual.%s = %v, mong %v", k, manual[k], v)
		}
	}
	for k, v := range map[string]any{"orders": 2.0, "discountedOrders": 2.0, "goods": 500_000.0, "discount": 30_000.0, "rateBp": 600.0, "avgDiscount": 15_000.0} {
		if totals[k] != v {
			t.Errorf("tổng.%s = %v, mong %v", k, totals[k], v)
		}
	}

	only := get("p2@elimaz.test", day)
	if tot, _ := only["totals"].(map[string]any); tot["orders"] != 1.0 || tot["discount"] != 20_000.0 || tot["rateBp"] != 1000.0 {
		t.Errorf("P2: tổng %v", tot)
	}
	empty := get("chu@elimaz.test", "from=2026-10-01&to=2026-10-01")
	if tot, _ := empty["totals"].(map[string]any); tot["rateBp"] != nil || tot["avgDiscount"] != nil || tot["orders"] != 0.0 {
		t.Errorf("kỳ rỗng: tổng %v, mong tỷ lệ và trung bình null", tot)
	}
	if rows, _ := empty["rows"].([]any); rows == nil || len(rows) != 0 {
		t.Errorf("kỳ rỗng: rows %v, mong mảng rỗng", empty["rows"])
	}
	expect(t, "quyền tồn", serveAs(srv, keys, http.MethodGet, "/api/v1/reports/sales/discounts?"+day, "kho@elimaz.test", "", ""),
		http.StatusForbidden, "forbidden")
	expect(t, "from sau to", serveAs(srv, keys, http.MethodGet, "/api/v1/reports/sales/discounts?from=2026-11-03&to=2026-11-02",
		"chu@elimaz.test", "", ""), http.StatusBadRequest, "bad_date")
}

// Lần chạy nền lưu kết quả đúng dạng JSON của GET (Task 578; Task 235): ReportResultJSON đổi DiscountsReport.
func TestReportResultJSON_Discounts(t *testing.T) {
	t.Parallel()
	rate := int32(1181)
	raw, err := ReportResultJSON(reporting.KeyDiscounts, &reporting.DiscountsParams{}, reporting.DiscountsReport{
		Status: "ready", Period: reporting.Period{FromDay: "2026-11-03", ToDay: "2026-11-03"},
		Rows:   []reporting.DiscountRow{{Kind: reporting.DiscountCoupon, Key: "TET10", Name: "Tết", Orders: 2, Goods: 500_000, Discount: 50_000}},
		Totals: reporting.DiscountTotals{Orders: 5, DiscountedOrders: 4, Goods: 1_100_000, Discount: 130_000, RateBp: &rate},
	})
	if err != nil {
		t.Fatal(err)
	}
	var got struct {
		Status string `json:"status"`
		Rows   []struct {
			Kind   string `json:"kind"`
			RateBp *int32 `json:"rateBp"`
		} `json:"rows"`
		Totals struct {
			RateBp *int32 `json:"rateBp"`
		} `json:"totals"`
	}
	if err := json.Unmarshal(raw, &got); err != nil {
		t.Fatal(err)
	}
	if got.Status != "ready" || len(got.Rows) != 1 || got.Rows[0].Kind != "coupon" || got.Rows[0].RateBp != nil ||
		got.Totals.RateBp == nil || *got.Totals.RateBp != 1181 {
		t.Errorf("kết quả %s", raw)
	}
}
