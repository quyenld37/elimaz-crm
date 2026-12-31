package invoice

import (
	"strings"

	"golang.org/x/text/unicode/norm"
)

// foldName trả khóa so trùng của tên xuất hóa đơn (cột invoice.names.name_fold): đưa về NFC, viết thường, mọi chuỗi
// khoảng trắng gộp thành một dấu cách, bỏ khoảng trắng đầu cuối. Giữ nguyên dấu (chủ shop 30/12/2026): "Váy bò" và
// "Váy bó" là hai tên, "váy  BÒ" trùng "Váy bò". Không dùng textnorm.Fold ở đây vì hàm đó bỏ dấu;
// ô tìm tên thì bỏ dấu (ListNames, chủ shop 31/12/2026).
func foldName(s string) string {
	return strings.Join(strings.Fields(strings.ToLower(norm.NFC.String(s))), " ")
}
