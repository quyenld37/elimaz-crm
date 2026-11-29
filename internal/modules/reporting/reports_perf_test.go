//go:build perf

package reporting_test

import (
	"cmp"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"math/rand/v2"
	"os"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/reporting"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/config"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// Đo hiệu năng báo cáo M6 trên dữ liệu gấp 10 lần (kế hoạch M6 Task 243, nhãn perf, lệnh `make perf-reports`). Mọi
// ngưỡng thời gian chỉ ở đây, không ở test đúng/sai của ci (Task 400). Quy mô mặc định là quy mô của kế hoạch (2.000
// đơn/ngày × 365 ngày, 50.000 biến thể, 2 triệu dòng sổ, 365 ngày chụp); REPORT_PERF_SCALE (số thực, mặc định 1) nhân
// mọi cỡ để chạy thử trên máy nhỏ, và kết quả luôn in kèm quy mô đã dùng.

const (
	perfDays      = 365
	perfRuns      = 20
	perfThreshold = 2 * time.Second
	perfEnd       = "2026-11-28" // ngày cuối của dữ liệu (hôm nay của bộ đo)
)

func perfScale(t *testing.T) float64 {
	t.Helper()
	v := os.Getenv("REPORT_PERF_SCALE")
	if v == "" {
		return 1
	}
	f, err := strconv.ParseFloat(v, 64)
	if err != nil || f <= 0 || f > 1 {
		t.Fatalf("REPORT_PERF_SCALE=%q: cần số trong (0, 1]", v)
	}
	return f
}

func scaled(n int, f float64) int { return max(1, int(math.Round(float64(n)*f))) }

// perfOrders dựng orders đơn rải đều perfDays ngày tới perfEnd, mỗi lần 30 ngày để không giữ cả cột trong bộ nhớ.
func perfOrders(t *testing.T, seed *reportseed.Seed, perDay int, rnd *rand.Rand) {
	t.Helper()
	end, _ := time.Parse("2006-01-02", perfEnd)
	start := end.AddDate(0, 0, -(perfDays - 1))
	for d := 0; d < perfDays; d += 30 {
		n := min(30, perfDays-d)
		seed.Bulk(n*perDay, rnd, start.AddDate(0, 0, d), start.AddDate(0, 0, d+n))
	}
}

// p95 của mẫu: phần tử thứ ⌈0,95·n⌉ khi sắp tăng dần.
func p95(xs []time.Duration) time.Duration {
	s := slices.Clone(xs)
	slices.Sort(s)
	return s[int(math.Ceil(0.95*float64(len(s))))-1]
}

type perfCase struct {
	name string
	key  reporting.Key
	p    func(from, to string) reporting.Params
}

func perfCases() []perfCase {
	period := func(from, to string) reporting.PeriodParams { return reporting.PeriodParams{From: from, To: to} }
	orders := func(basis reporting.Basis, dim reporting.Dimension) func(string, string) reporting.Params {
		return func(from, to string) reporting.Params {
			return &reporting.OrdersParams{SalesFilterParams: reporting.SalesFilterParams{PeriodParams: period(from, to), Basis: basis}, GroupBy: dim}
		}
	}
	cs := []perfCase{
		{"tổng quan", reporting.KeyDashboard, func(f, to string) reporting.Params { return &reporting.DashboardParams{PeriodParams: period(f, to)} }},
		{"hãng", reporting.KeyCarriers, func(f, to string) reporting.Params { return &reporting.CarriersParams{PeriodParams: period(f, to)} }},
		{"xuất nhập tồn", reporting.KeyStockMovements, func(f, to string) reporting.Params {
			return &reporting.MovementsParams{PeriodParams: period(f, to)}
		}},
	}
	for _, basis := range []reporting.Basis{reporting.BasisPlaced, reporting.BasisCompleted} {
		for _, dim := range []reporting.Dimension{
			reporting.DimStatus, reporting.DimSource, reporting.DimCareBy, reporting.DimCreatedBy,
			reporting.DimChannel, reporting.DimPage, reporting.DimCarrier, reporting.DimDay,
		} {
			cs = append(cs, perfCase{fmt.Sprintf("đơn %s/%s", basis, dim), reporting.KeyOrders, orders(basis, dim)})
		}
	}
	for _, lv := range []string{reporting.LevelSKU, reporting.LevelProduct} {
		cs = append(cs, perfCase{"bán chạy " + lv, reporting.KeyBestSellers, func(f, to string) reporting.Params {
			return &reporting.BestSellersParams{PeriodParams: period(f, to), Level: lv, Basis: reporting.SalesBasisPlaced}
		}})
	}
	return cs
}

// heapPeak lấy mẫu HeapInuse mỗi 20 ms tới khi stop() được gọi; trả đỉnh qua kênh.
func heapPeak() (stop func() uint64) {
	var peak atomic.Uint64
	done, finished := make(chan struct{}), make(chan struct{})
	go func() {
		defer close(finished)
		tick := time.NewTicker(20 * time.Millisecond)
		defer tick.Stop()
		var ms runtime.MemStats
		for {
			runtime.ReadMemStats(&ms)
			if ms.HeapInuse > peak.Load() {
				peak.Store(ms.HeapInuse)
			}
			select {
			case <-done:
				return
			case <-tick.C:
			}
		}
	}()
	return func() uint64 { close(done); <-finished; return peak.Load() }
}

func TestReportsPerf(t *testing.T) {
	scale := perfScale(t)
	e := newExportEnv(t)
	perDay := scaled(2000, scale)
	variants, ledger := scaled(50_000, scale), scaled(2_000_000, scale)
	end, _ := time.Parse("2006-01-02", perfEnd)
	start := end.AddDate(0, 0, -(perfDays - 1))
	rnd := rand.New(rand.NewPCG(20261128, 243)) //nolint:gosec // G404: dữ liệu thử lặp lại được

	t0 := time.Now()
	perfOrders(t, e.seed, perDay, rnd)
	other := reportseed.New(t, e.st.Owner, e.st.Tenant(t, "b")) // tenant thứ hai cùng cỡ để RLS có việc lọc
	perfOrders(t, other, perDay, rnd)
	// Ngày chụp cuối của lịch sử là hôm trước perfEnd: lượt chụp một ngày ở dưới lấy đúng perfEnd.
	e.seed.BulkStock(variants, ledger, perfDays-1, start)
	e.ownerExec(t, "ANALYZE")
	t.Logf("PERF dữ liệu: scale=%g, dựng %s", scale, time.Since(t0).Round(time.Second))
	e.logCounts(t)

	u := e.exporter(t, "perf@elimaz.test")
	from31, to := end.AddDate(0, 0, -30).Format("2006-01-02"), perfEnd
	t.Run("p95 kỳ 31 ngày", func(t *testing.T) { e.timeReports(t, u, from31, to) })
	t.Run("kế hoạch không Seq Scan", func(t *testing.T) { e.plans(t, from31, to) })
	t.Run("kỳ 366 ngày", func(t *testing.T) { e.longPeriod(t, u, end.AddDate(0, 0, -365).Format("2006-01-02"), to) })
	t.Run("xuất 200.000 dòng", func(t *testing.T) { e.exportDrill(t, scale, end.AddDate(0, 0, -365).Format("2006-01-02"), to) })
	t.Run("chụp tồn một ngày", func(t *testing.T) { e.snapshotOne(t, end) })
	t.Run("xuất danh sách khách", func(t *testing.T) { e.exportCustomers(t) })
}

// logCounts in số dòng từng bảng của tenant của e.
func (e *exportEnv) logCounts(t *testing.T) {
	t.Helper()
	for _, c := range []struct{ name, q string }{
		{"đơn", "SELECT count(*) FROM ord.orders"},
		{"lịch sử đơn", "SELECT count(*) FROM ord.order_status_history"},
		{"dòng hàng", "SELECT count(*) FROM ord.order_items"},
		{"vận đơn", "SELECT count(*) FROM fulfillment.shipments"},
		{"biến thể", "SELECT count(*) FROM catalog.variants"},
		{"sổ tồn", "SELECT count(*) FROM inventory.stock_ledger"},
		{"ngày chụp", "SELECT count(*) FROM reporting.stock_snapshot_days"},
		{"dòng chụp", "SELECT count(*) FROM reporting.stock_daily_snapshots"},
	} {
		var n int64
		e.st.Exec(t, e.tenant, func(tx pgx.Tx) error { return tx.QueryRow(t.Context(), c.q).Scan(&n) })
		t.Logf("PERF số dòng %s = %d", c.name, n)
	}
}

// timeReports đo perfRuns lần mỗi báo cáo (tại chỗ, đường thật của api) và đòi p95 dưới 2 s.
func (e *exportEnv) timeReports(t *testing.T, u identity.AuthUser, from, to string) {
	rep := reporting.NewInteractive(e.st.App, reporting.InteractiveOptions{})
	cases := perfCases()
	cases = append(cases,
		perfCase{"tồn hôm nay", reporting.KeyStock, func(string, string) reporting.Params { return &reporting.StockParams{} }},
		perfCase{"tồn một ngày đã qua", reporting.KeyStock, func(string, string) reporting.Params {
			return &reporting.StockParams{Date: "2026-06-15"}
		}})
	for _, c := range cases {
		var xs []time.Duration
		for range perfRuns {
			t0 := time.Now()
			if _, err := rep.Run(t.Context(), u, c.key, c.p(from, to)); err != nil {
				t.Fatalf("%s: %v", c.name, err)
			}
			xs = append(xs, time.Since(t0))
		}
		got := p95(xs)
		t.Logf("PERF p95 %s = %s (kỳ %s–%s, %d lần)", c.name, got.Round(time.Millisecond), from, to, perfRuns)
		if got >= perfThreshold {
			t.Errorf("%s: p95 %s, ngưỡng %s", c.name, got, perfThreshold)
		}
	}
}

// perfTables là các bảng lớn của ngưỡng (2): không bảng nào bị Seq Scan.
var perfTables = []string{"orders", "order_status_history", "order_items", "shipments", "stock_ledger", "stock_daily_snapshots"}

func (e *exportEnv) plans(t *testing.T, from, to string) {
	own := e.seed.Own()
	scopes := map[string]reporting.DataScope{
		"all":  {TenantID: e.tenant, SellerID: own, AllPages: true},
		"Page": {TenantID: e.tenant, SellerID: own, PageIDs: e.seed.Pages()[:1]},
	}
	var qs []reporting.PerfQuery
	for name, s := range scopes {
		sq, err := reporting.PerfSalesQueries(s, from, to)
		if err != nil {
			t.Fatal(err)
		}
		for _, q := range sq {
			q.Name = name + ": " + q.Name
			qs = append(qs, q)
		}
	}
	inv := reporting.DataScope{TenantID: e.tenant, SellerID: own, AllWarehouses: true}
	for _, day := range []string{"", "2026-06-15"} {
		sql, args, err := reporting.StockQuery(inv, reporting.StockPage{}, day)
		if err != nil {
			t.Fatal(err)
		}
		qs = append(qs, reporting.PerfQuery{Name: "tồn " + cmp.Or(day, "hôm nay"), SQL: sql, Args: args})
	}
	sql, args, err := reporting.MovementsQuery(inv, reporting.MovementsParams{PeriodParams: reporting.PeriodParams{From: from, To: to}})
	if err != nil {
		t.Fatal(err)
	}
	qs = append(qs, reporting.PerfQuery{Name: "xuất nhập tồn", SQL: sql, Args: args})
	for _, q := range qs {
		scans, ms, err := testkit.SeqScanTables(t.Context(), e.st.App, e.tenant, perfTables, q.SQL, q.Args...)
		if err != nil {
			t.Errorf("%s: %v", q.Name, err)
			continue
		}
		if len(scans) > 0 {
			t.Errorf("%s: Seq Scan trên %v", q.Name, scans)
		}
		t.Logf("PERF kế hoạch %s: %.0f ms, Seq Scan bảng lớn: %v", q.Name, ms, scans)
		if ms >= perfPlanLogMs {
			e.logPlan(t, q)
		}
	}
}

// perfPlanLogMs: câu chạy từ ngần ấy ms thì in cả kế hoạch (EXPLAIN ANALYZE, BUFFERS) vào log để đọc chỗ chậm.
const perfPlanLogMs = 300

func (e *exportEnv) logPlan(t *testing.T, q reporting.PerfQuery) {
	t.Helper()
	var lines []string
	err := tenancy.WithTenant(t.Context(), e.st.App, e.tenant, func(tx pgx.Tx) error {
		rows, err := tx.Query(t.Context(), "EXPLAIN (ANALYZE, BUFFERS, COSTS OFF) "+q.SQL, q.Args...)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		lines, err = pgx.CollectRows(rows, pgx.RowTo[string])
		return err //nolint:wrapcheck // test
	})
	if err != nil {
		t.Errorf("%s: EXPLAIN: %v", q.Name, err)
		return
	}
	t.Logf("PERF kế hoạch chạy của %s:\n%s", q.Name, strings.Join(lines, "\n"))
}

// longPeriod ghi thời gian kỳ 366 ngày (không ngưỡng); báo cáo quá hạn tại chỗ phải ra BackgroundError (chạy nền), không
// lỗi nào khác.
func (e *exportEnv) longPeriod(t *testing.T, u identity.AuthUser, from, to string) {
	rep := reporting.NewInteractive(e.st.App, reporting.InteractiveOptions{})
	for _, c := range perfCases() {
		t0 := time.Now()
		_, err := rep.Run(t.Context(), u, c.key, c.p(from, to))
		d := time.Since(t0).Round(time.Millisecond)
		var be *reporting.BackgroundError
		switch {
		case err == nil:
			t.Logf("PERF kỳ 366 ngày %s = %s", c.name, d)
			if d > 30*time.Second {
				t.Errorf("%s: %s mà không chuyển chạy nền", c.name, d)
			}
		case errors.As(err, &be):
			t.Logf("PERF kỳ 366 ngày %s = %s → chạy nền (%s)", c.name, d, be.Reason)
		default:
			t.Errorf("%s: %v", c.name, err)
		}
	}
}

// exportDrill xuất danh sách chi tiết (order_drilldown) 200.000 dòng: dưới 60 s, bộ nhớ tăng dưới 100 MB.
func (e *exportEnv) exportDrill(t *testing.T, scale float64, from, to string) {
	u := e.exporter(t, "xuat@elimaz.test")
	run := e.mustCreate(t, u, xlsxInput(reporting.FamilySales, reporting.KeyOrderDrilldown,
		`{"from":"`+from+`","to":"`+to+`","metric":"placed"}`))
	row := e.measureExport(t, "order_drilldown", run.ID)
	if scale >= 0.5 && (*row.rowCount != reporting.DefaultMaxRows || !row.truncated) {
		t.Errorf("quy mô %g: mong đủ %d dòng và cắt bớt, được %d (cắt %v)", scale, reporting.DefaultMaxRows, *row.rowCount, row.truncated)
	}
}

// measureExport chạy lần xuất id bằng RunHandler (hạn 74 s), ghi thời gian, cỡ tệp, bộ nhớ tăng (HeapInuse đỉnh − trước);
// đòi xong ready, dưới 60 s, bộ nhớ tăng dưới 100 MB. Trả dòng lần chạy.
func (e *exportEnv) measureExport(t *testing.T, name string, id uuid.UUID) exportRow {
	t.Helper()
	h := e.xhandler(config.ReportConfig{BackgroundTimeout: 74 * time.Second}, nil, nil, nil)
	job := e.job(t, id)
	runtime.GC()
	var base runtime.MemStats
	runtime.ReadMemStats(&base)
	stop := heapPeak()
	t0 := time.Now()
	out, err := h.Execute(t.Context(), job)
	d := time.Since(t0)
	peak := stop()
	if err != nil || out.Status != commands.StatusDone {
		t.Fatalf("xuất %s: %+v, %v", name, out, err)
	}
	row := e.exportRow(t, id)
	if row.status != "ready" || row.rowCount == nil || row.fileBytes == nil {
		t.Fatalf("lần chạy %s sau %s: %+v", name, d.Round(time.Millisecond), row)
	}
	grow := (int64(peak) - int64(base.HeapInuse)) >> 20
	t.Logf("PERF xuất %s: %d dòng (cắt bớt: %v), %d byte, %s, bộ nhớ tăng %d MB", name, *row.rowCount, row.truncated, *row.fileBytes, d.Round(time.Millisecond), grow)
	if d >= 60*time.Second {
		t.Errorf("xuất %s mất %s, ngưỡng 60 s", name, d)
	}
	if grow >= 100 {
		t.Errorf("xuất %s: bộ nhớ tăng %d MB, ngưỡng 100 MB", name, grow)
	}
	return row
}

// snapshotOne chụp tồn đúng một ngày (day) trên toàn bộ biến thể: dưới 10 s.
func (e *exportEnv) snapshotOne(t *testing.T, day time.Time) {
	now := day.AddDate(0, 0, 1).Add(-7*time.Hour + 20*time.Minute) // 00:20 giờ VN sau ngày day
	h := &reporting.SnapshotHandler{Now: func() time.Time { return now }, Grace: 10 * time.Minute, MaxDays: 1}
	t0 := time.Now()
	out := runSnapshotJob(t, e.st.App, e.tenant, h)
	d := time.Since(t0)
	t.Logf("PERF chụp tồn một ngày: %s, kết quả %s", d.Round(time.Millisecond), out)
	if d >= 10*time.Second {
		t.Errorf("chụp tồn mất %s, ngưỡng 10 s", d)
	}
	var r struct{ Days []string }
	if err := json.Unmarshal(out, &r); err != nil || len(r.Days) != 1 || r.Days[0] != day.Format("2006-01-02") {
		t.Errorf("mong chụp đúng ngày %s, được %s (%v)", day.Format("2006-01-02"), out, err)
	}
}

// exportCustomers xuất danh sách khách (PQ06, Task 238) trên 50.000 hồ sơ gốc có SĐT (cùng các khách của đơn đã dựng;
// không theo REPORT_PERF_SCALE): dưới 60 s, bộ nhớ tăng dưới 100 MB; số dòng = số hồ sơ gốc (câu đếm độc lập). Dựng
// 100.000 khách trở lên bằng câu SQL dưới không xong trong vài phút (đo 29/11, Task 244: nghi chỉ mục GIN của tên khi mọi
// tên cùng mẫu), nên trần 200.000 dòng của tệp khách chưa đo ở đây (Việc phát hiện thêm của Task 244).
func (e *exportEnv) exportCustomers(t *testing.T) {
	const n = 50_000
	t0 := time.Now()
	e.st.Exec(t, e.tenant, func(tx pgx.Tx) error {
		if _, err := tx.Exec(t.Context(), `SET LOCAL statement_timeout = 0`); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err := tx.Exec(t.Context(), `WITH g AS (SELECT uuidv7() AS id, k FROM generate_series(1, $2::int) AS k),
			c AS (INSERT INTO customer.customers (id, tenant_id, root_id, full_name, name_search, lifecycle, order_count,
					delivered_count, returned_count, total_spent, last_order_at, created_at)
				SELECT id, $1, id, 'Khách đo ' || k, 'khach do ' || k, 'customer', 3, 2, 1, 450000,
					now() - make_interval(days => k % 365), now() - make_interval(days => 365 + k % 365) FROM g RETURNING id)
			INSERT INTO customer.customer_identities (tenant_id, customer_id, kind, value, source)
			SELECT $1, id, 'phone', '09' || lpad((row_number() OVER ())::text, 8, '0'), 'staff' FROM c`, e.tenant, n)
		return err //nolint:wrapcheck // test
	})
	t.Logf("PERF dựng %d khách: %s", n, time.Since(t0).Round(time.Millisecond))
	e.ownerExec(t, "ANALYZE customer.customers, customer.customer_identities")
	want := min(e.st.CountIn(t, e.tenant, `SELECT count(*) FROM customer.customers WHERE id = root_id`), reporting.DefaultMaxRows)
	u := e.customersUser(t, "chu-do@elimaz.test")
	run := e.mustCreate(t, u, xlsxInput(reporting.FamilyCustomers, reporting.KeyCustomers, `{}`))
	if row := e.measureExport(t, "danh sách khách", run.ID); *row.rowCount != want {
		t.Errorf("số dòng %d, mong %d (hồ sơ gốc, trần %d)", *row.rowCount, want, reporting.DefaultMaxRows)
	}
}
