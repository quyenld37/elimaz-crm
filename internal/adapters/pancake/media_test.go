package pancake_test

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"mime"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"elimaz.com.vn/crm/internal/adapters/pancake"
	"elimaz.com.vn/crm/internal/modules/channel"
)

// HC-5: UploadMedia gửi đúng một phần "file" mang nguyên byte và tên trung tính, Content-Length đúng; chạy quá hạn chung
// của client vẫn xong (hạn riêng); Pancake từ chối → lỗi vĩnh viễn.
func TestUploadMedia(t *testing.T) {
	f, a := newFake(t)
	acc, cred := target()
	data := bytes.Repeat([]byte("video-thu-"), 1000)
	f.set("slow")
	id, err := a.UploadMedia(t.Context(), acc, cred, "video", "video.mp4", data)
	if err != nil || id != "content-1" {
		t.Fatalf("tải = %q, %v", id, err)
	}
	u := f.uploads[0]
	_, params, err := mime.ParseMediaType(u.contentType)
	if err != nil || u.length != int64(len(u.body)) {
		t.Fatalf("Content-Type %q (%v), Content-Length %d, thân %d", u.contentType, err, u.length, len(u.body))
	}
	mr := multipart.NewReader(bytes.NewReader(u.body), params["boundary"])
	part, err := mr.NextPart()
	if err != nil {
		t.Fatal(err)
	}
	got, err := io.ReadAll(part)
	if err != nil || part.FormName() != "file" || part.FileName() != "video.mp4" || !bytes.Equal(got, data) {
		t.Fatalf("phần tệp = %s/%s, %d byte, %v", part.FormName(), part.FileName(), len(got), err)
	}
	if _, err := mr.NextPart(); err != io.EOF {
		t.Fatalf("còn phần thứ hai: %v", err)
	}
	f.set("reject")
	if _, err := a.UploadMedia(t.Context(), acc, cred, "video", "video.mp4", data); a.ClassifyError(err) != channel.ErrorPermanent {
		t.Fatalf("bị từ chối: %v", err)
	}
}

// Phần tệp mang đúng loại: thử thật 28/12/2026, video gửi với application/octet-stream bị Facebook từ chối.
func TestUploadMedia_ContentType(t *testing.T) {
	f, a := newFake(t)
	acc, cred := target()
	names := map[string]string{
		"anh.jpg": "image/jpeg", "anh.JPEG": "image/jpeg", "anh.png": "image/png", "anh.webp": "image/webp",
		"video.mp4": "video/mp4", "video.mov": "video/quicktime", "la.bin": "application/octet-stream",
	}
	for name, want := range names {
		if _, err := a.UploadMedia(t.Context(), acc, cred, "", name, []byte("x")); err != nil {
			t.Fatal(err)
		}
		u := f.uploads[len(f.uploads)-1]
		_, params, err := mime.ParseMediaType(u.contentType)
		if err != nil {
			t.Fatal(err)
		}
		part, err := multipart.NewReader(bytes.NewReader(u.body), params["boundary"]).NextPart()
		if err != nil {
			t.Fatal(err)
		}
		if got := part.Header.Get("Content-Type"); got != want || part.FileName() != name {
			t.Errorf("%s: loại %q, tên %q; muốn %q", name, got, part.FileName(), want)
		}
	}
}

// HC-5: tệp đã tải → content_ids, không kèm message, không tải lại; Pancake báo tệp không dùng được → media_rejected.
func TestSendContentID(t *testing.T) {
	f, a := newFake(t)
	acc, cred := target()
	cmd := channel.OutboundCommand{Purpose: channel.PurposeMessage, RecipientID: psid, ContentID: "content-9", Mode: channel.SendStandard}
	out, err := a.Send(t.Context(), acc, cred, cmd)
	if err != nil || out.Status != channel.OutcomeSent {
		t.Fatalf("gửi: %+v, %v", out, err)
	}
	if want := `{"action":"reply_inbox","content_ids":["content-9"]}`; f.bodies[0] != want || len(f.uploads) != 0 {
		t.Fatalf("thân = %s; %d lần tải", f.bodies[0], len(f.uploads))
	}
	f.set("reject")
	if out, _ := a.Send(t.Context(), acc, cred, cmd); out.Status != channel.OutcomeRejected || out.Reason != channel.DenyMediaRejected {
		t.Fatalf("bị từ chối: %+v", out)
	}
}

