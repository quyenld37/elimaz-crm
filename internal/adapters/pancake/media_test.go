package pancake_test

import (
	"bytes"
	"encoding/json"
	"io"
	"log/slog"
	"mime"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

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

// Tải tệp hỏng thì log nói mã Pancake trả, để biết Pancake từ chối hay hết hạn; không có token, mã Page.
func TestUploadMedia_LogsCode(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"success":false,"message_code":"upload_failed","message":"nội dung riêng"}`))
	}))
	t.Cleanup(srv.Close)
	var logs bytes.Buffer
	a := pancake.New(pancake.Options{BaseURL: srv.URL, Logger: slog.New(slog.NewTextHandler(&logs, nil))})
	acc, cred := target()
	if _, err := a.UploadMedia(t.Context(), acc, cred, "video", "video.mp4", []byte("x")); err == nil {
		t.Fatal("bị từ chối mà không lỗi")
	}
	got := logs.String()
	if !strings.Contains(got, "code=upload_failed") || !strings.Contains(got, "class=permanent") {
		t.Errorf("log = %q; muốn có mã và lớp lỗi", got)
	}
	if strings.Contains(got, tok) || strings.Contains(got, page) || strings.Contains(got, "nội dung riêng") {
		t.Error("log mang token, mã Page hay nội dung trả lời")
	}
}
