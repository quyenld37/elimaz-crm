package pancake_test

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"elimaz.com.vn/crm/internal/adapters/pancake"
	"elimaz.com.vn/crm/internal/modules/channel"
)

// Bộ contract chung channeltest.RunContract không dùng được nguyên: luật (4) đòi chữ ký trên thân mà Pancake không ký
// webhook (chỉ IP nguồn cố định), luật (6) đòi gửi mang ClientRef mà API gửi của Pancake không có metadata. Các luật
// còn lại kiểm riêng dưới đây.
var (
	_ channel.MessagingAdapter = (*pancake.Channel)(nil)
	_ channel.ProfileFetcher   = (*pancake.Channel)(nil)
	_ channel.PostFetcher      = (*pancake.Channel)(nil)
)

const (
	page = "1487628587763358"
	psid = "29199812599640654"
	tok  = "tok-page"
)

// Gói webhook messaging theo hình thật (developer.pancake.biz/openapi/webhook.yaml, đọc tin thật 15/12/2026).
func hook(fromID, convType, msgID, text, attachments string) []byte {
	conv := page + "_" + psid
	return []byte(`{"page_id":"` + page + `","event_type":"messaging","data":{"conversation":{"id":"` + conv +
		`","page_id":"` + page + `","type":"` + convType + `","post_id":"` + page + `_99","from":{"id":"` + psid +
		`","name":"Quyền"}},"message":{"id":"` + msgID + `","conversation_id":"` + conv + `","type":"` + convType +
		`","message":"` + text + `","original_message":"` + text + `","from":{"id":"` + fromID +
		`","name":"x"},"inserted_at":"2026-12-15T13:55:16.000000","attachments":` + attachments + `,"parent_id":null}}}`)
}

func TestSplit(t *testing.T) {
	a := pancake.New(pancake.Options{})
	for _, c := range []struct {
		name, from, typ, id, text, atts string
		wantType, wantKey               string
	}{
		{"khách nhắn", psid, "INBOX", "m_1", "alo", `[]`, channel.EventMessageReceived, "pancake:msg:m_1"},
		{"page gửi (echo)", page, "INBOX", "m_2", "dạ", `[]`, channel.EventMessageEcho, "pancake:echo:m_2"},
		{"sticker", psid, "INBOX", "m_3", "", `[{"id":"116","type":"sticker","url":"https://content.pancake.vn/2.1/stickers/116"}]`, channel.EventMessageReceived, "pancake:msg:m_3"},
		{"comment", psid, "COMMENT", "99_7", "giá bao nhiêu", `[]`, channel.EventCommentChanged, "pancake:comment:99_7:add"},
	} {
		t.Run(c.name, func(t *testing.T) {
			raw := hook(c.from, c.typ, c.id, c.text, c.atts)
			r, err := a.Split(raw)
			if err != nil || len(r.Events) != 1 {
				t.Fatalf("Split = %+v, %v; muốn 1 sự kiện", r, err)
			}
			e := r.Events[0]
			if e.Type != c.wantType || e.DedupeKey != c.wantKey || e.Route.Kind != pancake.RouteKind || e.Route.ExternalKey != page {
				t.Errorf("sự kiện = %+v; muốn %s %s tuyến %s", e, c.wantType, c.wantKey, page)
			}
			if e.OrderKey != page+":"+psid {
				t.Errorf("OrderKey = %q", e.OrderKey)
			}
			again, _ := a.Split(raw)
			if again.Events[0].DedupeKey != e.DedupeKey || again.Events[0].OrderKey != e.OrderKey {
				t.Error("tách hai lần ra khóa khác nhau")
			}
			checkPayload(t, e.Type, e.Payload, c.atts != `[]`)
		})
	}
}

