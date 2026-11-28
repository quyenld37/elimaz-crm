package order

import (
	"fmt"
	"maps"
	"math"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/xlsx"
)

// Mã lỗi một đơn của bảng tính dự phòng (FallbackImportRow.ErrorCodes; mô tả ở FallbackImportRow của openapi).
const (
	FallbackErrInvalidPhone   = "invalid_phone"
	FallbackErrMissingName    = "missing_name"
	FallbackErrMissingAddress = "missing_address"
	FallbackErrMissingRowCode = "missing_row_code"
	FallbackErrInvalidCell    = "invalid_cell"
	FallbackErrUnknownSKU     = "unknown_sku"
	FallbackErrNotSellable    = "not_sellable"
	FallbackErrOutOfStock     = "out_of_stock"
	FallbackErrInvalidQty     = "invalid_qty"
	FallbackErrInvalidAmount  = "invalid_amount"
	FallbackErrDiscount       = "line_discount_exceeds"
	FallbackErrInvalidChannel = "invalid_channel"
	FallbackErrRejected       = "order_rejected"
)

// Giới hạn của một đơn trong tệp.
const (
	maxFallbackQty      = 99
	maxRowCodeRunes     = 64
	fallbackNoteSpacing = "\n"
)

// fallbackLine là một dòng hàng đọc từ tệp (ô thô, kiểm ở validate).
type fallbackLine struct {
	row                 int
	sku, qty, price, ld string
}

// fallbackOrder là một đơn (một Mã dòng) gom từ các dòng của tệp; thông tin người nhận lấy từ dòng đầu.
type fallbackOrder struct {
	code     string
	firstRow int
	head     map[string]string // ô của dòng đầu
	lines    []fallbackLine
	badCell  bool
	noCode   bool
}

// cell là ô col của dòng đầu, đã bỏ khoảng trắng hai đầu.
func (o fallbackOrder) cell(col string) string { return strings.TrimSpace(o.head[col]) }

// needsTracking: tệp có mã vận đơn cho đơn này.
func (o fallbackOrder) needsTracking() bool { return o.cell(colTrackingNum) != "" }

// groupFallbackRows gom các dòng của trang "Đơn" theo Mã dòng (theo thứ tự dòng đầu). Dòng không SKU bị bỏ; đơn không
// dòng nào có SKU bị bỏ, không tính (dòng mẫu chưa dùng). Dòng có SKU mà không Mã dòng thành một đơn lỗi riêng
// missing_row_code (mã "(dòng N)"). Dòng có ô lỗi (công thức, quá dài) đánh dấu đơn invalid_cell.
func groupFallbackRows(rows []xlsx.Row, cellErrs []xlsx.CellError) []fallbackOrder {
	bad := map[int]bool{}
	for _, ce := range cellErrs {
		bad[ce.Row] = true
	}
	byCode := map[string]int{}
	var out []fallbackOrder
	for _, r := range rows {
		code := strings.TrimSpace(r.Cells[colRowCode])
		sku := strings.TrimSpace(r.Cells[colSKU])
		if sku == "" && !bad[r.Number] {
			continue
		}
		noCode := code == "" || !validRowCode(code)
		if noCode {
			code = fmt.Sprintf("(dòng %d)", r.Number)
		}
		i, ok := byCode[code]
		if !ok {
			i = len(out)
			byCode[code] = i
			out = append(out, fallbackOrder{code: code, firstRow: r.Number, head: r.Cells, noCode: noCode})
		}
		o := &out[i]
		o.badCell = o.badCell || bad[r.Number]
		if sku != "" {
			o.lines = append(o.lines, fallbackLine{
				row: r.Number, sku: strings.ToUpper(sku), qty: r.Cells[colQty], price: r.Cells[colPrice], ld: r.Cells[colLineDisc],
			})
		}
	}
	// Dòng chỉ có ô lỗi mà không SKU nào hợp lệ vẫn là đơn lỗi (không bỏ im lặng).
	return slices.DeleteFunc(out, func(o fallbackOrder) bool { return len(o.lines) == 0 && !o.badCell })
}

