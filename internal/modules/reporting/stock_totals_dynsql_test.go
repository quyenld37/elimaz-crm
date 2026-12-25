package reporting_test

import (
	"errors"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/reporting"
	"elimaz.com.vn/crm/internal/testkit"
)

// totalsNums là StockTotals với CostValue không con trỏ (-1: nil) để so bằng ==.
type totalsNums struct{ quantity, held, inTransit, available, sale, cost, missing, rows, missingRows int64 }

func numsOf(t reporting.StockTotals) totalsNums {
	n := totalsNums{t.Quantity, t.Held, t.InTransit, t.Available, t.SaleValue, -1, t.MissingCost, t.Rows, t.MissingCostRows}
	if t.CostValue != nil {
		n.cost = *t.CostValue
	}
	return n
}

// totals chạy tổng tồn cho u và đòi không lỗi.
func (e stockEnv) totals(t *testing.T, u identity.AuthUser, f reporting.StockTotalsFilter, seeCost bool) totalsNums {
	t.Helper()
	got, err := e.rep.InventoryTotals(t.Context(), u, f, seeCost)
	if err != nil {
		t.Fatalf("tổng tồn %+v: %v", f, err)
	}
	if (got.CostValue != nil) != seeCost {
		t.Errorf("seeCost %v: CostValue nil = %v", seeCost, got.CostValue == nil)
	}
	return numsOf(got)
}

// price đặt giá bán của biến thể.
func (e stockEnv) price(t *testing.T, variant uuid.UUID, price int64) {
	t.Helper()
	e.ownerExec(t, "UPDATE catalog.variants SET price = $2 WHERE id = $1", variant, price)
}

// avgCost đặt Giá vốn bình quân của biến thể (nil: có dòng mà chưa có giá).
func (e stockEnv) avgCost(t *testing.T, variant uuid.UUID, cost *int64) {
	t.Helper()
	e.ownerExec(t, "INSERT INTO inventory.variant_costs (tenant_id, variant_id, avg_cost) VALUES ($1, $2, $3)", e.tenant, variant, cost)
}

// valuesSeed dựng ba biến thể ở hai kho, trả biến thể thiếu giá vốn:
//   - AO-A-S (bán 200.000, vốn 120.000): W tồn 10, giữ 2, đang giao 3, hỏng 1 → có thể bán 4; W2 tồn 1, giữ 3 → −2.
//   - AO-A-M (bán 150.000, có dòng Giá vốn NULL, Giá nhập gõ tay 90.000): W tồn 5; W2 tồn 1 → có thể bán 6.
//   - QU-1 (sản phẩm khác, bán 300.000, vốn 100.000): W2 tồn 2 → 2.
func (e stockEnv) valuesSeed(t *testing.T) (missing uuid.UUID) {
	t.Helper()
	at := vnAt(15, 10, 0, 0)
	missing = e.seed.Variant(e.seed.Own(), "Áo A", "AO-A-M")
	pants := e.seed.Variant(e.seed.Own(), "Quần", "QU-1")
	e.price(t, e.variant, 200_000)
	e.price(t, missing, 150_000)
	e.price(t, pants, 300_000)
	e.avgCost(t, e.variant, new(int64(120_000)))
	e.avgCost(t, missing, nil)
	e.avgCost(t, pants, new(int64(100_000)))
	e.ownerExec(t, "UPDATE catalog.variants SET cost_price = 90000 WHERE id = $1", missing) // Giá nhập gõ tay, không phải Giá vốn
	for _, l := range []struct {
		variant, wh uuid.UUID
		bucket      string
		qty         int
	}{
		{e.variant, e.wh, "on_hand", 10},
		{e.variant, e.wh, "held", 2},
		{e.variant, e.wh, "in_transit", 3},
		{e.variant, e.wh, "damaged", 1},
		{e.variant, e.wh2, "on_hand", 1},
		{e.variant, e.wh2, "held", 3},
		{missing, e.wh, "on_hand", 5},
		{missing, e.wh2, "on_hand", 1},
		{pants, e.wh2, "on_hand", 2},
	} {
		e.seed.Ledger(l.variant, l.wh, l.bucket, l.qty, "adjust", at)
	}
	return missing
}

