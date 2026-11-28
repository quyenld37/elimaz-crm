package automation_test

import (
	"strconv"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/modules/conversation/internal/automation"
	"elimaz.com.vn/crm/internal/platform/webhooks"
)

// setLiveSince đặt live_since của Page (nil: NULL, chưa qua mở gửi).
func (e *env) setLiveSince(at *time.Time) {
	e.t.Helper()
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(e.t.Context(), `UPDATE channel.channel_accounts SET live_since = $1`, at)
		return err //nolint:wrapcheck // test
	})
}

// Cổng live_since (Task 267, Q16): sự kiện xảy ra trước live_since → skipped_before_live, 0 lệnh, kể cả khi được hỏi
// bù sau khi mở gửi; sự kiện sau live_since → đúng 1 lệnh dù giao hai lần; Page chưa có live_since (mở gửi từ trước
// M7) → không chặn.
func TestGate_SkippedBeforeLive(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	e.setRule(true, automation.HideAll)
	now := time.Now().UTC()
	live := now.Add(-2 * time.Minute)
	e.setLiveSince(&live)

	before := e.comment(postA, userA, "chốt đơn nha", live.Add(-time.Minute))
	e.enqueue(before, webhooks.ViaBackfill) // hỏi bù, xử lý sau khi mở gửi
	e.drain()
	if out, rows, jobs := e.run(before.CommentID); out != string(automation.OutcomeSkippedBeforeLive) || rows != 1 || jobs != 0 {
		t.Fatalf("trước live_since: %q, %d lượt, %d lệnh", out, rows, jobs)
	}
	if n := e.hideCalls(before.CommentID); n != 0 {
		t.Fatalf("trước live_since: %d lời gọi Meta", n)
	}
	e.enqueue(before, webhooks.ViaCommentPoll) // xử lý lại: vẫn một dòng lượt, không chạy lại
	e.drain()
	if out, rows, jobs := e.run(before.CommentID); out != string(automation.OutcomeSkippedBeforeLive) || rows != 1 || jobs != 0 {
		t.Fatalf("xử lý lại: %q, %d lượt, %d lệnh", out, rows, jobs)
	}

	after := e.comment(postA, userA, "ib giá", live.Add(time.Minute))
	e.deliver(after)
	e.deliver(after) // cùng sự kiện giao hai lần
	if out, rows, jobs := e.run(after.CommentID); out != string(automation.OutcomeDone) || rows != 1 || jobs != 1 {
		t.Fatalf("sau live_since: %q, %d lượt, %d lệnh", out, rows, jobs)
	}

	e.setLiveSince(nil)
	old := e.comment(postA, userA, "ib giá nữa", now.Add(-5*time.Minute))
	e.deliver(old)
	if out, _, jobs := e.run(old.CommentID); out != string(automation.OutcomeDone) || jobs != 1 {
		t.Fatalf("live_since NULL: %q, %d lệnh", out, jobs)
	}
}

// Quy luật (Task 267): chuỗi ngẫu nhiên comment có thời điểm trước/sau live_since, giao 1–3 lần qua các đường, Page
// đổi giữa read_only và enabled có live_since → mỗi comment tối đa 1 lệnh; comment xảy ra trước live_since không bao
// giờ có lệnh hay lời gọi Meta (kể cả khi tới sau khi Page đã mở gửi).
func TestProperty_NoAutomationBeforeLive(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	e.setRule(true, automation.HideAll)
	rapid.Check(t, func(rt *rapid.T) {
		now := time.Now().UTC()
		live := now.Add(-3 * time.Minute)
		type ev struct {
			id     string
			before bool
		}
		var evs []ev
		n := rapid.IntRange(1, 3).Draw(rt, "comment")
		for i := range n {
			off := time.Duration(rapid.IntRange(30, 360).Draw(rt, "cách"+strconv.Itoa(i))) * time.Second
			p := e.comment(postA, userA, "ib giá", now.Add(-off))
			evs = append(evs, ev{id: p.CommentID, before: now.Add(-off).Before(live)})
			// Page đang chỉ xem lúc comment tới lần đầu (giao hụt), rồi mở gửi.
			if rapid.Bool().Draw(rt, "giao khi chỉ xem"+strconv.Itoa(i)) {
				e.setSendMode("read_only")
				e.setLiveSince(nil)
				e.enqueue(p, webhooks.ViaWebhook)
				e.drain()
			}
			e.setSendMode("enabled")
			e.setLiveSince(&live)
			for k := range rapid.IntRange(1, 3).Draw(rt, "lần"+strconv.Itoa(i)) {
				e.enqueue(p, rapid.SampledFrom(propVias).Draw(rt, "đường"+strconv.Itoa(i)+"."+strconv.Itoa(k)))
			}
		}
		e.drain()
		for _, x := range evs {
			out, rows, jobs := e.run(x.id)
			calls := e.hideCalls(x.id)
			if rows > 1 || jobs > 1 || calls > 1 {
				rt.Fatalf("comment %s: %d lượt, %d lệnh, %d lời gọi Meta", x.id, rows, jobs, calls)
			}
			if x.before && (jobs != 0 || calls != 0 || out == string(automation.OutcomeDone)) {
				rt.Fatalf("comment %s trước live_since mà lượt %q, %d lệnh, %d lời gọi", x.id, out, jobs, calls)
			}
		}
	})
}

// Tin chào (Task 267, T2): khách nhắn lần đầu khi Page chỉ xem rồi nhắn tiếp sau khi mở gửi → 0 tin chào (tin đầu đã
// có trong hội thoại); tin đầu tới trễ (hỏi bù) sau khi mở gửi nhưng xảy ra trước live_since → skipped_before_live, 0
// lệnh; khách nhắn lần đầu sau live_since → đúng 1 lệnh chào.
func TestGate_GreetingBeforeLive(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	now := time.Now().UTC()
	live := now.Add(-2 * time.Minute)
	e.setSendMode("read_only")
	e.setLiveSince(nil)
	const early, late, fresh = "7000000000000401", "7000000000000402", "7000000000000403"
	e.receive(inboxMessage(early, "m-early-1", "chào shop", now.Add(-10*time.Minute))) // T2: chỉ xem, tin đầu
	// Mở gửi: Page enabled, live_since, quy tắc chào bật.
	e.setSendMode("enabled")
	e.setLiveSince(&live)
	e.setGreeting(true)
	e.receive(inboxMessage(early, "m-early-2", "ib giá", now.Add(-time.Minute))) // nhắn tiếp sau khi mở gửi
	if out, rows, jobs := e.greetRun(e.convOf(early)); jobs != 0 || out == string(automation.OutcomeEnqueued) || rows > 1 {
		t.Fatalf("khách nhắn tiếp: lượt %q (%d), %d lệnh chào", out, rows, jobs)
	}
	// Tin đầu tới trễ: xảy ra trước live_since.
	e.receive(inboxMessage(late, "m-late-1", "alo", live.Add(-30*time.Second)))
	if out, _, jobs := e.greetRun(e.convOf(late)); out != string(automation.OutcomeSkippedBeforeLive) || jobs != 0 {
		t.Fatalf("tin đầu trước live_since: lượt %q, %d lệnh", out, jobs)
	}
	e.receive(inboxMessage(fresh, "m-fresh-1", "alo shop", now.Add(-10*time.Second)))
	if out, rows, jobs := e.greetRun(e.convOf(fresh)); out != string(automation.OutcomeDone) || rows != 1 || jobs != 1 {
		t.Fatalf("khách mới sau live_since: lượt %q (%d), %d lệnh", out, rows, jobs)
	}
}
