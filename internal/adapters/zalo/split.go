package zalo

import (
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/platform/webhooks"
)

// RouteKind là loại tuyến webhook (platform.tenant_routes.kind) của một OA: khóa ngoài là mã OA.
const RouteKind = "zalo_oa"

// errNoEvent: thân không phải sự kiện webhook của Zalo (thiếu event_name).
var errNoEvent = errors.New("zalo: thân webhook thiếu event_name")

// hook là một sự kiện webhook của Zalo (docs.zaloplatforms.com/docs/OA/webhook): mỗi POST một sự kiện. timestamp là
// chuỗi mili giây.
type hook struct {
	AppID     string      `json:"app_id"`
	EventName string      `json:"event_name"`
	Timestamp json.Number `json:"timestamp"`
	Sender    struct {
		ID      string `json:"id"`
		AdminID string `json:"admin_id"`
	} `json:"sender"`
	Recipient struct {
		ID string `json:"id"`
	} `json:"recipient"`
	Follower struct {
		ID string `json:"id"`
	} `json:"follower"`
	Message struct {
		MsgID       string           `json:"msg_id"`
		MsgIDs      []string         `json:"msg_ids"`
		Text        string           `json:"text"`
		QuoteMsgID  string           `json:"quote_msg_id"`
		ReactIcon   string           `json:"react_icon"`
		Attachments []hookAttachment `json:"attachments"`
	} `json:"message"`
}

type hookAttachment struct {
	Type    string `json:"type"`
	Payload struct {
		URL         string `json:"url"`
		Thumbnail   string `json:"thumbnail"`
		Description string `json:"description"`
		Name        string `json:"name"`
		ID          string `json:"id"`
		Coordinates *struct {
			Latitude  json.Number `json:"latitude"`
			Longitude json.Number `json:"longitude"`
		} `json:"coordinates"`
	} `json:"payload"`
}

// Split tách một gói webhook (một sự kiện) thành sự kiện chuẩn hóa:
//   - user_send_* → message.received (OA là recipient, khách là sender; quote_msg_id → ReplyToMID);
//   - oa_send_* → message.echo (OA là sender). Không có admin_id: gửi qua Open API — với app của CRM đó là tin của
//     CRM (EchoAppID = ZALO_APP_ID, conversation ghép với tin đã gửi); có admin_id: nhân viên gửi từ OA Manager
//     (EchoAppID rỗng → tin page_external);
//   - user_received_message → message.delivered; user_seen_message → message.read; user_reacted_message →
//     message.reaction.
//
// Loại khác (follow, unfollow, sự kiện chưa xử lý) vào Skipped theo event_name. Thân không đọc được → lỗi.
func (c *Channel) Split(raw []byte) (webhooks.SplitResult, error) {
	var h hook
	if err := json.Unmarshal(raw, &h); err != nil {
		return webhooks.SplitResult{}, fmt.Errorf("đọc gói webhook Zalo: %w", err)
	}
	if h.EventName == "" {
		return webhooks.SplitResult{}, errNoEvent
	}
	at := hookTime(h.Timestamp)
	res := webhooks.SplitResult{Skipped: map[string]int{}}
	ev, ok, err := c.event(h, at)
	switch {
	case err != nil:
		return webhooks.SplitResult{}, err
	case !ok:
		res.Skipped[h.EventName]++
	default:
		res.Events = append(res.Events, ev)
	}
	return res, nil
}

