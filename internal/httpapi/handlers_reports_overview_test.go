package httpapi

import (
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// GET /api/v1/reports/sales/overview: 200 đúng hình dạng hợp đồng, theo phạm vi Page, lọc nhiều kho; ngày sai, thiếu,
// from sau to → 400 bad_date; 367 ngày → 400 range_too_long; mã kho sai → 400 bad_params; thiếu quyền → 403.
func TestReportsAPI_Overview(t *testing.T) {
	t.Parallel()
	staff, keys, tenant, seed := newReportSeed(t)
	page := seed.Page("P1")
	v := seed.Variant(seed.Own(), "Áo A", "AOA-S")
	at := time.Date(2026, 11, 17, 3, 0, 0, 0, time.UTC)
	seed.Order(reportseed.OrderSpec{
		Channel: "facebook", Page: page, ShippingFee: 30_000, Discount: 50_000,
		Items:   []reportseed.Item{{Variant: v, Qty: 2, Price: 150_000}},
		History: []reportseed.Step{{To: "new", At: at}, {To: "cancelled", At: at.Add(time.Minute)}},
	})
	inW2 := seed.Order(reportseed.OrderSpec{
		Channel: "manual", Items: []reportseed.Item{{Variant: v, Qty: 1, Price: 100_000}},
		History: []reportseed.Step{{To: "new", At: at.AddDate(0, 0, -1)}},
	})
	w2, unused := seed.Warehouse("Kho hai"), seed.Warehouse("Kho ba")
	staff.ExecSQL(t, tenant, "UPDATE ord.orders SET warehouse_id = $2 WHERE id = $1", inW2, w2)
	staff.Grant(t, tenant, staff.User(t, tenant, "bc@elimaz.test", "active"), []string{"report.sales.read", "report.revenue.read"}, "all", "")
	staff.Grant(t, tenant, staff.User(t, tenant, "p1@elimaz.test", "active"), []string{"report.sales.read", "report.revenue.read"}, "page", page.String())
	staff.Grant(t, tenant, staff.User(t, tenant, "kho@elimaz.test", "active"), []string{"report.inventory.read"}, "all", "")
	srv := testServer(t, staff, keys, 0)
	get := func(query, email string) map[string]any {
		t.Helper()
		return mustOK(t, query, serveAs(srv, keys, http.MethodGet, "/api/v1/reports/sales/overview"+query, email, "", ""), http.StatusOK)
	}
	const day = "?from=2026-11-17&to=2026-11-17"

	body := get(day, "bc@elimaz.test")
	const zero = "map[items:0 orders:0 revenue:0]"
	const now, prev = "map[items:2 orders:1 revenue:250000]", "map[items:1 orders:1 revenue:100000]"
	want := "map[channels:[map[channel:facebook now:" + now + " previous:" + zero + "]" +
		" map[channel:zalo now:" + zero + " previous:" + zero + "]" +
		" map[channel:web now:" + zero + " previous:" + zero + "]" +
		" map[channel:manual now:" + zero + " previous:" + prev + "]" +
		" map[channel:store now:" + zero + " previous:" + zero + "]]" +
		" days:[map[channel:facebook date:2026-11-17 orders:1 revenue:250000]]" +
		" from:2026-11-17 to:2026-11-17 total:map[now:" + now + " previous:" + prev + "]]"
	if got := fmt.Sprint(body); got != want {
		t.Errorf("thân %s\nmong %s", got, want)
	}

	total := func(query, email string) string {
		t.Helper()
		return fmt.Sprint(get(query, email)["total"])
	}
	for _, c := range []struct{ name, query, email, want string }{
		{"chỉ P1", day, "p1@elimaz.test", "map[now:" + now + " previous:" + zero + "]"},
		{"một kho", day + "&warehouseIds=" + w2.String(), "bc@elimaz.test", "map[now:" + zero + " previous:" + prev + "]"},
		{"hai kho", day + "&warehouseIds=" + unused.String() + "&warehouseIds=" + w2.String(), "bc@elimaz.test", "map[now:" + zero + " previous:" + prev + "]"},
		{"chỉ P1, lọc kho không mở thêm đơn", day + "&warehouseIds=" + w2.String(), "p1@elimaz.test", "map[now:" + zero + " previous:" + zero + "]"},
		{"ngày không đơn", "?from=2026-08-01&to=2026-08-07", "bc@elimaz.test", "map[now:" + zero + " previous:" + zero + "]"},
	} {
		if got := total(c.query, c.email); got != c.want {
			t.Errorf("%s: total %s, mong %s", c.name, got, c.want)
		}
	}

	for _, c := range []struct {
		name, query, email string
		status             int
		code               string
	}{
		{"from sai dạng", "?from=2026-13-01&to=2026-11-02", "bc@elimaz.test", http.StatusBadRequest, "bad_date"},
		{"thiếu to", "?from=2026-11-02", "bc@elimaz.test", http.StatusBadRequest, "bad_date"},
		{"from sau to", "?from=2026-11-03&to=2026-11-02", "bc@elimaz.test", http.StatusBadRequest, "bad_date"},
		{"367 ngày", "?from=2026-01-01&to=2027-01-02", "bc@elimaz.test", http.StatusBadRequest, "range_too_long"},
		{"mã kho sai", day + "&warehouseIds=kho", "bc@elimaz.test", http.StatusBadRequest, "bad_params"},
		{"chỉ có quyền tồn", day + "&warehouseIds=" + uuid.NewString(), "kho@elimaz.test", http.StatusForbidden, "forbidden"},
	} {
		expect(t, c.name, serveAs(srv, keys, http.MethodGet, "/api/v1/reports/sales/overview"+c.query, c.email, "", ""), c.status, c.code)
	}
}

// Lợi nhuận: chỉ người có catalog.cost.read nhận khóa profit, missingCost; chưa dòng nào có giá vốn thì profit null.
func TestReportsAPI_OverviewProfit(t *testing.T) {
	t.Parallel()
	staff, keys, tenant, seed := newReportSeed(t)
	v := seed.Variant(seed.Own(), "Áo A", "AOA-S")
	at := time.Date(2026, 11, 17, 3, 0, 0, 0, time.UTC)
	seed.Order(reportseed.OrderSpec{
		Channel: "facebook", ShippingFee: 30_000, Discount: 50_000, Items: []reportseed.Item{{Variant: v, Qty: 2, Price: 150_000}},
		History: []reportseed.Step{{To: "new", At: at}, {To: "cancelled", At: at.Add(time.Minute)}},
	})
	seed.Order(reportseed.OrderSpec{
		Channel: "manual", Items: []reportseed.Item{{Variant: v, Qty: 1, Price: 100_000}},
		History: []reportseed.Step{{To: "new", At: at.AddDate(0, 0, -1)}},
	})
	staff.Grant(t, tenant, staff.User(t, tenant, "bc@elimaz.test", "active"), []string{"report.sales.read", "report.revenue.read"}, "all", "")
	staff.Grant(t, tenant, staff.User(t, tenant, "gia@elimaz.test", "active"), []string{"report.sales.read", "report.revenue.read", "catalog.cost.read"}, "all", "")
	srv := testServer(t, staff, keys, 0)
	check := func(name, email, field, want string) {
		t.Helper()
		rec := serveAs(srv, keys, http.MethodGet, "/api/v1/reports/sales/overview?from=2026-11-17&to=2026-11-17", email, "", "")
		if got := fmt.Sprint(mustOK(t, name, rec, http.StatusOK)[field]); got != want {
			t.Errorf("%s: %s %s\nmong %s", name, field, got, want)
		}
	}
	check("chưa có giá vốn", "gia@elimaz.test", "total", "map[now:map[items:2 missingCost:1 orders:1 profit:<nil> revenue:250000]"+
		" previous:map[items:1 missingCost:1 orders:1 profit:<nil> revenue:100000]]")

	seed.SetCost(v, 130_000)
	const zero = "map[items:0 missingCost:0 orders:0 profit:0 revenue:0]"
	const now = "map[items:2 missingCost:0 orders:1 profit:-10000 revenue:250000]"
	const prev = "map[items:1 missingCost:0 orders:1 profit:-30000 revenue:100000]"
	check("có giá vốn", "gia@elimaz.test", "total", "map[now:"+now+" previous:"+prev+"]")
	check("có giá vốn", "gia@elimaz.test", "channels", "[map[channel:facebook now:"+now+" previous:"+zero+"]"+
		" map[channel:zalo now:"+zero+" previous:"+zero+"] map[channel:web now:"+zero+" previous:"+zero+"] map[channel:manual now:"+zero+" previous:"+prev+"]"+
		" map[channel:store now:"+zero+" previous:"+zero+"]]")
	check("thiếu catalog.cost.read", "bc@elimaz.test", "total",
		"map[now:map[items:2 orders:1 revenue:250000] previous:map[items:1 orders:1 revenue:100000]]")
}
