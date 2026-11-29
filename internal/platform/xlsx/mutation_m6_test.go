package xlsx_test

import (
	"encoding/xml"
	"io"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/xuri/excelize/v2"

	"elimaz.com.vn/crm/internal/platform/xlsx"
)

// Test bắt đột biến còn sống của gremlins (Task 244, M6-21; docs/mutation.md mục "Lần chạy M6").

// Biên của ký tự XML 1.0 (sanitize.go xmlChar): ký tự ngay ở biên được giữ, ngay ngoài biên bị bỏ.
func TestMutM6_SanitizeXMLCharBounds(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		r    rune
		keep bool
	}{
		{0x1F, false},
		{0x20, true},
		{0xD7FF, true},
		{0xE000, true},
		{0xFFFD, true},
		{0xFFFE, false},
		{0x10000, true},
		{0x10FFFF, true},
		{'\t', true},
		{'\n', true},
		{'\r', true},
		{0x0B, false},
	} {
		in := "a" + string(c.r) + "b"
		want := "ab"
		if c.keep {
			want = in
		}
		if got := xlsx.Sanitize(in); got != want {
			t.Errorf("Sanitize(%U) = %q, mong %q", c.r, got, want)
		}
	}
}

// unsanitize bỏ "'" trước ký tự công thức kể cả khi chuỗi chỉ còn hai byte ("'=" → "=").
func TestMutM6_UnsanitizeShortest(t *testing.T) {
	t.Parallel()
	for in, want := range map[string]string{"'=": "=", "'": "'", "'a": "'a", "'=1": "=1", "": ""} {
		if got := xlsx.UnsanitizeForTest(in); got != want {
			t.Errorf("unsanitize(%q) = %q, mong %q", in, got, want)
		}
	}
}

// Dãy "_xHHHH_" nối nhau: chỉ chữ số thập lục phân đúng (biên 0–9, a–f, A–F) và đúng dấu "_", "x" mới là dãy.
func TestMutM6_XstringChainsDigitsAndMarkers(t *testing.T) {
	t.Parallel()
	for _, d := range "09afAF" {
		s := "_x00" + string(d) + "0_x0041_"
		if got := xlsx.XstringChainsForTest(s); !slices.Equal(got, []int{6}) {
			t.Errorf("%q: %v, mong [6]", s, got)
		}
	}
	for _, d := range "/:`g@G" {
		s := "_x00" + string(d) + "0_x0041_"
		if got := xlsx.XstringChainsForTest(s); len(got) != 0 {
			t.Errorf("%q (chữ %q không phải hex): %v, mong rỗng", s, d, got)
		}
	}
	for _, s := range []string{"Ax0056_x0041_", "_y0056_x0041_", "_x0056_y0041_", "_x0056_x0041A"} {
		if got := xlsx.XstringChainsForTest(s); len(got) != 0 {
			t.Errorf("%q: %v, mong rỗng", s, got)
		}
	}
}

// Đúng excelize.MaxColumns cột vẫn mở được; thêm một cột thì lỗi.
func TestMutM6_MaxColumnsBound(t *testing.T) {
	t.Parallel()
	cols := make([]xlsx.Column, excelize.MaxColumns)
	for i := range cols {
		cols[i] = xlsx.Column{Title: "c", Kind: xlsx.KindString}
	}
	w, err := xlsx.NewWriter(io.Discard, "S", cols)
	if err != nil {
		t.Fatalf("%d cột: %v", len(cols), err)
	}
	_ = w.Close()
	if _, err := xlsx.NewWriter(io.Discard, "S", append(cols, xlsx.Column{Title: "c", Kind: xlsx.KindString})); err == nil {
		t.Error("vượt MaxColumns mà không lỗi")
	}
}

// Cột không khai độ rộng không bị đặt độ rộng 0 (cột ẩn), cột chữ không có kiểu cột; cột tiền, ngày có kiểu cột
// (định dạng số). excelize tự ghi độ rộng mặc định cho cột chỉ có kiểu.
func TestMutM6_ColumnWidthAndStyle(t *testing.T) {
	t.Parallel()
	cols := []xlsx.Column{
		{Title: "Tên", Kind: xlsx.KindString},
		{Title: "Tiền", Width: 12, Kind: xlsx.KindMoney},
		{Title: "Ngày", Kind: xlsx.KindDate},
	}
	_, b := writeBook(t, cols, [][]xlsx.Cell{{xlsx.Str("a"), xlsx.Money(1), xlsx.Date(time.Date(2026, 1, 1, 0, 0, 0, 0, vn()))}})
	sheet, _ := b.Part(sheetPart)
	var ws struct {
		Cols []struct {
			Min   string `xml:"min,attr"`
			Width string `xml:"width,attr"`
			Style string `xml:"style,attr"`
		} `xml:"cols>col"`
	}
	if err := xml.Unmarshal(sheet, &ws); err != nil {
		t.Fatal(err)
	}
	byMin := map[string][2]string{}
	for _, c := range ws.Cols {
		byMin[c.Min] = [2]string{c.Width, c.Style}
	}
	if c, ok := byMin["1"]; ok && (c[0] == "0" || c[1] != "" && c[1] != "0") {
		t.Errorf("cột chữ không độ rộng có <col> %v", c)
	}
	if c := byMin["2"]; c[0] != "12" || c[1] == "" || c[1] == "0" {
		t.Errorf("cột tiền: %v, mong độ rộng 12 và kiểu cột", c)
	}
	if c := byMin["3"]; c[0] == "0" || c[1] == "" || c[1] == "0" {
		t.Errorf("cột ngày: %v, mong độ rộng khác 0 và có kiểu cột", c)
	}
}

// Phần lẻ giây (nano giây) cộng vào số ngày Excel, không trừ.
func TestMutM6_DateSerialNanos(t *testing.T) {
	t.Parallel()
	at := time.Date(2026, 11, 18, 0, 0, 0, 500_000_000, vn())
	_, b := writeBook(t, []xlsx.Column{{Title: "Ngày", Kind: xlsx.KindDate}}, [][]xlsx.Cell{{xlsx.Date(at)}})
	rows, err := b.Rows(sheetPart)
	if err != nil {
		t.Fatal(err)
	}
	v, err := strconv.ParseFloat(strings.TrimSpace(rows[1].Cells[0].Value), 64)
	if err != nil || v <= 46344 || v >= 46344.0001 {
		t.Errorf("Date(%v) = %s (%v), mong trong (46344, 46344.0001)", at, rows[1].Cells[0].Value, err)
	}
}
