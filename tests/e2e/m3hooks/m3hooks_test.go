package m3hooks_test

import (
	"testing"

	"elimaz.com.vn/crm/internal/adapters/carrier/fake"
	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/webhooks"
	"elimaz.com.vn/crm/tests/e2e/m3hooks"
)

// Module có thêm handler vào mà bộ dựng của e2e thiếu nguồn thì mọi test e2e của M3 chết lúc dựng, và chỉ thấy sau khi gộp
// (sepay, 31/12/2026). DB rỗng chỉ để module coi như có database; không truy vấn nào.
func TestWorker_EveryHandlerHasSource(t *testing.T) {
	t.Parallel()
	client := fake.NewClient("http://127.0.0.1:1", "bi-mat", nil)
	carriers, err := fulfillment.NewRegistry(client)
	if err != nil {
		t.Fatal(err)
	}
	sources, handlers := m3hooks.Worker(client,
		fulfillment.New(fulfillment.Deps{DB: &db.DB{}, Carriers: carriers}), cash.New(cash.Deps{DB: &db.DB{}, Carriers: carriers}))
	if _, err := webhooks.InboundJobHandlers(sources, handlers); err != nil {
		t.Error(err)
	}
}
