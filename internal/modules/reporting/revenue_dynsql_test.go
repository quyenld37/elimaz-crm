package reporting

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit/reportseed"
)

// runRevenue chạy SalesRevenue bằng crm_app trong ngữ cảnh tenant của s.
func runRevenue(ctx context.Context, d *db.DB, s DataScope, p RevenueParams) (RevenueReport, error) {
	var out RevenueReport
	err := tenancy.WithTenant(ctx, d, s.TenantID, func(tx pgx.Tx) error {
		r, err := SalesRevenue(ctx, tx, s, p)
		out = r
		return err
	})
	if err != nil {
		return RevenueReport{}, fmt.Errorf("doanh thu: %w", err)
	}
	return out, nil
}

func (r RevenueRow) text() string {
	more := ""
	if r.ReturnFee != 0 {
		more = fmt.Sprintf(", phí %d", r.ReturnFee)
	}
	if r.Points != 0 {
		more += fmt.Sprintf(", điểm %d", r.Points)
	}
	return fmt.Sprintf("%s: đặt %d, giao %d, giảm %d, thu %d, vốn %d, lãi %d, thiếu %d%s", r.Key, r.Placed, r.Delivered, r.Discount,
		r.Revenue, r.Cost, r.Profit, r.MissingCost, more)
}

// wantRevenue so các dòng (mới nhất trước) rồi dòng Tổng của báo cáo.
func (e setEnv) wantRevenue(t *testing.T, name string, s DataScope, p RevenueParams, want ...string) {
	t.Helper()
	r, err := runRevenue(t.Context(), e.st.App, s, p)
	if err != nil {
		t.Fatalf("%s: %v", name, err)
	}
	got := make([]string, 0, len(r.Rows)+1)
	for _, row := range append(r.Rows, r.Total) {
		got = append(got, row.text())
	}
	if g, w := strings.Join(got, "\n"), strings.Join(want, "\n"); g != w {
		t.Errorf("%s:\n%s\nmong:\n%s", name, g, w)
	}
}

func byDay(t *testing.T, from, to string) RevenueParams {
	t.Helper()
	return RevenueParams{Period: mustPeriod(t, from, to), GroupBy: RowByDay}
}

func byMonth(t *testing.T, from, to string) RevenueParams {
	t.Helper()
	return RevenueParams{Period: mustPeriod(t, from, to), GroupBy: RowByMonth}
}

// zeroTotal là dòng Tổng của kỳ không có gì.
const zeroTotal = "total: đặt 0, giao 0, giảm 0, thu 0, vốn 0, lãi 0, thiếu 0"

// received là phiếu khách trả đã nhập kho lúc at: qty cái của dòng đầu, hoàn refund đồng.
func received(at time.Time, qty int, refund int64) reportseed.ReturnSpec {
	return reportseed.ReturnSpec{
		Kind: "customer_return", Status: "restocked", CreatedAt: at, ReceivedAt: &at,
		Lines: []reportseed.ReturnLine{{Qty: qty, Sellable: qty, Refund: refund}},
	}
}

// undelivered là phiếu giao một phần: qty cái của dòng đầu khách không nhận, tiền hoàn 0.
func undelivered(at time.Time, qty int) reportseed.ReturnSpec {
	return reportseed.ReturnSpec{
		Kind: "partial_delivery", Status: "requested", CreatedAt: at, Lines: []reportseed.ReturnLine{{Qty: qty}},
	}
}

// one dựng đơn một dòng hàng, tạo lúc at rồi qua các trạng thái, mỗi bước một phút.
func (e setEnv) one(t *testing.T, sku string, qty int, price, discount int64, history []reportseed.Step, returns ...reportseed.ReturnSpec) uuid.UUID {
	t.Helper()
	return e.seed.Order(reportseed.OrderSpec{
		Items:    []reportseed.Item{{Variant: e.seed.Variant(e.seed.Own(), "Áo "+sku, sku), Qty: qty, Price: price}},
		Discount: discount, History: history, Returns: returns,
	})
}

// Số viết tay của plan: A giao 2 × 300.000 giảm 60.000, giá vốn 150.000; B giao 1 × 200.000, giá vốn 80.000; khách trả 1 món
// của A, phí trả hàng 20.000. Lợi nhuận 470.000 − 230.000 + 20.000 = 260.000. Đơn đặt đã trừ giảm giá: 540.000 + 200.000.
func TestRevenue_Worked(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	done := stepsAt(novAt(17, 9, 0, 0), "new", "confirmed", "delivered")
	back := received(novAt(18, 9, 0, 0), 1, 270_000)
	back.Fee = 20_000
	a := e.one(t, "A", 2, 300_000, 60_000, done, back)
	b := e.one(t, "B", 1, 200_000, 0, done)
	e.issue(t, a, issue{pos: 1, qty: 2, cost: new(int64(150_000))})
	e.issue(t, b, issue{pos: 1, qty: 1, cost: new(int64(80_000))})
	e.wantRevenue(t, "số viết tay", e.all, byDay(t, "2026-11-17", "2026-11-18"),
		"2026-11-18: đặt -270000, giao -300000, giảm -30000, thu -270000, vốn -150000, lãi -100000, thiếu 0, phí 20000",
		"2026-11-17: đặt 740000, giao 800000, giảm 60000, thu 740000, vốn 380000, lãi 360000, thiếu 0",
		"total: đặt 470000, giao 500000, giảm 30000, thu 470000, vốn 230000, lãi 260000, thiếu 0, phí 20000")
}

