package fakedata

import (
	"fmt"
	"math/rand/v2"
)

func streets() []string {
	return list("Nguyễn Trãi|Lê Lợi|Trần Hưng Đạo|Hai Bà Trưng|Điện Biên Phủ|Võ Thị Sáu|Cách Mạng Tháng Tám|" +
		"Nguyễn Huệ|Pasteur|Lý Tự Trọng|Phan Đình Phùng|Nam Kỳ Khởi Nghĩa")
}

// AddressLine là địa chỉ giao giả (số nhà, ngõ tùy chọn, đường), chưa gồm tỉnh, xã (cặp mã tỉnh, xã chọn riêng từ
// danh mục địa giới).
func AddressLine(r *rand.Rand) string {
	no := fmt.Sprintf("%d", 1+r.IntN(300))
	if r.IntN(3) == 0 {
		no += fmt.Sprintf("/%d", 1+r.IntN(40))
	}
	return "Số " + no + " " + streets()[r.IntN(len(streets()))]
}
