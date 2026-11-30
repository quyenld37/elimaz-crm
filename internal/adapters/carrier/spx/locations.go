package spx

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"slices"
	"strings"
	"time"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// Giới hạn của tệp địa chỉ (Guide "Get available addresses"): cả nước vài nghìn phường/xã; giữ trong bộ nhớ addressTTL
// (lệnh đồng bộ gọi tỉnh rồi từng tỉnh: tải một lần cho cả lượt).
const (
	maxAddressBytes    = 20 << 20
	maxAddressRows     = 60_000
	maxAddressUnzipped = 50 << 20
	addressTTL         = time.Hour
	colState           = "State"
	colWard            = "Ward"
	colDistrict        = "District"
)

// addressTable là tệp địa chỉ đã đọc: tỉnh theo thứ tự chữ, phường/xã theo tỉnh.
type addressTable struct {
	at        time.Time
	provinces []string
	wards     map[string][]string
}

type downloadData struct {
	URL string `json:"address_download_url"`
}

// Locations đọc tệp địa chỉ chuẩn của SPX (docs/carriers/spx.md mục Địa giới, QĐ-129-2): province → các State
// (CarrierCode = Name = tên SPX); ward → các Ward của State parent (ParentCarrierCode = parent). Tỉnh không có trong
// tệp → từ chối no_parent; cấp khác → ErrNotSupported. Tệp, tải lỗi → lỗi rõ, không ghép đoán.
func (a *Adapter) Locations(ctx context.Context, _ fulfillment.Account, level, parent string) ([]fulfillment.Location, error) {
	if level != levelProvince && level != levelWard {
		return nil, fmt.Errorf("địa giới SPX cấp %q: %w", level, fulfillment.ErrNotSupported)
	}
	t, err := a.addresses(ctx)
	if err != nil {
		return nil, fmt.Errorf("đọc địa giới SPX: %w", err)
	}
	if level == levelProvince {
		ls := make([]fulfillment.Location, len(t.provinces))
		for i, p := range t.provinces {
			ls[i] = fulfillment.Location{Level: levelProvince, CarrierCode: p, Name: p}
		}
		return ls, nil
	}
	ws, ok := t.wards[strings.TrimSpace(parent)]
	if !ok {
		return nil, fmt.Errorf("đọc phường SPX: %w", rejected(codeNoParent, "tỉnh không có trong tệp địa chỉ SPX"))
	}
	ls := make([]fulfillment.Location, len(ws))
	for i, w := range ws {
		ls[i] = fulfillment.Location{Level: levelWard, CarrierCode: w, Name: w, ParentCarrierCode: strings.TrimSpace(parent)}
	}
	return ls, nil
}

// addresses trả bảng trong bộ nhớ còn hạn, hoặc đọc lại (tệp trên đĩa nếu cấu hình, không thì 5.1 + tải). Bảng chỉ
// được cất khi đọc thành công.
func (a *Adapter) addresses(ctx context.Context) (*addressTable, error) {
	a.mu.Lock()
	t := a.table
	a.mu.Unlock()
	if t != nil && a.now().Sub(t.at) < addressTTL {
		return t, nil
	}
	var b []byte
	var err error
	if a.addressFile != "" {
		b, err = readAddressFile(a.addressFile)
	} else {
		b, err = a.downloadAddresses(ctx)
	}
	if err != nil {
		return nil, err
	}
	if t, err = parseAddresses(b); err != nil {
		return nil, err
	}
	t.at = a.now()
	a.mu.Lock()
	a.table = t
	a.mu.Unlock()
	return t, nil
}

// readAddressFile đọc SPX_ADDRESS_FILE (đường dẫn do quản trị máy chủ đặt) trong giới hạn kích thước.
func readAddressFile(path string) ([]byte, error) {
	f, err := os.Open(path) //nolint:gosec // G304: đường dẫn từ cấu hình máy chủ (SPX_ADDRESS_FILE), không từ người dùng
	if err != nil {
		return nil, rejected(codeAddrFile, "không mở được tệp địa chỉ SPX_ADDRESS_FILE")
	}
	defer func() { _ = f.Close() }()
	b, err := io.ReadAll(io.LimitReader(f, maxAddressBytes+1))
	if err != nil || len(b) > maxAddressBytes {
		return nil, rejected(codeAddrFile, "không đọc được tệp địa chỉ SPX_ADDRESS_FILE (tối đa 20 MiB)")
	}
	return b, nil
}

// downloadAddresses gọi 5.1 lấy link rồi tải tệp (GET, không gửi header ký). Link phải qua downloadAllowed và không
// đi theo chuyển hướng (chống SSRF); trả lời khác 200 (môi trường thử: 403; 3xx) → spx_address_download.
func (a *Adapter) downloadAddresses(ctx context.Context) ([]byte, error) {
	var d downloadData
	if err := a.call(ctx, kindRead, "/open/api/address/get_address_download_url", struct{}{}, &d); err != nil {
		return nil, err
	}
	if !downloadAllowed(a.base, d.URL) {
		return nil, rejected(codeAddrDownload, "link tệp địa chỉ SPX không thuộc tên miền của SPX")
	}
	ctx, cancel := context.WithTimeout(ctx, kindRead.timeout())
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, d.URL, nil)
	if err != nil {
		return nil, rejected(codeAddrDownload, "link tệp địa chỉ SPX sai")
	}
	// Không đi theo chuyển hướng (chống SSRF: downloadAllowed chỉ kiểm link đầu); 3xx là lỗi tải như mã khác 200.
	hc := *a.hc
	hc.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	rep, err := do(&hc, kindRead, req, maxAddressBytes+1)
	switch {
	case err != nil:
		return nil, err
	case rep.status != http.StatusOK:
		return nil, rejected(codeAddrDownload, fmt.Sprintf("tải tệp địa chỉ SPX bị trả HTTP %d; đặt SPX_ADDRESS_FILE nếu cần", rep.status))
	case len(rep.body) > maxAddressBytes:
		return nil, rejected(codeAddrDownload, "tệp địa chỉ SPX quá 20 MiB")
	}
	return rep.body, nil
}