// HC-5: ảnh trong kho quá 500.000 byte không được đưa lên Pancake; đúng 500.000 byte thì gửi.
func TestSendImage_SizeLimit(t *testing.T) {
	sizes := map[string]int{"/files/vua.jpg": 500_000, "/files/qua.jpg": 500_001}
	img := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write(make([]byte, sizes[r.URL.Path]))
	}))
	t.Cleanup(img.Close)
	_, a := newFakeImages(t, img.URL+"/files")
	acc, cred := target()
	for path, want := range map[string]channel.OutcomeStatus{"/files/vua.jpg": channel.OutcomeSent, "/files/qua.jpg": channel.OutcomeRejected} {
		out, _ := a.Send(t.Context(), acc, cred, channel.OutboundCommand{
			Purpose: channel.PurposeMessage, RecipientID: psid, ImageURL: img.URL + path, Mode: channel.SendStandard,
		})
		if out.Status != want {
			t.Errorf("%s: %+v; muốn %s", path, out, want)
		}
	}
}

// HC-5: đường tải tệp thẳng tắt mặc định, chỉ bật bằng MediaEnabled.
func TestFeatures_MediaOffByDefault(t *testing.T) {
	if pancake.New(pancake.Options{}).Features().MediaUpload || !pancake.New(pancake.Options{MediaEnabled: true}).Features().MediaUpload {
		t.Fatal("MediaUpload phải theo MediaEnabled, mặc định tắt")
	}
}

// Video khách nhận hay shop gửi: Pancake để ảnh bìa ở url, tệp xem được ở video_data.url (thấy thật 29/12/2026).
func TestVideoAttachment_PlayableURL(t *testing.T) {
	a := pancake.New(pancake.Options{})
	for name, tc := range map[string]struct{ att, want string }{
		"có video_data":    {`[{"type":"video","url":"https://content.pancake.vn/bia.jpg","video_data":{"url":"https://video.xx.fbcdn.net/v.mp4"}}]`, "https://video.xx.fbcdn.net/v.mp4"},
		"không video_data": {`[{"type":"video","url":"https://content.pancake.vn/v.mp4"}]`, "https://content.pancake.vn/v.mp4"},
		"video_data null":  {`[{"type":"video","url":"https://content.pancake.vn/v.mp4","video_data":null}]`, "https://content.pancake.vn/v.mp4"},
	} {
		t.Run(name, func(t *testing.T) {
			r, err := a.Split(hook(page, "INBOX", "m_v", "", tc.att))
			if err != nil || len(r.Events) != 1 {
				t.Fatalf("Split = %+v, %v", r, err)
			}
			var m channel.MessagePayload
			if err := json.Unmarshal(r.Events[0].Payload, &m); err != nil {
				t.Fatal(err)
			}
			if len(m.Attachments) != 1 || m.Attachments[0].Type != "video" || m.Attachments[0].URL != tc.want {
				t.Fatalf("tệp = %+v, muốn %s", m.Attachments, tc.want)
			}
		})
	}
}

// Lỗi tải tệp mang nhãn ngắn để ghi log: mã Pancake trả, hay lý do khi không có mã; không kèm lời của Pancake.
func TestAPIError_Label(t *testing.T) {
	for want, e := range map[string]*pancake.APIError{
		"upload_failed": {HTTPStatus: http.StatusOK, Code: "upload_failed", Message: "nội dung riêng"},
		"http_502":      {HTTPStatus: http.StatusBadGateway, Message: "Bad Gateway"},
		"transport":     {Sent: pancake.MaybeSent, Message: "hết hạn"},
		"not_sent":      {Sent: pancake.NotSent, Message: "mất mạng"},
	} {
		if got := e.Label(); got != want {
			t.Errorf("nhãn = %q; muốn %q", got, want)
		}
	}
}

