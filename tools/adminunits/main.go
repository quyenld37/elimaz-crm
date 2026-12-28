// Lệnh adminunits đọc tệp danh mục đơn vị hành chính hai cấp (tỉnh, xã/phường) và sinh migration dữ liệu cho bảng
// customer.admin_units (kế hoạch M2, Task M2-04).
//
//	go run ./tools/adminunits -in data/admin-units/<ngày>.csv -out migrations/<số>_admin_units_data.sql \
//	    -source "<nguồn, ngày lấy>" -effective-from <ngày lấy>
//
// Tệp vào: CSV UTF-8, dòng tiêu đề đúng `code,level,parent_code,name`, mỗi đơn vị một dòng; level là `province` (để
// trống parent_code) hoặc `ward` (parent_code là mã một tỉnh trong tệp). Kiểm: không trùng mã, mỗi xã có tỉnh cha, tên
// không rỗng, có ít nhất một tỉnh. Lỗi thì thoát khác 0, nêu mã hoặc số dòng sai, không ghi tệp. Đúng thì in số tỉnh
// và số xã, ghi SQL: tỉnh trước xã, một câu INSERT … VALUES mỗi 500 dòng, name_search = textnorm.Fold(name).
// Mã đã có trong bảng thì lấy theo tệp; mã không có trong tệp thì ghi retired_on (ngừng dùng), không xóa. Việc đó dựa
// vào cột source nên mỗi lần nạp -source phải khác các lần trước.
//
// Cũng tệp vào đó, sinh tệp địa chỉ SPX (SPX_ADDRESS_FILE, docs/carriers/spx.md) thay cho migration:
//
//	go run ./tools/adminunits -in data/admin-units/<ngày>.csv -spx-out data/admin-units/spx-<ngày>.xlsx \
//	    -spx-names data/admin-units/spx-ten-khac.csv
//
// -spx-names (tùy chọn) là bảng `code,name` các đơn vị SPX viết tên khác danh mục nhà nước; mã không có trong danh mục là
// lỗi, để bảng không cũ đi mà không ai biết.
//
// Danh mục đổi thì sinh migration mới với số mới (không sửa migration đã commit).
package main

import (
	"bytes"
	"encoding/csv"
	"errors"
	"flag"
	"fmt"
	"io"
	"maps"
	"os"
	"slices"
	"strings"
	"time"

	"elimaz.com.vn/crm/internal/platform/textnorm"
	"elimaz.com.vn/crm/internal/platform/xlsx"
)

const (
	levelProvince = "province"
	levelWard     = "ward"
	batchSize     = 500
)

var (
	errInvalidFile = errors.New("tệp danh mục sai")
	errUsage       = errors.New("thiếu cờ")
)

type unit struct {
	code, level, parent, name string
}

func main() { os.Exit(run(os.Args[1:], os.Stdout, os.Stderr)) }

func run(args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("adminunits", flag.ContinueOnError)
	fs.SetOutput(stderr)
	in := fs.String("in", "", "tệp CSV danh mục")
	out := fs.String("out", "", "tệp migration SQL sẽ ghi")
	source := fs.String("source", "", "nguồn dữ liệu, ghi vào cột source")
	effective := fs.String("effective-from", "2025-07-01", "ngày hiệu lực YYYY-MM-DD")
	spxOut := fs.String("spx-out", "", "tệp địa chỉ SPX .xlsx sẽ ghi (thay cho migration)")
	spxNames := fs.String("spx-names", "", "bảng code,name các tên SPX viết khác")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	var err error
	if *spxOut != "" {
		err = generateSPX(*in, *spxOut, *spxNames, stdout)
	} else {
		err = generate(*in, *out, strings.TrimSpace(*source), *effective, stdout)
	}
	if err != nil {
		_, _ = fmt.Fprintf(stderr, "adminunits: %v\n", err)
		return 1
	}
	return 0
}

