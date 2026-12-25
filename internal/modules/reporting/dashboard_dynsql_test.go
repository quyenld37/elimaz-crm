package reporting

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// runDashboard chạy tổng quan của kỳ from–to bằng crm_app trong ngữ cảnh tenant (như Interactive.Run, không giới hạn chỗ).
func runDashboard(ctx context.Context, d *db.DB, s DataScope, from, to string) (DashboardReport, error) {
	return runDashboardAt(ctx, d, s, from, to, time.Time{})
}

// runDashboardAt như runDashboard với đồng hồ now (zero: giờ thật), để thử so cùng giờ với hôm qua.
func runDashboardAt(ctx context.Context, d *db.DB, s DataScope, from, to string, now time.Time) (DashboardReport, error) {
	var out DashboardReport
	err := tenancy.WithTenant(ctx, d, s.TenantID, func(tx pgx.Tx) error {
		r, err := dashboard(ctx, tx, s, &DashboardParams{PeriodParams: PeriodParams{From: from, To: to}, now: now})
		out = r
		return err
	})
	if err != nil {
		return DashboardReport{}, fmt.Errorf("tổng quan: %w", err)
	}
	return out, nil
}

func mustDashboard(t *testing.T, e setEnv, s DataScope, from, to string) DashboardReport {
	t.Helper()
	r, err := runDashboard(t.Context(), e.st.App, s, from, to)
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func expectAmounts(t *testing.T, name string, got, want Amounts) {
	t.Helper()
	if got != want {
		t.Errorf("%s = %+v, mong %+v", name, got, want)
	}
}

// outsiders thêm một đơn của người bán partner trên Page page và một đơn của tenant B, cùng ngày 17/11/2026 giờ VN:
// không lọt vào tập nào của người bán own. Trả mã đơn và mã người bán partner.
func (e setEnv) outsiders(t *testing.T, page uuid.UUID) (partnerOrder, partner uuid.UUID) {
	t.Helper()
	partner = e.seed.Seller("NCC1", "partner")
	pv := e.seed.Variant(partner, "Hàng ký gửi", "KG-1")
	at := time.Date(2026, 11, 17, 3, 0, 0, 0, time.UTC)
	partnerOrder = e.seed.Order(reportseed.OrderSpec{
		Seller: partner, Channel: "facebook", Page: page, Items: []reportseed.Item{{Variant: pv, Qty: 1, Price: 99_000}},
		History: []reportseed.Step{{To: "new", At: at}, {To: "confirmed", At: at.Add(time.Minute)}},
	})
	sb := reportseed.New(t, e.st.Owner, e.st.Tenant(t, "b"))
	bv := sb.Variant(sb.Own(), "Áo B", "AOB-1")
	sb.Order(reportseed.OrderSpec{
		Channel: "manual", Items: []reportseed.Item{{Variant: bv, Qty: 1, Price: 10_000}},
		History: []reportseed.Step{{To: "new", At: at}},
	})
	return partnerOrder, partner
}

// ownerCount đếm bằng role chủ bảng trên bảng gốc (không qua view, không qua orderSet), trong ngữ cảnh tenant.
func ownerCount(t *testing.T, e setEnv, q string, args ...any) int64 {
	t.Helper()
	var n int64
	e.st.Exec(t, e.tenant, func(tx pgx.Tx) error { return tx.QueryRow(t.Context(), q, args...).Scan(&n) })
	return n
}

// Câu đếm độc lập trên bảng gốc cho từng ô (phạm vi all, người bán own, kỳ $2–$3).
const (
	indepPlaced = `SELECT count(*) FROM ord.orders o WHERE o.seller_id = $1 AND EXISTS (
		SELECT 1 FROM ord.order_status_history h WHERE h.order_id = o.id AND h.to_status IN ('new', 'confirmed')
		  AND coalesce(h.from_status, '') IN ('', 'draft') AND h.occurred_at >= $2 AND h.occurred_at < $3)`
	indepDone = `SELECT count(*) FROM ord.orders o WHERE o.seller_id = $1 AND EXISTS (
		SELECT 1 FROM ord.order_status_history h WHERE h.order_id = o.id AND h.to_status = $4
		  AND h.occurred_at >= $2 AND h.occurred_at < $3)`
	indepCustomerReturned = `SELECT count(*) FROM ord.orders o WHERE o.seller_id = $1 AND EXISTS (
		SELECT 1 FROM ord.returns r WHERE r.order_id = o.id AND r.kind = 'customer_return' AND r.status <> 'cancelled'
		  AND r.received_at >= $2 AND r.received_at < $3)`
)

// Kịch bản chín đơn (kế hoạch M6, Task 229): mọi ô của người phạm vi all và của người chỉ có P1; mỗi ô bằng số đơn của
// orderSet cùng Metric và bằng câu đếm độc lập trên bảng gốc; người bán partner, tenant khác không lọt vào.
func TestDashboard_NineOrders(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	sc := reportseed.NineOrders(e.seed, "2026-11-17")
	e.outsiders(t, sc.P1)

	r := mustDashboard(t, e, e.all, "2026-11-17", "2026-11-17")
	if r.Status != "ready" || r.Period.FromDay != "2026-11-17" || r.Period.ToDay != "2026-11-17" || r.GeneratedAt.IsZero() {
		t.Fatalf("đầu báo cáo: %q %+v %v", r.Status, r.Period, r.GeneratedAt)
	}
	expectAmounts(t, "Placed", r.Placed, Amounts{8, 2_110_000, 150_000})
	expectAmounts(t, "Active", r.Active, Amounts{7, 1_910_000, 150_000})
	expectAmounts(t, "Cancelled", r.Cancelled, Amounts{1, 200_000, 0})
	expectAmounts(t, "Delivered", r.Delivered, Amounts{2, 750_000, 60_000})
	expectAmounts(t, "Returned", r.Returned, Amounts{1, 250_000, 30_000})
	if r.AvgGoodsAmount == nil || *r.AvgGoodsAmount != 272_857 {
		t.Errorf("AvgGoodsAmount = %v, mong 272.857", r.AvgGoodsAmount)
	}
	if r.CustomerReturns != (CustomerReturns{Items: 1, RefundAmount: 150_000}) {
		t.Errorf("CustomerReturns = %+v", r.CustomerReturns)
	}
	if r.Pending != (Pending{Confirm: 1, Ship: 1, CancelRequested: 1}) {
		t.Errorf("Pending = %+v", r.Pending)
	}
	wantCh := []ChannelRow{
		{Channel: "facebook", Placed: Amounts{6, 1_500_000, 120_000}, Active: Amounts{5, 1_300_000, 120_000}},
		{Channel: "web", Placed: Amounts{1, 360_000, 30_000}, Active: Amounts{1, 360_000, 30_000}},
		{Channel: "manual", Placed: Amounts{1, 250_000, 0}, Active: Amounts{1, 250_000, 0}},
	}
	if fmt.Sprint(r.ByChannel) != fmt.Sprint(wantCh) {
		t.Errorf("ByChannel = %+v\nmong %+v", r.ByChannel, wantCh)
	}
	var sum Amounts
	for _, c := range r.ByChannel {
		sum = sum.add(c.Active)
	}
	expectAmounts(t, "tổng Active các kênh", sum, r.Active)
	if r.ByDay == nil || len(r.ByDay) != 0 {
		t.Errorf("kỳ một ngày: ByDay = %#v, mong rỗng không nil", r.ByDay)
	}

	e.checkCells(t, r)

	e.checkScoped(t, sc.P1)
}

// checkScoped: người chỉ có report.sales.read trên P1 thấy số của P1 (bằng orderSet của phạm vi đó); không grant nào
// thì mọi số 0.
func (e setEnv) checkScoped(t *testing.T, page uuid.UUID) {
	t.Helper()
	// Người chỉ có report.sales.read trên P1.
	p1 := DataScope{TenantID: e.tenant, SellerID: e.all.SellerID, PageIDs: []uuid.UUID{page}}
	r1 := mustDashboard(t, e, p1, "2026-11-17", "2026-11-17")
	if r1.Placed.Orders != 4 {
		t.Errorf("P1: Placed.Orders = %d, mong 4", r1.Placed.Orders)
	}
	expectAmounts(t, "P1 Active", r1.Active, Amounts{4, 1_150_000, 120_000})
	if r1.Pending != (Pending{Confirm: 0, Ship: 0, CancelRequested: 1}) {
		t.Errorf("P1: Pending = %+v", r1.Pending)
	}
	for _, m := range []Metric{MetricPlaced, MetricPlacedActive} {
		rows, err := readSet(t.Context(), e.st.App, p1, OrderFilter{Period: mustPeriod(t, "2026-11-17", "2026-11-17"), Basis: BasisPlaced}, m, nil)
		if err != nil {
			t.Fatal(err)
		}
		if len(rows) != 4 {
			t.Errorf("P1 orderSet %s = %d đơn", m, len(rows))
		}
	}
	// Không grant nào: mọi số 0.
	none := mustDashboard(t, e, DataScope{TenantID: e.tenant, SellerID: e.all.SellerID}, "2026-11-17", "2026-11-17")
	if none.Placed != (Amounts{}) || none.Active != (Amounts{}) || none.Delivered != (Amounts{}) || none.Returned != (Amounts{}) ||
		none.CustomerReturns != (CustomerReturns{}) || none.Pending != (Pending{}) || len(none.ByChannel) != 0 || none.AvgGoodsAmount != nil {
		t.Errorf("không phạm vi: %+v", none)
	}
}

// checkCells: mỗi ô của r (kỳ 17/11/2026, phạm vi all) = số đơn của orderSet cùng Metric (cơ sở của ô) = câu đếm độc lập
// trên bảng gốc.
func (e setEnv) checkCells(t *testing.T, r DashboardReport) {
	t.Helper()
	period := mustPeriod(t, "2026-11-17", "2026-11-17")
	pStart, pEnd := period.Start, period.End
	cells := []struct {
		m     Metric
		basis Basis
		got   int64
		indep string
		args  []any
	}{
		{MetricPlaced, BasisPlaced, r.Placed.Orders, indepPlaced, nil},
		{MetricPlacedActive, BasisPlaced, r.Active.Orders, indepPlaced + ` AND o.status <> 'cancelled'`, nil},
		{MetricCancelled, BasisPlaced, r.Cancelled.Orders, indepPlaced + ` AND o.status = 'cancelled'`, nil},
		{MetricDelivered, BasisCompleted, r.Delivered.Orders, indepDone, []any{"delivered"}},
		{MetricReturned, BasisCompleted, r.Returned.Orders, indepDone, []any{"returned"}},
		{MetricCustomerReturned, BasisPlaced, r.CustomerReturns.Items, indepCustomerReturned, nil},
		{MetricPendingConfirm, BasisPlaced, r.Pending.Confirm, `SELECT count(*) FROM ord.orders WHERE seller_id = $1 AND status = 'new' AND $2::timestamptz < $3`, nil},
		{MetricPendingShip, BasisPlaced, r.Pending.Ship, `SELECT count(*) FROM ord.orders WHERE seller_id = $1 AND status = 'confirmed'
			AND current_shipment_id IS NULL AND $2::timestamptz < $3`, nil},
		{MetricCancelRequested, BasisPlaced, r.Pending.CancelRequested, `SELECT count(*) FROM ord.orders WHERE seller_id = $1
			AND status = 'cancel_requested' AND $2::timestamptz < $3`, nil},
	}
	for _, c := range cells {
		rows, err := readSet(t.Context(), e.st.App, e.all, OrderFilter{Period: period, Basis: c.basis}, c.m, nil)
		if err != nil {
			t.Fatal(err)
		}
		if int64(len(rows)) != c.got {
			t.Errorf("ô %s = %d, orderSet có %d đơn", c.m, c.got, len(rows))
		}
		if n := ownerCount(t, e, c.indep, append([]any{e.all.SellerID, pStart, pEnd}, c.args...)...); n != c.got {
			t.Errorf("ô %s = %d, câu độc lập đếm %d", c.m, c.got, n)
		}
	}
}

// Ngày không có đơn: mọi số 0, AvgGoodsAmount nil, ByChannel rỗng không nil.
func TestDashboard_EmptyDay(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	reportseed.NineOrders(e.seed, "2026-11-17")
	r := mustDashboard(t, e, e.all, "2026-11-20", "2026-11-20")
	for name, a := range map[string]Amounts{
		"Placed": r.Placed, "Active": r.Active, "Cancelled": r.Cancelled,
		"Delivered": r.Delivered, "Returned": r.Returned,
	} {
		expectAmounts(t, name, a, Amounts{})
	}
	if r.AvgGoodsAmount != nil || r.CustomerReturns != (CustomerReturns{}) {
		t.Errorf("ngày rỗng: avg %v, trả %+v", r.AvgGoodsAmount, r.CustomerReturns)
	}
	// Số chờ xử lý là số hiện tại, không theo kỳ.
	if r.Pending != (Pending{Confirm: 1, Ship: 1, CancelRequested: 1}) {
		t.Errorf("Pending = %+v", r.Pending)
	}
	if r.ByChannel == nil || len(r.ByChannel) != 0 {
		t.Errorf("ByChannel = %#v", r.ByChannel)
	}
}

// Kỳ 3 ngày: ByDay đủ 3 dòng (ngày không đơn là 0), tổng bằng Active và Delivered; mốc sát biên ngày giờ VN.
func TestDashboard_ByDay(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	reportseed.NineOrders(e.seed, "2026-11-17")
	v := e.seed.Variant(e.seed.Own(), "Áo D", "AOD-1")
	// Lên đơn 23:59:59 ngày 15/11 giờ VN, giao 00:00 ngày 16/11 giờ VN (không trong kỳ 16–18 với lên đơn).
	late := time.Date(2026, 11, 15, 16, 59, 59, 0, time.UTC)
	e.seed.Order(reportseed.OrderSpec{
		Channel: "manual", Items: []reportseed.Item{{Variant: v, Qty: 1, Price: 100_000}}, ShippingFee: 30_000,
		History: []reportseed.Step{{To: "new", At: late}, {To: "confirmed", At: late.Add(time.Second / 2)}, {To: "delivered", At: late.Add(time.Second)}},
		Shipments: []reportseed.ShipmentSpec{{
			CarrierKey: "vtp", Status: "delivered", Fee: reportseed.FakeCarrierFee,
			COD: 130_000, CreatedAt: late.Add(time.Second / 2),
		}},
	})
	r := mustDashboard(t, e, e.all, "2026-11-16", "2026-11-18")
	if len(r.ByDay) != 3 || r.ByDay[0].Day != "2026-11-16" || r.ByDay[1].Day != "2026-11-17" || r.ByDay[2].Day != "2026-11-18" {
		t.Fatalf("ByDay = %+v", r.ByDay)
	}
	expectAmounts(t, "16/11 Active", r.ByDay[0].Active, Amounts{})
	expectAmounts(t, "16/11 Delivered", r.ByDay[0].Delivered, Amounts{1, 100_000, 30_000})
	expectAmounts(t, "17/11 Active", r.ByDay[1].Active, Amounts{7, 1_910_000, 150_000})
	expectAmounts(t, "18/11", r.ByDay[2].Active, Amounts{})
	var act, del Amounts
	for _, d := range r.ByDay {
		act, del = act.add(d.Active), del.add(d.Delivered)
	}
	expectAmounts(t, "tổng Active theo ngày", act, r.Active)
	expectAmounts(t, "tổng Delivered theo ngày", del, r.Delivered)
	expectAmounts(t, "Delivered", r.Delivered, Amounts{3, 850_000, 90_000})
}

// EXPLAIN bằng crm_app (thiết lập của TxReport) của hai câu tổng quan 31 ngày trên 100.000 đơn, phạm vi all: không Seq
// Scan. Phạm vi một Page: nhánh giao thành công của orderSet (Task 227) có thể ra Hash Join + Seq Scan đơn (chi phí sát
// nhau), ghi ở "Việc phát hiện thêm" của Task 229.
func TestDashboard_ExplainNoSeqScan(t *testing.T) {
	t.Parallel()
	e := newBulkEnv(t)
	// EXPLAIN trên kết nối có đúng thiết lập của TxReport (không chạy song song, work_mem 32MB) như lúc chạy thật.
	cfg := e.st.App.Pool.Config()
	for _, set := range TxReport(time.Minute, time.Second).Settings {
		if set.Name != "transaction_read_only" {
			cfg.ConnConfig.RuntimeParams[set.Name] = set.Value
		}
	}
	pool, err := pgxpool.NewWithConfig(t.Context(), cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	report := &db.DB{Pool: pool}
	period := mustPeriod(t, "2026-03-01", "2026-03-31")
	for _, s := range []DataScope{e.all} {
		for name, build := range map[string]func(DataScope, Period, *sqlBuilder) (string, error){
			"ô số": dashboardSQL, "theo ngày": dashboardDaySQL, "theo giờ": dashboardHourSQL, "lợi nhuận": profitSQL,
		} {
			b := &sqlBuilder{}
			q, err := build(s, period, b)
			if err != nil {
				t.Fatal(err)
			}
			nodes, err := testkit.ExplainAsApp(t.Context(), report, e.tenant, q, b.args...)
			if err != nil {
				t.Fatalf("%s: %v", name, err)
			}
			testkit.RequireNoSeqScan(t, nodes)
		}
	}
}

// Kỳ trước (Task 576): kỳ liền trước cùng số ngày, cùng câu và phạm vi. Hôm 18/11 so 17/11 (chín đơn); kỳ 18–19/11 so
// 16–17/11; kỳ 17/11 so 16/11 (rỗng: số 0, trung bình nil).
func TestDashboard_Previous(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	reportseed.NineOrders(e.seed, "2026-11-17")
	for _, c := range []struct {
		from, to, pFrom, pTo string
		placed               Amounts
	}{
		{"2026-11-18", "2026-11-18", "2026-11-17", "2026-11-17", Amounts{8, 2_110_000, 150_000}},
		{"2026-11-18", "2026-11-19", "2026-11-16", "2026-11-17", Amounts{8, 2_110_000, 150_000}},
		{"2026-11-17", "2026-11-17", "2026-11-16", "2026-11-16", Amounts{}},
	} {
		r := mustDashboard(t, e, e.all, c.from, c.to)
		p := r.Previous
		if p == nil || p.Period.FromDay != c.pFrom || p.Period.ToDay != c.pTo || !p.Period.End.Equal(r.Period.Start) ||
			p.Period.Days() != r.Period.Days() {
			t.Fatalf("%s–%s: kỳ trước %+v", c.from, c.to, p)
		}
		expectAmounts(t, c.from+" kỳ trước Placed", p.Placed, c.placed)
		if c.placed.Orders == 0 {
			if p.AvgGoodsAmount != nil || p.Active != (Amounts{}) {
				t.Errorf("kỳ trước rỗng: %+v", p)
			}
			continue
		}
		expectAmounts(t, "kỳ trước Active", p.Active, Amounts{7, 1_910_000, 150_000})
		expectAmounts(t, "kỳ trước Cancelled", p.Cancelled, Amounts{1, 200_000, 0})
		expectAmounts(t, "kỳ trước Delivered", p.Delivered, Amounts{2, 750_000, 60_000})
		expectAmounts(t, "kỳ trước Returned", p.Returned, Amounts{1, 250_000, 30_000})
		if p.AvgGoodsAmount == nil || *p.AvgGoodsAmount != 272_857 {
			t.Errorf("kỳ trước trung bình %v", p.AvgGoodsAmount)
		}
	}
	// Kỳ dài tối đa: kỳ trước vẫn tính được (không đi qua ParsePeriod nên không bị chặn MaxDays).
	if r := mustDashboard(t, e, e.all, "2026-10-01", "2026-10-31"); r.Previous == nil || r.Previous.Period.FromDay != "2026-08-31" ||
		r.Previous.Period.ToDay != "2026-09-30" {
		t.Errorf("kỳ 31 ngày: %+v", r.Previous)
	}
}

// Theo giờ (Task 587): kỳ một ngày có đủ 24 dòng giờ VN 0–23 (giờ không đơn là 0), tổng bằng Active; kỳ trước (hôm qua)
// cũng có 24 dòng, tổng bằng Active của kỳ trước; mốc sát biên giờ (8:59:59 thuộc giờ 8, 23:59:59 thuộc giờ 23 của đúng
// ngày); kỳ nhiều ngày không có ByHour.
func TestDashboard_ByHour(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	sc := reportseed.NineOrders(e.seed, "2026-11-17")
	v := e.seed.Variant(e.seed.Own(), "Áo D", "AOD-1")
	for _, at := range []time.Time{
		time.Date(2026, 11, 18, 1, 59, 59, 0, time.UTC),  // 8:59:59 ngày 18/11 giờ VN
		time.Date(2026, 11, 18, 16, 59, 59, 0, time.UTC), // 23:59:59 ngày 18/11 giờ VN
		time.Date(2026, 11, 18, 17, 0, 0, 0, time.UTC),   // 0:00 ngày 19/11: ngoài kỳ
	} {
		e.seed.Order(reportseed.OrderSpec{
			Channel: "manual", Items: []reportseed.Item{{Variant: v, Qty: 1, Price: 100_000}},
			History: []reportseed.Step{{To: "new", At: at}},
		})
	}
	r := mustDashboard(t, e, e.all, "2026-11-18", "2026-11-18")
	if len(r.ByHour) != 24 || r.Previous == nil || len(r.Previous.ByHour) != 24 {
		t.Fatalf("ByHour %d dòng, kỳ trước %+v", len(r.ByHour), r.Previous)
	}
	sum := func(rows []HourRow) Amounts {
		var a Amounts
		for i, h := range rows {
			if h.Hour != i {
				t.Errorf("dòng %d là giờ %d", i, h.Hour)
			}
			a = a.add(h.Active)
		}
		return a
	}
	expectAmounts(t, "tổng theo giờ", sum(r.ByHour), r.Active)
	expectAmounts(t, "Active 18/11", r.Active, Amounts{2, 200_000, 0})
	expectAmounts(t, "giờ 8", r.ByHour[8].Active, Amounts{1, 100_000, 0})
	expectAmounts(t, "giờ 23", r.ByHour[23].Active, Amounts{1, 100_000, 0})
	expectAmounts(t, "giờ 9", r.ByHour[9].Active, Amounts{})
	// Hôm qua (17/11): chín đơn từ 8:00, mỗi đơn cách 20 phút → giờ 8, 9, 10; tổng = Active của kỳ trước.
	expectAmounts(t, "tổng theo giờ hôm qua", sum(r.Previous.ByHour), r.Previous.Active)
	for h, row := range r.Previous.ByHour {
		if (h < 8 || h > 10) && row.Active != (Amounts{}) {
			t.Errorf("hôm qua giờ %d = %+v", h, row.Active)
		}
	}
	if r.Previous.ByHour[8].Active.Orders == 0 {
		t.Errorf("hôm qua giờ 8 không có đơn: %+v", r.Previous.ByHour)
	}
	// Phạm vi một Page (P1): hôm nay 0 (đơn nhập tay không Page), hôm qua chỉ 4 đơn của P1, tổng theo giờ khớp.
	p1 := DataScope{TenantID: e.tenant, SellerID: e.all.SellerID, PageIDs: []uuid.UUID{sc.P1}}
	if p := mustDashboard(t, e, p1, "2026-11-18", "2026-11-18"); sum(p.ByHour) != (Amounts{}) ||
		sum(p.Previous.ByHour) != (Amounts{4, 1_150_000, 120_000}) {
		t.Errorf("phạm vi P1: hôm nay %+v, hôm qua %+v", sum(p.ByHour), sum(p.Previous.ByHour))
	}
	if m := mustDashboard(t, e, e.all, "2026-11-17", "2026-11-18"); m.ByHour != nil || m.Previous.ByHour != nil {
		t.Errorf("kỳ hai ngày có ByHour: %d, %d", len(m.ByHour), len(m.Previous.ByHour))
	}
}

// Tỷ lệ hoàn 30 ngày (Task 601): cửa sổ 30 ngày kết thúc cuối kỳ đang xem (theo ngày hoàn tất, cùng tập Delivered,
// Returned của ô số) và cửa sổ 30 ngày liền trước. Không đổi theo độ dài kỳ; theo phạm vi; không lẫn người bán khác,
// tenant khác.
func TestDashboard_ReturnRate30(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	sc := reportseed.NineOrders(e.seed, "2026-11-17")
	e.outsiders(t, sc.P1)
	rate := func(s DataScope, from, to string) *ReturnRate30 {
		t.Helper()
		r := mustDashboard(t, e, s, from, to).ReturnRate30
		if r == nil {
			t.Fatalf("%s–%s: thiếu ReturnRate30", from, to)
		}
		return r
	}
	// Kỳ một ngày 18/11: cửa sổ 20/10–18/11 chứa 17/11 (2 thành công, 1 hoàn); 30 ngày trước đó trống.
	r := rate(e.all, "2026-11-18", "2026-11-18")
	if r.Period.FromDay != "2026-10-20" || r.Period.ToDay != "2026-11-18" || r.Delivered != 2 || r.Returned != 1 ||
		r.PreviousDelivered != 0 || r.PreviousReturned != 0 {
		t.Errorf("18/11: %+v", r)
	}
	// Độ dài kỳ không đổi cửa sổ: kỳ 17–18/11 cùng cuối kỳ → cùng số.
	if w := rate(e.all, "2026-11-17", "2026-11-18"); w.Delivered != 2 || w.Returned != 1 || w.Period.ToDay != "2026-11-18" {
		t.Errorf("kỳ hai ngày: %+v", w)
	}
	// Cuối kỳ 20/12: cửa sổ 21/11–20/12 trống, 30 ngày trước (22/10–20/11) có 2 và 1.
	if w := rate(e.all, "2026-12-20", "2026-12-20"); w.Delivered != 0 || w.Returned != 0 || w.PreviousDelivered != 2 ||
		w.PreviousReturned != 1 || w.Period.FromDay != "2026-11-21" {
		t.Errorf("20/12: %+v", w)
	}
	// Mép: cửa sổ 30 ngày kết thúc 16/12 bắt đầu 17/11 (còn tính), kết thúc 17/12 bắt đầu 18/11 (mất).
	if w := rate(e.all, "2026-12-16", "2026-12-16"); w.Delivered != 2 {
		t.Errorf("mép trong: %+v", w)
	}
	if w := rate(e.all, "2026-12-17", "2026-12-17"); w.Delivered != 0 || w.PreviousDelivered != 2 {
		t.Errorf("mép ngoài: %+v", w)
	}
	// Phạm vi: chỉ P1 chỉ đếm đơn của P1 (không vượt số của all); không grant nào → 0 mà vẫn có đối tượng.
	if p := rate(DataScope{TenantID: e.tenant, SellerID: e.all.SellerID, PageIDs: []uuid.UUID{sc.P1}}, "2026-11-18", "2026-11-18"); p.Delivered > 2 || p.Returned > 1 {
		t.Errorf("P1 vượt tổng: %+v", p)
	}
	if n := rate(DataScope{TenantID: e.tenant, SellerID: e.all.SellerID}, "2026-11-18", "2026-11-18"); n.Delivered != 0 || n.Returned != 0 {
		t.Errorf("không phạm vi: %+v", n)
	}
	// Đối chiếu độc lập trên bảng gốc (người bán own, tenant hiện tại): cùng số đơn thành công và hoàn.
	w := mustPeriod(t, "2026-10-20", "2026-11-18")
	for _, c := range []struct {
		status string
		want   int64
	}{{"delivered", r.Delivered}, {"returned", r.Returned}} {
		if n := ownerCount(t, e, indepDone, e.all.SellerID, w.Start, w.End, c.status); n != c.want {
			t.Errorf("%s: API %d, bảng gốc %d", c.status, c.want, n)
		}
	}
}

// So cùng giờ hôm qua (Task 636): kỳ đúng một ngày mà hôm nay (giờ VN) nằm trong kỳ thì kỳ trước chỉ tính tới cùng giờ
// phút; SameHourUntil là mốc đó. 9:00 giờ VN → khớp tổng các giờ 0–8 của ByHour hôm qua (chín đơn hôm qua từ 8:00, mỗi đơn
// cách 20 phút: 8:00, 8:20, 8:40 trước 9:00; đơn đúng 9:00 nằm ngoài, mốc cắt loại trừ). Hôm nay ngoài kỳ, kỳ nhiều ngày:
// không cắt (SameHourUntil nil, số cả kỳ).
func TestDashboard_SameHourPrevious(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	reportseed.NineOrders(e.seed, "2026-11-17")
	at := func(h, m int) time.Time { return time.Date(2026, 11, 18, h, m, 0, 0, VN) }
	run := func(from, to string, now time.Time) DashboardReport {
		r, err := runDashboardAt(t.Context(), e.st.App, e.all, from, to, now)
		if err != nil {
			t.Fatal(err)
		}
		return r
	}
	full := run("2026-11-18", "2026-11-18", at(23, 59))
	sumTo := func(rows []HourRow, hours int) Amounts {
		var a Amounts
		for _, h := range rows[:hours] {
			a = a.add(h.Active)
		}
		return a
	}
	if full.Previous.SameHourUntil == nil || !full.Previous.SameHourUntil.Equal(time.Date(2026, 11, 17, 23, 59, 0, 0, VN)) {
		t.Fatalf("23:59: SameHourUntil %v", full.Previous.SameHourUntil)
	}
	r := run("2026-11-18", "2026-11-18", at(9, 0))
	if r.Previous.SameHourUntil == nil || !r.Previous.SameHourUntil.Equal(time.Date(2026, 11, 17, 9, 0, 0, 0, VN)) {
		t.Fatalf("9:00: SameHourUntil %v", r.Previous.SameHourUntil)
	}
	want := sumTo(full.Previous.ByHour, 9)
	expectAmounts(t, "kỳ trước tới 9:00", r.Previous.Active, want)
	if want.Orders != 3 || r.Previous.Placed.Orders < 3 {
		t.Errorf("tới 9:00 mong 3 đơn chưa hủy: %+v, Placed %+v", want, r.Previous.Placed)
	}
	if r.Previous.Period.FromDay != "2026-11-17" || r.Previous.Period.ToDay != "2026-11-17" || len(r.Previous.ByHour) != 24 {
		t.Errorf("kỳ trước vẫn là cả ngày hôm qua, ByHour đủ 24 giờ: %+v", r.Previous.Period)
	}
	if r.Previous.Active.Orders >= full.Previous.Active.Orders {
		t.Errorf("cắt không làm giảm số đơn: %+v so %+v", r.Previous.Active, full.Previous.Active)
	}
	// Mốc đầu ngày: chưa có giờ nào trôi qua → kỳ trước rỗng.
	if z := run("2026-11-18", "2026-11-18", at(0, 0)); z.Previous.Placed.Orders != 0 || z.Previous.SameHourUntil == nil {
		t.Errorf("0:00: %+v", z.Previous)
	}
	// Ngoài kỳ (hôm sau, hôm trước) và kỳ nhiều ngày: không cắt.
	for _, c := range []struct {
		name, from, to string
		now            time.Time
	}{
		{"hôm nay sau kỳ", "2026-11-18", "2026-11-18", time.Date(2026, 11, 19, 0, 0, 0, 0, VN)},
		{"hôm nay trước kỳ", "2026-11-18", "2026-11-18", time.Date(2026, 11, 17, 23, 0, 0, 0, VN)},
		{"kỳ hai ngày", "2026-11-18", "2026-11-19", at(9, 0)},
	} {
		if x := run(c.from, c.to, c.now); x.Previous.SameHourUntil != nil {
			t.Errorf("%s: SameHourUntil %v", c.name, x.Previous.SameHourUntil)
		}
	}
	if x := run("2026-11-18", "2026-11-18", time.Date(2026, 11, 19, 0, 0, 0, 0, VN)); x.Previous.Active != full.Previous.Active {
		t.Errorf("kỳ đã qua phải so cả ngày: %+v", x.Previous.Active)
	}
}

// Lợi nhuận gộp (yêu cầu 12/12/2026, ca 1–4, 6): tiền hàng sau giảm trừ giá vốn hiện tại của các dòng đơn chưa hủy; dòng
// thiếu giá vốn không vào tổng mà được đếm; đơn hủy không tính; kỳ trước có số riêng; không dòng nào có giá vốn thì
// LinesWithCost = 0 (màn hiện "Chưa có giá vốn", không phải 0 đồng).
func TestDashboard_Profit(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	own := e.seed.Own()
	shirt := e.seed.Variant(own, "Áo thun", "AO-PF")
	skirt := e.seed.Variant(own, "Váy xòe", "VAY-PF")
	noCost := e.seed.Variant(own, "Phụ kiện", "PK-PF")
	e.seed.SetCost(shirt, 180_000)
	e.seed.SetCost(skirt, 320_000)
	day := time.Date(2026, 11, 17, 3, 0, 0, 0, time.UTC) // 10:00 giờ VN
	placed := func(at time.Time, items []reportseed.Item, discount int64, last string) {
		hist := []reportseed.Step{{To: "new", At: at}}
		if last != "new" {
			hist = append(hist, reportseed.Step{To: last, At: at.Add(time.Minute)})
		}
		e.seed.Order(reportseed.OrderSpec{Channel: "manual", Items: items, Discount: discount, History: hist})
	}
	placed(day, []reportseed.Item{{Variant: shirt, Qty: 2, Price: 300_000}}, 0, "confirmed")                                      // 600.000 − 360.000 = 240.000
	placed(day, []reportseed.Item{{Variant: skirt, Qty: 1, Price: 500_000}}, 50_000, "confirmed")                                 // 450.000 − 320.000 = 130.000
	placed(day, []reportseed.Item{{Variant: shirt, Qty: 1, Price: 300_000}, {Variant: noCost, Qty: 1, Price: 200_000}}, 0, "new") // 120.000, một dòng thiếu giá vốn
	placed(day, []reportseed.Item{{Variant: skirt, Qty: 1, Price: 500_000}}, 0, "cancelled")                                      // đơn hủy: không tính
	placed(day.AddDate(0, 0, -1), []reportseed.Item{{Variant: shirt, Qty: 1, Price: 300_000}}, 0, "confirmed")                    // kỳ trước: 120.000

	r := mustDashboard(t, e, e.all, "2026-11-17", "2026-11-17")
	if r.Profit == nil || *r.Profit != (Profit{GrossProfit: 490_000, LinesWithCost: 3, LinesMissingCost: 1}) {
		t.Errorf("Profit = %+v, mong {490.000 3 1}", r.Profit)
	}
	if r.Previous == nil || r.Previous.Profit == nil || *r.Previous.Profit != (Profit{GrossProfit: 120_000, LinesWithCost: 1}) {
		t.Errorf("Previous.Profit = %+v, mong {120.000 1 0}", r.Previous)
	}

	// Ngày chỉ có đơn không giá vốn: không có dòng nào để tính lãi.
	placed(day.AddDate(0, 0, 3), []reportseed.Item{{Variant: noCost, Qty: 1, Price: 200_000}}, 0, "confirmed")
	r = mustDashboard(t, e, e.all, "2026-11-20", "2026-11-20")
	if r.Profit == nil || *r.Profit != (Profit{LinesMissingCost: 1}) {
		t.Errorf("không giá vốn: Profit = %+v, mong {0 0 1}", r.Profit)
	}

	// Ngày không có đơn: mọi số 0, vẫn có Profit (không nil).
	r = mustDashboard(t, e, e.all, "2026-12-01", "2026-12-01")
	if r.Profit == nil || *r.Profit != (Profit{}) {
		t.Errorf("ngày rỗng: Profit = %+v, mong {0 0 0}", r.Profit)
	}

	// Sửa giá vốn thì lợi nhuận đổi theo (đơn không lưu giá vốn lúc bán).
	e.seed.SetCost(shirt, 100_000)
	r = mustDashboard(t, e, e.all, "2026-11-17", "2026-11-17")
	if r.Profit == nil || r.Profit.GrossProfit != 600_000-200_000+130_000+200_000 {
		t.Errorf("sau khi đổi giá vốn: Profit = %+v, mong GrossProfit 730.000", r.Profit)
	}
}

// Lợi nhuận tính bằng Giá vốn bình quân, không bằng Giá nhập (KHO-2): mã có Giá nhập mà chưa có Giá vốn, hay Giá vốn NULL,
// vào số dòng thiếu; Giá vốn 0 đồng là có giá vốn; người thiếu catalog.cost.read không có Profit ở cả hai kỳ.
func TestDashboardProfit_UsesAverageCost(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	own := e.seed.Own()
	avg, typed := e.seed.Variant(own, "Áo có giá vốn", "AO-GV"), e.seed.Variant(own, "Áo chỉ có giá nhập", "AO-GN")
	empty, free := e.seed.Variant(own, "Áo giá vốn trống", "AO-TR"), e.seed.Variant(own, "Áo tặng", "AO-TG")
	e.seed.SetCost(avg, 150_000)
	e.seed.SetCost(empty, 1)
	e.seed.SetCost(free, 0)
	e.st.Exec(t, e.tenant, func(tx pgx.Tx) error {
		if _, err := tx.Exec(t.Context(), "UPDATE inventory.variant_costs SET avg_cost = NULL WHERE variant_id = $1", empty); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err := tx.Exec(t.Context(), "UPDATE catalog.variants SET cost_price = 100000")
		return err //nolint:wrapcheck // test
	})
	at := time.Date(2026, 11, 17, 3, 0, 0, 0, time.UTC)
	e.seed.Order(reportseed.OrderSpec{
		Channel: "manual", Items: []reportseed.Item{
			{Variant: avg, Qty: 2, Price: 300_000},
			{Variant: typed, Qty: 1, Price: 300_000},
			{Variant: empty, Qty: 1, Price: 300_000},
			{Variant: free, Qty: 1, Price: 50_000},
		},
		History: []reportseed.Step{{To: "new", At: at}, {To: "confirmed", At: at.Add(time.Minute)}},
	})
	r := mustDashboard(t, e, e.all, "2026-11-17", "2026-11-17")
	if r.Profit == nil || *r.Profit != (Profit{GrossProfit: 350_000, LinesWithCost: 2, LinesMissingCost: 2}) {
		t.Errorf("Profit = %+v, mong {350.000 2 2}", r.Profit)
	}
	blind := e.all
	blind.CostRead = false
	if r = mustDashboard(t, e, blind, "2026-11-17", "2026-11-17"); r.Profit != nil || r.Previous == nil || r.Previous.Profit != nil {
		t.Errorf("thiếu catalog.cost.read: Profit = %+v, kỳ trước %+v", r.Profit, r.Previous)
	}
}
