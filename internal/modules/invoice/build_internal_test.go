package invoice

import (
	"strings"
	"testing"

	"github.com/google/uuid"
	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/platform/logging"
)

// Test của hàm thuần build (plan hoa-don-dien-tu-may-chu, PR HD-3): không database, chạy được trên máy dev.

func vid(n byte) uuid.UUID { return uuid.UUID{15: n} }

// buildSettings là cài đặt mặc định, không bật luật chặn nào, có mẫu người mua.
func buildSettings() Settings {
	s := DefaultSettings()
	s.Block = BlockRules{}
	s.BuyerName, s.BuyerPhone, s.BuyerAddress = "CUSTOMER_NAME", "CUSTOMER_MOBILE", "CUSTOMER_ADDRESS"
	return s
}

// twoItems: áo 2 chiếc 200.000đ một chiếc, khách trả 350.000đ; quà tặng 1 chiếc 50.000đ, khách trả 0đ.
func twoItems() orderFacts {
	return orderFacts{
		Code: "DH1001", ShippingFee: 30_000, CODAmount: 380_000,
		CustomerName: "Khách Thử", CustomerPhone: "0900000001", CustomerAddress: "1 Đường Thử",
		Items: []orderItem{
			{VariantID: vid(1), Name: "Áo thử - Đỏ / M", SKU: "AO-DO-M", Qty: 2, UnitPrice: 200_000, NetAmount: 350_000},
			{VariantID: vid(2), Name: "Quà thử", SKU: "QUA", Qty: 1, UnitPrice: 50_000, NetAmount: 0},
		},
	}
}

func twoVariants() map[uuid.UUID]variantFacts {
	return map[uuid.UUID]variantFacts{
		vid(1): {InvoiceName: "Áo sơ mi", ProductName: "Áo thử", ProductCode: "AO", Unit: "Chiếc", CostPrice: 100_000},
		vid(2): {InvoiceName: "Quà tặng", ProductName: "Quà thử cha", ProductCode: "QUA-CHA", Unit: "Chiếc", CostPrice: 20_000},
	}
}

func lineSum(b Built) int64 {
	var sum int64
	for _, l := range b.Lines {
		sum += l.Amount
	}
	return sum
}

func lineNames(b Built) string {
	names := make([]string, 0, len(b.Lines))
	for _, l := range b.Lines {
		names = append(names, l.Name)
	}
	return strings.Join(names, "|")
}

func TestBuild_ZeroLines(t *testing.T) {
	t.Parallel()
	cases := []struct {
		zero, names string
		total       int64
	}{
		{ZeroShow, "Áo sơ mi|Quà tặng (Hàng khuyến mại không thu tiền)", 350_000},
		{ZeroHide, "Áo sơ mi", 350_000},
		{ZeroFull, "Áo sơ mi|Quà tặng|Chiết khấu thương mại", 350_000},
	}
	for _, c := range cases {
		s := buildSettings()
		s.Zero = c.zero
		b := build(twoItems(), s, twoVariants(), nil)
		if b.Status != StatusDraft || lineNames(b) != c.names || b.Total != c.total || lineSum(b) != b.Total {
			t.Errorf("zero=%s: status %s, dòng %q, tổng %d, tổng dòng %d", c.zero, b.Status, lineNames(b), b.Total, lineSum(b))
		}
	}
	s := buildSettings()
	s.Zero = ZeroFull
	b := build(twoItems(), s, twoVariants(), nil)
	if gift, disc := b.Lines[1], b.Lines[2]; gift.Amount != 50_000 || disc.Amount != -50_000 || disc.Kind != LineDiscount || disc.VariantID != nil {
		t.Errorf("xuất nguyên giá: dòng quà %+v, dòng chiết khấu %+v", gift, disc)
	}
}

func TestBuild_Shipping(t *testing.T) {
	t.Parallel()
	o := twoItems()
	o.Items[1].NetAmount = 49_999 // hai dòng có tiền, chia phí ship có phần dư
	cases := []struct {
		ship    string
		amounts []int64
	}{
		{ShipNone, []int64{350_000, 49_999}},
		{ShipSpread, []int64{376_250, 53_749}}, // 30000×350000÷399999 = 26250 (làm tròn xuống), phần còn lại dồn dòng cuối
		{ShipLine, []int64{350_000, 49_999, 30_000}},
	}
	for _, c := range cases {
		s := buildSettings()
		s.Ship = c.ship
		b := build(o, s, twoVariants(), nil)
		got := make([]int64, 0, len(b.Lines))
		for _, l := range b.Lines {
			got = append(got, l.Amount)
		}
		if len(got) != len(c.amounts) || lineSum(b) != b.Total {
			t.Fatalf("ship=%s: tiền các dòng %v, tổng %d", c.ship, got, b.Total)
		}
		for i := range got {
			if got[i] != c.amounts[i] {
				t.Errorf("ship=%s: tiền các dòng %v, muốn %v", c.ship, got, c.amounts)
			}
		}
	}
	s := buildSettings()
	s.Ship = ShipLine
	if last := build(o, s, twoVariants(), nil).Lines[2]; last.Kind != LineShipping || last.Name != "Phí vận chuyển" || last.Qty != 1 {
		t.Errorf("dòng phí vận chuyển = %+v", last)
	}
	s.Ship = ShipSpread
	o.Items[0].NetAmount, o.Items[1].NetAmount = 0, 0
	if b := build(o, s, twoVariants(), nil); b.Total != 30_000 || b.Lines[1].Amount != 30_000 {
		t.Errorf("mọi dòng 0đ: phí ship phải dồn dòng cuối, có %+v", b.Lines)
	}
}

