package affiliate

import "testing"

func TestRecipientSet(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		orders [][2]string // SĐT, địa chỉ
		want   int
	}{
		"rỗng":                              {nil, 0},
		"cùng SĐT, khác địa chỉ":            {[][2]string{{"1", "a"}, {"1", "b"}}, 1},
		"cùng địa chỉ, khác SĐT":            {[][2]string{{"1", "a"}, {"2", "a"}}, 1},
		"khác cả hai":                       {[][2]string{{"1", "a"}, {"2", "b"}}, 2},
		"đơn thứ ba nối hai người":          {[][2]string{{"1", "a"}, {"2", "b"}, {"1", "b"}}, 1},
		"nối bắc cầu nhiều bước":            {[][2]string{{"1", "a"}, {"2", "b"}, {"3", "c"}, {"3", "b"}, {"2", "a"}}, 1},
		"đơn lặp lại không đổi":             {[][2]string{{"1", "a"}, {"1", "a"}, {"1", "a"}}, 1},
		"thiếu địa chỉ không gộp với nhau":  {[][2]string{{"1", ""}, {"2", ""}, {"1", ""}}, 2},
		"thiếu cả hai: mỗi đơn một người":   {[][2]string{{"", ""}, {"", ""}}, 2},
		"SĐT trùng chữ của địa chỉ là khác": {[][2]string{{"a", ""}, {"", "a"}}, 2},
	} {
		s := &recipientSet{parent: map[string]string{}}
		for _, o := range c.orders {
			s.add(o[0], o[1])
		}
		if s.count != c.want {
			t.Errorf("%s: %d người, muốn %d", name, s.count, c.want)
		}
	}
}
