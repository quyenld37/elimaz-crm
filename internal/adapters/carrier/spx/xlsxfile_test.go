package spx

import (
	"archive/zip"
	"bytes"
	"errors"
	"slices"
	"strings"
	"testing"
)

// zipOf dựng tệp zip từ các phần name → nội dung.
func zipOf(t *testing.T, parts map[string]string) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for name, body := range parts {
		w, err := zw.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := w.Write([]byte(body)); err != nil {
			t.Fatal(err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

// Tệp .xlsx tối thiểu do công cụ khác ghi: trang đầu theo quan hệ của workbook (không phải sheet1), ô chuỗi trong ô
// (inlineStr), chuỗi chung có nhiều đoạn (rich text), ô bỏ cột (tham chiếu C), số thô.
func TestXLSXRowsInlineAndShared(t *testing.T) {
	b := zipOf(t, map[string]string{
		"xl/workbook.xml":            `<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="A" r:id="rId7"/></sheets></workbook>`,
		"xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId7" Target="worksheets/dia-chi.xml"/></Relationships>`,
		"xl/sharedStrings.xml":       `<sst><si><t>State</t></si><si><r><t>Phường </t></r><r><t>Sài Gòn</t></r></si></sst>`,
		"xl/worksheets/dia-chi.xml": `<worksheet><sheetData>` +
			`<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>Ward</t></is></c></row>` +
			`<row r="2"><c r="A2" t="inlineStr"><is><t>Hồ Chí Minh</t></is></c><c r="B2"><v>12</v></c><c r="C2" t="s"><v>1</v></c></row>` +
			`</sheetData></worksheet>`,
	})
	rows, err := xlsxRows(b, 1<<20, 10)
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 2 || !slices.Equal(rows[0], []string{"State", "", "Ward"}) ||
		!slices.Equal(rows[1], []string{"Hồ Chí Minh", "12", "Phường Sài Gòn"}) {
		t.Fatalf("rows = %q", rows)
	}
	tb, err := parseAddresses(b)
	if err != nil || !slices.Equal(tb.wards["Hồ Chí Minh"], []string{"Phường Sài Gòn"}) {
		t.Fatalf("parseAddresses = %+v %v", tb, err)
	}
}

// Tổng giải nén vượt giới hạn (zip bomb), thiếu workbook, chỉ số chuỗi chung sai → lỗi hay ô rỗng, không panic.
func TestXLSXRowsLimits(t *testing.T) {
	big := zipOf(t, map[string]string{"xl/workbook.xml": strings.Repeat("a", 4096)})
	if _, err := xlsxRows(big, 1024, 10); err == nil {
		t.Error("vượt giới hạn giải nén mà không lỗi")
	}
	if _, err := xlsxRows(zipOf(t, map[string]string{"x.xml": "<a/>"}), 1<<20, 10); err == nil {
		t.Error("thiếu workbook mà không lỗi")
	}
	if got := cellValue(xlsxCell{Type: "s", Value: "9"}, []string{"a"}); got != "" {
		t.Errorf("chỉ số chuỗi chung sai = %q", got)
	}
	for ref, want := range map[string]int{"A1": 0, "C7": 2, "AA3": 26, "": 5, "1": 5} {
		if got := columnIndex(ref, 5); got != want {
			t.Errorf("columnIndex(%q) = %d, muốn %d", ref, got, want)
		}
	}
}

// sheetZip là tệp .xlsx tối thiểu có trang đầu là xml (chỉ inlineStr, không chuỗi chung).
func sheetZip(t *testing.T, xml string) []byte {
	return zipOf(t, map[string]string{
		"xl/workbook.xml":            `<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet r:id="rId1"/></sheets></workbook>`,
		"xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
		"xl/worksheets/sheet1.xml":   `<worksheet><sheetData>` + xml + `</sheetData></worksheet>`,
	})
}

// Tệp nhỏ mà phình bộ nhớ: ô ở cột XFD (16384) không làm dòng dài ra (cột quá maxColumns bị bỏ); quá maxRows dòng thì
// dừng đọc ngay, lỗi errTooManyRows (không dựng hết các dòng).
func TestXLSXRowsBloat(t *testing.T) {
	rows, err := xlsxRows(sheetZip(t, `<row><c r="A1" t="inlineStr"><is><t>State</t></is></c><c r="XFD1"><v>1</v></c></row>`), 1<<20, 10)
	if err != nil || len(rows) != 1 || len(rows[0]) > maxColumns || rows[0][0] != "State" {
		t.Fatalf("cột XFD: %d ô, %v", len(rows[0]), err)
	}
	many := sheetZip(t, strings.Repeat(`<row><c r="XFD1"/></row>`, 5000))
	if _, err := xlsxRows(many, 1<<20, 100); !errors.Is(err, errTooManyRows) {
		t.Fatalf("5000 dòng, trần 100: %v, muốn errTooManyRows", err)
	}
	if _, err := parseAddresses(sheetZip(t, `<row><c r="A1" t="inlineStr"><is><t>State</t></is></c><c r="B1" t="inlineStr"><is><t>Ward</t></is></c></row>`+
		strings.Repeat(`<row><c r="A2" t="inlineStr"><is><t>X</t></is></c></row>`, maxAddressRows+1))); err == nil {
		t.Fatal("quá maxAddressRows dòng mà không lỗi")
	}
}
