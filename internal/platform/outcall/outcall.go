// Package outcall là phần chung của các adapter gọi API ngoài qua HTTP (adapter kênh Facebook, Pancake, SePay): gửi một yêu
// cầu có hạn, đọc thân trả lời có trần, và cho biết lỗi mạng xảy ra trước hay sau khi yêu cầu đã ghi trọn lên kết nối
// ("chắc chắn chưa gửi" hay "có thể đã gửi" — nền của not_sent/in_doubt, 04 mục 5.3); kèm vài việc nhỏ cùng mục đích
// (dựng yêu cầu JSON, che bí mật trong câu lỗi, nhãn lỗi cho chỉ số). Không tự gửi lại, không biết vỏ trả lời của bên
// nào: adapter tự đọc mã lỗi của mình.
//
// Khi nào không dùng: không thay cho adapter hãng vận chuyển (có lớp lỗi riêng của fulfillment); không dùng để tải tệp
// từ máy chủ ngoài (cần chặn SSRF, xem bộ tải của adapter Facebook); không đặt logic thử lại ở đây.
package outcall

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptrace"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"elimaz.com.vn/crm/internal/platform/urlerr"
)

// BuildError là lỗi không dựng được yêu cầu (chưa gửi gì, lỗi của chính bên gọi).
type BuildError struct{ Err error }

func (e *BuildError) Error() string { return "dựng yêu cầu: " + e.Err.Error() }
func (e *BuildError) Unwrap() error { return e.Err }

// TransportError là lỗi mạng hay lỗi đọc thân trả lời. Wrote = false: yêu cầu chưa ghi trọn lên kết nối (chắc chắn chưa
// gửi); true: có thể đã tới bên kia. Err đã bỏ URL (urlerr.Strip); lỗi hết hạn vẫn khớp context.DeadlineExceeded.
type TransportError struct {
	Wrote bool
	Err   error
}

func (e *TransportError) Error() string { return "lỗi mạng: " + e.Err.Error() }
func (e *TransportError) Unwrap() error { return e.Err }

// Reply là câu trả lời HTTP đã đọc (thân cắt ở maxBody).
type Reply struct {
	Status int
	Header http.Header
	Body   []byte
}

// Exchange dựng yêu cầu bằng build (ctx đã có hạn timeout) rồi gửi bằng hc, đọc tối đa maxBody byte thân. Lỗi là
// *BuildError hay *TransportError; HTTP 4xx, 5xx không phải lỗi (bên gọi đọc Reply). Lỗi đọc thân trả kèm Status,
// Header đã có.
func Exchange(ctx context.Context, hc *http.Client, timeout time.Duration, maxBody int64,
	build func(context.Context) (*http.Request, error),
) (Reply, error) {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	var wrote atomic.Bool
	ctx = httptrace.WithClientTrace(ctx, &httptrace.ClientTrace{
		WroteRequest: func(i httptrace.WroteRequestInfo) {
			if i.Err == nil {
				wrote.Store(true)
			}
		},
	})
	req, err := build(ctx)
	if err != nil {
		return Reply{}, &BuildError{Err: err}
	}
	resp, err := hc.Do(req)
	if err != nil {
		return Reply{}, &TransportError{Wrote: wrote.Load(), Err: urlerr.Strip(err)}
	}
	defer func() { _ = resp.Body.Close() }()
	r := Reply{Status: resp.StatusCode, Header: resp.Header}
	if r.Body, err = io.ReadAll(io.LimitReader(resp.Body, maxBody)); err != nil {
		return r, &TransportError{Wrote: true, Err: urlerr.Strip(err)}
	}
	return r, nil
}

// JSONRequest dựng yêu cầu method tới rawURL; body khác nil được mã hóa JSON (Content-Type application/json). Lỗi đã
// bỏ URL.
func JSONRequest(ctx context.Context, method, rawURL string, body any) (*http.Request, error) {
	var rd io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return nil, fmt.Errorf("mã hóa thân yêu cầu: %w", err)
		}
		rd = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, rawURL, rd)
	if err != nil {
		return nil, fmt.Errorf("dựng yêu cầu: %w", urlerr.Strip(err))
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	return req, nil
}

// RetryAfter đọc header Retry-After dạng số giây (> 0); thiếu hay sai dạng → 0.
func RetryAfter(h http.Header) time.Duration {
	if n, err := strconv.Atoi(h.Get("Retry-After")); err == nil && n > 0 {
		return time.Duration(n) * time.Second
	}
	return 0
}

// Redact thay mọi lần xuất hiện của secret trong s bằng "[Redacted]"; secret dưới 4 ký tự → giữ nguyên s.
func Redact(s, secret string) string {
	if len(secret) < 4 {
		return s
	}
	return strings.ReplaceAll(s, secret, "[Redacted]")
}

// ErrorLabel là nhãn chỉ số của một lời gọi lỗi: "build", mã lỗi của bên kia, "http_<status>", "not_sent" hay
// "transport" (theo thứ tự đó).
func ErrorLabel(build bool, code, status int, notSent bool) string {
	switch {
	case build:
		return "build"
	case code != 0:
		return strconv.Itoa(code)
	case status != 0:
		return "http_" + strconv.Itoa(status)
	case notSent:
		return "not_sent"
	}
	return "transport"
}

// HTTPClient trả hc, hay khi nil một http.Client riêng có hạn timeout (không dùng http.DefaultClient).
func HTTPClient(hc *http.Client, timeout time.Duration) *http.Client {
	if hc != nil {
		return hc
	}
	return &http.Client{Timeout: timeout}
}

// Clock trả now, hay time.Now khi nil.
func Clock(now func() time.Time) func() time.Time {
	if now == nil {
		return time.Now
	}
	return now
}

// Logger trả lg, hay một logger bỏ mọi dòng khi nil.
func Logger(lg *slog.Logger) *slog.Logger {
	if lg == nil {
		return slog.New(slog.DiscardHandler)
	}
	return lg
}

// SentFor là "có thể đã gửi" khi wrote, không thì "chắc chắn chưa gửi" (giá trị adapter đặt vào lỗi của mình).
func SentFor[S ~string](wrote bool, notSent, maybeSent S) S { //nolint:ireturn // S là kiểu chuỗi của adapter, không phải interface
	if wrote {
		return maybeSent
	}
	return notSent
}
