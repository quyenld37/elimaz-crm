package httpapi

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/adapters/cfaccess/cfaccesstest"
	"elimaz.com.vn/crm/internal/adapters/fake"
	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/realtime/realtimetest"
)

const (
	testJPEG = "\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01"
	testMP4  = "\x00\x00\x00\x18ftypisom\x00\x00\x02\x00"
	// mediaMark nằm trong nội dung tệp thử: không được xuất hiện ở log, câu trả lời, database.
	mediaMark = "NOI-DUNG-TEP-MAT"
)

// mediaAPIEnv là chatAPIEnv có Page A trên kênh giả nhận tệp thẳng, đã bật gửi, có token, khách nhắn 1 giờ trước.
type mediaAPIEnv struct {
	*chatAPIEnv

	chat *fake.Chat
	logs *bytes.Buffer
	d    Deps
}

func newMediaAPIEnv(t *testing.T) *mediaAPIEnv {
	t.Helper()
	e := &mediaAPIEnv{chatAPIEnv: newChatAPIEnv(t), chat: fake.New(strings.Repeat("a", 32)), logs: &bytes.Buffer{}}
	reg, err := channel.NewRegistry(e.chat)
	if err != nil {
		t.Fatal(err)
	}
	kr, err := fieldcrypt.ParseKeyring(logging.Secret("k1:" + base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{5}, 32))))
	if err != nil {
		t.Fatal(err)
	}
	e.exec(`UPDATE channel.channel_accounts SET channel = $1, send_mode = 'enabled' WHERE id = $2`, fake.Key, e.pageA)
	e.exec(`UPDATE conversation.conversations SET last_customer_message_at = $1 WHERE id = $2`, e.now.Add(-time.Hour), e.convA)
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		return channel.StoreCredentials(t.Context(), tx, kr, e.pageA, "fake-token-hc5", channel.TokenPageUser)
	})
	e.d = testServerDeps(t, e.staff, e.keys, 0)
	e.d.Realtime, e.d.Now, e.d.Channels, e.d.ChannelKeys = &realtimetest.RecordingBus{}, func() time.Time { return e.now }, reg, kr
	e.d.Logger = slog.New(slog.NewJSONHandler(&lockedBuffer{buf: e.logs}, nil))
	e.d.mediaSlots = make(chan struct{}, maxMediaUploads)
	e.srv = NewServer(e.d)
	return e
}

func (e *mediaAPIEnv) path() string { return "/api/v1/conversations/" + e.convA.String() + "/media" }

// upload gửi body làm thân tệp bằng nhân viên email; length < 0: không khai Content-Length.
func (e *mediaAPIEnv) upload(email, key string, body io.Reader, length int64) *httptest.ResponseRecorder {
	req := httptest.NewRequestWithContext(context.Background(), http.MethodPost, e.path(), body)
	req.ContentLength = length
	req.Header.Set("Cf-Access-Jwt-Assertion", e.keys.Sign(cfaccesstest.AccessClaims{Email: email, AUD: testAUD, MFA: []string{"mfa"}}))
	req.Header.Set("Origin", testOrigin)
	req.Header.Set("Content-Type", "application/octet-stream")
	req.Header.Set("Idempotency-Key", key)
	rec := httptest.NewRecorder()
	e.srv.ServeHTTP(rec, req)
	return rec
}

func (e *mediaAPIEnv) uploadBytes(b []byte) *httptest.ResponseRecorder {
	return e.upload(chatSaleA, uuid.NewString(), bytes.NewReader(b), int64(len(b)))
}

// fileOf là tệp thử dài n byte bắt đầu bằng head.
func fileOf(head string, n int) []byte {
	b := make([]byte, n)
	copy(b, head)
	return b
}

// unread báo lỗi khi thân bị đọc: yêu cầu phải bị từ chối trước đó.
type unread struct{ t *testing.T }

func (u unread) Read([]byte) (int, error) {
	u.t.Error("đọc thân tệp trước khi từ chối")
	return 0, errors.New("không được đọc")
}