// checkPayload kiểm dữ liệu của sự kiện tin (mã khách, page, giờ, tệp) hay comment (mã comment gói cả mã hội thoại).
func checkPayload(t *testing.T, typ string, raw []byte, hasAttachment bool) {
	t.Helper()
	switch typ {
	case channel.EventMessageReceived:
		var p channel.MessagePayload
		_ = json.Unmarshal(raw, &p)
		if p.UserID != psid || p.PageID != page || !p.SentAt.Equal(time.Date(2026, 12, 15, 13, 55, 16, 0, time.UTC)) {
			t.Errorf("payload = %+v", p)
		}
		if hasAttachment && (len(p.Attachments) != 1 || p.Attachments[0].Type != "sticker") {
			t.Errorf("tệp = %+v", p.Attachments)
		}
	case channel.EventCommentChanged:
		var p channel.CommentPayload
		_ = json.Unmarshal(raw, &p)
		if p.CommentID != page+"_"+psid+"|99_7" || p.FromID != psid || p.Verb != "add" {
			t.Errorf("comment = %+v", p)
		}
	}
}

func TestSplitHTMLFallback(t *testing.T) {
	a := pancake.New(pancake.Options{})
	raw := []byte(strings.Replace(string(hook(psid, "INBOX", "m_h", "x", `[]`)), `"original_message":"x"`, `"original_message":""`, 1))
	raw = []byte(strings.Replace(string(raw), `"message":"x"`, `"message":"<div>a &amp; b</div>"`, 1))
	r, _ := a.Split(raw)
	var p channel.MessagePayload
	_ = json.Unmarshal(r.Events[0].Payload, &p)
	if p.Text != "a & b" {
		t.Errorf("chữ = %q; muốn bỏ thẻ HTML", p.Text)
	}
}

func TestSplitSkips(t *testing.T) {
	a := pancake.New(pancake.Options{})
	for _, c := range []struct {
		name string
		raw  []byte
		key  string
	}{
		{"page tự thả cảm xúc", hook(psid, "INBOX", "m_9", "", `[{"type":"reaction","emoji":"😄","user_id":"`+page+`"}]`), "messaging"},
		{"sự kiện hội thoại", []byte(`{"event_type":"conversation","page_id":"1","data":{"conversation":{"id":"1_2"}}}`), "conversation"},
		{"page mất kết nối", []byte(`{"event_type":"connect_status","page_id":"1","data":{"connect_status":"disconnected"}}`), "connect_status"},
	} {
		r, err := a.Split(c.raw)
		if err != nil || len(r.Events) != 0 || r.Skipped[c.key] != 1 {
			t.Errorf("%s: %+v, %v; muốn bỏ qua %q", c.name, r, err, c.key)
		}
	}
	if _, err := a.Split([]byte(`{`)); err == nil {
		t.Error("thân hỏng phải lỗi")
	}
}

// Khách thả cảm xúc lên tin page gửi: tin echo rồi message.reaction (sau 1 ms, cùng OrderKey) mang emoji.
func TestSplitReaction(t *testing.T) {
	a := pancake.New(pancake.Options{})
	r, err := a.Split(hook(page, "INBOX", "m_r", "dạ", `[{"type":"reaction","emoji":"❤️","user_id":"`+psid+`"}]`))
	if err != nil || len(r.Events) != 2 || r.Events[0].Type != channel.EventMessageEcho || r.Events[1].Type != channel.EventMessageReaction {
		t.Fatalf("Split = %+v, %v", r.Events, err)
	}
	e := r.Events[1]
	var p channel.ReactionPayload
	_ = json.Unmarshal(e.Payload, &p)
	if p.MID != "m_r" || p.Reaction != "❤️" || p.Action != "react" || p.UserID != psid || e.OrderKey != r.Events[0].OrderKey ||
		!e.OccurredAt.After(r.Events[0].OccurredAt) {
		t.Errorf("cảm xúc = %+v %+v", p, e)
	}
}

