package spx

import (
	"testing"

	"elimaz.com.vn/crm/internal/platform/logging"
)

// SĐT của 1.11 ("max length: 9 digits, Must be numeric, eg. For VN: 912345678"): 0 + 9 số, 84 + 9 số, +84, có khoảng
// trắng/chấm/gạch → 9 số; 1800/1900 8 chữ số giữ nguyên; đã 9 số giữ nguyên; còn lại → spx_phone_invalid.
func TestPhone9(t *testing.T) {
	for _, c := range []struct {
		in, want string
	}{
		{"0912345678", "912345678"},
		{"84912345678", "912345678"},
		{"+84 912.345-678", "912345678"},
		{"912345678", "912345678"},
		{"19001234", "19001234"},
		{"18001234", "18001234"},
		{"01234567890", ""},
		{"1800123456", ""},
		{"091234567", ""},
		{"012345678", ""},
		{"09x2345678", ""},
		{"", ""},
	} {
		got, err := phone9(logging.Phone(c.in), "người nhận")
		if got != c.want || (c.want == "") != (err != nil) {
			t.Errorf("phone9(%q) = %q %v, muốn %q", c.in, got, err, c.want)
		}
		if err != nil && errorCode(err) != codePhone {
			t.Errorf("phone9(%q) mã lỗi %q", c.in, errorCode(err))
		}
	}
}
