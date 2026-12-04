package zalo_test

import (
	"encoding/json"
	"testing"

	"elimaz.com.vn/crm/internal/modules/channel"
)

// Hồ sơ: tên hiển thị, ảnh 240; tham số data mang user_id.
func TestFetchProfile(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.f.replies["/v3.0/oa/user/detail"] = `{"data":{"display_name":" Lan Phương ","avatar":"https://s120.avatar.talk.zdn.vn/a.jpg","avatars":{"120":"https://x/120.jpg","240":"https://x/240.jpg"}},"error":0,"message":"Success"}`
	acc, cred := h.Target()
	p, err := h.ch.FetchProfile(t.Context(), acc, cred, testUser)
	if err != nil || p.Name != "Lan Phương" || p.AvatarURL != "https://x/240.jpg" {
		t.Errorf("%+v %v", p, err)
	}
	if h.f.queries["/v3.0/oa/user/detail"] != `{"user_id":"`+testUser+`"}` {
		t.Errorf("data: %s", h.f.queries["/v3.0/oa/user/detail"])
	}
}

// Lịch sử: theo thời gian tăng dần; src 1 → tin khách, src 0 → echo không app; ảnh thành tệp; thiếu mã bỏ qua; count
// tối đa 10.
func TestFetchHistory(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.f.replies["/v2.0/oa/conversation"] = `{"data":[
		{"src":0,"time":1764842520000,"type":"text","message":"Dạ còn ạ","message_id":"m3"},
		{"src":1,"time":1764842460000,"type":"photo","message":"","message_id":"m2","url":"https://p/i.jpg"},
		{"src":1,"time":1764842400000,"type":"text","message":"Còn size M?","message_id":"m1"},
		{"src":1,"time":1764842300000,"type":"text","message":"không mã","message_id":""}
	],"error":0,"message":"Success"}`
	acc, cred := h.Target()
	evs, err := h.ch.FetchHistory(t.Context(), acc, cred, testUser, 50)
	if err != nil || len(evs) != 3 {
		t.Fatalf("%d sự kiện, %v", len(evs), err)
	}
	var data map[string]any
	_ = json.Unmarshal([]byte(h.f.queries["/v2.0/oa/conversation"]), &data)
	if data["count"] != float64(10) || data["user_id"] != testUser {
		t.Errorf("data: %v", data)
	}
	want := []struct{ typ, key string }{
		{channel.EventMessageReceived, "zalo:msg:m1"}, {channel.EventMessageReceived, "zalo:msg:m2"}, {channel.EventMessageEcho, "zalo:echo:m3"},
	}
	for i, w := range want {
		if evs[i].Type != w.typ || evs[i].DedupeKey != w.key {
			t.Errorf("sự kiện %d: %s %s, mong %s %s", i, evs[i].Type, evs[i].DedupeKey, w.typ, w.key)
		}
	}
	var p channel.MessagePayload
	_ = json.Unmarshal(evs[1].Payload, &p)
	if len(p.Attachments) != 1 || p.Attachments[0].Type != "image" || p.Text != "" {
		t.Errorf("tin ảnh: %+v", p)
	}
	_ = json.Unmarshal(evs[2].Payload, &p)
	if !p.IsEcho || p.EchoAppID != "" {
		t.Errorf("tin OA trong lịch sử: %+v", p)
	}
}

// Kiểm sức khỏe: token tốt → đủ cờ; token hỏng → mọi cờ sai, không lỗi.
func TestHealthCheck(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.f.replies["/v2.0/oa/getoa"] = `{"data":{"oa_id":"` + testOA + `","name":"Elimaz fashion"},"error":0,"message":"Success"}`
	acc, cred := h.Target()
	hl, err := h.ch.HealthCheck(t.Context(), acc, cred)
	if err != nil || !hl.TokenValid || !hl.PermissionsOK || !hl.WebhookSubscribed {
		t.Errorf("tốt: %+v %v", hl, err)
	}
	hl, err = h.ch.HealthCheck(t.Context(), acc, channel.Credentials{AccessToken: "hỏng"})
	if err != nil || hl.TokenValid {
		t.Errorf("hỏng: %+v %v", hl, err)
	}
}
