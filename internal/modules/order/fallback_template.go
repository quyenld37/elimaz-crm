package order

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base32"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/order/internal/store"
	"elimaz.com.vn/crm/internal/platform/xlsx"
)

// Mẫu bảng tính đơn dự phòng (kế hoạch M7, Task 268 = M7-23; 06 mục 6): khi CRM gặp sự cố những ngày đầu, nhân viên ghi
// đơn vào tệp này, CRM chạy lại thì nhập lại (fallback_import.go). Ba trang: "Đơn" (trang đầu, trang được nhập lại; mỗi
// dòng có sẵn một Mã dòng — khóa chống trùng đơn), "Mã hàng" (biến thể bán được của người bán mặc định), "Hướng dẫn".

// Tiêu đề cột của trang "Đơn" (theo thứ tự).
const (
	colRowCode     = "Mã dòng"
	colTime        = "Ngày giờ"
	colChannel     = "Kênh"
	colPage        = "Page"
	colName        = "Tên người nhận"
	colPhone       = "SĐT"
	colAddress     = "Địa chỉ"
	colProvince    = "Tỉnh/Thành"
	colDistrict    = "Quận/Huyện"
	colWard        = "Phường/Xã"
	colSKU         = "Mã hàng (SKU)"
	colQty         = "Số lượng"
	colPrice       = "Giá bán"
	colLineDisc    = "Giảm dòng"
	colShipFee     = "Phí ship báo khách"
	colCOD         = "Thu hộ (COD)"
	colNote        = "Ghi chú"
	colCarrier     = "Hãng"
	colTrackingNum = "Mã vận đơn (nếu tạo ở cổng hãng)"
)

// Tên trang của mẫu.
const (
	FallbackSheetOrders = "Đơn"
	FallbackSheetSKUs   = "Mã hàng"
	FallbackSheetGuide  = "Hướng dẫn"
)

// FallbackTemplateRows là số dòng có sẵn Mã dòng của mẫu.
const FallbackTemplateRows = 300

// maxTemplateRows chặn tham số rows của BuildFallbackTemplate.
const maxTemplateRows = 2000

// rowCodeRandomBytes: 5 byte ngẫu nhiên = 8 ký tự base32.
const rowCodeRandomBytes = 5

// FallbackOrderHeader là dòng tiêu đề của trang "Đơn", theo thứ tự cột.
func FallbackOrderHeader() []string {
	return []string{
		colRowCode, colTime, colChannel, colPage, colName, colPhone, colAddress, colProvince, colDistrict, colWard, colSKU,
		colQty, colPrice, colLineDisc, colShipFee, colCOD, colNote, colCarrier, colTrackingNum,
	}
}

// fallbackRequiredHeader là các cột tệp nhập lại phải có (cột khác tùy; QĐ-268-8).
func fallbackRequiredHeader() []string {
	return []string{colRowCode, colName, colPhone, colAddress, colSKU, colQty}
}

// FallbackTemplateName là tên tệp mẫu tải về: don-du-phong-<yyyymmdd>.xlsx theo giờ Việt Nam.
func FallbackTemplateName(now time.Time) string {
	return "don-du-phong-" + now.In(vietnamZone()).Format("20060102") + ".xlsx"
}

func vietnamZone() *time.Location { return time.FixedZone("ICT", 7*3600) }

