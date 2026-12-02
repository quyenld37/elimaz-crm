package query_test

import (
	"testing"
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/conversation"
)

// [Task 651, hộp chat C-hàng hội thoại] Danh sách hội thoại trả hướng tin cuối (in khách, out shop) và cờ tin cuối của
// shop gửi lỗi (failed, expired; in_doubt chưa chắc nên không tính). Tin cuối là tin nhắn/comment/tin riêng mới nhất:
// ghi chú nội bộ và tin hệ thống không tính; tin khách mới hơn tin lỗi thì cờ lỗi tắt; hội thoại chưa có tin: rỗng.
func TestList_LastMessageDirection(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	u := e.user("tin-cuoi@elimaz.test", e.pageA, "conversation.read")
	staff := new(uuid.New())
	base := time.Date(2026, 11, 20, 3, 0, 0, 0, time.UTC)
	cust := e.customer("Khách tin cuối", "")
	mk := func(msgs ...msg) uuid.UUID {
		id := e.conv(conv{page: e.pageA, customer: cust})
		for i, m := range msgs {
			m.conv, m.page, m.at = id, e.pageA, base.Add(time.Duration(i)*time.Minute)
			if m.staff == nil {
				m.ext = "mid-" + uuid.NewString()
			}
			e.msg(m)
		}
		return id
	}
	out := func(status string) msg { return msg{staff: staff, sendStatus: status} }
	onlyIn := mk(msg{})
	shopSent := mk(msg{}, out("sent"))
	failed := mk(msg{}, out("failed"))
	expired := mk(out("expired"))
	inDoubt := mk(out("in_doubt"))
	recovered := mk(out("failed"), msg{})
	empty := e.conv(conv{page: e.pageA, customer: cust})
	noteLast := mk(msg{}, out("sent"))
	e.exec(`INSERT INTO conversation.messages (tenant_id, conversation_id, channel_account_id, direction, kind, origin,
		body, sent_at) VALUES (current_setting('app.tenant_id')::uuid, $1, $2, 'out', 'note', 'staff', 'ghi chú', $3)`,
		noteLast, e.pageA, base.Add(time.Hour))
	rows, _, err := e.list(u, conversation.ListFilter{Limit: 100})
	if err != nil || len(rows) != 8 {
		t.Fatalf("danh sách: %d dòng (lỗi %v), muốn 8", len(rows), err)
	}
	got := map[uuid.UUID]conversation.ListRow{}
	for _, r := range rows {
		got[r.ID] = r
	}
	for _, c := range []struct {
		name   string
		id     uuid.UUID
		dir    string
		failed bool
	}{
		{"chỉ có tin khách", onlyIn, "in", false},
		{"shop gửi xong", shopSent, "out", false},
		{"shop gửi lỗi (failed)", failed, "out", true},
		{"shop quá hạn (expired)", expired, "out", true},
		{"không rõ đã gửi (in_doubt)", inDoubt, "out", false},
		{"lỗi nhưng khách đã nhắn lại", recovered, "in", false},
		{"chưa có tin nào", empty, "", false},
		{"ghi chú nội bộ không tính", noteLast, "out", false},
	} {
		r := got[c.id]
		if r.LastDirection != c.dir || r.LastSendFailed != c.failed {
			t.Errorf("%s: hướng %q, lỗi %v; muốn %q, %v", c.name, r.LastDirection, r.LastSendFailed, c.dir, c.failed)
		}
	}
}