// Đơn đặt (đã trừ giảm giá): đủ mọi trạng thái còn sống, kể cả chờ hàng; không đơn thất bại, hủy, đang hoàn, đã hoàn, đã xóa; đơn chưa giao không có số
// ở cột nào khác.
func TestRevenue_Placed(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	at := novAt(17, 9, 0, 0)
	e.one(t, "MOI", 1, 1, 0, stepsAt(at, "new"))
	e.one(t, "XAC", 1, 10, 0, stepsAt(at, "new", "confirmed"))
	wait := e.one(t, "HET", 1, 100, 50, stepsAt(at, "new"))
	e.st.ExecSQL(t, e.tenant, "UPDATE ord.orders SET pending_reason = 'out_of_stock' WHERE id = $1", wait)
	e.one(t, "HUY", 1, 1_000, 0, stepsAt(at, "new", "cancelled"))
	noStock := e.one(t, "HUYHET", 1, 10_000, 0, stepsAt(at, "new", "cancelled"))
	e.st.ExecSQL(t, e.tenant, "UPDATE ord.orders SET cancel_reason = 'out_of_stock' WHERE id = $1", noStock)
	e.one(t, "HOAN", 1, 100_000, 0, stepsAt(at, "new", "confirmed", "returned"))
	e.seed.Order(reportseed.OrderSpec{
		Items:     []reportseed.Item{{Variant: e.seed.Variant(e.seed.Own(), "Áo", "DANGHOAN"), Qty: 1, Price: 1_000_000}},
		History:   stepsAt(at, "new", "confirmed"),
		Shipments: []reportseed.ShipmentSpec{{CarrierKey: "vtp", Status: "returning", CreatedAt: at}},
	})
	e.seed.Order(reportseed.OrderSpec{
		Items:     []reportseed.Item{{Variant: e.seed.Variant(e.seed.Own(), "Áo", "THATBAI"), Qty: 1, Price: 100_000_000}},
		History:   stepsAt(at, "new", "confirmed"),
		Shipments: []reportseed.ShipmentSpec{{CarrierKey: "vtp", Status: "delivery_failed", CreatedAt: at}},
	})
	// Chỉ đơn hủy mới xóa được. Đơn này có phần đã giao, nên chỉ điều kiện deleted_at loại được nó khỏi cột giao.
	gone := e.one(t, "XOA", 2, 10_000_000, 0, stepsAt(at, "new", "confirmed", "delivered", "confirmed", "cancelled"))
	e.issue(t, gone, issue{pos: 1, partQty: 1})
	e.st.ExecSQL(t, e.tenant, "UPDATE ord.orders SET deleted_at = now() WHERE id = $1", gone)
	e.wantRevenue(t, "đơn đặt", e.all, byDay(t, "2026-11-17", "2026-11-17"),
		"2026-11-17: đặt 61, giao 0, giảm 0, thu 0, vốn 0, lãi 0, thiếu 0",
		"total: đặt 61, giao 0, giảm 0, thu 0, vốn 0, lãi 0, thiếu 0")
}

// Đơn đặt trừ hàng trả theo ngày tạo phiếu, kể cả khi kho chưa nhận; Đơn thành công theo ngày kho nhận (đối số trên Nhanh 28/12/2026).
func TestRevenue_PlacedReturnDay(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	late := received(novAt(20, 9, 0, 0), 1, 90_000)
	late.CreatedAt = novAt(18, 9, 0, 0)
	open := received(novAt(19, 9, 0, 0), 1, 90_000)
	open.Status, open.ReceivedAt = "requested", nil
	e.one(t, "A", 3, 100_000, 30_000, stepsAt(novAt(17, 9, 0, 0), "new", "confirmed", "delivered"), late, open)
	e.wantRevenue(t, "ngày tạo phiếu", e.all, byDay(t, "2026-11-17", "2026-11-20"),
		"2026-11-20: đặt 0, giao -100000, giảm -10000, thu -90000, vốn 0, lãi 0, thiếu 1",
		"2026-11-19: đặt -90000, giao 0, giảm 0, thu 0, vốn 0, lãi 0, thiếu 0",
		"2026-11-18: đặt -90000, giao 0, giảm 0, thu 0, vốn 0, lãi 0, thiếu 0",
		"2026-11-17: đặt 270000, giao 300000, giảm 30000, thu 270000, vốn 0, lãi 0, thiếu 1",
		"total: đặt 90000, giao 200000, giảm 20000, thu 180000, vốn 0, lãi 0, thiếu 2")
	e.wantRevenue(t, "theo tháng", e.all, byMonth(t, "2026-11-01", "2026-11-30"),
		"2026-11: đặt 90000, giao 200000, giảm 20000, thu 180000, vốn 0, lãi 0, thiếu 2",
		"total: đặt 90000, giao 200000, giảm 20000, thu 180000, vốn 0, lãi 0, thiếu 2")
}

// withPoints dựng đơn đã giao ngày 17 của các dòng items, giảm discount đồng, tiêu điểm points đồng.
func (e setEnv) withPoints(discount, points int64, items []reportseed.Item, returns ...reportseed.ReturnSpec) uuid.UUID {
	return e.seed.Order(reportseed.OrderSpec{
		Items: items, Discount: discount, Points: points, Returns: returns,
		History: stepsAt(novAt(17, 9, 0, 0), "new", "confirmed", "delivered"),
	})
}

// Tiêu điểm là cột riêng, không nằm trong Chiết khấu: đơn 500.000 giảm 50.000, tiêu điểm 30.000, thu 420.000.
func TestRevenue_PointsSplit(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	e.withPoints(50_000, 30_000, []reportseed.Item{{Variant: e.seed.Variant(e.seed.Own(), "Áo A", "A"), Qty: 2, Price: 250_000}})
	const row = "đặt 420000, giao 500000, giảm 50000, thu 420000, vốn 0, lãi 0, thiếu 1, điểm 30000"
	e.wantRevenue(t, "tiêu điểm", e.all, byDay(t, "2026-11-17", "2026-11-17"), "2026-11-17: "+row, "total: "+row)
}

