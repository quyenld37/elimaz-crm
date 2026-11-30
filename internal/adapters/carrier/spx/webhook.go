package spx

import (
	"bytes"
	"crypto/hmac"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// Webhook của SPX (4.1 Tracking Web Hook): một URL cho cả ứng dụng (SPX gắn khi cấp app-id, không theo tài khoản),
// POST JSON phẳng {status, status_code, message, tracking_no, order_id, id, timestamp, latest_shipping_fee, …, tên,
// SĐT, địa chỉ người gửi/nhận}; ký thân bằng app-secret đúng như ký request (Guide "API authentication guide"), chữ ký
// ở header check-sign; phải trả HTTP 200 trong 3 s (ingest lưu rồi trả ngay); bị từ chối hay quá giờ lặp lại thì SPX
// ngừng gửi.

var errWebhookBody = errors.New("spx: thân webhook không đúng định dạng")

// VerifyWebhook kiểm check-sign = hex(HMAC-SHA256(secret, "<app-id>_<timestamp>_<random-num>_<thân thô>")) trên đúng
// byte thô, so sánh hằng thời gian (hmac.Equal; hex hoa/thường như nhau). secret là app-secret (QĐ-130-1:
// CarrierWebhookSecrets["spx"], mặc định = SPX_APP_SECRET). Header timestamp, random-num, check-sign phải có đúng một
// giá trị; timestamp, random-num là số nguyên viết dạng chuẩn (chữ ký của SPX dùng %d). app-id: có thì phải là
// app-id của adapter (một giá trị); thiếu thì dùng app-id của adapter (4.1 không liệt kê header đi kèm, QĐ-130-2).
// Không kiểm độ cũ của timestamp: webhook chỉ là tín hiệu, lõi tra lại 1.3 (B10) nên gửi lại thân cũ không đổi được gì.
// Bí mật rỗng, adapter không có app-id, thiếu/sai header → false.
func (a *Adapter) VerifyWebhook(raw []byte, h fulfillment.Header, secret string) bool {
	hh := http.Header(h)
	ts, ok1 := one(hh, "timestamp")
	rnd, ok2 := one(hh, "random-num")
	got, ok3 := one(hh, "check-sign")
	if secret == "" || a.appID <= 0 || !ok1 || !ok2 || !ok3 {
		return false
	}
	if ids := hh.Values("app-id"); len(ids) > 1 || (len(ids) == 1 && strings.TrimSpace(ids[0]) != strconv.FormatInt(a.appID, 10)) {
		return false
	}
	t, okT := canonicalInt(ts)
	r, okR := canonicalInt(rnd)
	if !okT || !okR {
		return false
	}
	want := sign(a.appID, secret, t, r, raw)
	return hmac.Equal([]byte(strings.ToLower(got)), []byte(want))
}

// one trả giá trị duy nhất (đã bỏ khoảng trắng hai đầu, khác rỗng) của header name.
func one(h http.Header, name string) (string, bool) {
	vs := h.Values(name)
	if len(vs) != 1 {
		return "", false
	}
	v := strings.TrimSpace(vs[0])
	return v, v != ""
}

// canonicalInt đọc số nguyên int64 chỉ khi s viết đúng dạng %d (không dấu +, không số 0 đầu).
func canonicalInt(s string) (int64, bool) {
	n, err := strconv.ParseInt(s, 10, 64)
	return n, err == nil && strconv.FormatInt(n, 10) == s
}

// webhookStatus đọc status_code (chuỗi theo tài liệu, hay số): thiếu, null, rỗng → ""; không phải số nguyên dương →
// lỗi.
func webhookStatus(raw json.RawMessage) (string, error) {
	raw = bytes.TrimSpace(raw)
	if len(raw) == 0 || string(raw) == "null" {
		return "", nil
	}
	s := string(raw)
	if raw[0] == '"' {
		if err := json.Unmarshal(raw, &s); err != nil {
			return "", errWebhookBody
		}
	}
	s = strings.TrimSpace(s)
	if s == "" {
		return "", nil
	}
	if n, ok := canonicalInt(s); !ok || n <= 0 {
		return "", fmt.Errorf("status_code: %w", errWebhookBody)
	}
	return s, nil
}
