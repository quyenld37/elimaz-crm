// Package fakedata sinh dữ liệu giả thuần (tên, địa chỉ, SĐT, mã mẫu) cho bản thử (`crm seed-staging`, kế hoạch M7
// Task 275): không database, không module, mọi lựa chọn đi qua một rand.Rand do bên gọi gieo (cùng hạt giống → cùng
// dữ liệu). SĐT chỉ nằm trong dải 09999xxxxx để không bao giờ trùng số thật và dễ nhận ra ở mọi bảng.
package fakedata

import "fmt"

// PhonePrefix là đầu của mọi SĐT giả; PhoneSpace là số SĐT giả có thể sinh (5 chữ số cuối).
const (
	PhonePrefix = "09999"
	PhoneSpace  = 100_000
)

// Phone là SĐT giả thứ k (0 ≤ k < PhoneSpace), dạng nhập "09999xxxxx" (10 số; customer.NormalizePhone chấp nhận).
// k ngoài dải → ("", false). Hai k khác nhau luôn ra hai số khác nhau.
func Phone(k int) (string, bool) {
	if k < 0 || k >= PhoneSpace {
		return "", false
	}
	return fmt.Sprintf("%s%05d", PhonePrefix, k), true
}

// IsStagingPhone cho biết s là SĐT dạng nhập 09999xxxxx (đúng 10 chữ số, đầu 09999).
func IsStagingPhone(s string) bool {
	if len(s) != 10 || s[:5] != PhonePrefix {
		return false
	}
	for _, c := range s {
		if c < '0' || c > '9' {
			return false
		}
	}
	return true
}
