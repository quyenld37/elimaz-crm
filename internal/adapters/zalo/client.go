package zalo

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/metrics"
	"elimaz.com.vn/crm/internal/platform/outcall"
)

const (
	// callTimeout là hạn của một lời gọi Zalo (cùng mức Graph của Facebook).
	callTimeout = 10 * time.Second
	// maxReply là cỡ tối đa của thân trả lời được đọc.
	maxReply = 4 << 20
	// MetricOpenAPIMs là histogram thời gian một lời gọi Open API, nhãn "<METHOD> <đường dẫn>".
	MetricOpenAPIMs = "zalo_openapi_ms"
	// MetricOpenAPIErrors là counter lời gọi lỗi, nhãn là mã lỗi Zalo, "http_<mã>", "build", "not_sent", "transport".
	MetricOpenAPIErrors = "zalo_openapi_errors"
)

// Options cấu hình adapter; tên trường theo config.ZaloConfig. HTTP là http.Client của bên gọi (nil: client riêng hạn
// 10 s). Logger nil thì không ghi log.
type Options struct {
	// OpenAPIBaseURL (https://openapi.zalo.me), OAuthBaseURL (https://oauth.zaloapp.com): test đặt máy chủ giả.
	OpenAPIBaseURL, OAuthBaseURL string
	AppID                        string
	// AppSecret: khóa bí mật của app (header secret_key khi đổi, làm mới mã đăng nhập; api, worker).
	AppSecret logging.Secret
	// OASecretKey: OA Secret Key ký webhook (X-ZEvent-Signature; ingest).
	OASecretKey logging.Secret
	// OAuthRedirectURL là Callback Url đã khai với Zalo (Task 672).
	OAuthRedirectURL string
	HTTP             *http.Client
	Now              func() time.Time
	Metrics          *metrics.Registry
	Logger           *slog.Logger
}

// Client gọi Zalo Open API: token gửi bằng header access_token (không nằm trong URL), hạn 10 s, phân biệt "chắc chắn
// chưa gửi" với "có thể đã gửi". Không tự gửi lại. Dùng được từ nhiều goroutine.
type Client struct {
	o    Options
	base string
}

// NewClient tạo client.
func NewClient(o Options) *Client {
	o.Now, o.HTTP, o.Logger = outcall.Clock(o.Now), outcall.HTTPClient(o.HTTP, callTimeout), outcall.Logger(o.Logger)
	return &Client{o: o, base: strings.TrimRight(o.OpenAPIBaseURL, "/")}
}

// envelope là vỏ trả lời chung của Open API: error = 0 là thành công, data mang kết quả.
type envelope struct {
	Error   json.Number     `json:"error"`
	Message string          `json:"message"`
	Data    json.RawMessage `json:"data"`
}

// Do gọi Open API: path tính từ gốc (vd "v3.0/oa/message/cs"); q là query; body khác nil gửi JSON; out khác nil nhận
// trường data. Lỗi luôn là *APIError. Mỗi lời gọi ghi chỉ số và một dòng log debug.
func (c *Client) Do(ctx context.Context, method, path string, token logging.Secret, q url.Values, body, out any) (err error) {
	defer func(start time.Time) { c.record(ctx, method, path, c.o.Now().Sub(start), err) }(c.o.Now())
	build := func(ctx context.Context) (*http.Request, error) {
		return c.newRequest(ctx, method, path, token, q, body)
	}
	r, err := outcall.Exchange(ctx, c.o.HTTP, callTimeout, maxReply, build)
	if be, ok := errors.AsType[*outcall.BuildError](err); ok {
		return &APIError{Sent: NotSent, Message: "dựng yêu cầu Zalo", build: true, err: be.Err}
	}
	if te, ok := errors.AsType[*outcall.TransportError](err); ok {
		return transportError(te.Err, te.Wrote, token)
	}
	return decodeReply(r.Status, r.Header, r.Body, token, out)
}

// decodeReply đọc vỏ trả lời: HTTP lỗi hay error ≠ 0 → *APIError; error = 0 → data vào out.
func decodeReply(status int, h http.Header, raw []byte, token logging.Secret, out any) error {
	var env envelope
	jerr := json.Unmarshal(raw, &env)
	code, _ := strconv.Atoi(env.Error.String())
	switch {
	case jerr == nil && code != 0:
		return newAPIError(status, code, redactToken(env.Message, token), retryAfter(h))
	case status >= http.StatusBadRequest:
		return &APIError{HTTPStatus: status, Sent: MaybeSent, Message: http.StatusText(status), RetryAfter: retryAfter(h)}
	case jerr != nil:
		return &APIError{HTTPStatus: status, Sent: MaybeSent, Message: "đọc trả lời Zalo", err: jerr}
	}
	if out != nil && len(env.Data) > 0 && string(env.Data) != "null" {
		if err := json.Unmarshal(env.Data, out); err != nil {
			return &APIError{HTTPStatus: status, Sent: MaybeSent, Message: "đọc dữ liệu trả lời Zalo", err: err}
		}
	}
	return nil
}

func (c *Client) newRequest(ctx context.Context, method, path string, token logging.Secret, q url.Values, body any) (*http.Request, error) {
	u := c.base + "/" + strings.TrimLeft(path, "/")
	if len(q) > 0 {
		u += "?" + q.Encode()
	}
	req, err := outcall.JSONRequest(ctx, method, u, body)
	if err != nil {
		return nil, err //nolint:wrapcheck // outcall đã bọc việc đang làm
	}
	if token != "" {
		req.Header.Set("access_token", string(token))
	}
	return req, nil
}

// retryAfter đọc Retry-After (giây) khi có.
func retryAfter(h http.Header) time.Duration {
	if s, err := strconv.Atoi(h.Get("Retry-After")); err == nil && s > 0 {
		return time.Duration(s) * time.Second
	}
	return 0
}

// transportError: lỗi mạng. Yêu cầu chưa ghi trọn lên kết nối → chắc chắn chưa gửi; còn lại → có thể đã gửi. Bỏ URL
// khỏi lỗi; lỗi hết hạn vẫn khớp errors.Is(err, context.DeadlineExceeded).
func transportError(err error, wrote bool, token logging.Secret) *APIError {
	return &APIError{Sent: outcall.SentFor(wrote, NotSent, MaybeSent), Message: scrub(redactToken(err.Error(), token)), err: err}
}

// record ghi chỉ số và một dòng log debug (không token, không thân).
func (c *Client) record(ctx context.Context, method, path string, took time.Duration, err error) {
	label := method + " " + strings.Trim(path, "/")
	ms := float64(took.Milliseconds())
	status, code := 0, ""
	if ae, ok := asAPIError(err); ok {
		status, code = ae.HTTPStatus, errorLabel(ae)
	}
	if c.o.Metrics != nil {
		c.o.Metrics.Observe(MetricOpenAPIMs, ms, label)
		if err != nil {
			c.o.Metrics.Inc(MetricOpenAPIErrors, code, 1)
		}
	}
	c.o.Logger.DebugContext(ctx, "zalo", "call", label, "ms", ms, "http", status, "error_code", code,
		"class", string(Classify(err)))
}

func errorLabel(ae *APIError) string {
	return outcall.ErrorLabel(ae.build, ae.Code, ae.HTTPStatus, ae.Sent == NotSent)
}