func TestVerifySource(t *testing.T) {
	if pancake.New(pancake.Options{}).VerifySignature([]byte(`{}`), http.Header{"X-Forwarded-For": {"203.171.22.6"}}) {
		t.Fatal("webhook chưa bật vẫn nhận gói")
	}
	a := pancake.New(pancake.Options{WebhookEnabled: true})
	for _, c := range []struct {
		name string
		h    http.Header
		want bool
	}{
		{"proxy ghi IP Pancake", http.Header{"X-Forwarded-For": {"203.171.22.6"}}, true},
		{"khách tự thêm IP Pancake phía trước", http.Header{"X-Forwarded-For": {"203.171.22.6, 1.2.3.4"}}, false},
		{"IP Pancake ở cuối chuỗi proxy", http.Header{"X-Forwarded-For": {"9.9.9.9, 203.171.22.6"}}, true},
		{"X-Real-Ip", http.Header{"X-Real-Ip": {"203.171.22.6"}}, true},
		{"IP lạ", http.Header{"X-Forwarded-For": {"1.2.3.4"}}, false},
		{"không header", nil, false},
		{"rác", http.Header{"X-Forwarded-For": {"abc"}}, false},
	} {
		if got := a.VerifySignature([]byte(`{}`), c.h); got != c.want {
			t.Errorf("%s: %v, muốn %v", c.name, got, c.want)
		}
	}
}

func TestSendPolicy(t *testing.T) {
	a := pancake.New(pancake.Options{})
	now := time.Date(2026, 12, 16, 10, 0, 0, 0, time.UTC)
	recent, old := now.Add(-time.Hour), now.Add(-25*time.Hour)
	zaloLast, zaloEnd := now.Add(-48*time.Hour+time.Second), now.Add(-48*time.Hour)
	for _, c := range []struct {
		name string
		st   channel.ConversationState
		ok   bool
	}{
		{"Facebook quá 24 giờ", channel.ConversationState{Purpose: channel.PurposeMessage, Platform: channel.PlatformFacebook, LastCustomerMessageAt: &old}, false},
		{"Zalo quá 24 giờ", channel.ConversationState{Purpose: channel.PurposeMessage, Platform: channel.PlatformZalo, LastCustomerMessageAt: &old}, true},
		{"Zalo sát 48 giờ", channel.ConversationState{Purpose: channel.PurposeMessage, Platform: channel.PlatformZalo, LastCustomerMessageAt: &zaloLast}, true},
		{"Zalo đúng 48 giờ", channel.ConversationState{Purpose: channel.PurposeMessage, Platform: channel.PlatformZalo, LastCustomerMessageAt: &zaloEnd}, false},
		{"trong 24 giờ", channel.ConversationState{Purpose: channel.PurposeMessage, LastCustomerMessageAt: &recent}, true},
		{"quá 24 giờ", channel.ConversationState{Purpose: channel.PurposeMessage, LastCustomerMessageAt: &old}, false},
		{"khách chưa nhắn", channel.ConversationState{Purpose: channel.PurposeMessage}, false},
		{"chỉ xem", channel.ConversationState{Purpose: channel.PurposeMessage, LastCustomerMessageAt: &recent, ReadOnly: true}, false},
		{"trả lời comment", channel.ConversationState{Purpose: channel.PurposeCommentReply}, true},
		{"comment đã xóa", channel.ConversationState{Purpose: channel.PurposeCommentReply, CommentRemoved: true}, false},
	} {
		p := a.SendPolicy(c.st, now)
		if p.Allowed != c.ok || (!c.ok && p.Reason == "") {
			t.Errorf("%s: %+v; muốn cho = %v (từ chối phải có Reason)", c.name, p, c.ok)
		}
		if c.ok && c.st.Platform == channel.PlatformZalo && (p.Until == nil || !p.Until.Equal(c.st.LastCustomerMessageAt.Add(48*time.Hour))) {
			t.Errorf("%s: hạn = %v, muốn tin cuối + 48 giờ", c.name, p.Until)
		}
	}
}