// Khách trả hàng thì phần điểm của món trả cũng trừ ở ngày kho nhận, theo tiền hàng trả trên tiền hàng của đơn: 3 món 100.000
// giảm 10.000, điểm 20.000, còn 270.000. Mỗi món hoàn 90.000, điểm floor(20.000 × 90.000 / 270.000) = 6.666, 6.667, 6.667; trả
// hết thì mọi cột về đúng 0.
func TestRevenue_PointsAfterReturn(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	e.withPoints(10_000, 20_000, []reportseed.Item{{Variant: e.seed.Variant(e.seed.Own(), "Áo A", "A"), Qty: 3, Price: 100_000}},
		received(novAt(18, 9, 0, 0), 1, 90_000), received(novAt(19, 9, 0, 0), 1, 90_000), received(novAt(20, 9, 0, 0), 1, 90_000))
	e.wantRevenue(t, "trả từng món", e.all, byDay(t, "2026-11-17", "2026-11-20"),
		"2026-11-20: đặt -90000, giao -100000, giảm -3333, thu -90000, vốn 0, lãi 0, thiếu 1, điểm -6667",
		"2026-11-19: đặt -90000, giao -100000, giảm -3333, thu -90000, vốn 0, lãi 0, thiếu 1, điểm -6667",
		"2026-11-18: đặt -90000, giao -100000, giảm -3334, thu -90000, vốn 0, lãi 0, thiếu 1, điểm -6666",
		"2026-11-17: đặt 270000, giao 300000, giảm 10000, thu 270000, vốn 0, lãi 0, thiếu 1, điểm 20000",
		"total: đặt 0, giao 0, giảm 0, thu 0, vốn 0, lãi 0, thiếu 4")
}

// Phiếu hai dòng hàng chia điểm một lần theo tiền của cả phiếu, không theo từng dòng. Giao một phần: khách không nhận 1 trong 3
// món 100.000 thì phần điểm của món đó không vào cột nào.
func TestRevenue_PointsPartial(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	back := received(novAt(18, 9, 0, 0), 1, 90_000)
	back.Lines = append(back.Lines, reportseed.ReturnLine{Item: 1, Qty: 1, Sellable: 1, Refund: 270_000})
	e.withPoints(0, 40_000, []reportseed.Item{
		{Variant: e.seed.Variant(e.seed.Own(), "Áo A", "A"), Qty: 1, Price: 100_000},
		{Variant: e.seed.Variant(e.seed.Own(), "Áo B", "B"), Qty: 1, Price: 300_000},
	}, back)
	e.wantRevenue(t, "trả cả hai dòng", e.all, byDay(t, "2026-11-18", "2026-11-18"),
		"2026-11-18: đặt -360000, giao -400000, giảm 0, thu -360000, vốn 0, lãi 0, thiếu 2, điểm -40000",
		"total: đặt -360000, giao -400000, giảm 0, thu -360000, vốn 0, lãi 0, thiếu 2, điểm -40000")

	e = newSetEnv(t)
	e.withPoints(0, 30_000, []reportseed.Item{{Variant: e.seed.Variant(e.seed.Own(), "Áo C", "C"), Qty: 3, Price: 100_000}},
		undelivered(novAt(17, 10, 0, 0), 1))
	const row = "đặt 270000, giao 200000, giảm 0, thu 180000, vốn 0, lãi 0, thiếu 1, điểm 20000"
	e.wantRevenue(t, "giao một phần", e.all, byDay(t, "2026-11-17", "2026-11-17"), "2026-11-17: "+row, "total: "+row)
}

// Giảm và điểm trừ hết tiền hàng (cài đặt cho tiêu tới 100%): doanh thu 0 nên chia điểm theo giá bán, không chia cho 0.
func TestRevenue_PointsFreeOrder(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	e.withPoints(50_000, 150_000, []reportseed.Item{{Variant: e.seed.Variant(e.seed.Own(), "Áo A", "A"), Qty: 2, Price: 100_000}},
		received(novAt(18, 9, 0, 0), 1, 0))
	e.wantRevenue(t, "đơn 0 đồng", e.all, byDay(t, "2026-11-17", "2026-11-18"),
		"2026-11-18: đặt 0, giao -100000, giảm -25000, thu 0, vốn 0, lãi 0, thiếu 1, điểm -75000",
		"2026-11-17: đặt 0, giao 200000, giảm 50000, thu 0, vốn 0, lãi 0, thiếu 1, điểm 150000",
		"total: đặt 0, giao 100000, giảm 25000, thu 0, vốn 0, lãi 0, thiếu 2, điểm 75000")
}

// Đơn không tiêu điểm giữ nguyên số cũ, kể cả khi cùng ngày có đơn tiêu điểm.
func TestRevenue_NoPointsUnchanged(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	item := func(sku string) []reportseed.Item {
		return []reportseed.Item{{Variant: e.seed.Variant(e.seed.Own(), "Áo "+sku, sku), Qty: 2, Price: 100_000}}
	}
	e.withPoints(30_000, 0, item("A"), received(novAt(18, 9, 0, 0), 1, 85_000))
	const back = "2026-11-18: đặt -85000, giao -100000, giảm -15000, thu -85000, vốn 0, lãi 0, thiếu 1"
	e.wantRevenue(t, "không điểm", e.all, byDay(t, "2026-11-17", "2026-11-18"), back,
		"2026-11-17: đặt 170000, giao 200000, giảm 30000, thu 170000, vốn 0, lãi 0, thiếu 1",
		"total: đặt 85000, giao 100000, giảm 15000, thu 85000, vốn 0, lãi 0, thiếu 2")
	e.withPoints(0, 20_000, item("B"))
	e.wantRevenue(t, "thêm đơn tiêu điểm", e.all, byDay(t, "2026-11-17", "2026-11-18"), back,
		"2026-11-17: đặt 350000, giao 400000, giảm 30000, thu 350000, vốn 0, lãi 0, thiếu 2, điểm 20000",
		"total: đặt 265000, giao 300000, giảm 15000, thu 265000, vốn 0, lãi 0, thiếu 3, điểm 20000")
}

// Giao tháng 11, khách trả tháng 12: phần trừ nằm ở tháng 12, số tháng 11 không đổi.
func TestRevenue_ReturnInNextMonth(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	o := e.one(t, "A", 2, 100_000, 0, stepsAt(novAt(17, 9, 0, 0), "new", "confirmed", "delivered"), received(novAt(35, 9, 0, 0), 1, 100_000))
	e.issue(t, o, issue{pos: 1, qty: 2, cost: new(int64(40_000))})
	const nov = "đặt 200000, giao 200000, giảm 0, thu 200000, vốn 80000, lãi 120000, thiếu 0"
	const dec = "đặt -100000, giao -100000, giảm 0, thu -100000, vốn -40000, lãi -60000, thiếu 0"
	e.wantRevenue(t, "tháng 11", e.all, byMonth(t, "2026-11-01", "2026-11-30"), "2026-11: "+nov, "total: "+nov)
	e.wantRevenue(t, "tháng 12", e.all, byMonth(t, "2026-12-01", "2026-12-31"), "2026-12: "+dec, "total: "+dec)
}

