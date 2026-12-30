package invoice

import (
	"fmt"
	"log/slog"
	"math/big"
	"slices"
	"strings"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/platform/logging"
)

// Dựng nội dung hóa đơn từ đơn hàng (plan hoa-don-dien-tu-may-chu, PR HD-3). build là hàm thuần: cùng đầu vào cho cùng
// kết quả, không đọc database, không đọc đồng hồ. Tổng tiền các dòng luôn bằng đúng Built.Total.

// Trạng thái hóa đơn (CHECK của migration 0902). HD-3 chỉ ghi todo, draft, skipped; issuing, issued là của HD-4.
const (
	StatusTodo    = "todo"    // Cần xử lý: vi phạm một luật chặn, kèm Reason
	StatusDraft   = "draft"   // Hóa đơn nháp
	StatusIssuing = "issuing" // Đang phát hành
	StatusIssued  = "issued"  // Đã phát hành
	StatusSkipped = "skipped" // Không xuất hóa đơn
)

// Lý do hóa đơn nằm ở Cần xử lý, theo thứ tự xét. ReasonNoTaxCode là của hóa đơn điều chỉnh (HD-5).
const (
	ReasonNoName        = "noName"
	ReasonNoUnit        = "noUnit"
	ReasonBelowCost     = "belowCost"
	ReasonNegativeStock = "negativeStock"
	ReasonZeroTotal     = "zeroTotal"
	ReasonNoBuyer       = "noBuyer"
	ReasonNoTaxCode     = "noTaxCode"
)

// Loại dòng hóa đơn.
const (
	LineItem     = "item"     // dòng hàng
	LineShipping = "shipping" // dòng "Phí vận chuyển"
	LineDiscount = "discount" // dòng chiết khấu đi kèm dòng 0đ xuất nguyên giá
)

const (
	shippingLineName = "Phí vận chuyển"
	shippingLineUnit = "Lần"
	discountLineName = "Chiết khấu thương mại"
	payTextTM        = "TM"
	payTextCK        = "CK"
	payTextTMCK      = "TM / CK"
	fixHint          = " rồi bấm Tạo lại hóa đơn điện tử."
)

// orderFacts là phần của đơn mà build đọc. Customer* là người nhận của đơn, thay vào từ khóa của mẫu người mua.
type orderFacts struct {
	Code                                         string
	Items                                        []orderItem
	ShippingFee, CODAmount, PrepaidTotal         int64
	CustomerName, CustomerPhone, CustomerAddress string
}

// orderItem là một dòng đơn: Name, SKU là bản chụp lúc đặt; UnitPrice là giá niêm yết lúc đặt; NetAmount là tiền khách
// trả cho cả dòng sau mọi giảm giá.
type orderItem struct {
	ID, VariantID        uuid.UUID // ID: mã dòng đơn
	Name, SKU            string
	Qty                  int32
	UnitPrice, NetAmount int64
}

// variantFacts là điều build cần biết về một sản phẩm (màu, size) lúc dựng. InvoiceName rỗng: chưa ghép.
type variantFacts struct {
	InvoiceName, ProductName, ProductCode, Unit string
	CostPrice                                   int64
	NegativeStock                               bool
}

// Line là một dòng hóa đơn đã dựng. VariantID, OrderItemID (dòng đơn của dòng hàng) nil ở dòng phí vận chuyển, chiết
// khấu. Amount là tiền của cả dòng; UnitPrice = Amount chia Qty, làm tròn xuống (phần lẻ nằm trong Amount). Dòng của hóa
// đơn điều chỉnh giảm: LineNo là số dòng của hóa đơn gốc mà nó giảm, Qty là số lượng giảm, Amount âm, UnitPrice chép từ
// dòng gốc.
type Line struct {
	LineNo            int32
	Kind              string
	VariantID         *uuid.UUID
	OrderItemID       *uuid.UUID
	Code, Name, Unit  string
	Qty               int32
	UnitPrice, Amount int64
}

// Buyer là người mua ghi trên hóa đơn: dữ liệu cá nhân, không ghi log, audit.
type Buyer struct {
	Name    string
	Phone   logging.Phone
	Address logging.Address
	TaxCode string
}

// LogValue che toàn bộ người mua khi bị ghi log.
func (Buyer) LogValue() slog.Value { return logging.Secret("").LogValue() }

// Built là kết quả dựng: Status là draft, todo (kèm Reason, ErrorText) hoặc skipped (kèm ErrorText).
type Built struct {
	Status, Reason, ErrorText string
	Lines                     []Line
	Total                     int64
	Buyer                     Buyer
	PayMethod                 string
}

