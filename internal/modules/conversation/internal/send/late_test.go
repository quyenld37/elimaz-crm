package send_test

import (
	"testing"
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/send"
)

// lateVideo gửi một tệp mà kênh chưa trả lời: lệnh in_doubt, tin checking.
func (e *env) lateVideo() send.Message {
	e.t.Helper()
	e.chat.SetSendBehavior("late")
	_, m := e.mustSendMedia()
	e.drain()
	if got := e.message(m.ID); got.Status != "checking" {
		e.t.Fatalf("tin = %+v; muốn checking", got)
	}
	return m
}

// waitStatus chờ tin id sang trạng thái want (kết quả muộn ghi ở luồng riêng).
func (e *env) waitStatus(id uuid.UUID, want string) {
	e.t.Helper()
	for deadline := time.Now().Add(15 * time.Second); ; time.Sleep(20 * time.Millisecond) {
		got := e.message(id)
		if got.Status == want {
			return
		}
		if time.Now().After(deadline) {
			e.t.Fatalf("tin = %+v; muốn %s", got, want)
		}
	}
}

// Kênh trả lời muộn là đã gửi: tin tự sang sent kèm mã ngoài, gộp bản sao hỏi bù đọc về trước đó (một dòng), báo màn hình,
// lệnh xong ở lần tra lại; kênh chỉ nhận một lần. Tin nhân viên đã bấm Bỏ cũng thành sent (sự thật thắng).
func TestLate_Sent(t *testing.T) {
	t.Parallel()
	for name, discard := range map[string]bool{"đang chờ": false, "đã bỏ": true} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			e := newEnv(t)
			m := e.lateVideo()
			if discard {
				if _, err := e.discard(m.ID); err != nil {
					t.Fatal(err)
				}
			}
			e.mediaEcho("fakechat-1", "https://content.test/video-1")
			before := e.signals(e.fakeConv)
			e.chat.FinishLate(channel.SendOutcome{Status: channel.OutcomeSent, ExternalID: "fakechat-1"})
			e.checkLateSent(m.ID)
			if e.signals(e.fakeConv) != before+1 {
				t.Error("không báo màn hình đúng một lần")
			}
			if !discard {
				e.resolveDone(1)
			}
			e.drain()
			if n := len(e.chat.Sent()); n != 1 {
				t.Errorf("kênh nhận %d lần, muốn 1", n)
			}
		})
	}
}

// checkLateSent chờ tin id thành sent với mã ngoài fakechat-1, link của bản sao, đúng một dòng tin.
func (e *env) checkLateSent(id uuid.UUID) {
	e.t.Helper()
	e.waitStatus(id, "sent")
	if got := e.message(id); got.ExternalID != "fakechat-1" || got.Origin != "staff" {
		e.t.Fatalf("tin = %+v", got)
	}
	if a := e.mediaOf(id); a.URL != "https://content.test/video-1" {
		e.t.Errorf("link xem lại = %+v", a)
	}
	if n := e.rowsWithMID(e.fakePage, "fakechat-1"); n != 1 {
		e.t.Errorf("%d dòng cùng mã tin, muốn 1", n)
	}
}

// Kênh trả lời muộn là chưa gửi được: tin failed kèm lý do, lệnh đóng, không tự gửi lại. Bị từ chối thì không gửi lại được;
// chưa tới kênh thì gửi lại được mà không cảnh báo trùng.
func TestLate_Failed(t *testing.T) {
	t.Parallel()
	for reason, tc := range map[string]struct {
		out    channel.SendOutcome
		resend bool
	}{
		"media_rejected": {channel.SendOutcome{Status: channel.OutcomeRejected, Reason: channel.DenyMediaRejected}, false},
		"rejected":       {channel.SendOutcome{Status: channel.OutcomeRejected}, false},
		"not_sent":       {channel.SendOutcome{Status: channel.OutcomeNotSent}, true},
		"rate_limited":   {channel.SendOutcome{Status: channel.OutcomeNotSent, RetryAfter: time.Second}, true},
	} {
		t.Run(reason, func(t *testing.T) {
			t.Parallel()
			e := newEnv(t)
			m := e.lateVideo()
			e.chat.FinishLate(tc.out)
			e.waitStatus(m.ID, "failed")
			if got := e.message(m.ID); got.FailReason != reason {
				t.Errorf("lý do = %q", got.FailReason)
			}
			if status, _, _, _ := e.job(m.ID); status != "expired" {
				t.Errorf("lệnh = %s, muốn expired", status)
			}
			e.drain()
			if n := len(e.chat.Sent()); n != 1 {
				t.Errorf("kênh nhận %d lần, muốn 1", n)
			}
			res, err := e.resendAs(e.user, m.ID)
			if (err == nil) != tc.resend || res.MayDuplicate {
				t.Errorf("gửi lại: %+v, %v; muốn được = %v, không cảnh báo trùng", res, err, tc.resend)
			}
		})
	}
}

// Tin có tệp còn chờ kênh thì chưa gửi lại được: quá 60 giây vẫn checking, hết 135 giây mới hiện "không rõ đã gửi".
func TestLate_NoResendWhileWaiting(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	start := time.Now().UTC()
	e.clock.Freeze(start)
	m := e.lateVideo()
	e.clock.Freeze(start.Add(134 * time.Second))
	e.reveal()
	if got := e.message(m.ID); got.Status != "checking" {
		t.Fatalf("+134 s: tin = %+v; muốn checking", got)
	}
	if _, err := e.resendAs(e.user, m.ID); err == nil {
		t.Fatal("gửi lại được khi kênh còn đang gửi")
	}
	e.clock.Freeze(start.Add(136 * time.Second))
	e.reveal()
	if got := e.message(m.ID); got.Status != "in_doubt" {
		t.Fatalf("+136 s: tin = %+v; muốn in_doubt", got)
	}
	e.chat.FinishLate(channel.SendOutcome{Status: channel.OutcomeUnknown})
}
