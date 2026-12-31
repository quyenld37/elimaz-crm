package sepay

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
	"time"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/outcall"
)

// Gọi API SePay v2 (TT-6): tra giao dịch tiền vào, kiểm tra kết nối. Chỉ có lệnh đọc (GET), nên gọi lại lúc nào cũng an toàn.
// Hình dạng yêu cầu và câu trả lời: api_shape.go. Token đi trong header Authorization, không bao giờ vào đường dẫn, log, lỗi.

const (
	// DefaultAPIBaseURL là gốc API Live. Token tạo ở Test mode chỉ dùng được ở https://userapi-sandbox.sepay.vn/v2.
	DefaultAPIBaseURL = "https://userapi.sepay.vn/v2"

	defaultTimeout = 15 * time.Second
	// maxBody: trần thân một câu trả lời. Một trang 100 giao dịch chừng 60 KB.
	maxBody = 2 << 20
	// maxPages: trần số trang một lần hỏi (10.000 giao dịch); hơn thì báo lỗi, người dùng thu hẹp khoảng ngày.
	maxPages = 100
	// SePay giới hạn 3 yêu cầu một giây: nghỉ giữa hai trang; bị 429 thì chờ theo header (có trần) rồi hỏi lại trang đó.
	defaultPageWait  = 400 * time.Millisecond
	defaultRetryWait = time.Second
	maxRetryWait     = 5 * time.Second
	rateRetries      = 2
)

// ClientOptions là cấu hình của Client. Trường zero lấy mặc định.
type ClientOptions struct {
	BaseURL string // gốc API không có "/" cuối (SEPAY_API_BASE_URL); rỗng: DefaultAPIBaseURL
	HTTP    *http.Client
	Logger  *slog.Logger
	// Timeout là hạn của một yêu cầu; PageWait nghỉ giữa hai trang; RetryWait chờ khi 429 không kèm header.
	Timeout, PageWait, RetryWait time.Duration
}

// Client là lớp nối cash.Provider của SePay.
type Client struct {
	o ClientOptions
}

var _ cash.Provider = (*Client)(nil)

// NewClient dựng Client từ o.
func NewClient(o ClientOptions) *Client {
	if o.BaseURL == "" {
		o.BaseURL = DefaultAPIBaseURL
	}
	if o.Timeout <= 0 {
		o.Timeout = defaultTimeout
	}
	if o.PageWait <= 0 {
		o.PageWait = defaultPageWait
	}
	if o.RetryWait <= 0 {
		o.RetryWait = defaultRetryWait
	}
	o.HTTP = outcall.HTTPClient(o.HTTP, o.Timeout)
	o.Logger = outcall.Logger(o.Logger)
	return &Client{o: o}
}

// ListIncoming trả giao dịch tiền vào của tài khoản cred trong [from, to], đọc hết các trang. Dòng tiền ra, dòng của tài khoản
// khác, dòng không đọc được bị bỏ (đếm vào log). Lỗi là *Error.
func (c *Client) ListIncoming(ctx context.Context, cred cash.Credentials, from, to time.Time) ([]cash.Incoming, error) {
	var out []cash.Incoming
	dropped := map[string]int{}
	err := c.pages(ctx, cred.APIKey, pathTransactions, func(page int) url.Values { return transactionQuery(from, to, page) },
		func(raw json.RawMessage) {
			var t apiTransaction
			if json.Unmarshal(raw, &t) != nil {
				dropped[dropShape]++
				return
			}
			in, why := t.incoming(string(cred.AccountNumber))
			if why != "" {
				dropped[why]++
				return
			}
			out = append(out, in)
		})
	if err != nil {
		return nil, err
	}
	if n := dropped[dropShape]; n > 0 { // hình dạng khác giả định: phải có người xem (api_shape.go)
		c.o.Logger.WarnContext(ctx, "sepay: bỏ giao dịch không đọc được", slog.Int("count", n), slog.Int("kept", len(out)))
		if len(out) == 0 {
			// Không đọc được dòng nào thì không được coi là "không có tiền về": bên gọi phải thấy lỗi (đơn quá hạn chưa hủy ngay).
			return nil, unknown(http.StatusOK, dropShape)
		}
	}
	return out, nil
}

