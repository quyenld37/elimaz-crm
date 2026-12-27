package identity

import (
	"net/netip"
	"slices"
	"sync"
	"time"
)

// Giới hạn lần sai trong bộ nhớ (ADR-53 quyết định 4, 6).
const (
	attemptWindow      = 10 * time.Minute
	attemptsPerAddress = 20
	attemptsPerDevice  = 20
	attemptsPerBlock48 = 100
	maxAttemptKeys     = 200_000
	// fullSweepEvery: khi bảng đầy, dọn chỗ hết cửa sổ nhiều nhất mỗi chừng này một lần (duyệt cả bảng).
	fullSweepEvery = 5 * time.Second
)

// attemptTier là một chỗ đếm và ngưỡng của nó.
type attemptTier struct {
	key   string
	limit int
}

// attemptLimiter đếm lần thử sai theo cửa sổ trượt. Chỗ được giữ trước khi thử và tính ngay là lần sai; đúng hay chưa
// thử được thì trả lại (giveBack). Nhờ vậy gửi song song không vượt ngưỡng, và tiến trình bỏ dở giữa chừng vẫn tính.
type attemptLimiter struct {
	mu        sync.Mutex
	max       int
	hits      map[string][]time.Time
	lastSweep time.Time
}

func newAttemptLimiter(maxKeys int) *attemptLimiter {
	return &attemptLimiter{max: maxKeys, hits: map[string][]time.Time{}}
}

// attemptSlot là chỗ đang giữ. counted false: bảng đầy nên có tầng không đếm được.
type attemptSlot struct {
	l       *attemptLimiter
	keys    []string
	at      time.Time
	counted bool
}

// reserve giữ một chỗ ở mọi tầng, hoặc không giữ tầng nào và trả thời gian phải chờ. Bảng đầy: số đang có giữ nguyên,
// khóa mới được đi tiếp mà không đếm (không xóa số cũ, vì người dò sẽ tự gỡ chặn bằng cách làm đầy bảng).
func (l *attemptLimiter) reserve(now time.Time, tiers ...attemptTier) (*attemptSlot, time.Duration, bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.sweep(now)
	var wait time.Duration
	for _, t := range tiers {
		hs := l.fresh(t.key, now)
		if n := len(hs); n >= t.limit {
			wait = max(wait, hs[n-t.limit].Add(attemptWindow).Sub(now))
		}
	}
	if wait > 0 {
		return nil, wait, false
	}
	s := &attemptSlot{l: l, at: now, counted: true}
	for _, t := range tiers {
		if _, known := l.hits[t.key]; !known && len(l.hits) >= l.max {
			s.counted = false
			continue
		}
		l.hits[t.key] = append(l.hits[t.key], now)
		s.keys = append(s.keys, t.key)
	}
	return s, 0, true
}

// fresh bỏ các lần đã ra khỏi cửa sổ của key và trả phần còn lại; hết thì xóa khóa.
func (l *attemptLimiter) fresh(key string, now time.Time) []time.Time {
	hs, ok := l.hits[key]
	if !ok {
		return nil
	}
	cutoff := now.Add(-attemptWindow)
	hs = slices.DeleteFunc(hs, func(t time.Time) bool { return !t.After(cutoff) })
	if len(hs) == 0 {
		delete(l.hits, key)
		return nil
	}
	l.hits[key] = hs
	return hs
}

// sweep dọn chỗ hết cửa sổ: mỗi cửa sổ một lần, hoặc sớm hơn khi bảng đầy.
func (l *attemptLimiter) sweep(now time.Time) {
	every := attemptWindow
	if len(l.hits) >= l.max {
		every = fullSweepEvery
	}
	if now.Sub(l.lastSweep) < every {
		return
	}
	l.lastSweep = now
	for k := range l.hits {
		l.fresh(k, now)
	}
}

// giveBack trả chỗ (đăng nhập đúng, hay chưa thử được mật khẩu nào); gọi nhiều lần, hay trên nil, không sao.
func (s *attemptSlot) giveBack() {
	if s == nil {
		return
	}
	s.l.mu.Lock()
	defer s.l.mu.Unlock()
	for _, k := range s.keys {
		hs := s.l.hits[k]
		if i := slices.Index(hs, s.at); i >= 0 {
			hs = slices.Delete(hs, i, i+1)
		}
		if len(hs) == 0 {
			delete(s.l.hits, k)
		} else {
			s.l.hits[k] = hs
		}
	}
	s.keys = nil
}

// ipTiers: IPv4 đếm từng địa chỉ; IPv6 đếm khối /64 và khối /48 cùng lúc; ::ffff:a.b.c.d là IPv4. Địa chỉ không hợp lệ
// (thiếu header ở máy thật) dùng chung một chỗ đếm.
func ipTiers(a netip.Addr) []attemptTier {
	a = a.Unmap().WithZone("")
	switch {
	case !a.IsValid():
		return []attemptTier{{"none", attemptsPerAddress}}
	case a.Is4():
		return []attemptTier{{a.String(), attemptsPerAddress}}
	}
	block := func(bits int) string {
		p, _ := a.Prefix(bits) // bits hợp lệ với IPv6: không lỗi
		return p.String()
	}
	return []attemptTier{{block(64), attemptsPerAddress}, {block(48), attemptsPerBlock48}}
}
