package spx

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"errors"
	"io"
	"path"
	"strconv"
	"strings"
)

// Bộ đọc .xlsx tối thiểu bằng thư viện chuẩn cho tệp địa chỉ của SPX: adapter hãng chỉ được nhập thư viện chuẩn và
// vài gói platform (luật kiến trúc (j), tests/arch), nên không dùng internal/platform/xlsx hay excelize. Chỉ đọc giá
// trị đã lưu của trang đầu (chuỗi chung, chuỗi trong ô, số); không chạy công thức. Chặn zip bomb: tổng kích thước giải
// nén theo header, số phần, mỗi phần đọc qua LimitReader và phải đúng số byte khai.

var (
	errXLSX        = errors.New("spx: tệp .xlsx không đọc được")
	errTooManyRows = errors.New("spx: tệp .xlsx quá nhiều dòng")
)

// maxZipEntries: số phần tối đa của tệp zip; maxColumns: cột tối đa đọc (tệp địa chỉ có vài cột).
const (
	maxZipEntries = 1000
	maxColumns    = 64
)

type xlsxText struct {
	T    string `xml:"t"`
	Runs []struct {
		T string `xml:"t"`
	} `xml:"r"`
}

func (x xlsxText) String() string {
	var b strings.Builder
	b.WriteString(x.T)
	for _, r := range x.Runs {
		b.WriteString(r.T)
	}
	return b.String()
}

type xlsxCell struct {
	Ref    string   `xml:"r,attr"`
	Type   string   `xml:"t,attr"`
	Value  string   `xml:"v"`
	Inline xlsxText `xml:"is"`
}

type xlsxRow struct {
	Cells []xlsxCell `xml:"c"`
}

// xlsxRows trả các dòng của trang đầu tệp b (ô theo cột, ô trống là ""); quá maxRows dòng → errTooManyRows.
func xlsxRows(b []byte, maxUnzipped uint64, maxRows int) ([][]string, error) {
	zr, err := zip.NewReader(bytes.NewReader(b), int64(len(b)))
	if err != nil || len(zr.File) > maxZipEntries {
		return nil, errXLSX
	}
	var total uint64
	parts := map[string]*zip.File{}
	for _, f := range zr.File {
		total += f.UncompressedSize64
		parts[strings.TrimPrefix(f.Name, "/")] = f
	}
	if total > maxUnzipped {
		return nil, errXLSX
	}
	sheetPath, err := firstSheet(parts)
	if err != nil {
		return nil, err
	}
	var shared []string
	if f, ok := parts["xl/sharedStrings.xml"]; ok {
		var sst struct {
			Items []xlsxText `xml:"si"`
		}
		if err := decodePart(f, &sst); err != nil {
			return nil, err
		}
		for _, it := range sst.Items {
			shared = append(shared, it.String())
		}
	}
	f, ok := parts[sheetPath]
	if !ok {
		return nil, errXLSX
	}
	return sheetRows(f, shared, maxRows)
}

// sheetRows đọc dần các dòng của trang (không dựng cả cây XML): quá maxRows dòng → errTooManyRows ngay; ô ở cột
// ≥ maxColumns bị bỏ (một ô "XFD1" không làm dòng dài 16 384 cột).
func sheetRows(f *zip.File, shared []string, maxRows int) ([][]string, error) {
	rc, err := f.Open()
	if err != nil {
		return nil, errXLSX
	}
	defer func() { _ = rc.Close() }()
	dec := xml.NewDecoder(io.LimitReader(rc, maxAddressUnzipped))
	var out [][]string
	for {
		tok, err := dec.Token()
		if errors.Is(err, io.EOF) {
			return out, nil
		}
		if err != nil {
			return nil, errXLSX
		}
		se, ok := tok.(xml.StartElement)
		if !ok || se.Name.Local != "row" {
			continue
		}
		if len(out) == maxRows {
			return nil, errTooManyRows
		}
		var r xlsxRow
		if dec.DecodeElement(&r, &se) != nil {
			return nil, errXLSX
		}
		out = append(out, r.values(shared))
	}
}

// values là ô của dòng theo cột (ô trống là ""), bỏ ô ở cột ≥ maxColumns.
func (r xlsxRow) values(shared []string) []string {
	var row []string
	for i, c := range r.Cells {
		col := columnIndex(c.Ref, i)
		if col >= maxColumns {
			continue
		}
		for len(row) <= col {
			row = append(row, "")
		}
		row[col] = cellValue(c, shared)
	}
	return row
}

// firstSheet tìm phần XML của trang đầu theo workbook.xml và quan hệ của nó.
func firstSheet(parts map[string]*zip.File) (string, error) {
	var wb struct {
		Sheets []struct {
			RID string `xml:"http://schemas.openxmlformats.org/officeDocument/2006/relationships id,attr"`
		} `xml:"sheets>sheet"`
	}
	var rels struct {
		Items []struct {
			ID     string `xml:"Id,attr"`
			Target string `xml:"Target,attr"`
		} `xml:"Relationship"`
	}
	wf, ok1 := parts["xl/workbook.xml"]
	rf, ok2 := parts["xl/_rels/workbook.xml.rels"]
	if !ok1 || !ok2 || decodePart(wf, &wb) != nil || decodePart(rf, &rels) != nil || len(wb.Sheets) == 0 {
		return "", errXLSX
	}
	for _, r := range rels.Items {
		if r.ID != wb.Sheets[0].RID {
			continue
		}
		if strings.HasPrefix(r.Target, "/") {
			return strings.TrimPrefix(r.Target, "/"), nil
		}
		return path.Join("xl", r.Target), nil
	}
	return "", errXLSX
}

// decodePart giải nén một phần (tối đa maxAddressUnzipped byte thật, dù header khai gì; zip kiểm CRC khi đọc hết) và
// đọc XML vào v.
func decodePart(f *zip.File, v any) error {
	rc, err := f.Open()
	if err != nil {
		return errXLSX
	}
	defer func() { _ = rc.Close() }()
	b, err := io.ReadAll(io.LimitReader(rc, maxAddressUnzipped+1))
	if err != nil || len(b) > maxAddressUnzipped || xml.Unmarshal(b, v) != nil {
		return errXLSX
	}
	return nil
}

// columnIndex đổi tham chiếu ô ("C7") sang chỉ số cột từ 0; không có tham chiếu → vị trí của ô trong dòng.
func columnIndex(ref string, pos int) int {
	n := 0
	for _, ch := range ref {
		if ch < 'A' || ch > 'Z' {
			break
		}
		n = n*26 + int(ch-'A'+1)
		if n > 16384 { // cột lớn nhất của Excel (XFD)
			return pos
		}
	}
	if n == 0 {
		return pos
	}
	return n - 1
}

// cellValue là giá trị đã lưu của ô: chuỗi chung (t="s"), chuỗi trong ô (inlineStr), còn lại giá trị thô.
func cellValue(c xlsxCell, shared []string) string {
	switch c.Type {
	case "s":
		i, err := strconv.Atoi(strings.TrimSpace(c.Value))
		if err != nil || i < 0 || i >= len(shared) {
			return ""
		}
		return shared[i]
	case "inlineStr":
		return c.Inline.String()
	}
	return c.Value
}