// HC-5: ảnh tới 500.000 byte, video tới 15.000.000 byte; quá → 413 kể cả khi không khai Content-Length; sai loại → 422;
// lần bị từ chối không gọi kênh.
func TestUploadMedia_Limits(t *testing.T) {
	t.Parallel()
	e := newMediaAPIEnv(t)
	for _, c := range []struct {
		name string
		body []byte
		code int
		err  string
	}{
		{"ảnh vừa đúng", fileOf(testJPEG, 500_000), http.StatusCreated, ""},
		{"ảnh quá 1 byte", fileOf(testJPEG, 500_001), http.StatusRequestEntityTooLarge, codeBodyTooLarge},
		{"video vừa đúng", fileOf(testMP4, 15_000_000), http.StatusCreated, ""},
		{"video quá 1 byte", fileOf(testMP4, 15_000_001), http.StatusRequestEntityTooLarge, codeBodyTooLarge},
		{"sai loại", fileOf("GIF89a", 100), http.StatusUnprocessableEntity, codeFileTypeNotAllowed},
		{"trống", nil, http.StatusUnprocessableEntity, codeFileTypeNotAllowed},
	} {
		before := len(e.chat.Media())
		expect(t, c.name, e.uploadBytes(c.body), c.code, c.err)
		want := 0
		if c.err == "" {
			want = 1
		}
		if n := len(e.chat.Media()) - before; n != want {
			t.Errorf("%s: kênh nhận %d tệp, muốn %d", c.name, n, want)
		}
	}
	over := fileOf(testJPEG, 500_001)
	expect(t, "không khai cỡ", e.upload(chatSaleA, uuid.NewString(), bytes.NewReader(over), -1), http.StatusRequestEntityTooLarge, codeBodyTooLarge)
	got := e.chat.Media()
	if len(got) != 2 || got[0].Size != 500_000 || got[0].Kind != "image" || got[0].Name != "anh.jpg" ||
		got[1].Size != 15_000_000 || got[1].Kind != "video" || got[1].Name != "video.mp4" {
		t.Fatalf("kênh nhận %+v", got)
	}
}

// HC-5: tải rồi gửi qua HTTP; câu trả lời có mediaId, loại, hạn 1 giờ; không tệp nào vào platform.files.
func TestUploadMedia_NothingStored(t *testing.T) {
	t.Parallel()
	e := newMediaAPIEnv(t)
	got := mustOK(t, "uploadConversationMedia", e.uploadBytes(fileOf(testJPEG, 2000)), http.StatusCreated)
	if got["kind"] != "image" || got["expiresAt"] != e.now.Add(time.Hour).Format(time.RFC3339) {
		t.Fatalf("câu trả lời = %v", got)
	}
	id, _ := got["mediaId"].(string)
	msg := mustOK(t, "sendMessage", e.send(http.MethodPost, "/api/v1/conversations/"+e.convA.String()+"/messages", chatSaleA,
		`{"mediaId":"`+id+`"}`), http.StatusCreated)
	if msg["sendStatus"] != "queued" || e.sendJobs() != 1 {
		t.Fatalf("tin = %v, %d lệnh", msg, e.sendJobs())
	}
	if n := e.count(`SELECT count(*) FROM platform.files`); n != 0 {
		t.Fatalf("platform.files có %d dòng", n)
	}
	if n := e.count(`SELECT count(*) FROM conversation.outgoing_media WHERE size = 2000 AND kind = 'image'`); n != 1 {
		t.Fatalf("outgoing_media có %d dòng đúng, muốn 1", n)
	}
	expect(t, "tệp lạ", e.send(http.MethodPost, "/api/v1/conversations/"+e.convA.String()+"/messages", chatSaleA,
		`{"mediaId":"`+uuid.NewString()+`"}`), http.StatusNotFound, "")
}

// HC-5: gọi lại cùng khóa → câu cũ, kênh nhận đúng một tệp; cùng khóa khác tệp → không tải.
func TestUploadMedia_Idempotent(t *testing.T) {
	t.Parallel()
	e := newMediaAPIEnv(t)
	call := func(b []byte) *httptest.ResponseRecorder {
		return e.upload(chatSaleA, "tai-tep-1", bytes.NewReader(b), int64(len(b)))
	}
	first, again := call(fileOf(testJPEG, 100)), call(fileOf(testJPEG, 100))
	if first.Code != http.StatusCreated || again.Code != first.Code || again.Body.String() != first.Body.String() {
		t.Fatalf("lần đầu %d %s, lần hai %d %s", first.Code, first.Body, again.Code, again.Body)
	}
	if other := call(fileOf(testJPEG, 101)); other.Code == http.StatusCreated {
		t.Errorf("cùng khóa, tệp khác: %d %s", other.Code, other.Body)
	}
	if n := len(e.chat.Media()); n != 1 {
		t.Fatalf("kênh nhận %d tệp, muốn 1", n)
	}
}

// refused đòi lần tải bị từ chối code khi chưa đọc thân, không gọi kênh.
func (e *mediaAPIEnv) refused(name, email string, status int, code string) *httptest.ResponseRecorder {
	e.t.Helper()
	rec := e.upload(email, uuid.NewString(), unread{e.t}, 1000)
	expect(e.t, name, rec, status, code)
	if n := len(e.chat.Media()); n != 0 {
		e.t.Errorf("%s: kênh nhận %d tệp", name, n)
	}
	return rec
}