// Giao một phần: 3 món 100.000 giảm 10.000, khách nhận 2. Phần không nhận mang floor(290.000 × 1 / 3) = 96.666; dòng bán
// là 193.334, chiết khấu 6.666. Khách trả tiếp từng món (hoàn 96.666 rồi 96.668) thì mọi cột về đúng 0.
func TestRevenue_PartialDelivery(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	at := novAt(17, 9, 0, 0)
	o := e.one(t, "A", 3, 100_000, 10_000, stepsAt(at, "new", "confirmed", "delivered"),
		undelivered(at.Add(time.Hour), 1), received(novAt(18, 9, 0, 0), 1, 96_666), received(novAt(19, 9, 0, 0), 1, 96_668))
	e.issue(t, o, issue{pos: 1, partQty: 2, partCost: new(int64(40_000))})
	e.wantRevenue(t, "giao một phần", e.all, byDay(t, "2026-11-17", "2026-11-17"),
		"2026-11-17: đặt 290000, giao 200000, giảm 6666, thu 193334, vốn 80000, lãi 113334, thiếu 0",
		"total: đặt 290000, giao 200000, giảm 6666, thu 193334, vốn 80000, lãi 113334, thiếu 0")
	e.wantRevenue(t, "trả hết", e.all, byMonth(t, "2026-11-01", "2026-11-30"),
		"2026-11: đặt 96666, giao 0, giảm 0, thu 0, vốn 0, lãi 0, thiếu 0",
		"total: đặt 96666, giao 0, giảm 0, thu 0, vốn 0, lãi 0, thiếu 0")
}

// Khách trả 2 trong 3 món nhưng kho chỉ nhận 1 (thiếu 1): chỉ trừ món kho nhận, hoàn floor(290.000 × 1 / 3) = 96.666; trả nốt
// 1 món hoàn 96.667. Món thiếu vẫn là hàng đã bán: thu 96.667, giảm 3.333.
func TestRevenue_MissingItem(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	short := received(novAt(18, 9, 0, 0), 2, 96_666)
	short.Lines[0].Sellable, short.Lines[0].Missing = 1, 1
	o := e.one(t, "A", 3, 100_000, 10_000, stepsAt(novAt(17, 9, 0, 0), "new", "confirmed", "delivered"),
		short, received(novAt(19, 9, 0, 0), 1, 96_667))
	e.issue(t, o, issue{pos: 1, qty: 3, cost: new(int64(40_000))})
	const left = "đặt 96667, giao 100000, giảm 3333, thu 96667, vốn 40000, lãi 56667, thiếu 0"
	e.wantRevenue(t, "kho nhận thiếu", e.all, byMonth(t, "2026-11-01", "2026-11-30"), "2026-11: "+left, "total: "+left)
}

// Phí trả hàng: tính một lần mỗi phiếu dù phiếu có mấy dòng, ở ngày kho nhận; kho nhận thiếu món thì tính theo phần đã về như
// số trả khách (ADR-52): dòng 200.000 về đủ, dòng 100.000 không về, phí 30.000 còn 20.000; về 1 trong 3 món, phí 10.000 thì khách nhận
// floor(290.000 / 3) = 96.666, phí là 3.334. Không tính phiếu chưa nhận, đã hủy, không món nào về, đơn bị hãng đảo; người lọc kho khác không thấy.
func TestRevenue_ReturnFee(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	at, done := novAt(18, 9, 0, 0), stepsAt(novAt(17, 9, 0, 0), "new", "confirmed", "delivered")
	fee := func(status string, received *time.Time, fee int64, lines ...reportseed.ReturnLine) reportseed.ReturnSpec {
		return reportseed.ReturnSpec{Kind: "customer_return", Status: status, CreatedAt: at, ReceivedAt: received, Fee: fee, Lines: lines}
	}
	two := func(sku string, history []reportseed.Step, r reportseed.ReturnSpec) {
		e.seed.Order(reportseed.OrderSpec{
			Items: []reportseed.Item{
				{Variant: e.seed.Variant(e.seed.Own(), "Áo "+sku, sku+"-1"), Qty: 2, Price: 100_000},
				{Variant: e.seed.Variant(e.seed.Own(), "Áo "+sku, sku+"-2"), Qty: 1, Price: 100_000},
			},
			History: history, Returns: []reportseed.ReturnSpec{r},
		})
	}
	got1, got2 := reportseed.ReturnLine{Item: 0, Qty: 2, Sellable: 2, Refund: 200_000}, reportseed.ReturnLine{Item: 1, Qty: 1, Sellable: 1, Refund: 100_000}
	lost1, lost2 := reportseed.ReturnLine{Item: 0, Qty: 2, Missing: 2}, reportseed.ReturnLine{Item: 1, Qty: 1, Missing: 1}
	two("DU", done, fee("restocked", &at, 7, got1, got2))
	two("THIEU", done, fee("restocked", &at, 30_000, got1, lost2))
	third := received(at, 3, 100_000)
	third.Fee, third.Lines[0].Sellable, third.Lines[0].Missing = 10_000, 1, 2
	e.one(t, "BA", 3, 100_000, 0, done, third)
	two("MAT", done, fee("restocked", &at, 1_000_000, lost1, lost2))
	two("CHO", done, fee("requested", nil, 2_000_000, got1))
	two("HUY", done, fee("cancelled", &at, 4_000_000, got1))
	two("DAO", stepsAt(novAt(17, 9, 0, 0), "new", "confirmed", "delivered", "confirmed"), fee("restocked", &at, 8_000_000, got1))
	r, err := runRevenue(t.Context(), e.st.App, e.all, byDay(t, "2026-11-17", "2026-11-18"))
	if err != nil {
		t.Fatal(err)
	}
	if len(r.Rows) != 2 || r.Rows[0].Key != "2026-11-18" || r.Rows[0].ReturnFee != 23_341 || r.Rows[1].ReturnFee != 0 || r.Total.ReturnFee != 23_341 {
		t.Errorf("phí trả hàng: %+v, mong 23341 ở ngày 18", r)
	}
	// Mọi dòng thiếu giá vốn: Lợi nhuận chỉ còn phí.
	if r.Total.Profit != 23_341 {
		t.Errorf("lợi nhuận %d, mong 23341", r.Total.Profit)
	}
	other := byDay(t, "2026-11-17", "2026-11-18")
	other.WarehouseIDs = []uuid.UUID{e.seed.Warehouse("Kho hai")}
	if r, err = runRevenue(t.Context(), e.st.App, e.all, other); err != nil || r.Total.ReturnFee != 0 {
		t.Errorf("lọc kho khác: phí %d (lỗi %v), mong 0", r.Total.ReturnFee, err)
	}
}

