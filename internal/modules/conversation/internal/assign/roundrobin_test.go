package assign_test

import (
	"fmt"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/conversation/convtest"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/assign"
)

func TestNextInRotation(t *testing.T) {
	t.Parallel()
	u1, u2, u3 := uuid.New(), uuid.New(), uuid.New()
	users := []uuid.UUID{u1, u2, u3}
	all := func(uuid.UUID) bool { return true }
	not2 := func(u uuid.UUID) bool { return u != u2 }
	gone := uuid.New()
	for _, c := range []struct {
		name  string
		users []uuid.UUID
		last  *uuid.UUID
		ok    func(uuid.UUID) bool
		want  uuid.UUID
		found bool
	}{
		{"chưa ai", users, nil, all, u1, true},
		{"sau u1", users, &u1, all, u2, true},
		{"sau u3 vòng lại", users, &u3, all, u1, true},
		{"bỏ qua u2", users, &u1, not2, u3, true},
		{"người cuối không còn trong danh sách", users, &gone, all, u1, true},
		{"không ai đủ quyền", users, nil, func(uuid.UUID) bool { return false }, uuid.Nil, false},
		{"danh sách rỗng", nil, nil, all, uuid.Nil, false},
	} {
		got, found := assign.NextInRotation(c.users, c.last, c.ok)
		if got != c.want || found != c.found {
			t.Errorf("%s: %v %v, muốn %v %v", c.name, got, found, c.want, c.found)
		}
	}
}

// Xoay vòng [u1, u2, u3]: 6 hội thoại mới → u1, u2, u3, u1, u2, u3; khóa u2 → bỏ qua; hội thoại đã có người phụ trách
// → không đổi; tắt → không giao; chưa có dòng cài đặt → không giao.
func TestRoundRobin(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	u := []uuid.UUID{
		convtest.Staff(t, e.s, e.tenant, e.page, "u1@elimaz.test", "conversation.read"),
		convtest.Staff(t, e.s, e.tenant, e.page, "u2@elimaz.test", "conversation.read"),
		convtest.Staff(t, e.s, e.tenant, e.page, "u3@elimaz.test", "conversation.read"),
	}
	hook := assign.RoundRobin{}
	n := 0
	run := func() (uuid.UUID, bool) {
		n++
		c := convtest.Conversation(t, e.s, e.tenant, e.page, fmt.Sprintf("rr-%d", n))
		if err := e.tx(func(tx pgx.Tx) error { return hook.OnNewConversation(t.Context(), tx, c) }); err != nil {
			t.Fatal(err)
		}
		var to *uuid.UUID
		e.s.Exec(t, e.tenant, func(tx pgx.Tx) error {
			return tx.QueryRow(t.Context(), `SELECT assignee_id FROM conversation.conversations WHERE id = $1`, c).Scan(&to)
		})
		if to == nil {
			return uuid.Nil, false
		}
		return *to, true
	}
	if _, got := run(); got {
		t.Fatal("chưa có dòng cài đặt mà vẫn giao")
	}
	settings := func(enabled bool) {
		e.s.Exec(t, e.tenant, func(tx pgx.Tx) error {
			_, err := tx.Exec(t.Context(), `INSERT INTO conversation.page_settings (tenant_id, channel_account_id,
				round_robin_enabled, round_robin_user_ids) VALUES ($1, $2, $3, $4)
				ON CONFLICT (tenant_id, channel_account_id) DO UPDATE SET round_robin_enabled = EXCLUDED.round_robin_enabled`,
				e.tenant, e.page, enabled, u)
			return err //nolint:wrapcheck // test
		})
	}
	settings(true)
	for i, want := range []uuid.UUID{u[0], u[1], u[2], u[0], u[1], u[2]} {
		if got, _ := run(); got != want {
			t.Fatalf("hội thoại %d: %v, muốn %v", i+1, got, want)
		}
	}
	e.s.SetStatus(t, e.tenant, u[1], "locked")
	for i, want := range []uuid.UUID{u[0], u[2]} {
		if got, _ := run(); got != want {
			t.Fatalf("sau khi khóa u2, hội thoại %d: %v, muốn %v", i+1, got, want)
		}
	}
	if n := e.s.CountIn(t, e.tenant, `SELECT count(*) FROM conversation.conversation_assignments
		WHERE reason = 'round_robin' AND actor_id IS NULL`); n != 8 {
		t.Fatalf("dòng lịch sử xoay vòng = %d", n)
	}
	// Hội thoại đã có người phụ trách (gọi lại hook, ví dụ tin thứ hai) → không đổi.
	c := convtest.Conversation(t, e.s, e.tenant, e.page, "rr-assigned")
	a := e.ids[an]
	if err := e.assign(manager, c, &a, 1); err != nil {
		t.Fatal(err)
	}
	if err := e.tx(func(tx pgx.Tx) error { return hook.OnNewConversation(t.Context(), tx, c) }); err != nil {
		t.Fatal(err)
	}
	if n := e.s.CountIn(t, e.tenant, `SELECT count(*) FROM conversation.conversations WHERE id = $1 AND assignee_id = $2`,
		c, a); n != 1 {
		t.Fatal("hook đổi người phụ trách của hội thoại đã có")
	}
	settings(false)
	if _, got := run(); got {
		t.Fatal("tắt xoay vòng mà vẫn giao")
	}
}