// Nhắn riêng: một lần, trong 7 ngày từ lúc comment, chỉ page Facebook, Instagram.
func TestSendPolicy_PrivateReply(t *testing.T) {
	a := pancake.New(pancake.Options{})
	if !a.Features().PrivateReply {
		t.Error("Features thiếu PrivateReply")
	}
	now := time.Date(2026, 12, 27, 10, 0, 0, 0, time.UTC)
	ok, late := now.Add(-(6*24+23)*time.Hour), now.Add(-7*24*time.Hour-time.Minute)
	for _, c := range []struct {
		name string
		st   channel.ConversationState
		want channel.DenyReason
	}{
		{"6 ngày 23 giờ", channel.ConversationState{Platform: channel.PlatformFacebook, CommentCreatedAt: &ok}, ""},
		{"Instagram", channel.ConversationState{Platform: channel.PlatformInstagram, CommentCreatedAt: &ok}, ""},
		{"7 ngày 1 phút", channel.ConversationState{Platform: channel.PlatformFacebook, CommentCreatedAt: &late}, channel.DenyPrivateReplyExpired},
		{"đã nhắn", channel.ConversationState{Platform: channel.PlatformFacebook, CommentCreatedAt: &ok, PrivateReplyUsed: true}, channel.DenyPrivateReplyUsed},
		{"đã xóa", channel.ConversationState{Platform: channel.PlatformFacebook, CommentCreatedAt: &ok, CommentRemoved: true}, channel.DenyCommentRemoved},
		{"chỉ xem", channel.ConversationState{Platform: channel.PlatformFacebook, CommentCreatedAt: &ok, ReadOnly: true}, channel.DenyReadOnly},
		{"Zalo", channel.ConversationState{Platform: channel.PlatformZalo, CommentCreatedAt: &ok}, channel.DenyNoPermission},
		{"không rõ nền tảng", channel.ConversationState{CommentCreatedAt: &ok}, channel.DenyNoPermission},
	} {
		c.st.Purpose = channel.PurposePrivateReply
		p := a.SendPolicy(c.st, now)
		if p.Allowed != (c.want == "") || p.Reason != c.want {
			t.Errorf("%s: %+v; muốn %q", c.name, p, c.want)
		}
		if p.Allowed && (p.Mode != channel.SendPrivateReply || p.Until == nil || !p.Until.Equal(ok.Add(7*24*time.Hour))) {
			t.Errorf("%s: cách gửi, hạn = %+v", c.name, p)
		}
	}
}

// Thân gửi đúng như lần gọi thật 27/12/2026; trả lời chỉ có mã tin, không có người nhận.
func TestSend_PrivateReplyBody(t *testing.T) {
	f, a := newFake(t)
	acc, cred := target()
	cmd := channel.OutboundCommand{
		Purpose: channel.PurposePrivateReply, CommentID: page + "_99|99_7", PostID: page + "_99", CommenterID: psid, Text: "dạ còn ạ",
		Mode: channel.SendPrivateReply,
	}
	out, err := a.Send(t.Context(), acc, cred, cmd)
	if err != nil || out.Status != channel.OutcomeSent || out.ExternalID != "m_sent" || out.RecipientID != "" {
		t.Fatalf("nhắn riêng: %+v, %v", out, err)
	}
	want := `{"action":"private_replies","message":"dạ còn ạ","message_id":"99_7","post_id":"` + page + `_99","from_id":"` + psid + `"}`
	if f.bodies[0] != want {
		t.Errorf("thân gửi = %s; muốn %s", f.bodies[0], want)
	}
	for name, change := range map[string]func(*channel.OutboundCommand){
		"thiếu bài":     func(c *channel.OutboundCommand) { c.PostID = "" },
		"thiếu người":   func(c *channel.OutboundCommand) { c.CommenterID = "" },
		"thiếu comment": func(c *channel.OutboundCommand) { c.CommentID = "" },
		"không chữ":     func(c *channel.OutboundCommand) { c.Text = "" },
		"kèm ảnh":       func(c *channel.OutboundCommand) { c.ImageURL = "https://a/b.jpg" },
		"kèm tệp":       func(c *channel.OutboundCommand) { c.ContentID = "content-1" },
	} {
		bad := cmd
		change(&bad)
		if out, err := a.Send(t.Context(), acc, cred, bad); err != nil || out.Status != channel.OutcomeRejected {
			t.Errorf("%s: %+v, %v; muốn rejected", name, out, err)
		}
	}
	if len(f.bodies) != 1 {
		t.Errorf("gọi Pancake %d lần, muốn 1", len(f.bodies))
	}
}

