package reporting

import (
	"context"
	"fmt"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// runSellers chạy TopSellers bằng crm_app trong ngữ cảnh tenant của s.
func runSellers(ctx context.Context, d *db.DB, s DataScope, p SellersParams) (SellersReport, error) {
	var out SellersReport
	err := tenancy.WithTenant(ctx, d, s.TenantID, func(tx pgx.Tx) error {
		r, err := TopSellers(ctx, tx, s, p)
		out = r
		return err
	})
	if err != nil {
		return SellersReport{}, fmt.Errorf("bán chạy: %w", err)
	}
	return out, nil
}

func (s SellerSums) text() string {
	stock := "ẩn"
	if s.OnHand != nil {
		stock = fmt.Sprint(*s.OnHand)
	}
	return fmt.Sprintf("tồn %s, bán %d, trả %d, tiền bán %d, tiền trả %d, giảm %d, thu %d, lãi %d, thiếu %d", stock, s.Sold, s.Returned,
		s.SoldAmount, s.ReturnedAmount, s.Discount, s.Revenue, s.Profit, s.MissingCost)
}

func (e setEnv) sellers(t *testing.T, s DataScope, p SellersParams) SellersReport {
	t.Helper()
	if p.Period.IsZero() {
		p.Period = mustPeriod(t, "2026-11-01", "2026-11-30")
	}
	r, err := runSellers(t.Context(), e.st.App, s, p)
	if err != nil {
		t.Fatal(err)
	}
	return r
}

// skus là SKU các dòng của trang, đúng thứ tự.
func skus(r SellersReport) string {
	out := make([]string, len(r.Rows))
	for i, x := range r.Rows {
		out[i] = x.SKU
	}
	return strings.Join(out, " ")
}

func (e setEnv) wantSums(t *testing.T, name string, got SellerSums, want string) {
	t.Helper()
	if g := got.text(); g != want {
		t.Errorf("%s:\n%s\nmong:\n%s", name, g, want)
	}
}

// stock đặt Tồn của biến thể ở kho.
func (e setEnv) stock(t *testing.T, variant, warehouse uuid.UUID, qty int) {
	t.Helper()
	e.st.ExecSQL(t, e.tenant, `INSERT INTO inventory.stock_balances (tenant_id, variant_id, warehouse_id, seller_id, on_hand)
		SELECT v.tenant_id, v.id, $2, v.seller_id, $3 FROM catalog.variants v WHERE v.id = $1`, variant, warehouse, qty)
}

// Ba size của một mẫu gộp một dòng mang mã mẫu, số là tổng ba size; Tồn đếm cả size không bán được. Mức SKU ra ba dòng.
func TestSellers_ProductLevel(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	done := stepsAt(novAt(17, 9, 0, 0), "new", "confirmed", "delivered")
	house := e.seed.Warehouse("Kho đếm")
	for i, size := range []string{"S", "M", "L"} {
		v := e.seed.Variant(e.seed.Own(), "Áo A", "AOA-"+size)
		e.stock(t, v, house, 10)
		o := e.seed.Order(reportseed.OrderSpec{
			Items: []reportseed.Item{{Variant: v, Qty: i + 1, Price: 100_000}}, Discount: 10_000, History: done,
		})
		if size != "L" { // L thiếu giá vốn
			e.issue(t, o, issue{pos: 1, qty: i + 1, cost: new(int64(40_000))})
		}
	}
	e.stock(t, e.seed.Variant(e.seed.Own(), "Áo A", "AOA-XL"), house, 5)
	s := e.all
	s.WarehouseIDs = []uuid.UUID{house}

	// Lãi: S 90.000 − 40.000, M 190.000 − 80.000; L thiếu giá vốn nên không vào lãi.
	const sums = "bán 6, trả 0, tiền bán 600000, tiền trả 0, giảm 30000, thu 570000, lãi 160000, thiếu 1"
	r := e.sellers(t, s, SellersParams{Level: LevelProduct})
	if len(r.Rows) != 1 || r.Count != 1 {
		t.Fatalf("mức mẫu: %d dòng, đếm %d, mong 1", len(r.Rows), r.Count)
	}
	row := r.Rows[0]
	if row.VariantID != nil || row.Name != "Áo A" || row.SKU == "" || strings.HasPrefix(row.SKU, "AOA") || row.Color+row.Size != "" {
		t.Errorf("dòng mẫu: %+v", row)
	}
	e.wantSums(t, "dòng mẫu", row.SellerSums, "tồn 35, "+sums)
	e.wantSums(t, "Tổng mức mẫu", r.Total, "tồn 35, "+sums)

	r = e.sellers(t, s, SellersParams{})
	if got := skus(r); got != "AOA-L AOA-M AOA-S" || r.Count != 3 {
		t.Errorf("mức SKU: %q, đếm %d", got, r.Count)
	}
	e.wantSums(t, "Tổng mức SKU", r.Total, "tồn 30, "+sums)
	if v := r.Rows[0]; v.VariantID == nil || v.Size != "AOA-L" || v.Color != "Mặc định" {
		t.Errorf("dòng SKU: %+v", v)
	}
}

// Kỳ chỉ có hàng trả: SL trả dương, Doanh thu và Lợi nhuận âm. Kỳ không có gì: không dòng nào, Tổng bằng 0 (không NULL).
func TestSellers_ReturnOnly(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	o := e.one(t, "A", 2, 100_000, 20_000, stepsAt(novAt(17, 9, 0, 0), "new", "confirmed", "delivered"), received(novAt(35, 9, 0, 0), 1, 90_000))
	e.issue(t, o, issue{pos: 1, qty: 2, cost: new(int64(40_000))})
	const want = "tồn ẩn, bán 0, trả 1, tiền bán 0, tiền trả 100000, giảm -10000, thu -90000, lãi -50000, thiếu 0"
	r := e.sellers(t, e.all, SellersParams{Period: mustPeriod(t, "2026-12-01", "2026-12-31")})
	if len(r.Rows) != 1 {
		t.Fatalf("%d dòng, mong 1", len(r.Rows))
	}
	e.wantSums(t, "dòng", r.Rows[0].SellerSums, want)
	e.wantSums(t, "Tổng", r.Total, want)

	s := e.all
	s.AllWarehouses = true
	r = e.sellers(t, s, SellersParams{Period: mustPeriod(t, "2026-10-01", "2026-10-31")})
	if r.Rows == nil || len(r.Rows) != 0 || r.Count != 0 {
		t.Errorf("kỳ rỗng: %+v", r)
	}
	e.wantSums(t, "Tổng kỳ rỗng", r.Total, "tồn 0, bán 0, trả 0, tiền bán 0, tiền trả 0, giảm 0, thu 0, lãi 0, thiếu 0")
}

// category tạo danh mục con của parent (uuid.Nil: danh mục gốc).
func (e setEnv) category(t *testing.T, slug string, parent uuid.UUID) uuid.UUID {
	t.Helper()
	id, depth, up := uuid.New(), 1, (*uuid.UUID)(nil)
	if parent != uuid.Nil {
		depth, up = 2, &parent
	}
	e.st.ExecSQL(t, e.tenant, `INSERT INTO catalog.categories (id, tenant_id, parent_id, name, slug, depth)
		VALUES ($1, $2, $3, $4, $4, $5)`, id, e.tenant, up, slug, depth)
	return id
}

// Bộ lọc: chữ tìm theo tên không dấu, SKU; danh mục gồm danh mục con; kho lọc cả đơn lẫn Tồn. Tổng và số dòng theo bộ lọc.
func TestSellers_Filters(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	done := stepsAt(novAt(17, 9, 0, 0), "new", "confirmed", "delivered")
	w1, w2 := e.seed.Warehouse("Kho một"), e.seed.Warehouse("Kho hai")
	top := e.category(t, "ao", uuid.Nil)
	child, other := e.category(t, "ao-so-mi", top), e.category(t, "quan", uuid.Nil)
	for _, g := range []struct {
		name, sku string
		cat, wh   uuid.UUID
	}{{"Áo thun", "TH-1", top, w1}, {"Sơ mi lụa", "SM-1", child, w1}, {"Quần âu", "QA-1", other, w2}} {
		v := e.seed.Variant(e.seed.Own(), g.name, g.sku)
		o := e.seed.Order(reportseed.OrderSpec{Items: []reportseed.Item{{Variant: v, Qty: 1, Price: 100_000}}, History: done})
		e.st.ExecSQL(t, e.tenant, "UPDATE ord.orders SET warehouse_id = $2 WHERE id = $1", o, g.wh)
		e.st.ExecSQL(t, e.tenant, "UPDATE catalog.products SET category_id = $2 WHERE id = (SELECT product_id FROM catalog.variants WHERE id = $1)", v, g.cat)
		e.stock(t, v, w1, 3)
		e.stock(t, v, w2, 4)
	}
	s := e.all
	s.AllWarehouses = true
	for _, c := range []struct {
		name, want string
		p          SellersParams
		stock      int64
	}{
		{"không lọc", "QA-1 SM-1 TH-1", SellersParams{}, 21},
		{"tên không dấu", "SM-1", SellersParams{Q: " so mi "}, 7},
		{"tiền tố SKU", "QA-1", SellersParams{Q: "qa"}, 7},
		{"danh mục cha", "SM-1 TH-1", SellersParams{CategoryIDs: []uuid.UUID{top}}, 14},
		{"danh mục con", "SM-1", SellersParams{CategoryIDs: []uuid.UUID{child}}, 7},
		{"hai danh mục", "QA-1 SM-1", SellersParams{CategoryIDs: []uuid.UUID{child, other}}, 14},
		{"danh mục lạ", "", SellersParams{CategoryIDs: []uuid.UUID{uuid.New()}}, 0},
		{"kho một", "SM-1 TH-1", SellersParams{WarehouseIDs: []uuid.UUID{w1}}, 6},
		{"cả hai lọc", "SM-1", SellersParams{WarehouseIDs: []uuid.UUID{w1}, CategoryIDs: []uuid.UUID{top}, Q: "lua"}, 3},
	} {
		r := e.sellers(t, s, c.p)
		if got := skus(r); got != c.want {
			t.Errorf("%s: %q, mong %q", c.name, got, c.want)
		}
		if n := int64(len(r.Rows)); r.Count != n || r.Total.Sold != n || r.Total.OnHand == nil || *r.Total.OnHand != c.stock {
			t.Errorf("%s: %d dòng, đếm %d, Tổng %s, mong tồn %d", c.name, n, r.Count, r.Total.text(), c.stock)
		}
	}

	s.AllWarehouses, s.WarehouseIDs = false, []uuid.UUID{w1}
	if r := e.sellers(t, s, SellersParams{}); r.Total.OnHand == nil || *r.Total.OnHand != 9 {
		t.Errorf("chỉ được xem kho một: Tổng %s, mong tồn 9", r.Total.text())
	}
	if r := e.sellers(t, s, SellersParams{WarehouseIDs: []uuid.UUID{w2}}); skus(r) != "QA-1" || r.Total.OnHand != nil || r.Rows[0].OnHand != nil {
		t.Errorf("lọc kho không được xem tồn: %q, Tổng %s, mong ẩn tồn", skus(r), r.Total.text())
	}
}

// Sắp xếp từng cột, hai chiều, bằng nhau theo SKU; đi hết trang không lặp, không sót; trang vượt quá cuối vẫn có Tổng.
func TestSellers_SortStable(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	done := stepsAt(novAt(17, 9, 0, 0), "new", "confirmed", "delivered")
	for _, g := range []struct {
		sku             string
		qty             int
		price, off, buy int64
		returns         []reportseed.ReturnSpec
	}{
		{"D", 1, 900_000, 0, 890_000, nil},
		{"C", 2, 100_000, 50_000, 10_000, nil},
		{"B", 2, 100_000, 50_000, 10_000, nil},
		{"A", 5, 50_000, 0, 45_000, []reportseed.ReturnSpec{received(novAt(18, 9, 0, 0), 4, 200_000)}},
	} {
		o := e.one(t, g.sku, g.qty, g.price, g.off, done, g.returns...)
		e.issue(t, o, issue{pos: 1, qty: g.qty, cost: &g.buy})
	}
	for _, c := range []struct{ sort, dir, want string }{
		{"", "", "B C A D"}, // A bán 5 trả 4, bằng D
		{SellerSortQuantity, SortAsc, "A D B C"},
		{SellerSortDiscount, SortDesc, "B C A D"},
		{SellerSortRevenue, SortDesc, "D B C A"},
		{SellerSortRevenue, SortAsc, "A B C D"},
		{SellerSortProfit, SortDesc, "B C D A"},
	} {
		if got := skus(e.sellers(t, e.all, SellersParams{Sort: c.sort, Dir: c.dir})); got != c.want {
			t.Errorf("%s %s: %q, mong %q", c.sort, c.dir, got, c.want)
		}
		pages := make([]string, 0, 4)
		for i := range 4 {
			r := e.sellers(t, e.all, SellersParams{Sort: c.sort, Dir: c.dir, Limit: 1, Offset: i})
			if r.Count != 4 || r.Total.Sold != 10 {
				t.Errorf("trang %d: đếm %d, Tổng %s", i, r.Count, r.Total.text())
			}
			pages = append(pages, skus(r))
		}
		if got := strings.Join(pages, " "); got != c.want {
			t.Errorf("%s %s từng trang: %q, mong %q", c.sort, c.dir, got, c.want)
		}
	}
	if r := e.sellers(t, e.all, SellersParams{Offset: 4}); len(r.Rows) != 0 || r.Count != 4 || r.Total.Sold != 10 {
		t.Errorf("quá trang cuối: %d dòng, đếm %d, Tổng %s", len(r.Rows), r.Count, r.Total.text())
	}
}

// Phạm vi: chỉ đơn của Page được xem; không grant thì rỗng; người bán khác, tenant khác không lọt vào.
func TestSellers_Scope(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	p1 := e.seed.Page("P1")
	done := stepsAt(novAt(17, 9, 0, 0), "new", "confirmed", "delivered")
	add := func(seller uuid.UUID, sku string, page uuid.UUID) {
		e.seed.Order(reportseed.OrderSpec{
			Seller: seller, Channel: "facebook", Page: page, History: done,
			Items: []reportseed.Item{{Variant: e.seed.Variant(seller, "Hàng "+sku, sku), Qty: 1, Price: 1_000}},
		})
	}
	add(e.seed.Own(), "TRONG", p1)
	add(e.seed.Own(), "NGOAI", e.seed.Page("P2"))
	_, partner := e.outsiders(t, p1)
	add(partner, "KG-2", p1)
	onP1, none := e.pageScopes(p1)
	for name, c := range map[string]struct {
		s    DataScope
		want string
	}{"mọi Page": {e.all, "NGOAI TRONG"}, "một Page": {onP1, "TRONG"}, "không grant": {none, ""}} {
		if got := skus(e.sellers(t, c.s, SellersParams{})); got != c.want {
			t.Errorf("%s: %q, mong %q", name, got, c.want)
		}
	}
}

// Đơn, chiết khấu lẻ, hàng trả, giá vốn ngẫu nhiên trên ba SKU của hai mẫu: ở cả hai mức, Tổng bằng báo cáo Doanh thu cùng kỳ
// (BC-2) từng đồng (Chiết khấu ở đây gồm cả Tiêu điểm), và bằng tổng các dòng.
func TestSellers_SumEqualsRevenue(t *testing.T) {
	t.Parallel()
	checkPropWorlds(t, func(rt *rapid.T, e setEnv, w propWorld) {
		e.tenant = w.tenant
		variants := []uuid.UUID{w.variant, w.seed.Variant(w.own, "Áo", "AO-2"), w.seed.Variant(w.own, "Quần", "QA-1")}
		for i := range rapid.IntRange(0, 5).Draw(rt, "orders") {
			w.variant = rapid.SampledFrom(variants).Draw(rt, fmt.Sprintf("variant%d", i))
			w.revOrder(t, rt, e, i)
		}
		s := DataScope{TenantID: w.tenant, SellerID: w.own, AllPages: true, CostRead: true}
		revenue, err := runRevenue(t.Context(), e.st.App, s, byDay(t, "2026-11-01", "2026-12-31"))
		if err != nil {
			rt.Fatal(err)
		}
		want := revenue.Total
		for _, level := range []string{LevelSKU, LevelProduct} {
			r, err := runSellers(t.Context(), e.st.App, s, SellersParams{Period: mustPeriod(t, "2026-11-01", "2026-12-31"), Level: level})
			if err != nil {
				rt.Fatal(err)
			}
			got := r.Total
			if got.SoldAmount-got.ReturnedAmount != want.Delivered || got.Discount != want.Discount+want.Points || got.Revenue != want.Revenue ||
				got.Profit != want.Profit || got.MissingCost != want.MissingCost {
				rt.Errorf("%s: Tổng %s, Doanh thu %s", level, got.text(), want.text())
			}
			var sum SellerSums
			for _, x := range r.Rows {
				sum = SellerSums{
					nil, sum.Sold + x.Sold, sum.Returned + x.Returned, sum.SoldAmount + x.SoldAmount, sum.ReturnedAmount + x.ReturnedAmount,
					sum.Discount + x.Discount, sum.Revenue + x.Revenue, sum.Profit + x.Profit, sum.MissingCost + x.MissingCost,
				}
			}
			if sum != got || int64(len(r.Rows)) != r.Count {
				rt.Errorf("%s: cộng %d dòng %s, Tổng %s, đếm %d", level, len(r.Rows), sum.text(), got.text(), r.Count)
			}
		}
	})
}

// EXPLAIN như TestSalesLines_ExplainNoSeqScan: kỳ 31 ngày trên 100.000 đơn, có Tồn, không Seq Scan.
func TestSellers_ExplainNoSeqScan(t *testing.T) {
	t.Parallel()
	e := newBulkEnv(t)
	e.bulkIssues(t)
	report := reportDB(t, e)
	s := e.all
	s.AllWarehouses = true
	for name, level := range map[string]string{"theo SKU": LevelSKU, "theo mẫu": LevelProduct} {
		p, err := SellersParams{Period: mustPeriod(t, "2026-03-01", "2026-03-31"), Level: level}.resolve(s)
		if err != nil {
			t.Fatal(err)
		}
		b := &sqlBuilder{}
		q, err := sellersSQL(s, p, b)
		explainNoSeqScanOn(t, report, e.tenant, name, q, err, b.args)
	}
}
