package httpapi

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/adapters/cfaccess/cfaccesstest"
	"elimaz.com.vn/crm/internal/platform/files/filestest"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// Bán chạy có ảnh và còn bán được (Task 587): không warehouseId → mỗi dòng của mẫu có ảnh có cover (mẫu không ảnh
// không có), không có available; warehouseId với inventory.read ở kho đó → available của biến thể (mức sku) và tổng các
// biến thể (mức product, như available của listProducts); kho không có quyền, người chỉ có report.sales.read → 403.
func TestReportsBestSellers_Extras(t *testing.T) {
	t.Parallel()
	keys, staff := cfaccesstest.AccessKeyServer(t), testkit.OpenStaff(t)
	tenant := staff.Tenant(t, "A")
	at := time.Date(2026, 11, 1, 3, 0, 0, 0, time.UTC)
	seed := reportseed.New(t, staff.Owner, tenant)
	sc := reportseed.NineOrders(seed, "2026-11-10")
	other, wh := seed.Warehouse("Kho B"), seed.Warehouse("Kho A")
	seed.Ledger(sc.AMedium, wh, "on_hand", 5, "import", at)
	seed.Ledger(sc.ASmall, wh, "on_hand", 2, "import", at)
	seed.Ledger(sc.ASmall, other, "on_hand", 40, "import", at)
	var image uuid.UUID
	staff.Exec(t, tenant, func(tx pgx.Tx) error {
		f := filestest.Image(t, tx, tenant, "product_image")
		return tx.QueryRow(t.Context(), `INSERT INTO catalog.product_images (tenant_id, product_id, file_id, position)
			SELECT $1, product_id, $3, 1 FROM catalog.variants WHERE id = $2 RETURNING id`, tenant, sc.AMedium, f).Scan(&image)
	})
	staff.Grant(t, tenant, staff.User(t, tenant, "banhang@elimaz.test", "active"), []string{"report.sales.read", "report.best_sellers.read"}, "all", "")
	whUser := staff.User(t, tenant, "banhangkho@elimaz.test", "active")
	staff.Grant(t, tenant, whUser, []string{"report.sales.read", "report.best_sellers.read"}, "all", "")
	staff.Grant(t, tenant, whUser, []string{"inventory.read"}, "warehouse", wh.String())
	srv := testServer(t, staff, keys, 0)

	r := extrasBestSellers(t, srv, keys, "banhang@elimaz.test", "")
	for _, x := range r.Rows {
		hasCover := x.Cover != nil && x.Cover.ImageID == image.String()
		if (x.Name == "Áo A") != hasCover || x.Available != nil {
			t.Errorf("không kho: %+v", x)
		}
	}
	r = extrasBestSellers(t, srv, keys, "banhangkho@elimaz.test", "&warehouseId="+wh.String())
	want := map[string]int64{"AOA-M": 5, "AOA-S": 2, "QUANB": 0, "VAYC": 0}
	for _, x := range r.Rows {
		if x.SKU == nil || x.Available == nil || *x.Available != want[*x.SKU] {
			t.Errorf("mức sku: %+v, mong %v", x, want)
		}
	}
	r = extrasBestSellers(t, srv, keys, "banhangkho@elimaz.test", "&level=product&warehouseId="+wh.String())
	for _, x := range r.Rows {
		if x.Name == "Áo A" && (x.Available == nil || *x.Available != 7 || x.Cover == nil) {
			t.Errorf("mức mẫu Áo A: %+v", x)
		}
	}
	for _, c := range []struct{ name, email, wh string }{
		{"kho không có quyền", "banhangkho@elimaz.test", other.String()},
		{"chỉ report.sales.read", "banhang@elimaz.test", wh.String()},
	} {
		expect(t, c.name, serveAs(srv, keys, http.MethodGet, bestSellersPath+"&warehouseId="+c.wh, c.email, "", ""),
			http.StatusForbidden, "forbidden")
	}
}

type extrasRowBody struct {
	bestSellerRowBody
	Cover *struct {
		ImageID string `json:"imageId"`
	} `json:"cover"`
	Available *int64 `json:"available"`
}

func extrasBestSellers(t *testing.T, srv http.Handler, keys *cfaccesstest.AccessKeys, email, query string) struct {
	Rows []extrasRowBody `json:"rows"`
} {
	t.Helper()
	rec := serveAs(srv, keys, http.MethodGet, bestSellersPath+query, email, "", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("%s %s: mã %d (%s)", email, query, rec.Code, rec.Body.String())
	}
	var r struct {
		Rows []extrasRowBody `json:"rows"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &r); err != nil {
		t.Fatal(err)
	}
	if len(r.Rows) == 0 {
		t.Fatalf("%s: không dòng", query)
	}
	return r
}

// listProducts có sizes, colorCount khi gửi warehouseId (Task 587, HV18): mỗi size một dòng theo thứ tự biến thể, size
// chưa có số dư ở kho là 0, biến thể ngừng bán không có; không warehouseId → không có sizes, colorCount.
func TestListProductsAPI_Sizes(t *testing.T) {
	t.Parallel()
	e := newInvAPIEnv(t)
	e.variant(e.w1, 2)
	e.variant(e.w1, 9)
	e.variant(e.w2, 5)
	stopped := e.variant(e.w1, 4)
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), "UPDATE catalog.variants SET status = 'discontinued' WHERE id = $1", stopped)
		return err //nolint:wrapcheck // test
	})
	e.listUsers(true, "catalog.read")
	lst := mustOK(t, "listProducts w1", e.do(http.MethodGet, "/api/v1/catalog/products?warehouseId="+e.w1.String(),
		listReaderW1, "", ""), http.StatusOK)
	items, _ := lst["items"].([]any)
	if len(items) != 1 {
		t.Fatalf("items: %v", lst)
	}
	it, _ := items[0].(map[string]any)
	sizes, _ := it["sizes"].([]any)
	want := []string{"S1=2", "S2=9", "S3=0"}
	if len(sizes) != len(want) || it["colorCount"] != float64(1) {
		t.Fatalf("sizes %v, colorCount %v", it["sizes"], it["colorCount"])
	}
	for i, s := range sizes {
		m, _ := s.(map[string]any)
		if got := m["size"].(string) + "=" + jsonNum(m["available"]); got != want[i] { //nolint:forcetypeassert // test
			t.Errorf("size %d = %s, mong %s", i, got, want[i])
		}
	}
	noWh := mustOK(t, "listProducts", e.do(http.MethodGet, "/api/v1/catalog/products", listReaderW1, "", ""), http.StatusOK)
	for _, x := range noWh["items"].([]any) { //nolint:forcetypeassert // test
		m, _ := x.(map[string]any)
		if _, ok := m["sizes"]; ok {
			t.Errorf("không kho có sizes: %v", m)
		}
		if _, ok := m["colorCount"]; ok {
			t.Errorf("không kho có colorCount: %v", m)
		}
	}
}

func jsonNum(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}
