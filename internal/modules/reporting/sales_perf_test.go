//go:build perf

package reporting

import (
	"math/rand/v2"
	"slices"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/queries/orderview"
)

// Đo sáu câu của module Báo cáo (Doanh thu, Trạng thái, Kênh bán, Bán chạy, Tổng tồn, Tổng quan) trên 500.000 đơn trong hai
// năm, khoảng 685 đơn mỗi ngày (shop thật khoảng 100), có giá vốn, sổ tồn, phiếu trả: `make perf-reports`. Lần chậm nhất
// trong 10 lần: kỳ 31 ngày dưới 2 giây, kỳ 366 ngày dưới 5 giây (hạn tại chỗ của api là 30 giây).
func TestSalesReportsPerf(t *testing.T) {
	e := newBulkEnv(t)
	from := time.Date(2025, 1, 1, 0, 0, 0, 0, time.UTC)
	for i := range uint64(4) {
		e.seed.Bulk(100_000, rand.New(rand.NewPCG(13, i)), from, from.AddDate(2, 0, 0)) //nolint:gosec // G404: dữ liệu thử lặp lại được
	}
	e.bulkIssues(t)
	e.seed.BulkStock(5_000, 200_000, 30, from)
	report := reportDB(t, e)

	for _, c := range []struct {
		name  string
		p     Period
		limit time.Duration
	}{
		{"31 ngày", mustPeriod(t, "2026-03-01", "2026-03-31"), 2 * time.Second},
		{"366 ngày", mustPeriod(t, "2025-12-01", "2026-12-01"), 5 * time.Second},
	} {
		run := map[string]func(pgx.Tx) error{
			"doanh thu theo ngày": func(tx pgx.Tx) error {
				_, err := SalesRevenue(t.Context(), tx, e.all, RevenueParams{Period: c.p, GroupBy: RowByDay})
				return err
			},
			"trạng thái theo ngày tạo": func(tx pgx.Tx) error {
				_, _, err := StatusMatrix(t.Context(), tx, e.all, MatrixParams{Period: c.p, Basis: orderview.DateCreated, RowBy: RowByDay})
				return err
			},
			"trạng thái theo ngày giao, nhân viên": func(tx pgx.Tx) error {
				_, _, err := StatusMatrix(t.Context(), tx, e.all, MatrixParams{Period: c.p, Basis: orderview.DateDelivered, RowBy: RowByStaff})
				return err
			},
			"kênh bán": func(tx pgx.Tx) error {
				_, _, err := SourceFunnel(t.Context(), tx, e.all, FunnelParams{Period: c.p, Basis: orderview.DateCreated})
				return err
			},
			"bán chạy theo lợi nhuận": func(tx pgx.Tx) error {
				_, err := TopSellers(t.Context(), tx, e.all, SellersParams{Period: c.p, Level: LevelSKU, Sort: SellerSortProfit, Dir: SortDesc, Limit: 50})
				return err
			},
			"tổng quan": func(tx pgx.Tx) error {
				_, err := SalesOverview(t.Context(), tx, e.all, OverviewParams{Period: c.p, SeeCost: true})
				return err
			},
			"tổng tồn": func(tx pgx.Tx) error {
				s := e.all
				s.AllWarehouses = true
				_, err := InventoryTotals(t.Context(), tx, s, StockTotalsFilter{}, true)
				return err
			},
		}
		for name, f := range run {
			var xs []time.Duration
			for range 10 {
				t0 := time.Now()
				if err := tenancy.WithTenant(t.Context(), report, e.tenant, f); err != nil {
					t.Fatalf("%s, %s: %v", name, c.name, err)
				}
				xs = append(xs, time.Since(t0))
			}
			slices.Sort(xs)
			t.Logf("PERF %s, %s: giữa %s, chậm nhất %s", c.name, name, xs[5].Round(time.Millisecond), xs[9].Round(time.Millisecond))
			if xs[9] >= c.limit {
				t.Errorf("%s, %s: %s, ngưỡng %s", c.name, name, xs[9], c.limit)
			}
		}
	}
}
