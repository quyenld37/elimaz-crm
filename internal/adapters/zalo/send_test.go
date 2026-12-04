package zalo_test

import (
	"encoding/json"
	"testing"

	"elimaz.com.vn/crm/internal/modules/channel"
)

// Thân gửi đúng mẫu tin Tư vấn: chữ → message.text; ảnh → template media một phần tử; token ở header access_token.
func TestSend_Body(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	acc, cred := h.Target()
	if out, err := h.ch.Send(t.Context(), acc, cred, channel.OutboundCommand{
		Purpose: channel.PurposeMessage, RecipientID: testUser, Text: "chào", Mode: channel.SendStandard,
	}); err != nil || out.Status != channel.OutcomeSent || out.ExternalID != "mid-1" {
		t.Fatalf("gửi chữ: %+v %v", out, err)
	}
	if _, err := h.ch.Send(t.Context(), acc, cred, channel.OutboundCommand{
		Purpose: channel.PurposeMessage, RecipientID: testUser, ImageURL: "https://files.example/a.jpg", Mode: channel.SendStandard,
	}); err != nil {
		t.Fatal(err)
	}
	var bodies []map[string]any
	for _, c := range h.f.calls {
		var m map[string]any
		_ = json.Unmarshal(c.body, &m)
		bodies = append(bodies, m)
	}
	text, _ := json.Marshal(bodies[0])
	img, _ := json.Marshal(bodies[1])
	if string(text) != `{"message":{"text":"chào"},"recipient":{"user_id":"`+testUser+`"}}` {
		t.Errorf("thân tin chữ: %s", text)
	}
	if string(img) != `{"message":{"attachment":{"payload":{"elements":[{"media_type":"image","url":"https://files.example/a.jpg"}],"template_type":"media"},"type":"template"}},"recipient":{"user_id":"`+testUser+`"}}` {
		t.Errorf("thân tin ảnh: %s", img)
	}
}

// Lệnh sai → rejected không gọi Zalo; token hỏng → rejected no_permission kèm lỗi auth.
func TestSend_Rejected(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	acc, cred := h.Target()
	for _, cmd := range []channel.OutboundCommand{
		{Purpose: channel.PurposeCommentReply, RecipientID: testUser, Text: "x", Mode: channel.SendStandard},
		{Purpose: channel.PurposeMessage, Text: "x", Mode: channel.SendStandard},
		{Purpose: channel.PurposeMessage, RecipientID: testUser, Text: "x", Mode: channel.SendHumanAgent},
		{Purpose: channel.PurposeMessage, RecipientID: testUser, Mode: channel.SendStandard},
		{Purpose: channel.PurposeMessage, RecipientID: testUser, Text: "x", ImageURL: "https://a/b.jpg", Mode: channel.SendStandard},
		{Purpose: channel.PurposeMessage, RecipientID: testUser, Text: string(make([]rune, 2001)), Mode: channel.SendStandard},
		{Purpose: channel.PurposeMessage, RecipientID: testUser, Text: "x", Mode: channel.SendStandard, QuickReplies: []channel.QuickReply{{Title: "a", Payload: "b"}}},
	} {
		if out, err := h.ch.Send(t.Context(), acc, cred, cmd); err != nil || out.Status != channel.OutcomeRejected || out.Detail == "" {
			t.Errorf("%+v: %+v %v", cmd, out, err)
		}
	}
	if len(h.f.calls) != 0 {
		t.Errorf("lệnh sai vẫn gọi Zalo %d lần", len(h.f.calls))
	}
	out, err := h.ch.Send(t.Context(), acc, channel.Credentials{AccessToken: "hỏng"}, channel.OutboundCommand{
		Purpose: channel.PurposeMessage, RecipientID: testUser, Text: "x", Mode: channel.SendStandard,
	})
	if err == nil || h.ch.ClassifyError(err) != channel.ErrorAuth || out.Status != channel.OutcomeRejected || out.Reason != channel.DenyNoPermission {
		t.Errorf("token hỏng: %+v %v", out, err)
	}
}
