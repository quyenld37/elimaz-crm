package reporting

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// runOverview chạy SalesOverview bằng crm_app trong ngữ cảnh tenant của s.
func runOverview(ctx context.Context, d *db.DB, s DataScope, p OverviewParams) (Overview, error) {
	var out Overview
	err := tenancy.WithTenant(ctx, d, s.TenantID, func(tx pgx.Tx) error {
		r, err := SalesOverview(ctx, tx, s, p)
		out = r
		return err
	})
	if err != nil {
		return Overview{}, fmt.Errorf("số theo kênh: %w", err)
	}
	return out, nil
}

func (e setEnv) overview(t *testing.T, s DataScope, from, to string, warehouses ...uuid.UUID) Overview {
	t.Helper()
	r, err := runOverview(t.Context(), e.st.App, s, OverviewParams{Period: mustPeriod(t, from, to), WarehouseIDs: warehouses})
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func expectTrio(t *testing.T, name string, got, want OverviewTrio) {
	t.Helper()
	if got != want {
		t.Errorf("%s = %+v, mong %+v", name, got, want)
	}
}

// novAt là mốc giờ Việt Nam của một ngày tháng 11/2026.
func novAt(day, hour, minute, sec int) time.Time {
	return time.Date(2026, 11, day, hour, minute, sec, 0, VN).UTC()
}

// stepsAt dựng lịch sử qua các trạng thái to, bước đầu lúc at, mỗi bước cách một phút.
func stepsAt(at time.Time, to ...string) []reportseed.Step {
	out := make([]reportseed.Step, len(to))
	for i, st := range to {
		out[i] = reportseed.Step{To: st, At: at.Add(time.Duration(i) * time.Minute)}
	}
	return out
}

// fiveStatuses dựng 5 đơn 100.000đ tạo 10:00 ngày 17/11 giờ VN: Mới, Thành công, Đã hủy, Đã hoàn, Chờ xác nhận.
func (e setEnv) fiveStatuses(t *testing.T) (variant uuid.UUID) {
	t.Helper()
	v := e.seed.Variant(e.seed.Own(), "Áo A", "AOA-S")
	at := novAt(17, 10, 0, 0)
	var last uuid.UUID
	for _, h := range [][]string{
		{"new"},
		{"new", "confirmed", "delivered"},
		{"new", "cancelled"},
		{"new", "confirmed", "returned"},
		{"new"},
	} {
		last = e.seed.Order(reportseed.OrderSpec{
			Channel: "manual", Items: []reportseed.Item{{Variant: v, Qty: 1, Price: 100_000}}, History: stepsAt(at, h...),
		})
	}
	e.st.ExecSQL(t, e.tenant, "UPDATE ord.orders SET pending_reason = 'awaiting_customer' WHERE id = $1", last)
	return v
}

// Doanh thu tính mọi trạng thái, kể cả hủy và hoàn (như Nhanh); tiền sau giảm giá, không gồm phí ship; đơn nhiều dòng
// không bị nhân tiền, Items là tổng số lượng.
func TestOverview_CountsCancelled(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	v := e.fiveStatuses(t)
	r := e.overview(t, e.all, "2026-11-17", "2026-11-17")
	expectTrio(t, "Tổng", r.Total.Now, OverviewTrio{Revenue: 500_000, Orders: 5, Items: 5})

	v2 := e.seed.Variant(e.seed.Own(), "Áo A", "AOA-M")
	e.seed.Order(reportseed.OrderSpec{
		Channel: "web", ShippingFee: 30_000, Discount: 40_000, History: stepsAt(novAt(18, 9, 0, 0), "new"),
		Items: []reportseed.Item{{Variant: v, Qty: 2, Price: 100_000}, {Variant: v2, Qty: 3, Price: 50_000}},
	})
	r = e.overview(t, e.all, "2026-11-18", "2026-11-18")
	expectTrio(t, "hai dòng hàng, giảm 40.000, ship 30.000", r.Total.Now, OverviewTrio{Revenue: 310_000, Orders: 1, Items: 5})
	expectTrio(t, "kỳ trước", r.Total.Previous, OverviewTrio{Revenue: 500_000, Orders: 5, Items: 5})
}

// Đơn kênh store, zalo ghi được vào ord.orders (CHECK đã nới) và vào đúng dòng của kênh.
func TestOverview_StoreChannelOrder(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	sale := reportseed.OrderSpec{Channel: "store", History: stepsAt(novAt(17, 9, 0, 0), "new")}
	sale.Items = []reportseed.Item{{Variant: e.seed.Variant(e.seed.Own(), "Áo quầy", "AOQ-S"), Qty: 1, Price: 100_000}}
	e.seed.Order(sale)
	sale.Channel = "zalo"
	e.seed.Order(sale)
	r := e.overview(t, e.all, "2026-11-17", "2026-11-17")
	for _, channel := range []string{"store", "zalo"} {
		want := OverviewChannel{Channel: channel, Now: OverviewTrio{100_000, 1, 1}}
		if !slices.Contains(r.Channels, want) {
			t.Errorf("Channels = %+v, mong có %+v", r.Channels, want)
		}
	}
}

// Chỉ đơn giao hàng (order_type ship) chưa xóa.
func TestOverview_OnlyShipOrders(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	v := e.fiveStatuses(t)
	add := func(set string, to ...string) {
		id := e.seed.Order(reportseed.OrderSpec{
			Channel: "manual", Items: []reportseed.Item{{Variant: v, Qty: 1, Price: 100_000}},
			History: stepsAt(novAt(17, 11, 0, 0), to...),
		})
		e.st.ExecSQL(t, e.tenant, "UPDATE ord.orders SET "+set+" WHERE id = $1", id)
	}
	add("order_type = 'exchange'", "new")
	add("order_type = 'customer_return', cod_amount = 0", "new")
	add("deleted_at = now()", "new", "cancelled")
	r := e.overview(t, e.all, "2026-11-17", "2026-11-17")
	expectTrio(t, "Tổng", r.Total.Now, OverviewTrio{Revenue: 500_000, Orders: 5, Items: 5})
}

// Ngày theo giờ Việt Nam: 23:30 ngày 24 và 00:10 ngày 25 (đều là ngày 24 theo UTC) mỗi ngày một đơn.
func TestOverview_VietnamDay(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	v := e.seed.Variant(e.seed.Own(), "Áo A", "AOA-S")
	for _, at := range []time.Time{novAt(24, 23, 30, 0), novAt(25, 0, 10, 0)} {
		e.seed.Order(reportseed.OrderSpec{
			Channel: "manual", Items: []reportseed.Item{{Variant: v, Qty: 1, Price: 100_000}}, History: stepsAt(at, "new"),
		})
	}
	r := e.overview(t, e.all, "2026-11-24", "2026-11-25")
	want := []OverviewDay{
		{Date: "2026-11-24", Channel: "manual", Revenue: 100_000, Orders: 1},
		{Date: "2026-11-25", Channel: "manual", Revenue: 100_000, Orders: 1},
	}
	if !slices.Equal(r.Days, want) {
		t.Errorf("Days = %+v, mong %+v", r.Days, want)
	}
	one := e.overview(t, e.all, "2026-11-25", "2026-11-25")
	expectTrio(t, "25/11", one.Total.Now, OverviewTrio{100_000, 1, 1})
	expectTrio(t, "24/11", one.Total.Previous, OverviewTrio{100_000, 1, 1})
}

// Kỳ 7 ngày 10–16/11, kỳ trước 03–09/11: đơn đúng biên hai đầu nằm đúng kỳ; tập rỗng ra 0, đủ năm kênh, không unknown.
func TestOverview_Previous(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	v := e.seed.Variant(e.seed.Own(), "Áo A", "AOA-S")
	for _, o := range []struct {
		at    time.Time
		price int64
	}{
		{novAt(2, 23, 59, 59), 1}, // trước kỳ trước
		{novAt(3, 0, 0, 0), 10},
		{novAt(9, 23, 59, 59), 100},
		{novAt(10, 0, 0, 0), 1_000},
		{novAt(16, 23, 59, 59), 10_000},
		{novAt(17, 0, 0, 0), 100_000}, // sau kỳ
	} {
		e.seed.Order(reportseed.OrderSpec{
			Channel: "web", Items: []reportseed.Item{{Variant: v, Qty: 1, Price: o.price}}, History: stepsAt(o.at, "new"),
		})
	}
	r := e.overview(t, e.all, "2026-11-10", "2026-11-16")
	expectTrio(t, "kỳ này", r.Total.Now, OverviewTrio{11_000, 2, 2})
	expectTrio(t, "kỳ trước", r.Total.Previous, OverviewTrio{110, 2, 2})
	if len(r.Channels) != 5 || r.Channels[2] != (OverviewChannel{Channel: "web", Now: r.Total.Now, Previous: r.Total.Previous}) {
		t.Errorf("Channels = %+v", r.Channels)
	}
	empty := e.overview(t, e.all, "2026-08-01", "2026-08-07")
	if want := foldOverview(mustPeriod(t, "2026-08-01", "2026-08-07"), nil); fmt.Sprint(empty) != fmt.Sprint(want) || empty.Days == nil {
		t.Errorf("rỗng = %+v, mong %+v", empty, want)
	}
}

// Thuộc tính: với dữ liệu, kỳ và phạm vi Page ngẫu nhiên, tổng các ngày = tổng các kênh = Tổng, và Tổng của hai kỳ bằng
// cách đếm độc lập bằng Go trên dữ liệu đã sinh (mọi trạng thái, kể cả nháp; bỏ đơn đổi hàng).
func TestOverview_DaysSumToTotal(t *testing.T) {
	t.Parallel()
	checkPropWorlds(t, func(rt *rapid.T, e setEnv, w propWorld) {
		orders := make([]*propOrder, 0, 12)
		for i := range rapid.IntRange(0, 12).Draw(rt, "orders") {
			o := w.order(rt, i)
			if rapid.IntRange(0, 5).Draw(rt, fmt.Sprintf("exchange%d", i)) == 0 {
				e.st.ExecSQL(t, w.tenant, "UPDATE ord.orders SET order_type = 'exchange' WHERE id = $1", o.id)
				continue
			}
			orders = append(orders, o)
		}
		seeCost, cost := rapid.Bool().Draw(rt, "seeCost"), int64(-1) // -1: chưa có giá vốn
		if rapid.Bool().Draw(rt, "hasCost") {
			cost = int64(rapid.IntRange(0, 9).Draw(rt, "cost")) * 30_000
			w.seed.SetCost(w.variant, cost)
		}
		s, f, _ := w.query(rt)
		r, err := runOverview(t.Context(), e.st.App, s, OverviewParams{Period: f.Period, SeeCost: seeCost})
		if err != nil {
			rt.Fatal(err)
		}
		channels := sumChannels(r.Channels)
		if channels != r.Total {
			rt.Fatalf("tổng các kênh %+v ≠ Tổng %+v", channels, r.Total)
		}
		var days OverviewTrio
		for _, d := range r.Days {
			days = days.add(OverviewTrio{Revenue: d.Revenue, Orders: d.Orders})
		}
		if days.Revenue != r.Total.Now.Revenue || days.Orders != r.Total.Now.Orders {
			rt.Fatalf("tổng các ngày %+v ≠ Tổng %+v", days, r.Total.Now)
		}
		want := OverviewChannel{Now: modelTrio(orders, s, f.Period), Previous: modelTrio(orders, s, PreviousPeriod(f.Period))}
		if seeCost {
			want.NowCost, want.PreviousCost = modelCost(want.Now, cost), modelCost(want.Previous, cost)
		}
		if r.Total != want {
			rt.Fatalf("Tổng %+v ≠ mô hình %+v", r.Total, want)
		}
	})
}

func sumChannels(rows []OverviewChannel) OverviewChannel {
	var out OverviewChannel
	for _, c := range rows {
		out.Now, out.Previous = out.Now.add(c.Now), out.Previous.add(c.Previous)
		out.NowCost, out.PreviousCost = out.NowCost.add(c.NowCost), out.PreviousCost.add(c.PreviousCost)
	}
	return out
}

// modelTrio đếm bằng Go các đơn tạo trong p mà phạm vi s thấy.
func modelTrio(orders []*propOrder, s DataScope, p Period) OverviewTrio {
	var out OverviewTrio
	for _, o := range orders {
		at := o.spec.History[0].At
		if at.Before(p.Start) || !at.Before(p.End) || (!s.AllPages && !slices.Contains(s.PageIDs, o.spec.Page)) {
			continue
		}
		out = out.add(OverviewTrio{Revenue: o.goods, Orders: 1, Items: int64(o.spec.Items[0].Qty)})
	}
	return out
}

// modelCost là giá vốn của các đơn trong t khi mọi đơn có đúng một dòng của cùng một biến thể giá vốn cost (âm: chưa có).
func modelCost(t OverviewTrio, cost int64) OverviewCost {
	if cost < 0 {
		return OverviewCost{Missing: t.Orders}
	}
	return OverviewCost{Total: t.Items * cost, Lines: t.Orders}
}

// Giá vốn lấy số hiện tại của biến thể × số lượng, tính cả đơn Mới chưa xuất kho và đơn hủy; dòng chưa có giá vốn chỉ
// được đếm; đơn nhiều dòng không bị nhân tiền; không được xem giá vốn thì mọi số giá vốn bằng 0.
func TestOverview_Cost(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	a, b := e.seed.Variant(e.seed.Own(), "Áo A", "AOA-S"), e.seed.Variant(e.seed.Own(), "Áo A", "AOA-M")
	none := e.seed.Variant(e.seed.Own(), "Áo A", "AOA-L")
	e.seed.SetCost(a, 110_000)
	e.seed.SetCost(b, 0)
	add := func(day int, channel string, discount int64, last string, items ...reportseed.Item) {
		steps := []string{"new"}
		if last != "new" {
			steps = append(steps, last)
		}
		e.seed.Order(reportseed.OrderSpec{Channel: channel, ShippingFee: 30_000, Discount: discount, Items: items, History: stepsAt(novAt(day, 10, 0, 0), steps...)})
	}
	add(17, "web", 13_770, "new", reportseed.Item{Variant: a, Qty: 1, Price: 300_000})
	add(17, "manual", 0, "cancelled", reportseed.Item{Variant: a, Qty: 2, Price: 100_000},
		reportseed.Item{Variant: b, Qty: 3, Price: 50_000}, reportseed.Item{Variant: none, Qty: 4, Price: 10_000})
	add(16, "manual", 0, "new", reportseed.Item{Variant: none, Qty: 1, Price: 10_000})
	e.outsiders(t, e.seed.Page("P1"))

	p := OverviewParams{Period: mustPeriod(t, "2026-11-17", "2026-11-17"), SeeCost: true}
	r, err := runOverview(t.Context(), e.st.App, e.all, p)
	if err != nil {
		t.Fatal(err)
	}
	expectTrio(t, "Tổng", r.Total.Now, OverviewTrio{Revenue: 676_230, Orders: 2, Items: 10})
	for _, c := range []struct {
		name      string
		got, want OverviewCost
	}{
		{"web", r.Channels[1].NowCost, OverviewCost{Total: 110_000, Lines: 1}},
		{"manual", r.Channels[2].NowCost, OverviewCost{Total: 220_000, Lines: 2, Missing: 1}},
		{"facebook không đơn", r.Channels[0].NowCost, OverviewCost{}},
		{"Tổng", r.Total.NowCost, OverviewCost{Total: 330_000, Lines: 3, Missing: 1}},
		{"kỳ trước", r.Total.PreviousCost, OverviewCost{Missing: 1}},
	} {
		if c.got != c.want {
			t.Errorf("%s: giá vốn %+v, mong %+v", c.name, c.got, c.want)
		}
	}

	hidden := e.overview(t, e.all, "2026-11-17", "2026-11-17")
	expectTrio(t, "không xem giá vốn", hidden.Total.Now, r.Total.Now)
	if hidden.Total.NowCost != (OverviewCost{}) || hidden.Total.PreviousCost != (OverviewCost{}) {
		t.Errorf("không được xem giá vốn mà vẫn có số: %+v", hidden.Total)
	}
}

// pageScopes trả phạm vi của người chỉ có Page page, và của người không có Page nào.
func (e setEnv) pageScopes(page uuid.UUID) (onPage, none DataScope) {
	none = DataScope{TenantID: e.tenant, SellerID: e.all.SellerID}
	onPage = none
	onPage.PageIDs = []uuid.UUID{page}
	return onPage, none
}

// Phạm vi: người chỉ có một Page chỉ thấy đơn của Page đó (đơn không Page bị loại); không grant thì 0; lọc kho chỉ thu
// hẹp, không mở thêm Page; người bán khác, tenant khác không lọt vào.
func TestOverview_Scope(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	v := e.seed.Variant(e.seed.Own(), "Áo A", "AOA-S")
	p1, p2 := e.seed.Page("P1"), e.seed.Page("P2")
	add := func(channel string, page uuid.UUID, price int64) uuid.UUID {
		return e.seed.Order(reportseed.OrderSpec{
			Channel: channel, Page: page, Items: []reportseed.Item{{Variant: v, Qty: 1, Price: price}},
			History: stepsAt(novAt(17, 10, 0, 0), "new"),
		})
	}
	add("facebook", p1, 1_000)
	inW2 := add("facebook", p2, 10_000)
	add("manual", uuid.Nil, 100_000)
	w2 := e.seed.Warehouse("Kho hai")
	e.st.ExecSQL(t, e.tenant, "UPDATE ord.orders SET warehouse_id = $2 WHERE id = $1", inW2, w2)
	var w1 uuid.UUID
	e.st.Exec(t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), "SELECT id FROM inventory.warehouses WHERE id <> $1", w2).Scan(&w1)
	})
	e.outsiders(t, p1)

	onP1, none := e.pageScopes(p1)
	for _, c := range []struct {
		name       string
		s          DataScope
		warehouses []uuid.UUID
		want       OverviewTrio
	}{
		{"mọi Page, mọi kho", e.all, nil, OverviewTrio{111_000, 3, 3}},
		{"một Page", onP1, nil, OverviewTrio{1_000, 1, 1}},
		{"không grant", none, nil, OverviewTrio{}},
		{"kho hai", e.all, []uuid.UUID{w2}, OverviewTrio{10_000, 1, 1}},
		{"kho một", e.all, []uuid.UUID{w1}, OverviewTrio{101_000, 2, 2}},
		{"hai kho", e.all, []uuid.UUID{w1, w2}, OverviewTrio{111_000, 3, 3}},
		{"kho lạ", e.all, []uuid.UUID{uuid.New()}, OverviewTrio{}},
		{"một Page, kho chỉ có đơn Page khác", onP1, []uuid.UUID{w2}, OverviewTrio{}},
		{"một Page, hai kho", onP1, []uuid.UUID{w1, w2}, OverviewTrio{1_000, 1, 1}},
		{"không grant, có lọc kho", none, []uuid.UUID{w1, w2}, OverviewTrio{}},
	} {
		expectTrio(t, c.name, e.overview(t, c.s, "2026-11-17", "2026-11-17", c.warehouses...).Total.Now, c.want)
	}
}

