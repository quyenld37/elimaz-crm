package httpapi

import (
	"context"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/cache"
)

// Test bắt đột biến còn sống của servicekey.go và admission.go (đợt mutation M5).

// mutKeyVerifier dựng tenant có một khóa web.catalog.read và bộ kiểm khóa không báo hiệu chạy theo đồng hồ giả
// (o.Now bị thay bằng đồng hồ đó).
func mutKeyVerifier(t *testing.T, o ServiceKeyOptions) (*keyFixture, identity.ServiceKey, string, *fakeClock, *KeyVerifier) {
	t.Helper()
	f := newKeyFixture(t)
	k, full := f.key(nil, "web.catalog.read")
	clock := newFakeClock()
	o.Now = clock.Now
	return f, k, full, clock, NewServiceKeyVerifier(f.staff.App, nil, o)
}

// Run dừng khi còn lần dùng chờ ghi: phần chờ được ghi nốt (hạn 5 s, không phải 0) dù ctx của Run đã hủy.
func TestMutM5Web_ShutdownFlushWritesPending(t *testing.T) {
	t.Parallel()
	f, k, full, clock, v := mutKeyVerifier(t, ServiceKeyOptions{})
	if _, err := v.Verify(t.Context(), full, netip.Addr{}); err != nil {
		t.Fatal(err)
	}
	<-v.kick // bỏ tín hiệu: Run chỉ còn nhánh ctx.Done (ghi nốt lúc dừng)
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	v.Run(ctx)
	if got := v.touches.Load(); got != 1 {
		t.Fatalf("dừng phải ghi nốt lần dùng chờ, ghi %d", got)
	}
	if got := lastUsed(t, f, k.ID); got == nil || !got.Equal(clock.Now()) {
		t.Fatalf("last_used_at = %v, mong %v", got, clock.Now())
	}
}

// Lần dùng cách lần ghi trước đúng TouchEvery là tới hạn (>=); sớm hơn 1 ns thì chưa.
func TestMutM5Web_TouchDueExactlyAtGap(t *testing.T) {
	t.Parallel()
	_, _, full, clock, v := mutKeyVerifier(t, ServiceKeyOptions{TouchEvery: time.Minute})
	pending := func() int {
		v.mu.Lock()
		defer v.mu.Unlock()
		n := len(v.pending)
		clear(v.pending)
		return n
	}
	verify := func() {
		t.Helper()
		if _, err := v.Verify(t.Context(), full, netip.Addr{}); err != nil {
			t.Fatal(err)
		}
	}
	verify()
	if n := pending(); n != 1 {
		t.Fatalf("lần dùng đầu: %d chờ ghi", n)
	}
	clock.Add(time.Minute - time.Nanosecond)
	verify()
	if n := pending(); n != 0 {
		t.Fatalf("chưa đủ 1 phút mà đã chờ ghi: %d", n)
	}
	clock.Add(time.Nanosecond)
	verify()
	if n := pending(); n != 1 {
		t.Fatalf("đúng 1 phút phải tới hạn ghi, có %d", n)
	}
}

// flush ghi mọi mốc của một tenant (hai khóa, hai mốc khác nhau) và lỗi của một tenant (tenant rỗng → ErrNoTenant)
// không làm bỏ tenant còn lại. Thứ tự duyệt map ngẫu nhiên: 16 vòng để tenant lỗi chắc chắn có lần đứng trước.
func TestMutM5Web_FlushAllTimesAndTenants(t *testing.T) {
	t.Parallel()
	f := newKeyFixture(t)
	k1, _ := f.key(nil, "web.catalog.read")
	k2, _ := f.key(nil, "web.catalog.read")
	v := NewServiceKeyVerifier(f.staff.App, nil, ServiceKeyOptions{Logger: slog.New(slog.DiscardHandler)})
	base := newFakeClock().Now()
	for r := range 16 {
		t1 := base.Add(time.Duration(r) * time.Minute)
		t2 := t1.Add(time.Second)
		v.mu.Lock()
		v.pending[k1.ID] = pendingTouch{tenant: f.tenant, at: t1}
		v.pending[k2.ID] = pendingTouch{tenant: f.tenant, at: t2}
		v.pending[uuid.New()] = pendingTouch{tenant: uuid.Nil, at: t1}
		v.mu.Unlock()
		v.flush(t.Context())
		if got := lastUsed(t, f, k1.ID); got == nil || !got.Equal(t1) {
			t.Fatalf("vòng %d: khóa 1 last_used_at = %v, mong %v", r, got, t1)
		}
		if got := lastUsed(t, f, k2.ID); got == nil || !got.Equal(t2) {
			t.Fatalf("vòng %d: khóa 2 last_used_at = %v, mong %v", r, got, t2)
		}
	}
}

// recordingLimiter: RateLimiter thử luôn cho qua, ghi lại khóa chủ thể đã nhận.
type recordingLimiter struct {
	mu   sync.Mutex
	keys []string
}

func (l *recordingLimiter) Allow(_ context.Context, _ cache.Limit, key string) cache.RateDecision {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.keys = append(l.keys, key)
	return cache.RateDecision{Allowed: true}
}

