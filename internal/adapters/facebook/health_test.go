package facebook_test

import (
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"elimaz.com.vn/crm/internal/adapters/facebook"
	"elimaz.com.vn/crm/internal/modules/channel"
	"elimaz.com.vn/crm/internal/testkit/fakegraph"
)

func without(all []string, drop string) []string {
	return slices.DeleteFunc(slices.Clone(all), func(s string) bool { return s == drop })
}

// HealthCheck: đủ quyền và đủ 11 trường → khỏe; thiếu feed → WebhookSubscribed sai, MissingFields = [feed]; thiếu
// pages_manage_engagement → PermissionsOK sai; chưa đăng ký → thiếu cả 11; token thu hồi → TokenValid sai, không lỗi.
func TestHealthCheck(t *testing.T) {
	t.Parallel()
	e := newOutEnv(t)
	ctx := t.Context()
	if len(channel.WebhookFields()) != 11 {
		t.Fatalf("WebhookFields = %v, muốn 11 trường", channel.WebhookFields())
	}
	h, err := e.ch.HealthCheck(ctx, e.acc, e.cred)
	if err != nil || !h.TokenValid || !h.PermissionsOK || h.WebhookSubscribed || len(h.MissingFields) != 11 {
		t.Errorf("chưa đăng ký: %+v, %v", h, err)
	}
	if err := e.ch.Subscribe(ctx, e.acc, e.cred, nil); err != nil {
		t.Fatalf("Subscribe: %v", err)
	}
	if got := e.fg.Subscribed(testPageID); !slices.Equal(got, channel.WebhookFields()) {
		t.Errorf("đăng ký = %v", got)
	}
	h, err = e.ch.HealthCheck(ctx, e.acc, e.cred)
	if err != nil || !h.TokenValid || !h.PermissionsOK || !h.WebhookSubscribed || len(h.MissingFields)+len(h.MissingPermissions) != 0 {
		t.Errorf("khỏe: %+v, %v", h, err)
	}
	if call := e.fg.Calls("debug_token"); len(call) == 0 || call[0].Token != testAppID+"|"+testAppSecret ||
		call[0].Query.Get("input_token") != testToken {
		t.Errorf("debug_token phải gọi bằng app token, input_token là token Page: %+v", call)
	}

	if err := e.ch.Subscribe(ctx, e.acc, e.cred, without(channel.WebhookFields(), "feed")); err != nil {
		t.Fatal(err)
	}
	h, _ = e.ch.HealthCheck(ctx, e.acc, e.cred)
	if h.WebhookSubscribed || !slices.Equal(h.MissingFields, []string{"feed"}) {
		t.Errorf("thiếu feed: %+v", h)
	}

	e.fg.AddPage(fakegraph.Page{
		ID: testPageID, Name: "Shop thử", Token: testToken,
		Scopes: without(facebook.RequiredPermissions(), "pages_manage_engagement"),
	})
	h, _ = e.ch.HealthCheck(ctx, e.acc, e.cred)
	if !h.TokenValid || h.PermissionsOK || !slices.Equal(h.MissingPermissions, []string{"pages_manage_engagement"}) {
		t.Errorf("thiếu quyền: %+v", h)
	}

	e.fg.RevokeToken(testToken)
	h, err = e.ch.HealthCheck(ctx, e.acc, e.cred)
	if err != nil || h.TokenValid || h.PermissionsOK || h.WebhookSubscribed {
		t.Errorf("token thu hồi: %+v, %v; muốn TokenValid sai, không lỗi", h, err)
	}
	if err := e.ch.Unsubscribe(ctx, e.acc, e.cred); e.ch.ClassifyError(err) != channel.ErrorAuth {
		t.Errorf("hủy đăng ký bằng token thu hồi: %v", err)
	}
}

// Lỗi mạng khi kiểm sức khỏe là lỗi (bên gọi thử lại), không phải "token hỏng".
func TestHealthCheck_TransportError(t *testing.T) {
	t.Parallel()
	e := newOutEnv(t)
	e.refuseNext()
	if h, err := e.ch.HealthCheck(t.Context(), e.acc, e.cred); err == nil || h.TokenValid {
		t.Errorf("rớt kết nối: %+v, %v; muốn lỗi", h, err)
	}
}

