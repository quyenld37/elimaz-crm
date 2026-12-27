package pancake_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"elimaz.com.vn/crm/internal/adapters/pancake"
	"elimaz.com.vn/crm/internal/modules/channel"
)

func postsPath(pageID string) string { return "/public_api/v1/pages/" + pageID + "/posts" }

// Trả lời theo dạng đọc thật 27/12/2026: chữ, giờ UTC, loại, ảnh đầu tiên trong attachments.data; trường rỗng là null.
func TestFetchPost(t *testing.T) {
	f, a := newFake(t)
	acc, cred := target()
	id := page + "_122"
	f.routes[postsPath(page)] = `{"success":true,"message":null,"total":1,"posts":[{"id":"` + id + `","page_id":"` + page + `",
		"message":"` + strings.Repeat("ế", 201) + `","type":"photo","status_type":"added_photos","live_video_status":null,
		"inserted_at":"2026-11-09T17:02:00","attachments":{"type":null,"data":[
			{"type":"video","url":"https://content.pancake.vn/v.mp4"},{"type":"photo","url":"http://khong-ma-hoa.vn/a.jpg"},
			{"type":"photo","url":"https://content.pancake.vn/1.jpg"},{"type":"photo","url":"https://content.pancake.vn/2.jpg"}]}}]}`
	got, err := a.FetchPost(t.Context(), acc, cred, id)
	want := channel.PostInfo{
		ID: id, Kind: "added_photos", Permalink: "https://www.facebook.com/" + id, Snippet: strings.Repeat("ế", 200),
		PictureURL: "https://content.pancake.vn/1.jpg", CreatedTime: time.Date(2026, 11, 9, 17, 2, 0, 0, time.UTC),
	}
	if err != nil || got != want {
		t.Fatalf("bài = %+v, %v; muốn %+v", got, err, want)
	}
}

// Bài chỉ có chữ (attachments null), bài live.
func TestFetchPost_TextAndLive(t *testing.T) {
	f, a := newFake(t)
	acc, cred := target()
	f.routes[postsPath(page)] = `{"success":true,"posts":[{"id":"1","message":null,"type":"text","status_type":null,"attachments":null},
		{"id":"2","type":"video","status_type":"added_video","live_video_status":"LIVE"}]}`
	for id, kind := range map[string]string{"1": "text", "2": "live_video"} {
		got, err := a.FetchPost(t.Context(), acc, cred, id)
		if err != nil || got.Kind != kind || got.PictureURL != "" || got.Snippet != "" || !got.CreatedTime.IsZero() {
			t.Errorf("bài %s = %+v, %v", id, got, err)
		}
	}
}

// Pancake không có bài: 200 kèm danh sách rỗng → lớp permanent (lệnh đọc bài coi là thiếu, không thử lại).
func TestFetchPost_Missing(t *testing.T) {
	f, a := newFake(t)
	acc, cred := target()
	f.routes[postsPath(page)] = `{"success":true,"message":null,"total":0,"posts":[]}`
	if _, err := a.FetchPost(t.Context(), acc, cred, page+"_1"); a.ClassifyError(err) != channel.ErrorPermanent {
		t.Errorf("bài không có: %v; muốn lớp permanent", err)
	}
}

// Link bài chỉ dựng cho page Facebook (mã page là số thuần).
func TestFetchPost_LinkOnlyFacebook(t *testing.T) {
	f, a := newFake(t)
	acc, cred := target()
	acc.ExternalID = "tt_123"
	f.routes[postsPath(acc.ExternalID)] = `{"success":true,"posts":[{"id":"77","message":"a"}]}`
	if got, err := a.FetchPost(t.Context(), acc, cred, "77"); err != nil || got.ID != "77" || got.Permalink != "" {
		t.Errorf("bài TikTok = %+v, %v; muốn không có link", got, err)
	}
}

func TestFetchPost_RateLimited(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusTooManyRequests)
	}))
	t.Cleanup(srv.Close)
	a := pancake.New(pancake.Options{BaseURL: srv.URL})
	acc, cred := target()
	if _, err := a.FetchPost(t.Context(), acc, cred, "1"); a.ClassifyError(err) != channel.ErrorRateLimited {
		t.Errorf("429: %v; muốn lớp rate_limited", err)
	}
}
