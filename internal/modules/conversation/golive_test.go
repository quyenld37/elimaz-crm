package conversation_test

import (
	"encoding/json"
	"errors"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/conversation"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/realtime/realtimetest"
)

const (
	kindReply    = "auto_reply_comment"
	kindGreeting = "greeting"
	kindFollowUp = "follow_up"
)

// replyCfg, greetingCfg là cấu hình hợp lệ của hai quy tắc dùng trong các test mở gửi.
func replyCfg() json.RawMessage {
	return json.RawMessage(`{"kind":"auto_reply_comment","replies":["Dạ shop inbox chị rồi ạ"],"postIds":[],"exceptPostIds":[],"includeLive":false,"perUserPerPostHours":24}`)
}

func greetingCfg() json.RawMessage {
	return json.RawMessage(`{"kind":"greeting","text":"Dạ shop chào mình ạ","quickReplies":[]}`)
}

// goLiveEnv: chatEnv cùng người có channel.golive và conversation.settings trên Page A; hai quy tắc auto_reply_comment,
// greeting của Page A đã cấu hình, đang tắt (Page chỉ xem); follow_up chưa cấu hình.
type goLiveEnv struct {
	*chatEnv
	golive identity.AuthUser
	w      conversation.Writer
	bus    *realtimetest.RecordingBus
}

func newGoLiveEnv(t *testing.T) *goLiveEnv {
	t.Helper()
	e := &goLiveEnv{chatEnv: newChatEnv(t), bus: &realtimetest.RecordingBus{}}
	e.golive = e.user("golive@elimaz.test", e.pageA.String(), "channel.golive", "conversation.settings", "conversation.read")
	e.w = conversation.Writer{Realtime: e.bus, RequestID: "req-golive"}
	e.configure(kindReply, replyCfg())
	e.configure(kindGreeting, greetingCfg())
	return e
}

// configure lưu quy tắc kind của Page A ở trạng thái tắt (lần lưu đầu, version 0).
func (e *goLiveEnv) configure(kind string, cfg json.RawMessage) {
	e.t.Helper()
	e.mustTx(func(tx pgx.Tx) error {
		_, err := e.w.UpdateAutomationRule(e.t.Context(), tx, e.golive, e.pageA, kind, false, cfg, 0)
		return err //nolint:wrapcheck // test
	})
}

func (e *goLiveEnv) goLive(actor identity.AuthUser, kinds []string, oldOff bool, now time.Time) (conversation.GoLiveResult, error) {
	var r conversation.GoLiveResult
	err := e.tx(func(tx pgx.Tx) (err error) {
		r, err = e.w.GoLivePage(e.t.Context(), tx, e.pageA, kinds, oldOff, actor, now)
		return err //nolint:wrapcheck // test
	})
	return r, err
}

func (e *goLiveEnv) back(actor identity.AuthUser, now time.Time) error {
	return e.tx(func(tx pgx.Tx) error {
		_, err := e.w.BackToReadOnly(e.t.Context(), tx, e.pageA, "mở nhầm giờ", actor, now)
		return err //nolint:wrapcheck // test
	})
}

func (e *goLiveEnv) page() channel.ChannelAccount {
	e.t.Helper()
	var a channel.ChannelAccount
	e.mustTx(func(tx pgx.Tx) (err error) {
		a, err = channel.Account(e.t.Context(), tx, e.pageA)
		return err //nolint:wrapcheck // test
	})
	return a
}

// enabledKinds là các loại quy tắc đang bật của Page A.
func (e *goLiveEnv) enabledKinds() []string {
	e.t.Helper()
	var out []string
	e.mustTx(func(tx pgx.Tx) error {
		rules, err := conversation.ListAutomationRules(e.t.Context(), tx, e.golive, e.pageA)
		for _, r := range rules {
			if r.Enabled {
				out = append(out, r.Kind)
			}
		}
		return err //nolint:wrapcheck // test
	})
	slices.Sort(out)
	return out
}