// fakePancake là máy Pancake giả: kiểm token trong query, ghi thân các lần gửi.
type fakePancake struct {
	mu     sync.Mutex
	next   string // "", "reject", "limit", "drop", "auth", "slow", "slow_reject"
	bodies []string
	srv    *httptest.Server
	routes map[string]string
	// uploads: các lần nhận tệp ở upload_contents.
	uploads []upload
}

// upload là một lần nhận tệp.
type upload struct {
	contentType string
	length      int64
	body        []byte
}

func newFake(t *testing.T) (*fakePancake, *pancake.Channel) {
	t.Helper()
	return newFakeImages(t, "")
}

func newFakeImages(t *testing.T, imageBase string) (*fakePancake, *pancake.Channel) {
	t.Helper()
	f := &fakePancake{routes: map[string]string{}}
	f.srv = httptest.NewServer(http.HandlerFunc(f.serve))
	t.Cleanup(f.srv.Close)
	hc := &http.Client{Timeout: 300 * time.Millisecond}
	return f, pancake.New(pancake.Options{BaseURL: f.srv.URL, HTTP: hc, ImageBaseURL: imageBase})
}

func (f *fakePancake) serve(w http.ResponseWriter, r *http.Request) {
	body, _ := io.ReadAll(r.Body)
	f.mu.Lock()
	next := f.next
	f.mu.Unlock()
	if r.URL.Query().Get("page_access_token") != tok {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	if r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/upload_contents") {
		f.mu.Lock()
		f.uploads = append(f.uploads, upload{contentType: r.Header.Get("Content-Type"), length: r.ContentLength, body: body})
		f.mu.Unlock()
		if next == "slow" { // lâu hơn hạn chung của client (300 ms)
			time.Sleep(450 * time.Millisecond)
		}
		if next == "reject" {
			_, _ = w.Write([]byte(`{"success":false,"message_code":"invalid_upload_fb_attachments_result"}`))
			return
		}
		_, _ = w.Write([]byte(`{"success":true,"id":"content-1","attachment_type":"PHOTO"}`))
		return
	}
	if r.Method == http.MethodPost {
		f.mu.Lock()
		f.bodies = append(f.bodies, string(body))
		f.mu.Unlock()
		switch next {
		case "reject":
			_, _ = w.Write([]byte(`{"success":false,"message_code":"invalid_upload_fb_attachments_result"}`))
		case "slow_reject":
			time.Sleep(450 * time.Millisecond)
			_, _ = w.Write([]byte(`{"success":false,"message_code":"invalid_upload_fb_attachments_result"}`))
		case "limit":
			w.Header().Set("Retry-After", "7")
			w.WriteHeader(http.StatusTooManyRequests)
		case "drop":
			time.Sleep(600 * time.Millisecond)
		case "auth":
			w.WriteHeader(http.StatusUnauthorized)
		case "slow": // lâu hơn hạn chung của client (300 ms)
			time.Sleep(450 * time.Millisecond)
			_, _ = w.Write([]byte(`{"success":true,"id":"m_sent"}`))
		default:
			_, _ = w.Write([]byte(`{"success":true,"id":"m_sent"}`))
		}
		return
	}
	if v, ok := f.routes[r.URL.Path]; ok {
		_, _ = w.Write([]byte(v))
		return
	}
	w.WriteHeader(http.StatusNotFound)
}

