package queries_test

import (
	"math/rand/v2"
	"slices"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/queries"
	"elimaz.com.vn/crm/internal/testkit"
)

// Kế hoạch của các truy vấn danh sách, tìm bằng crm_app trong ngữ cảnh tenant trên 10.000 mẫu, 50.000 biến thể: không
// Seq Scan (kể cả câu bên trong hàm SECURITY DEFINER, đọc bằng auto_explain).
func TestPlansHaveNoSeqScan(t *testing.T) {
	f := newFixture(t)
	dress, tag := f.catDress, f.tagNew
	first := queries.ProductFilter{SellerID: f.sellerA, Limit: 50}
	cases := []struct {
		name string
		sql  string
		args []any
	}{
		{"tìm tên qua hàm", "SELECT * FROM catalog.search_variants($1, $2, $3, 20)", []any{f.sellerA, "dam lua mau 12", "dam lua mau 12"}},
		{"tìm SKU qua hàm", "SELECT * FROM catalog.search_variants($1, $2, $3, 20)", []any{f.sellerA, "dam01-", "DAM01-"}},
		// Từ khóa rộng (Task 390): tên "dam" khớp 2.002 mẫu; "p00" khớp tiền tố mã của 1.000 mẫu và 5.000 SKU. ("mau"
		// khớp mọi mẫu: đọc cả bảng mẫu là kế hoạch đúng; chuỗi 2 ký tự như "p0" không có trigram nên nhánh tên đọc cả
		// bảng mẫu — cả hai không đọc cả bảng biến thể, chỉ đo thời gian ở testSearchBroadName.)
		{"tìm tên rộng qua hàm", "SELECT * FROM catalog.search_variants($1, $2, $3, 100)", []any{f.sellerA, "dam", "dam"}},
		{"tìm SKU rộng qua hàm", "SELECT * FROM catalog.search_variants($1, $2, $3, 100)", []any{f.sellerA, "p00", "p00"}},
		{"tìm barcode qua hàm", "SELECT * FROM catalog.search_variants($1, $2, $3, 20)", []any{f.sellerA, f.barcodeOfP00042S, f.barcodeOfP00042S}},
		{"chỉ hàng đang bán, tên", "SELECT * FROM catalog.search_variants_v2($1, $2, $3, 20, true)", []any{f.sellerA, "dam lua mau 12", "dam lua mau 12"}},
		{"chỉ hàng đang bán, tên rộng", "SELECT * FROM catalog.search_variants_v2($1, $2, $3, 100, true)", []any{f.sellerA, "dam", "dam"}},
		{"chỉ hàng đang bán, SKU rộng", "SELECT * FROM catalog.search_variants_v2($1, $2, $3, 100, true)", []any{f.sellerA, "p00", "p00"}},
	}
	for _, c := range []struct {
		name string
		pf   queries.ProductFilter
	}{
		{"danh sách mẫu trang đầu", first},
		{"danh sách có kho", withWarehouse(first, f)},
		{"danh sách lọc đủ", queries.ProductFilter{
			SellerID: f.sellerA, Limit: 50, Status: []string{"active"}, CategoryID: &dress, TagID: &tag, Q: "dam lua",
			WarehouseID: f.warehouseA,
		}},
	} {
		sql, args, err := queries.ProductsSQL(c.pf, []uuid.UUID{f.catDress, f.catLong})
		if err != nil {
			t.Fatal(err)
		}
		cases = append(cases, struct {
			name string
			sql  string
			args []any
		}{c.name, sql, args})
	}
	// Danh sách tồn (Task 334): trang đầu, lọc "Thiếu so với phần giữ", thiếu + tìm, trang sau.
	bf := queries.BalanceFilter{SellerID: f.sellerA, WarehouseID: f.warehouseA, Limit: 50}
	short := bf
	short.OnlyShort = true
	shortQ := short
	shortQ.Q = "dam lua mau 12" // như ca "tìm tên qua hàm"
	broadQ := bf
	broadQ.Q = "dam" // tên rộng (Task 390)
	low := bf
	low.Stock = queries.BalanceStockLow // Task 597
	next := bf
	next.Cursor = &queries.BalanceCursor{VariantID: uuid.Must(uuid.NewV7())}
	for _, c := range []struct {
		name string
		bf   queries.BalanceFilter
	}{{"tồn trang đầu", bf}, {"tồn chỉ thiếu", short}, {"tồn thiếu và tìm", shortQ}, {"tồn tìm rộng", broadQ}, {"tồn trang sau", next}, {"tồn sắp hết", low}} {
		sql, args, err := queries.BalancesSQL(c.bf)
		if err != nil {
			t.Fatal(err)
		}
		cases = append(cases, struct {
			name string
			sql  string
			args []any
		}{c.name, sql, args})
	}
	cases = append(cases, extraPlanCases(t, f)...)
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			nodes, err := testkit.ExplainAsApp(t.Context(), f.app, f.tenantA, c.sql, c.args...)
			if err != nil {
				t.Fatal(err)
			}
			if !slices.ContainsFunc(nodes, func(n string) bool { return n == "Index Scan" || n == "Bitmap Index Scan" || n == "Index Only Scan" }) {
				t.Fatalf("kế hoạch không dùng index: %v", nodes)
			}
			testkit.RequireNoSeqScan(t, nodes)
		})
	}
	testProductPagePlans(t, f)
	testCustomerPlans(t)
}