// Số viết tay: giá trị = Có thể bán × giá, dòng Có thể bán ≤ 0 không cộng; biến thể thiếu Giá vốn (dù có Giá nhập, dù ở hai kho)
// không vào giá trị vốn và đếm một lần; người không xem giá vốn chỉ mất hai số vốn; lọc tiền tố SKU, sản phẩm, kho.
func TestStockTotals_Values(t *testing.T) {
	t.Parallel()
	e := newStockEnv(t)
	missing := e.valuesSeed(t)
	u := e.invUser()
	var shirt uuid.UUID
	e.s.Exec(t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), "SELECT product_id FROM catalog.variants WHERE id = $1", missing).Scan(&shirt)
	})
	// Bán: 4×200.000 + 6×150.000 + 2×300.000 = 2.300.000; vốn: 4×120.000 + 2×100.000 = 680.000 (dòng −2 không tính).
	for _, c := range []struct {
		name    string
		f       reporting.StockTotalsFilter
		seeCost bool
		want    totalsNums
	}{
		{"cả shop", reporting.StockTotalsFilter{}, true, totalsNums{19, 5, 3, 10, 2_300_000, 680_000, 1, 5, 2}},
		{"không xem giá vốn", reporting.StockTotalsFilter{}, false, totalsNums{19, 5, 3, 10, 2_300_000, -1, 0, 5, 0}},
		{"kho W2", reporting.StockTotalsFilter{WarehouseIDs: []uuid.UUID{e.wh2}}, true, totalsNums{4, 3, 0, 1, 750_000, 200_000, 1, 3, 1}},
		{"tiền tố, chỉ dòng âm, không giá trị", reporting.StockTotalsFilter{WarehouseIDs: []uuid.UUID{e.wh2}, Q: " ao-a-s "}, true, totalsNums{1, 3, 0, -2, 0, 0, 0, 1, 0}},
		{"sản phẩm áo", reporting.StockTotalsFilter{ProductID: &shirt}, true, totalsNums{17, 5, 3, 8, 1_700_000, 480_000, 1, 4, 2}},
		{"chỉ mã thiếu giá vốn", reporting.StockTotalsFilter{Q: "AO-A-M"}, true, totalsNums{6, 0, 0, 6, 900_000, 0, 1, 2, 2}},
		{"tìm theo tên", reporting.StockTotalsFilter{StockMatch: reporting.StockMatch{Search: "ao a"}}, true, totalsNums{17, 5, 3, 8, 1_700_000, 480_000, 1, 4, 2}},
		{"tìm theo tên, một kho", reporting.StockTotalsFilter{WarehouseIDs: []uuid.UUID{e.wh2}, StockMatch: reporting.StockMatch{Search: "quan"}}, true, totalsNums{2, 0, 0, 2, 600_000, 200_000, 0, 1, 0}},
		{"tìm không ra", reporting.StockTotalsFilter{StockMatch: reporting.StockMatch{Search: "khong co"}}, true, totalsNums{}},
	} {
		if got := e.totals(t, u, c.f, c.seeCost); got != c.want {
			t.Errorf("%s: %+v, mong %+v", c.name, got, c.want)
		}
	}
	if _, err := e.rep.InventoryTotals(t.Context(), u, reporting.StockTotalsFilter{Q: strings.Repeat("A", 65)}, true); !errors.Is(err, reporting.ErrBadParams) {
		t.Errorf("tiền tố 65 ký tự: %v", err)
	}
}