func generate(in, out, source, effective string, stdout io.Writer) error {
	if in == "" || out == "" || source == "" {
		return fmt.Errorf("%w: cần -in, -out, -source", errUsage)
	}
	if _, err := time.Parse(time.DateOnly, effective); err != nil {
		return fmt.Errorf("%w: -effective-from phải dạng YYYY-MM-DD", errUsage)
	}
	provinces, wards, err := load(in)
	if err != nil {
		return err
	}
	sql := render(slices.Concat(provinces, wards), source, effective)
	if err := os.WriteFile(out, []byte(sql), 0o600); err != nil {
		return fmt.Errorf("ghi migration: %w", err)
	}
	_, _ = fmt.Fprintf(stdout, "%d tỉnh, %d xã\n", len(provinces), len(wards))
	return nil
}

// load đọc và kiểm tệp danh mục in.
func load(in string) (provinces, wards []unit, err error) {
	f, err := os.Open(in) //nolint:gosec // đường tệp do người chạy tool đưa vào
	if err != nil {
		return nil, nil, fmt.Errorf("mở tệp danh mục: %w", err)
	}
	defer func() { _ = f.Close() }()
	units, err := readUnits(f)
	if err != nil {
		return nil, nil, err
	}
	return check(units)
}

// rename đổi tên units theo bảng CSV `code,name` ở path (rỗng: không đổi).
func rename(path string, units ...[]unit) error {
	if path == "" {
		return nil
	}
	f, err := os.Open(path) //nolint:gosec // đường tệp do người chạy tool đưa vào
	if err != nil {
		return fmt.Errorf("mở bảng tên SPX: %w", err)
	}
	defer func() { _ = f.Close() }()
	rows, err := csv.NewReader(f).ReadAll()
	if err != nil {
		return fmt.Errorf("%w: đọc bảng tên SPX: %w", errInvalidFile, err)
	}
	if len(rows) == 0 || !slices.Equal(trimAll(rows[0]), []string{"code", "name"}) {
		return fmt.Errorf("%w: dòng tiêu đề bảng tên SPX phải là code,name", errInvalidFile)
	}
	names := make(map[string]string, len(rows))
	for _, r := range rows[1:] {
		names[strings.TrimSpace(r[0])] = strings.TrimSpace(r[1])
	}
	for _, us := range units {
		for i, u := range us {
			if n, ok := names[u.code]; ok {
				us[i].name = n
				delete(names, u.code)
			}
		}
	}
	if len(names) > 0 {
		return fmt.Errorf("%w: bảng tên SPX có mã không có trong danh mục: %v", errInvalidFile, slices.Sorted(maps.Keys(names)))
	}
	return nil
}

// generateSPX ghi tệp địa chỉ SPX: cột State (tên tỉnh đầy đủ), Ward (tên xã), theo thứ tự danh mục, tên theo bảng other
// khi có.
func generateSPX(in, out, other string, stdout io.Writer) error {
	if in == "" {
		return fmt.Errorf("%w: cần -in", errUsage)
	}
	provinces, wards, err := load(in)
	if err != nil {
		return err
	}
	if err := rename(other, provinces, wards); err != nil {
		return err
	}
	names := make(map[string]string, len(provinces))
	for _, p := range provinces {
		names[p.code] = p.name
	}
	rows := make([][]any, len(wards))
	for i, w := range wards {
		rows[i] = []any{names[w.parent], w.name}
	}
	var b bytes.Buffer
	if err := xlsx.Write(&b, []xlsx.Sheet{{Name: "Address", Header: []string{"State", "Ward"}, Rows: rows}}); err != nil {
		return fmt.Errorf("ghi tệp địa chỉ SPX: %w", err)
	}
	if err := os.WriteFile(out, b.Bytes(), 0o600); err != nil {
		return fmt.Errorf("ghi tệp địa chỉ SPX: %w", err)
	}
	_, _ = fmt.Fprintf(stdout, "%d tỉnh, %d xã\n", len(provinces), len(wards))
	return nil
}