// BuildFallbackTemplate dựng tệp .xlsx mẫu (ba trang) trong tx của tenant: rows dòng (1…2000) có sẵn Mã dòng
// DP-<yymmdd>-<8 ký tự base32 ngẫu nhiên> khác nhau; trang "Mã hàng" liệt kê SKU, tên, màu, size, giá của mọi biến thể
// bán được của người bán mặc định (mọi ô chữ qua xlsx.Sanitize của xlsx.Write: không ô nào thành công thức).
func BuildFallbackTemplate(ctx context.Context, tx pgx.Tx, now time.Time, rows int) ([]byte, error) {
	if rows < 1 || rows > maxTemplateRows {
		return nil, fmt.Errorf("%w: số dòng mẫu %d", ErrInvalidInput, rows)
	}
	seller, err := catalog.DefaultSeller(ctx, tx)
	if err != nil {
		return nil, fmt.Errorf("người bán của mẫu đơn dự phòng: %w", err)
	}
	vs, err := store.New(tx).FallbackSellableVariants(ctx, seller)
	if err != nil {
		return nil, fmt.Errorf("đọc mã hàng của mẫu: %w", err)
	}
	codes, err := newRowCodes(now, rows)
	if err != nil {
		return nil, err
	}
	orders := xlsx.Sheet{
		Name: FallbackSheetOrders, Header: FallbackOrderHeader(),
		Lists: map[string][]string{colChannel: {ChannelFacebook, ChannelWeb, ChannelManual}},
	}
	for _, c := range codes {
		orders.Rows = append(orders.Rows, []any{c})
	}
	skus := xlsx.Sheet{Name: FallbackSheetSKUs, Header: []string{"SKU", "Tên", "Màu", "Size", "Giá"}}
	for _, v := range vs {
		skus.Rows = append(skus.Rows, []any{v.Sku, v.ProductName, v.Color, v.Size, strconv.FormatInt(v.Price, 10)})
	}
	guide := xlsx.Sheet{Name: FallbackSheetGuide, Header: []string{"Hướng dẫn"}}
	for line := range strings.SplitSeq(fallbackGuideText, "\n") {
		guide.Rows = append(guide.Rows, []any{line})
	}
	var buf bytes.Buffer
	if err := xlsx.Write(&buf, []xlsx.Sheet{orders, skus, guide}); err != nil {
		return nil, fmt.Errorf("ghi mẫu đơn dự phòng: %w", err)
	}
	return buf.Bytes(), nil
}

// newRowCodes sinh n Mã dòng khác nhau DP-<yymmdd>-<8 ký tự base32>.
func newRowCodes(now time.Time, n int) ([]string, error) {
	prefix := "DP-" + now.In(vietnamZone()).Format("060102") + "-"
	seen := make(map[string]bool, n)
	out := make([]string, 0, n)
	b := make([]byte, rowCodeRandomBytes)
	for len(out) < n {
		if _, err := rand.Read(b); err != nil {
			return nil, fmt.Errorf("sinh mã dòng: %w", err)
		}
		c := prefix + base32.StdEncoding.EncodeToString(b)
		if !seen[c] {
			seen[c] = true
			out = append(out, c)
		}
	}
	return out, nil
}

// fallbackGuideText là nội dung trang "Hướng dẫn", mỗi dòng một ô.
const fallbackGuideText = `Dùng bảng này khi CRM không vào được. Khi CRM chạy lại: Đơn → Bảng tính dự phòng → Nhập lại tệp.
Mỗi đơn dùng một Mã dòng có sẵn ở cột A, không sửa, không tự đặt mã. Hết dòng thì tải mẫu mới.
Đơn nhiều món: mỗi món một dòng, chép cùng Mã dòng; thông tin người nhận chỉ cần ghi ở dòng đầu.
Mã hàng (SKU) lấy ở trang "Mã hàng". Số lượng 1–99. Tiền ghi số nguyên đồng, không dấu chấm.
Kênh: facebook, web hoặc manual (trống là manual).
CRM tính tiền theo giá hiện hành; giá, COD trên bảng khác CRM sẽ được ghi vào ghi chú của đơn để soát.
Đơn nhập lại ở trạng thái Mới, chưa chốt: kiểm tỉnh/xã rồi chốt như đơn thường.
Đã tạo vận đơn ở cổng hãng: ghi Hãng và Mã vận đơn; sau khi nhập, gắn mã ở màn nhập mã vận đơn tay.
Nhập lại cùng một tệp hai lần bị từ chối; chép đơn sang tệp khác cũng không tạo đơn trùng.`