func (f *fakePancake) set(next string) {
	f.mu.Lock()
	f.next = next
	f.mu.Unlock()
}

func target() (channel.ChannelAccount, channel.Credentials) {
	return channel.ChannelAccount{Channel: pancake.Key, ExternalID: page}, channel.Credentials{AccessToken: tok}
}

func TestSend(t *testing.T) {
	f, a := newFake(t)
	acc, cred := target()
	msg := channel.OutboundCommand{Purpose: channel.PurposeMessage, RecipientID: psid, Text: "chào", Mode: channel.SendStandard}
	for _, c := range []struct {
		next string
		want channel.OutcomeStatus
		err  bool
	}{
		{"", channel.OutcomeSent, false},
		{"reject", channel.OutcomeRejected, false},
		{"limit", channel.OutcomeNotSent, false},
		{"drop", channel.OutcomeUnknown, false},
		{"auth", channel.OutcomeRejected, true},
	} {
		f.set(c.next)
		out, err := a.Send(t.Context(), acc, cred, msg)
		if out.Status != c.want || (err != nil) != c.err {
			t.Errorf("%q: %+v, %v; muốn %s (lỗi %v)", c.next, out, err, c.want, c.err)
		}
		if c.next == "" && out.ExternalID != "m_sent" {
			t.Errorf("thiếu mã tin: %+v", out)
		}
		if c.next == "limit" && out.RetryAfter != 7*time.Second {
			t.Errorf("RetryAfter = %v", out.RetryAfter)
		}
	}
	f.set("")
	if got := f.bodies[0]; got != `{"action":"reply_inbox","message":"chào"}` {
		t.Errorf("thân gửi = %s", got)
	}
	// Mất mạng trước khi gửi: chắc chưa gửi.
	dead := pancake.New(pancake.Options{BaseURL: "http://127.0.0.1:1"})
	if out, _ := dead.Send(t.Context(), acc, cred, msg); out.Status != channel.OutcomeNotSent {
		t.Errorf("mất mạng: %+v; muốn not_sent", out)
	}
}

// Token page nằm trong query của URL, mà lỗi mạng của net/http mang nguyên URL: lỗi và log của adapter không được có token
// (ADR-55).
func TestErrorsHideToken(t *testing.T) {
	const secret = "TOKEN-BI-MAT"
	var logs bytes.Buffer
	a := pancake.New(pancake.Options{
		BaseURL: "http://127.0.0.1:1", Logger: slog.New(slog.NewTextHandler(&logs, &slog.HandlerOptions{Level: slog.LevelDebug})),
	})
	acc, cred := target()
	cred.AccessToken = secret
	_, err := a.HealthCheck(t.Context(), acc, cred)
	if err == nil {
		t.Fatal("máy không có ai nghe mà không lỗi")
	}
	for e := err; e != nil; e = errors.Unwrap(e) {
		if strings.Contains(e.Error(), secret) {
			t.Fatal("lỗi mang token")
		}
	}
	if strings.Contains(logs.String(), secret) {
		t.Fatal("log mang token")
	}
}

