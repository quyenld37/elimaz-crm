package pancake

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"net/url"
	"path/filepath"
	"strings"
	"time"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/outcall"
)

const (
	// callTimeout là hạn một lời gọi Pancake (đo 15/12/2026: đọc hội thoại 0,09 s, đọc tin 0,14 s).
	callTimeout = 15 * time.Second
	// mediaTimeout là hạn tải một ảnh, video của nhân viên lên Pancake: 15 s không đủ cho video 15 MB. Ngắn hơn 60 s giữ
	// khóa chống trùng (idempotency.LockFor), để gửi lại cùng khóa không tải tệp lần hai khi lần đầu còn chạy.
	mediaTimeout = 55 * time.Second
	// mediaSendTimeout là chừng Send chờ một tin có tệp: Pancake đưa tệp sang Facebook xong mới trả lời, video 3,8 MB quá
	// 28 s (thử thật 29/12/2026). Ngắn hơn hạn 30 s của lệnh gửi (conversation send).
	mediaSendTimeout = 28 * time.Second
	// mediaSendLimit là hạn của chính lời gọi đó, chạy nốt ở nền khi Send đã thôi chờ: Pancake cho biết riêng một lượt tải
	// video lên Facebook chờ tới 120 s; ngắt sớm thì khách không nhận được video.
	mediaSendLimit = 150 * time.Second
	// maxReply là cỡ tối đa thân trả lời được đọc (một trang tin kèm thông tin khách có thể vài trăm KB).
	maxReply = 8 << 20
	// DefaultBaseURL là gốc API của Pancake (developer.pancake.biz): /v1 (tài khoản), /public_api/v1, /public_api/v2 (Page).
	DefaultBaseURL = "https://pages.fm/api"
)

// Options cấu hình adapter. BaseURL rỗng → DefaultBaseURL (test đặt máy chủ giả). HTTP nil → client riêng hạn 15 s.
type Options struct {
	BaseURL string
	HTTP    *http.Client
	Now     func() time.Time
	Logger  *slog.Logger
	// AllowedIPs là địa chỉ nguồn webhook Pancake được nhận (rỗng → WebhookIPs).
	AllowedIPs []string
	// WebhookEnabled bật nhận webhook. Tắt (mặc định): VerifySignature luôn từ chối — Pancake không ký webhook và địa chỉ
	// nguồn đọc từ header giả được khi ingest bị gọi thẳng không qua proxy. shortcut: bật khi có khóa bí mật theo
	// tenant trong đường webhook (RoutedSource) làm lớp thứ hai; tới lúc đó tin vào bằng hỏi định kỳ.
	WebhookEnabled bool
	// ImageBaseURL là gốc URL ảnh được tải để gửi (FILES_PUBLIC_BASE_URL của CRM); rỗng → không gửi được ảnh.
	ImageBaseURL string
	// MediaEnabled bật đường nhân viên tải ảnh, video thẳng lên Pancake (PANCAKE_MEDIA_ENABLED; ADR-54: mới viết theo tài
	// liệu, tắt tới khi gọi thật một lần).
	MediaEnabled bool
}

// Client gọi API Page của Pancake: token Page đi trong query page_access_token (Pancake không nhận header), nên mọi lỗi
// đều được bỏ token trước khi trả. Không tự gửi lại. Dùng được từ nhiều goroutine.
type Client struct {
	base string
	o    Options
}

// NewClient tạo client với giá trị mặc định của o (gốc DefaultBaseURL, client HTTP hạn 15 s, đồng hồ, logger).
func NewClient(o Options) *Client {
	o = withDefaults(o)
	return &Client{base: strings.TrimRight(o.BaseURL, "/"), o: o}
}

func withDefaults(o Options) Options {
	if o.BaseURL == "" {
		o.BaseURL = DefaultBaseURL
	}
	o.HTTP = outcall.HTTPClient(o.HTTP, callTimeout)
	o.Now = outcall.Clock(o.Now)
	o.Logger = outcall.Logger(o.Logger)
	return o
}

// SentState cho biết một yêu cầu lỗi đã có thể tới Pancake hay chắc chắn chưa.
type SentState string

// Trạng thái gửi của yêu cầu lỗi.
const (
	NotSent   SentState = "not_sent"
	MaybeSent SentState = "maybe_sent"
)

// APIError là lỗi một lời gọi Pancake. Pancake trả HTTP 200 kèm success = false khi từ chối (Code là message_code
// hay error_code); HTTPStatus khác 200 khi lỗi tầng HTTP. Message đã bỏ token.
type APIError struct {
	HTTPStatus int
	Code       string
	Message    string
	Sent       SentState
	RetryAfter time.Duration
	build      bool
	err        error
	// late: lời gọi gửi tệp còn chạy ở nền, kết quả tới sau (channel.SendOutcome.Late).
	late <-chan channel.SendOutcome
}

func (e *APIError) Error() string {
	if e.HTTPStatus == 0 {
		return fmt.Sprintf("pancake: lỗi mạng (%s): %s", e.Sent, e.Message)
	}
	return fmt.Sprintf("pancake: HTTP %d, mã %q: %s", e.HTTPStatus, e.Code, e.Message)
}

