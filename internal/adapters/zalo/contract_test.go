package zalo_test

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"elimaz.com.vn/crm/internal/adapters/zalo"
	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/channel/channeltest"
)

var (
	_ channel.MessagingAdapter = (*zalo.Channel)(nil)
	_ channel.ProfileFetcher   = (*zalo.Channel)(nil)
	_ channel.HistoryFetcher   = (*zalo.Channel)(nil)
)

const (
	testAppID  = "325479237414084437"
	testSecret = "oa-secret-key-for-test"
	testOA     = "388613280878808645"
	testUser   = "246845883529197922"
)

// fakeZalo là máy Zalo giả: ghi mọi thân đã đọc của v3.0/oa/message/cs; next quyết định câu trả lời lần sau.
type fakeZalo struct {
	mu    sync.Mutex
	next  string // "", "reject", "drop"
	calls []call
	srv   *httptest.Server
	// replies: đường dẫn → thân trả lời cố định (đường đọc).
	replies map[string]string
	queries map[string]string
}

type call struct {
	behavior string
	body     []byte
	rejected bool
}

func newFakeZalo(t *testing.T) *fakeZalo {
	t.Helper()
	f := &fakeZalo{replies: map[string]string{}, queries: map[string]string{}}
	f.srv = httptest.NewServer(http.HandlerFunc(f.serve))
	t.Cleanup(f.srv.Close)
	return f
}

func (f *fakeZalo) serve(w http.ResponseWriter, r *http.Request) {
	body, _ := io.ReadAll(r.Body)
	f.mu.Lock()
	defer f.mu.Unlock()
	if r.Header.Get("access_token") != "tok" {
		_, _ = io.WriteString(w, `{"error":-216,"message":"Access token is invalid"}`)
		return
	}
	if r.URL.Path != "/v3.0/oa/message/cs" {
		f.queries[r.URL.Path] = r.URL.Query().Get("data")
		_, _ = io.WriteString(w, f.replies[r.URL.Path])
		return
	}
	c := call{behavior: f.next, body: body}
	switch f.next {
	case "reject":
		c.rejected = true
		f.calls = append(f.calls, c)
		_, _ = io.WriteString(w, `{"error":-230,"message":"User has not interacted with the OA in the past 7 days"}`)
	case "drop":
		f.calls = append(f.calls, c)
		hj, _ := w.(http.Hijacker)
		if conn, _, err := hj.Hijack(); err == nil {
			_ = conn.Close()
		}
	default:
		f.calls = append(f.calls, c)
		_, _ = io.WriteString(w, `{"data":{"message_id":"mid-1","user_id":"user-1"},"error":0,"message":"Success"}`)
	}
}

// refuseTransport trả lỗi trước khi ghi yêu cầu khi refuse bật (chắc chắn chưa gửi).
type refuseTransport struct {
	mu     sync.Mutex
	refuse bool
}

var errRefused = errors.New("kết nối bị từ chối")

func (t *refuseTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	t.mu.Lock()
	refuse := t.refuse
	t.refuse = false
	t.mu.Unlock()
	if refuse {
		return nil, errRefused
	}
	return http.DefaultTransport.RoundTrip(r) //nolint:wrapcheck // transport thử, trả nguyên lỗi
}

type zaloHarness struct {
	f    *fakeZalo
	rt   *refuseTransport
	ch   *zalo.Channel
	last string
}

func newHarness(t *testing.T) *zaloHarness {
	t.Helper()
	f := newFakeZalo(t)
	rt := &refuseTransport{}
	ch := zalo.New(zalo.Options{
		OpenAPIBaseURL: f.srv.URL, AppID: testAppID, OASecretKey: testSecret,
		HTTP: &http.Client{Transport: rt, Timeout: 5 * time.Second},
	})
	return &zaloHarness{f: f, rt: rt, ch: ch}
}

func (h *zaloHarness) Adapter() channel.MessagingAdapter { return h.ch } //nolint:ireturn // chữ ký của Harness

