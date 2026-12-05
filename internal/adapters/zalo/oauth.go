package zalo

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/outcall"
	"elimaz.com.vn/crm/internal/platform/urlerr"
)

// Đăng nhập OA bằng OAuth v4 có PKCE (docs.zaloplatforms.com/docs/OA/bat-dau/xac-thuc-va-uy-quyen-cho-ung-dung-new):
// trình duyệt mở <oauth>/v4/oa/permission?app_id&redirect_uri&code_challenge&state; Zalo quay về Callback Url kèm code,
// oa_id, state; CRM đổi code ở POST <oauth>/v4/oa/access_token (form, header secret_key) kèm code_verifier. Access
// token sống 25 giờ; refresh token sống 3 tháng và chỉ dùng một lần (làm mới xong mã cũ, kể cả access token cũ, hết
// hiệu lực ngay).

// Verifier là code_verifier của state: base64url(HMAC-SHA256(AppSecret, "zalo-pkce:" + state)), 43 ký tự. Suy ra từ
// state và bí mật của app nên không phải lưu; người chặn được URL quay về (có state) không tính được verifier.
func (c *Channel) Verifier(state string) string {
	m := hmac.New(sha256.New, []byte(c.o.AppSecret))
	m.Write([]byte("zalo-pkce:" + state))
	return base64.RawURLEncoding.EncodeToString(m.Sum(nil))
}

// AuthorizeURL dựng địa chỉ xin quyền OA cho state; thiếu app id, bí mật hay Callback Url → channel.ErrNoConnector.
func (c *Channel) AuthorizeURL(state string) (string, error) {
	if c.o.AppID == "" || c.o.AppSecret == "" || c.o.OAuthRedirectURL == "" || c.o.OAuthBaseURL == "" {
		return "", channel.ErrNoConnector
	}
	sum := sha256.Sum256([]byte(c.Verifier(state)))
	q := url.Values{}
	q.Set("app_id", c.o.AppID)
	q.Set("redirect_uri", c.o.OAuthRedirectURL)
	q.Set("code_challenge", base64.RawURLEncoding.EncodeToString(sum[:]))
	q.Set("state", state)
	return strings.TrimRight(c.o.OAuthBaseURL, "/") + "/v4/oa/permission?" + q.Encode(), nil
}

// tokenReply là trả lời của access_token: expires_in là chuỗi giây; lỗi có error (số âm) và message/error_name.
type tokenReply struct {
	AccessToken  string      `json:"access_token"`
	RefreshToken string      `json:"refresh_token"`
	ExpiresIn    json.Number `json:"expires_in"`
	Error        json.Number `json:"error"`
	Message      string      `json:"message"`
	ErrorName    string      `json:"error_name"`
}

// refreshLife: refresh token sống 3 tháng (tài liệu Zalo); CRM tính 89 ngày để nhắc kết nối lại trước khi hết.
const refreshLife = 89 * 24 * time.Hour

// defaultAccessLife: access token sống 25 giờ (giây) khi Zalo không trả expires_in đọc được.
const defaultAccessLife = 25 * 3600

// ExchangeCode đổi code (kèm verifier của state) lấy cặp token OA.
func (c *Channel) ExchangeCode(ctx context.Context, code, state string) (channel.OATokens, error) {
	return c.token(ctx, url.Values{
		"code": {code}, "app_id": {c.o.AppID}, "grant_type": {"authorization_code"}, "code_verifier": {c.Verifier(state)},
	})
}

// RefreshToken dùng refresh token (một lần) lấy cặp token mới.
func (c *Channel) RefreshToken(ctx context.Context, refresh logging.Secret) (channel.OATokens, error) {
	return c.token(ctx, url.Values{"refresh_token": {string(refresh)}, "app_id": {c.o.AppID}, "grant_type": {"refresh_token"}})
}

func (c *Channel) token(ctx context.Context, form url.Values) (out channel.OATokens, err error) {
	const path = "v4/oa/access_token"
	defer func(start time.Time) { c.client.record(ctx, http.MethodPost, path, c.o.Now().Sub(start), err) }(c.o.Now())
	u := strings.TrimRight(c.o.OAuthBaseURL, "/") + "/" + path
	reply, err := outcall.Exchange(ctx, c.o.HTTP, callTimeout, maxReply, func(ctx context.Context) (*http.Request, error) {
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, u, strings.NewReader(form.Encode()))
		if err != nil {
			return nil, fmt.Errorf("dựng yêu cầu token: %w", urlerr.Strip(err))
		}
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		req.Header.Set("secret_key", string(c.o.AppSecret))
		return req, nil
	})
	if be, ok := errors.AsType[*outcall.BuildError](err); ok {
		return out, &APIError{Sent: NotSent, Message: "dựng yêu cầu token Zalo", build: true, err: be.Err}
	}
	if te, ok := errors.AsType[*outcall.TransportError](err); ok {
		return out, transportError(te.Err, te.Wrote, logging.Secret(form.Get("refresh_token")))
	}
	var r tokenReply
	jerr := json.Unmarshal(reply.Body, &r)
	code, _ := strconv.Atoi(r.Error.String())
	switch {
	case jerr == nil && code != 0:
		msg := r.Message + " " + r.ErrorName
		for _, k := range []string{"refresh_token", "code", "code_verifier"} {
			msg = redactToken(msg, logging.Secret(form.Get(k)))
		}
		return out, newAPIError(reply.Status, code, msg, 0)
	case reply.Status >= http.StatusBadRequest:
		return out, &APIError{HTTPStatus: reply.Status, Sent: MaybeSent, Message: http.StatusText(reply.Status)}
	case jerr != nil || r.AccessToken == "" || r.RefreshToken == "":
		return out, &APIError{HTTPStatus: reply.Status, Sent: MaybeSent, Message: "Zalo không trả đủ token"}
	}
	now := c.o.Now().UTC()
	secs, _ := strconv.Atoi(r.ExpiresIn.String())
	if secs <= 0 {
		secs = defaultAccessLife
	}
	return channel.OATokens{
		Access: logging.Secret(r.AccessToken), Refresh: logging.Secret(r.RefreshToken),
		AccessExpiresAt: now.Add(time.Duration(secs) * time.Second), RefreshExpiresAt: now.Add(refreshLife),
	}, nil
}

// OAInfo đọc OA của access token (v2.0/oa/getoa): mã OA, tên, ảnh đại diện.
func (c *Channel) OAInfo(ctx context.Context, access logging.Secret) (channel.PageInfo, error) {
	var oa struct {
		OAID   string `json:"oa_id"`
		OAID2  string `json:"oaid"`
		Name   string `json:"name"`
		Avatar string `json:"avatar"`
	}
	if err := c.client.Do(ctx, http.MethodGet, "v2.0/oa/getoa", access, nil, nil, &oa); err != nil {
		return channel.PageInfo{}, err
	}
	id := oa.OAID
	if id == "" {
		id = oa.OAID2
	}
	return channel.PageInfo{PageID: id, Name: oa.Name, PictureURL: oa.Avatar, CanMessage: true, CanModerate: true}, nil
}