// build dựng hóa đơn của đơn o theo cài đặt s. vs là sản phẩm của các dòng đơn (thiếu: sản phẩm đã mất khỏi danh mục,
// coi như chưa ghép, chưa có đơn vị tính); b là thông tin xuất hóa đơn của đơn (nil: chưa điền). Thứ tự: bỏ sản phẩm
// không xuất, xử lý dòng 0đ, đơn giá, phí vận chuyển, tên và mã, luật chặn, người mua.
func build(o orderFacts, s Settings, vs map[uuid.UUID]variantFacts, b *OrderBuyer) Built {
	out := Built{Buyer: buyerOf(o, s, b), PayMethod: payMethod(o, s)}
	items := slices.DeleteFunc(slices.Clone(o.Items), func(it orderItem) bool {
		return slices.Contains(s.SkipVariantIDs, it.VariantID)
	})
	lines := itemLines(items, s, vs)
	if len(lines) == 0 {
		out.Status, out.ErrorText = StatusSkipped, "Đơn không có sản phẩm nào cần xuất hóa đơn."
		return out
	}
	lines = withShipping(lines, o.ShippingFee, s.Ship)
	for i := range lines {
		lines[i].LineNo = int32(i + 1)
		out.Total += lines[i].Amount
	}
	out.Lines, out.Status = lines, StatusDraft
	if reason, text := firstViolation(items, s, vs, out); reason != "" {
		out.Status, out.Reason, out.ErrorText = StatusTodo, reason, text
	}
	return out
}

// itemLines dựng dòng hàng: dòng 0đ theo s.Zero (giữ kèm hậu tố, bỏ, hoặc xuất nguyên giá kèm dòng chiết khấu bằng đúng
// số đó); dòng có tiền giữ nguyên tiền khách trả của dòng.
func itemLines(items []orderItem, s Settings, vs map[uuid.UUID]variantFacts) []Line {
	lines := make([]Line, 0, len(items))
	for _, it := range items {
		v := vs[it.VariantID]
		id, item := it.VariantID, it.ID
		l := Line{
			Kind: LineItem, VariantID: &id, OrderItemID: &item, Code: lineCode(it, v, s), Name: lineName(it, v, s), Unit: v.Unit,
			Qty: max(it.Qty, 1), Amount: max(it.NetAmount, 0),
		}
		full := int64(l.Qty) * max(it.UnitPrice, 0)
		switch {
		case l.Amount > 0:
		case s.Zero == ZeroHide:
			continue
		case s.Zero == ZeroFull && full > 0:
			l.Amount = full
			l.UnitPrice = l.Amount / int64(l.Qty)
			lines = append(lines, l, Line{Kind: LineDiscount, Name: discountLineName, Qty: 1, UnitPrice: -full, Amount: -full})
			continue
		case s.Zero == ZeroShow && s.ZeroSuffix != "":
			l.Name += " (" + s.ZeroSuffix + ")"
		}
		l.UnitPrice = l.Amount / int64(l.Qty)
		lines = append(lines, l)
	}
	if !slices.ContainsFunc(lines, func(l Line) bool { return l.Kind == LineItem }) {
		return nil
	}
	return lines
}

// lineName: tên xuất hóa đơn đã ghép; chưa ghép thì tên sản phẩm cha (s.ParentName) hoặc tên chụp trên dòng đơn.
func lineName(it orderItem, v variantFacts, s Settings) string {
	switch {
	case v.InvoiceName != "":
		return v.InvoiceName
	case s.ParentName && v.ProductName != "":
		return v.ProductName
	}
	return it.Name
}

// lineCode: mã sản phẩm cha (s.ParentCode) hoặc SKU chụp trên dòng đơn.
func lineCode(it orderItem, v variantFacts, s Settings) string {
	if s.ParentCode && v.ProductCode != "" {
		return v.ProductCode
	}
	return it.SKU
}

// withShipping đưa phí vận chuyển khách trả vào hóa đơn theo mode: none bỏ, line thêm một dòng, spread chia vào các
// dòng hàng theo tỷ lệ tiền (phần dư dồn dòng hàng cuối; mọi dòng hàng 0đ thì dồn cả vào dòng cuối).
func withShipping(lines []Line, fee int64, mode string) []Line {
	if fee <= 0 || mode == ShipNone {
		return lines
	}
	if mode == ShipLine {
		return append(lines, Line{Kind: LineShipping, Name: shippingLineName, Unit: shippingLineUnit, Qty: 1, UnitPrice: fee, Amount: fee})
	}
	var weight int64
	last := -1
	for i, l := range lines {
		if l.Kind == LineItem {
			weight += l.Amount
			last = i
		}
	}
	left := fee
	for i := range lines {
		if lines[i].Kind != LineItem {
			continue
		}
		share := left
		if i != last {
			share = mulDiv(fee, lines[i].Amount, weight)
		}
		left -= share
		lines[i].Amount += share
		lines[i].UnitPrice = lines[i].Amount / int64(lines[i].Qty)
	}
	return lines
}

