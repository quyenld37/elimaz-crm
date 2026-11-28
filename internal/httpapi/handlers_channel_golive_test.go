package httpapi

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"elimaz.com.vn/crm/internal/modules/channel"
)

const chGolive = "golive-ch@elimaz.test"

const (
	goLiveReplyRule    = `{"enabled":%s,"expectedVersion":%d,"config":{"kind":"auto_reply_comment","replies":["Dạ shop inbox chị rồi ạ"],"postIds":[],"exceptPostIds":[],"includeLive":false,"perUserPerPostHours":24}}`
	goLiveGreetingRule = `{"enabled":%s,"expectedVersion":%d,"config":{"kind":"greeting","text":"Dạ shop chào mình ạ","quickReplies":[]}}`
)

// goLiveAPIEnv: chAPIEnv cộng người có channel.golive chỉ trên Page A; quy tắc auto_reply_comment, greeting của Page A đã
// cấu hình (tắt).
func newGoLiveAPIEnv(t *testing.T) *chAPIEnv {
	t.Helper()
	e := newChAPIEnv(t)
	e.staff.Grant(t, e.tenant, e.staff.User(t, e.tenant, chGolive, "active"),
		[]string{"channel.golive", "conversation.read"}, "page", e.pageA.String())
	base := "/api/v1/channels/" + e.pageA.String() + "/automation-rules/"
	for i, c := range []struct{ kind, body string }{
		{"auto_reply_comment", sprintRule(goLiveReplyRule, false, 0)}, {"greeting", sprintRule(goLiveGreetingRule, false, 0)},
	} {
		if rec := serveAs(e.srv, e.keys, http.MethodPut, base+c.kind, chOwner, "cfg-"+c.kind+string(rune('a'+i)), c.body); rec.Code != http.StatusOK {
			t.Fatalf("cấu hình %s: %d %s", c.kind, rec.Code, rec.Body.String())
		}
	}
	return e
}

func sprintRule(tmpl string, enabled bool, version int) string {
	en := "false"
	if enabled {
		en = "true"
	}
	return fmt.Sprintf(tmpl, en, version)
}

func (e *chAPIEnv) postAs(path, email, key, body string) *httptest.ResponseRecorder {
	return serveAs(e.srv, e.keys, http.MethodPost, path, email, key, body)
}

// Bật gửi chỉ qua goLivePage; quy tắc không bật được khi Page chỉ xem (Task 267).
func TestGoLiveAPI_SendModeAndRuleGuards(t *testing.T) {
	t.Parallel()
	e := newGoLiveAPIEnv(t)
	expect(t, "send-mode sang enabled", serveAs(e.srv, e.keys, http.MethodPut, "/api/v1/channels/"+e.pageA.String()+"/send-mode",
		chOwner, "sm1", `{"mode":"enabled","expectedVersion":1}`), http.StatusConflict, "use_go_live")
	expect(t, "bật quy tắc khi chỉ xem", serveAs(e.srv, e.keys, http.MethodPut,
		"/api/v1/channels/"+e.pageA.String()+"/automation-rules/greeting", chOwner, "ar1", sprintRule(goLiveGreetingRule, true, 1)),
		http.StatusConflict, "page_read_only")
	e.expectNothingOpened()
}

// alertJobs là số lệnh cảnh báo bật gửi đã ghi.
func (e *chAPIEnv) alertJobs() int {
	e.t.Helper()
	return e.staff.CountIn(e.t, e.tenant, `SELECT count(*) FROM platform.jobs WHERE kind = $1`, channel.SendModeAlertKind)
}

// expectNothingOpened: không Page nào enabled, không lệnh cảnh báo bật gửi.
func (e *chAPIEnv) expectNothingOpened() {
	e.t.Helper()
	q := `SELECT (SELECT count(*) FROM channel.channel_accounts WHERE send_mode = 'enabled')
	    + (SELECT count(*) FROM platform.jobs WHERE kind = $1)`
	if n := e.staff.CountIn(e.t, e.tenant, q, channel.SendModeAlertKind); n != 0 {
		e.t.Fatalf("Page enabled hay lệnh cảnh báo = %d, muốn 0", n)
	}
}

// goLivePage: quyền theo Page; chưa xác nhận → 422 old_tool_not_confirmed; loại chưa cấu hình → 422 rule_not_configured;
// mở được → 200 (liveSince, enabled, account enabled); cùng khóa gửi lại → phát lại; khóa khác → 409 mode_mismatch;
// trả về chỉ xem → 200 read_only, lần hai → 409 mode_mismatch; send-mode về read_only vẫn được.
func TestGoLiveAPI_Flow(t *testing.T) {
	t.Parallel()
	e := newGoLiveAPIEnv(t)
	path := "/api/v1/channels/" + e.pageA.String() + "/go-live"
	body := `{"ruleKinds":["auto_reply_comment","greeting"],"oldToolAutomationsOff":true}`
	expect(t, "Page khác (không lộ sự tồn tại, PQ04)", e.postAs("/api/v1/channels/"+e.pageB.String()+"/go-live", chGolive, "g0", body), http.StatusNotFound, "not_found")
	expect(t, "không có quyền", e.postAs(path, chReaderA, "g0b", body), http.StatusForbidden, "forbidden")
	expect(t, "chưa xác nhận", e.postAs(path, chGolive, "g1", `{"ruleKinds":["greeting"],"oldToolAutomationsOff":false}`),
		http.StatusUnprocessableEntity, "old_tool_not_confirmed")
	expect(t, "chưa cấu hình", e.postAs(path, chGolive, "g2", `{"ruleKinds":["greeting","follow_up"],"oldToolAutomationsOff":true}`),
		http.StatusUnprocessableEntity, "rule_not_configured")
	e.expectNothingOpened()
	rec := e.postAs(path, chGolive, "g3", body)
	if rec.Code != http.StatusOK {
		t.Fatalf("mở gửi: %d %s", rec.Code, rec.Body.String())
	}
	got := decodeJSON(t, rec)
	acc, _ := got["account"].(map[string]any)
	en, _ := got["enabled"].([]any)
	if got["liveSince"] == nil || len(en) != 2 || acc["sendMode"] != "enabled" {
		t.Fatalf("kết quả = %v", got)
	}
	again := e.postAs(path, chGolive, "g3", body)
	if again.Code != http.StatusOK || again.Header().Get("Idempotent-Replayed") != "true" {
		t.Fatalf("cùng khóa: %d %v", again.Code, again.Header())
	}
	expect(t, "khóa khác", e.postAs(path, chGolive, "g4", body), http.StatusConflict, "mode_mismatch")
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM identity.audit_logs WHERE action = 'channel.go_live'`); n != 1 {
		t.Fatalf("audit channel.go_live = %d", n)
	}
	back := "/api/v1/channels/" + e.pageA.String() + "/back-to-read-only"
	expect(t, "trả về, thiếu lý do", e.postAs(back, chGolive, "b0", `{}`), http.StatusBadRequest, "bad_request")
	rec = e.postAs(back, chGolive, "b1", `{"reason":"mở nhầm"}`)
	if rec.Code != http.StatusOK || decodeJSON(t, rec)["sendMode"] != "read_only" {
		t.Fatalf("trả về chỉ xem: %d %s", rec.Code, rec.Body.String())
	}
	expect(t, "trả về lần hai", e.postAs(back, chGolive, "b2", `{"reason":"lần hai"}`), http.StatusConflict, "mode_mismatch")
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM conversation.automation_rules WHERE enabled`); n != 0 {
		t.Fatalf("quy tắc còn bật = %d", n)
	}
}
