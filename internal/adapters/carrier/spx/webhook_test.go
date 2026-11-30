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

// Task 620 (QĐ-620-1…6): một URL nhận mọi loại thân SPX, phân loại theo trường riêng của từng mục. 4.2, 4.3 (chỉ cho tạo
// đơn bất đồng bộ 1.6, CRM không dùng) → Skip, không lỗi. 4.4 → tín hiệu theo forward_tracking_no, khóa
// spx:reverse:<fwd>:<rev>. 4.5 reviewing/created/lạ → tín hiệu kèm Ticket (lý do tạm giữ đã che dãy số dài, cắt 200 ký
// tự); resolved/cancelled → chỉ tín hiệu tra lại. 4.6 → tín hiệu tra lại, khóa spx:fee:<mã>:<id|timestamp>, không mang
// số phí. 4.7 → tín hiệu theo tracking_no/customer_order_id, khóa spx:ep:<mã>:<id>, không mang URL. Thân có status_code
// (4.1, kể cả khi có latest_shipping_fee) giữ như cũ.
func TestSplitWebhook_Kinds(t *testing.T) {
	a := hookAdapter()
	long := strings.Repeat("lý do ", 60)
	for name, c := range map[string]struct {
		body string
		want []fulfillment.WebhookSignal
	}{
		"4.2 tiến độ tạo đơn": {
			`{"batch_no":207982800897461,"task_status":3,"description":"Running","total_count":10,"success_count":5,"fail_count":1,"progress":"60.00%"}`,
			[]fulfillment.WebhookSignal{{Skip: "order_create_progress"}},
		},
		"4.3 kết quả tạo đơn": {
			`{"tracking_no":"SPXIVN00000000001","consignment_no":"ID41287123587D","order_id":"2-5132192538035487418","r_first_sort_code":"AC - 32","r_third_sort_code":"BTD-C-01","r_fifth_sort_code":"xx","return_first_sort_code":"RTS-PJI-01"}`,
			[]fulfillment.WebhookSignal{{Skip: "order_create_feedback"}},
		},
		"4.4 mã chiều hoàn": {
			`{"forward_tracking_no":"SPXVN04927934604C","reverse_tracking_no":"SPXVN0RV0001","reverse_tracking_link":"http://www.123.com"}`,
			[]fulfillment.WebhookSignal{{EventKey: "spx:reverse:SPXVN04927934604C:SPXVN0RV0001", TrackingCode: "SPXVN04927934604C"}},
		},
		"4.5 đang xem, Pre-RTS": {
			`{"ticket_id":"ET20241226000OL","account_id":103947874239925,"tracking_no":"SPXVN04927934604C","escalation_er":1,"ticket_status":2,"on_hold_reason_id":34,"on_hold_reason":"Delivery Once","ticket_create_time":1735181942}`,
			[]fulfillment.WebhookSignal{{
				EventKey: "spx:ticket:ET20241226000OL:2", TrackingCode: "SPXVN04927934604C",
				Ticket: fulfillment.CarrierTicket{ID: "ET20241226000OL", Status: "2", ReasonID: "34", Reason: "Delivery Once", PreRTS: true},
			}},
		},
		"4.5 created, lý do có SĐT bị bỏ": {
			`{"ticket_id":"ET2","tracking_no":"SPXVN1","ticket_status":"1","on_hold_reason":"gọi 0987654321 không nghe"}`,
			[]fulfillment.WebhookSignal{{
				EventKey: "spx:ticket:ET2:1", TrackingCode: "SPXVN1", Ticket: fulfillment.CarrierTicket{ID: "ET2", Status: "1"},
			}},
		},
		"4.5 trạng thái lạ, lý do dài bị cắt": {
			`{"ticket_id":"ET3","tracking_no":"SPXVN1","ticket_status":9,"on_hold_reason":"` + long + `"}`,
			[]fulfillment.WebhookSignal{{
				EventKey: "spx:ticket:ET3:9", TrackingCode: "SPXVN1",
				Ticket: fulfillment.CarrierTicket{ID: "ET3", Status: "9", Reason: string([]rune(strings.TrimSpace(long))[:200])},
			}},
		},
		"4.5 đã giải quyết → chỉ tra lại": {
			`{"ticket_id":"ET20241226000OL","tracking_no":"SPXVN04927934604C","escalation_er":1,"ticket_status":3,"on_hold_reason":"Delivery Once"}`,
			[]fulfillment.WebhookSignal{{EventKey: "spx:ticket:ET20241226000OL:3", TrackingCode: "SPXVN04927934604C"}},
		},
		"4.5 đã hủy → chỉ tra lại": {
			`{"ticket_id":"ET4","tracking_no":"SPXVN1","ticket_status":4}`,
			[]fulfillment.WebhookSignal{{EventKey: "spx:ticket:ET4:4", TrackingCode: "SPXVN1"}},
		},
		"4.6 phí": {
			`{"tracking_no":"SPXVN04927934604C","order_id":"E261118ABC123","id":"fee-1","timestamp":1745578552,"latest_shipping_fee":100,"latest_actual_cod_service_fee":5,"collect_fee_status":1}`,
			[]fulfillment.WebhookSignal{{EventKey: "spx:fee:SPXVN04927934604C:fee-1", TrackingCode: "SPXVN04927934604C", ShipmentCode: "E261118ABC123"}},
		},
		"4.6 mẫu tài liệu (không id)": {
			`{"tracking_no":"SPXVN04927934604C","order_id":"ET20241226000OL","timestamp":1745578552,"latest_shipping_fee":100}`,
			[]fulfillment.WebhookSignal{{EventKey: "spx:fee:SPXVN04927934604C:1745578552", TrackingCode: "SPXVN04927934604C", ShipmentCode: "ET20241226000OL"}},
		},
		"4.6 phí hoàn": {
			`{"order_id":"E261118ABC123","actual_return_shipping_fee":20000}`,
			[]fulfillment.WebhookSignal{{ShipmentCode: "E261118ABC123"}},
		},
		"4.7 bằng chứng": {
			`{"tracking_no":"SPXVN1","customer_order_id":"E261118ABC123","id":"ep-9","epod_list":["https://evil.example/a.jpg"],"epop_list":[],"tracking_code_name":"Delivered","status":"Delivered","status_code_name":"x"}`,
			[]fulfillment.WebhookSignal{{EventKey: "spx:ep:SPXVN1:ep-9", TrackingCode: "SPXVN1", ShipmentCode: "E261118ABC123"}},
		},
		"4.1 có phí vẫn là 4.1": {
			`{"status_code":"2001","tracking_no":"SPXVN1","order_id":"E1","timestamp":1639385434,"latest_shipping_fee":32400,"id":"x"}`,
			[]fulfillment.WebhookSignal{{EventKey: "spx:SPXVN1:2001:2021-12-13T08:50:34Z", TrackingCode: "SPXVN1", ShipmentCode: "E1"}},
		},
	} {
		sig, err := a.SplitWebhook([]byte(c.body))
		if err != nil || !slices.Equal(sig, c.want) {
			t.Errorf("%s: %+v %v, muốn %+v", name, sig, err, c.want)
		}
		if s := fmt.Sprintf("%+v", sig); strings.Contains(s, "0987654321") || strings.Contains(s, "evil.example") ||
			strings.Contains(s, "123.com") {
			t.Errorf("%s: tín hiệu lộ SĐT hay URL: %s", name, s)
		}
	}
}

// Thân 4.4, 4.5, 4.7 thiếu mã hay ticket_status không phải số → lỗi (Task 620).
func TestSplitWebhook_KindsBadBody(t *testing.T) {
	a := hookAdapter()
	for _, body := range []string{
		`{"ticket_id":"ET1","ticket_status":2}`,                     // 4.5 thiếu tracking_no
		`{"ticket_id":"ET1","tracking_no":"S","ticket_status":"x"}`, // ticket_status không phải số
		`{"forward_tracking_no":"","reverse_tracking_no":"R"}`,      // 4.4 thiếu mã chiều đi
		`{"epod_list":["https://a/b"],"id":"1"}`,                    // 4.7 thiếu mã
	} {
		if sig, err := a.SplitWebhook([]byte(body)); err == nil {
			t.Errorf("%s: không lỗi (%+v)", body, sig)
		}
	}
}

// Task 622 (bật khung webhook theo ứng dụng của Task 619): SPX khai AppWebhook.
func TestAppWebhook(t *testing.T) {
	if !fulfillment.IsAppWebhook(hookAdapter()) {
		t.Error("SPX phải khai webhook theo ứng dụng")
	}
}
