package pancake

import (
	"encoding/json"
	"fmt"
	"html"
	"regexp"
	"strings"
	"time"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/platform/webhooks"
)

// Kiểu dữ liệu của Pancake (API đọc hội thoại, đọc tin và webhook messaging dùng cùng hình; đọc thật 15/12/2026).
type (
	party struct {
		ID   string `json:"id"`
		Name string `json:"name"`
	}
	conversation struct {
		ID        string `json:"id"`
		PageID    string `json:"page_id"`
		Type      string `json:"type"`
		PostID    string `json:"post_id"`
		From      party  `json:"from"`
		UpdatedAt string `json:"updated_at"`
	}
	attachment struct {
		Type  string `json:"type"`
		URL   string `json:"url"`
		Link  string `json:"link"`
		ID    string `json:"id"`
		Name  string `json:"name"`
		Emoji string `json:"emoji"`
		// UserID là người thả cảm xúc (tệp loại reaction).
		UserID string `json:"user_id"`
		// VideoData là tệp xem được của video; URL của video chỉ là ảnh bìa.
		VideoData struct {
			URL string `json:"url"`
		} `json:"video_data"`
	}
	message struct {
		ID             string       `json:"id"`
		ConversationID string       `json:"conversation_id"`
		Type           string       `json:"type"`
		Message        string       `json:"message"`
		Original       string       `json:"original_message"`
		From           party        `json:"from"`
		InsertedAt     string       `json:"inserted_at"`
		Attachments    []attachment `json:"attachments"`
		ParentID       *string      `json:"parent_id"`
		IsHidden       bool         `json:"is_hidden"`
		IsRemoved      bool         `json:"is_removed"`
	}
)

// Loại hội thoại của Pancake.
const (
	typeInbox   = "INBOX"
	typeComment = "COMMENT"
)

// parseTime đọc mốc của Pancake ("2026-12-15T13:55:16.000000", không múi giờ, là UTC+0 theo tài liệu).
func parseTime(s string) time.Time {
	for _, f := range []string{"2006-01-02T15:04:05.999999", time.RFC3339Nano} {
		if t, err := time.Parse(f, s); err == nil {
			return t.UTC()
		}
	}
	return time.Time{}
}

// customerID là mã khách của hội thoại dùng làm UserID ở CRM. Hội thoại kiểu Facebook có mã "<page>_<khách>" và khách
// gửi được bằng chính mã đó (PSID của Meta, giữ nguyên khi đổi từ Facebook nối thẳng sang Pancake); nền tảng khác
// (TikTok "tt_0:1:<khách>:<page>") không suy lại được mã hội thoại từ mã khách, nên UserID là cả mã hội thoại.
func customerID(conv conversation) string {
	if id, ok := strings.CutPrefix(conv.ID, conv.PageID+"_"); ok && id == conv.From.ID {
		return id
	}
	return conv.ID
}

// conversationOf là mã hội thoại Pancake để gửi tin cho khách userID của page pageID (ngược của customerID).
func conversationOf(pageID, userID string) string {
	if strings.Trim(userID, "0123456789") == "" {
		return pageID + "_" + userID
	}
	return userID
}

// commentRef gói mã hội thoại comment và mã comment thành CommentID của CRM: trả lời comment qua Pancake cần cả hai.
func commentRef(convID, msgID string) string { return convID + "|" + msgID }

func splitCommentRef(ref string) (convID, msgID string, ok bool) {
	return strings.Cut(ref, "|")
}

// messageEvents đổi một tin m của hội thoại conv thành sự kiện đã chuẩn hóa của channel. Tin inbox → message.received
// (khách gửi) hay message.echo (page gửi); tin comment → comment.changed. Tin chỉ là thả cảm xúc, tin rỗng → không sự
// kiện.
func messageEvents(conv conversation, m message) ([]webhooks.InboundEvent, error) {
	page := conv.PageID
	if page == "" || m.ID == "" {
		return nil, nil
	}
	at := parseTime(m.InsertedAt)
	user := customerID(conv)
	text := m.Original
	if text == "" {
		text = plainText(m.Message)
	}
	switch conv.Type {
	case typeComment:
		return commentEvents(conv, m, text, at)
	case typeInbox, "":
		reacts, err := reactionEvents(page, user, m, at)
		if err != nil {
			return nil, err
		}
		atts := attachments(m.Attachments)
		if text == "" && len(atts) == 0 {
			return reacts, nil
		}
		p := channel.MessagePayload{PageID: page, UserID: user, MID: m.ID, Text: text, Attachments: atts, SentAt: at}
		typ, key := channel.EventMessageReceived, "msg:"+m.ID
		if m.From.ID == page {
			p.IsEcho = true
			typ, key = channel.EventMessageEcho, "echo:"+m.ID
		}
		ev, err := build(typ, key, page, user, at, p)
		if err != nil {
			return nil, err
		}
		return append([]webhooks.InboundEvent{ev}, reacts...), nil
	}
	return nil, nil
}

