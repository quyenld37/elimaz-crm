// Package pancake là adapter kênh Pancake (pages.fm) của CRM (chủ shop 15/12/2026: mọi kênh chat đi qua Pancake, gỡ
// Facebook và Zalo nối thẳng sau). Một tài khoản kênh là một page trên Pancake (Facebook, TikTok, Zalo OA…), xác thực
// bằng page_access_token. Vào: webhook (khi gói cước Pancake có slot) và hỏi bù định kỳ qua API đọc hội thoại. Ra: gửi
// tin, trả lời comment qua API gửi tin của Pancake. Mọi kiểu dữ liệu của Pancake ở lại trong gói này.
package pancake

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/url"
	"time"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/platform/config"
)

// Key là khóa kênh (đường /hooks/pancake, cột channel_accounts.channel, việc inbound.pancake).
const Key = "pancake"

// RouteKind là loại tuyến webhook (platform.tenant_routes.kind) của một page Pancake; khóa tuyến là mã page.
const RouteKind = "pancake_page"

// Channel là adapter Pancake, hiện thực channel.MessagingAdapter cùng ProfileFetcher, PostFetcher, MediaUploader. Dùng được
// từ nhiều goroutine.
type Channel struct {
	o      Options
	client *Client
}

// New dựng adapter từ o.
func New(o Options) *Channel {
	c := NewClient(o)
	if len(c.o.AllowedIPs) == 0 {
		c.o.AllowedIPs = WebhookIPs()
	}
	return &Channel{o: c.o, client: c}
}

// Adapter trả adapter Pancake để đăng ký vào channel.Registry. Kênh không cần khóa bí mật của CRM (token là của từng page,
// lưu mã hóa trong tài khoản kênh) nên luôn bật. lg nil: không ghi log.
func Adapter(cfg config.Config, lg *slog.Logger) channel.MessagingAdapter { //nolint:ireturn // Registry nhận interface của kênh
	return New(Options{ImageBaseURL: cfg.FilesPublicBaseURL, MediaEnabled: cfg.PancakeMediaEnabled, Logger: lg})
}

// Key là khóa kênh.
func (*Channel) Key() string { return Key }

// Features trả tính năng của kênh: có comment, trả lời comment, nhắn riêng (Facebook, Instagram); ẩn comment, live, nút
// trả lời nhanh, thẻ Human Agent chưa làm qua Pancake; tải ảnh, video thẳng chỉ khi MediaEnabled.
func (c *Channel) Features() channel.Features {
	return channel.Features{Comments: true, PrivateReply: true, MediaUpload: c.o.MediaEnabled}
}

// ClassifyError xếp lỗi của adapter vào một lớp của channel.
func (*Channel) ClassifyError(err error) channel.ErrorClass { return Classify(err) }

// Lookup luôn trả unknown: Pancake không có API tra một tin theo mã của CRM; tin "không rõ" được đối chiếu khi bản sao
// tin của page về qua hỏi bù hay webhook (conversation ghép theo mã tin).
func (*Channel) Lookup(context.Context, channel.ChannelAccount, channel.Credentials, channel.LookupQuery) (channel.LookupResult, error) {
	return channel.LookupResult{Status: channel.OutcomeUnknown}, nil
}

// HealthCheck đọc một hội thoại của page: được → token còn dùng được. Token hỏng (lớp auth) → mọi mục sai, lỗi nil;
// lỗi khác → lỗi để bên gọi thử lại. Token page không đọc được tên page; PageName lấy từ hội thoại mà page là bên nhắn
// sau cùng, không có thì rỗng. Webhook của Pancake đặt trong trang cài đặt page, không có API đọc: theo token.
func (c *Channel) HealthCheck(ctx context.Context, acc channel.ChannelAccount, cred channel.Credentials) (channel.Health, error) {
	if cred.AccessToken == "" {
		return channel.Health{}, nil
	}
	q := url.Values{"fields": {"id,last_sent_by"}}
	var out struct {
		Conversations []struct {
			LastSentBy json.RawMessage `json:"last_sent_by"`
		} `json:"conversations"`
	}
	err := c.client.Do(ctx, http.MethodGet, convListPath(acc.ExternalID), cred.AccessToken, q, nil, &out)
	switch {
	case err == nil:
		h := channel.Health{TokenValid: true, PermissionsOK: true, WebhookSubscribed: true}
		for _, cv := range out.Conversations {
			var by party // tên chỉ là gợi ý: dữ liệu lạ thì bỏ qua, không làm hỏng lần kiểm
			if json.Unmarshal(cv.LastSentBy, &by) == nil && by.ID == acc.ExternalID && by.Name != "" {
				h.PageName = by.Name
				break
			}
		}
		return h, nil
	case Classify(err) == channel.ErrorAuth:
		return channel.Health{}, nil
	}
	return channel.Health{}, err
}

// Cửa sổ gửi sau tin cuối của khách. Facebook (Pancake gửi tiếp qua Graph API nên luật Meta vẫn áp) và nền tảng chưa thử
// riêng: 24 giờ. Zalo OA: 48 giờ, phần miễn phí của tin Tư vấn (chủ shop chốt 31/12/2026); Zalo còn cho gửi tới 7 ngày
// nhưng trừ hạn mức gói rồi tính phí nên CRM không mở.
const (
	standardWindow = 24 * time.Hour
	zaloWindow     = 48 * time.Hour
)

// messageWindow trả cửa sổ gửi tin thường của nền tảng p.
func messageWindow(p channel.Platform) time.Duration {
	if p == channel.PlatformZalo {
		return zaloWindow
	}
	return standardWindow
}

// SendPolicy quyết định có gửi được không (không gọi mạng): chỉ xem, khách chặn → từ chối; tin nhắn trong cửa sổ của
// nền tảng (messageWindow) sau tin cuối của khách; trả lời comment khi comment còn; nhắn riêng một lần trong 7 ngày, chỉ page Facebook (đã
// thử thật), Instagram (theo tài liệu); ẩn comment chưa có qua Pancake.
func (*Channel) SendPolicy(c channel.ConversationState, now time.Time) channel.SendPolicy {
	if p, refused := channel.RefuseBlocked(c); refused {
		return p
	}
	switch c.Purpose {
	case channel.PurposeMessage:
		window := messageWindow(c.Platform)
		if c.LastCustomerMessageAt == nil || now.Sub(*c.LastCustomerMessageAt) >= window {
			return channel.Deny(channel.DenyWindowClosed)
		}
		return channel.Allow(channel.SendStandard, c.LastCustomerMessageAt.Add(window))
	case channel.PurposeCommentReply:
		if c.CommentRemoved {
			return channel.Deny(channel.DenyCommentRemoved)
		}
		return channel.SendPolicy{Allowed: true, Mode: channel.SendCommentReply}
	case channel.PurposePrivateReply:
		if c.Platform != channel.PlatformFacebook && c.Platform != channel.PlatformInstagram {
			return channel.Deny(channel.DenyNoPermission)
		}
		if c.CommentRemoved {
			return channel.Deny(channel.DenyCommentRemoved)
		}
		return channel.PrivateReplyPolicy(c, now)
	case channel.PurposeHide:
		return channel.Deny(channel.DenyNoPermission)
	}
	return channel.Deny(channel.DenyNoPermission)
}

// Platform là nền tảng gốc của một page Pancake theo mã page (channel.PlatformOf).
func Platform(pageID string) string { return string(channel.PlatformOf(Key, pageID)) }
