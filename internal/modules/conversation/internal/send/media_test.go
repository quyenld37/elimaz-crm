package send_test

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/adapters/fake"
	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/access"
	"elimaz.com.vn/crm/internal/modules/conversation/internal/send"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/platform/webhooks"
	"elimaz.com.vn/crm/internal/testkit"
)

const (
	jpegHead = "\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01"
	mp4Head  = "\x00\x00\x00\x18ftypisom\x00\x00\x02\x00"
)

// HC-5: loại tệp nhận dạng theo các byte đầu; HEIC, AVIF, M4A, GIF, SVG, tệp ngắn bị từ chối.
func TestSniffMedia(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		head, kind string
		limit      int64
	}{
		"jpeg":      {jpegHead, "image", 500_000},
		"png":       {"\x89PNG\r\n\x1a\n\x00\x00\x00\x0d", "image", 500_000},
		"webp":      {"RIFF\x10\x00\x00\x00WEBPVP8 ", "image", 500_000},
		"mp4":       {mp4Head, "video", 15_000_000},
		"mov":       {"\x00\x00\x00\x14ftypqt  \x00\x00\x00\x00", "video", 15_000_000},
		"heic":      {"\x00\x00\x00\x18ftypheic\x00\x00\x00\x00", "", 0},
		"avif":      {"\x00\x00\x00\x18ftypavif\x00\x00\x00\x00", "", 0},
		"m4a":       {"\x00\x00\x00\x18ftypM4A \x00\x00\x00\x00", "", 0},
		"wav":       {"RIFF\x10\x00\x00\x00WAVEfmt ", "", 0},
		"gif":       {"GIF89a\x01\x00\x01\x00\x00\x00", "", 0},
		"svg":       {`<svg xmlns="http://www.w3.org/2000/svg">`, "", 0},
		"quá ngắn":  {"\xff\xd8\xff", "", 0},
		"tệp trống": {"", "", 0},
	} {
		typ, err := send.SniffMedia([]byte(c.head))
		if typ.Kind != c.kind || typ.MaxBytes != c.limit || errors.Is(err, send.ErrMediaType) != (c.kind == "") {
			t.Errorf("%s: %+v, %v; muốn %q tới %d", name, typ, err, c.kind, c.limit)
		}
	}
}

// upload chạy đủ đường tải một ảnh thử vào hội thoại conv: kiểm, đưa lên kênh, ghi mã.
func (e *env) upload(conv uuid.UUID) (send.Media, error) {
	e.t.Helper()
	target, err := inTx(e, func(tx pgx.Tx) (send.MediaTarget, error) {
		return send.CheckMedia(e.t.Context(), tx, e.env(), e.d.Keys, e.user, conv, e.clock.Now())
	})
	if err != nil {
		return send.Media{}, err
	}
	typ, err := send.SniffMedia([]byte(jpegHead))
	if err != nil {
		return send.Media{}, fmt.Errorf("nhận dạng tệp thử: %w", err)
	}
	id, err := target.Upload(e.t.Context(), typ, []byte(jpegHead))
	if err != nil {
		return send.Media{}, fmt.Errorf("tải tệp thử: %w", err)
	}
	return inTx(e, func(tx pgx.Tx) (send.Media, error) {
		return send.SaveMedia(e.t.Context(), tx, e.user, target, typ, id, int64(len(jpegHead)), e.clock.Now())
	})
}

func (e *env) mustUpload() uuid.UUID {
	e.t.Helper()
	m, err := e.upload(e.fakeConv)
	if err != nil {
		e.t.Fatalf("tải tệp: %v", err)
	}
	return m.ID
}

// mediaOf đọc mục đính kèm đầu tiên của tin id.
func (e *env) mediaOf(id uuid.UUID) (a struct{ Status, URL, MediaID, Type string }) {
	e.t.Helper()
	var raw []byte
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(e.t.Context(), `SELECT attachments -> 0 FROM conversation.messages WHERE id = $1`, id).Scan(&raw)
	})
	if err := json.Unmarshal(raw, &a); err != nil {
		e.t.Fatal(err)
	}
	return a
}

