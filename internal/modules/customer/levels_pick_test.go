package customer_test

import (
	"testing"

	"elimaz.com.vn/crm/internal/modules/customer"
)

// Chưa có đơn giao thành công thì chưa có hạng; có rồi thì lấy hạng cao nhất mà mức tiền không vượt số đã mua.
func TestPickLevel(t *testing.T) {
	t.Parallel()
	levels := []customer.Level{
		{Position: 1},
		{Position: 2, MinSpent: 2_000_000},
		{Position: 3, MinSpent: 5_000_000},
		{Position: 4, MinSpent: 10_000_000},
		{Position: 5, MinSpent: 20_000_000},
	}
	for name, c := range map[string]struct {
		spent, delivered int64
		want             int // 0: chưa có hạng
	}{
		"chưa có đơn":                    {0, 0, 0},
		"một đơn 50.000":                 {50_000, 1, 1},
		"đã mua, 12 tháng qua không mua": {0, 3, 1},
		"thiếu 1đ":                       {1_999_999, 1, 1},
		"đúng mốc":                       {2_000_000, 1, 2},
		"giữa hai mốc":                   {9_999_999, 2, 3},
		"trên mốc cao nhất":              {99_000_000, 9, 5},
	} {
		got := 0
		if l := customer.PickLevel(levels, c.spent, c.delivered); l != nil {
			got = l.Position
		}
		if got != c.want {
			t.Errorf("%s: hạng %d, muốn %d", name, got, c.want)
		}
	}
	if l := customer.PickLevel(nil, 1, 1); l != nil {
		t.Errorf("shop chưa có hạng nào: %+v", l)
	}
}