// Chỉ chia cho người đang mở CRM: không ai mở → không giao; u2 có phiên vừa dùng → cả hai hội thoại về u2; phiên cũ quá 10
// phút, đã thu hồi, hết hạn không tính là đang mở.
func TestRoundRobin_OnlineOnly(t *testing.T) {
	t.Parallel()
	e, u := newRotation(t, true)
	session := func(user uuid.UUID, seen, ttl time.Duration, revoked bool) {
		e.s.ExecSQL(t, e.tenant, `INSERT INTO identity.user_sessions (tenant_id, user_id, token_hash, created_at, last_seen_at,
			expires_at, revoked_at, revoke_reason) VALUES (current_setting('app.tenant_id')::uuid, $1,
			sha256(uuidv7()::text::bytea), now() - interval '1 day', now() - make_interval(secs => $2::float8),
			now() + make_interval(secs => $3::float8), CASE WHEN $4::boolean THEN now() END,
			CASE WHEN $4::boolean THEN 'logout' END)`, user, seen.Seconds(), ttl.Seconds(), revoked)
	}
	session(u[0], 11*time.Minute, time.Hour, false)
	session(u[0], time.Minute, time.Hour, true)
	session(u[2], time.Minute, -time.Second, false)
	if to := e.rotate(convtest.Conversation(t, e.s, e.tenant, e.page, "on-1")); to != nil {
		t.Fatalf("không ai đang mở CRM mà giao cho %v", *to)
	}
	session(u[1], 9*time.Minute, time.Hour, false)
	for _, thread := range []string{"on-2", "on-3"} {
		if to := e.rotate(convtest.Conversation(t, e.s, e.tenant, e.page, thread)); to == nil || *to != u[1] {
			t.Fatalf("%s: giao %v, muốn %v", thread, to, u[1])
		}
	}
}

// Khách cũ có hội thoại mới → về người đang phụ trách hội thoại khác của khách, kể cả khi người đó không mở CRM, và không
// tính một lượt xoay. Người đó đã khóa hay không còn trong danh sách nhận → xoay vòng như khách mới.
func TestRoundRobin_ReturningCustomer(t *testing.T) {
	t.Parallel()
	e, u := newRotation(t, false)
	old := convtest.Conversation(t, e.s, e.tenant, e.page, "cu-1")
	var cust uuid.UUID
	e.s.Exec(t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `UPDATE conversation.conversations SET assignee_id = $2 WHERE id = $1
			RETURNING customer_id`, old, u[2]).Scan(&cust)
	})
	again := func(thread string) *uuid.UUID { return e.rotate(e.s.Conversation(t, e.tenant, e.page, cust, thread)) }
	e.s.ExecSQL(t, e.tenant, `UPDATE conversation.page_settings SET round_robin_online_only = true`)
	if to := again("cu-2"); to == nil || *to != u[2] {
		t.Fatalf("khách cũ: giao %v, muốn %v", to, u[2])
	}
	e.s.ExecSQL(t, e.tenant, `UPDATE conversation.page_settings SET round_robin_online_only = false`)
	if to := e.rotate(convtest.Conversation(t, e.s, e.tenant, e.page, "moi-1")); to == nil || *to != u[0] {
		t.Fatalf("khách mới sau khách cũ: giao %v, muốn %v (khách cũ không tính lượt)", to, u[0])
	}
	e.s.SetStatus(t, e.tenant, u[2], "locked")
	if to := again("cu-3"); to == nil || *to != u[1] {
		t.Fatalf("người cũ đã khóa: giao %v, muốn %v", to, u[1])
	}
	e.s.ExecSQL(t, e.tenant, `UPDATE conversation.conversations SET assignee_id = $1 WHERE customer_id = $2`, e.ids[an], cust)
	if to := again("cu-4"); to == nil || *to != u[0] {
		t.Fatalf("người cũ ngoài danh sách nhận: giao %v, muốn %v", to, u[0])
	}
}

// newRotation: env có ba người đọc được Page, xoay vòng bật cho cả ba; online: chỉ chia cho người đang mở CRM.
func newRotation(t *testing.T, online bool) (*env, []uuid.UUID) {
	t.Helper()
	e := newEnv(t)
	u := make([]uuid.UUID, 0, 3)
	for _, n := range []string{"x1", "x2", "x3"} {
		u = append(u, convtest.Staff(t, e.s, e.tenant, e.page, n+"@elimaz.test", "conversation.read"))
	}
	e.s.ExecSQL(t, e.tenant, `INSERT INTO conversation.page_settings (tenant_id, channel_account_id, round_robin_enabled,
		round_robin_user_ids, round_robin_online_only) VALUES (current_setting('app.tenant_id')::uuid, $1, true, $2, $3)`,
		e.page, u, online)
	return e, u
}

// rotate gọi hook cho hội thoại c và trả người phụ trách sau đó.
func (e *env) rotate(c uuid.UUID) (to *uuid.UUID) {
	e.t.Helper()
	if err := e.tx(func(tx pgx.Tx) error { return assign.RoundRobin{}.OnNewConversation(e.t.Context(), tx, c) }); err != nil {
		e.t.Fatal(err)
	}
	e.s.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(e.t.Context(), `SELECT assignee_id FROM conversation.conversations WHERE id = $1`, c).Scan(&to)
	})
	return to
}