// fallbackVariant là biến thể của người bán tra theo SKU.
type fallbackVariant struct {
	id    uuid.UUID
	price int64
}

// checkedOrder là đơn đã kiểm, sẵn cho order.Create.
type checkedOrder struct {
	channel  string
	addr     ShipAddress
	name     string
	lines    []LineInput
	shipFee  int64
	cod      *int64
	priceOff []string // SKU mà giá trên tệp khác giá CRM
}

// checkFallbackOrder kiểm một đơn của tệp (không cần database ngoài bảng SKU vs); trả đơn đã kiểm hoặc các mã lỗi
// (không trùng, theo thứ tự chữ cái).
func checkFallbackOrder(o fallbackOrder, vs map[string]fallbackVariant) (checkedOrder, []string) {
	errs := map[string]bool{}
	c := checkFallbackHead(o, errs)
	for _, l := range o.lines {
		in, priceOff, codes := checkFallbackLine(l, vs)
		for _, code := range codes {
			errs[code] = true
		}
		if len(codes) == 0 {
			c.lines = append(c.lines, in)
			if priceOff {
				c.priceOff = append(c.priceOff, l.sku)
			}
		}
	}
	if len(errs) > 0 {
		return checkedOrder{}, slices.Sorted(maps.Keys(errs))
	}
	return c, nil
}

// checkFallbackHead kiểm phần chung của đơn (dòng đầu): Mã dòng, ô lỗi, kênh, người nhận, SĐT, địa chỉ, phí ship, COD;
// ghi mã lỗi vào errs.
func checkFallbackHead(o fallbackOrder, errs map[string]bool) checkedOrder {
	if o.noCode {
		errs[FallbackErrMissingRowCode] = true
	}
	if o.badCell {
		errs[FallbackErrInvalidCell] = true
	}
	var c checkedOrder
	switch ch := strings.ToLower(o.cell(colChannel)); ch {
	case "":
		c.channel = ChannelManual
	case ChannelFacebook, ChannelWeb, ChannelManual:
		c.channel = ch
	default:
		errs[FallbackErrInvalidChannel] = true
	}
	if c.name = o.cell(colName); c.name == "" {
		errs[FallbackErrMissingName] = true
	}
	phone, err := customer.NormalizePhone(o.cell(colPhone))
	if err != nil {
		errs[FallbackErrInvalidPhone] = true
	}
	if o.cell(colAddress) == "" {
		errs[FallbackErrMissingAddress] = true
	}
	c.addr = ShipAddress{Name: c.name, Phone: phone, Line: logging.Address(addressLine(o))}
	var ok bool
	if c.shipFee, ok = optAmount(o.cell(colShipFee)); !ok {
		errs[FallbackErrInvalidAmount] = true
	}
	if s := o.cell(colCOD); s != "" {
		v, ok := optAmount(s)
		if !ok {
			errs[FallbackErrInvalidAmount] = true
		}
		c.cod = &v
	}
	return c
}

// checkFallbackLine kiểm một dòng hàng: SKU có trong người bán, số lượng 1–99, giá và giảm là số nguyên ≥ 0, giảm dòng ≤
// giá trên tệp × số lượng (khi tệp có giá). priceOff: giá trên tệp khác giá CRM.
func checkFallbackLine(l fallbackLine, vs map[string]fallbackVariant) (LineInput, bool, []string) {
	var codes []string
	v, ok := vs[l.sku]
	if !ok {
		codes = append(codes, FallbackErrUnknownSKU)
	}
	qty, okQty := wholeNumber(l.qty)
	if !okQty || qty < 1 || qty > maxFallbackQty {
		codes = append(codes, FallbackErrInvalidQty)
	}
	disc, okDisc := optAmount(l.ld)
	if !okDisc {
		codes = append(codes, FallbackErrInvalidAmount)
	}
	var priceOff bool
	if s := strings.TrimSpace(l.price); s != "" {
		price, okPrice := optAmount(s)
		switch {
		case !okPrice:
			codes = append(codes, FallbackErrInvalidAmount)
		case okQty && qty >= 1 && qty <= maxFallbackQty && disc > price*qty:
			codes = append(codes, FallbackErrDiscount)
		case ok && price != v.price:
			priceOff = true
		}
	}
	if len(codes) > 0 {
		return LineInput{}, false, codes
	}
	return LineInput{VariantID: v.id, Quantity: int32(qty), LineDiscount: disc}, priceOff, nil //nolint:gosec // ≤ 99
}