func (e *APIError) Unwrap() error { return e.err }

// Label là nhãn ngắn để ghi log (send.UploadLabel): mã Pancake trả, không có thì theo outcall.ErrorLabel. Không mang nội
// dung trả lời.
func (e *APIError) Label() string {
	if e.Code != "" {
		return e.Code
	}
	return outcall.ErrorLabel(e.build, 0, e.HTTPStatus, e.Sent == NotSent)
}

func asAPIError(err error) (*APIError, bool) { return errors.AsType[*APIError](err) }

// reply là vỏ trả lời chung: success = false là bị từ chối.
type reply struct {
	Success     *bool  `json:"success"`
	Message     string `json:"message"`
	MessageCode string `json:"message_code"`
	ErrorCode   any    `json:"error_code"`
}

// Do gọi path (tính từ gốc, vd "public_api/v1/pages/1/conversations/1_2/messages") bằng token Page; q thêm vào query;
// body khác nil gửi JSON; out khác nil nhận cả thân trả lời. Lỗi luôn là *APIError.
func (c *Client) Do(ctx context.Context, method, path string, token logging.Secret, q url.Values, body, out any) error {
	build := func(ctx context.Context) (*http.Request, error) {
		return outcall.JSONRequest(ctx, method, c.url(path, token, q), body)
	}
	return c.exchange(ctx, c.o.HTTP, callTimeout, method, path, token, build, out)
}

// sendReply là phần đọc của trả lời gửi tin.
type sendReply struct {
	ID string `json:"id"`
}

// send gửi một tin tới path, trả mã tin. Tin có tệp: chờ tới mediaSendTimeout (hay ctx hết hạn) rồi trả lỗi MaybeSent, lời
// gọi vẫn chạy nốt ở nền tới mediaSendLimit, kết quả ghi log và gửi vào late của lỗi. shortcut: tiến trình tắt giữa chừng
// thì lời gọi nền mất, tin thành "không rõ đã gửi" (ADR-54).
func (c *Client) send(ctx context.Context, path string, token logging.Secret, body sendRequest) (string, error) {
	if len(body.ContentIDs) == 0 {
		var out sendReply
		err := c.Do(ctx, http.MethodPost, path, token, nil, body, &out)
		return out.ID, err
	}
	type result struct {
		id  string
		err error
	}
	done, later := make(chan result, 1), make(chan channel.SendOutcome, 1)
	start := c.o.Now()
	bg := context.WithoutCancel(ctx)
	wait, cancel := context.WithTimeout(ctx, mediaSendTimeout)
	defer cancel()
	go func() {
		id, err := c.sendMedia(bg, path, token, body)
		late := wait.Err() != nil // xét trước khi trả: Send nhận kết quả xong thì wait cũng bị hủy
		done <- result{id, err}
		o, _ := sendResult(id, err)
		later <- o
		if !late {
			return
		}
		label := ""
		if ae, ok := asAPIError(err); ok {
			label = ae.Label()
		}
		c.o.Logger.InfoContext(bg, "Pancake trả lời muộn tin có tệp", "ms", c.o.Now().Sub(start).Milliseconds(), "ok", err == nil, "code", label)
	}()
	select {
	case r := <-done:
		return r.id, r.err
	case <-wait.Done():
		return "", &APIError{Sent: MaybeSent, Message: "Pancake chưa trả lời, lời gọi còn chạy", err: wait.Err(), late: later}
	}
}

// sendMedia gửi tin có tệp với hạn mediaSendLimit.
func (c *Client) sendMedia(ctx context.Context, path string, token logging.Secret, body sendRequest) (string, error) {
	var out sendReply
	build := func(ctx context.Context) (*http.Request, error) {
		return outcall.JSONRequest(ctx, http.MethodPost, c.url(path, token, nil), body)
	}
	err := c.exchange(ctx, c.noLimit(), mediaSendLimit, http.MethodPost, path, token, build, &out)
	return out.ID, err
}

// noLimit là client HTTP bỏ hạn chung, cho lời gọi tự đặt hạn dài hơn ở exchange.
func (c *Client) noLimit() *http.Client {
	hc := *c.o.HTTP
	hc.Timeout = 0
	return &hc
}

