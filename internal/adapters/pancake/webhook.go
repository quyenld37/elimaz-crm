package pancake

import (
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"slices"
	"strings"

	"elimaz.com.vn/crm/internal/platform/webhooks"
)

// WebhookIPs là địa chỉ Pancake gửi mọi webhook (developer.pancake.biz/openapi/webhook.yaml, mục Source IP).
func WebhookIPs() []string { return []string{"203.171.22.6"} }

// Challenge luôn trả ok = false: Pancake không có bước GET xác minh.
func (*Channel) Challenge(url.Values) (string, bool) { return "", false }

// VerifySignature kiểm nguồn gói thay cho chữ ký: Pancake không ký webhook; chỉ nhận gói từ địa chỉ của Pancake. Địa chỉ là mục cuối của
// X-Forwarded-For (proxy phía trước ingest ghi địa chỉ nó thấy vào cuối; mục khách tự thêm nằm phía trước), không có
// thì X-Real-Ip. Page trong gói còn phải là tuyến của một shop (worker bỏ gói không có tuyến).
func (c *Channel) VerifySignature(_ []byte, h http.Header) bool {
	if !c.o.WebhookEnabled {
		return false
	}
	ip := ""
	if xff := h.Get("X-Forwarded-For"); xff != "" {
		parts := strings.Split(xff, ",")
		ip = strings.TrimSpace(parts[len(parts)-1])
	} else {
		ip = strings.TrimSpace(h.Get("X-Real-Ip"))
	}
	if net.ParseIP(ip) == nil {
		return false
	}
	return slices.Contains(c.o.AllowedIPs, ip)
}

// hook là thân webhook của Pancake: page_id, event_type và data (messaging: conversation, message).
type hook struct {
	PageID    string `json:"page_id"`
	EventType string `json:"event_type"`
	Data      struct {
		Conversation *conversation `json:"conversation"`
		Message      *message      `json:"message"`
	} `json:"data"`
}

// Split tách một gói webhook: messaging → sự kiện tin hay comment; loại khác (conversation, post, subscription,
// connect_status) chỉ đếm bỏ qua.
func (*Channel) Split(raw []byte) (webhooks.SplitResult, error) {
	var h hook
	if err := json.Unmarshal(raw, &h); err != nil {
		return webhooks.SplitResult{}, fmt.Errorf("đọc gói webhook Pancake: %w", err)
	}
	res := webhooks.SplitResult{Skipped: map[string]int{}}
	if h.EventType != "messaging" || h.Data.Conversation == nil || h.Data.Message == nil {
		res.Skipped[h.EventType]++
		return res, nil
	}
	conv := *h.Data.Conversation
	if conv.PageID == "" {
		conv.PageID = h.PageID
	}
	evs, err := messageEvents(conv, *h.Data.Message)
	if err != nil {
		return webhooks.SplitResult{}, err
	}
	if len(evs) == 0 {
		res.Skipped["messaging"]++
	}
	res.Events = evs
	return res, nil
}