func TestSendCommentAndImage(t *testing.T) {
	img := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/files/chuyen" {
			http.Redirect(w, r, "http://169.254.169.254/latest", http.StatusFound)
			return
		}
		_, _ = w.Write([]byte("PNG"))
	}))
	t.Cleanup(img.Close)
	f, a := newFakeImages(t, img.URL+"/files")
	acc, cred := target()
	out, err := a.Send(t.Context(), acc, cred, channel.OutboundCommand{
		Purpose: channel.PurposeCommentReply, CommentID: page + "_99|99_7", Text: "dạ 389k", Mode: channel.SendCommentReply,
	})
	if err != nil || out.Status != channel.OutcomeSent {
		t.Fatalf("trả lời comment: %+v, %v", out, err)
	}
	out, err = a.Send(t.Context(), acc, cred, channel.OutboundCommand{
		Purpose: channel.PurposeMessage, RecipientID: psid, ImageURL: img.URL + "/files/a.png", Mode: channel.SendStandard,
	})
	if err != nil || out.Status != channel.OutcomeSent {
		t.Fatalf("gửi ảnh: %+v, %v", out, err)
	}
	// Ảnh ngoài kho tệp của CRM, đường có "..", chuyển hướng sang địa chỉ khác: không tải, rejected.
	for _, u := range []string{"http://169.254.169.254/latest/a.png", img.URL + "/files/../a.png", img.URL + "/files/chuyen", img.URL + "/a.png"} {
		out, _ := a.Send(t.Context(), acc, cred, channel.OutboundCommand{
			Purpose: channel.PurposeMessage, RecipientID: psid, ImageURL: u, Mode: channel.SendStandard,
		})
		if out.Status != channel.OutcomeRejected {
			t.Errorf("ảnh %s: %+v; muốn rejected", u, out)
		}
	}
	want := []string{`{"action":"reply_comment","message":"dạ 389k","message_id":"99_7"}`, `{"action":"reply_inbox","content_ids":["content-1"]}`}
	for i, w := range want {
		if f.bodies[i] != w {
			t.Errorf("thân %d = %s; muốn %s", i, f.bodies[i], w)
		}
	}
	for _, bad := range []channel.OutboundCommand{
		{Purpose: channel.PurposeMessage, RecipientID: psid, Mode: channel.SendStandard},
		{Purpose: channel.PurposeMessage, RecipientID: psid, Text: "a", ImageURL: "x", Mode: channel.SendStandard},
		{Purpose: channel.PurposeMessage, RecipientID: psid, Text: "a", ContentID: "x", Mode: channel.SendStandard},
		{Purpose: channel.PurposeCommentReply, CommentID: page + "_99|99_7", Text: "a", ContentID: "x"},
		{Purpose: channel.PurposeCommentReply, CommentID: "khong-co-ma-hoi-thoai", Text: "a"},
		{Purpose: channel.PurposePrivateReply, RecipientID: psid, Text: "a"},
		{Purpose: channel.PurposeMessage, RecipientID: psid, Text: strings.Repeat("a", 2001), Mode: channel.SendStandard},
	} {
		if out, _ := a.Send(t.Context(), acc, cred, bad); out.Status != channel.OutcomeRejected {
			t.Errorf("lệnh sai %+v: %+v; muốn rejected", bad, out)
		}
	}
	if out, _ := a.Send(t.Context(), acc, channel.Credentials{}, channel.OutboundCommand{
		Purpose: channel.PurposeMessage, RecipientID: psid, Text: "a",
	}); out.Status != channel.OutcomeRejected || out.Reason != channel.DenyNoPermission {
		t.Errorf("không token: %+v", out)
	}
}