// Upload gửi tệp data (tên name) lên upload_contents của Page pageID, trả content_id dùng trong content_ids khi gửi tin;
// timeout là hạn của riêng lần tải (thay hạn của client). Phần đầu, cuối multipart ghép quanh data, không chép data.
func (c *Client) Upload(ctx context.Context, pageID string, token logging.Secret, name string, data []byte, timeout time.Duration) (string, error) {
	path := "public_api/v1/pages/" + url.PathEscape(pageID) + "/upload_contents"
	build := func(ctx context.Context) (*http.Request, error) {
		var frame bytes.Buffer
		mw := multipart.NewWriter(&frame)
		part := textproto.MIMEHeader{}
		part.Set("Content-Disposition", multipart.FileContentDisposition("file", name))
		part.Set("Content-Type", contentType(name))
		if _, err := mw.CreatePart(part); err != nil {
			return nil, fmt.Errorf("dựng tệp tải lên: %w", err)
		}
		head := frame.Len()
		if err := mw.Close(); err != nil {
			return nil, fmt.Errorf("đóng tệp tải lên: %w", err)
		}
		f := frame.Bytes()
		body := io.MultiReader(bytes.NewReader(f[:head]), bytes.NewReader(data), bytes.NewReader(f[head:]))
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.url(path, token, nil), body)
		if err != nil {
			return nil, errors.New("dựng yêu cầu tải tệp")
		}
		req.ContentLength = int64(len(f) + len(data))
		req.Header.Set("Content-Type", mw.FormDataContentType())
		return req, nil
	}
	var out struct {
		ID string `json:"id"`
	}
	if err := c.exchange(ctx, c.noLimit(), timeout, http.MethodPost, path, token, build, &out); err != nil {
		return "", err
	}
	if out.ID == "" {
		return "", &APIError{HTTPStatus: http.StatusOK, Sent: MaybeSent, Message: "Pancake không trả content_id"}
	}
	return out.ID, nil
}

// contentType là loại tệp theo đuôi tên. Pancake dựa vào nó để xếp loại tệp gửi sang Facebook: video mang
// application/octet-stream bị từ chối (thử thật 28/12/2026).
func contentType(name string) string {
	switch strings.ToLower(filepath.Ext(name)) {
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".png":
		return "image/png"
	case ".webp":
		return "image/webp"
	case ".mp4":
		return "video/mp4"
	case ".mov":
		return "video/quicktime"
	}
	return "application/octet-stream"
}

func (c *Client) url(path string, token logging.Secret, q url.Values) string {
	v := url.Values{}
	for k, vs := range q {
		v[k] = vs
	}
	if token != "" {
		v.Set("page_access_token", string(token))
	}
	u := c.base + "/" + strings.TrimLeft(path, "/")
	if len(v) > 0 {
		u += "?" + v.Encode()
	}
	return u
}

func (c *Client) exchange(ctx context.Context, hc *http.Client, timeout time.Duration, method, path string, token logging.Secret,
	build func(context.Context) (*http.Request, error), out any,
) (err error) {
	start := c.o.Now()
	defer func() {
		c.o.Logger.DebugContext(ctx, "pancake", "call", method+" "+redactIDs(path), "ms", c.o.Now().Sub(start).Milliseconds(),
			"class", string(Classify(err)))
	}()
	r, err := outcall.Exchange(ctx, hc, timeout, maxReply, build)
	if be, ok := errors.AsType[*outcall.BuildError](err); ok {
		return &APIError{Sent: NotSent, Message: "dựng yêu cầu Pancake", build: true, err: be.Err}
	}
	if te, ok := errors.AsType[*outcall.TransportError](err); ok {
		return &APIError{
			Sent: outcall.SentFor(te.Wrote, NotSent, MaybeSent), Message: outcall.Redact(te.Err.Error(), string(token)), err: te.Err,
		}
	}
	return decode(r.Status, r.Header, r.Body, token, out)
}

// decode đọc thân trả lời: HTTP ≥ 400 hay success = false → *APIError; còn lại thân vào out.
func decode(status int, h http.Header, raw []byte, token logging.Secret, out any) error {
	var env reply
	jerr := json.Unmarshal(raw, &env)
	switch {
	case status >= http.StatusBadRequest:
		code := ""
		if jerr == nil {
			code = codeOf(env)
		}
		return &APIError{HTTPStatus: status, Code: code, Sent: MaybeSent, Message: http.StatusText(status), RetryAfter: outcall.RetryAfter(h)}
	case jerr != nil:
		return &APIError{HTTPStatus: status, Sent: MaybeSent, Message: "đọc trả lời Pancake", err: jerr}
	case env.Success != nil && !*env.Success:
		return &APIError{
			HTTPStatus: status, Code: codeOf(env), Sent: MaybeSent,
			Message: outcall.Redact(env.Message, string(token)),
		}
	}
	if out != nil {
		if err := json.Unmarshal(raw, out); err != nil {
			return &APIError{HTTPStatus: status, Sent: MaybeSent, Message: "đọc dữ liệu trả lời Pancake", err: err}
		}
	}
	return nil
}

func codeOf(env reply) string {
	if env.MessageCode != "" {
		return env.MessageCode
	}
	if env.ErrorCode != nil {
		return fmt.Sprint(env.ErrorCode)
	}
	return ""
}

// redactIDs bỏ mã Page, hội thoại khỏi đường dẫn ghi log (mã hội thoại chứa mã khách).
func redactIDs(path string) string {
	parts := strings.Split(path, "/")
	for i := range parts {
		if i > 0 && (parts[i-1] == "pages" || parts[i-1] == "conversations") {
			parts[i] = "{id}"
		}
	}
	return strings.Join(parts, "/")
}
