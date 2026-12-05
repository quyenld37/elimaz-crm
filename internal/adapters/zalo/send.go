package zalo

import (
	"context"
	"net/http"
	"strconv"
	"time"
	"unicode/utf8"

	"elimaz.com.vn/crm/internal/modules/channel"
)

// maxMessageText: chữ tối đa của một tin Tư vấn (docs.zaloplatforms.com/docs/OA/tin-nhan/tin-tu-van).
const maxMessageText = 2000

// pathSendCS là đường gửi tin Tư vấn.
const pathSendCS = "v3.0/oa/message/cs"

// Thân POST v3.0/oa/message/cs: chữ, hoặc một ảnh (template media, url).
type (
	csRecipient struct {
		UserID string `json:"user_id"`
	}
	csElement struct {
		MediaType string `json:"media_type"`
		URL       string `json:"url"`
	}
	csAttachment struct {
		Type    string `json:"type"`
		Payload struct {
			TemplateType string      `json:"template_type"`
			Elements     []csElement `json:"elements"`
		} `json:"payload"`
	}
	csMessage struct {
		Text       string        `json:"text,omitempty"`
		Attachment *csAttachment `json:"attachment,omitempty"`
	}
	csRequest struct {
		Recipient csRecipient `json:"recipient"`
		Message   csMessage   `json:"message"`
	}
)

// Send gửi một tin Tư vấn tới khách cmd.RecipientID bằng access token của OA. Chỉ có mục đích tin nhắn, cách gửi
// standard; mỗi tin chữ (≤ 2 000 ký tự) hoặc một ảnh; không nút trả lời nhanh. Lệnh sai hay chưa có token →
// rejected, không gọi Zalo. Kết quả theo Classify như adapter Facebook: sent kèm message_id; rejected (chính sách
// kèm Reason; vĩnh viễn kèm Code); not_sent (chưa tới Zalo hoặc Zalo giới hạn, kèm RetryAfter); unknown. Token hỏng
// → rejected no_permission và trả kèm lỗi gốc để bên gọi báo kênh hỏng. Không tự gửi lại.
func (c *Channel) Send(ctx context.Context, _ channel.ChannelAccount, cred channel.Credentials, cmd channel.OutboundCommand) (channel.SendOutcome, error) {
	if cred.AccessToken == "" {
		return channel.SendOutcome{Status: channel.OutcomeRejected, Reason: channel.DenyNoPermission, Detail: "OA chưa có token"}, nil
	}
	if bad := validate(cmd); bad != "" {
		return channel.SendOutcome{Status: channel.OutcomeRejected, Detail: bad}, nil
	}
	body := csRequest{Recipient: csRecipient{UserID: cmd.RecipientID}, Message: csMessage{Text: cmd.Text}}
	if cmd.ImageURL != "" {
		a := &csAttachment{Type: "template"}
		a.Payload.TemplateType = "media"
		a.Payload.Elements = []csElement{{MediaType: "image", URL: cmd.ImageURL}}
		body.Message.Attachment = a
	}
	var out struct {
		MessageID string `json:"message_id"`
		UserID    string `json:"user_id"`
	}
	if err := c.client.Do(ctx, http.MethodPost, pathSendCS, cred.AccessToken, nil, body, &out); err != nil {
		return outcome(err)
	}
	if out.MessageID == "" {
		return channel.SendOutcome{Status: channel.OutcomeUnknown, Detail: "Zalo không trả mã tin"}, nil
	}
	return channel.SendOutcome{Status: channel.OutcomeSent, ExternalID: out.MessageID, RecipientID: out.UserID}, nil
}

// validate trả câu tiếng Việt khi lệnh không gửi được theo giới hạn của Zalo, rỗng khi hợp lệ.
func validate(cmd channel.OutboundCommand) string {
	switch {
	case cmd.Purpose != channel.PurposeMessage:
		return "Zalo OA chỉ gửi tin nhắn"
	case cmd.RecipientID == "":
		return "Thiếu người nhận"
	case cmd.Mode != channel.SendStandard:
		return "Cách gửi không hợp lệ cho tin Zalo"
	case (cmd.Text == "") == (cmd.ImageURL == ""):
		return "Mỗi tin chỉ gửi chữ hoặc một ảnh"
	case utf8.RuneCountInString(cmd.Text) > maxMessageText:
		return "Tin quá 2000 ký tự"
	case len(cmd.QuickReplies) > 0:
		return "Zalo OA không có nút trả lời nhanh"
	}
	return ""
}

// outcome đổi lỗi Zalo sang kết quả gửi theo lớp (Classify); Detail là câu tiếng Việt (không mang message gốc). Chỉ
// lớp auth trả kèm lỗi.
func outcome(err error) (channel.SendOutcome, error) {
	reason, text := Reason(err)
	class := Classify(err)
	ae, _ := asAPIError(err)
	var wait time.Duration
	if class == channel.ErrorRateLimited {
		wait = waitFor(ae)
	}
	o := channel.OutcomeOf(class, reason, text, wait)
	if ae != nil {
		o.Code = ae.Code
	}
	if class == channel.ErrorAuth {
		return o, err
	}
	return o, nil
}

// Reason trả lý do chính sách (rỗng khi lỗi không phải chính sách) và câu tiếng Việt cho nhân viên.
func Reason(err error) (channel.DenyReason, string) {
	ae, _ := asAPIError(err)
	switch Classify(err) {
	case channel.ErrorPolicy:
		r, text, _ := policyReason(ae)
		return r, text
	case channel.ErrorNotSentRetry:
		return "", "Chưa gửi được tới Zalo, sẽ thử lại"
	case channel.ErrorRateLimited:
		return "", "Zalo đang giới hạn số lần gọi, thử lại sau"
	case channel.ErrorAuth:
		return "", "Mất kết nối với Zalo OA, cần quản trị kết nối lại"
	case channel.ErrorUnknown:
		return "", "Không rõ Zalo đã nhận chưa"
	case channel.ErrorPermanent:
		switch {
		case ae.build:
			return "", "Không dựng được yêu cầu gửi Zalo"
		case ae.Code == 0:
			return "", "Zalo từ chối (HTTP " + strconv.Itoa(ae.HTTPStatus) + ")"
		}
		return "", "Zalo từ chối (mã " + strconv.Itoa(ae.Code) + ")"
	}
	return "", ""
}
