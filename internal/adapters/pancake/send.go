package pancake

import (
	"context"
	"fmt"
	"net/http"
	"path"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/platform/outcall"
)

const (
	// maxMessageText: chữ tối đa của một tin (giới hạn của Messenger; Pancake gửi tiếp nguyên chữ).
	maxMessageText = 2000
	// maxImageBytes: ảnh lớn nhất Pancake nhận ở upload_contents (tài liệu: ảnh 500 KB, tệp khác 15 MB).
	maxImageBytes = 500_000
	// codeMediaRejected: Pancake báo nền tảng không nhận tệp kèm tin (mã sai hay hết hạn, định dạng lạ).
	codeMediaRejected = "invalid_upload_fb_attachments_result"
	// minRateLimitWait: Pancake báo 429 mà không có Retry-After thì chờ ít nhất chừng này (giới hạn 5 lời gọi/giây/page).
	minRateLimitWait = 5 * time.Second
)

// Thân POST .../messages theo action (developer.pancake.biz: InboxMessage, ReplyComment, PrivateReply).
// message và content_ids không gửi cùng nhau.
type sendRequest struct {
	Action     string   `json:"action"`
	Message    string   `json:"message,omitempty"`
	MessageID  string   `json:"message_id,omitempty"`
	ContentIDs []string `json:"content_ids,omitempty"`
	PostID     string   `json:"post_id,omitempty"`
	FromID     string   `json:"from_id,omitempty"`
}

// Send gửi một tin cho khách cmd.RecipientID (reply_inbox), trả lời comment cmd.CommentID (reply_comment) hay nhắn riêng
// người comment (private_replies, chỉ chữ) bằng token của page. Mỗi tin chữ (≤ 2000 ký tự), một ảnh (tải từ cmd.ImageURL
// rồi đưa lên upload_contents: API gửi tin của Pancake không nhận link ảnh), hoặc một tệp đã tải trước (cmd.ContentID,
// UploadMedia). Lệnh sai hay chưa có token → rejected, không gọi Pancake. Kết quả theo
// Classify: sent kèm mã tin; rejected; not_sent (chưa tới Pancake hoặc bị giới hạn, kèm RetryAfter); unknown. Token
// hỏng → rejected no_permission và trả kèm lỗi gốc để bên gọi báo kênh hỏng. Không tự gửi lại.
func (c *Channel) Send(ctx context.Context, acc channel.ChannelAccount, cred channel.Credentials, cmd channel.OutboundCommand) (channel.SendOutcome, error) {
	if cred.AccessToken == "" {
		return channel.SendOutcome{Status: channel.OutcomeRejected, Reason: channel.DenyNoPermission, Detail: "Page chưa có token Pancake"}, nil
	}
	if bad := validate(cmd); bad != "" {
		return channel.SendOutcome{Status: channel.OutcomeRejected, Detail: bad}, nil
	}
	page := acc.ExternalID
	convID := conversationOf(page, cmd.RecipientID)
	body := sendRequest{Action: "reply_inbox", Message: cmd.Text}
	if cmd.Purpose != channel.PurposeMessage {
		conv, msgID, _ := splitCommentRef(cmd.CommentID)
		convID, body = conv, sendRequest{Action: "reply_comment", MessageID: msgID, Message: cmd.Text}
		if cmd.Purpose == channel.PurposePrivateReply {
			body.Action, body.PostID, body.FromID = "private_replies", cmd.PostID, cmd.CommenterID
		}
	}
	if cmd.ContentID != "" {
		body.ContentIDs = []string{cmd.ContentID}
	}
	if cmd.ImageURL != "" {
		id, err := c.uploadImage(ctx, page, cred, cmd.ImageURL)
		if err != nil {
			return outcome(err)
		}
		body.Message, body.ContentIDs = "", []string{id}
		if cmd.Purpose == channel.PurposeCommentReply {
			body.Message = cmd.Text
		}
	}
	var out struct {
		ID string `json:"id"`
	}
	if err := c.client.Do(ctx, http.MethodPost, messagesPath(page, convID), cred.AccessToken, nil, body, &out); err != nil {
		return outcome(err)
	}
	if out.ID == "" {
		return channel.SendOutcome{Status: channel.OutcomeUnknown, Detail: "Pancake không trả mã tin"}, nil
	}
	return channel.SendOutcome{Status: channel.OutcomeSent, ExternalID: out.ID, RecipientID: cmd.RecipientID}, nil
}

