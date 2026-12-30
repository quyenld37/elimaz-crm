package pos

import (
	"math"
	"strings"
	"testing"
)

// Chi phí cộng dồn không được vượt trần: vượt thì tổng tràn int64 và ca không kết được.
func TestExpenseFits(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		sum, amount int64
		want        bool
	}{
		"khoản đầu":                {0, 35_000, true},
		"vừa chạm trần":            {maxMoney - 1, 1, true},
		"vượt trần một đồng":       {maxMoney, 1, false},
		"một khoản quá trần":       {0, maxMoney + 1, false},
		"số không":                 {0, 0, false},
		"số âm":                    {0, -1, false},
		"khoản cực lớn":            {1, math.MaxInt64, false},
		"tổng đã hỏng, số âm":      {-1, 1, false},
		"tổng sát trần, khoản lớn": {maxMoney - 10, 11, false},
	} {
		if got := expenseFits(c.sum, c.amount); got != c.want {
			t.Errorf("%s: expenseFits(%d, %d) = %v, muốn %v", name, c.sum, c.amount, got, c.want)
		}
	}
}

func TestTextOK(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		s    string
		want bool
	}{
		"bình thường": {"mua nước", true},
		"rỗng":        {"", true},
		"đủ dài":      {strings.Repeat("ă", maxText), true},
		"quá dài":     {strings.Repeat("ă", maxText+1), false},
		"có NUL":      {"a\x00b", false},
	} {
		if got := textOK(c.s); got != c.want {
			t.Errorf("%s: textOK = %v, muốn %v", name, got, c.want)
		}
	}
}