// HC-5: tải rồi gửi → kênh nhận đúng mã tệp, không chữ, không link ảnh; tin sent, mục đính kèm giữ mã tệp, chưa có link.
func TestMediaSend(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	id := e.mustUpload()
	m := e.mustSend(e.fakeConv, send.Input{MediaID: &id})
	if len(m.Attachments) != 1 || m.Attachments[0].Type != "image" || *m.Attachments[0].MediaID != id {
		t.Fatalf("đính kèm = %+v", m.Attachments)
	}
	e.drain()
	sent := e.chat.Sent()
	if len(sent) != 1 || sent[0].Command.ContentID != "content-1" || sent[0].Command.Text != "" || sent[0].Command.ImageURL != "" {
		t.Fatalf("kênh nhận %+v", sent)
	}
	if got := e.message(m.ID); got.Status != "sent" {
		t.Fatalf("tin = %+v", got)
	}
	if a := e.mediaOf(m.ID); a.Status != "pending" || a.MediaID != id.String() || a.URL != "" {
		t.Fatalf("mục đính kèm = %+v", a)
	}
	for _, in := range []send.Input{{MediaID: &id, Text: "a"}, {MediaID: &id, AttachmentFileID: &id}} {
		if _, err := e.send(e.fakeConv, in); !errors.Is(err, send.ErrInvalidInput) {
			t.Errorf("%+v: %v; muốn ErrInvalidInput", in, err)
		}
	}
}

// HC-5: kênh không nhận tệp thẳng (Facebook), hội thoại không có quyền → từ chối trước khi tải; lỗi của kênh đổi đúng loại.
func TestUploadMedia_Refused(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	if _, err := e.upload(e.fbConv); !errors.Is(err, send.ErrMediaUnsupported) {
		t.Errorf("kênh không nhận: %v", err)
	}
	if _, err := e.upload(uuid.New()); !errors.Is(err, access.ErrNotFound) {
		t.Errorf("hội thoại lạ: %v", err)
	}
	if n := len(e.chat.Media()); n != 0 {
		t.Fatalf("kênh nhận %d tệp trước khi kiểm", n)
	}
	for _, c := range []struct{ kenh, want error }{
		{fake.ErrPermanent, send.ErrAttachmentRejected},
		{fake.ErrPolicy, send.ErrAttachmentRejected},
		{fake.ErrRateLimited, db.ErrRetryLater},
		{fake.ErrNotSent, db.ErrRetryLater},
		{errors.New("lỗi lạ của kênh"), db.ErrRetryLater},
	} {
		e.chat.FailMedia(c.kenh)
		if _, err := e.upload(e.fakeConv); !errors.Is(err, c.want) || strings.Contains(err.Error(), c.kenh.Error()) {
			t.Errorf("kênh báo %v: %v; muốn %v, không chép lỗi của kênh", c.kenh, err, c.want)
		}
	}
	e.chat.FailMedia(fake.ErrAuth)
	_, err := e.upload(e.fakeConv)
	if na, ok := errors.AsType[*send.NotAllowedError](err); !ok || na.Reason != channel.DenyNoPermission {
		t.Errorf("token hỏng: %v", err)
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM conversation.outgoing_media`); n != 0 {
		t.Errorf("còn %d mã tệp sau các lần lỗi", n)
	}
}

// HC-5: mã tệp của hội thoại khác, mã không có → ErrNotFound, không tin, không lệnh.
func TestMediaSend_OtherConversation(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	id, unknown := e.mustUpload(), uuid.New()
	other := e.conversation(e.fakePage, "7000000000000002", time.Now().Add(-time.Hour))
	for conv, media := range map[uuid.UUID]uuid.UUID{other: id, e.fakeConv: unknown} {
		if _, err := e.send(conv, send.Input{MediaID: &media}); !errors.Is(err, access.ErrNotFound) {
			t.Errorf("gửi tệp lạ: %v; muốn ErrNotFound", err)
		}
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM conversation.messages`); n != 0 {
		t.Fatalf("có %d tin", n)
	}
}

