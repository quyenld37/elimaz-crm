package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"

	"elimaz.com.vn/crm/internal/adapters/carrier"
	"elimaz.com.vn/crm/internal/adapters/carrier/fake"
	"elimaz.com.vn/crm/internal/adapters/sepay"
	"elimaz.com.vn/crm/internal/httpapi"
	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/platform/background"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/config"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
	"elimaz.com.vn/crm/internal/platform/files"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/metrics"
	"elimaz.com.vn/crm/internal/platform/observability"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/realtime"
	"elimaz.com.vn/crm/internal/platform/schedules"
	"elimaz.com.vn/crm/internal/platform/webhooks"
)

// m3Deps là phụ thuộc của hai module M3 trong một tiến trình (vai trò ingest chỉ cần cấu hình và DB: đọc khóa webhook của
// tài khoản nhận tiền).
type m3Deps struct {
	DB      *db.DB
	Bus     realtime.Bus
	Events  *events.Registry
	Metrics *metrics.Registry
	// Files là kho tệp (đọc tệp bảng kê COD của cash, Task M3-31); nil: lệnh đọc tệp chờ trong hàng đợi.
	Files files.FileStore
	// Alerter gửi cảnh báo của cash khi đóng lượt chuyển khoản quá hạn mà chưa hỏi được nhà cung cấp (TT-6; chỉ worker có).
	Alerter observability.Alerter
	// Logger nhận cảnh báo của lớp nối SePay (giao dịch không đọc được: giả định về API sai); nil: bỏ.
	Logger *slog.Logger
}

// m3Parts là phần của M3 mà tiến trình đăng ký: consumer vào sổ sự kiện (api và worker), lệnh, handler vào, lịch, dọn
// theo tenant vào worker, nguồn webhook vào ingest và việc tách gói của worker. Fulfillment, Cash là hai module (Service
// cho lớp HTTP).
type m3Parts struct {
	Fulfillment *fulfillment.Module
	Cash        *cash.Module
	Consumers   []events.Consumer
	Commands    []commands.Handler
	Inbound     []webhooks.InboundHandler
	Sources     []webhooks.Source
	Schedules   []schedules.Schedule
	Cleanups    []schedules.CleanupFunc
}