// Người chỉ có kho W thấy đúng số kho W; warehouseIds chỉ thu hẹp: có kho ngoài phạm vi → ErrWarehouseForbidden, kể cả
// khi gửi cùng kho được xem; tenant khác và người không có kho nào thấy 0.
func TestStockTotals_Scope(t *testing.T) {
	t.Parallel()
	e := newStockEnv(t)
	e.valuesSeed(t)
	wantW := totalsNums{15, 2, 3, 9, 1_550_000, 480_000, 1, 2, 1} // 4×200.000 + 5×150.000; 4×120.000
	w := e.invUser(e.wh)
	if got := e.totals(t, w, reporting.StockTotalsFilter{}, true); got != wantW {
		t.Errorf("chỉ kho W: %+v, mong %+v", got, wantW)
	}
	if got := e.totals(t, w, reporting.StockTotalsFilter{WarehouseIDs: []uuid.UUID{e.wh}}, true); got != wantW {
		t.Errorf("chỉ kho W, lọc W: %+v, mong %+v", got, wantW)
	}
	both := []uuid.UUID{e.wh, e.wh2}
	if all, two := e.totals(t, e.invUser(), reporting.StockTotalsFilter{}, true), e.totals(t, e.invUser(both...), reporting.StockTotalsFilter{WarehouseIDs: both}, true); all != two {
		t.Errorf("mọi kho %+v khác hai kho %+v", all, two)
	}
	for _, ids := range [][]uuid.UUID{{e.wh2}, both, {uuid.New()}} {
		if _, err := e.rep.InventoryTotals(t.Context(), w, reporting.StockTotalsFilter{WarehouseIDs: ids}, true); !errors.Is(err, reporting.ErrWarehouseForbidden) {
			t.Errorf("lọc %v: %v, mong ErrWarehouseForbidden", ids, err)
		}
	}
	if got := e.totals(t, identity.AuthUser{TenantID: e.tenant, UserID: uuid.New()}, reporting.StockTotalsFilter{}, true); got != (totalsNums{}) {
		t.Errorf("không kho nào: %+v", got)
	}
	other := newSnapEnv(t, e.s)
	if got := e.totals(t, stockEnv{snapEnv: other}.invUser(), reporting.StockTotalsFilter{}, true); got != (totalsNums{}) {
		t.Errorf("tenant khác: %+v", got)
	}
}

// Chưa có tồn, lọc không ra dòng nào, hay dòng mọi ngăn bằng 0 → mọi số 0 (không NULL), không đếm thiếu giá vốn.
func TestStockTotals_Empty(t *testing.T) {
	t.Parallel()
	e := newStockEnv(t)
	u := e.invUser()
	if got := e.totals(t, u, reporting.StockTotalsFilter{}, true); got != (totalsNums{}) {
		t.Errorf("chưa có tồn: %+v", got)
	}
	e.seed.Ledger(e.variant, e.wh, "on_hand", 2, "import", vnAt(15, 10, 0, 0))
	if got := e.totals(t, u, reporting.StockTotalsFilter{Q: "KHONG-CO"}, true); got != (totalsNums{}) {
		t.Errorf("tiền tố không khớp: %+v", got)
	}
	if got := e.totals(t, u, reporting.StockTotalsFilter{ProductID: new(uuid.New())}, true); got != (totalsNums{}) {
		t.Errorf("sản phẩm không có: %+v", got)
	}
	e.seed.Ledger(e.variant, e.wh, "on_hand", -2, "export", vnAt(15, 11, 0, 0))
	if got := e.totals(t, u, reporting.StockTotalsFilter{}, true); got != (totalsNums{}) {
		t.Errorf("dòng mọi ngăn 0: %+v", got)
	}
}

