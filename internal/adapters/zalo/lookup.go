package zalo

import (
	"context"

	"elimaz.com.vn/crm/internal/modules/channel"
)

// Lookup luôn trả unknown, không gọi Zalo: Zalo không có API tra một tin theo mã của CRM; tin "không rõ" được đối chiếu bằng sự kiện oa_send_* báo lại
// (conversation ghép theo mã tin).
func (*Channel) Lookup(context.Context, channel.ChannelAccount, channel.Credentials, channel.LookupQuery) (channel.LookupResult, error) {
	return channel.LookupResult{Status: channel.OutcomeUnknown}, nil
}