// Bật quy tắc trên Page chỉ xem → ErrPageReadOnly, quy tắc vẫn tắt; tắt trên Page chỉ xem vẫn được.
func TestUpdateAutomationRule_PageReadOnly(t *testing.T) {
	t.Parallel()
	e := newGoLiveEnv(t)
	err := e.tx(func(tx pgx.Tx) error {
		_, err := e.w.UpdateAutomationRule(t.Context(), tx, e.golive, e.pageA, kindReply, true, replyCfg(), 1)
		return err //nolint:wrapcheck // test
	})
	if !errors.Is(err, conversation.ErrPageReadOnly) {
		t.Fatalf("bật trên Page chỉ xem: %v", err)
	}
	if got := e.enabledKinds(); len(got) != 0 {
		t.Fatalf("quy tắc bật = %v", got)
	}
	if err := e.tx(func(tx pgx.Tx) error {
		_, err := e.w.UpdateAutomationRule(t.Context(), tx, e.golive, e.pageA, kindReply, false, replyCfg(), 1)
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatalf("tắt trên Page chỉ xem: %v", err)
	}
}

// Mở gửi: oldToolAutomationsOff = false → ErrOldToolNotConfirmed, không gì đổi; true → Page enabled, live_since = now,
// hai quy tắc bật, một audit channel.go_live, một lệnh cảnh báo; mở lần hai → ErrModeMismatch, quy tắc không bật thêm.
func TestGoLivePage(t *testing.T) {
	t.Parallel()
	e := newGoLiveEnv(t)
	now := at(20, 0, 0)
	kinds := []string{kindReply, kindGreeting}
	if _, err := e.goLive(e.golive, kinds, false, now); !errors.Is(err, conversation.ErrOldToolNotConfirmed) {
		t.Fatalf("chưa xác nhận tắt công cụ cũ: %v", err)
	}
	if a := e.page(); a.SendMode != channel.SendModeReadOnly || a.LiveSince != nil || len(e.enabledKinds()) != 0 {
		t.Fatalf("sau khi bị từ chối: %+v, %v", a, e.enabledKinds())
	}
	r, err := e.goLive(e.golive, kinds, true, now)
	if err != nil || !r.LiveSince.Equal(now) || len(r.Enabled) != 2 || r.Account.SendMode != channel.SendModeEnabled {
		t.Fatalf("mở gửi = %+v, %v", r, err)
	}
	if a := e.page(); a.SendMode != channel.SendModeEnabled || a.LiveSince == nil || !a.LiveSince.Equal(now) {
		t.Fatalf("Page sau khi mở: %+v", a)
	}
	if got := e.enabledKinds(); !slices.Equal(got, []string{kindReply, kindGreeting}) {
		t.Fatalf("quy tắc bật = %v", got)
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'channel.go_live' AND entity_id = $1 AND request_id = 'req-golive'`,
		e.pageA.String()); n != 1 {
		t.Fatalf("audit channel.go_live = %d", n)
	}
	if n := e.count(`SELECT count(*) FROM platform.jobs WHERE kind = $1`, channel.SendModeAlertKind); n != 1 {
		t.Fatalf("lệnh cảnh báo = %d", n)
	}
	var before int32
	e.mustTx(func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT sum(version) FROM conversation.automation_rules`).Scan(&before)
	})
	if _, err := e.goLive(e.golive, kinds, true, now.Add(time.Minute)); !errors.Is(err, channel.ErrModeMismatch) {
		t.Fatalf("mở lần hai: %v", err)
	}
	var after int32
	e.mustTx(func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT sum(version) FROM conversation.automation_rules`).Scan(&after)
	})
	if after != before {
		t.Fatalf("lần hai làm đổi quy tắc: version %d → %d", before, after)
	}
}

// ruleKinds có loại chưa cấu hình cho Page → ErrRuleNotConfigured, Page vẫn chỉ xem, không quy tắc nào bật.
func TestGoLivePage_RuleNotConfigured(t *testing.T) {
	t.Parallel()
	e := newGoLiveEnv(t)
	if _, err := e.goLive(e.golive, []string{kindReply, kindFollowUp}, true, at(20, 0, 0)); !errors.Is(err, conversation.ErrRuleNotConfigured) {
		t.Fatalf("follow_up chưa cấu hình: %v", err)
	}
	if a := e.page(); a.SendMode != channel.SendModeReadOnly || a.LiveSince != nil || len(e.enabledKinds()) != 0 {
		t.Fatalf("sau khi bị từ chối: %+v %v", a, e.enabledKinds())
	}
	if _, err := e.goLive(e.golive, nil, true, at(20, 0, 0)); err != nil {
		t.Fatalf("mở gửi không bật quy tắc nào: %v", err)
	}
}

// Trả về chỉ xem: quy tắc tắt hết, Page read_only, live_since NULL, audit; Page đang chỉ xem → ErrModeMismatch.
func TestBackToReadOnly(t *testing.T) {
	t.Parallel()
	e := newGoLiveEnv(t)
	if err := e.back(e.golive, at(20, 0, 0)); !errors.Is(err, channel.ErrModeMismatch) {
		t.Fatalf("Page chỉ xem: %v", err)
	}
	if _, err := e.goLive(e.golive, []string{kindReply, kindGreeting}, true, at(20, 0, 0)); err != nil {
		t.Fatal(err)
	}
	if err := e.back(e.golive, at(20, 5, 0)); err != nil {
		t.Fatal(err)
	}
	if a := e.page(); a.SendMode != channel.SendModeReadOnly || a.LiveSince != nil || len(e.enabledKinds()) != 0 {
		t.Fatalf("sau khi trả về: %+v %v", a, e.enabledKinds())
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'channel.back_to_read_only' AND entity_id = $1`, e.pageA.String()); n != 1 {
		t.Fatalf("audit = %d", n)
	}
}