func TestBuild_UnitPriceAndNames(t *testing.T) {
	t.Parallel()
	o := twoItems()
	o.Items[0].Qty, o.Items[0].NetAmount = 3, 100_000
	vs := twoVariants()
	b := build(o, buildSettings(), vs, nil)
	if l := b.Lines[0]; l.UnitPrice != 33_333 || l.Amount != 100_000 || l.Code != "AO-DO-M" || l.Unit != "Chiếc" || l.LineNo != 1 {
		t.Errorf("dòng đầu = %+v", l)
	}
	vs[vid(1)] = variantFacts{ProductName: "Áo thử", ProductCode: "AO", Unit: "Chiếc"}
	if got := build(o, buildSettings(), vs, nil).Lines[0].Name; got != "Áo thử - Đỏ / M" {
		t.Errorf("chưa ghép, không dùng tên cha: tên dòng = %q", got)
	}
	s := buildSettings()
	s.ParentName, s.ParentCode = true, true
	if l := build(o, s, vs, nil).Lines[0]; l.Name != "Áo thử" || l.Code != "AO" {
		t.Errorf("dùng tên cha, mã cha: dòng = %+v", l)
	}
	vs[vid(1)] = twoVariants()[vid(1)]
	if got := build(o, s, vs, nil).Lines[0].Name; got != "Áo sơ mi" {
		t.Errorf("đã ghép thì tên xuất hóa đơn thắng tên cha: %q", got)
	}
}

func TestBuild_BlockRules(t *testing.T) {
	t.Parallel()
	cases := []struct {
		name   string
		block  BlockRules
		change func(*orderFacts, map[uuid.UUID]variantFacts)
		reason string
	}{
		{"chưa ghép tên", BlockRules{NoName: true}, func(_ *orderFacts, vs map[uuid.UUID]variantFacts) {
			vs[vid(1)] = variantFacts{Unit: "Chiếc"}
		}, ReasonNoName},
		{"chưa có đơn vị tính", BlockRules{NoUnit: true}, func(_ *orderFacts, vs map[uuid.UUID]variantFacts) {
			vs[vid(2)] = variantFacts{InvoiceName: "Quà tặng"}
		}, ReasonNoUnit},
		{"bán dưới giá nhập", BlockRules{BelowCost: true}, func(o *orderFacts, _ map[uuid.UUID]variantFacts) {
			o.Items[0].NetAmount = 199_999
		}, ReasonBelowCost},
		{"tồn âm", BlockRules{NegativeStock: true}, func(_ *orderFacts, vs map[uuid.UUID]variantFacts) {
			v := vs[vid(1)]
			v.NegativeStock = true
			vs[vid(1)] = v
		}, ReasonNegativeStock},
		{"tổng 0đ", BlockRules{ZeroTotal: true}, func(o *orderFacts, _ map[uuid.UUID]variantFacts) {
			o.Items[0].NetAmount = 0
		}, ReasonZeroTotal},
		{
			"thứ tự: chưa ghép xét trước đơn vị tính",
			BlockRules{NoName: true, NoUnit: true},
			func(_ *orderFacts, vs map[uuid.UUID]variantFacts) { vs[vid(1)] = variantFacts{} }, ReasonNoName,
		},
		{"sản phẩm đã mất khỏi danh mục", BlockRules{NoName: true}, func(_ *orderFacts, vs map[uuid.UUID]variantFacts) {
			delete(vs, vid(1))
		}, ReasonNoName},
	}
	for _, c := range cases {
		o, vs := twoItems(), twoVariants()
		c.change(&o, vs)
		off := build(o, buildSettings(), vs, nil)
		s := buildSettings()
		s.Block = c.block
		on := build(o, s, vs, nil)
		if off.Status != StatusDraft || off.Reason != "" {
			t.Errorf("%s, luật tắt: status %s, reason %q", c.name, off.Status, off.Reason)
		}
		if on.Status != StatusTodo || on.Reason != c.reason || on.ErrorText == "" || lineSum(on) != on.Total {
			t.Errorf("%s, luật bật: status %s, reason %q, lỗi %q", c.name, on.Status, on.Reason, on.ErrorText)
		}
	}
	s := buildSettings()
	s.Block = BlockRules{NoName: true, NoUnit: true, BelowCost: true, NegativeStock: true, ZeroTotal: true}
	if b := build(twoItems(), s, twoVariants(), nil); b.Status != StatusDraft {
		t.Errorf("đơn sạch, đủ năm luật: status %s, reason %q", b.Status, b.Reason)
	}
}