// readUnits đọc CSV: đúng tiêu đề, mỗi dòng đủ 4 cột, mã và cấp không rỗng (bỏ khoảng trắng hai đầu mọi ô).
func readUnits(r io.Reader) ([]unit, error) {
	cr := csv.NewReader(r)
	cr.FieldsPerRecord = -1
	rows, err := cr.ReadAll()
	if err != nil {
		return nil, fmt.Errorf("%w: đọc CSV: %w", errInvalidFile, err)
	}
	if len(rows) == 0 || !slices.Equal(trimAll(rows[0]), []string{"code", "level", "parent_code", "name"}) {
		return nil, fmt.Errorf("%w: dòng tiêu đề phải là code,level,parent_code,name", errInvalidFile)
	}
	units := make([]unit, 0, len(rows)-1)
	for i, row := range rows[1:] {
		line := i + 2
		if len(row) != 4 {
			return nil, fmt.Errorf("%w: dòng %d có %d cột, cần 4", errInvalidFile, line, len(row))
		}
		row = trimAll(row)
		if row[0] == "" {
			return nil, fmt.Errorf("%w: dòng %d thiếu mã", errInvalidFile, line)
		}
		units = append(units, unit{code: row[0], level: row[1], parent: row[2], name: row[3]})
	}
	return units, nil
}

func trimAll(row []string) []string {
	out := make([]string, len(row))
	for i, c := range row {
		out[i] = strings.TrimSpace(strings.TrimPrefix(c, "\ufeff"))
	}
	return out
}

// check kiểm danh mục và tách tỉnh, xã (giữ thứ tự trong tệp).
func check(units []unit) (provinces, wards []unit, err error) {
	levels := make(map[string]string, len(units))
	for _, u := range units {
		if _, dup := levels[u.code]; dup {
			return nil, nil, fmt.Errorf("%w: trùng mã %s", errInvalidFile, u.code)
		}
		levels[u.code] = u.level
	}
	for _, u := range units {
		if u.name == "" {
			return nil, nil, fmt.Errorf("%w: %s không có tên", errInvalidFile, u.code)
		}
		switch u.level {
		case levelProvince:
			if u.parent != "" {
				return nil, nil, fmt.Errorf("%w: tỉnh %s không được có parent_code", errInvalidFile, u.code)
			}
			provinces = append(provinces, u)
		case levelWard:
			if levels[u.parent] != levelProvince {
				return nil, nil, fmt.Errorf("%w: xã %s trỏ tới %q không phải tỉnh trong tệp", errInvalidFile, u.code, u.parent)
			}
			wards = append(wards, u)
		default:
			return nil, nil, fmt.Errorf("%w: %s có cấp %q (chỉ province, ward)", errInvalidFile, u.code, u.level)
		}
	}
	if len(provinces) == 0 {
		return nil, nil, fmt.Errorf("%w: không có tỉnh nào", errInvalidFile)
	}
	return provinces, wards, nil
}

func render(units []unit, source, effective string) string {
	var b strings.Builder
	b.WriteString("-- Dữ liệu danh mục đơn vị hành chính hai cấp (kế hoạch M2, Task M2-04). SINH BẰNG tools/adminunits,\n")
	b.WriteString("-- không sửa tay; tệp gốc đổi thì sinh migration mới.\n\n-- +goose Up\n")
	for start := 0; start < len(units); start += batchSize {
		batch := units[start:min(start+batchSize, len(units))]
		b.WriteString("\nINSERT INTO customer.admin_units (code, level, parent_code, name, name_search, effective_from, source) VALUES")
		for i, u := range batch {
			parent := "NULL"
			if u.parent != "" {
				parent = quote(u.parent)
			}
			fmt.Fprintf(&b, "\n    (%s, %s, %s, %s, %s, DATE %s, %s)", quote(u.code), quote(u.level), parent,
				quote(u.name), quote(textnorm.Fold(u.name)), quote(effective), quote(source))
			if i < len(batch)-1 {
				b.WriteByte(',')
			}
		}
		b.WriteString(`
ON CONFLICT (code) DO UPDATE
SET level = EXCLUDED.level, parent_code = EXCLUDED.parent_code, name = EXCLUDED.name,
    name_search = EXCLUDED.name_search, effective_from = EXCLUDED.effective_from, source = EXCLUDED.source,
    retired_on = NULL;
`)
	}
	fmt.Fprintf(&b, "\nUPDATE customer.admin_units SET retired_on = DATE %s\nWHERE source <> %s AND retired_on IS NULL;\n",
		quote(effective), quote(source))
	return b.String()
}

// quote trả chuỗi SQL đặt trong nháy đơn, nháy đơn bên trong được nhân đôi (standard_conforming_strings bật mặc định).
func quote(s string) string { return "'" + strings.ReplaceAll(s, "'", "''") + "'" }
