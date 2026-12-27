package channel

import "strings"

// Platform là nền tảng gốc của một tài khoản kênh (một page Pancake có thể là Facebook, Zalo, TikTok…).
type Platform string

// Các nền tảng; giá trị đi ra API (ChannelPlatform của openapi.yaml).
const (
	PlatformFacebook     Platform = "facebook"
	PlatformZalo         Platform = "zalo"
	PlatformZaloPersonal Platform = "zalo_personal"
	PlatformTikTok       Platform = "tiktok"
	PlatformInstagram    Platform = "instagram"
	PlatformShopee       Platform = "shopee"
	PlatformOther        Platform = "other"
)

// pancakePrefixes: tiền tố mã page Pancake → nền tảng, theo bảng ở tài liệu Pancake (đọc lại 27/12/2026; "ig_" không có
// trong bảng, giữ từ bản trước). Đã thấy page thật: số thuần = Facebook, "tt_" = TikTok (15/12/2026). shortcut: tiền tố
// khác chưa thấy page thật, kiểm lại khi nối page của nền tảng đó (Zalo OA chờ gói Pancake, ADR-55).
var pancakePrefixes = []struct { //nolint:gochecknoglobals // bảng hằng, không đổi
	prefix   string
	platform Platform
}{
	{"zl_", PlatformZalo},
	{"pzl_", PlatformZaloPersonal},
	{"tt_", PlatformTikTok},
	{"ttm_", PlatformTikTok},
	{"tts_", PlatformTikTok},
	{"igo_", PlatformInstagram},
	{"ig_", PlatformInstagram},
	{"spo_", PlatformShopee},
}

// PlatformOf trả nền tảng của tài khoản kênh channelKey (khóa adapter) có mã page externalID. Đây là chỗ duy nhất biết
// tiền tố mã page.
func PlatformOf(channelKey, externalID string) Platform {
	switch channelKey {
	case "facebook":
		return PlatformFacebook
	case "zalo":
		return PlatformZalo
	case "pancake":
	default:
		return PlatformOther
	}
	if externalID != "" && strings.Trim(externalID, "0123456789") == "" {
		return PlatformFacebook
	}
	for _, p := range pancakePrefixes {
		if strings.HasPrefix(externalID, p.prefix) {
			return p.platform
		}
	}
	return PlatformOther
}
