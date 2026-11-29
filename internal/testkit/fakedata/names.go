package fakedata

import (
	"fmt"
	"math/rand/v2"
	"strings"
)

// list tách danh sách đặt trong một chuỗi, các mục cách nhau bằng "|".
func list(s string) []string { return strings.Split(s, "|") }

func families() []string {
	return list("Nguyễn|Trần|Lê|Phạm|Hoàng|Huỳnh|Phan|Vũ|Võ|Đặng|Bùi|Đỗ")
}

func middles() []string {
	return list("Thị|Văn|Ngọc|Minh|Thanh|Thu|Kim|Bảo|Phương|Khánh|Mỹ|Hải")
}

func givens() []string {
	return list("Anh|Linh|Trang|Hương|Hà|Mai|Lan|Hằng|Nhung|Thảo|Hoa|Yến|Vy|Tâm|Hạnh|Dung|Huyền|Nga|Giang|Chi|" +
		"Thủy|Hiền|Oanh|Loan|Nhi|My|Uyên|Trinh")
}

func kinds() []string {
	return list("Áo sơ mi|Áo thun|Áo kiểu|Áo khoác|Váy liền|Chân váy|Quần âu|Quần jean|Đầm maxi|Đồ ngủ|Áo len|" +
		"Quần short")
}

func styles() []string {
	return list("cổ tròn|cổ vuông|tay phồng|form rộng|dáng suông|xếp ly|phối nút|lụa mềm|linen|kẻ sọc|hoa nhí|" +
		"trơn basic|cạp cao|dáng A|cổ đức|dây rút|voan nhẹ|tweed")
}

func colors() []string {
	return list("Đen|Trắng|Be|Xanh navy|Đỏ đô|Hồng phấn|Xám|Nâu")
}

func sizes() []string {
	return list("S|M|L|XL|XXL|Free size")
}

// PersonName là một họ tên ba chữ (họ, đệm, tên) từ r.
func PersonName(r *rand.Rand) string {
	return families()[r.IntN(len(families()))] + " " + middles()[r.IntN(len(middles()))] + " " + givens()[r.IntN(len(givens()))]
}

// ProductCode là mã mẫu thứ i (0…): "TH" + 5 chữ số (TH00001…). Không phụ thuộc rand: cùng chỉ số, cùng mã.
func ProductCode(i int) string { return fmt.Sprintf("TH%05d", i+1) }

// ProductName là tên mẫu thứ i: loại + kiểu, thêm số thứ tự khi vòng lặp hết tổ hợp (không trùng trong 10⁴ mẫu).
func ProductName(i int) string {
	n := len(kinds()) * len(styles())
	name := kinds()[i%len(kinds())] + " " + styles()[(i/len(kinds()))%len(styles())]
	if round := i / n; round > 0 {
		name += fmt.Sprintf(" mẫu %d", round+1)
	}
	return name
}

// VariantColor là màu của biến thể thứ j của một mẫu (j = 0… trong mẫu); với j < 8 tổ hợp màu/cỡ không trùng nhau
// (duyệt màu trước, cỡ tăng khi hết màu).
func VariantColor(j int) string { return colors()[j%len(colors())] }

// VariantSize là cỡ của biến thể thứ j của một mẫu (xem VariantColor).
func VariantSize(j int) string { return sizes()[(j/len(colors()))%len(sizes())] }
