package outcall_test

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"elimaz.com.vn/crm/internal/platform/outcall"
)

func get(url string) func(context.Context) (*http.Request, error) {
	return func(ctx context.Context) (*http.Request, error) {
		return outcall.JSONRequest(ctx, http.MethodGet, url, nil)
	}
}

// Trả lời đọc đủ thân (cắt ở maxBody), status, header.
func TestExchange_Reply(t *testing.T) {
	t.Parallel()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("X-A", "1")
		w.WriteHeader(http.StatusTeapot)
		_, _ = io.WriteString(w, "0123456789")
	}))
	t.Cleanup(srv.Close)
	r, err := outcall.Exchange(t.Context(), srv.Client(), time.Second, 4, get(srv.URL))
	if err != nil || r.Status != http.StatusTeapot || string(r.Body) != "0123" || r.Header.Get("X-A") != "1" {
		t.Fatalf("%+v %v", r, err)
	}
}

// Dựng yêu cầu lỗi → *BuildError; chưa ghi được yêu cầu → *TransportError Wrote = false; máy chủ đọc trọn rồi rớt kết
// nối → Wrote = true; lỗi không mang URL.
func TestExchange_Errors(t *testing.T) {
	t.Parallel()
	_, err := outcall.Exchange(t.Context(), outcall.HTTPClient(nil, time.Second), time.Second, 10, func(context.Context) (*http.Request, error) {
		return nil, errors.New("hỏng")
	})
	if _, ok := errors.AsType[*outcall.BuildError](err); !ok {
		t.Errorf("dựng lỗi: %v", err)
	}
	closed := httptest.NewServer(http.NotFoundHandler())
	closed.Close()
	_, err = outcall.Exchange(t.Context(), outcall.HTTPClient(nil, time.Second), time.Second, 10, get(closed.URL+"/secret?token=abc"))
	te, ok := errors.AsType[*outcall.TransportError](err)
	if !ok || te.Wrote || strings.Contains(err.Error(), "token=abc") {
		t.Errorf("chưa gửi: %v", err)
	}
	drop := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.ReadAll(r.Body)
		if c, _, err := w.(http.Hijacker).Hijack(); err == nil {
			_ = c.Close()
		}
	}))
	t.Cleanup(drop.Close)
	_, err = outcall.Exchange(t.Context(), drop.Client(), time.Second, 10, func(ctx context.Context) (*http.Request, error) {
		return outcall.JSONRequest(ctx, http.MethodPost, drop.URL, map[string]string{"a": "b"})
	})
	if te, ok := errors.AsType[*outcall.TransportError](err); !ok || !te.Wrote {
		t.Errorf("rớt sau khi gửi: %v", err)
	}
}

// JSONRequest đặt Content-Type khi có thân; Redact che bí mật (≥ 4 ký tự); nhãn lỗi theo thứ tự ưu tiên.
func TestHelpers(t *testing.T) {
	t.Parallel()
	req, err := outcall.JSONRequest(t.Context(), http.MethodPost, "https://x.test/a", map[string]int{"n": 1})
	b, _ := io.ReadAll(req.Body)
	if err != nil || req.Header.Get("Content-Type") != "application/json" || string(b) != `{"n":1}` {
		t.Errorf("JSONRequest: %v %s", err, b)
	}
	if outcall.Redact("a SECRET b", "SECRET") != "a [Redacted] b" || outcall.Redact("abc", "ab") != "abc" {
		t.Error("Redact")
	}
	for _, c := range []struct {
		build        bool
		code, status int
		notSent      bool
		want         string
	}{
		{true, 5, 400, false, "build"},
		{false, -32, 200, false, "-32"},
		{false, 0, 502, false, "http_502"},
		{false, 0, 0, true, "not_sent"},
		{false, 0, 0, false, "transport"},
	} {
		if got := outcall.ErrorLabel(c.build, c.code, c.status, c.notSent); got != c.want {
			t.Errorf("%+v: %s", c, got)
		}
	}
	if outcall.HTTPClient(nil, 3*time.Second).Timeout != 3*time.Second {
		t.Error("HTTPClient mặc định")
	}
	if outcall.Clock(nil) == nil || outcall.Logger(nil) == nil {
		t.Error("Clock, Logger mặc định")
	}
	if outcall.SentFor(false, "no", "maybe") != "no" || outcall.SentFor(true, "no", "maybe") != "maybe" {
		t.Error("SentFor")
	}
}
