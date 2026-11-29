package order_test

import (
	"bytes"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/xuri/excelize/v2"

	"elimaz.com.vn/crm/internal/modules/catalog/catalogtest"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Mẫu bảng tính đơn dự phòng (kế hoạch M7, Task 268 Step 1): ba trang; 300 Mã dòng khác nhau đúng dạng; tên sản phẩm
// =HYPERLINK("x") hiện ở trang "Mã hàng" là văn bản '=HYPERLINK("x") (không thành công thức); biến thể ngừng bán
// không có trong trang; tên tệp theo ngày giờ Việt Nam. Mô hình đe dọa M7 (B6): trang "Đơn" chỉ có Mã dòng, mọi ô khác
// trống; không trang nào chứa tên, SĐT, địa chỉ của khách và đơn đã có.
func TestFallbackTemplate_ThreeSheetsCodesAndSanitizedNames(t *testing.T) {
	t.Parallel()
	e := newOrderEnv(t)
	sold := e.variant(150_000, 5)
	stopped := e.variant(90_000, 0)
	in := e.input(0, item(sold, 1))
	in.ShipAddress = order.ShipAddress{Name: "Khách Mẫu Thử", Phone: logging.Phone("0912345678"), Line: "77 Đường Mẫu Thử"}
	e.mustCreate(in)
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		catalogtest.Discontinue(t, tx, e.seller, stopped)
		_, err := tx.Exec(t.Context(), `UPDATE catalog.products SET name = $1 WHERE id = $2`, `=HYPERLINK("x")`,
			e.shop.Product(e.seller))
		return err //nolint:wrapcheck // test
	})
	now := time.Date(2026, 11, 29, 18, 30, 0, 0, time.UTC) // 01:30 ngày 30/11 giờ Việt Nam
	var body []byte
	if err := e.app(func(tx pgx.Tx) error {
		var err error
		body, err = order.BuildFallbackTemplate(t.Context(), tx, now, order.FallbackTemplateRows)
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatalf("BuildFallbackTemplate: %v", err)
	}
	if got := order.FallbackTemplateName(now); got != "don-du-phong-20261130.xlsx" {
		t.Errorf("tên tệp %q", got)
	}
	f, err := excelize.OpenReader(bytes.NewReader(body))
	if err != nil {
		t.Fatalf("mở mẫu: %v", err)
	}
	defer func() { _ = f.Close() }()
	var visible []string // trang ẩn _lists giữ danh sách chọn của cột Kênh (xlsx.Sheet.Lists)
	for _, name := range f.GetSheetList() {
		if ok, _ := f.GetSheetVisible(name); ok {
			visible = append(visible, name)
		}
	}
	if !slices.Equal(visible, []string{order.FallbackSheetOrders, order.FallbackSheetSKUs, order.FallbackSheetGuide}) {
		t.Fatalf("trang hiện %v", visible)
	}
	checkOrderSheet(t, f)
	if sheet, pii := sheetWith(t, f, "Khách Mẫu Thử", "912345678", "Đường Mẫu Thử", "Chị Lan"); sheet != "" {
		t.Fatalf("trang %s chứa dữ liệu khách %q", sheet, pii)
	}
	skus, err := f.GetRows(order.FallbackSheetSKUs)
	if err != nil {
		t.Fatal(err)
	}
	if len(skus) != 2 {
		t.Fatalf("trang Mã hàng mong tiêu đề + 1 biến thể bán được, có %v", skus)
	}
	if got := skus[1]; got[1] != `'=HYPERLINK("x")` || got[4] != "150000" {
		t.Errorf("dòng mã hàng %v: tên phải là văn bản '=HYPERLINK(\"x\"), giá 150000", got)
	}
	if fm, _ := f.GetCellFormula(order.FallbackSheetSKUs, "B2"); fm != "" {
		t.Errorf("ô tên có công thức %q", fm)
	}
}

// checkOrderSheet: trang "Đơn" có đúng tiêu đề của mẫu và FallbackTemplateRows dòng, mỗi dòng chỉ có một Mã dòng
// DP-261130-<8 ký tự base32>, các mã khác nhau, mọi ô khác trống.
func checkOrderSheet(t *testing.T, f *excelize.File) {
	t.Helper()
	rows, err := f.GetRows(order.FallbackSheetOrders)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(rows[0], order.FallbackOrderHeader()) {
		t.Errorf("tiêu đề trang Đơn %v", rows[0])
	}
	codeRe := regexp.MustCompile(`^DP-261130-[A-Z2-7]{8}$`)
	seen := map[string]bool{}
	for _, r := range rows[1:] {
		if len(r) == 0 || !codeRe.MatchString(r[0]) || strings.Join(r[1:], "") != "" {
			t.Fatalf("dòng mẫu phải chỉ có một Mã dòng đúng dạng: %v", r)
		}
		seen[r[0]] = true
	}
	if len(rows)-1 != order.FallbackTemplateRows || len(seen) != order.FallbackTemplateRows {
		t.Errorf("mong %d Mã dòng khác nhau, có %d dòng, %d mã", order.FallbackTemplateRows, len(rows)-1, len(seen))
	}
}

// sheetWith trả trang đầu tiên (và chuỗi) của f có một ô chứa một trong needles; không có → "".
func sheetWith(t *testing.T, f *excelize.File, needles ...string) (sheet, needle string) {
	t.Helper()
	for _, name := range f.GetSheetList() {
		rows, err := f.GetRows(name)
		if err != nil {
			t.Fatal(err)
		}
		cells := ""
		for _, r := range rows {
			cells += strings.Join(r, "\x00") + "\x00"
		}
		for _, n := range needles {
			if strings.Contains(cells, n) {
				return name, n
			}
		}
	}
	return "", ""
}
