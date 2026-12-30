package invoice

import "testing"

// Khóa so trùng của tên xuất hóa đơn: gộp hoa thường, NFC, khoảng trắng; giữ dấu.
func TestFoldName(t *testing.T) {
	t.Parallel()
	cases := []struct{ name, in, want string }{
		{"viết thường", "ÁO SƠ MI NỮ", "áo sơ mi nữ"},
		{"chữ Đ", "ĐẦM Lụa", "đầm lụa"},
		{"gộp khoảng trắng", "  váy \t BÒ\n", "váy bò"},
		{"dạng tổ hợp về NFC", "A\u0301o so\u031B mi", "áo sơ mi"},
		{"giữ dấu", "Váy bó", "váy bó"},
		{"không dấu giữ nguyên", "Ao so mi nu", "ao so mi nu"},
		{"rỗng", "   ", ""},
	}
	for _, c := range cases {
		if got := foldName(c.in); got != c.want {
			t.Errorf("%s: foldName(%q) = %q, mong %q", c.name, c.in, got, c.want)
		}
	}
	if foldName("Váy bò") == foldName("Váy bó") {
		t.Error("hai tên khác dấu phải khác khóa")
	}
	if foldName("váy  BÒ") != foldName("Váy bò") {
		t.Error("khác hoa thường và khoảng trắng phải cùng khóa")
	}
}
