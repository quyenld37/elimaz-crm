package invoice

import (
	"slices"
	"testing"

	"github.com/google/uuid"
	"pgregory.net/rapid"
)

// Hàm thuần của hóa đơn điều chỉnh (plan hoa-don-dien-tu-may-chu, PR HD-5): không cần database.

// brief là một dòng điều chỉnh rút gọn để so: số dòng gốc, số lượng, tiền.
type brief struct {
	no, qty int32
	amount  int64
}

func briefs(lines []Line) []brief {
	out := []brief{}
	for _, l := range lines {
		out = append(out, brief{l.LineNo, l.Qty, l.Amount})
	}
	return out
}

func sumLines(lines []Line) int64 {
	var sum int64
	for _, l := range lines {
		sum += l.Amount
	}
	return sum
}

// originLines: hóa đơn gốc ba dòng: 3 chiếc A 250.000đ, 1 chiếc B 50.000đ, phí vận chuyển 30.000đ.
func originLines() []Line {
	a, b := vid(1), vid(2)
	return []Line{
		{LineNo: 1, Kind: LineItem, OrderItemID: &a, Name: "A", Unit: "Chiếc", Qty: 3, UnitPrice: 83_333, Amount: 250_000},
		{LineNo: 2, Kind: LineItem, OrderItemID: &b, Name: "B", Unit: "Chiếc", Qty: 1, UnitPrice: 50_000, Amount: 50_000},
		{LineNo: 3, Kind: LineShipping, Name: shippingLineName, Unit: shippingLineUnit, Qty: 1, UnitPrice: 30_000, Amount: 30_000},
	}
}

// Dòng điều chỉnh của một phiếu trả: tiền là tiền hàng của dòng phiếu, chặn theo phần còn lại của dòng hóa đơn gốc và
// theo số chiếc hóa đơn còn ghi thừa so với số khách còn giữ.
func TestAdjustLines(t *testing.T) {
	t.Parallel()
	a, b := vid(1), vid(2)
	cases := []struct {
		name  string
		prior []Line
		back  []returnedLine
		held  map[uuid.UUID]int32
		want  []brief
	}{
		{"trả 1 trong 3 chiếc A", nil, []returnedLine{{a, 1, 83_333}}, map[uuid.UUID]int32{a: 2, b: 1}, []brief{{1, 1, -83_333}}},
		{
			"trả nốt 2 chiếc A sau lần trước: phần lẻ về lần cuối",
			[]Line{{LineNo: 1, Qty: 1, Amount: -83_333}},
			[]returnedLine{{a, 2, 166_667}},
			map[uuid.UUID]int32{b: 1},
			[]brief{{1, 2, -166_667}},
		},
		{
			"trả cả hai dòng, xếp theo số dòng gốc", nil,
			[]returnedLine{{b, 1, 50_000}, {a, 3, 250_000}},
			map[uuid.UUID]int32{},
			[]brief{{1, 3, -250_000}, {2, 1, -50_000}},
		},
		{"tiền phiếu quá phần còn lại của dòng: chặn ở dòng", nil, []returnedLine{{b, 1, 90_000}}, map[uuid.UUID]int32{a: 3}, []brief{{2, 1, -50_000}}},
		{
			"dòng đã điều chỉnh hết: không giảm nữa",
			[]Line{{LineNo: 2, Qty: 1, Amount: -50_000}},
			[]returnedLine{{b, 1, 50_000}},
			map[uuid.UUID]int32{a: 3},
			[]brief{},
		},
		{"phiếu đã được tính lúc dựng hóa đơn (khách còn giữ đúng số trên hóa đơn)", nil, []returnedLine{{a, 1, 83_333}}, map[uuid.UUID]int32{a: 3, b: 1}, []brief{}},
		{"chỉ thừa 1 chiếc so với số khách giữ: chia tiền theo tỷ lệ", nil, []returnedLine{{a, 2, 166_666}}, map[uuid.UUID]int32{a: 2, b: 1}, []brief{{1, 1, -83_333}}},
		{"dòng đơn không có trên hóa đơn, số lượng 0, tiền 0: bỏ", nil, []returnedLine{{vid(9), 1, 10_000}, {a, 0, 5_000}, {b, 1, 0}}, map[uuid.UUID]int32{}, []brief{}},
		{"hai dòng phiếu cùng dòng đơn gộp một dòng", nil, []returnedLine{{a, 1, 83_333}, {a, 1, 83_333}}, map[uuid.UUID]int32{a: 1, b: 1}, []brief{{1, 2, -166_666}}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			origin := originLines()
			lines, total := adjustLines(origin, c.prior, c.back, c.held)
			if got := briefs(lines); !slices.Equal(got, c.want) || total != sumLines(lines) {
				t.Errorf("dòng %v tổng %d, muốn %v", got, total, c.want)
			}
			for _, l := range lines {
				if l.Kind != LineItem || l.Name == "" || l.Unit != "Chiếc" || l.OrderItemID == nil || l.UnitPrice <= 0 {
					t.Errorf("dòng điều chỉnh không chép từ dòng gốc: %+v", l)
				}
			}
			if origin[0].Qty != 3 || origin[0].Amount != 250_000 {
				t.Error("adjustLines sửa dòng hóa đơn gốc của bên gọi")
			}
		})
	}
}