// oeURL dựng URL ảnh CDN của Meta trên máy giả, hạn oe (hex giây Unix) như Meta.
func oeURL(e outEnv, path string, exp time.Time) string {
	return "https://" + cdnHost + ":" + e.fg.Port() + path + "?stp=dst-jpg&oe=" + strings.ToUpper(strconv.FormatInt(exp.Unix(), 16))
}

// Task 605: HealthCheck làm mới ảnh Page. Trả PictureURL mới chỉ khi: chưa có ảnh; URL lưu hết hạn hay sắp hết hạn (oe,
// dưới 3 ngày); hoặc tải thử URL lưu lỗi. URL lưu còn hạn và tải được → không đổi (không ghi thừa). URL mới sai (máy
// lạ, http) hay trùng URL lưu → không trả; token hỏng → không trả.
func TestHealthCheck_PictureRefresh(t *testing.T) {
	t.Parallel()
	e := newOutEnv(t)
	e.ch.UseTestResolver(map[string]string{cdnHost: "127.0.0.1"})
	e.fg.AddFile("/v/old.jpg", jpegBytes(), "image/jpeg")
	e.fg.AddFile("/v/new.jpg", jpegBytes(), "image/jpeg")
	now := time.Now()
	fresh := oeURL(e, "/v/new.jpg", now.Add(30*24*time.Hour))
	setPicture := func(u string) {
		e.fg.AddPage(fakegraph.Page{ID: testPageID, Name: "Shop thử", Token: testToken, PictureURL: u})
	}
	check := func(name, stored, graph, want string) {
		t.Helper()
		setPicture(graph)
		acc := e.acc
		acc.PictureURL = stored
		h, err := e.ch.HealthCheck(t.Context(), acc, e.cred)
		if err != nil || !h.TokenValid {
			t.Fatalf("%s: %+v, %v", name, h, err)
		}
		if h.PictureURL != want {
			t.Errorf("%s: PictureURL = %q, muốn %q", name, h.PictureURL, want)
		}
	}
	healthy := oeURL(e, "/v/old.jpg", now.Add(30*24*time.Hour))
	check("chưa có ảnh", "", fresh, fresh)
	check("còn hạn, tải được", healthy, fresh, "")
	check("đã hết hạn", oeURL(e, "/v/old.jpg", now.Add(-time.Hour)), fresh, fresh)
	check("sắp hết hạn (2 ngày)", oeURL(e, "/v/old.jpg", now.Add(48*time.Hour)), fresh, fresh)
	check("còn hạn nhưng tải lỗi", oeURL(e, "/v/gone.jpg", now.Add(30*24*time.Hour)), fresh, fresh)
	check("không có oe, tải được", "https://"+cdnHost+":"+e.fg.Port()+"/v/old.jpg", fresh, "")
	check("không có oe, tải lỗi", "https://"+cdnHost+":"+e.fg.Port()+"/v/gone.jpg", fresh, fresh)
	check("URL lưu hỏng", "https://evil.example/x.jpg?oe=ZZ", fresh, fresh)
	check("URL mới trùng URL lưu", oeURL(e, "/v/old.jpg", now.Add(-time.Hour)), oeURL(e, "/v/old.jpg", now.Add(-time.Hour)), "")
	check("URL mới ở máy lạ → giữ URL cũ", oeURL(e, "/v/old.jpg", now.Add(-time.Hour)), "https://evil.example/n.jpg", "")
	check("URL mới là http", "", "http://"+cdnHost+"/n.jpg", "")
	check("Page không còn ảnh", "", "", "")

	setPicture(fresh)
	e.fg.RevokeToken(testToken)
	h, err := e.ch.HealthCheck(t.Context(), e.acc, e.cred)
	if err != nil || h.TokenValid || h.PictureURL != "" {
		t.Errorf("token hỏng: %+v, %v", h, err)
	}
}