func TestBuild_SkipVariants(t *testing.T) {
	t.Parallel()
	s := buildSettings()
	s.Block.NoName = true
	s.SkipVariantIDs = []uuid.UUID{vid(2)}
	vs := twoVariants()
	vs[vid(2)] = variantFacts{} // sản phẩm bị bỏ không còn bị luật chặn xét
	b := build(twoItems(), s, vs, nil)
	if b.Status != StatusDraft || lineNames(b) != "Áo sơ mi" || b.Total != 350_000 {
		t.Errorf("bỏ quà: status %s, dòng %q, tổng %d", b.Status, lineNames(b), b.Total)
	}
	s.SkipVariantIDs = []uuid.UUID{vid(1), vid(2)}
	b = build(twoItems(), s, vs, nil)
	if b.Status != StatusSkipped || len(b.Lines) != 0 || b.Total != 0 || b.Reason != "" {
		t.Errorf("đơn chỉ gồm sản phẩm bị bỏ: %+v", b)
	}
	s = buildSettings()
	s.Zero = ZeroHide
	o := twoItems()
	o.Items[0].NetAmount = 0
	if b := build(o, s, twoVariants(), nil); b.Status != StatusSkipped {
		t.Errorf("mọi dòng 0đ và bỏ dòng 0đ: status %s", b.Status)
	}
}

func TestBuild_Buyer(t *testing.T) {
	t.Parallel()
	s := buildSettings()
	s.BuyerName = "CUSTOMER_NAME (ORDER_ID)"
	b := build(twoItems(), s, twoVariants(), nil)
	want := Buyer{Name: "Khách Thử (DH1001)", Phone: "0900000001", Address: "1 Đường Thử"}
	if b.Buyer != want || b.Status != StatusDraft {
		t.Errorf("mẫu mặc định: người mua sai hoặc status %s", b.Status)
	}
	filled := &OrderBuyer{
		WantsInvoice: true, Kind: BuyerCompany, Name: "Công ty Thử", TaxCode: "0100000001",
		Address: logging.Address("2 Đường Thử"), Phone: logging.Phone("0900000002"),
	}
	b = build(twoItems(), s, twoVariants(), filled)
	if b.Buyer != (Buyer{Name: "Công ty Thử", Phone: "0900000002", Address: "2 Đường Thử", TaxCode: "0100000001"}) {
		t.Error("khách lấy hóa đơn: phải dùng thông tin của đơn")
	}
	filled.WantsInvoice = false
	if b = build(twoItems(), s, twoVariants(), filled); b.Buyer != want {
		t.Error("khách không lấy hóa đơn: phải dùng mẫu mặc định")
	}
	s.BuyerName = ""
	if b = build(twoItems(), s, twoVariants(), nil); b.Status != StatusTodo || b.Reason != ReasonNoBuyer {
		t.Errorf("thiếu tên người mua: status %s, reason %q", b.Status, b.Reason)
	}
}

// SĐT khách chỉ vào ô SĐT: cài đặt cũ còn từ khóa CUSTOMER_MOBILE ở ô tên, ô địa chỉ thì giữ nguyên chữ, không thay số,
// vì hai ô này trả nguyên văn cho cả người không có quyền xem SĐT.
func TestBuild_BuyerPhoneOnlyInPhoneField(t *testing.T) {
	t.Parallel()
	o := orderFacts{Code: "DH1", CustomerName: "Khách Thử", CustomerPhone: "0900000001", CustomerAddress: "1 Đường Thử"}
	s := Settings{
		BuyerName: "CUSTOMER_NAME CUSTOMER_MOBILE", BuyerPhone: "CUSTOMER_MOBILE",
		BuyerAddress: "CUSTOMER_ADDRESS (CUSTOMER_MOBILE) ORDER_ID",
	}
	got := buyerOf(o, s, nil)
	want := Buyer{Name: "Khách Thử CUSTOMER_MOBILE", Phone: "0900000001", Address: "1 Đường Thử (CUSTOMER_MOBILE) DH1"}
	if got != want {
		t.Errorf("tên %q, địa chỉ %q, SĐT đúng %v", got.Name, string(got.Address), got.Phone == want.Phone)
	}
	if strings.Contains(got.Name+string(got.Address), o.CustomerPhone) {
		t.Error("SĐT khách lọt vào tên hoặc địa chỉ người mua")
	}
}

