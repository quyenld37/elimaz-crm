package catalog

import "testing"

// Luật trùng tên giá trị (chủ shop 25/12/2026); màn hình dùng cùng luật (findValue của console).
func TestSameValueName(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		have, typed string
		want        bool
	}{
		{"Đen", "đen", true},
		{"Đen", " ĐEN ", true},
		{"Đỏ  đô", "đỏ đô", true},
		{"Đen", "den", true}, // gõ không dấu: hiểu là cái đã có
		{"Đỏ ruby", "do ruby", true},
		{"Đỏ", "Đo\u0309", true}, // dấu rời (NFD) và dựng sẵn là một
		{"Đỏ", "Đô", false},
		{"Be", "Bé", false},
		{"Den", "Đen", false}, // cái đã có không dấu, gõ có dấu: hai tên khác nhau
		{"Đỏ", "Đỏ đô", false},
	} {
		if got := sameValueName(c.have, c.typed); got != c.want {
			t.Errorf("có %q, gõ %q: %v, muốn %v", c.have, c.typed, got, c.want)
		}
	}
}