// Điều chỉnh giảm toàn bộ: mọi dòng còn lại của hóa đơn gốc, kể cả phí vận chuyển và chiết khấu, trừ phần đã điều chỉnh.
func TestFullAdjustLines(t *testing.T) {
	t.Parallel()
	origin := originLines()
	origin = append(origin, Line{LineNo: 4, Kind: LineDiscount, Name: discountLineName, Qty: 1, UnitPrice: -20_000, Amount: -20_000})
	cases := []struct {
		name  string
		prior []Line
		want  []brief
		total int64
	}{
		{"chưa điều chỉnh gì", nil, []brief{{1, 3, -250_000}, {2, 1, -50_000}, {3, 1, -30_000}, {4, 1, 20_000}}, -310_000},
		{
			"đã giảm 1 chiếc A và cả dòng B",
			[]Line{{LineNo: 1, Qty: 1, Amount: -83_333}, {LineNo: 2, Qty: 1, Amount: -50_000}},
			[]brief{{1, 2, -166_667}, {3, 1, -30_000}, {4, 1, 20_000}},
			-176_667,
		},
	}
	for _, c := range cases {
		lines, total := fullAdjustLines(origin, c.prior)
		if got := briefs(lines); !slices.Equal(got, c.want) || total != c.total || total != sumLines(lines) {
			t.Errorf("%s: dòng %v tổng %d, muốn %v tổng %d", c.name, got, total, c.want, c.total)
		}
	}
	all, _ := fullAdjustLines(origin, nil)
	if again, total := fullAdjustLines(origin, all); len(again) != 0 || total != 0 {
		t.Errorf("đã giảm toàn bộ mà còn điều chỉnh tiếp: %v, tổng %d", briefs(again), total)
	}
}

// Hóa đơn dựng sau khi khách trả hàng: bỏ số đã về kho, trừ đúng tiền hàng của phiếu.
func TestAfterReturns(t *testing.T) {
	t.Parallel()
	a, b := vid(1), vid(2)
	items := []orderItem{{ID: a, Qty: 3, NetAmount: 250_000}, {ID: b, Qty: 1, NetAmount: 50_000}}
	type kept struct {
		id  uuid.UUID
		qty int32
		net int64
	}
	cases := []struct {
		name string
		back []returnedLine
		want []kept
	}{
		{"không trả gì", nil, []kept{{a, 3, 250_000}, {b, 1, 50_000}}},
		{"trả 1 chiếc A", []returnedLine{{a, 1, 83_333}}, []kept{{a, 2, 166_667}, {b, 1, 50_000}}},
		{"hai phiếu trả hết A", []returnedLine{{a, 1, 83_333}, {a, 2, 166_667}}, []kept{{b, 1, 50_000}}},
		{"tiền phiếu quá tiền dòng: không âm", []returnedLine{{b, 0, 70_000}}, []kept{{a, 3, 250_000}, {b, 1, 0}}},
		{"dòng lạ, số âm: bỏ qua", []returnedLine{{vid(9), 1, 1}, {a, -1, -5}}, []kept{{a, 3, 250_000}, {b, 1, 50_000}}},
	}
	for _, c := range cases {
		got := []kept{}
		for _, it := range afterReturns(items, c.back) {
			got = append(got, kept{it.ID, it.Qty, it.NetAmount})
		}
		if !slices.Equal(got, c.want) {
			t.Errorf("%s: còn lại %v, muốn %v", c.name, got, c.want)
		}
	}
}

