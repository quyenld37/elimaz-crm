package cash

import (
	"strings"
	"testing"
)

// Mẫu của đặc tả NAPAS "QR Format T&C" v1.5.2 (bản tiếng Anh 10/2022, vietqr.net), mục 6.3.1 (QR tĩnh) và 6.3.3 (QR động):
// kiểm cách tính CRC. Mẫu 6.3.3 có thêm trường con 62-01 nên không dựng lại được bằng BuildVietQR.
func TestVietQR_CRCOfNapasSpec(t *testing.T) {
	t.Parallel()
	for _, s := range []string{
		"00020101021138570010A00000072701270006970403011200110123456780208QRIBFTTA53037045802VN6304F4E5",
		"00020101021238570010A00000072701270006970403011300110123456780208QRIBFTTA530370454061800005802VN62340107NPS68690819thanh toan don hang63042E2E",
	} {
		body, want := s[:len(s)-4], s[len(s)-4:]
		if got := crc16(body); got != want {
			t.Errorf("CRC của %s = %s, mong %s", body, got, want)
		}
	}
}

// Ba chuỗi đầy đủ chép từ README của hai thư viện công khai trên npm: vietnam-qr-pay (mẫu 1.000đ, mẫu 999.999đ) và
// napas-qr 1.0.4 (mẫu 10.000đ). Chưa đối chiếu được với chuỗi quét thật của SePay (TT-0).
func TestVietQR_KnownSamples(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		bin, account string
		amount       int64
		memo, want   string
	}{
		{
			"970416", "257678859", 1000, "Chuyen tien",
			"00020101021238530010A0000007270123000697041601092576788590208QRIBFTTA5303704540410005802VN62150811Chuyen tien6304BBB8",
		},
		{
			"970416", "257678859", 999999, "Cam on nhe",
			"00020101021238530010A0000007270123000697041601092576788590208QRIBFTTA530370454069999995802VN62140810Cam on nhe6304E786",
		},
		{
			"970416", "257678859", 10000, "Chuyen tien",
			"00020101021238530010A0000007270123000697041601092576788590208QRIBFTTA53037045405100005802VN62150811Chuyen tien630453E6",
		},
	} {
		got, err := BuildVietQR(c.bin, c.account, c.amount, c.memo)
		if err != nil || got != c.want {
			t.Errorf("BuildVietQR(%s, %d, %q)\n có   %s (%v)\n mong %s", c.account, c.amount, c.memo, got, err, c.want)
		}
	}
}

func TestVietQR_RejectsBadInput(t *testing.T) {
	t.Parallel()
	const bin, acc, memo = "970416", "257678859", "ELZABCDEFGH"
	for _, c := range []struct {
		name, bin, account string
		amount             int64
		memo               string
	}{
		{"mã ngân hàng thiếu số", "97041", acc, 1000, memo},
		{"mã ngân hàng có chữ", "97041A", acc, 1000, memo},
		{"số tài khoản rỗng", bin, "", 1000, memo},
		{"số tài khoản quá dài", bin, strings.Repeat("1", 20), 1000, memo},
		{"số tài khoản có dấu cách", bin, "2576 78859", 1000, memo},
		{"số tiền 0", bin, acc, 0, memo},
		{"số tiền âm", bin, acc, -1000, memo},
		{"số tiền quá 13 chữ số", bin, acc, 10_000_000_000_000, memo},
		{"nội dung rỗng", bin, acc, 1000, ""},
		{"nội dung quá 25 ký tự", bin, acc, 1000, strings.Repeat("A", 26)},
		{"nội dung có dấu tiếng Việt", bin, acc, 1000, "Chuyển tiền"},
	} {
		if got, err := BuildVietQR(c.bin, c.account, c.amount, c.memo); err == nil || got != "" {
			t.Errorf("%s: có %q, %v; mong lỗi", c.name, got, err)
		}
	}
}