// Một dòng đơn có hai dòng giá vốn (giao 1 món ở giá 100.000, rồi 2 món ở giá 160.001): tiền hàng không nhân đôi, giá vốn
// cộng lại 420.002; trả từng món thì phần trừ khớp từng đồng, trả hết về 0.
func TestRevenue_TwoCostRows(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	o := e.one(t, "A", 3, 200_000, 0, stepsAt(novAt(17, 9, 0, 0), "new", "confirmed", "delivered"),
		received(novAt(18, 9, 0, 0), 1, 200_000), received(novAt(19, 9, 0, 0), 1, 200_000), received(novAt(20, 9, 0, 0), 1, 200_000))
	e.issue(t, o, issue{pos: 1, qty: 2, cost: new(int64(160_001)), partQty: 1, partCost: new(int64(100_000))})
	e.wantRevenue(t, "hai giá vốn", e.all, byDay(t, "2026-11-17", "2026-11-20"),
		"2026-11-20: đặt -200000, giao -200000, giảm 0, thu -200000, vốn -140001, lãi -59999, thiếu 0",
		"2026-11-19: đặt -200000, giao -200000, giảm 0, thu -200000, vốn -140001, lãi -59999, thiếu 0",
		"2026-11-18: đặt -200000, giao -200000, giảm 0, thu -200000, vốn -140000, lãi -60000, thiếu 0",
		"2026-11-17: đặt 600000, giao 600000, giảm 0, thu 600000, vốn 420002, lãi 179998, thiếu 0",
		zeroTotal)
}

// Dòng thiếu Giá vốn (NULL, chưa có dòng giữ hàng, thiếu ở một trong hai lần giao) không coi là 0đ: vẫn vào Doanh thu,
// không vào Giá vốn và Lợi nhuận, được đếm; hàng trả của dòng thiếu cũng vậy.
func TestRevenue_MissingCost(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	at := novAt(17, 9, 0, 0)
	items := make([]reportseed.Item, 0, 4)
	for i, price := range []int64{100_000, 1_000, 200, 30} {
		items = append(items, reportseed.Item{Variant: e.seed.Variant(e.seed.Own(), "Áo", fmt.Sprintf("M%d", i)), Qty: 2, Price: price})
	}
	back := received(novAt(18, 9, 0, 0), 1, 1_000)
	back.Lines[0].Item = 1
	o := e.seed.Order(reportseed.OrderSpec{
		Items: items, History: stepsAt(at, "new", "confirmed", "delivered"), Returns: []reportseed.ReturnSpec{back},
	})
	e.issue(t, o, issue{pos: 1, qty: 2, cost: new(int64(60_000))}, issue{pos: 2, qty: 2},
		issue{pos: 3, qty: 1, cost: new(int64(50)), partQty: 1})
	e.wantRevenue(t, "thiếu giá vốn", e.all, byDay(t, "2026-11-17", "2026-11-18"),
		"2026-11-18: đặt -1000, giao -1000, giảm 0, thu -1000, vốn 0, lãi 0, thiếu 1",
		"2026-11-17: đặt 202460, giao 202460, giảm 0, thu 202460, vốn 120000, lãi 80000, thiếu 3",
		"total: đặt 201460, giao 201460, giảm 0, thu 201460, vốn 120000, lãi 80000, thiếu 4")

	blind := e.all
	blind.CostRead = false
	e.wantRevenue(t, "không được xem giá", blind, byDay(t, "2026-11-17", "2026-11-17"),
		"2026-11-17: đặt 202460, giao 202460, giảm 0, thu 202460, vốn 0, lãi 0, thiếu 0",
		"total: đặt 202460, giao 202460, giảm 0, thu 202460, vốn 0, lãi 0, thiếu 0")
}

// shipped dựng đơn qty món 100.000 có vận đơn ở trạng thái shipment, khách đã trả một món lúc 12 giờ ngày 17.
func (e setEnv) shipped(sku, shipment string, qty int, history []reportseed.Step) {
	e.seed.Order(reportseed.OrderSpec{
		Items:     []reportseed.Item{{Variant: e.seed.Variant(e.seed.Own(), "Áo "+sku, sku), Qty: qty, Price: 100_000}},
		History:   history,
		Shipments: []reportseed.ShipmentSpec{{CarrierKey: "vtp", Status: shipment, CreatedAt: history[0].At}},
		Returns:   []reportseed.ReturnSpec{received(novAt(17, 12, 0, 0), 1, 100_000)},
	})
}

