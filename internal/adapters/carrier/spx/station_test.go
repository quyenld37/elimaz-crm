package spx

import (
	"testing"

	"golang.org/x/text/unicode/norm"
)

// Tên kho lấy từ câu thật của SPX; câu không có tên kho, câu có tên người, SĐT, địa chỉ → không lấy gì.
func TestStationOf(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		message, station string
		heading          bool
	}{
		{"Đơn hàng đã đến kho HN2 SOC", "HN2 SOC", false},
		{"Đơn hàng đã đến kho 20-HNI Hoang Mai 2 Hub", "20-HNI Hoang Mai 2 Hub", false},
		{norm.NFD.String("Đơn hàng đã đến kho DN Mega SOC"), "DN Mega SOC", false},
		{"Đơn hàng đang được trung chuyển tới 36-DNG Cam Le 03 Hub", "36-DNG Cam Le 03 Hub", true},
		{"Đơn hàng đang được trung chuyển", "", false},
		{"Đơn hàng đã đến kho", "", false},
		{"Người bán đang chuẩn bị hàng", "", false},
		{"Shipper Nguyễn Văn Thử 0912345678 đang giao hàng", "", false},
		{"Đơn hàng đã đến kho HN2 SOC, người nhận Nguyễn Văn Thử 0912345678", "", false},
		{"Đơn hàng đã đến kho của Nguyễn Văn Thử, 5 Lê Lợi", "", false},
		{"", "", false},
	} {
		if s, h := stationOf(c.message); s != c.station || h != c.heading {
			t.Errorf("stationOf(%q) = %q, %v; muốn %q, %v", c.message, s, h, c.station, c.heading)
		}
	}
}
