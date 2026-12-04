package zalo

import (
	"context"
	"net/http"

	"elimaz.com.vn/crm/internal/modules/channel"
)

// HealthCheck kiểm tài khoản OA bằng v2.0/oa/getoa: token còn hiệu lực → TokenValid. Quyền (chọn trong trang app Zalo)
// và webhook (đặt trong trang app, không có API đăng ký) không đọc được qua API: PermissionsOK, WebhookSubscribed theo
// token. Token hỏng (lớp auth) → mọi mục sai, lỗi nil; lỗi khác (mạng, Zalo tạm lỗi) → lỗi để bên gọi thử lại.
func (c *Channel) HealthCheck(ctx context.Context, _ channel.ChannelAccount, cred channel.Credentials) (channel.Health, error) {
	if cred.AccessToken == "" {
		return channel.Health{}, nil
	}
	var oa struct {
		OAID string `json:"oa_id"`
	}
	if err := c.client.Do(ctx, http.MethodGet, "v2.0/oa/getoa", cred.AccessToken, nil, nil, &oa); err != nil {
		if Classify(err) == channel.ErrorAuth {
			return channel.Health{}, nil
		}
		return channel.Health{}, err
	}
	return channel.Health{TokenValid: true, PermissionsOK: true, WebhookSubscribed: true}, nil
}