// Đơn đã giao rồi bị hãng đảo (đang hoàn, chưa giao lại; đã hoàn) không phải dòng bán, phiếu trả của nó cũng không trừ, kể cả ở Đơn đặt; riêng
// phần khách đã nhận của lần giao một phần vẫn tính.
func TestRevenue_Reversed(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	at := novAt(17, 9, 0, 0)
	e.shipped("DAO", "returning", 1, stepsAt(at, "new", "confirmed", "delivered", "confirmed"))
	e.one(t, "HOAN", 1, 100_000, 0, stepsAt(at, "new", "confirmed", "delivered", "confirmed", "returned"))
	e.st.ExecSQL(t, e.tenant, "UPDATE ord.orders SET created_at = created_at - interval '30 days'")
	e.wantRevenue(t, "đã đảo", e.all, byDay(t, "2026-11-17", "2026-11-17"),
		zeroTotal)

	part := e.one(t, "PHAN", 3, 100_000, 10_000, stepsAt(at, "new", "confirmed", "delivered", "confirmed", "returned"))
	e.issue(t, part, issue{pos: 1, partQty: 1, partCost: new(int64(40_000))})
	e.wantRevenue(t, "đảo, còn phần đã giao", e.all, byDay(t, "2026-11-17", "2026-11-17"),
		"2026-11-17: đặt 0, giao 100000, giảm 3333, thu 96667, vốn 40000, lãi 56667, thiếu 0",
		"total: đặt 0, giao 100000, giảm 3333, thu 96667, vốn 40000, lãi 56667, thiếu 0")
}

// Đơn đang chuyển đã có phiếu khách trả: Đơn đặt vẫn tính đơn đó nên trừ phiếu; chưa giao nên các cột bán là 0.
func TestRevenue_ReturnWhileShipping(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	e.shipped("CHUYEN", "shipping", 3, stepsAt(novAt(17, 9, 0, 0), "new", "confirmed"))
	const row = "đặt 200000, giao 0, giảm 0, thu 0, vốn 0, lãi 0, thiếu 0"
	e.wantRevenue(t, "đang chuyển", e.all, byDay(t, "2026-11-17", "2026-11-17"), "2026-11-17: "+row, "total: "+row)
}

// Giao tháng 11, bị đảo, giao lại tháng 12: chỉ ở tháng 12, đúng một lần, kể cả khi hai mốc giao cùng một giờ.
func TestRevenue_Redelivered(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	again := novAt(32, 9, 0, 0)
	e.one(t, "A", 1, 100_000, 0, []reportseed.Step{
		{To: "new", At: novAt(1, 9, 0, 0).AddDate(0, -1, 0)},
		{To: "delivered", At: novAt(17, 9, 0, 0)},
		{To: "confirmed", At: novAt(18, 9, 0, 0)},
		{To: "delivered", At: again},
		{To: "delivered", At: again},
	})
	const row = "đặt 0, giao 100000, giảm 0, thu 100000, vốn 0, lãi 0, thiếu 1"
	e.wantRevenue(t, "tháng 11", e.all, byMonth(t, "2026-11-01", "2026-11-30"), zeroTotal)
	e.wantRevenue(t, "tháng 12", e.all, byMonth(t, "2026-12-01", "2026-12-31"), "2026-12: "+row, "total: "+row)
	e.wantRevenue(t, "cả hai tháng", e.all, byMonth(t, "2026-11-01", "2026-12-31"), "2026-12: "+row, "total: "+row)
}

// Ngày theo giờ Việt Nam: 23:59:59 ngày 30/11 thuộc tháng 11, đúng 00:00 ngày 01/12 thuộc tháng 12, cho cả đơn đặt, hàng giao
// và hàng trả.
func TestRevenue_VietnamDay(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	last, first := novAt(30, 23, 59, 59), novAt(31, 0, 0, 0)
	e.one(t, "A", 1, 1_000, 0, []reportseed.Step{{To: "new", At: last}, {To: "delivered", At: last}}, received(first, 1, 1_000))
	e.one(t, "B", 1, 20, 0, []reportseed.Step{{To: "new", At: first}, {To: "delivered", At: first}})
	const nov = "đặt 1000, giao 1000, giảm 0, thu 1000, vốn 0, lãi 0, thiếu 1"
	const dec = "đặt -980, giao -980, giảm 0, thu -980, vốn 0, lãi 0, thiếu 2"
	e.wantRevenue(t, "tháng 11", e.all, byDay(t, "2026-11-01", "2026-11-30"), "2026-11-30: "+nov, "total: "+nov)
	e.wantRevenue(t, "tháng 12", e.all, byDay(t, "2026-12-01", "2026-12-31"), "2026-12-01: "+dec, "total: "+dec)
}

// Kỳ không có gì: không dòng nào, Tổng bằng 0 (không NULL).
func TestRevenue_Empty(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	e.wantRevenue(t, "rỗng", e.all, byDay(t, "2026-11-17", "2026-11-17"), zeroTotal)
	e.wantRevenue(t, "rỗng theo tháng", e.all, byMonth(t, "2026-11-01", "2026-12-31"), zeroTotal)
}

// Phiếu khách trả hay phiếu đổi chưa nhận chỉ trừ ở Đơn đặt; đã hủy, và món thiếu không trừ; đơn trả không phải dòng bán.
func TestRevenue_NotCounted(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	at, back := novAt(17, 9, 0, 0), novAt(17, 12, 0, 0)
	waiting, cancelled := received(back, 1, 10), received(back, 1, 10)
	waiting.Status, waiting.ReceivedAt, cancelled.Status = "requested", nil, "cancelled"
	missing, swap := received(back, 1, 0), waiting
	missing.Lines[0].Sellable, missing.Lines[0].Missing, swap.Kind = 0, 1, "exchange"
	done := stepsAt(at, "new", "confirmed", "delivered")
	e.one(t, "BAN", 4, 10, 0, done, waiting, cancelled, missing, swap)
	e.setType(t, e.one(t, "TRA", 1, 1_000, 0, done), "customer_return")
	const row = "đặt 20, giao 40, giảm 0, thu 40, vốn 0, lãi 0, thiếu 1"
	e.wantRevenue(t, "không tính", e.all, byDay(t, "2026-11-17", "2026-11-17"), "2026-11-17: "+row, "total: "+row)
}

// setType đổi loại đơn (đơn dựng sẵn luôn là ship).
func (e setEnv) setType(t *testing.T, order uuid.UUID, typ string) {
	t.Helper()
	e.st.ExecSQL(t, e.tenant, `UPDATE ord.orders SET order_type = $2::text,
		cod_amount = CASE WHEN $2::text = 'customer_return' THEN 0 ELSE cod_amount END WHERE id = $1`, order, typ)
}

