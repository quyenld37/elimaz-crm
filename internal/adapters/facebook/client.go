package facebook

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"time"

	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/metrics"
	"elimaz.com.vn/crm/internal/platform/outcall"
	"elimaz.com.vn/crm/internal/platform/urlerr"
)

const (
	// callTimeout là hạn của một lời gọi Graph (Global Constraints M4).
	callTimeout = 10 * time.Second
	// maxReply là cỡ tối đa của thân trả lời Graph được đọc.
	maxReply = 4 << 20
	// MetricGraphMs là histogram thời gian một lời gọi Graph, nhãn "<METHOD> <đường dẫn đã bỏ mã>".
	MetricGraphMs = "graph_ms"
	// MetricGraphErrors là counter lời gọi Graph lỗi, nhãn là mã lỗi Meta, "http_<mã>", "build", "not_sent" hoặc
	// "transport".
	MetricGraphErrors = "graph_errors"
)

// Options cấu hình Graph client; tên trường theo config.MetaConfig. HTTP là http.Client của bên gọi (không dùng
// http.DefaultClient); hạn mỗi lời gọi do client tự đặt. Logger nil thì không ghi log.
type Options struct {
	BaseURL, StreamingBaseURL, Version, AppID string
	AppSecret, VerifyToken                    logging.Secret
	HTTP                                      *http.Client
	Now                                       func() time.Time
	Metrics                                   *metrics.Registry
	// AttachmentHosts là hậu tố tên máy được phép tải tệp đính kèm (fbcdn.net, fbsbx.com…).
	AttachmentHosts []string
	Logger          *slog.Logger
	// OAuthRedirectURL là redirect_uri đã khai với Meta, dùng khi đổi mã đăng nhập lấy token (ExchangeCode).
	OAuthRedirectURL string
}

// Client gọi Meta Graph API: mọi lời gọi có appsecret_proof, hạn 10 s, đọc header mức dùng, phân biệt "chắc chắn
// chưa gửi" với "có thể đã gửi". Không tự gửi lại. Dùng được từ nhiều goroutine.
type Client struct {
	o    Options
	base string
	dl   *downloader
}

// NewClient tạo Graph client.
func NewClient(o Options) *Client {
	o.Now, o.HTTP, o.Logger = outcall.Clock(o.Now), outcall.HTTPClient(o.HTTP, callTimeout), outcall.Logger(o.Logger)
	return &Client{o: o, base: strings.TrimRight(o.BaseURL, "/"), dl: newDownloader(o.HTTP, o.AttachmentHosts)}
}

// Do gọi Graph: đường dẫn /<Version>/<path>, token gửi bằng header Authorization (không nằm trong URL), thêm
// appsecret_proof = hex(HMAC-SHA256(token, AppSecret)); body khác nil gửi JSON; out khác nil nhận JSON trả về. Lỗi luôn
// là *GraphError (Sent cho biết yêu cầu đã ghi trọn lên kết nối chưa); Meta vẫn trả khi có câu trả lời, kể cả lỗi.
func (c *Client) Do(ctx context.Context, method, path string, token logging.Secret, q url.Values, body, out any) (Meta, error) {
	start := c.o.Now()
	meta, err := c.do(ctx, method, path, token, q, body, out)
	c.record(ctx, method, path, c.o.Now().Sub(start), err)
	return meta, err
}

func (c *Client) do(ctx context.Context, method, path string, token logging.Secret, q url.Values, body, out any) (Meta, error) {
	r, err := outcall.Exchange(ctx, c.o.HTTP, callTimeout, maxReply, func(ctx context.Context) (*http.Request, error) {
		return c.newRequest(ctx, method, path, token, q, body)
	})
	if be, ok := errors.AsType[*outcall.BuildError](err); ok {
		return Meta{}, &GraphError{Sent: NotSent, Message: "dựng yêu cầu Graph", build: true, err: be.Err}
	}
	meta := Meta{Usage: ParseUsage(r.Header)}
	if te, ok := errors.AsType[*outcall.TransportError](err); ok {
		return meta, transportError(te.Err, te.Wrote, token)
	}
	if ge := decodeError(r.Status, r.Body, token); ge != nil {
		ge.RetryAfter = retryHint(meta.Usage, r.Header)
		return meta, ge
	}
	if out != nil && len(r.Body) > 0 {
		if err := json.Unmarshal(r.Body, out); err != nil {
			return meta, &GraphError{HTTPStatus: r.Status, Sent: MaybeSent, Message: "đọc trả lời Graph", err: err}
		}
	}
	return meta, nil
}

func (c *Client) newRequest(ctx context.Context, method, path string, token logging.Secret, q url.Values, body any) (*http.Request, error) {
	v := url.Values{}
	for k, vals := range q {
		v[k] = append([]string(nil), vals...)
	}
	if token != "" {
		v.Set("appsecret_proof", c.proof(token))
	}
	u := c.base + "/" + c.o.Version + "/" + strings.TrimLeft(path, "/")
	if len(v) > 0 {
		u += "?" + v.Encode()
	}
	req, err := outcall.JSONRequest(ctx, method, u, body)
	if err != nil {
		return nil, err //nolint:wrapcheck // outcall đã bọc việc đang làm
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+string(token))
	}
	return req, nil
}

// proof là appsecret_proof của token.
func (c *Client) proof(token logging.Secret) string {
	m := hmac.New(sha256.New, []byte(c.o.AppSecret))
	m.Write([]byte(token))
	return hex.EncodeToString(m.Sum(nil))
}

// transportError: lỗi mạng. Yêu cầu chưa ghi trọn lên kết nối → chắc chắn chưa gửi; còn lại → có thể đã gửi. Bỏ URL
// khỏi lỗi; lỗi hết hạn vẫn khớp errors.Is(err, context.DeadlineExceeded).
func transportError(err error, wrote bool, token logging.Secret) *GraphError {
	err = urlerr.Strip(err) // outcall đã bóc; luồng live (openStream) gọi hc.Do thẳng nên vẫn cần bóc ở đây
	return &GraphError{Sent: outcall.SentFor(wrote, NotSent, MaybeSent), Message: scrub(redactToken(err.Error(), token)), err: err}
}

// record ghi chỉ số và một dòng log debug (không token, không thân, đường dẫn đã bỏ mã).
func (c *Client) record(ctx context.Context, method, path string, took time.Duration, err error) {
	label := method + " " + metricPath(path)
	ms := float64(took.Milliseconds())
	status, code := 0, ""
	if ge, ok := asGraphError(err); ok {
		status, code = ge.HTTPStatus, errorLabel(ge)
	}
	if c.o.Metrics != nil {
		c.o.Metrics.Observe(MetricGraphMs, ms, label)
		if err != nil {
			c.o.Metrics.Inc(MetricGraphErrors, code, 1)
		}
	}
	c.o.Logger.DebugContext(ctx, "graph", "call", label, "ms", ms, "http", status, "error_code", code,
		"class", string(Classify(err)))
}

func errorLabel(ge *GraphError) string {
	return outcall.ErrorLabel(ge.build, ge.Code, ge.HTTPStatus, ge.Sent == NotSent)
}

// metricPath thay mỗi đoạn đường dẫn có chữ số (mã Page, PSID, comment, video) bằng ":id".
func metricPath(p string) string {
	parts := strings.Split(strings.Trim(p, "/"), "/")
	for i, s := range parts {
		if strings.ContainsAny(s, "0123456789") {
			parts[i] = ":id"
		}
	}
	return strings.Join(parts, "/")
}