// HC-5: RLS: tenant khác không đọc, không xóa được mã tệp.
func TestOutgoingMedia_OtherTenant(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	e.mustUpload()
	err := tenancy.WithTenant(t.Context(), e.staff.App, e.staff.Tenant(t, "B"), func(tx pgx.Tx) error {
		var n int
		if err := tx.QueryRow(t.Context(), `SELECT count(*) FROM conversation.outgoing_media`).Scan(&n); err != nil {
			return err //nolint:wrapcheck // test
		}
		tag, err := tx.Exec(t.Context(), `DELETE FROM conversation.outgoing_media`)
		if n != 0 || tag.RowsAffected() != 0 {
			t.Errorf("tenant B thấy %d, xóa %d dòng", n, tag.RowsAffected())
		}
		return err //nolint:wrapcheck // test
	})
	if err != nil {
		t.Fatal(err)
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM conversation.outgoing_media`); n != 1 {
		t.Fatalf("tenant A còn %d dòng, muốn 1", n)
	}
}

// HC-5: gửi khi mã đã quá hạn → tin failed media_expired, kênh không nhận gì, không tự gửi lại; câu báo đúng.
func TestMediaSend_Expired(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	id := e.mustUpload()
	e.exec(`UPDATE conversation.outgoing_media SET expires_at = now() - interval '1 second'`)
	m := e.mustSend(e.fakeConv, send.Input{MediaID: &id})
	e.drain()
	if got := e.message(m.ID); got.Status != "failed" || got.FailReason != "media_expired" {
		t.Fatalf("tin = %+v", got)
	}
	if n := len(e.chat.Sent()); n != 0 {
		t.Fatalf("kênh nhận %d tin", n)
	}
	for code, want := range map[string]string{
		"media_expired": "Tệp đã hết hạn, chọn lại tệp", "media_rejected": "Facebook không nhận tệp này",
	} {
		if got := send.FailReasonText(code); got != want {
			t.Errorf("%s: %q", code, got)
		}
	}
}

// HC-5: không rõ kênh đã nhận chưa → tin checking, lệnh in_doubt, chạy lại worker không gửi lần hai.
func TestMediaSend_Unknown(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	id := e.mustUpload()
	e.chat.SetSendBehavior("timeout_after_send")
	m := e.mustSend(e.fakeConv, send.Input{MediaID: &id})
	e.drain()
	e.drain()
	if status, _, _, _ := e.job(m.ID); status != "in_doubt" {
		t.Fatalf("lệnh = %s, muốn in_doubt", status)
	}
	if got := e.message(m.ID); got.Status == "sent" || got.Status == "failed" {
		t.Fatalf("tin = %+v", got)
	}
	if n := len(e.chat.Sent()); n != 1 {
		t.Fatalf("kênh nhận %d lần, muốn 1", n)
	}
}

// mediaEcho giao bản sao của tin mid như hỏi bù đọc về: không app, không metadata, có link của kênh.
func (e *env) mediaEcho(mid, url string) {
	e.t.Helper()
	p := channel.MessagePayload{
		PageID: fakePageEx, UserID: psid, MID: mid, IsEcho: true, SentAt: time.Now().UTC(),
		Attachments: []channel.AttachmentRef{{Type: "image", URL: url}},
	}
	body, err := json.Marshal(p)
	if err != nil {
		e.t.Fatal(err)
	}
	ev := webhooks.InboundEvent{
		Type: channel.EventMessageEcho, DedupeKey: "echo:" + uuid.NewString(), OrderKey: fake.Key + ":" + fakePageEx + ":" + psid,
		OccurredAt: p.SentAt, Payload: body,
	}
	if err := tenancy.WithTenant(e.t.Context(), e.staff.App, e.tenant, func(tx pgx.Tx) error {
		_, err := webhooks.EnqueueInbound(e.t.Context(), tx, queue.NewQueue(), e.tenant, fake.Key, ev, time.Now().UTC(), webhooks.ViaWebhook)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	testkit.DrainDue(e.t, e.staff.Owner, e.inboundOnly)
}

// HC-5: link xem lại lấy từ bản sao của tin, dù bản sao tới trước hay sau lúc lệnh gửi ghi xong; vẫn một dòng tin; bản
// sao lặp lại không đổi link đã có.
func TestMediaSend_EchoKeepsLink(t *testing.T) {
	t.Parallel()
	const link = "https://content.test/anh-1"
	for name, before := range map[string]bool{"tới trước": true, "tới sau": false} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			e := newEnv(t)
			id := e.mustUpload()
			m := e.mustSend(e.fakeConv, send.Input{MediaID: &id})
			if before {
				e.mediaEcho("fakechat-1", link)
				e.drain()
			} else {
				e.drain()
				base := e.signals(e.fakeConv)
				e.mediaEcho("fakechat-1", link)
				if e.signals(e.fakeConv) != base+1 {
					t.Error("có link mà không báo màn hình")
				}
			}
			e.mediaEcho("fakechat-1", "https://content.test/khac")
			if a := e.mediaOf(m.ID); a.Status != "link" || a.URL != link || a.MediaID != id.String() || a.Type != "image" {
				t.Fatalf("mục đính kèm = %+v", a)
			}
			if got := e.message(m.ID); got.Status != "sent" || got.ExternalID != "fakechat-1" || got.Origin != "staff" {
				t.Fatalf("tin = %+v", got)
			}
			if n := e.rowsWithMID(e.fakePage, "fakechat-1"); n != 1 {
				t.Fatalf("%d dòng mang mid, muốn 1", n)
			}
		})
	}
}

// Tin chữ của CRM không nhận link từ bản sao tới sau.
func TestMediaSend_EchoLeavesTextAlone(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	m := e.mustSend(e.fakeConv, send.Input{Text: textHello})
	e.drain()
	e.mediaEcho("fakechat-1", "https://content.test/la")
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM conversation.messages WHERE id = $1 AND attachments = '[]'`, m.ID); n != 1 {
		t.Fatal("tin chữ bị đổi đính kèm")
	}
}