// HC-5: Page chỉ xem, người chỉ có quyền khác → từ chối khi chưa đọc thân.
func TestUploadMedia_ReadOnly(t *testing.T) {
	t.Parallel()
	e := newMediaAPIEnv(t)
	e.refused("không có quyền", chatCustomerOnly, http.StatusForbidden, "")
	e.exec(`UPDATE channel.channel_accounts SET send_mode = 'read_only' WHERE id = $1`, e.pageA)
	e.refused("chỉ xem", chatSaleA, http.StatusConflict, "channel_read_only")
}

// HC-5: khách nhắn quá 7 ngày trước → 409 send_not_allowed kèm denyReason window_closed khi chưa đọc thân, không gọi kênh.
func TestUploadMedia_WindowClosed(t *testing.T) {
	t.Parallel()
	e := newMediaAPIEnv(t)
	e.exec(`UPDATE conversation.conversations SET last_customer_message_at = $1 WHERE id = $2`, e.now.Add(-8*24*time.Hour), e.convA)
	rec := e.refused("hết cửa sổ", chatSaleA, http.StatusConflict, "")
	var body map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body["error"] != "send_not_allowed" || body["denyReason"] != "window_closed" {
		t.Errorf("thân = %v", body)
	}
}

// HC-5: đủ 4 tệp đang đi qua → 503 retry_later kèm Retry-After khi chưa đọc thân; trả chỗ thì nhận lại.
func TestUploadMedia_Slots(t *testing.T) {
	t.Parallel()
	e := newMediaAPIEnv(t)
	for range maxMediaUploads {
		e.d.mediaSlots <- struct{}{}
	}
	e.refused("hết chỗ", chatSaleA, http.StatusServiceUnavailable, codeRetryLater)
	<-e.d.mediaSlots
	for range 2 { // lần trước phải trả chỗ
		expect(t, "còn một chỗ", e.uploadBytes(fileOf(testJPEG, 100)), http.StatusCreated, "")
	}
}

// HC-5: kênh chưa bật nhận tệp thẳng → 422 media_not_supported, danh sách kênh báo mediaUpload = false.
func TestUploadMedia_NotSupported(t *testing.T) {
	t.Parallel()
	e := newMediaAPIEnv(t)
	reg, err := channel.NewRegistry(noMedia{e.chat})
	if err != nil {
		t.Fatal(err)
	}
	e.d.Channels = reg
	e.srv = NewServer(e.d)
	e.refused("chưa bật", chatSaleA, http.StatusUnprocessableEntity, codeMediaNotSupported)
}

// noMedia là kênh giả có MediaUploader nhưng tính năng đang tắt (như Pancake khi PANCAKE_MEDIA_ENABLED tắt).
type noMedia struct{ *fake.Chat }

func (noMedia) Features() channel.Features { return channel.Features{} }

// HC-5: nội dung tệp, token, câu lỗi của kênh không vào log, câu trả lời, database (cả khi kênh lỗi); log có loại, cỡ.
func TestUploadMedia_NoLeak(t *testing.T) {
	t.Parallel()
	e := newMediaAPIEnv(t)
	body := []byte(testJPEG + mediaMark)
	replies := e.uploadBytes(body).Body.String()
	for _, err := range []error{fake.ErrPermanent, errors.New("kenh-tra-loi " + mediaMark)} {
		e.chat.FailMedia(err)
		replies += e.uploadBytes(body).Body.String()
	}
	logs := e.logs.String()
	for _, bad := range []string{mediaMark, "fake-token-hc5", "content-1", "kenh-tra-loi"} {
		if strings.Contains(logs, bad) || strings.Contains(replies, bad) {
			t.Errorf("log hay câu trả lời lộ %q", bad)
		}
	}
	if !strings.Contains(logs, `"kind":"image"`) || !strings.Contains(logs, `"size":`) {
		t.Errorf("log thiếu loại, cỡ: %s", logs)
	}
	if n := e.count(`SELECT (SELECT count(*) FROM identity.audit_logs a WHERE a::text LIKE '%' || $1 || '%')
		+ (SELECT count(*) FROM conversation.outgoing_media m WHERE m::text LIKE '%' || $1 || '%')
		+ (SELECT count(*) FROM platform.idempotency_keys k WHERE k::text LIKE '%' || $1 || '%')`, mediaMark); n != 0 {
		t.Errorf("%d dòng database có nội dung tệp", n)
	}
}