func TestBuild_PayMethod(t *testing.T) {
	t.Parallel()
	cases := []struct {
		pay          string
		cod, prepaid int64
		want         string
	}{
		{PayTM, 0, 100, "TM"},
		{PayCK, 100, 0, "CK"},
		{PayTMCK, 100, 0, "TM / CK"},
		{PayAuto, 100, 0, "TM"},
		{PayAuto, 0, 100, "CK"},
		{PayAuto, 100, 100, "TM / CK"},
		{PayAuto, 0, 0, "TM / CK"},
	}
	for _, c := range cases {
		s := buildSettings()
		s.Pay = c.pay
		o := twoItems()
		o.CODAmount, o.PrepaidTotal = c.cod, c.prepaid
		if got := build(o, s, twoVariants(), nil).PayMethod; got != c.want {
			t.Errorf("pay=%s cod=%d prepaid=%d: %q, muốn %q", c.pay, c.cod, c.prepaid, got, c.want)
		}
	}
}

// drawOrder sinh một đơn 1 đến 12 dòng và cài đặt ngẫu nhiên; want là tiền khách trả cho các dòng không bị bỏ.
func drawOrder(rt *rapid.T) (o orderFacts, s Settings, want int64) {
	s = buildSettings()
	s.Zero = rapid.SampledFrom([]string{ZeroShow, ZeroHide, ZeroFull}).Draw(rt, "zero")
	s.Ship = rapid.SampledFrom([]string{ShipNone, ShipSpread, ShipLine}).Draw(rt, "ship")
	s.Block.ZeroTotal = rapid.Bool().Draw(rt, "blockZero")
	o = orderFacts{Code: "DH1", CustomerName: "Khách Thử", ShippingFee: rapid.Int64Range(0, 2_000_000).Draw(rt, "fee")}
	for i := range rapid.Uint8Range(1, 12).Draw(rt, "n") {
		it := orderItem{
			VariantID: vid(i + 1), Name: "SP", Qty: rapid.Int32Range(1, 999).Draw(rt, "qty"),
			UnitPrice: rapid.Int64Range(0, 50_000_000).Draw(rt, "price"),
		}
		it.NetAmount = rapid.Int64Range(0, int64(it.Qty)*it.UnitPrice).Draw(rt, "net")
		if rapid.IntRange(0, 3).Draw(rt, "zeroed") == 0 {
			it.NetAmount = 0
		}
		if rapid.IntRange(0, 5).Draw(rt, "skipped") == 0 {
			s.SkipVariantIDs = append(s.SkipVariantIDs, it.VariantID)
		} else {
			want += it.NetAmount
		}
		o.Items = append(o.Items, it)
	}
	return o, s, want
}

// checkLines: số dòng đánh liên tục từ 1, số lượng dương, dòng hàng không âm tiền.
func checkLines(rt *rapid.T, b Built) {
	var no int32
	for _, l := range b.Lines {
		no++
		if l.LineNo != no || l.Qty < 1 || (l.Kind == LineItem && l.Amount < 0) {
			rt.Fatalf("dòng %d sai: %+v", no, l)
		}
	}
}

// Quy luật: với mọi đơn và mọi cài đặt, tổng tiền các dòng bằng đúng tổng hóa đơn, và bằng tiền khách trả cho các dòng
// không bị bỏ cộng phí vận chuyển (khi cài đặt đưa phí vào hóa đơn); hóa đơn không xuất thì không có dòng nào.
func TestBuild_SumsToTotal(t *testing.T) {
	t.Parallel()
	rapid.Check(t, func(rt *rapid.T) {
		o, s, want := drawOrder(rt)
		b := build(o, s, nil, nil)
		if lineSum(b) != b.Total {
			rt.Fatalf("tổng dòng %d khác tổng hóa đơn %d", lineSum(b), b.Total)
		}
		if b.Status == StatusSkipped {
			if len(b.Lines) != 0 {
				rt.Fatalf("hóa đơn không xuất còn dòng: %+v", b.Lines)
			}
			return
		}
		if s.Ship != ShipNone {
			want += o.ShippingFee
		}
		if b.Total != want {
			rt.Fatalf("tổng hóa đơn %d, muốn %d (zero=%s ship=%s)", b.Total, want, s.Zero, s.Ship)
		}
		checkLines(rt, b)
	})
}