// HC-5: gửi lại tin chưa gửi được khi mã còn hạn → tin mới dùng lại mã, không tải tệp lần hai.
func TestMediaSend_ResendReusesID(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	id := e.mustUpload()
	e.chat.SetSendBehavior("fail_before_send")
	m := e.mustSend(e.fakeConv, send.Input{MediaID: &id})
	e.drain()
	e.expireJob(m.ID)
	if got := e.message(m.ID); got.Status != "expired" {
		t.Fatalf("tin đầu = %+v", got)
	}
	e.chat.SetSendBehavior("ok")
	res := e.mustResend(m.ID)
	e.drain()
	if a := e.mediaOf(res.Message.ID); a.MediaID != id.String() || a.Status != "pending" {
		t.Fatalf("mục đính kèm tin mới = %+v", a)
	}
	sent := e.chat.Sent()
	if len(sent) != 1 || sent[0].Command.ContentID != "content-1" || len(e.chat.Media()) != 1 {
		t.Fatalf("kênh nhận %+v, %d tệp", sent, len(e.chat.Media()))
	}
}

// HC-5: ảnh trong kho gửi biến thể JPEG lớn nhất còn trong 500.000 byte; mọi biến thể đều lớn hơn → biến thể nhẹ nhất.
func TestSendImage_VariantWithinLimit(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		small, big int
		want       string
	}{
		"cỡ lớn quá hạn":  {400_000, 500_001, "/v1/640.jpeg"},
		"cỡ lớn vừa đúng": {400_000, 500_000, "/v1/1280.jpeg"},
		"đều quá hạn":     {600_000, 900_000, "/v1/640.jpeg"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			e := newEnv(t)
			img, sha := e.addImage(e.tenant, send.OutgoingImagePurpose, "ready")
			e.exec(`UPDATE platform.file_variants SET size_bytes = CASE width WHEN 640 THEN $1::int ELSE $2::int END WHERE file_id = $3`,
				c.small, c.big, img)
			e.mustSend(e.fakeConv, send.Input{AttachmentFileID: &img})
			e.drain()
			sent := e.chat.Sent()
			if want := filesBase + "/img/" + sha + c.want; len(sent) != 1 || sent[0].Command.ImageURL != want {
				t.Fatalf("kênh nhận %+v, muốn %s", sent, want)
			}
		})
	}
}

// HC-5: lịch dọn xóa mã tệp ghi quá 7 ngày, giữ dòng mới hơn.
func TestMediaCleanup(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	old, kept := e.mustUpload(), e.mustUpload()
	now := time.Now().UTC().Truncate(time.Second)
	e.clock.Freeze(now)
	e.exec(`UPDATE conversation.outgoing_media SET created_at = $1 WHERE id = $2`, now.Add(-7*24*time.Hour-time.Second), old)
	e.exec(`UPDATE conversation.outgoing_media SET created_at = $1 WHERE id = $2`, now.Add(-7*24*time.Hour), kept)
	for _, h := range send.Parts(e.d).Jobs {
		if h.Kind().Name != "task."+send.MediaCleanupSchedule {
			continue
		}
		out, err := inTx(e, func(tx pgx.Tx) (json.RawMessage, error) {
			return h.Handle(t.Context(), queue.Job{TenantID: &e.tenant}, tx)
		})
		if err != nil || string(out) != `{"deleted":1}` {
			t.Fatalf("dọn = %s, %v", out, err)
		}
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM conversation.outgoing_media WHERE id = $1`, kept); n != 1 {
		t.Fatal("dòng đúng 7 ngày phải còn")
	}
	if n := e.staff.CountIn(t, e.tenant, `SELECT count(*) FROM conversation.outgoing_media`); n != 1 {
		t.Fatalf("còn %d dòng, muốn 1", n)
	}
}
