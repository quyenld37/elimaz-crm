package zalo

import (
	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/platform/config"
)

// Key là khóa kênh Zalo OA (đường /hooks/zalo, cột channel_accounts.channel, việc inbound.zalo).
const Key = "zalo"

// Adapter trả adapter Zalo để đăng ký vào channel.Registry khi kênh Zalo bật (có ZALO_APP_ID cùng bí mật của vai trò);
// không thì nil thật (NewRegistry bỏ nil).
func Adapter(cfg config.Config) channel.MessagingAdapter { //nolint:ireturn // Registry nhận interface của kênh
	z := cfg.Zalo
	if !z.Enabled {
		return nil
	}
	return New(Options{
		OpenAPIBaseURL: z.OpenAPIBaseURL, OAuthBaseURL: z.OAuthBaseURL, AppID: z.AppID, AppSecret: z.AppSecret,
		OASecretKey: z.OASecretKey, OAuthRedirectURL: z.OAuthRedirectURL,
	})
}
