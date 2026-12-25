package reporting_test

import (
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/reporting"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/platform/xlsx"
)

// levelSeed dựng ở kho W năm mã giá bán 100.000 (ngoài AO-A-S chưa từng có tồn):
//   - Z-0: nhập 1 rồi xuất 1, mọi ngăn bằng 0.
//   - T-0: Tồn 0, tạm giữ 8 → Có thể bán −8.
//   - B-0: Tồn 4, tạm giữ 4 → Có thể bán 0.
//   - P-1: Tồn 5, Giá vốn 60.000.
//   - M-1: Tồn 2, chưa có Giá vốn.
func (e stockEnv) levelSeed(t *testing.T) {
	t.Helper()
	at := vnAt(15, 10, 0, 0)
	for _, sku := range []string{"Z-0", "T-0", "B-0", "P-1", "M-1"} {
		v := e.seed.Variant(e.seed.Own(), "Mẫu "+sku, sku)
		switch sku {
		case "Z-0":
			e.seed.Ledger(v, e.wh, "on_hand", 1, "import", at)
			e.seed.Ledger(v, e.wh, "on_hand", -1, "export", at)
		case "T-0":
			e.seed.Ledger(v, e.wh, "held", 8, "order", at)
		case "B-0":
			e.seed.Ledger(v, e.wh, "on_hand", 4, "import", at)
			e.seed.Ledger(v, e.wh, "held", 4, "order", at)
		case "P-1":
			e.seed.Ledger(v, e.wh, "on_hand", 5, "import", at)
			e.avgCost(t, v, new(int64(60_000)))
		case "M-1":
			e.seed.Ledger(v, e.wh, "on_hand", 2, "import", at)
		}
	}
}

func atLevel(level reporting.StockLevel) reporting.StockParams {
	return reporting.StockParams{StockMatch: reporting.StockMatch{Level: level}}
}

// Ba mức lọc theo Nhanh (25/12) và khi không gửi: trang, tổng, tệp xuất cùng một tập dòng; Có thể bán ≤ 0 thì dòng không
// có giá trị, không vào tổng, không tính là thiếu giá vốn. Biến thể chưa từng có tồn (AO-A-S) không có dòng số dư nên
// không hiện ở mức nào.
func TestStock_Levels(t *testing.T) {
	t.Parallel()
	e := newStockEnv(t)
	e.levelSeed(t)
	u := withCost(e.invUser())
	type value struct{ sale, cost *int64 }
	values := map[string]value{
		"P-1": {new(int64(500_000)), new(int64(300_000))},
		"M-1": {new(int64(200_000)), nil},
	}
	for _, c := range []struct {
		level reporting.StockLevel
		want  []string
		total totalsNums
	}{
		{"", []string{"B-0", "M-1", "P-1", "T-0"}, totalsNums{11, 12, 0, -1, 700_000, 300_000, 1, 4, 1}},
		{reporting.StockAll, []string{"B-0", "M-1", "P-1", "T-0", "Z-0"}, totalsNums{11, 12, 0, -1, 700_000, 300_000, 1, 5, 1}},
		{reporting.StockOnHand, []string{"B-0", "M-1", "P-1"}, totalsNums{11, 4, 0, 7, 700_000, 300_000, 1, 3, 1}},
		{reporting.StockAvailable, []string{"M-1", "P-1", "T-0"}, totalsNums{7, 8, 0, -1, 700_000, 300_000, 1, 3, 1}},
	} {
		p := atLevel(c.level)
		p.Limit = 2
		var got []string
		for pages := 0; ; pages++ {
			if pages > len(c.want) {
				t.Fatalf("mức %q: con trỏ không tiến: %v", c.level, got)
			}
			r := e.mustStock(t, u, p)
			for _, row := range r.Rows {
				checkMoney(t, row.SKU+" giá bán", row.SaleValue, values[row.SKU].sale)
				checkMoney(t, row.SKU+" giá vốn", row.CostValue, values[row.SKU].cost)
			}
			got = append(got, skus(r.Rows)...)
			if r.Next == nil {
				break
			}
			p.Cursor = r.Next.String()
		}
		if !slices.Equal(got, c.want) {
			t.Errorf("mức %q: %v, mong %v", c.level, got, c.want)
		}
		f := reporting.StockTotalsFilter{StockMatch: reporting.StockMatch{Level: c.level}}
		if total := e.totals(t, u, f, true); total != c.total {
			t.Errorf("tổng mức %q: %+v, mong %+v", c.level, total, c.total)
		}
		if exported := e.exportSKUs(t, atLevel(c.level)); !slices.Equal(exported, c.want) {
			t.Errorf("tệp xuất mức %q: %v, mong %v", c.level, exported, c.want)
		}
	}
	if _, err := e.stock(t, u, atLevel("het")); !errors.Is(err, reporting.ErrBadParams) {
		t.Errorf("mức lạ: %v, mong ErrBadParams", err)
	}
	if _, err := e.rep.InventoryTotals(t.Context(), u,
		reporting.StockTotalsFilter{StockMatch: reporting.StockMatch{Level: "het"}}, true); !errors.Is(err, reporting.ErrBadParams) {
		t.Errorf("tổng mức lạ: %v, mong ErrBadParams", err)
	}
}

// Bản chụp ngày cũ lọc cùng luật; lúc chụp đã bỏ dòng mọi ngăn bằng 0 nên mức all không có Z-0.
func TestStock_LevelsSnapshot(t *testing.T) {
	t.Parallel()
	e := newStockEnv(t)
	e.levelSeed(t)
	e.run0(t)
	for level, want := range map[reporting.StockLevel][]string{
		reporting.StockAll:       {"B-0", "M-1", "P-1", "T-0"},
		reporting.StockOnHand:    {"B-0", "M-1", "P-1"},
		reporting.StockAvailable: {"M-1", "P-1", "T-0"},
	} {
		p := atLevel(level)
		p.Date = "2026-11-15"
		if got := skus(e.mustStock(t, e.invUser(), p).Rows); !slices.Equal(got, want) {
			t.Errorf("bản chụp mức %q: %v, mong %v", level, got, want)
		}
	}
}

// exportSKUs là cột SKU của tệp xuất báo cáo tồn hôm nay với tham số p, mọi kho.
func (e stockEnv) exportSKUs(t *testing.T, p reporting.StockParams) []string {
	t.Helper()
	var out []string
	if err := tenancy.WithTenant(t.Context(), e.s.App, e.tenant, func(tx pgx.Tx) error {
		out = nil // WithTenant có thể chạy lại
		seller, err := reporting.OwnSeller(t.Context(), tx)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		s := reporting.DataScope{TenantID: e.tenant, SellerID: seller, AllWarehouses: true, WarehouseIDs: []uuid.UUID{}}
		return reporting.StockExportRowsAt(t.Context(), tx, s, &p, time.Now, func(cells []xlsx.Cell) error {
			out = append(out, cells[0].S)
			return nil
		})
	}); err != nil {
		t.Fatalf("xuất tồn %+v: %v", p, err)
	}
	return out
}
