package spx

import (
	"regexp"

	"golang.org/x/text/unicode/norm"
)

// stationPattern tách tên kho từ câu của một chặng: "Đơn hàng đã đến kho HN2 SOC", "Đơn hàng đang được trung chuyển tới
// 36-DNG Cam Le 03 Hub" (câu thật, đọc ở hành trình SPX bên Nhanh 01/01/2027). Chỉ nhận tên đứng ngay sau hai cụm này,
// gồm chữ, số, khoảng trắng, gạch, và kết thúc bằng Hub hay SOC: câu có thể có tên, SĐT, địa chỉ nên câu dạng khác bỏ qua.
var stationPattern = regexp.MustCompile(`(?i)^\s*đơn hàng (?:(đang được trung chuyển (?:tới|đến))|đã đến kho) ([\p{L}\p{N}][\p{L}\p{N} _-]{0,70}? ?(?:hub|soc))\s*\.?\s*$`)

// stationOf trả tên kho trong câu message của một chặng và heading (đang chuyển tới kho, chưa đến); không có → "".
func stationOf(message string) (station string, heading bool) {
	m := stationPattern.FindStringSubmatch(norm.NFC.String(message))
	if m == nil {
		return "", false
	}
	return m[2], m[1] != ""
}