// downloadAllowed: link tải chỉ hợp lệ khi là https với host spx.vn hay *.spx.vn, hoặc cùng scheme và host với base
// (máy chủ giả của test). Mọi thứ khác (IP nội bộ, file://, tên miền giống) bị chặn.
func downloadAllowed(base, raw string) bool {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" || u.User != nil {
		return false
	}
	if b, err := url.Parse(base); err == nil && b.Host != "" && u.Scheme == b.Scheme && strings.EqualFold(u.Host, b.Host) {
		return true
	}
	h := strings.ToLower(u.Hostname())
	return u.Scheme == "https" && (h == "spx.vn" || strings.HasSuffix(h, ".spx.vn"))
}

// addressColumns là chỉ số cột State, Ward, District (district -1 khi không có) của dòng tiêu đề.
type addressColumns struct{ state, ward, district int }

// headerOf bỏ các dòng trống đầu tệp, đọc dòng tiêu đề (phải có State và Ward) và trả các dòng dữ liệu.
func headerOf(rows [][]string) (addressColumns, [][]string, error) {
	for len(rows) > 0 && strings.TrimSpace(strings.Join(rows[0], "")) == "" {
		rows = rows[1:]
	}
	if len(rows) == 0 {
		return addressColumns{}, nil, rejected(codeAddrFile, "tệp địa chỉ SPX không có dòng nào")
	}
	c := addressColumns{state: -1, ward: -1, district: -1}
	for i, h := range rows[0] {
		switch strings.TrimSpace(h) {
		case colState:
			setFirst(&c.state, i)
		case colWard:
			setFirst(&c.ward, i)
		case colDistrict:
			setFirst(&c.district, i)
		}
	}
	if c.state < 0 || c.ward < 0 {
		return addressColumns{}, nil, rejected(codeAddrFile, "tệp địa chỉ SPX thiếu cột State hay Ward")
	}
	if len(rows)-1 > maxAddressRows {
		return addressColumns{}, nil, rejected(codeAddrFile, "tệp địa chỉ SPX quá nhiều dòng")
	}
	return c, rows[1:], nil
}

// setFirst gán i vào *col nếu cột chưa có (cột trùng tên: lấy cột đầu).
func setFirst(col *int, i int) {
	if *col < 0 {
		*col = i
	}
}

// cellAt là ô i của dòng r đã bỏ khoảng trắng ("" khi dòng ngắn hơn hay i < 0).
func cellAt(r []string, i int) string {
	if i < 0 || i >= len(r) {
		return ""
	}
	return strings.TrimSpace(r[i])
}

// parseAddresses đọc trang đầu của tệp .xlsx: dòng đầu có chữ là tiêu đề, phải có cột State và Ward (cột trùng tên:
// lấy cột đầu). Dòng có District (địa giới cũ 3 cấp) → spx_address_file_v0; dòng thiếu State hay Ward bị bỏ; tên trùng
// bị gộp; quá maxAddressRows dòng → lỗi.
func parseAddresses(b []byte) (*addressTable, error) {
	rows, err := xlsxRows(b, maxAddressUnzipped, maxAddressRows+1)
	switch {
	case errors.Is(err, errTooManyRows):
		return nil, rejected(codeAddrFile, "tệp địa chỉ SPX quá nhiều dòng")
	case err != nil:
		return nil, rejected(codeAddrFile, "tệp địa chỉ SPX không đọc được (cần .xlsx)")
	}
	c, data, err := headerOf(rows)
	if err != nil {
		return nil, err
	}
	t := &addressTable{wards: map[string][]string{}}
	seen := map[[2]string]bool{}
	for _, r := range data {
		if cellAt(r, c.district) != "" {
			return nil, rejected(codeAddrFileV0, "tệp địa chỉ SPX là địa giới cũ 3 cấp (có cột District), không dùng được với địa chỉ 2 cấp")
		}
		k := [2]string{cellAt(r, c.state), cellAt(r, c.ward)}
		if k[0] == "" || k[1] == "" || seen[k] {
			continue
		}
		seen[k] = true
		if _, ok := t.wards[k[0]]; !ok {
			t.provinces = append(t.provinces, k[0])
		}
		t.wards[k[0]] = append(t.wards[k[0]], k[1])
	}
	if len(t.provinces) == 0 {
		return nil, rejected(codeAddrFile, "tệp địa chỉ SPX không có dòng nào")
	}
	slices.Sort(t.provinces)
	for _, ws := range t.wards {
		slices.Sort(ws)
	}
	return t, nil
}
