package webhooks_test

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"testing"

	"elimaz.com.vn/crm/internal/platform/webhooks"
)

// keyedSrc là nguồn tự kiểm chữ ký theo khóa tuyến và có thân trả lời riêng (như SePay).
type keyedSrc struct {
	routedSrc
	err error
}

func (*keyedSrc) VerifySignature([]byte, http.Header) bool { return false }

func (s *keyedSrc) VerifyRouted(_ context.Context, _ []byte, h http.Header, routeKey string) (bool, error) {
	return routeKey == rkA && h.Get("X-Routed-Sig") == "ok", s.err
}

func (*keyedSrc) AckBody() []byte { return []byte(`{"success": true}`) }

func keyedRig(t *testing.T, src *keyedSrc, limit int) *rig {
	t.Helper()
	return newRig(t, openDeadDB(t), func(o *webhooks.IngestOptions) {
		o.Sources = append(o.Sources, src)
		o.Lockout = webhooks.NewLockout(webhooks.LockoutOptions{Threshold: limit})
	})
}

// Nguồn có RoutedVerifier: khóa tuyến đúng thì nhận và trả thân của nguồn; khóa khác, đường không có khóa → 401.
func TestWebhooks_RoutedVerifierAndAck(t *testing.T) {
	t.Parallel()
	r := keyedRig(t, &keyedSrc{}, 100)
	if got := r.postPath(t, "/hooks/routed/"+rkA, []byte(`{}`)); got.status != http.StatusOK || strings.TrimSpace(got.body) != `{"success": true}` ||
		!strings.HasPrefix(got.ctype, "application/json") {
		t.Errorf("khóa đúng: %+v", got)
	}
	for _, path := range []string{"/hooks/routed/" + rkB, "/hooks/routed"} {
		if got := r.postPath(t, path, []byte(`{}`)); got.status != http.StatusUnauthorized || !strings.Contains(got.body, "bad_signature") {
			t.Errorf("%s: %+v", path, got)
		}
	}
}

// Không kiểm được chữ ký (database ngừng, thiếu khóa mã hóa): 503 để bên gửi gửi lại, không tính là chữ ký sai nên không
// chặn địa chỉ của nhà cung cấp.
func TestWebhooks_VerifierErrorIs503(t *testing.T) {
	t.Parallel()
	src := &keyedSrc{err: errors.New("database ngừng")}
	r := keyedRig(t, src, 1)
	for range 3 {
		if got := r.postPath(t, "/hooks/routed/"+rkA, []byte(`{}`)); got.status != http.StatusServiceUnavailable {
			t.Fatalf("không kiểm được: %+v", got)
		}
	}
	src.err = nil
	if got := r.postPath(t, "/hooks/routed/"+rkA, []byte(`{}`)); got.status != http.StatusOK {
		t.Errorf("địa chỉ gửi bị chặn oan: %+v", got)
	}
}

// Nguồn cũ không đổi: vẫn kiểm bằng VerifySignature ở cả hai đường, trả {"received":true}, chữ ký sai 401.
func TestWebhooks_OldSourcesUnchanged(t *testing.T) {
	t.Parallel()
	r := routedRig(t, &routedSrc{}, true)
	for _, path := range []string{"/hooks/routed/" + rkA, "/hooks/routed", "/hooks/selftest"} {
		if got := r.postPath(t, path, []byte(`{}`)); got.status != http.StatusOK || strings.TrimSpace(got.body) != `{"received":true}` {
			t.Errorf("%s: %+v", path, got)
		}
	}
	if got := r.post(t, "routed", []byte(`{}`), "", "", nil); got.status != http.StatusUnauthorized {
		t.Errorf("chữ ký sai: %+v", got)
	}
}