// Trạng thái của hóa đơn điều chỉnh theo hóa đơn gốc.
func TestAdjustStatus(t *testing.T) {
	t.Parallel()
	cases := []struct {
		origin         string
		tax            bool
		status, reason string
	}{
		{StatusIssued, true, StatusDraft, ""},
		{StatusIssued, false, StatusTodo, ReasonNoTaxCode},
		{StatusIssuing, false, StatusTodo, ""},
		{StatusIssuing, true, StatusTodo, ""},
	}
	for _, c := range cases {
		status, reason, msg := adjustStatus(c.origin, c.tax)
		if status != c.status || reason != c.reason || (status == StatusTodo) != (msg != "") {
			t.Errorf("gốc %s, có mã %v: %s/%s/%q", c.origin, c.tax, status, reason, msg)
		}
	}
}

// drawInvoice sinh một hóa đơn gốc từ đơn và cài đặt ngẫu nhiên (qua build, nên có cả dòng phí vận chuyển, chiết khấu).
func drawInvoice(rt *rapid.T) Built {
	o, s, _ := drawOrder(rt)
	id := uuid.UUID{14: 1}
	for i := range o.Items {
		id[15]++
		o.Items[i].ID = id
	}
	return build(o, s, nil, nil)
}

// drawReturn sinh một phiếu trả ngẫu nhiên trên các dòng hàng của hóa đơn gốc: số lượng và tiền có thể quá tay.
func drawReturn(rt *rapid.T, origin []Line) (back []returnedLine, held map[uuid.UUID]int32) {
	held = map[uuid.UUID]int32{}
	for _, l := range origin {
		if l.Kind != LineItem || !rapid.Bool().Draw(rt, "trả dòng này") {
			continue
		}
		back = append(back, returnedLine{
			OrderItemID: *l.OrderItemID, Qty: rapid.Int32Range(0, l.Qty+2).Draw(rt, "số trả"),
			Amount: rapid.Int64Range(0, l.Amount*2+10).Draw(rt, "tiền trả"),
		})
		held[*l.OrderItemID] = rapid.Int32Range(0, l.Qty).Draw(rt, "khách còn giữ")
	}
	return back, held
}

// checkWithin: sau các điều chỉnh prior, không dòng hàng nào của hóa đơn gốc bị giảm quá tiền hay quá số lượng của nó, và
// tổng các điều chỉnh không vượt tổng hóa đơn gốc.
func checkWithin(rt *rapid.T, b Built, prior []Line) {
	left := remaining(b.Lines, prior)
	var sum int64
	for i, l := range left {
		sum += l.Amount
		if b.Lines[i].Kind == LineItem && (l.Amount < 0 || l.Amount > b.Lines[i].Amount || l.Qty < 0) {
			rt.Fatalf("dòng %d bị giảm quá: còn %d chiếc, %dđ trên %dđ", l.LineNo, l.Qty, l.Amount, b.Lines[i].Amount)
		}
	}
	if sum < 0 || sum > b.Total {
		rt.Fatalf("còn lại %dđ ngoài khoảng 0..%dđ: tổng điều chỉnh vượt hóa đơn gốc", sum, b.Total)
	}
}

