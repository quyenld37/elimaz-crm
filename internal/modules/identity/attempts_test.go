package identity

import (
	"fmt"
	"net/netip"
	"testing"
	"time"
)

var attemptsT0 = time.Date(2026, 12, 27, 1, 0, 0, 0, time.UTC) //nolint:gochecknoglobals // mốc giờ cố định của test

func TestAttempts_SlidingWindow(t *testing.T) {
	t.Parallel()
	l := newAttemptLimiter(100)
	key := []attemptTier{{"a", 3}}
	for i := range 3 {
		if _, _, ok := l.reserve(attemptsT0.Add(time.Duration(i)*time.Minute), key...); !ok {
			t.Fatalf("lần %d phải còn chỗ", i+1)
		}
	}
	_, wait, ok := l.reserve(attemptsT0.Add(3*time.Minute), key...)
	if ok || wait != 7*time.Minute {
		t.Fatalf("lần 4: ok=%v, chờ %v, mong 7 phút (lần đầu ra khỏi cửa sổ 10 phút)", ok, wait)
	}
	s, _, ok := l.reserve(attemptsT0.Add(10*time.Minute), key...)
	if !ok {
		t.Fatal("lần đầu đã ra khỏi cửa sổ thì phải còn chỗ")
	}
	s.giveBack()
	s.giveBack() // gọi thừa không trả thêm
	if _, _, ok := l.reserve(attemptsT0.Add(10*time.Minute), key...); !ok {
		t.Fatal("chỗ đã trả phải dùng lại được")
	}
	if _, _, ok := l.reserve(attemptsT0.Add(10*time.Minute), key...); ok {
		t.Fatal("trả thừa không được sinh thêm chỗ")
	}
}

// IPv4 đếm từng địa chỉ; IPv6 đếm cả /64 lẫn /48; ::ffff:a.b.c.d là IPv4; địa chỉ thiếu chung một chỗ.
func TestAttempts_IPTiers(t *testing.T) {
	t.Parallel()
	reserve := func(l *attemptLimiter, ip string) bool {
		var a netip.Addr
		if ip != "" {
			a = netip.MustParseAddr(ip)
		}
		_, _, ok := l.reserve(attemptsT0, ipTiers(a)...)
		return ok
	}
	use := func(l *attemptLimiter, n int, ip func(int) string) (passed int) {
		for i := range n {
			if reserve(l, ip(i)) {
				passed++
			}
		}
		return passed
	}
	l := newAttemptLimiter(1000)
	if n := use(l, 25, func(int) string { return "203.0.113.7" }); n != 20 {
		t.Errorf("IPv4: %d lần qua, mong 20", n)
	}
	if reserve(l, "::ffff:203.0.113.7") {
		t.Error("::ffff: phải đếm chung với IPv4")
	}
	if !reserve(l, "203.0.113.8") {
		t.Error("IPv4 khác phải còn chỗ")
	}
	if n := use(l, 25, func(i int) string { return fmt.Sprintf("2001:db8:1:1::%x", i+1) }); n != 20 {
		t.Errorf("cùng /64: %d lần qua, mong 20", n)
	}
	// Bốn khối /64 nữa cùng /48: đã 20, thêm đúng 80; lần bị /64 chặn không trừ vào /48.
	if n := use(l, 200, func(i int) string { return fmt.Sprintf("2001:db8:1:%x::1", i+2) }); n != 80 {
		t.Errorf("cùng /48: thêm %d lần qua, mong 80", n)
	}
	if n := use(l, 25, func(int) string { return "" }); n != 20 {
		t.Errorf("thiếu địa chỉ: %d lần qua, mong 20 (chung một chỗ đếm)", n)
	}
}

// Đầy bảng: số đang có giữ nguyên, địa chỉ mới đi tiếp mà không đếm; chỗ hết cửa sổ được dọn.
func TestLogin_IPTableFull(t *testing.T) {
	t.Parallel()
	l := newAttemptLimiter(2)
	a, b, c := attemptTier{"a", 1}, attemptTier{"b", 5}, attemptTier{"c", 1}
	l.reserve(attemptsT0, a)
	l.reserve(attemptsT0, b)
	for range 3 {
		s, _, ok := l.reserve(attemptsT0, c)
		if !ok || s.counted {
			t.Fatal("địa chỉ mới khi bảng đầy: phải đi tiếp và không được đếm")
		}
	}
	if _, _, ok := l.reserve(attemptsT0, a); ok {
		t.Fatal("ai đang bị chặn vẫn phải bị chặn khi bảng đầy")
	}
	later := attemptsT0.Add(attemptWindow)
	if s, _, ok := l.reserve(later, c); !ok || !s.counted {
		t.Fatal("chỗ hết cửa sổ phải được dọn cho địa chỉ mới")
	}
	if _, _, ok := l.reserve(later, c); ok {
		t.Fatal("địa chỉ mới sau khi dọn phải bị đếm")
	}
}
