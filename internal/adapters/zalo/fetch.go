package zalo

import (
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"time"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/platform/webhooks"
)

// historyMax: v2.0/oa/conversation trả tối đa 10 tin mỗi lần (offset 0 là tin mới nhất).
const historyMax = 10

// dataParam dựng query data=<JSON> mà các API đọc của Zalo dùng.
func dataParam(v any) (url.Values, error) {
	b, err := json.Marshal(v)
	if err != nil {
		return nil, &APIError{Sent: NotSent, Message: "dựng tham số Zalo", build: true, err: fmt.Errorf("mã hóa data: %w", err)}
	}
	return url.Values{"data": {string(b)}}, nil
}

// FetchProfile đọc hồ sơ khách userID (v3.0/oa/user/detail): tên hiển thị, ảnh đại diện (240, không có thì ảnh gốc).
// Số điện thoại khách chia sẻ (shared_info.phone) không đọc ở đây: ghép khách theo SĐT là việc riêng (tệp task 671).
func (c *Channel) FetchProfile(ctx context.Context, _ channel.ChannelAccount, cred channel.Credentials, userID string) (channel.Profile, error) {
	q, err := dataParam(map[string]string{"user_id": userID})
	if err != nil {
		return channel.Profile{}, err
	}
	var out struct {
		DisplayName string            `json:"display_name"`
		Avatar      string            `json:"avatar"`
		Avatars     map[string]string `json:"avatars"`
	}
	if err := c.client.Do(ctx, http.MethodGet, "v3.0/oa/user/detail", cred.AccessToken, q, nil, &out); err != nil {
		return channel.Profile{}, err
	}
	avatar := out.Avatars["240"]
	if avatar == "" {
		avatar = out.Avatar
	}
	return channel.Profile{Name: strings.TrimSpace(out.DisplayName), AvatarURL: avatar}, nil
}

// historyMessage là một tin của v2.0/oa/conversation: src 0 = OA gửi khách, 1 = khách gửi OA; time mili giây.
type historyMessage struct {
	Src       int    `json:"src"`
	Time      int64  `json:"time"`
	Type      string `json:"type"`
	Message   string `json:"message"`
	MessageID string `json:"message_id"`
	URL       string `json:"url"`
	Thumb     string `json:"thumb"`
}

// FetchHistory đọc tối đa limit (≤ 10) tin gần nhất với khách userID (v2.0/oa/conversation), trả theo thời gian: tin
// khách → message.received, tin OA → message.echo không app (tin page_external; tin của CRM đã có cùng mã thì
// conversation bỏ qua). Khóa chống trùng giống webhook (msg:<mã>, echo:<mã>) nên tin đã về qua webhook không ghi lại.
func (c *Channel) FetchHistory(ctx context.Context, acc channel.ChannelAccount, cred channel.Credentials, userID string, limit int) ([]webhooks.InboundEvent, error) {
	if limit <= 0 || limit > historyMax {
		limit = historyMax
	}
	q, err := dataParam(map[string]any{"user_id": userID, "offset": 0, "count": limit})
	if err != nil {
		return nil, err
	}
	var msgs []historyMessage
	if err := c.client.Do(ctx, http.MethodGet, "v2.0/oa/conversation", cred.AccessToken, q, nil, &msgs); err != nil {
		return nil, err
	}
	slices.SortStableFunc(msgs, func(a, b historyMessage) int { return cmp.Compare(a.Time, b.Time) })
	var out []webhooks.InboundEvent
	for _, m := range msgs {
		if m.MessageID == "" || m.Time <= 0 {
			continue
		}
		at := time.UnixMilli(m.Time).UTC()
		p := channel.MessagePayload{PageID: acc.ExternalID, UserID: userID, MID: m.MessageID, Text: m.Message, SentAt: at}
		if a := historyAttachment(m); a != nil {
			p.Attachments, p.Text = []channel.AttachmentRef{*a}, ""
		}
		typ, key := channel.EventMessageReceived, "msg:"+m.MessageID
		if m.Src == 0 {
			typ, key, p.IsEcho = channel.EventMessageEcho, "echo:"+m.MessageID, true
		}
		ev, ok, err := build(typ, key, acc.ExternalID, userID, at, p, true)
		if err != nil {
			return nil, err
		}
		if ok {
			out = append(out, ev)
		}
	}
	return out, nil
}

// historyAttachment: ảnh, GIF, tin thoại, sticker của lịch sử có url; chữ, liên kết, vị trí giữ trong message.
func historyAttachment(m historyMessage) *channel.AttachmentRef {
	switch strings.ToLower(m.Type) {
	case "photo", "gif":
		return &channel.AttachmentRef{Type: "image", URL: m.URL}
	case "voice":
		return &channel.AttachmentRef{Type: "audio", URL: m.URL}
	case "sticker":
		return &channel.AttachmentRef{Type: "sticker", URL: m.URL}
	}
	return nil
}