// Gửi tin có tệp được chờ lâu hơn hạn chung: Pancake đưa tệp sang Facebook xong mới trả lời (thử thật 29/12/2026: video
// 8,3 MB quá 15 giây). Tin chữ vẫn theo hạn chung.
func TestSend_MediaWaitsLonger(t *testing.T) {
	f, a := newFake(t)
	acc, cred := target()
	f.set("slow")
	cmd := channel.OutboundCommand{Purpose: channel.PurposeMessage, RecipientID: psid, ContentID: "content-1"}
	if out, err := a.Send(t.Context(), acc, cred, cmd); err != nil || out.Status != channel.OutcomeSent {
		t.Errorf("tệp: %+v, %v; muốn sent", out, err)
	}
	cmd.ContentID, cmd.Text = "", "alo"
	if out, _ := a.Send(t.Context(), acc, cred, cmd); out.Status != channel.OutcomeUnknown {
		t.Errorf("chữ: %+v; muốn unknown khi quá hạn chung", out)
	}
}

// Hết hạn chờ thì Send trả "không rõ" ngay, lời gọi gửi tệp vẫn chạy nốt ở nền (CRM ngắt sớm thì khách không nhận được
// video, thử thật 29/12/2026) và kết quả được ghi log, không kèm token.
func TestSend_MediaFinishesInBackground(t *testing.T) {
	f, _ := newFake(t)
	log := make(logLines, 1)
	a := pancake.New(pancake.Options{BaseURL: f.srv.URL, Logger: slog.New(slog.NewTextHandler(log, nil))})
	acc, cred := target()
	f.set("slow") // trả lời sau 450 ms
	ctx, cancel := context.WithTimeout(t.Context(), 100*time.Millisecond)
	defer cancel()
	start := time.Now()
	out, err := a.Send(ctx, acc, cred, channel.OutboundCommand{Purpose: channel.PurposeMessage, RecipientID: psid, ContentID: "content-1"})
	if err != nil || out.Status != channel.OutcomeUnknown {
		t.Errorf("%+v, %v; muốn unknown", out, err)
	}
	if d := time.Since(start); d > 400*time.Millisecond {
		t.Errorf("Send chờ %v; muốn trả ngay khi hết hạn", d)
	}
	select {
	case line := <-log:
		if !strings.Contains(line, "ok=true") || strings.Contains(line, tok) {
			t.Errorf("log = %q; muốn ok=true, không token", line)
		}
	case <-time.After(5 * time.Second):
		t.Error("không thấy kết quả chạy nền")
	}
	if late := lateOf(t, out); late.Status != channel.OutcomeSent || late.ExternalID == "" {
		t.Errorf("kết quả muộn = %+v; muốn sent kèm mã tin", late)
	}
}

// Pancake trả lời muộn là không nhận tệp: kết quả muộn mang đúng lý do, để tin đổi sang lỗi thay vì "không rõ".
func TestSend_MediaRejectedLate(t *testing.T) {
	f, a := newFake(t)
	f.set("slow_reject")
	acc, cred := target()
	ctx, cancel := context.WithTimeout(t.Context(), 100*time.Millisecond)
	defer cancel()
	out, _ := a.Send(ctx, acc, cred, channel.OutboundCommand{Purpose: channel.PurposeMessage, RecipientID: psid, ContentID: "content-1"})
	if late := lateOf(t, out); late.Status != channel.OutcomeRejected || late.Reason != channel.DenyMediaRejected {
		t.Errorf("kết quả muộn = %+v; muốn rejected media_rejected", late)
	}
}

// lateOf chờ kết quả muộn của lần gửi out (phải là unknown).
func lateOf(t *testing.T, out channel.SendOutcome) channel.SendOutcome {
	t.Helper()
	if out.Status != channel.OutcomeUnknown || out.Late == nil {
		t.Fatalf("kết quả = %+v; muốn unknown còn chờ", out)
	}
	select {
	case late := <-out.Late:
		return late
	case <-time.After(5 * time.Second):
		t.Fatal("không có kết quả muộn")
	}
	return channel.SendOutcome{}
}

// logLines nhận từng dòng log.
type logLines chan string

func (l logLines) Write(p []byte) (int, error) {
	l <- string(p)
	return len(p), nil
}
