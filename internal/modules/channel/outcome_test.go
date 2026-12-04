package channel_test

import (
	"testing"
	"time"

	"elimaz.com.vn/crm/internal/modules/channel"
)

// Bảng lớp lỗi → kết quả gửi chung của các adapter (Task 672: tách từ adapter Facebook, giữ nguyên hành vi).
func TestOutcomeOf(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		class  channel.ErrorClass
		status channel.OutcomeStatus
		reason channel.DenyReason
		wait   time.Duration
	}{
		{channel.ErrorPolicy, channel.OutcomeRejected, channel.DenyWindowClosed, 0},
		{channel.ErrorAuth, channel.OutcomeRejected, channel.DenyNoPermission, 0},
		{channel.ErrorPermanent, channel.OutcomeRejected, "", 0},
		{channel.ErrorRateLimited, channel.OutcomeNotSent, "", time.Minute},
		{channel.ErrorNotSentRetry, channel.OutcomeNotSent, "", 0},
		{channel.ErrorUnknown, channel.OutcomeUnknown, "", 0},
	} {
		o := channel.OutcomeOf(c.class, channel.DenyWindowClosed, "câu", time.Minute)
		if o.Status != c.status || o.Reason != c.reason || o.RetryAfter != c.wait || o.Detail != "câu" {
			t.Errorf("%s: %+v", c.class, o)
		}
	}
	until := time.Date(2026, 12, 4, 0, 0, 0, 0, time.UTC)
	if p := channel.Allow(channel.SendStandard, until); !p.Allowed || p.Mode != channel.SendStandard || !p.Until.Equal(until) {
		t.Errorf("Allow: %+v", p)
	}
	if p := channel.Deny(channel.DenyReadOnly); p.Allowed || p.Reason != channel.DenyReadOnly {
		t.Errorf("Deny: %+v", p)
	}
}
