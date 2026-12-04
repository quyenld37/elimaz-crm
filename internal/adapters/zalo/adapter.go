package zalo

import (
	"context"
	"iter"
	"time"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/platform/webhooks"
)

// Channel là adapter kênh Zalo OA (khóa Key), hiện thực channel.MessagingAdapter cùng ProfileFetcher, HistoryFetcher
// (Task 671). Phần vào: chữ ký X-ZEvent-Signature trên thân gốc, mỗi gói một sự kiện. Phần ra: tin Tư vấn qua
// v3.0/oa/message/cs, chính sách 48 giờ miễn phí / 7 ngày. Dùng được từ nhiều goroutine.
type Channel struct {
	o      Options
	client *Client
}

// New dựng adapter từ o (NewClient). Phần vào không gọi mạng nên dựng được chỉ với AppID và OASecretKey.
func New(o Options) *Channel {
	c := NewClient(o)
	return &Channel{o: c.o, client: c}
}

// Key là khóa kênh (đường /hooks/zalo, cột channel_accounts.channel).
func (*Channel) Key() string { return Key }

// Features trả tính năng của Zalo OA: không có comment, live, nhắn riêng, nút trả lời nhanh hay thẻ Human Agent ở CRM.
func (*Channel) Features() channel.Features { return channel.Features{} }

// ClassifyError xếp lỗi của adapter vào một lớp của channel (Classify).
func (*Channel) ClassifyError(err error) channel.ErrorClass { return Classify(err) }

// Backfill trả dãy rỗng: Zalo không có API đọc sự kiện theo mốc thời gian cho cả OA (listrecentchat chỉ trả tin cuối của mỗi hội
// thoại, không có mốc); không hỏi bù, webhook và FetchHistory là đường vào.
func (*Channel) Backfill(context.Context, channel.ChannelAccount, channel.Credentials, time.Time) iter.Seq2[webhooks.InboundEvent, error] {
	return func(func(webhooks.InboundEvent, error) bool) {}
}
