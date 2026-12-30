package cash_test

import (
	"bytes"
	"crypto/rand"
	"regexp"
	"testing"
	"testing/iotest"

	"elimaz.com.vn/crm/internal/modules/cash"
)

func TestTransferCode_Alphabet(t *testing.T) {
	t.Parallel()
	re := regexp.MustCompile(`^ELZ[2-9A-HJ-NP-Z]{8}$`)
	seen := map[string]bool{}
	chars := map[rune]bool{}
	for range 5000 {
		c, err := cash.NewTransferCode(rand.Reader)
		if err != nil || !re.MatchString(c) {
			t.Fatalf("mã %q sai dạng (%v)", c, err)
		}
		if seen[c] {
			t.Fatalf("mã %s lặp", c)
		}
		seen[c] = true
		for _, r := range c[3:] {
			chars[r] = true
		}
		if got, ok := cash.ExtractTransferCode(c); !ok || got != c {
			t.Fatalf("không tách lại được mã %s: %q", c, got)
		}
	}
	if len(chars) != 32 {
		t.Errorf("dùng %d ký tự, mong đủ 32", len(chars))
	}
	// Mọi giá trị byte rơi đều vào bảng chữ: 256 chia hết cho 32.
	if c, err := cash.NewTransferCode(bytes.NewReader([]byte{0, 31, 32, 255, 1, 2, 3, 4})); err != nil || c != "ELZ2Z2Z3456" {
		t.Errorf("mã từ nguồn cố định = %q, %v", c, err)
	}
	if c, err := cash.NewTransferCode(iotest.ErrReader(iotest.ErrTimeout)); err == nil || c != "" {
		t.Errorf("nguồn ngẫu nhiên hỏng mà vẫn ra mã %q", c)
	}
}

func TestExtractTransferCode(t *testing.T) {
	t.Parallel()
	for _, c := range []struct{ name, content, want string }{
		{"đúng mã", "ELZABCD2345", "ELZABCD2345"},
		{"thêm chữ trước sau", "MBVCB.123 ELZABCD2345 FT2636 chuyen khoan", "ELZABCD2345"},
		{"dính chữ trước sau", "0912ELZABCD2345NGUYEN", "ELZABCD2345"},
		{"bị chèn dấu cách", "ELZ ABCD 2345 thanh toan", "ELZABCD2345"},
		{"xuống dòng, tab", "ELZAB\nCD\t2345", "ELZABCD2345"},
		{"viết thường", "elzabcd2345", "ELZABCD2345"},
		{"hai mã lấy mã đầu", "ELZABCD2345 ELZWXYZ6789", "ELZABCD2345"},
		{"không có mã", "chuyen tien mua vay", ""},
		{"mã cụt", "ELZABCD234", ""},
		{"có ký tự ngoài bảng", "ELZABCD0123", ""},
		{"rỗng", "", ""},
	} {
		got, ok := cash.ExtractTransferCode(c.content)
		if got != c.want || ok != (c.want != "") {
			t.Errorf("%s: %q, %v; mong %q", c.name, got, ok, c.want)
		}
	}
}