// Thiếu người bán hay thiếu kỳ → ErrBadParams, trước khi có câu nào.
func TestOverview_BadParams(t *testing.T) {
	t.Parallel()
	ok := DataScope{TenantID: uuid.New(), SellerID: uuid.New(), AllPages: true}
	for name, err := range map[string]error{
		"thiếu người bán": errOf(SalesOverview(t.Context(), nil, DataScope{AllPages: true}, OverviewParams{Period: mustPeriod(t, "2026-11-17", "2026-11-17")})),
		"thiếu kỳ":        errOf(SalesOverview(t.Context(), nil, ok, OverviewParams{})),
	} {
		if !errors.Is(err, ErrBadParams) {
			t.Errorf("%s: lỗi %v, mong ErrBadParams", name, err)
		}
	}
}

func errOf(_ Overview, err error) error { return err }

// EXPLAIN bằng crm_app (thiết lập của TxReport) của kỳ 31 ngày cộng kỳ trước trên 100.000 đơn, ba phạm vi: không Seq
// Scan (đơn theo orders_seller_created, dòng hàng theo order_items_position_key), kể cả khi nối giá vốn.
func TestOverview_ExplainNoSeqScan(t *testing.T) {
	t.Parallel()
	e := newBulkEnv(t)
	report := reportDB(t, e)
	period := mustPeriod(t, "2026-03-01", "2026-03-31")
	onePage := DataScope{TenantID: e.tenant, SellerID: e.all.SellerID, PageIDs: e.seed.Pages()[:1]}
	for _, c := range []struct {
		name string
		s    DataScope
		p    OverviewParams
	}{
		{"mọi Page", e.all, OverviewParams{Period: period}},
		{"kèm giá vốn", e.all, OverviewParams{Period: period, SeeCost: true}},
		{"một Page", onePage, OverviewParams{Period: period}},
		{"lọc kho", e.all, OverviewParams{Period: period, WarehouseIDs: []uuid.UUID{uuid.New()}}},
	} {
		b := &sqlBuilder{}
		q, err := overviewSQL(c.s, c.p, b)
		explainNoSeqScanOn(t, report, e.tenant, c.name, q, err, b.args)
	}
}
