package zalo_test

import (
	"encoding/base64"
	"encoding/hex"
	"strings"
	"testing"
	"time"

	"elimaz.com.vn/crm/internal/modules/channel"
)

func upper(s string) string { return strings.ToUpper(s) }

func b64(hexs string) string {
	b, _ := hex.DecodeString(hexs)
	return base64.StdEncoding.EncodeToString(b)
}

// Cửa sổ gửi của Zalo: < 48 giờ standard tới mốc 7 ngày, FreeUntil = mốc 48 giờ; 48 giờ–7 ngày standard tới mốc 7
// ngày, không FreeUntil (có tính phí); đúng 7 ngày, chưa từng nhắn → window_closed; chỉ xem, khách chặn, mục đích khác
// tin nhắn → từ chối.
func TestSendPolicy(t *testing.T) {
	t.Parallel()
	ch := newHarness(t).ch
	now := time.Date(2026, 12, 4, 10, 0, 0, 0, time.UTC)
	ago := func(d time.Duration) *time.Time { v := now.Add(-d); return &v }
	msg := func(d time.Duration) channel.ConversationState {
		return channel.ConversationState{Purpose: channel.PurposeMessage, LastCustomerMessageAt: ago(d)}
	}
	const week = 7 * 24 * time.Hour
	for _, c := range []struct {
		name   string
		st     channel.ConversationState
		free   bool
		reason channel.DenyReason
	}{
		{"1 giờ", msg(time.Hour), true, ""},
		{"47h59", msg(48*time.Hour - time.Minute), true, ""},
		{"đúng 48 giờ", msg(48 * time.Hour), false, ""},
		{"6 ngày", msg(6 * 24 * time.Hour), false, ""},
		{"đúng 7 ngày", msg(week), false, channel.DenyWindowClosed},
		{"chưa nhắn", channel.ConversationState{Purpose: channel.PurposeMessage}, false, channel.DenyWindowClosed},
		{"chỉ xem", channel.ConversationState{Purpose: channel.PurposeMessage, ReadOnly: true, LastCustomerMessageAt: ago(time.Hour)}, false, channel.DenyReadOnly},
		{"bị chặn", channel.ConversationState{Purpose: channel.PurposeMessage, BlockedByUser: true, LastCustomerMessageAt: ago(time.Hour)}, false, channel.DenyBlockedByUser},
		{"comment", channel.ConversationState{Purpose: channel.PurposeCommentReply, LastCustomerMessageAt: ago(time.Hour)}, false, channel.DenyNoPermission},
	} {
		p := ch.SendPolicy(c.st, now)
		if c.reason != "" {
			if p.Allowed || p.Reason != c.reason {
				t.Errorf("%s: %+v, mong từ chối %s", c.name, p, c.reason)
			}
			continue
		}
		last := *c.st.LastCustomerMessageAt
		if !p.Allowed || p.Mode != channel.SendStandard || p.Until == nil || !p.Until.Equal(last.Add(week)) {
			t.Errorf("%s: %+v, mong standard tới +7 ngày", c.name, p)
		}
		switch {
		case c.free && (p.FreeUntil == nil || !p.FreeUntil.Equal(last.Add(48*time.Hour))):
			t.Errorf("%s: FreeUntil %v, mong +48 giờ", c.name, p.FreeUntil)
		case !c.free && p.FreeUntil != nil:
			t.Errorf("%s: FreeUntil %v, mong không có (tính phí)", c.name, p.FreeUntil)
		}
	}
}