// addressLine ghép Địa chỉ, Phường/Xã, Quận/Huyện, Tỉnh/Thành (ô có giá trị) thành dòng địa chỉ (QĐ-268-5).
func addressLine(o fallbackOrder) string {
	parts := make([]string, 0, 4)
	for _, col := range []string{colAddress, colWard, colDistrict, colProvince} {
		if s := o.cell(col); s != "" {
			parts = append(parts, s)
		}
	}
	return strings.Join(parts, ", ")
}

// optAmount đọc ô tiền: trống → 0; số nguyên ≥ 0, ≤ maxMoney (ô số của Excel có thể đọc ra "150000" hay "150000.0").
// ok = false khi ô không phải số tiền.
func optAmount(s string) (int64, bool) {
	if strings.TrimSpace(s) == "" {
		return 0, true
	}
	v, ok := wholeNumber(s)
	if !ok || !money(v) {
		return 0, false
	}
	return v, true
}

// wholeNumber đọc số nguyên (dạng "7" hay "7.0"), trong ±maxMoney.
func wholeNumber(s string) (int64, bool) {
	s = strings.TrimSpace(s)
	if n, err := strconv.ParseInt(s, 10, 64); err == nil {
		return n, n >= -maxMoney && n <= maxMoney
	}
	x, err := strconv.ParseFloat(s, 64)
	if err != nil || math.IsInf(x, 0) || math.IsNaN(x) || x != math.Trunc(x) || math.Abs(x) > float64(maxMoney) {
		return 0, false
	}
	return int64(x), true
}

// fallbackNote là ghi chú nội bộ của đơn nhập lại: nguồn bản nhập và các ô không có chỗ trên đơn (giờ ghi, Page, hãng,
// mã vận đơn, ghi chú), cùng chỗ tệp khác CRM (giá, COD) để nhân viên soát (QĐ-268-4). Cắt còn maxNoteRunes ký tự.
func fallbackNote(importID uuid.UUID, o fallbackOrder, c checkedOrder, grandTotal int64) string {
	lines := []string{"Từ bảng tính dự phòng " + importID.String() + ", Mã dòng " + o.code}
	for _, f := range [...][2]string{
		{colTime, "Giờ ghi"}, {colPage, "Page"}, {colCarrier, "Hãng"}, {colTrackingNum, "Mã vận đơn"}, {colNote, "Ghi chú"},
	} {
		if s := o.cell(f[0]); s != "" {
			lines = append(lines, f[1]+": "+s)
		}
	}
	if c.cod != nil && *c.cod != grandTotal {
		lines = append(lines, fmt.Sprintf("COD trên bảng tính %d khác tổng đơn CRM %d", *c.cod, grandTotal))
	}
	if len(c.priceOff) > 0 {
		lines = append(lines, "Giá trên bảng tính khác giá CRM: "+strings.Join(c.priceOff, ", "))
	}
	note := strings.Join(lines, fallbackNoteSpacing)
	if utf8.RuneCountInString(note) > maxNoteRunes {
		note = string([]rune(note)[:maxNoteRunes])
	}
	return note
}

// validRowCode: Mã dòng không quá 64 ký tự; dài hơn coi như thiếu mã (missing_row_code).
func validRowCode(code string) bool { return utf8.RuneCountInString(code) <= maxRowCodeRunes }