func (*zaloHarness) SignedFixtures() map[string][]byte {
	out := map[string][]byte{}
	for name := range fixtureWants() {
		out[name] = mustRead(name)
	}
	return out
}

func (*zaloHarness) Sign(raw []byte) map[string][]string { return signHeader(raw) }

func (*zaloHarness) ExpectedEvents(name string) []channeltest.ExpectedEvent {
	return fixtureWants()[name]
}

func (*zaloHarness) UnknownFixture() ([]byte, string) { return mustRead("follow.json"), "follow" }

func (*zaloHarness) Target() (channel.ChannelAccount, channel.Credentials) {
	return channel.ChannelAccount{Channel: zalo.Key, ExternalID: testOA}, channel.Credentials{AccessToken: "tok"}
}

func (*zaloHarness) ClosedWindow() (channel.ConversationState, time.Time) {
	now := time.Date(2026, 12, 4, 10, 0, 0, 0, time.UTC)
	last := now.Add(-7 * 24 * time.Hour)
	return channel.ConversationState{Purpose: channel.PurposeMessage, LastCustomerMessageAt: &last}, now
}

func (h *zaloHarness) SetSendBehavior(b string) {
	h.f.mu.Lock()
	defer h.f.mu.Unlock()
	h.last, h.f.next = b, ""
	switch b {
	case channeltest.SendRejectPolicy:
		h.f.next = "reject"
	case channeltest.SendTimeoutAfterSend:
		h.f.next = "drop"
	case channeltest.SendFailBeforeSend:
		h.rt.mu.Lock()
		h.rt.refuse = true
		h.rt.mu.Unlock()
	}
}

// SentRefs: Zalo không mang mã của CRM trong tin, nên mã của mỗi lần máy giả đọc trọn thân (trừ lần nó từ chối) là
// "ref-<hành vi>" của lần gửi đó (bộ contract đặt ref theo hành vi).
func (h *zaloHarness) SentRefs() []string {
	h.f.mu.Lock()
	defer h.f.mu.Unlock()
	var out []string
	for _, c := range h.f.calls {
		var b struct {
			Recipient struct {
				UserID string `json:"user_id"`
			} `json:"recipient"`
		}
		if !c.rejected && json.Unmarshal(c.body, &b) == nil && b.Recipient.UserID != "" {
			beh := c.behavior
			switch beh {
			case "":
				beh = channeltest.SendOK
			case "drop":
				beh = channeltest.SendTimeoutAfterSend
			}
			out = append(out, "ref-"+beh)
		}
	}
	return out
}

func (*zaloHarness) ErrorCases() []channeltest.ErrorCase {
	e := zalo.NewAPIErrorForTest
	return []channeltest.ErrorCase{
		{Err: zalo.NewTransportErrorForTest(false), Class: channel.ErrorNotSentRetry},
		{Err: zalo.NewTransportErrorForTest(true), Class: channel.ErrorUnknown},
		{Err: e(200, -32), Class: channel.ErrorRateLimited},
		{Err: e(429, 0), Class: channel.ErrorRateLimited},
		{Err: e(200, -216), Class: channel.ErrorAuth},
		{Err: e(200, -220), Class: channel.ErrorAuth},
		{Err: e(200, -230), Class: channel.ErrorPolicy},
		{Err: e(200, -213), Class: channel.ErrorPolicy},
		{Err: e(200, -223), Class: channel.ErrorPolicy},
		{Err: e(200, -201), Class: channel.ErrorPermanent},
		{Err: e(200, -200), Class: channel.ErrorUnknown},
		{Err: e(502, 0), Class: channel.ErrorUnknown},
	}
}

// 04 mục 4: adapter Zalo qua đủ các luật chung (1)–(7) của channeltest.
func TestContract(t *testing.T) {
	t.Parallel()
	channeltest.RunContract(t, newHarness(t))
}
