package reporting_test

import (
	"testing"

	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/modules/reporting"
)

// Quy luật (Task 271): chuỗi ngày ngẫu nhiên xanh, đỏ, thiếu dòng → exitReady đúng khi và chỉ khi đã đủ 14 ngày và 7
// ngày gần nhất (n-6..n) liền nhau đều xanh; consecutiveGreen là số ngày xanh liền tính từ ngày n lùi về.
func TestWatchStatusProperty(t *testing.T) {
	t.Parallel()
	rapid.Check(t, func(rt *rapid.T) {
		n := rapid.IntRange(0, 40).Draw(rt, "daysSinceOpen")
		greens := map[int]bool{} // ngày thiếu dòng: không có khóa; đỏ: false
		for i := 1; i <= n+3; i++ {
			switch rapid.IntRange(0, 9).Draw(rt, "state") {
			case 0:
				// thiếu dòng
			case 1, 2:
				greens[i] = false
			default:
				greens[i] = true
			}
		}
		streak := 0
		for i := n; i >= 1 && greens[i]; i-- {
			streak++
		}
		wantReady := n >= 14 && streak >= 7
		gotStreak, gotReady := reporting.WatchStatus(n, greens)
		if gotStreak != streak || gotReady != wantReady {
			rt.Fatalf("n=%d: got (%d,%v), want (%d,%v)", n, gotStreak, gotReady, streak, wantReady)
		}
	})
}

// WatchGreen: xanh khi và chỉ khi stock_ok và cod_ok cùng true và không có việc in_doubt quá 24 giờ (thiếu = không xanh).
func TestWatchGreenProperty(t *testing.T) {
	t.Parallel()
	tri := func(rt *rapid.T, name string) *bool {
		switch rapid.IntRange(0, 2).Draw(rt, name) {
		case 0:
			return nil
		case 1:
			return bptr(false)
		}
		return bptr(true)
	}
	rapid.Check(t, func(rt *rapid.T) {
		s, c := tri(rt, "stock"), tri(rt, "cod")
		n := rapid.IntRange(0, 3).Draw(rt, "inDoubt")
		want := s != nil && *s && c != nil && *c && n == 0
		if got := reporting.WatchGreen(s, c, n); got != want {
			rt.Fatalf("WatchGreen(%v,%v,%d) = %v, want %v", s, c, n, got, want)
		}
	})
}
