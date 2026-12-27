package send_test

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/adapters/pancake"
	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/send"
	"elimaz.com.vn/crm/internal/modules/identity"
)

const pancakePageExt = "100000000000158"

// pancakeServer ghi thân các lần gửi tin; drop: nhận xong rồi không trả lời (bên gọi hết giờ).
type pancakeServer struct {
	mu     sync.Mutex
	bodies []map[string]string
	drop   bool
}

func (s *pancakeServer) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	raw, _ := io.ReadAll(r.Body)
	var b map[string]string
	_ = json.Unmarshal(raw, &b)
	s.mu.Lock()
	s.bodies = append(s.bodies, b)
	drop := s.drop
	s.mu.Unlock()
	if drop {
		panic(http.ErrAbortHandler)
	}
	_, _ = w.Write([]byte(`{"success":true,"id":"m_rieng"}`))
}

func (s *pancakeServer) sent() []map[string]string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.bodies)
}

// newPancakeEnv là newEnv mà e.fbPage là page Facebook nối qua Pancake (đã bật gửi thật, có token).
func newPancakeEnv(t *testing.T) (*env, *pancakeServer) {
	t.Helper()
	e, s := newEnv(t), &pancakeServer{}
	srv := httptest.NewServer(s)
	t.Cleanup(srv.Close)
	reg, err := channel.NewRegistry(pancake.New(pancake.Options{BaseURL: srv.URL, HTTP: srv.Client()}), e.chat)
	if err != nil {
		t.Fatal(err)
	}
	e.d.Registry = reg
	e.fbPage = e.staff.ChannelAccount(t, e.tenant, pancake.Key, pancakePageExt, "Shop thử")
	e.exec(`UPDATE channel.channel_accounts SET send_mode = 'enabled' WHERE id = $1`, e.fbPage)
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		return channel.StoreCredentials(t.Context(), tx, e.d.Keys, e.fbPage, "pancake-token-158", "page_user")
	})
	e.user.Grants = append(e.user.Grants, identity.Grant{
		Permission: "conversation.reply", Scope: identity.Scope{Type: identity.ScopePage, ID: e.fbPage.String()},
	})
	e.worker = e.newWorker(true)
	return e, s
}

// Hai lần bấm cùng lúc rồi thêm một lần sau khi đã gửi: Pancake nhận đúng một lần, đủ bài, comment, người comment lấy
// từ khóa luồng; tin nằm trong hộp thư của người comment.
func TestPrivateReply_Pancake_OnlyOnce(t *testing.T) {
	t.Parallel()
	e, s := newPancakeEnv(t)
	th := e.commentThread(pancakePageExt+"_9|9_1", commenterID, time.Now().Add(-time.Hour))
	if st := e.privateState(th); st.State != send.PrivateReplyAvailable {
		t.Fatalf("trước khi nhắn: %+v", st)
	}
	var wg sync.WaitGroup
	errs := make([]error, 2)
	for i := range errs {
		wg.Go(func() { _, errs[i] = e.private(th, textPrivate) })
	}
	wg.Wait()
	if (errs[0] == nil) == (errs[1] == nil) || !errors.Is(errors.Join(errs...), send.ErrPrivateReplyUsed) {
		t.Fatalf("hai lần cùng lúc = %v; muốn một được, một private_reply_used", errs)
	}
	e.drain()
	if _, err := e.private(th, textPrivate); !errors.Is(err, send.ErrPrivateReplyUsed) {
		t.Fatalf("lần sau khi đã gửi: %v", err)
	}
	got := s.sent()
	if len(got) != 1 {
		t.Fatalf("Pancake nhận %d lần, muốn 1", len(got))
	}
	for k, want := range map[string]string{
		"action": "private_replies", "post_id": postExt, "message_id": "9_1", "from_id": commenterID, "message": textPrivate,
	} {
		if got[0][k] != want {
			t.Errorf("%s = %q, muốn %q", k, got[0][k], want)
		}
	}
	st := e.privateState(th)
	if st.State != send.PrivateReplyUsed || st.MessageID == nil {
		t.Fatalf("sau khi gửi: %+v", st)
	}
	if r := e.row(*st.MessageID); r.Status != "sent" || r.ExternalID != "m_rieng" || e.inboxOf(th.customer)[r.Conv] != commenterID {
		t.Fatalf("tin riêng = %+v", r)
	}
}

// Mất mạng sau khi Pancake đã nhận: không rõ, không tự gửi lại, lượt nhắn riêng vẫn tính là đã dùng.
func TestPrivateReply_Pancake_Unknown(t *testing.T) {
	t.Parallel()
	e, s := newPancakeEnv(t)
	s.drop = true
	th := e.commentThread(pancakePageExt+"_9|9_2", commenterID, time.Now().Add(-time.Hour))
	m, err := e.private(th, textPrivate)
	if err != nil {
		t.Fatal(err)
	}
	e.drain()
	e.drain()
	if n := len(s.sent()); n != 1 {
		t.Fatalf("Pancake nhận %d lần, muốn 1", n)
	}
	if r := e.row(m.ID); r.Status == "sent" || r.Status == "failed" {
		t.Fatalf("tin riêng = %+v, muốn đang chờ rõ kết quả", r)
	}
	if _, err := e.private(th, textPrivate); !errors.Is(err, send.ErrPrivateReplyUsed) {
		t.Fatalf("nhắn lại khi chưa rõ: %v", err)
	}
}

// Page chỉ xem: không ghi tin, không gọi Pancake.
func TestPrivateReply_ReadOnlyPage(t *testing.T) {
	t.Parallel()
	e, s := newPancakeEnv(t)
	e.exec(`UPDATE channel.channel_accounts SET send_mode = 'read_only' WHERE id = $1`, e.fbPage)
	th := e.commentThread(pancakePageExt+"_9|9_3", commenterID, time.Now().Add(-time.Hour))
	if _, err := e.private(th, textPrivate); !errors.Is(err, send.ErrReadOnly) {
		t.Fatalf("page chỉ xem: %v", err)
	}
	e.drain()
	if n := len(s.sent()); n != 0 {
		t.Fatalf("Pancake nhận %d lần, muốn 0", n)
	}
}

// Tin riêng tự động mất mạng sau khi Pancake đã nhận (bỏ, auto_unknown): khách có thể đã nhận nên nhân viên không nhắn
// riêng lần hai được; tin tự động quá hạn chưa gửi (auto_dropped) thì vẫn nhắn được.
func TestPrivateReply_AfterAutoUnknown(t *testing.T) {
	t.Parallel()
	e, s := newPancakeEnv(t)
	for reason, want := range map[string]error{"auto_unknown": send.ErrPrivateReplyUsed, "auto_dropped": nil} {
		th := e.commentThread(pancakePageExt+"_9|"+reason, commenterID+reason, time.Now().Add(-time.Hour))
		e.exec(`INSERT INTO conversation.messages (tenant_id, conversation_id, channel_account_id, direction, kind, origin,
			parent_external_id, body, send_status, fail_reason, sent_at)
			VALUES (current_setting('app.tenant_id')::uuid, $1, $2, 'out', 'private_reply', 'automation', $3, 'Dạ còn ạ',
			'discarded', $4, now())`, e.fbConv, e.fbPage, th.commentExt, reason)
		if _, err := e.private(th, textPrivate); !errors.Is(err, want) {
			t.Errorf("%s: %v, muốn %v", reason, err, want)
		}
	}
	if n := len(s.sent()); n != 0 {
		t.Errorf("Pancake nhận %d lần trước khi chạy lệnh, muốn 0", n)
	}
}
