package carrier

import (
	"net/http"
	"net/url"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/platform/webhooks"
)

// webhookSource là nguồn webhook chung của một hãng (kế hoạch M3, Task M3-10): /hooks/<khóa hãng>/<route_key>; hãng
// khai webhook theo ứng dụng nhận thêm /hooks/<khóa hãng> về tài khoản có khóa tuyến appRouteKey (Task 619).
type webhookSource struct {
	a           fulfillment.CarrierAdapter
	secret      string
	appRouteKey string
}

// WebhookSource trả nguồn webhook của hãng a: Key() = a.Key(); VerifySignature gọi a.VerifyWebhook với secret (bí
// mật theo hãng; rỗng ở worker, nơi chỉ tách gói); SplitRouted tách bằng fulfillment.SplitSignals với khóa tuyến;
// Split (đường /hooks/<hãng> không có khóa tuyến) trả fulfillment.ErrNoRouteKey (hãng khai webhook theo ứng dụng:
// ErrNoAppRoute, xem AppWebhookSource). Không có bước GET xác minh.
func WebhookSource(a fulfillment.CarrierAdapter, secret string) webhooks.RoutedSource { //nolint:ireturn // kiểu nguồn của ingest
	return webhookSource{a: a, secret: secret}
}

// AppWebhookSource như WebhookSource, thêm: Split (đường /hooks/<hãng>) tách bằng fulfillment.SplitAppSignals về tài
// khoản có khóa tuyến appRouteKey (Task 619; hãng không khai webhook theo ứng dụng → ErrNoRouteKey như cũ; khai mà
// appRouteKey rỗng → ErrNoAppRoute). Ingest không cần appRouteKey (chỉ kiểm chữ ký, lưu), worker cần.
func AppWebhookSource(a fulfillment.CarrierAdapter, secret, appRouteKey string) webhooks.RoutedSource { //nolint:ireturn // kiểu nguồn của ingest
	return webhookSource{a: a, secret: secret, appRouteKey: appRouteKey}
}

// WebhookSources trả nguồn của mọi hãng trong as khai Capabilities().Webhook (đúng tập hãng mà
// fulfillment.Module.InboundHandlers dựng handler), bí mật của mỗi hãng lấy bằng secret(khóa hãng), khóa tuyến của
// tài khoản nhận webhook theo ứng dụng bằng appRoute(khóa hãng) (rỗng: chưa chỉ; chỉ dùng khi hãng khai).
func WebhookSources(as []fulfillment.CarrierAdapter, secret, appRoute func(key string) string) []webhooks.Source {
	var out []webhooks.Source
	for _, a := range as {
		if a.Capabilities().Webhook {
			out = append(out, AppWebhookSource(a, secret(a.Key()), appRoute(a.Key())))
		}
	}
	return out
}

func (s webhookSource) Key() string { return s.a.Key() }

func (webhookSource) Challenge(url.Values) (string, bool) { return "", false }

func (s webhookSource) VerifySignature(raw []byte, h http.Header) bool {
	return s.a.VerifyWebhook(raw, fulfillment.Header(h), s.secret)
}

func (s webhookSource) Split(raw []byte) (webhooks.SplitResult, error) {
	return fulfillment.SplitAppSignals(s.a, raw, s.appRouteKey) //nolint:wrapcheck // lỗi đã mang tên việc
}

func (s webhookSource) SplitRouted(raw []byte, routeKey string) (webhooks.SplitResult, error) {
	return fulfillment.SplitSignals(s.a, raw, routeKey) //nolint:wrapcheck // lỗi đã mang tên việc
}