func (c *Channel) event(h hook, at time.Time) (webhooks.InboundEvent, bool, error) {
	name := h.EventName
	switch {
	case strings.HasPrefix(name, "user_send_"):
		oa, user := h.Recipient.ID, h.Sender.ID
		p := channel.MessagePayload{
			PageID: oa, UserID: user, MID: h.Message.MsgID, Text: messageText(h), ReplyToMID: h.Message.QuoteMsgID,
			Attachments: attachments(h.Message.Attachments), SentAt: at,
		}
		return build(channel.EventMessageReceived, "msg:"+h.Message.MsgID, oa, user, at, p, h.Message.MsgID != "")
	case strings.HasPrefix(name, "oa_send_"):
		oa, user := h.Sender.ID, h.Recipient.ID
		p := channel.MessagePayload{
			PageID: oa, UserID: user, MID: h.Message.MsgID, Text: messageText(h), IsEcho: true,
			Attachments: attachments(h.Message.Attachments), SentAt: at,
		}
		if h.Sender.AdminID == "" {
			p.EchoAppID = h.AppID
		}
		return build(channel.EventMessageEcho, "echo:"+h.Message.MsgID, oa, user, at, p, h.Message.MsgID != "")
	case name == "user_received_message":
		oa, user := h.Sender.ID, h.Recipient.ID
		p := channel.WatermarkPayload{PageID: oa, UserID: user, MIDs: nonEmpty(h.Message.MsgID), Watermark: at}
		return build(channel.EventMessageDelivered, "delivered:"+h.Message.MsgID, oa, user, at, p, h.Message.MsgID != "")
	case name == "user_seen_message":
		// Cùng chiều user_received_message (sender là OA); tài liệu chưa ghi rõ, sai chiều thì tuyến không khớp
		// tenant nào và sự kiện bị bỏ (không hại) — chốt bằng sự kiện thật (tệp task 671).
		oa, user := h.Sender.ID, h.Recipient.ID
		p := channel.WatermarkPayload{PageID: oa, UserID: user, MIDs: h.Message.MsgIDs, Watermark: at}
		key := "read:" + strings.Join(h.Message.MsgIDs, ",")
		return build(channel.EventMessageRead, key, oa, user, at, p, len(h.Message.MsgIDs) > 0)
	case name == "user_reacted_message":
		oa, user := h.Recipient.ID, h.Sender.ID
		p := channel.ReactionPayload{PageID: oa, UserID: user, MID: h.Message.MsgID, Reaction: h.Message.ReactIcon, Action: "react"}
		key := "react:" + h.Message.MsgID + ":" + user + ":" + h.Message.ReactIcon + ":" + h.Timestamp.String()
		return build(channel.EventMessageReaction, key, oa, user, at, p, h.Message.MsgID != "")
	}
	return webhooks.InboundEvent{}, false, nil
}

// build dựng sự kiện: khóa chống trùng zalo:<key>, khóa thứ tự <oa>:<user>, tuyến (zalo_oa, oa). ok = false (thiếu mã
// tin, mã OA hay mã khách) → bỏ qua.
func build(typ, key, oa, user string, at time.Time, payload any, ok bool) (webhooks.InboundEvent, bool, error) {
	if !ok || oa == "" || user == "" {
		return webhooks.InboundEvent{}, false, nil
	}
	b, err := json.Marshal(payload)
	if err != nil {
		return webhooks.InboundEvent{}, false, fmt.Errorf("mã hóa sự kiện Zalo: %w", err)
	}
	return webhooks.InboundEvent{
		Type: typ, DedupeKey: Key + ":" + key, Route: webhooks.Route{Kind: RouteKind, ExternalKey: oa},
		OrderKey: oa + ":" + user, OccurredAt: at, Payload: b,
	}, true, nil
}

// hookTime đổi timestamp (chuỗi mili giây) ra giờ UTC; không đọc được → zero (webhooks dùng giờ nhận).
func hookTime(ts json.Number) time.Time {
	ms, err := strconv.ParseInt(ts.String(), 10, 64)
	if err != nil || ms <= 0 {
		return time.Time{}
	}
	return time.UnixMilli(ms).UTC()
}

// messageText: chữ của tin; tin vị trí không có chữ → "Vị trí: <vĩ độ>,<kinh độ>"; tin liên kết không chữ → URL.
func messageText(h hook) string {
	if h.Message.Text != "" {
		return h.Message.Text
	}
	for _, a := range h.Message.Attachments {
		switch {
		case a.Type == "location" && a.Payload.Coordinates != nil:
			return "Vị trí: " + a.Payload.Coordinates.Latitude.String() + "," + a.Payload.Coordinates.Longitude.String()
		case a.Type == "link" && a.Payload.URL != "":
			return a.Payload.URL
		}
	}
	return ""
}

// attachments đổi tệp đính kèm của Zalo sang AttachmentRef: image, gif → image; audio, video, file giữ loại; sticker
// → sticker (mã + URL ảnh); link, location đã vào chữ; loại khác → fallback.
func attachments(in []hookAttachment) []channel.AttachmentRef {
	var out []channel.AttachmentRef
	for _, a := range in {
		switch a.Type {
		case "image", "gif":
			out = append(out, channel.AttachmentRef{Type: "image", URL: a.Payload.URL})
		case "audio", "video", "file":
			out = append(out, channel.AttachmentRef{Type: a.Type, URL: a.Payload.URL, Name: a.Payload.Name})
		case "sticker":
			out = append(out, channel.AttachmentRef{Type: "sticker", URL: a.Payload.URL, StickerID: a.Payload.ID})
		case "link", "location":
		default:
			out = append(out, channel.AttachmentRef{Type: "fallback", URL: a.Payload.URL})
		}
	}
	return out
}

func nonEmpty(s string) []string {
	if s == "" {
		return nil
	}
	return []string{s}
}
