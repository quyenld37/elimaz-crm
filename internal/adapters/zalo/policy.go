package zalo

import (
	"time"

	"elimaz.com.vn/crm/internal/modules/channel"
)

// Cửa sổ gửi tin Tư vấn của Zalo OA (docs.zaloplatforms.com/docs/OA/tin-nhan/tong-quan): trong 48 giờ sau tương tác
// cuối của khách miễn phí, không giới hạn (từ 01/01/2026); 48 giờ–7 ngày gửi được nhưng trừ hạn mức tháng của gói, hết
// hạn mức thì tính phí; quá 7 ngày API không gửi được (chỉ OA Manager).
const (
	freeWindow = 48 * time.Hour
	sendWindow = 7 * 24 * time.Hour
)

// SendPolicy quyết định có gửi được không theo trạng thái hội thoại c lúc now (không gọi mạng). Mốc cửa sổ là mốc hết
// (đúng 48 giờ đã là tính phí, đúng 7 ngày là quá). Chỉ xem, khách chặn → từ chối; chỉ có mục đích tin nhắn (Zalo OA
// không có comment ở CRM); khách chưa từng nhắn → window_closed. Trong 48 giờ → standard tới mốc 48 giờ; 48 giờ–7 ngày
// → standard tới mốc 7 ngày, có tính phí. Mốc hết miễn phí (48 giờ) nằm ở FreeUntil khi còn trong 48 giờ.
func (*Channel) SendPolicy(c channel.ConversationState, now time.Time) channel.SendPolicy {
	switch {
	case c.ReadOnly:
		return channel.Deny(channel.DenyReadOnly)
	case c.BlockedByUser:
		return channel.Deny(channel.DenyBlockedByUser)
	case c.Purpose != channel.PurposeMessage:
		return channel.Deny(channel.DenyNoPermission)
	case c.LastCustomerMessageAt == nil:
		return channel.Deny(channel.DenyWindowClosed)
	}
	last := *c.LastCustomerMessageAt
	switch age := now.Sub(last); {
	case age < freeWindow:
		p := channel.Allow(channel.SendStandard, last.Add(sendWindow))
		free := last.Add(freeWindow)
		p.FreeUntil = &free
		return p
	case age < sendWindow:
		return channel.Allow(channel.SendStandard, last.Add(sendWindow))
	}
	return channel.Deny(channel.DenyWindowClosed)
}