// wireM3 dựng hai module M3 (fulfillment, cash; kế hoạch M3, Task M3-04) và gom phần chạy nền của chúng; task của từng
// vùng chỉ sửa tệp area_*.go của module, không sửa tệp này. Phần của M1 giữ nguyên điều kiện cũ: consumer sổ COD
// (cash.Consumer) luôn có; adapter hãng (lệnh fulfillment.create_shipment, fulfillment.refresh_status, nguồn webhook
// /hooks/<hãng>/<route_key> và handler tín hiệu) chỉ khi carrier.Adapters có adapter: carrier.FakeOn (ngoài production,
// có FAKECARRIER_URL) hay carrier.SPXOn (khóa ứng dụng SPX, Task 129). Bí mật webhook chỉ ở vai trò ingest (worker chỉ tách gói, không kiểm chữ ký). Hai phần trùng tên → lỗi khởi động.
func wireM3(role config.Role, cfg config.Config, d m3Deps) (m3Parts, error) {
	adapters := carrier.Adapters(cfg)
	reg, err := fulfillment.NewRegistry(adapters...)
	if err != nil {
		return m3Parts{}, fmt.Errorf("dựng bộ adapter hãng: %w", err)
	}
	var keys *fieldcrypt.Keyring
	if cfg.FieldEncKeys != "" {
		if keys, err = fieldcrypt.ParseKeyring(logging.Secret(cfg.FieldEncKeys)); err != nil {
			return m3Parts{}, fmt.Errorf("dựng khóa mã hóa trường: %w", err)
		}
	}
	csh := cash.New(cash.Deps{
		DB: d.DB, Queue: queue.NewQueue(), Bus: d.Bus, Events: d.Events, Carriers: reg, Metrics: d.Metrics, Files: d.Files,
		Keys: keys,
		// TT-6: hỏi SePay (tự hỏi lại, trước khi hủy đơn quá hạn, kiểm kết nối) và địa chỉ webhook đầy đủ cho màn Cài đặt.
		Providers: map[string]cash.Provider{
			cash.ProviderSePay: sepay.NewClient(sepay.ClientOptions{BaseURL: cfg.SePayAPIBaseURL, Logger: d.Logger}),
		},
		HooksBaseURL: cfg.HooksPublicBaseURL, Alerter: d.Alerter,
		Audit: httpapi.RecordCashAudit, // tự đóng dòng chuyển thiếu khi đơn đủ tiền
	})
	ful := fulfillment.New(fulfillment.Deps{
		DB: d.DB, Queue: queue.NewQueue(), Bus: d.Bus, Events: d.Events, Carriers: reg, Keys: keys, Metrics: d.Metrics,
		ManualCarriers: carrier.ManualKeys(), // tài khoản nhập mã tay của hãng thật cả khi chưa nối API (Task 448)
		Files:          d.Files,              // nhãn hãng (Task M3-16): lệnh tải nhãn ghi tệp, đọc lô ký đường dẫn tải
		OnShipped:      httpapi.CancelLinkOnShip(csh.Service),
	})
	p := m3Parts{
		Fulfillment: ful, Cash: csh,
		Consumers: background.Collect(ful.Consumers(), csh.Consumers()),
		Commands:  background.Collect(ful.CommandHandlers(), csh.CommandHandlers()),
		Inbound:   background.Collect(ful.InboundHandlers(), csh.InboundHandlers()),
		Sources:   ful.WebhookSources(),
		Schedules: background.Collect(ful.Schedules(), csh.Schedules()),
		Cleanups:  background.Collect(ful.Cleanups(), csh.Cleanups()),
	}
	// Nguồn webhook theo hãng (Task M3-10): /hooks/<hãng>/<route_key> của mọi hãng khai Capabilities().Webhook, cùng tập
	// với handler vào của fulfillment; hãng khai webhook theo ứng dụng nhận thêm /hooks/<hãng> về tài khoản do
	// CARRIER_<KEY>_APP_ROUTE_KEY chỉ (Task 619, chỉ worker đọc).
	p.Sources = append(p.Sources, carrier.WebhookSources(adapters,
		func(key string) string { return webhookSecret(role, cfg, key) },
		func(key string) string { return cfg.CarrierAppRouteKeys[key] })...)
	// Webhook giao dịch ngân hàng (TT-5): /hooks/sepay/<route_key>. Khóa webhook nằm trong database, mỗi shop một khóa; cùng điều
	// kiện với handler vào của cash.
	if d.DB != nil {
		p.Sources = append(p.Sources, sepay.Source{Verify: func(ctx context.Context, routeKey string, check func(logging.Secret) bool) (bool, error) {
			return csh.Service.VerifyProviderWebhook(ctx, cash.ProviderSePay, routeKey, check)
		}})
	}
	// Lệnh sửa địa chỉ ở hãng (Task M3-17): cần hàm ghi audit (fulfillment không nhập identity); không có adapter → nil.
	addr, err := ful.AddressCommand(httpapi.RecordFulfillmentAudit)
	if err != nil {
		return m3Parts{}, fmt.Errorf("dựng lệnh sửa địa chỉ: %w", err)
	}
	if addr != nil {
		p.Commands = append(p.Commands, addr)
	}
	if err := errors.Join(ful.Check(), csh.Check(), cash.CheckStatementFormats(reg), checkM3Unique(p)); err != nil {
		return m3Parts{}, fmt.Errorf("nối module M3: %w", err)
	}
	return p, nil
}

// checkM3Unique kiểm không trùng tên giữa hai module và phần hãng giả nối thêm (Check của mỗi module chỉ xét trong
// module đó).
func checkM3Unique(p m3Parts) error {
	return errors.Join(
		background.UniqueNames("lệnh", p.Commands, func(h commands.Handler) string { return h.Kind().Name }),
		background.UniqueNames("handler vào", p.Inbound, func(h webhooks.InboundHandler) string { return h.Source() }),
		background.UniqueNames("nguồn webhook", p.Sources, func(s webhooks.Source) string { return s.Key() }),
		background.UniqueNames("consumer", p.Consumers, func(c events.Consumer) string { return c.Name() }),
		background.UniqueNames("lịch", p.Schedules, func(s schedules.Schedule) string { return s.Name }),
	)
}

// webhookSecret là bí mật kiểm chữ ký webhook của hãng key: chỉ vai trò ingest (worker chỉ tách gói); hãng giả dùng
// FAKECARRIER_WEBHOOK_SECRET, hãng thật CARRIER_<KEY>_WEBHOOK_SECRET (rỗng khi không đặt).
func webhookSecret(role config.Role, cfg config.Config, key string) string {
	if role != config.RoleIngest {
		return ""
	}
	if key == fake.CarrierKey {
		return cfg.FakeCarrierWebhookSecret
	}
	return string(cfg.CarrierWebhookSecrets[key])
}