// Đổi hàng tính cả hai vế như Nhanh (chủ shop 25/12/2026). Khách mua 2 món 300.000 giảm 20.000, vốn 100.000, trả một món (hoàn
// 290.000) và đổi món kia (290.000) lấy món 500.000, vốn 180.000: món cũ trừ ở ngày kho nhận, món mới cộng ở ngày giao. Trả
// tiếp món mới thì mọi cột về 0. Ngày 17 đơn mới chưa giao nhưng đã là Đơn đặt.
func TestRevenue_Exchange(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	swap := received(novAt(18, 9, 0, 0), 1, 290_000)
	swap.Kind = "exchange"
	old := e.one(t, "CU", 2, 300_000, 20_000, stepsAt(novAt(16, 9, 0, 0), "new", "confirmed", "delivered"),
		received(novAt(17, 8, 0, 0), 1, 290_000), swap)
	e.issue(t, old, issue{pos: 1, qty: 2, cost: new(int64(100_000))})
	fresh := e.one(t, "MOI", 1, 500_000, 0, []reportseed.Step{
		{To: "new", At: novAt(17, 9, 0, 0)}, {To: "confirmed", At: novAt(17, 9, 1, 0)}, {To: "delivered", At: novAt(19, 9, 0, 0)},
	}, received(novAt(20, 9, 0, 0), 1, 500_000))
	e.setType(t, fresh, "exchange")
	e.issue(t, fresh, issue{pos: 1, qty: 1, cost: new(int64(180_000))})
	e.wantRevenue(t, "đổi hàng", e.all, byDay(t, "2026-11-16", "2026-11-20"),
		"2026-11-20: đặt -500000, giao -500000, giảm 0, thu -500000, vốn -180000, lãi -320000, thiếu 0",
		"2026-11-19: đặt 0, giao 500000, giảm 0, thu 500000, vốn 180000, lãi 320000, thiếu 0",
		"2026-11-18: đặt -290000, giao -300000, giảm -10000, thu -290000, vốn -100000, lãi -190000, thiếu 0",
		"2026-11-17: đặt 210000, giao -300000, giảm -10000, thu -290000, vốn -100000, lãi -190000, thiếu 0",
		"2026-11-16: đặt 580000, giao 600000, giảm 20000, thu 580000, vốn 200000, lãi 380000, thiếu 0",
		zeroTotal)
}

// Phạm vi: người có một Page chỉ thấy đơn của Page đó, không grant thì 0; lọc kho chỉ thu hẹp; người bán khác, tenant khác
// không lọt vào.
func TestRevenue_Scope(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	done := stepsAt(novAt(17, 9, 0, 0), "new", "confirmed", "delivered")
	p1, p2 := e.seed.Page("P1"), e.seed.Page("P2")
	v := e.seed.Variant(e.seed.Own(), "Áo A", "AOA-S")
	add := func(seller, variant, page uuid.UUID, price int64) uuid.UUID {
		return e.seed.Order(reportseed.OrderSpec{
			Seller: seller, Channel: "facebook", Page: page, Items: []reportseed.Item{{Variant: variant, Qty: 1, Price: price}}, History: done,
			Returns: []reportseed.ReturnSpec{received(novAt(17, 12, 0, 0), 1, 0)},
		})
	}
	add(uuid.Nil, v, p1, 1_000)
	inW2 := add(uuid.Nil, v, p2, 10_000)
	add(uuid.Nil, v, uuid.Nil, 100_000)
	_, partner := e.outsiders(t, p1)
	add(partner, e.seed.Variant(partner, "Hàng ký gửi", "KG-2"), p1, 7)
	w2 := e.seed.Warehouse("Kho hai")
	e.st.ExecSQL(t, e.tenant, "UPDATE ord.orders SET warehouse_id = $2 WHERE id = $1", inW2, w2)

	// Mỗi đơn giao rồi trả đủ số món, hoàn 0đ: Đơn thành công về 0, Chiết khấu âm đúng tiền đơn, Doanh thu bằng tiền đơn.
	onP1, none := e.pageScopes(p1)
	for _, c := range []struct {
		name  string
		s     DataScope
		house []uuid.UUID
		want  int64
	}{
		{"mọi Page", e.all, nil, 111_000},
		{"một Page", onP1, nil, 1_000},
		{"không grant", none, nil, 0},
		{"kho hai", e.all, []uuid.UUID{w2}, 10_000},
		{"một Page, kho chỉ có đơn Page khác", onP1, []uuid.UUID{w2}, 0},
		{"không grant, có lọc kho", none, []uuid.UUID{w2}, 0},
	} {
		p := byDay(t, "2026-11-17", "2026-11-17")
		p.WarehouseIDs = c.house
		r, err := runRevenue(t.Context(), e.st.App, c.s, p)
		if err != nil {
			t.Fatal(err)
		}
		if r.Total.Revenue != c.want || r.Total.Discount != -c.want || r.Total.Delivered != 0 || r.Total.Placed != c.want {
			t.Errorf("%s: %s, mong doanh thu %d", c.name, r.Total.text(), c.want)
		}
	}
}