func TestBackfill(t *testing.T) {
	f, a := newFake(t)
	conv := page + "_" + psid
	f.routes["/public_api/v2/pages/"+page+"/conversations"] = `{"success":true,"conversations":[
		{"id":"` + conv + `","page_id":"` + page + `","type":"INBOX","from":{"id":"` + psid + `","name":"Quyền"},"updated_at":"2026-12-15T15:41:21.914000"},
		{"id":"` + page + `_1","page_id":"` + page + `","type":"INBOX","from":{"id":"1","name":"Cũ"},"updated_at":"2026-12-01T00:00:00"}]}`
	f.routes["/public_api/v1/pages/"+page+"/conversations/"+conv+"/messages"] = `{"success":true,"conv_from":{"id":"` + psid + `","name":"Quyền"},"messages":[
		{"id":"m_old","type":"INBOX","message":"cũ","from":{"id":"` + psid + `"},"inserted_at":"2026-12-15T10:00:00.000000","attachments":[]},
		{"id":"m_new","type":"INBOX","message":"mới","from":{"id":"` + psid + `"},"inserted_at":"2026-12-15T15:40:00.000000","attachments":[]},
		{"id":"m_page","type":"INBOX","message":"dạ","from":{"id":"` + page + `"},"inserted_at":"2026-12-15T15:41:21.914000","attachments":[]}]}`
	acc, cred := target()
	var keys []string
	for e, err := range a.Backfill(t.Context(), acc, cred, time.Date(2026, 12, 15, 15, 0, 0, 0, time.UTC)) {
		if err != nil {
			t.Fatal(err)
		}
		keys = append(keys, e.Type+" "+e.DedupeKey)
	}
	want := []string{"message.received pancake:msg:m_new:backfill", "message.echo pancake:echo:m_page:backfill"}
	if strings.Join(keys, ",") != strings.Join(want, ",") {
		t.Errorf("hỏi bù = %v; muốn %v", keys, want)
	}
	p, err := a.FetchProfile(t.Context(), acc, cred, psid)
	if err != nil || p.Name != "Quyền" || !strings.HasSuffix(p.AvatarURL, "/v1/pages/"+page+"/avatar/"+psid) {
		t.Errorf("hồ sơ = %+v, %v", p, err)
	}
	h, err := a.HealthCheck(t.Context(), acc, cred)
	if err != nil || !h.TokenValid {
		t.Errorf("health = %+v, %v", h, err)
	}
	if h.PageName != "" {
		t.Errorf("trang chưa nhắn ai mà tên = %q", h.PageName)
	}
	f.routes["/public_api/v2/pages/"+page+"/conversations"] = `{"success":true,"conversations":[
		{"id":"1","last_sent_by":{"id":"` + psid + `","name":"Quyền"}},{"id":"2","last_sent_by":null},{"id":"4","last_sent_by":{"id":7}},{"id":"5"},
		{"id":"3","last_sent_by":{"id":"` + page + `","name":"Nàng thử"}}]}`
	if h, err = a.HealthCheck(t.Context(), acc, cred); err != nil || h.PageName != "Nàng thử" {
		t.Errorf("tên trang = %q, %v; muốn tên của trang, không phải tên khách", h.PageName, err)
	}
	h, err = a.HealthCheck(t.Context(), acc, channel.Credentials{AccessToken: "sai"})
	if err != nil || h.TokenValid {
		t.Errorf("token sai: health = %+v, %v; muốn TokenValid = false, lỗi nil", h, err)
	}
}

func TestClassify(t *testing.T) {
	for _, c := range []struct {
		err  error
		want channel.ErrorClass
	}{
		{&pancake.APIError{HTTPStatus: http.StatusTooManyRequests}, channel.ErrorRateLimited},
		{&pancake.APIError{HTTPStatus: http.StatusUnauthorized}, channel.ErrorAuth},
		{&pancake.APIError{HTTPStatus: http.StatusOK, Code: "invalid_access_token"}, channel.ErrorAuth},
		{&pancake.APIError{HTTPStatus: http.StatusOK, Code: "invalid_upload_fb_attachments_result"}, channel.ErrorPermanent},
		{&pancake.APIError{HTTPStatus: http.StatusBadGateway}, channel.ErrorUnknown},
		{&pancake.APIError{Sent: pancake.NotSent}, channel.ErrorNotSentRetry},
		{&pancake.APIError{Sent: pancake.MaybeSent}, channel.ErrorUnknown},
		{errors.New("khác"), channel.ErrorUnknown},
	} {
		if got := pancake.Classify(c.err); got != c.want {
			t.Errorf("%v: %s, muốn %s", c.err, got, c.want)
		}
	}
}

func TestPlatform(t *testing.T) {
	for id, want := range map[string]string{
		"1487628587763358": "facebook", "tt_6711731671916708866": "tiktok", "pzl_123": "zalo_personal", "zl_123": "zalo",
		"ttm_1": "tiktok", "tts_1": "tiktok", "igo_1": "instagram", "": "other",
	} {
		if got := pancake.Platform(id); got != want {
			t.Errorf("Platform(%q) = %s, muốn %s", id, got, want)
		}
	}
}
