package cash_test

import (
	"bytes"
	"slices"
	"testing"
	"time"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/cash/internal/formats"
	"elimaz.com.vn/crm/internal/modules/cash/internal/statement"
	"elimaz.com.vn/crm/internal/platform/xlsx"
)

// Tệp mẫu tải về phải đọc lại được bằng chính bộ đọc của elimaz_v1 (cùng giới hạn như lệnh đọc tệp): đúng 1 dòng (dòng
// ví dụ), không lỗi, đúng số của ví dụ và thực nhận = COD − phí − phí khác.
func TestTemplate_ParsesBack(t *testing.T) {
	t.Parallel()
	body, err := cash.StatementTemplate()
	if err != nil {
		t.Fatal(err)
	}
	lines, err := statement.Parse(body, formats.ElimazV1(), statement.DefaultLimits())
	if err != nil {
		t.Fatalf("bộ đọc elimaz_v1 không đọc được tệp mẫu: %v", err)
	}
	if len(lines) != 1 {
		t.Fatalf("tệp mẫu có %d dòng, mong 1", len(lines))
	}
	l := lines[0]
	paid := time.Date(2026, 12, 30, 0, 0, 0, 0, time.UTC)
	if l.TrackingCode != "VD000000001" || l.COD != 500000 || l.Fee != 30000 || l.OtherFee != 0 || l.Net != 470000 ||
		!l.PaidOn.Equal(paid) || l.Net != l.COD-l.Fee-l.OtherFee {
		t.Errorf("dòng ví dụ đọc lại: %+v", l)
	}
}

// Tiêu đề của tệp mẫu là đúng tên cột của định dạng elimaz_v1, theo thứ tự mã vận đơn, tiền COD, phí vận chuyển, phí
// khác, thực nhận, ngày chuyển; mọi cột bắt buộc của định dạng đều có trong tệp mẫu và mỗi cột của định dạng có đúng
// một lần.
func TestTemplate_HeadersMatchFormat(t *testing.T) {
	t.Parallel()
	f := formats.ElimazV1()
	fields := cash.StatementTemplateFields()
	var want []string
	for _, field := range fields {
		want = append(want, f.Columns[field][0])
	}
	if !slices.Equal(want, []string{"ma_van_don", "tien_cod", "phi_van_chuyen", "phi_khac", "thuc_nhan", "ngay_chuyen"}) {
		t.Errorf("thứ tự cột của tệp mẫu: %v", want)
	}
	for _, r := range f.Required {
		if !slices.Contains(fields, r) {
			t.Errorf("tệp mẫu thiếu cột bắt buộc %s", r)
		}
	}
	if len(fields) != len(f.Columns) {
		t.Errorf("tệp mẫu có %d cột, định dạng có %d", len(fields), len(f.Columns))
	}
	body, err := cash.StatementTemplate()
	if err != nil {
		t.Fatal(err)
	}
	rows, err := xlsx.ReadRows(bytes.NewReader(body), int64(len(body)), xlsx.Limits{MaxBytes: 1 << 20, MaxRows: 10, MaxUnzipped: 10 << 20, MaxCellChars: 100})
	if err != nil || len(rows) != 2 {
		t.Fatalf("đọc tệp mẫu: %d dòng, %v; mong tiêu đề và một dòng ví dụ", len(rows), err)
	}
	if !slices.Equal(rows[0].Cells, want) {
		t.Errorf("dòng tiêu đề của tệp: %v, mong %v", rows[0].Cells, want)
	}
}