func withWarehouse(pf queries.ProductFilter, f *fixture) queries.ProductFilter {
	pf.WarehouseID = f.warehouseA
	return pf
}

// extraPlanCases: ảnh, có thể bán của dòng bán chạy và còn bán theo size (Task 587) cho 50 mẫu của một trang.
func extraPlanCases(t *testing.T, f *fixture) []struct {
	name string
	sql  string
	args []any
} {
	t.Helper()
	var products, variants []uuid.UUID
	f.inTenant(t, f.tenantA, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT array_agg(product_id), array_agg(variant_id) FROM (
			SELECT DISTINCT ON (product_id) product_id, variant_id FROM catalog.variants_v WHERE seller_id = $1
			ORDER BY product_id LIMIT 50) s`, f.sellerA).Scan(&products, &variants)
	})
	return []struct {
		name string
		sql  string
		args []any
	}{
		{"ảnh, có thể bán của bán chạy", queries.ItemExtrasSQL(true), []any{f.sellerA, products, variants, f.warehouseA}},
		{"còn bán theo size", queries.ProductSizesSQL, []any{f.sellerA, products, f.warehouseA}},
		// Task 597: tổng theo mẫu của một trang tồn kho, số của ô tóm tắt ở một kho.
		{"tồn theo mẫu", queries.BalanceProductsSQL, []any{f.sellerA, products, f.warehouseA}},
		// Ô tóm tắt cộng MỌI mã của một kho: kho chiếm gần hết bảng (kho A của fixture: 50.000/50.000 dòng) thì đọc
		// tuần tự là kế hoạch đúng (QĐ-597-2, không ở đây); kho nhỏ trong bảng lớn phải đi index, không đọc cả bảng.
		{"đếm tồn kho nhỏ", queries.BalanceCountsSQL(), []any{f.sellerA, uuid.Must(uuid.NewV7())}},
	}
}

// Lịch sử mua của một khách giữa 2.000 khách, 20.000 đơn (plan khách hàng máy chủ, PR KH-3): đi theo index, không
// đọc tuần tự bảng đơn, dòng đơn, lịch sử đơn.
func TestPlanCustomerPurchases(t *testing.T) {
	t.Parallel()
	p := newPurchaseSeed(t)
	p.seed.Bulk(20000, rand.New(rand.NewPCG(1, 2)), p.at.AddDate(0, -6, 0), p.at) //nolint:gosec // G404: dữ liệu thử, cần lặp lại được
	p.exec(`WITH c AS (
			INSERT INTO customer.customers (tenant_id, full_name)
			SELECT $1::uuid, 'Khách ' || g FROM generate_series(1, 2000) AS g RETURNING id
		), n AS (SELECT array_agg(id) AS ids FROM c)
		UPDATE ord.orders AS o SET customer_id = n.ids[1 + (hashtext(o.id::text) & 2147483647) % 2000] FROM n`, p.tenant)
	p.exec("ANALYZE ord.orders")
	p.exec("ANALYZE customer.customers")
	var cust uuid.UUID
	p.staff.Exec(t, p.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), "SELECT customer_id FROM ord.orders WHERE status = 'delivered' LIMIT 1").Scan(&cust)
	})
	page, count := queries.CustomerPurchasesSQL(cust, queries.PurchaseFilter{})
	for name, q := range map[string]queries.BuiltSQL{"trang đầu": page, "tổng số dòng": count} {
		scanned, _, err := testkit.SeqScanTables(t.Context(), p.staff.App, p.tenant,
			[]string{"orders", "order_items", "order_status_history"}, q.SQL, q.Args...)
		if err != nil {
			t.Fatal(err)
		}
		if len(scanned) > 0 {
			t.Errorf("%s: Seq Scan %v", name, scanned)
		}
	}
}
