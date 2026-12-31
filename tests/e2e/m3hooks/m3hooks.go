// Package m3hooks dựng phần webhook của M3 cho bộ e2e. Gói riêng để test của nó chạy ở mọi pull request: gói tests/e2e chỉ
// chạy sau khi gộp vào main.
package m3hooks

import (
	"elimaz.com.vn/crm/internal/adapters/carrier"
	"elimaz.com.vn/crm/internal/adapters/carrier/fake"
	"elimaz.com.vn/crm/internal/adapters/sepay"
	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/platform/background"
	"elimaz.com.vn/crm/internal/platform/webhooks"
)

// Worker trả nguồn webhook (để tách gói) và handler vào của hai module, như worker của cmd/crm (wireM3). Worker không kiểm
// chữ ký nên các nguồn không có bí mật.
func Worker(client *fake.Client, ful *fulfillment.Module, csh *cash.Module) ([]webhooks.Source, []webhooks.InboundHandler) {
	sources := append([]webhooks.Source{carrier.WebhookSource(client, ""), sepay.Source{}}, ful.WebhookSources()...)
	return sources, background.Collect(ful.InboundHandlers(), csh.InboundHandlers())
}