// Thuộc tính (rapid): với sổ, giá bán, Giá vốn, phạm vi, bộ lọc (tiền tố, tìm, mức tồn) ngẫu nhiên, tổng tồn bằng tổng
// mọi dòng (đi hết các trang) của báo cáo tồn hôm nay cùng bộ lọc; giá trị từng dòng bằng Có thể bán × giá
// tính trong Go, vắng khi Có thể bán ≤ 0.
func TestStockTotals_EqualsRows(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	rep := reporting.NewInteractive(s.App, reporting.InteractiveOptions{})
	rapid.Check(t, func(rt *rapid.T) {
		env, whs, vars := newLedgerEnv(t, s, drawLedger(rt, 10, 5))
		e := stockEnv{snapEnv: env, rep: rep}
		prices, costs := map[uuid.UUID]int64{}, map[uuid.UUID]*int64{}
		for _, v := range vars {
			prices[v] = rapid.Int64Range(0, 2_000_000).Draw(rt, "price")
			e.price(t, v, prices[v])
			if rapid.Bool().Draw(rt, "hasCost") {
				costs[v] = new(rapid.Int64Range(0, 1_000_000).Draw(rt, "cost"))
				e.avgCost(t, v, costs[v])
			}
		}
		scope := whs
		var one []uuid.UUID
		if rapid.Bool().Draw(rt, "oneWarehouse") {
			scope, one = whs[:1], whs[:1]
		}
		u := withCost(e.invUser(one...))
		f := reporting.StockTotalsFilter{Q: rapid.SampledFrom([]string{"", "P-", "p-2", "Q"}).Draw(rt, "q")}
		f.Level = rapid.SampledFrom([]reporting.StockLevel{"", reporting.StockAll, reporting.StockOnHand, reporting.StockAvailable}).Draw(rt, "level")
		f.Search = rapid.SampledFrom([]string{"", "p-", "P-1", "khong-co"}).Draw(rt, "search")
		if n := rapid.IntRange(0, len(scope)).Draw(rt, "warehouses"); n > 0 {
			f.WarehouseIDs = scope[len(scope)-n:]
		}
		if got, want := e.totals(t, u, f, true), e.sumRows(t, u, f, prices, costs); got != want {
			rt.Fatalf("lọc %+v: tổng %+v, tổng các dòng %+v", f, got, want)
		}
	})
}

// sumRows cộng mọi dòng của báo cáo tồn hôm nay với bộ lọc f, nhân giá trong Go; kiểm luôn giá trị từng dòng.
func (e stockEnv) sumRows(t *testing.T, u identity.AuthUser, f reporting.StockTotalsFilter, prices map[uuid.UUID]int64, costs map[uuid.UUID]*int64) totalsNums {
	t.Helper()
	var sum totalsNums
	missing := map[uuid.UUID]bool{}
	for _, row := range e.everyRow(t, u, f) {
		sum.quantity += row.OnHand
		sum.held += row.Held
		sum.inTransit += row.InTransit
		sum.available += row.Available
		sum.rows++
		var sale, cost *int64 // Có thể bán ≤ 0: không có giá trị
		if row.Available > 0 {
			sale = new(row.Available * prices[row.VariantID])
			sum.sale += *sale
			if c := costs[row.VariantID]; c != nil {
				cost = new(row.Available * *c)
				sum.cost += *cost
			} else {
				sum.missingRows++
				missing[row.VariantID] = true
			}
		}
		checkMoney(t, row.SKU+" giá bán", row.SaleValue, sale)
		checkMoney(t, row.SKU+" giá vốn", row.CostValue, cost)
	}
	sum.missing = int64(len(missing))
	return sum
}

// everyRow đọc mọi dòng của báo cáo tồn hôm nay với bộ lọc f: mỗi kho một lượt, trang 2 dòng.
func (e stockEnv) everyRow(t *testing.T, u identity.AuthUser, f reporting.StockTotalsFilter) []reporting.StockRow {
	t.Helper()
	filters := []*uuid.UUID{nil}
	if len(f.WarehouseIDs) > 0 {
		filters = nil
		for _, id := range f.WarehouseIDs {
			filters = append(filters, &id)
		}
	}
	var rows []reporting.StockRow
	for _, wh := range filters {
		p := reporting.StockParams{StockMatch: f.StockMatch, StockPage: reporting.StockPage{WarehouseID: wh, SKUPrefix: f.Q, Limit: 2}}
		for {
			r := e.mustStock(t, u, p)
			rows = append(rows, r.Rows...)
			if r.Next == nil {
				break
			}
			p.Cursor = r.Next.String()
		}
	}
	return rows
}