// htmlTag khớp một thẻ HTML: trường message của Pancake là HTML ("<div>alo</div>"), original_message là chữ thường.
var htmlTag = regexp.MustCompile(`<[^>]*>`)

// plainText bỏ thẻ HTML và giải mã thực thể của trường message (chỉ dùng khi thiếu original_message).
func plainText(s string) string {
	return strings.TrimSpace(html.UnescapeString(htmlTag.ReplaceAllString(s, "")))
}

// commentEvents là comment.changed của tin m trong hội thoại comment conv (CommentID gói cả mã hội thoại).
func commentEvents(conv conversation, m message, text string, at time.Time) ([]webhooks.InboundEvent, error) {
	page := conv.PageID
	parent := ""
	if m.ParentID != nil {
		parent = *m.ParentID
	}
	convID := m.ConversationID
	if convID == "" {
		convID = conv.ID
	}
	p := channel.CommentPayload{
		PageID: page, PostID: conv.PostID, CommentID: commentRef(convID, m.ID), ParentID: parent, FromID: m.From.ID,
		FromName: m.From.Name, Text: text, FromPage: m.From.ID == page, IsHidden: m.IsHidden, Verb: "add", CreatedAt: at,
	}
	if m.IsRemoved {
		p.Verb = "remove"
	}
	if u := firstImage(m.Attachments); u != "" {
		p.PhotoURL = u
	}
	ev, err := build(channel.EventCommentChanged, "comment:"+m.ID+":"+p.Verb, page, m.From.ID, at, p)
	return one(ev, err)
}

// reactionEvents là cảm xúc khách thả lên tin m (Pancake gắn cảm xúc vào chính tin bị thả, tệp loại reaction): mỗi cảm
// xúc của khách một message.reaction, sau tin 1 ms để tin được ghi trước. Cảm xúc page tự thả không ghi (CRM chỉ giữ
// cảm xúc của khách). shortcut: Pancake không báo lần khách gỡ cảm xúc; cảm xúc đã ghi giữ tới khi khách thả cái khác.
func reactionEvents(page, user string, m message, at time.Time) ([]webhooks.InboundEvent, error) {
	var out []webhooks.InboundEvent
	for _, a := range m.Attachments {
		if a.Type != "reaction" || a.Emoji == "" || a.UserID == "" || a.UserID == page {
			continue
		}
		p := channel.ReactionPayload{PageID: page, UserID: user, MID: m.ID, Reaction: a.Emoji, Action: "react"}
		ev, err := build(channel.EventMessageReaction, "react:"+m.ID+":"+a.UserID+":"+a.Emoji, page, user, at.Add(time.Millisecond), p)
		if err != nil {
			return nil, err
		}
		out = append(out, ev)
	}
	return out, nil
}

func one(ev webhooks.InboundEvent, err error) ([]webhooks.InboundEvent, error) {
	if err != nil {
		return nil, err
	}
	return []webhooks.InboundEvent{ev}, nil
}

func build(typ, key, page, user string, at time.Time, payload any) (webhooks.InboundEvent, error) {
	b, err := json.Marshal(payload)
	if err != nil {
		return webhooks.InboundEvent{}, fmt.Errorf("mã hóa sự kiện Pancake: %w", err)
	}
	return webhooks.InboundEvent{
		Type: typ, DedupeKey: Key + ":" + key, Route: webhooks.Route{Kind: RouteKind, ExternalKey: page},
		OrderKey: page + ":" + user, OccurredAt: at, Payload: b,
	}, nil
}

// attachments đổi tệp của Pancake sang AttachmentRef (image, video, audio, file, sticker); thả cảm xúc không phải tệp.
func attachments(in []attachment) []channel.AttachmentRef {
	var out []channel.AttachmentRef
	for _, a := range in {
		u := a.URL
		if u == "" {
			u = a.Link
		}
		var typ string
		switch strings.ToLower(a.Type) {
		case "photo", "image":
			typ = "image"
		case "video", "video_inline":
			typ = "video"
			if a.VideoData.URL != "" {
				u = a.VideoData.URL
			}
		case "audio":
			typ = "audio"
		case "file", "document":
			typ = "file"
		case "sticker", "animated_image_share":
			typ = "sticker"
		case "reaction", "":
			continue
		default:
			typ = "fallback"
		}
		if u == "" && typ != "sticker" {
			continue
		}
		out = append(out, channel.AttachmentRef{Type: typ, URL: u, StickerID: stickerID(typ, a.ID), Name: a.Name})
	}
	return out
}

func stickerID(typ, id string) string {
	if typ == "sticker" {
		return id
	}
	return ""
}

func firstImage(in []attachment) string {
	for _, a := range attachments(in) {
		if a.Type == "image" {
			return a.URL
		}
	}
	return ""
}