// Ping kiểm token bằng cách liệt kê tài khoản ngân hàng; accountSeen: có tài khoản mang số tài khoản của cred. Số tài khoản
// không gửi đi, chỉ so ở đây. Thấy tài khoản nhưng mọi dòng mang số đó đều ghi rõ active tắt → cash.ErrBankLinkInactive.
// Lỗi khác là *Error.
func (c *Client) Ping(ctx context.Context, cred cash.Credentials) (bool, error) {
	seen, on, want := false, false, digits(string(cred.AccountNumber))
	err := c.pages(ctx, cred.APIKey, pathBankAccounts, pageQuery, func(raw json.RawMessage) {
		var a apiBankAccount
		if json.Unmarshal(raw, &a) == nil && want != "" && digits(string(a.AccountNumber)) == want {
			seen, on = true, on || !bool(a.Off)
		}
	})
	switch {
	case err != nil:
		return false, err
	case seen && !on:
		return true, cash.ErrBankLinkInactive
	}
	return seen, nil
}

// pages đọc lần lượt các trang của path, giao từng phần tử cho each; nghỉ PageWait giữa hai trang.
func (c *Client) pages(ctx context.Context, token logging.Secret, path string, query func(page int) url.Values, each func(json.RawMessage)) error {
	for page := 1; ; page++ {
		env, err := c.get(ctx, token, path, query(page))
		if err != nil {
			return err
		}
		for _, raw := range env.Data {
			each(raw)
		}
		switch {
		case !env.more(page):
			return nil
		case page >= maxPages:
			return unknown(http.StatusOK, codeTooManyPages)
		}
		if err := sleep(ctx, c.o.PageWait); err != nil {
			return err
		}
	}
}

// get gọi một trang; 429 thì chờ theo header (tối đa maxRetryWait) rồi hỏi lại, tối đa rateRetries lần.
func (c *Client) get(ctx context.Context, token logging.Secret, path string, q url.Values) (envelope, error) {
	for try := 0; ; try++ {
		env, err := c.once(ctx, token, path, q)
		e, ok := asError(err)
		if !ok || e.Status != http.StatusTooManyRequests || try >= rateRetries {
			return env, err
		}
		if err := sleep(ctx, min(max(e.RetryAfter, c.o.RetryWait), maxRetryWait)); err != nil {
			return envelope{}, err
		}
	}
}

// once gửi một yêu cầu GET và đọc vỏ câu trả lời.
func (c *Client) once(ctx context.Context, token logging.Secret, path string, q url.Values) (envelope, error) {
	r, err := outcall.Exchange(ctx, c.o.HTTP, c.o.Timeout, maxBody+1, func(ctx context.Context) (*http.Request, error) {
		req, err := outcall.JSONRequest(ctx, http.MethodGet, c.o.BaseURL+path+"?"+q.Encode(), nil)
		if err != nil {
			return nil, err //nolint:wrapcheck // outcall đã bọc
		}
		req.Header.Set("Authorization", "Bearer "+string(token))
		req.Header.Set("Accept", "application/json")
		return req, nil
	})
	if err != nil {
		return envelope{}, transportError(err)
	}
	var env envelope
	readable := len(r.Body) <= maxBody && json.Unmarshal(r.Body, &env) == nil
	code := cleanCode(string(env.ErrorCode))
	switch {
	case r.Status == http.StatusTooManyRequests:
		return envelope{}, &Error{Kind: KindNotSent, Status: r.Status, RetryAfter: retryAfter(r.Header)}
	case r.Status >= http.StatusInternalServerError:
		return envelope{}, unknown(r.Status, "")
	case r.Status >= http.StatusBadRequest:
		return envelope{}, &Error{Kind: KindRejected, Status: r.Status, Code: code}
	case len(r.Body) > maxBody:
		return envelope{}, unknown(r.Status, codeBodyTooLarge)
	case !readable:
		return envelope{}, unknown(r.Status, codeBadBody)
	case env.Status != statusSuccess:
		return envelope{}, unknown(r.Status, code)
	}
	return env, nil
}

// transportError đổi lỗi của outcall: chưa ghi trọn yêu cầu → not_sent, còn lại → unknown. Lỗi đã bỏ URL.
func transportError(err error) *Error {
	if te, ok := errors.AsType[*outcall.TransportError](err); ok && te.Wrote {
		return &Error{Kind: KindUnknown, err: te.Err}
	}
	return &Error{Kind: KindNotSent, err: err}
}

// retryAfter đọc số giây phải chờ ở header đầu tiên có giá trị dương.
func retryAfter(h http.Header) time.Duration {
	for _, k := range retryHeaders() {
		if n, err := strconv.Atoi(h.Get(k)); err == nil && n > 0 {
			return time.Duration(n) * time.Second
		}
	}
	return 0
}

// sleep chờ d hay tới khi ctx bị bỏ (lỗi not_sent).
func sleep(ctx context.Context, d time.Duration) error {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return &Error{Kind: KindNotSent, err: fmt.Errorf("chờ gọi lại: %w", ctx.Err())}
	case <-t.C:
		return nil
	}
}
