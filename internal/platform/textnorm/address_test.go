package textnorm_test

import (
	"testing"

	"elimaz.com.vn/crm/internal/platform/textnorm"
)

func TestAddressKey(t *testing.T) {
	const want = "01|00004|so 12 ngo 5 nguyen trai"
	for _, street := range []string{
		"Số 12, Ngõ 5  Nguyễn Trãi.", "so 12 ngo5 nguyen trai", "SỐ 12; (NGÕ 5) NGUYỄN TRÃI",
		"Số 1\u200b2, Ngõ 5 Nguyễn\u200d Trãi\ufeff", "Số 12\tNgõ 5\nNguyễn Trãi", "Số 12 Ngõ 5 Nguyễn Trãi\x00\u3164",
		"Số 12 Ngõ 5 Nguyễn Trãi !", "Số 12 Ngõ 5 Nguyễn Trãi -", "Số 12 Ngõ 5 Nguyễn Trãi/", "#Số 12 | Ngõ 5 * Nguyễn_Trãi ✨",
	} {
		if got := textnorm.AddressKey("01", "00004", street); got != want {
			t.Errorf("khóa của %q = %q, muốn %q", street, got, want)
		}
	}
	for _, street := range []string{"12/3 Nguyễn Trãi", "12-3 Nguyễn Trãi"} {
		if textnorm.AddressKey("01", "00004", street) == textnorm.AddressKey("01", "00004", "12 3 Nguyễn Trãi") {
			t.Errorf("%q phải khác \"12 3 Nguyễn Trãi\"", street)
		}
	}
	if textnorm.AddressKey("01", "", "12 Lê Lợi") != "" || textnorm.AddressKey("01", "00004", " , - \u200b") != "" {
		t.Error("thiếu xã hay dòng địa chỉ phải rỗng")
	}
}
