package channel_test

import (
	"testing"
	"time"

	"elimaz.com.vn/crm/internal/modules/channel"
)

func TestPlatformOf(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		key, id string
		want    channel.Platform
	}{
		{"pancake", "1487628587763358", channel.PlatformFacebook},
		{"pancake", "zl_123", channel.PlatformZalo},
		{"pancake", "pzl_123", channel.PlatformZaloPersonal},
		{"pancake", "tt_6711731671916708866", channel.PlatformTikTok},
		{"pancake", "ttm_1", channel.PlatformTikTok},
		{"pancake", "tts_1", channel.PlatformTikTok},
		{"pancake", "igo_1", channel.PlatformInstagram},
		{"pancake", "ig_1", channel.PlatformInstagram},
		{"pancake", "spo_1", channel.PlatformShopee},
		{"pancake", "abc_1", channel.PlatformOther},
		{"pancake", "", channel.PlatformOther},
		{"facebook", "page-1", channel.PlatformFacebook},
		{"zalo", "579745863508352884", channel.PlatformZalo},
		{"fakechat", "123", channel.PlatformOther},
	} {
		if got := channel.PlatformOf(c.key, c.id); got != c.want {
			t.Errorf("PlatformOf(%q, %q) = %q, muốn %q", c.key, c.id, got, c.want)
		}
	}
}

// Cửa sổ gửi: Zalo OA 48 giờ, nền tảng khác 24 giờ.
func TestMessageWindow(t *testing.T) {
	t.Parallel()
	for p, want := range map[channel.Platform]time.Duration{
		channel.PlatformZalo: 48 * time.Hour, channel.PlatformFacebook: 24 * time.Hour, channel.PlatformOther: 24 * time.Hour,
	} {
		if got := channel.MessageWindow(p); got != want {
			t.Errorf("MessageWindow(%s) = %v, muốn %v", p, got, want)
		}
	}
}

// Khách Zalo OA qua Pancake và qua đường nối thẳng cho cùng mã OA, mã khách.
func TestZaloUser(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name, key, page, user, oa, uid string
		ok                             bool
	}{
		{"nối thẳng", "zalo", "111", "222", "111", "222", true},
		{"Pancake, cả mã hội thoại", "pancake", "zl_111", "zl_111_222", "111", "222", true},
		{"Pancake, mã khách", "pancake", "zl_111", "zl_222", "111", "222", true},
		{"Facebook qua Pancake", "pancake", "111", "222", "", "", false},
		{"Zalo cá nhân", "pancake", "pzl_111", "pzl_111_222", "", "", false},
		{"Facebook nối thẳng", "facebook", "111", "222", "", "", false},
	} {
		oa, uid, ok := channel.ZaloUser(c.key, c.page, c.user)
		if oa != c.oa || uid != c.uid || ok != c.ok {
			t.Errorf("%s: %q %q %v, muốn %q %q %v", c.name, oa, uid, ok, c.oa, c.uid, c.ok)
		}
	}
}