// revOrder sinh một đơn ngẫu nhiên: giao xong thì có thể thiếu giá vốn, có thể trả một phần hay trả hết. Trả tổng tiền hàng,
// tiền tiêu điểm, doanh thu, giá vốn, lợi nhuận tính tay của đơn sau khi trả.
func (w propWorld) revOrder(t *testing.T, rt *rapid.T, e setEnv, i int) RevenueRow {
	draw := func(name string, lo, hi int) int {
		return rapid.IntRange(lo, hi).Draw(rt, fmt.Sprintf("%s%d", name, i))
	}
	po := &propOrder{done: map[string][]time.Time{}}
	steps := w.history(rt, i, po)
	qty, price := draw("qty", 1, 4), int64(draw("price", 1, 999_999))
	gross := int64(qty) * price
	disc := int64(draw("disc", 0, int(min(gross, 50_000))))
	points := int64(draw("points", 0, int(min(gross-disc, 50_000))))
	net := gross - disc - points
	spec := reportseed.OrderSpec{
		Items: []reportseed.Item{{Variant: w.variant, Qty: qty, Price: price}}, Discount: disc, Points: points, History: steps,
	}
	sold := po.status == "delivered"
	back, refund := 0, int64(0)
	if sold {
		back = draw("back", 0, qty)
		refund = net * int64(back) / int64(qty)
	}
	if back > 0 {
		at := steps[len(steps)-1].At.Add(time.Duration(draw("backMin", 0, 5*24*60)) * time.Minute)
		spec.Returns = []reportseed.ReturnSpec{received(at, back, refund)}
		spec.Returns[0].Kind = rapid.SampledFrom([]string{"customer_return", "exchange"}).Draw(rt, fmt.Sprintf("kind%d", i))
	}
	id := w.seed.Order(spec)
	e.setType(t, id, rapid.SampledFrom([]string{"ship", "exchange"}).Draw(rt, fmt.Sprintf("type%d", i)))
	if !sold {
		return RevenueRow{}
	}
	left := int64(qty - back)
	// Điểm chia theo tiền hàng trả trên tiền hàng của đơn; đơn được giảm hết tiền thì theo số món.
	out := RevenueRow{Delivered: left * price, Revenue: net - refund, Points: points - points*int64(back)/int64(qty)}
	if net > 0 {
		out.Points = points - points*refund/net
	}
	out.Discount = out.Delivered - out.Points - out.Revenue
	if rapid.Bool().Draw(rt, fmt.Sprintf("priced%d", i)) {
		cost := int64(draw("cost", 0, 500_000))
		e.issue(t, id, issue{pos: 1, qty: qty, cost: &cost})
		out.Cost = left * cost
		out.Profit = out.Revenue - out.Cost
	}
	return out
}

// checkRevenue: Doanh thu = Đơn thành công − Chiết khấu − Tiêu điểm ở mọi dòng và ở Tổng; Tổng bằng tổng các dòng.
func checkRevenue(rt *rapid.T, name string, r RevenueReport) {
	rt.Helper()
	var sum RevenueRow
	for _, row := range append(append([]RevenueRow{}, r.Rows...), r.Total) {
		if row.Revenue != row.Delivered-row.Discount-row.Points {
			rt.Errorf("%s: %s: Doanh thu khác Đơn thành công − Chiết khấu − Tiêu điểm", name, row.text())
		}
	}
	for _, row := range r.Rows {
		sum = sum.plus(row)
	}
	sum.Key = TotalKey
	if sum != r.Total {
		rt.Errorf("%s: cộng dòng %s, Tổng %s", name, sum.text(), r.Total.text())
	}
}

func (r RevenueRow) plus(b RevenueRow) RevenueRow {
	return RevenueRow{
		r.Key, r.Placed + b.Placed, r.Delivered + b.Delivered, r.Discount + b.Discount, r.Points + b.Points, r.Revenue + b.Revenue, r.Cost + b.Cost,
		r.Profit + b.Profit, r.MissingCost + b.MissingCost, r.ReturnFee + b.ReturnFee,
	}
}

// monthsOf gom các dòng ngày thành dòng tháng (vẫn mới nhất trước).
func monthsOf(days []RevenueRow) []RevenueRow {
	out := []RevenueRow{}
	for _, d := range days {
		d.Key = d.Key[:len("2006-01")]
		if n := len(out); n > 0 && out[n-1].Key == d.Key {
			out[n-1] = out[n-1].plus(d)
			continue
		}
		out = append(out, d)
	}
	return out
}

// Đơn, chiết khấu lẻ, hàng trả, giá vốn ngẫu nhiên: đồng nhất thức ở mọi dòng và Tổng; Tổng khớp từng đồng với số tính tay.
func TestRevenue_Identity(t *testing.T) {
	t.Parallel()
	checkPropWorlds(t, func(rt *rapid.T, e setEnv, w propWorld) {
		e.tenant = w.tenant
		var want RevenueRow
		for i := range rapid.IntRange(0, 4).Draw(rt, "orders") {
			want = want.plus(w.revOrder(t, rt, e, i))
		}
		s := DataScope{TenantID: w.tenant, SellerID: w.own, AllPages: true, CostRead: true}
		r, err := runRevenue(t.Context(), e.st.App, s, byDay(t, "2026-11-01", "2026-12-31"))
		if err != nil {
			rt.Fatal(err)
		}
		checkRevenue(rt, "theo ngày", r)
		got := r.Total
		got.Key, got.Placed, got.MissingCost = "", 0, 0 // ba số không tính tay ở đây
		if got != want {
			rt.Errorf("Tổng %s, tính tay %s", got.text(), want.text())
		}
	})
}

// Theo tháng bằng cộng các ngày của tháng, và cùng một Tổng.
func TestRevenue_MonthEqualsDays(t *testing.T) {
	t.Parallel()
	e := newSetEnv(t)
	for i, day := range []int{3, 17, 30, 31, 45} { // 31 và 45 là 01/12 và 15/12
		o := e.one(t, fmt.Sprintf("T%d", i), 2, 100_001, 7_777, stepsAt(novAt(day, 9, 0, 0), "new", "confirmed", "delivered"),
			received(novAt(day+14, 9, 0, 0), 1, 96_112))
		e.issue(t, o, issue{pos: 1, qty: 2, cost: new(int64(33_333))})
	}
	days, err := runRevenue(t.Context(), e.st.App, e.all, byDay(t, "2026-11-01", "2026-12-31"))
	if err != nil {
		t.Fatal(err)
	}
	want := make([]string, 0, 3)
	for _, m := range append(monthsOf(days.Rows), days.Total) {
		want = append(want, m.text())
	}
	if len(days.Rows) != 7 || len(want) != 3 {
		t.Fatalf("dữ liệu thử quá ít: %d ngày, %d tháng", len(days.Rows), len(want)-1)
	}
	e.wantRevenue(t, "theo tháng", e.all, byMonth(t, "2026-11-01", "2026-12-31"), want...)
}