// Quy luật: với mọi hóa đơn gốc và mọi chuỗi phiếu trả, lùi trạng thái (kể cả số lượng, tiền quá tay), tổng các điều
// chỉnh giảm không bao giờ vượt hóa đơn gốc, không dòng nào bị giảm quá tiền hay số lượng của nó, tiền mỗi dòng điều
// chỉnh không dương ở dòng hàng, tổng dòng bằng tổng hóa đơn điều chỉnh; sau một lần giảm toàn bộ thì phần còn lại đúng
// 0đ và không điều chỉnh thêm được gì.
func TestAdjust_NeverExceeds(t *testing.T) {
	t.Parallel()
	rapid.Check(t, func(rt *rapid.T) {
		b := drawInvoice(rt)
		var prior []Line
		for range rapid.IntRange(1, 6).Draw(rt, "số phiếu") {
			prior = adjustStep(rt, b, prior)
		}
	})
}

// adjustStep lập thêm một hóa đơn điều chỉnh ngẫu nhiên (giảm toàn bộ hoặc theo một phiếu trả) cho hóa đơn gốc b đã có
// các dòng điều chỉnh prior, kiểm hóa đơn vừa lập và trả prior kèm các dòng mới.
func adjustStep(rt *rapid.T, b Built, prior []Line) []Line {
	var lines []Line
	var total int64
	full := rapid.IntRange(0, 4).Draw(rt, "hoàn cả đơn") == 0
	if full {
		lines, total = fullAdjustLines(b.Lines, prior)
	} else {
		back, held := drawReturn(rt, b.Lines)
		lines, total = adjustLines(b.Lines, prior, back, held)
	}
	if total > 0 || total != sumLines(lines) {
		rt.Fatalf("tổng điều chỉnh %d, tổng dòng %d", total, sumLines(lines))
	}
	bad := func(l Line) bool { return l.Kind != LineItem || l.Amount >= 0 || l.Qty < 1 }
	if !full && slices.ContainsFunc(lines, bad) {
		rt.Fatalf("dòng điều chỉnh sai: %+v", lines)
	}
	prior = append(prior, lines...)
	checkWithin(rt, b, prior)
	if full && sumLines(prior) != -b.Total {
		rt.Fatalf("giảm toàn bộ xong còn lệch: đã giảm %d, hóa đơn gốc %d", sumLines(prior), b.Total)
	}
	return prior
}

// refundFor chép cách order tính tiền hoàn của một dòng (pricing.RefundFor, cash hoàn theo số này): lần trả hết dòng nhận
// phần còn lại, lần khác làm tròn xuống.
func refundFor(net, qty, returnedBefore, now, refundedBefore int64) int64 {
	if returnedBefore+now == qty {
		return net - refundedBefore
	}
	return min(net*now/qty, net-refundedBefore)
}

// Quy luật: khách trả dần một dòng hàng qua nhiều phiếu, tiền giảm của mỗi hóa đơn điều chỉnh bằng đúng tiền hoàn cash
// tính cho phiếu đó; trả hết thì tổng điều chỉnh bằng đúng tiền của dòng trên hóa đơn gốc.
func TestAdjust_MatchesRefund(t *testing.T) {
	t.Parallel()
	rapid.Check(t, func(rt *rapid.T) {
		item := vid(1)
		qty := rapid.Int32Range(1, 50).Draw(rt, "số mua")
		net := rapid.Int64Range(1, 90_000_000).Draw(rt, "tiền dòng")
		origin := []Line{{LineNo: 1, Kind: LineItem, OrderItemID: &item, Name: "A", Qty: qty, UnitPrice: net / int64(qty), Amount: net}}
		var prior []Line
		var returned int32
		var refunded int64
		for returned < qty {
			now := rapid.Int32Range(1, qty-returned).Draw(rt, "trả lần này")
			refund := refundFor(net, int64(qty), int64(returned), int64(now), refunded)
			returned, refunded = returned+now, refunded+refund
			lines, total := adjustLines(origin, prior, []returnedLine{{item, now, refund}}, map[uuid.UUID]int32{item: qty - returned})
			if total != -refund || (refund > 0 && (len(lines) != 1 || lines[0].Qty != now)) {
				rt.Fatalf("trả %d chiếc: điều chỉnh %d, cash hoàn %d, dòng %v", now, total, refund, briefs(lines))
			}
			prior = append(prior, lines...)
		}
		if sumLines(prior) != -net {
			rt.Fatalf("trả hết dòng: tổng điều chỉnh %d, tiền dòng %d", sumLines(prior), net)
		}
	})
}
