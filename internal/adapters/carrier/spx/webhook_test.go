package spx_test

import (
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"

	"elimaz.com.vn/crm/internal/adapters/carrier/spx"
	"elimaz.com.vn/crm/internal/adapters/carrier/spx/spxtest"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/platform/logging"
)

const (
	hookTS  = "1764500000"
	hookRnd = "926611981"
)

// signedHeader là header SPX gửi theo 4.1 (ký như mọi API: app-id, timestamp, random-num, check-sign).
func signedHeader(body []byte, secret string) fulfillment.Header {
	h := http.Header{}
	h.Set("app-id", "100123")
	h.Set("timestamp", hookTS)
	h.Set("random-num", hookRnd)
	h.Set("check-sign", spxtest.Sign(testAppID, secret, hookTS, hookRnd, body))
	return fulfillment.Header(h)
}

func hookAdapter() *spx.Adapter {
	return spx.New(spx.Config{BaseURL: "https://test-stable.spx.vn", AppID: testAppID, AppSecret: logging.Secret(testAppSecret)})
}

// VC17 (4.1 Web Hook authentication): chữ ký HMAC-SHA256 bằng app-secret trên "<app-id>_<timestamp>_<random-num>_<thân
// thô>" đúng → true; mọi biến thể khác → false: bí mật sai/rỗng, thân bị sửa một byte (kẻ giả gửi "đã giao"), thiếu
// check-sign/timestamp/random-num, header lặp, app-id của ứng dụng khác, timestamp không phải số hay không ở dạng chuẩn
// (số 0 đầu). Thiếu header app-id → dùng app-id của adapter (chữ ký vẫn phải khớp). Chữ ký hoa vẫn nhận (hex).
func TestVerifyWebhook(t *testing.T) {
	a := hookAdapter()
	body := []byte(sample(t, "webhook_in_transit.json"))
	if !a.VerifyWebhook(body, signedHeader(body, testAppSecret), testAppSecret) {
		t.Fatal("chữ ký đúng → false")
	}
	upper := signedHeader(body, testAppSecret)
	http.Header(upper).Set("check-sign", strings.ToUpper(http.Header(upper).Get("check-sign")))
	if !a.VerifyWebhook(body, upper, testAppSecret) {
		t.Error("chữ ký hex chữ hoa → false")
	}
	noApp := signedHeader(body, testAppSecret)
	http.Header(noApp).Del("app-id")
	if !a.VerifyWebhook(body, noApp, testAppSecret) {
		t.Error("thiếu app-id (chữ ký đúng với app-id của adapter) → false")
	}
	forged := []byte(strings.Replace(string(body), `"2001"`, `"4001"`, 1))
	bad := map[string]func() ([]byte, fulfillment.Header, string){
		"bí mật sai":  func() ([]byte, fulfillment.Header, string) { return body, signedHeader(body, testAppSecret), "khac" },
		"bí mật rỗng": func() ([]byte, fulfillment.Header, string) { return body, signedHeader(body, ""), "" },
		"giả đã giao": func() ([]byte, fulfillment.Header, string) {
			return forged, signedHeader(body, testAppSecret), testAppSecret
		},
		"không header": func() ([]byte, fulfillment.Header, string) { return body, fulfillment.Header{}, testAppSecret },
	}
	for _, name := range []string{"check-sign", "timestamp", "random-num"} {
		bad["thiếu "+name] = func() ([]byte, fulfillment.Header, string) {
			h := signedHeader(body, testAppSecret)
			http.Header(h).Del(name)
			return body, h, testAppSecret
		}
		bad["lặp "+name] = func() ([]byte, fulfillment.Header, string) {
			h := signedHeader(body, testAppSecret)
			http.Header(h).Add(name, http.Header(h).Get(name))
			return body, h, testAppSecret
		}
	}
	for name, v := range map[string][2]string{
		"app-id khác": {"app-id", "100124"}, "timestamp chữ": {"timestamp", "abc"}, "timestamp số 0 đầu": {"timestamp", "0" + hookTS},
		"random-num rỗng": {"random-num", ""},
	} {
		bad[name] = func() ([]byte, fulfillment.Header, string) {
			h := signedHeader(body, testAppSecret)
			http.Header(h).Set(v[0], v[1])
			if v[0] == "timestamp" {
				http.Header(h).Set("check-sign", spxtest.Sign(testAppID, testAppSecret, v[1], hookRnd, body))
			}
			return body, h, testAppSecret
		}
	}
	for name, f := range bad {
		b, h, s := f()
		if a.VerifyWebhook(b, h, s) {
			t.Errorf("%s → true", name)
		}
	}
}

// SplitWebhook: một tín hiệu mỗi thân (tracking_no, order_id = mã vận đơn CRM, khóa spx:<mã>:<status_code>:<UTC>);
// không mang trạng thái, phí, tên, SĐT (B10: lõi tra lại 1.3). status_code dạng số cũng nhận; thiếu timestamp hay
// status_code → khóa rỗng (lõi chống trùng theo băm thân). Không phải JSON, không phải đối tượng, thiếu cả hai mã,
// status_code lạ (không phải số) → lỗi.
func TestSplitWebhook(t *testing.T) {
	a := hookAdapter()
	for file, key := range map[string]string{
		"webhook_in_transit.json":     "spx:SPXVN218816334070:2001:2021-12-13T08:50:34Z",
		"webhook_pending_pickup.json": "spx:SPXVN218816334070:1001:2021-12-13T08:43:20Z",
		"webhook_pickup_failed.json":  "spx:SPXVN218816334070:5001:2021-12-13T09:50:34Z",
	} {
		sig, err := a.SplitWebhook(sample(t, file))
		want := []fulfillment.WebhookSignal{{EventKey: key, TrackingCode: "SPXVN218816334070", ShipmentCode: "E261118ABC123"}}
		if err != nil || !slices.Equal(sig, want) {
			t.Errorf("%s: %+v %v, muốn %+v", file, sig, err, want)
		}
		if s := fmt.Sprintf("%+v", sig); strings.Contains(s, "0987654321") || strings.Contains(s, "84912345678") {
			t.Errorf("%s: tín hiệu lộ SĐT", file)
		}
	}
	for body, want := range map[string]fulfillment.WebhookSignal{
		`{"status_code":2006,"tracking_no":"SPXVN1","timestamp":1639385434}`: {EventKey: "spx:SPXVN1:2006:2021-12-13T08:50:34Z", TrackingCode: "SPXVN1"},
		`{"status_code":"2006","order_id":"E1"}`:                             {ShipmentCode: "E1"},
		`{"tracking_no":" SPXVN2 ","timestamp":1639385434}`:                  {TrackingCode: "SPXVN2"},
	} {
		sig, err := a.SplitWebhook([]byte(body))
		if err != nil || len(sig) != 1 || sig[0] != want {
			t.Errorf("%s: %+v %v, muốn %+v", body, sig, err, want)
		}
	}
	for _, body := range []string{`không phải json`, `[]`, `"x"`, `{"status_code":"2001"}`, `{"tracking_no":"A","status_code":"20x1"}`} {
		if _, err := a.SplitWebhook([]byte(body)); err == nil {
			t.Errorf("%s: không lỗi", body)
		}
	}
}