func (*recordingLimiter) Peek(context.Context, cache.Limit, string) cache.RateDecision {
	return cache.RateDecision{Allowed: true}
}

// Secret có sẵn được dùng nguyên (hai cổng cùng Secret → cùng khóa chủ thể); Secret rỗng → khóa ngẫu nhiên riêng mỗi
// cổng (khóa chủ thể khác nhau, không phải HMAC với khóa rỗng).
func TestMutM5Web_AdmissionSecret(t *testing.T) {
	t.Parallel()
	keysOf := func(secret []byte) []string {
		l := &recordingLimiter{}
		mw := NewFlashAdmission(FlashAdmissionOptions{
			Gate: &fakeGate{admit: true}, Limiter: l, Secret: secret,
			Customer: cache.DefaultLimits().FlashCustomer, IP: cache.DefaultLimits().FlashIP,
		})
		e := &admitEnv{h: mutM5Mux(mw(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) })))}
		if rec := e.post(t, flashBody("0901234567", "203.0.113.7"), ""); rec.Code != http.StatusOK {
			t.Fatalf("lượt mua: %d %s", rec.Code, rec.Body.String())
		}
		return l.keys
	}
	secret := []byte("khoa-hmac-thu-cua-test-du-32-ky-tu!!")
	a, b := keysOf(secret), keysOf(secret)
	if len(a) != 2 || strings.Join(a, ",") != strings.Join(b, ",") {
		t.Fatalf("cùng Secret phải cùng khóa chủ thể: %v / %v", a, b)
	}
	c, d := keysOf(nil), keysOf(nil)
	if len(c) != 2 || c[0] == d[0] || c[0] == a[0] {
		t.Fatalf("Secret rỗng phải sinh khóa ngẫu nhiên riêng: %v / %v / %v", c, d, a)
	}
}

func mutM5Mux(h http.Handler) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("POST /api/v1/web/flash-sales/{saleId}/items/{itemId}/buy", h)
	return requestID(mux)
}

// bodyOfLen trả thân lượt mua hợp lệ dài đúng n byte (đệm ở externalRef).
func bodyOfLen(t *testing.T, n int, phone, ip string) string {
	t.Helper()
	pre, post := `{"externalRef":"`, `","phone":"`+phone+`","qty":1,"clientIp":"`+ip+`"}`
	pad := n - len(pre) - len(post)
	if pad < 0 {
		t.Fatalf("n = %d quá nhỏ", n)
	}
	return pre + strings.Repeat("x", pad) + post
}

// Biên của cổng: thân đúng 2048 byte qua nguyên vẹn, 2049 byte → 413; X-Attempt 10 hợp lệ; không có người gọi đã xác
// thực → 400; đếm flash_result chỉ cho lượt bị từ chối; câu trả lời 200 của handler không bị gắn Retry-After.
func TestMutM5Web_AdmissionBoundaries(t *testing.T) {
	t.Parallel()
	e := newAdmitEnv(t)

	body := bodyOfLen(t, flashBodyMax, "0901000001", "203.0.113.1")
	rec := e.post(t, body, "")
	if got, _ := e.body.Load().(string); rec.Code != http.StatusOK || got != body {
		t.Fatalf("thân 2048 byte: %d %s, handler nhận %d byte", rec.Code, rec.Body.String(), len(got))
	}
	if ra := rec.Header().Get("Retry-After"); ra != "" {
		t.Fatalf("200 của handler không được có Retry-After, có %q", ra)
	}
	rec = e.post(t, bodyOfLen(t, flashBodyMax+1, "0901000002", "203.0.113.2"), "")
	if rec.Code != http.StatusRequestEntityTooLarge || errCode(t, rec) != codeBodyTooLarge {
		t.Fatalf("thân 2049 byte: %d %s", rec.Code, rec.Body.String())
	}
	if rec := e.post(t, flashBody("0901000003", "203.0.113.3"), "10"); rec.Code != http.StatusOK {
		t.Fatalf("X-Attempt 10: %d %s", rec.Code, rec.Body.String())
	}

	path := strings.Replace(strings.Replace(admitPath, "%s", uuid.NewString(), 1), "%s", testItemID, 1)
	req := httptest.NewRequestWithContext(t.Context(), http.MethodPost, path, strings.NewReader(flashBody("0901000004", "203.0.113.4")))
	noAuth := httptest.NewRecorder()
	e.h.ServeHTTP(noAuth, req)
	if noAuth.Code != http.StatusBadRequest || errCode(t, noAuth) != codeBadRequest {
		t.Fatalf("không có người gọi: %d %s", noAuth.Code, noAuth.Body.String())
	}
	if n := e.calls.Load(); n != 2 {
		t.Fatalf("handler chạy %d lần, mong 2", n)
	}

	byLabel := map[string]int64{}
	for _, r := range e.reg.Drain() {
		if r.Name == "flash_result" {
			byLabel[r.Label] += r.Count
		}
	}
	if byLabel[admitBadInput] != 2 || byLabel[admitPassed] != 0 {
		t.Fatalf("flash_result = %v, mong bad_input 2, không có admitted", byLabel)
	}
}