// Tắt gửi thật ở màn Kênh (SetSendMode về read_only): mọi quy tắc đang bật tắt theo, một audit; bật gửi lại không chọn
// quy tắc nào thì không quy tắc nào chạy. Version cũ → ErrVersionConflict, quy tắc giữ nguyên.
func TestSetSendMode_DisablesRules(t *testing.T) {
	t.Parallel()
	e := newGoLiveEnv(t)
	if _, err := e.goLive(e.golive, []string{kindReply, kindGreeting}, true, at(20, 0, 0)); err != nil {
		t.Fatal(err)
	}
	off := func(version int32) error {
		return e.tx(func(tx pgx.Tx) error {
			_, err := e.w.SetSendMode(t.Context(), tx, e.pageA, channel.SendModeReadOnly, version, e.golive, at(20, 5, 0))
			return err //nolint:wrapcheck // test
		})
	}
	v := e.page().Version
	if err := off(v - 1); !errors.Is(err, channel.ErrVersionConflict) || len(e.enabledKinds()) != 2 {
		t.Fatalf("version cũ: %v, quy tắc bật %v", err, e.enabledKinds())
	}
	if err := off(v); err != nil {
		t.Fatal(err)
	}
	if a := e.page(); a.SendMode != channel.SendModeReadOnly || a.LiveSince != nil || len(e.enabledKinds()) != 0 {
		t.Fatalf("sau khi tắt gửi: %+v %v", a, e.enabledKinds())
	}
	if n := e.count(`SELECT count(*) FROM identity.audit_logs WHERE action = 'automation.rules_disabled' AND entity_id = $1`, e.pageA.String()); n != 1 {
		t.Fatalf("audit = %d", n)
	}
	if _, err := e.goLive(e.golive, nil, true, at(20, 10, 0)); err != nil || len(e.enabledKinds()) != 0 {
		t.Fatalf("bật gửi lại: %v, quy tắc bật %v", err, e.enabledKinds())
	}
}

// Quy tắc còn bật từ lần mở trước (Page bị ngắt rồi nối lại về chỉ xem): mở gửi chỉ để chạy loại được chọn.
func TestGoLivePage_LeftoverRulesOff(t *testing.T) {
	t.Parallel()
	e := newGoLiveEnv(t)
	e.mustTx(func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `UPDATE conversation.automation_rules SET enabled = true`)
		return err //nolint:wrapcheck // test
	})
	if _, err := e.goLive(e.golive, []string{kindGreeting}, true, at(20, 0, 0)); err != nil {
		t.Fatal(err)
	}
	if got := e.enabledKinds(); !slices.Equal(got, []string{kindGreeting}) {
		t.Fatalf("quy tắc bật = %v, muốn chỉ greeting", got)
	}
}

// Quyền theo Page: người có channel.golive ở Page B (hay không có quyền) gọi cho Page A → ErrNotFound, không gì đổi.
func TestGoLivePage_Permission(t *testing.T) {
	t.Parallel()
	e := newGoLiveEnv(t)
	other := e.user("pageb@elimaz.test", e.pageB.String(), "channel.golive")
	none := e.user("khong@elimaz.test", e.pageA.String(), "conversation.read")
	for name, u := range map[string]identity.AuthUser{"golive ở Page khác": other, "không có quyền": none} {
		if _, err := e.goLive(u, []string{kindReply}, true, at(20, 0, 0)); !errors.Is(err, conversation.ErrNotFound) {
			t.Errorf("%s: %v", name, err)
		}
		if err := e.back(u, at(20, 0, 0)); !errors.Is(err, conversation.ErrNotFound) {
			t.Errorf("%s (trả về): %v", name, err)
		}
	}
	if a := e.page(); a.SendMode != channel.SendModeReadOnly || len(e.enabledKinds()) != 0 {
		t.Fatalf("Page đổi: %+v", a)
	}
}

// 30 yêu cầu mở gửi song song: đúng 1 thắng, còn lại ErrModeMismatch; xen kẽ trả về chỉ xem song song: không deadlock
// (khóa nhóm 3 rồi nhóm 6), mọi lỗi chỉ có thể là ErrModeMismatch; cuối cùng trạng thái nhất quán (Page enabled ⇔ có
// live_since ⇔ quy tắc bật).
func TestGoLivePage_ConcurrentNoDeadlock(t *testing.T) {
	t.Parallel()
	e := newGoLiveEnv(t)
	var wg sync.WaitGroup
	var mu sync.Mutex
	won := 0
	for i := range 30 {
		wg.Go(func() {
			var err error
			if i%3 == 2 {
				err = e.back(e.golive, time.Now().UTC())
			} else {
				_, err = e.goLive(e.golive, []string{kindReply, kindGreeting}, true, time.Now().UTC())
				if err == nil {
					mu.Lock()
					won++
					mu.Unlock()
				}
			}
			if err != nil && !errors.Is(err, channel.ErrModeMismatch) {
				t.Errorf("yêu cầu %d: %v", i, err)
			}
		})
	}
	wg.Wait()
	if won == 0 {
		t.Fatal("không yêu cầu nào mở được")
	}
	a, kinds := e.page(), e.enabledKinds()
	live := a.SendMode == channel.SendModeEnabled
	if live != (a.LiveSince != nil) || live != (len(kinds) == 2) {
		t.Fatalf("trạng thái lệch: %+v, quy tắc bật %v", a, kinds)
	}
}