// validate trả câu tiếng Việt khi lệnh không gửi được qua Pancake, rỗng khi hợp lệ.
func validate(cmd channel.OutboundCommand) string {
	switch {
	case cmd.Purpose == channel.PurposeHide:
		return "Pancake chưa hỗ trợ thao tác này"
	case cmd.Purpose == channel.PurposeMessage && cmd.RecipientID == "":
		return "Thiếu người nhận"
	case cmd.Purpose != channel.PurposeMessage && !hasCommentRef(cmd.CommentID):
		return "Thiếu comment cần trả lời"
	case cmd.Purpose == channel.PurposeMessage && !oneOf(cmd.Text, cmd.ImageURL, cmd.ContentID):
		return "Mỗi tin chỉ gửi chữ hoặc một tệp"
	case cmd.Purpose == channel.PurposePrivateReply && (cmd.ImageURL != "" || cmd.ContentID != ""):
		return "Nhắn riêng chỉ gửi chữ"
	case cmd.Purpose == channel.PurposeCommentReply && cmd.ContentID != "":
		return "Trả lời comment không kèm được tệp này"
	case cmd.Purpose != channel.PurposeMessage && cmd.Text == "":
		return "Trả lời comment, nhắn riêng cần có chữ"
	case cmd.Purpose == channel.PurposePrivateReply && (cmd.PostID == "" || cmd.CommenterID == ""):
		return "Thiếu bài hay người bình luận để nhắn riêng"
	case utf8.RuneCountInString(cmd.Text) > maxMessageText:
		return "Tin quá 2000 ký tự"
	case len(cmd.QuickReplies) > 0:
		return "Pancake không gửi nút trả lời nhanh"
	}
	return ""
}

// oneOf: đúng một chuỗi khác rỗng.
func oneOf(vs ...string) bool {
	n := 0
	for _, v := range vs {
		if v != "" {
			n++
		}
	}
	return n == 1
}

func hasCommentRef(ref string) bool {
	conv, msg, ok := splitCommentRef(ref)
	return ok && conv != "" && msg != ""
}

// uploadImage tải ảnh từ rawURL (tối đa maxImageBytes) rồi đưa lên Pancake, trả content_id. Chưa gọi Pancake nên mọi
// lỗi tải về là "chắc chắn chưa gửi".
func (c *Channel) uploadImage(ctx context.Context, pageID string, cred channel.Credentials, rawURL string) (string, error) {
	// Chỉ tải ảnh từ kho tệp của CRM (URL do send dựng từ FILES_PUBLIC_BASE_URL), không đi theo chuyển hướng: adapter
	// không bao giờ gọi một địa chỉ khác.
	base := strings.TrimRight(c.o.ImageBaseURL, "/") + "/"
	if c.o.ImageBaseURL == "" || !strings.HasPrefix(rawURL, base) || strings.Contains(rawURL[len(base):], "..") {
		return "", &APIError{Sent: NotSent, build: true, Message: "ảnh không thuộc kho tệp của CRM"}
	}
	build := func(ctx context.Context) (*http.Request, error) {
		return http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	}
	noRedirect := *c.o.HTTP
	noRedirect.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	r, err := outcall.Exchange(ctx, &noRedirect, callTimeout, maxImageBytes+1, build)
	switch {
	case err != nil:
		return "", &APIError{Sent: NotSent, Message: "tải ảnh để gửi", err: err}
	case r.Status != http.StatusOK:
		return "", &APIError{Sent: NotSent, build: true, Message: "tải ảnh để gửi: HTTP " + strconv.Itoa(r.Status)}
	case len(r.Body) > maxImageBytes:
		return "", &APIError{Sent: NotSent, build: true, Message: "ảnh quá 500 KB"}
	}
	name := path.Base(rawURL)
	if name == "" || name == "/" || name == "." {
		name = "anh.jpg"
	}
	name, _, _ = strings.Cut(name, "?")
	id, err := c.client.Upload(ctx, pageID, cred.AccessToken, name, r.Body, callTimeout)
	if err != nil {
		// Tải lên lỗi: tin chưa gửi (content_id chưa dùng ở đâu).
		if ae, ok := asAPIError(err); ok {
			ae.Sent = NotSent
		}
		return "", err
	}
	return id, nil
}

