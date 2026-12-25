package channel_test

import (
	"testing"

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
