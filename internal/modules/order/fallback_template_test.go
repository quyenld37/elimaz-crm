package order_test

import (
	"bytes"
	"regexp"
	"slices"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/xuri/excelize/v2"

	"elimaz.com.vn/crm/internal/modules/catalog/catalogtest"
	"elimaz.com.vn/crm/internal/modules/order"
)

// Mẫu bảng tính đơn dự phòng (kế hoạch M7, Task 268 Step 1): ba trang; 300 Mã dòng khác nhau đúng dạng; tên sản phẩm
// =HYPERLINK("x") hiện ở trang "Mã hàng" là văn bản '=HYPERLINK("x") (không thành công thức); biến thể ngừng bán
// không có trong trang; tên tệp theo ngày giờ Việt Nam.
func TestFallbackTemplate_ThreeSheetsCodesAndSanitizedNames(t *testing.T) {
	t.Parallel()
	e := newOrderEnv(t)
	e.variant(150_000, 0)
	stopped := e.variant(90_000, 0)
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
		if len(r) == 0 || !codeRe.MatchString(r[0]) {
			t.Fatalf("Mã dòng sai dạng: %v", r)
		}
		seen[r[0]] = true
	}
	if len(rows)-1 != order.FallbackTemplateRows || len(seen) != order.FallbackTemplateRows {
		t.Errorf("mong %d Mã dòng khác nhau, có %d dòng, %d mã", order.FallbackTemplateRows, len(rows)-1, len(seen))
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
