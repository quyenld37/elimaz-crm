package zalo_test

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"

	"elimaz.com.vn/crm/internal/adapters/zalo"
	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/channel/channeltest"
)

func mustRead(name string) []byte {
	b, err := os.ReadFile(filepath.Join("testdata", name))
	if err != nil {
		panic(err)
	}
	return b
}

// timestampOf đọc trường timestamp của gói (chữ ký dùng chính trường này).
func timestampOf(raw []byte) string {
	var h struct {
		Timestamp string `json:"timestamp"`
	}
	_ = json.Unmarshal(raw, &h)
	return h.Timestamp
}

func signHeader(raw []byte) map[string][]string {
	return map[string][]string{http.CanonicalHeaderKey(zalo.SignatureHeader): {zalo.Sign(raw, testAppID, testSecret, timestampOf(raw))}}
}

const order = testOA + ":" + testUser

// fixtureWants: mỗi fixture webhook (mẫu theo tài liệu webhook của Zalo) và sự kiện chuẩn hóa mong đợi.
func fixtureWants() map[string][]channeltest.ExpectedEvent {
	return map[string][]channeltest.ExpectedEvent{
		"user_send_text.json":  {{Type: channel.EventMessageReceived, DedupeKey: "zalo:msg:96d3cdf3af150460909", OrderKey: order, RouteKey: testOA}},
		"user_send_image.json": {{Type: channel.EventMessageReceived, DedupeKey: "zalo:msg:a1b2c3d4e5f60708", OrderKey: order, RouteKey: testOA}},
		"oa_send_text.json":    {{Type: channel.EventMessageEcho, DedupeKey: "zalo:echo:465928106db72e8cba7", OrderKey: order, RouteKey: testOA}},
		"oa_send_admin.json":   {{Type: channel.EventMessageEcho, DedupeKey: "zalo:echo:ff00ee11dd22cc33", OrderKey: order, RouteKey: testOA}},
		"user_received.json":   {{Type: channel.EventMessageDelivered, DedupeKey: "zalo:delivered:465928106db72e8cba7", OrderKey: order, RouteKey: testOA}},
		"user_seen.json": {{
			Type: channel.EventMessageRead, DedupeKey: "zalo:read:465928106db72e8cba7,ff00ee11dd22cc33", OrderKey: order, RouteKey: testOA,
		}},
		"user_reacted.json": {{
			Type: channel.EventMessageReaction, DedupeKey: "zalo:react:465928106db72e8cba7:" + testUser + ":/-heart:1764842610000",
			OrderKey: order, RouteKey: testOA,
		}},
	}
}

func splitOne(t *testing.T, name string) (webhooks0 channel.MessagePayload, ev struct {
	Type       string
	OccurredAt time.Time
	RouteKind  string
},
) {
	t.Helper()
	res, err := newHarness(t).ch.Split(mustRead(name))
	if err != nil || len(res.Events) != 1 {
		t.Fatalf("%s: %v, %d sự kiện", name, err, len(res.Events))
	}
	e := res.Events[0]
	ev.Type, ev.OccurredAt, ev.RouteKind = e.Type, e.OccurredAt, e.Route.Kind
	_ = json.Unmarshal(e.Payload, &webhooks0)
	return webhooks0, ev
}

// Tin khách: OA là Page, khách là người gửi, chữ, giờ mili giây, tuyến zalo_oa; ảnh thành AttachmentRef image, trả
// lời tin cũ thành ReplyToMID.
func TestSplit_UserSend(t *testing.T) {
	t.Parallel()
	p, ev := splitOne(t, "user_send_text.json")
	if p.PageID != testOA || p.UserID != testUser || p.Text != "Váy này còn size M không shop?" || p.IsEcho ||
		!p.SentAt.Equal(time.UnixMilli(1764842400000)) || ev.RouteKind != zalo.RouteKind ||
		!ev.OccurredAt.Equal(p.SentAt) {
		t.Errorf("tin chữ: %+v %+v", p, ev)
	}
	p, _ = splitOne(t, "user_send_image.json")
	if len(p.Attachments) != 1 || p.Attachments[0].Type != "image" || p.Attachments[0].URL != "https://photo-zmp3.zmdcdn.me/i.jpg" ||
		p.ReplyToMID != "96d3cdf3af150460909" {
		t.Errorf("tin ảnh: %+v", p)
	}
}

// Tin OA gửi: không admin_id (Open API, tức CRM) → EchoAppID = app; có admin_id (OA Manager) → EchoAppID rỗng.
func TestSplit_OASend(t *testing.T) {
	t.Parallel()
	p, _ := splitOne(t, "oa_send_text.json")
	if !p.IsEcho || p.PageID != testOA || p.UserID != testUser || p.EchoAppID != testAppID || p.MID != "465928106db72e8cba7" {
		t.Errorf("tin qua API: %+v", p)
	}
	p, _ = splitOne(t, "oa_send_admin.json")
	if !p.IsEcho || p.EchoAppID != "" || p.Text != "Shop gửi bảng size ạ" {
		t.Errorf("tin từ OA Manager: %+v", p)
	}
}

// Gói không đọc được hay thiếu event_name → lỗi; loại chưa xử lý (follow) → Skipped, không lỗi.
func TestSplit_Bad(t *testing.T) {
	t.Parallel()
	ch := newHarness(t).ch
	for _, raw := range []string{`{`, `{"app_id":"1"}`} {
		if _, err := ch.Split([]byte(raw)); err == nil {
			t.Errorf("%s: mong lỗi", raw)
		}
	}
	res, err := ch.Split(mustRead("follow.json"))
	if err != nil || len(res.Events) != 0 || res.Skipped["follow"] != 1 {
		t.Errorf("follow: %+v %v", res, err)
	}
}

// Chữ ký: hex (thường, hoa), base64, có hay không "mac=" đều nhận; sai bí mật, thiếu header, thiếu timestamp → sai.
func TestVerifySignature(t *testing.T) {
	t.Parallel()
	ch := newHarness(t).ch
	raw := mustRead("user_send_text.json")
	good := zalo.Sign(raw, testAppID, testSecret, "1764842400000")
	for _, v := range []string{good, "mac=" + good, "mac = " + good, upper(good), b64(good)} {
		if !ch.VerifySignature(raw, hdr(v)) {
			t.Errorf("chữ ký %q phải đúng", v)
		}
	}
	for _, h := range []http.Header{
		hdr(zalo.Sign(raw, testAppID, "khác", "1764842400000")), hdr(zalo.Sign(raw, testAppID, testSecret, "1")), {},
	} {
		if ch.VerifySignature(raw, h) {
			t.Errorf("chữ ký %v phải sai", h)
		}
	}
	if ch.VerifySignature([]byte(`{"event_name":"x"}`), hdr(good)) {
		t.Error("thiếu timestamp phải sai")
	}
	noSecret := zalo.New(zalo.Options{AppID: testAppID})
	if noSecret.VerifySignature(raw, hdr(good)) {
		t.Error("chưa có OA Secret Key phải sai")
	}
}

// hdr là header có chữ ký v (tên header dạng chuẩn như máy chủ HTTP nhận).
func hdr(v string) http.Header {
	h := http.Header{}
	h.Set(zalo.SignatureHeader, v)
	return h
}
