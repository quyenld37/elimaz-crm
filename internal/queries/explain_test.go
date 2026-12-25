package queries_test

import (
	"fmt"
	"math"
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

// newLedgerSeed dựng 50.000 dòng sổ rải đều 90 ngày: 9.000 đơn đã giao (giữ, gửi, xuất: năm dòng sổ mỗi đơn) và 500
// phiếu nhập, mỗi phiếu mười dòng.
func newLedgerSeed(t *testing.T) *purchaseSeed {
	t.Helper()
	p := newPurchaseSeed(t)
	p.seed.Bulk(9000, rand.New(rand.NewPCG(3, 4)), p.at.AddDate(0, 0, -90), p.at) //nolint:gosec // G404: dữ liệu thử, cần lặp lại được
	for i := range 10 {
		p.seed.Variant(p.seed.Own(), "Mẫu nhập", fmt.Sprintf("NHAP-%d", i))
	}
	p.exec(`INSERT INTO inventory.stock_balances (tenant_id, variant_id, warehouse_id, seller_id, on_hand)
		SELECT $1, v.id, w.id, v.seller_id, 100000 FROM catalog.variants AS v, inventory.warehouses AS w`, p.tenant)
	p.exec(`INSERT INTO inventory.stock_reservations (tenant_id, order_item_id, variant_id, warehouse_id, quantity, state)
		SELECT $1, i.id, i.variant_id, o.warehouse_id, i.quantity, 'consumed'
		FROM ord.orders AS o JOIN ord.order_items AS i ON i.order_id = o.id`, p.tenant)
	p.exec(`INSERT INTO inventory.stock_ledger (tenant_id, variant_id, warehouse_id, bucket, delta, doc_type, doc_id, step,
			actor_type, created_at)
		SELECT $1, r.variant_id, r.warehouse_id, s.bucket, s.sign * r.quantity, 'order', r.id, s.step, 'system', o.created_at
		FROM inventory.stock_reservations AS r
		JOIN ord.order_items AS i ON i.id = r.order_item_id
		JOIN ord.orders AS o ON o.id = i.order_id
		CROSS JOIN (VALUES ('held', 1, 'reserve'), ('held', -1, 'start_transit'), ('in_transit', 1, 'start_transit'),
			('in_transit', -1, 'consume'), ('on_hand', -1, 'consume')) AS s (bucket, sign, step)`, p.tenant)
	p.exec(`INSERT INTO inventory.stock_documents (tenant_id, warehouse_id, code, kind, party)
		SELECT $1, w.id, 'PN-' || lpad(g::text, 6, '0'), 'import', 'supplier'
		FROM (SELECT id FROM inventory.warehouses LIMIT 1) AS w, generate_series(1, 500) AS g`, p.tenant)
	p.exec(`INSERT INTO inventory.stock_document_lines (tenant_id, document_id, variant_id, seller_id, quantity, unit_cost)
		SELECT $1, d.id, v.id, v.seller_id, 5, 50000
		FROM inventory.stock_documents AS d, catalog.variants AS v WHERE v.sku LIKE 'NHAP-%'`, p.tenant)
	p.exec(`UPDATE inventory.stock_documents SET status = 'posted',
			posted_at = $2::timestamptz - right(code, 6)::int * interval '4 hours' WHERE tenant_id = $1`, p.tenant, p.at)
	p.exec(`INSERT INTO inventory.stock_ledger (tenant_id, variant_id, warehouse_id, bucket, delta, doc_type, doc_id, step,
			actor_type, created_at)
		SELECT $1, l.variant_id, d.warehouse_id, 'on_hand', l.quantity, 'import', d.id, 'post', 'system', d.posted_at
		FROM inventory.stock_documents AS d JOIN inventory.stock_document_lines AS l ON l.document_id = d.id`, p.tenant)
	for _, table := range []string{"stock_ledger", "stock_reservations", "stock_documents", "stock_document_lines", "stock_balances"} {
		p.exec("ANALYZE inventory." + table)
	}
	return p
}

// Danh sách gộp mọi phiếu kho (plan kho hàng máy chủ, PR KHO-3) trên 50.000 dòng sổ: không đọc tuần tự bảng lớn, một
// trang 30 ngày dưới 300 ms (lần nhanh nhất trong ba lần: máy CI chạy nhiều test cùng lúc).
func TestPlansHaveNoSeqScan_StockMoves(t *testing.T) {
	t.Parallel()
	p := newLedgerSeed(t)
	var wh, imported, sold uuid.UUID
	var code string
	var rows int
	p.staff.Exec(t, p.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT warehouse_id, (SELECT code FROM ord.orders LIMIT 1),
			(SELECT count(*) FROM inventory.stock_ledger), (SELECT id FROM catalog.variants WHERE sku = 'NHAP-0'),
			(SELECT variant_id FROM ord.order_items LIMIT 1)
			FROM inventory.stock_documents LIMIT 1`).Scan(&wh, &code, &rows, &imported, &sold)
	})
	if rows != 50000 {
		t.Fatalf("dữ liệu thử có %d dòng sổ, muốn 50000", rows)
	}
	month := queries.MoveFilter{Scope: allStock(), From: p.at.AddDate(0, 0, -30), Limit: 50}
	one, next, out := month, month, month
	one.Scope = queries.StockScope{WarehouseIDs: []uuid.UUID{wh}}
	next.Cursor = &queries.MoveCursor{At: p.at.AddDate(0, 0, -15), Key: "doc:"}
	out.Direction, out.Source = queries.MoveOut, queries.MoveDelivery
	for name, q := range map[string]queries.BuiltSQL{
		"30 ngày, mọi kho": queries.StockMovesSQL(month), "30 ngày, một kho": queries.StockMovesSQL(one),
		"trang sau": queries.StockMovesSQL(next), "chỉ giao hàng": queries.StockMovesSQL(out),
		"tìm chứng từ theo mã": {SQL: queries.MoveDocsOfCodeSQL(), Args: []any{code}},
		"từng dòng, mọi mã":    queries.StockMoveLinesSQL(month, nil),
		"từng dòng, mã nhập":   queries.StockMoveLinesSQL(month, []uuid.UUID{imported}),
		"từng dòng, mã bán":    queries.StockMoveLinesSQL(month, []uuid.UUID{sold}),
		"từng dòng, trang sau": queries.StockMoveLinesSQL(next, []uuid.UUID{sold}),
	} {
		best := math.Inf(1)
		for range 3 {
			scanned, ms, err := testkit.SeqScanTables(t.Context(), p.staff.App, p.tenant,
				[]string{"stock_ledger", "stock_reservations", "stock_document_lines", "orders", "order_items"}, q.SQL, q.Args...)
			if err != nil {
				t.Fatalf("%s: %v", name, err)
			}
			if len(scanned) > 0 {
				t.Errorf("%s: Seq Scan %v", name, scanned)
			}
			best = min(best, ms)
		}
		t.Logf("%s: %.0f ms", name, best)
		if best >= 300 {
			t.Errorf("%s: %.0f ms, muốn dưới 300", name, best)
		}
	}
}