// mulDiv trả a × b ÷ c làm tròn xuống, không tràn ở phép nhân. c ≤ 0 → 0.
func mulDiv(a, b, c int64) int64 {
	if c <= 0 {
		return 0
	}
	p := new(big.Int).Mul(big.NewInt(a), big.NewInt(b))
	return p.Quo(p, big.NewInt(c)).Int64()
}

// firstViolation trả luật chặn đầu tiên bị vi phạm theo thứ tự noName, noUnit, belowCost, negativeStock, zeroTotal (chỉ
// luật đang bật), rồi noBuyer (luôn xét); "" khi không vi phạm. Dòng 0đ không xét belowCost: đã có cách xử lý riêng.
func firstViolation(items []orderItem, s Settings, vs map[uuid.UUID]variantFacts, out Built) (reason, text string) {
	rules := []struct {
		on     bool
		reason string
		hit    func(orderItem, variantFacts) bool
		text   string
	}{
		{
			s.Block.NoName, ReasonNoName, func(_ orderItem, v variantFacts) bool { return v.InvoiceName == "" },
			"chưa ghép tên xuất hóa đơn. Ghép ở tab Sản phẩm" + fixHint,
		},
		{
			s.Block.NoUnit, ReasonNoUnit, func(_ orderItem, v variantFacts) bool { return v.Unit == "" },
			"chưa có đơn vị tính. Thêm đơn vị tính cho sản phẩm" + fixHint,
		},
		{s.Block.BelowCost, ReasonBelowCost, func(it orderItem, v variantFacts) bool {
			return it.NetAmount > 0 && it.NetAmount < int64(it.Qty)*v.CostPrice
		}, "có giá bán nhỏ hơn giá nhập. Kiểm tra lại giá" + fixHint},
		{
			s.Block.NegativeStock, ReasonNegativeStock, func(_ orderItem, v variantFacts) bool { return v.NegativeStock },
			"đang tồn âm. Nhập kho cho đủ" + fixHint,
		},
	}
	for _, r := range rules {
		if !r.on {
			continue
		}
		for _, it := range items {
			if it.NetAmount <= 0 && s.Zero == ZeroHide {
				continue // dòng đã bỏ khỏi hóa đơn
			}
			if r.hit(it, vs[it.VariantID]) {
				return r.reason, fmt.Sprintf("Sản phẩm %q %s", it.Name, r.text)
			}
		}
	}
	switch {
	case s.Block.ZeroTotal && out.Total == 0:
		return ReasonZeroTotal, "Tổng tiền hóa đơn bằng 0đ."
	case out.Buyer.Name == "":
		return ReasonNoBuyer, "Chưa có thông tin tên người mua. Điền ở tab Xuất hóa đơn của đơn hoặc ở Cài đặt" + fixHint
	}
	return "", ""
}

// buyerOf: thông tin nhân viên điền cho đơn khi khách lấy hóa đơn; không thì mẫu mặc định của cài đặt với từ khóa
// ORDER_ID, CUSTOMER_NAME, CUSTOMER_MOBILE, CUSTOMER_ADDRESS thay bằng mã đơn và người nhận của đơn.
func buyerOf(o orderFacts, s Settings, b *OrderBuyer) Buyer {
	if b != nil && b.WantsInvoice {
		return Buyer{Name: b.Name, Phone: b.Phone, Address: b.Address, TaxCode: b.TaxCode}
	}
	// SĐT khách chỉ được thay vào ô SĐT (ô được che theo quyền xem SĐT): ở ô tên, ô địa chỉ từ khóa CUSTOMER_MOBILE giữ
	// nguyên chữ, kể cả với cài đặt lưu từ trước khi Validate từ chối nó.
	words := []string{"ORDER_ID", o.Code, "CUSTOMER_NAME", o.CustomerName, "CUSTOMER_ADDRESS", o.CustomerAddress}
	fill := strings.NewReplacer(words...)
	fillPhone := strings.NewReplacer(append(words, keywordMobile, o.CustomerPhone)...)
	return Buyer{
		Name:    strings.TrimSpace(fill.Replace(s.BuyerName)),
		Phone:   logging.Phone(strings.TrimSpace(fillPhone.Replace(s.BuyerPhone))),
		Address: logging.Address(strings.TrimSpace(fill.Replace(s.BuyerAddress))),
	}
}

// payMethod là hình thức thanh toán ghi trên hóa đơn; kiểu tự động suy từ tiền của đơn: còn thu hộ → TM, đã trả trước
// → CK, cả hai (hoặc không có số nào) → TM / CK.
func payMethod(o orderFacts, s Settings) string {
	switch {
	case s.Pay == PayTM, s.Pay == PayAuto && o.CODAmount > 0 && o.PrepaidTotal <= 0:
		return payTextTM
	case s.Pay == PayCK, s.Pay == PayAuto && o.PrepaidTotal > 0 && o.CODAmount <= 0:
		return payTextCK
	}
	return payTextTMCK
}
