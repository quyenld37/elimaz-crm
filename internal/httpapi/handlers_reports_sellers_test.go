package httpapi

import (
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/reporting"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

const sellersPath = "/api/v1/reports/sales/top-sellers?from=2026-11-01&to=2026-11-30"

// newSellersEnv: một đơn 2 cái 100.000đ giao xong ngày 17/11/2026 ở kho house. chu@ xem được giá và tồn mọi kho, nv@ chỉ báo cáo
// bán hàng, tonkho@ thêm tồn của kho đó, kho@ chỉ báo cáo tồn, khoacu@ thiếu
// report.best_sellers.read.
func newSellersEnv(t *testing.T) (e runsHTTPEnv, house uuid.UUID) {
	t.Helper()
	e, seed := newStockRunsEnv(t, map[string][]string{
		"chu@elimaz.test":    {"report.sales.read", "report.best_sellers.read", "catalog.cost.read", "report.inventory.read"},
		"khoacu@elimaz.test": {"report.sales.read"},
		"nv@elimaz.test":     {"report.sales.read", "report.best_sellers.read"},
		"kho@elimaz.test":    {"report.inventory.read"},
	})
	at := time.Date(2026, 11, 17, 9, 0, 0, 0, reporting.VN)
	o := seed.Order(reportseed.OrderSpec{
		Items:   []reportseed.Item{{Variant: seed.Variant(seed.Own(), "Áo", "AO-BC"), Qty: 2, Price: 100_000}},
		History: []reportseed.Step{{To: "new", At: at}, {To: "confirmed", At: at}, {To: "delivered", At: at.Add(time.Hour)}},
	})
	house = seed.Warehouse("Kho bán")
	e.staff.ExecSQL(t, e.tenant, "UPDATE ord.orders SET warehouse_id = $2 WHERE id = $1", o, house)
	stocker := e.staff.User(t, e.tenant, "tonkho@elimaz.test", "active")
	e.staff.Grant(t, e.tenant, stocker, []string{"report.sales.read", "report.best_sellers.read"}, "all", "")
	e.staff.Grant(t, e.tenant, stocker, []string{"report.inventory.read"}, "warehouse", house.String())
	return e, house
}

// sellerSums là các số của dòng duy nhất và của Tổng trong thân trả về.
func (e runsHTTPEnv) sellerSums(path, email string) []map[string]any {
	e.t.Helper()
	body := mustOK(e.t, email+" "+path, e.do(http.MethodGet, path, email, "", ""), http.StatusOK)
	rows, _ := body["rows"].([]any)
	if len(rows) != 1 || body["count"] != 1.0 {
		e.t.Fatalf("%s: %v, mong một dòng", email, body)
	}
	row, _ := rows[0].(map[string]any)
	if row["sku"] != "AO-BC" || row["name"] != "Áo" || row["productId"] == nil || row["variantId"] == nil {
		e.t.Errorf("%s: dòng %v", email, row)
	}
	line, _ := row["sums"].(map[string]any)
	total, _ := body["total"].(map[string]any)
	return []map[string]any{line, total}
}

func (e runsHTTPEnv) wantKeys(name string, sums []map[string]any, want bool, keys ...string) {
	e.t.Helper()
	for _, s := range sums {
		if s["sold"] != 2.0 || s["revenue"] != 200_000.0 {
			e.t.Errorf("%s: %v, mong bán 2, thu 200000", name, s)
		}
		for _, k := range keys {
			if _, ok := s[k]; ok != want {
				e.t.Errorf("%s: có khóa %s là %v, mong %v", name, k, ok, want)
			}
		}
	}
}

// Người thiếu catalog.cost.read không nhận khóa profit, missingCost ở dòng và Tổng, và không sắp được theo lợi nhuận (403).
func TestSellersAPI_CostHidden(t *testing.T) {
	t.Parallel()
	e, _ := newSellersEnv(t)
	e.wantKeys("có quyền giá", e.sellerSums(sellersPath+"&sort=profit", "chu@elimaz.test"), true, "profit", "missingCost")
	e.wantKeys("thiếu quyền giá", e.sellerSums(sellersPath, "nv@elimaz.test"), false, "profit", "missingCost")
	expect(t, "xếp theo lợi nhuận", e.do(http.MethodGet, sellersPath+"&sort=profit", "nv@elimaz.test", "", ""), http.StatusForbidden, "forbidden")
}

// onHand chỉ có khi được xem tồn ở mọi kho đang lọc.
func TestSellersAPI_StockHidden(t *testing.T) {
	t.Parallel()
	e, house := newSellersEnv(t)
	here := "&warehouseIds=" + house.String()
	for _, c := range []struct {
		name, query, email string
		want               bool
	}{
		{"mọi kho", "", "chu@elimaz.test", true},
		{"không quyền tồn", "", "nv@elimaz.test", false},
		{"đúng kho được xem", here, "tonkho@elimaz.test", true},
		{"thêm một kho không được xem", here + "&warehouseIds=" + uuid.NewString(), "tonkho@elimaz.test", false},
	} {
		e.wantKeys(c.name, e.sellerSums(sellersPath+c.query, c.email), c.want, "onHand")
	}
}

// Thiếu quyền báo cáo bán hàng → 403; tham số lạ, quá giới hạn → 400.
func TestSellersAPI_Errors(t *testing.T) {
	t.Parallel()
	e, _ := newSellersEnv(t)
	expect(t, "chỉ có quyền tồn", e.do(http.MethodGet, sellersPath, "kho@elimaz.test", "", ""), http.StatusForbidden, "forbidden")
	expect(t, "thiếu khóa bán chạy", e.do(http.MethodGet, sellersPath, "khoacu@elimaz.test", "", ""), http.StatusForbidden, "forbidden")
	for _, query := range []string{"&level=color", "&sort=onHand", "&dir=up", "&limit=201", "&offset=-1", "&categoryIds=ao"} {
		expect(t, query, e.do(http.MethodGet, sellersPath+query, "chu@elimaz.test", "", ""), http.StatusBadRequest, "bad_params")
	}
	expect(t, "ngày ngược", e.do(http.MethodGet, "/api/v1/reports/sales/top-sellers?from=2026-11-30&to=2026-11-01", "chu@elimaz.test", "", ""),
		http.StatusBadRequest, "bad_date")
}