// UploadMedia đưa ảnh, video của nhân viên lên Pancake (upload_contents), trả content_id cho cmd.ContentID. Tệp chỉ đi
// qua bộ nhớ; log chỉ có loại lời gọi, thời gian (exchange) và khi hỏng thì lớp lỗi, mã Pancake trả. Lỗi xếp lớp bằng ClassifyError.
func (c *Channel) UploadMedia(ctx context.Context, acc channel.ChannelAccount, cred channel.Credentials, _, name string, data []byte) (string, error) {
	id, err := c.client.Upload(ctx, acc.ExternalID, cred.AccessToken, name, data, mediaTimeout)
	if ae, ok := asAPIError(err); ok {
		c.client.o.Logger.WarnContext(ctx, "Pancake không nhận tệp", "class", string(Classify(err)), "http", ae.HTTPStatus, "code", ae.Code)
	}
	return id, err
}

// Classify xếp lỗi của adapter: dựng yêu cầu lỗi → permanent; lỗi mạng chưa gửi → not_sent_retry, có thể đã gửi →
// unknown; HTTP 429 → rate_limited; HTTP 401, 403 hay Pancake báo token sai → auth; success = false (Pancake từ chối,
// đã đọc được câu trả lời) → permanent; HTTP 5xx, 408 → unknown (không tự gửi lại); còn lại → permanent.
func Classify(err error) channel.ErrorClass {
	if err == nil {
		return ""
	}
	ae, ok := asAPIError(err)
	if !ok {
		return channel.ErrorUnknown
	}
	switch {
	case ae.build:
		return channel.ErrorPermanent
	case ae.Sent == NotSent && ae.HTTPStatus == 0:
		return channel.ErrorNotSentRetry
	case ae.HTTPStatus == 0:
		return channel.ErrorUnknown
	case ae.HTTPStatus == http.StatusTooManyRequests:
		return channel.ErrorRateLimited
	case ae.HTTPStatus == http.StatusUnauthorized || ae.HTTPStatus == http.StatusForbidden || tokenCode(ae.Code):
		return channel.ErrorAuth
	case ae.HTTPStatus >= http.StatusInternalServerError || ae.HTTPStatus == http.StatusRequestTimeout:
		return channel.ErrorUnknown
	}
	return channel.ErrorPermanent
}

// tokenCode: mã Pancake báo token page không dùng được. shortcut: chưa có bảng mã lỗi chính thức; thêm mã khi gặp thật.
func tokenCode(code string) bool {
	return slices.Contains([]string{"invalid_access_token", "invalid_page_access_token", "102", "105"}, code)
}

// outcome đổi lỗi sang kết quả gửi theo lớp; Detail là câu tiếng Việt. Chỉ lớp auth trả kèm lỗi.
func outcome(err error) (channel.SendOutcome, error) {
	class := Classify(err)
	ae, _ := asAPIError(err)
	var wait time.Duration
	if class == channel.ErrorRateLimited && ae != nil {
		wait = max(ae.RetryAfter, minRateLimitWait)
	}
	o := channel.OutcomeOf(class, "", detail(class, ae), wait)
	if class == channel.ErrorPermanent && ae != nil && ae.Code == codeMediaRejected {
		o.Reason = channel.DenyMediaRejected
	}
	if class == channel.ErrorAuth {
		return o, err
	}
	return o, nil
}

func detail(class channel.ErrorClass, ae *APIError) string {
	switch class {
	case channel.ErrorNotSentRetry:
		return "Chưa gửi được tới Pancake, sẽ thử lại"
	case channel.ErrorRateLimited:
		return "Pancake đang giới hạn số lần gọi, thử lại sau"
	case channel.ErrorAuth:
		return "Token Pancake của page không còn dùng được, cần dán token mới"
	case channel.ErrorUnknown:
		return "Không rõ Pancake đã gửi chưa"
	case channel.ErrorPolicy, channel.ErrorPermanent:
	}
	if ae == nil {
		return "Pancake từ chối"
	}
	switch {
	case ae.build:
		return "Không gửi được: " + ae.Message
	case ae.Code == codeMediaRejected:
		return "Facebook không nhận tệp này"
	case ae.Code != "":
		return fmt.Sprintf("Pancake từ chối (mã %s)", ae.Code)
	}
	return "Pancake từ chối (HTTP " + strconv.Itoa(ae.HTTPStatus) + ")"
}
