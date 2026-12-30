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
// trong bảng, giữ từ bản trước). Đã thấy page thật: số thuần = Facebook, "tt_" = TikTok (15/12/2026), "zl_" = Zalo OA
// (30/12/2026). shortcut: tiền tố khác chưa thấy page thật, kiểm lại khi nối page của nền tảng đó (ADR-55).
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

// ZaloUser trả mã OA và mã khách của OA cho người nhắn userID của tài khoản Zalo OA, để khách tới qua Pancake và qua
// đường nối thẳng là một hồ sơ. Pancake thêm tiền tố: page "zl_<OA>", người nhắn là cả mã hội thoại "zl_<OA>_<khách>"
// (đọc thật 30/12/2026). Nền tảng khác → ok = false.
func ZaloUser(channelKey, externalID, userID string) (oa, uid string, ok bool) {
	if PlatformOf(channelKey, externalID) != PlatformZalo {
		return "", "", false
	}
	uid = strings.TrimPrefix(userID, externalID+"_")
	return strings.TrimPrefix(externalID, "zl_"), strings.TrimPrefix(uid, "zl_"), true
}
