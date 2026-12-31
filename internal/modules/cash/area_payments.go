package cash

import (
	"elimaz.com.vn/crm/internal/modules/cash/internal/refunds"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/schedules"
	"elimaz.com.vn/crm/internal/platform/webhooks"
)

// Vùng payments (kế hoạch M3, Task M3-30): phiếu thu, cọc (payments.go), nghĩa vụ hoàn (refunds.go).
// Lượt thanh toán chuyển khoản (attempts.go, attempt_expire.go; TT-4). Giao dịch ngân hàng (bank_txn.go, bank_ingest.go; TT-5).
// Gọi nhà cung cấp (provider.go, bank_poll.go; TT-6).

// paymentsHandlers: lệnh đóng lượt thanh toán quá hạn, tự hỏi lại nhà cung cấp, kiểm kết nối (TT-6), tự kiểm kết nối
// (provider_health.go) khi có database (cùng điều kiện với lịch).
func (m *Module) paymentsHandlers() []commands.Handler {
	return withDB(m.d.DB, commands.Handler(expireAttemptsCommand{s: m.Service}), commands.Handler(pollBankCommand{s: m.Service}),
		commands.Handler(checkProviderCommand{s: m.Service}), commands.Handler(checkProvidersCommand{s: m.Service}))
}

// paymentsInbound: giao dịch báo có từ webhook SePay khi có database (cùng điều kiện với nguồn webhook ở cmd/crm).
func (m *Module) paymentsInbound() []webhooks.InboundHandler {
	return withDB(m.d.DB, webhooks.InboundHandler(bankInbound{s: m.Service, provider: ProviderSePay}))
}

// paymentsConsumers: consumer cash_refunds (mở nghĩa vụ hoàn theo sự kiện đơn, cấn trừ đổi hàng qua order.Writer).
func (m *Module) paymentsConsumers() []events.Consumer {
	return []events.Consumer{refunds.Consumer{Orders: m.Service.orderWriter(), Now: m.d.Now, Paid: m.Service.closeUnderpaidIfPaid}}
}

// paymentsSchedules: lịch cash.expire_attempts (30 giây), cash.poll_bank (60 giây), cash.check_providers (2 phút), theo tenant,
// khi có database.
func (m *Module) paymentsSchedules() []schedules.Schedule {
	return withDB(m.d.DB, expireAttemptsSchedule(), pollBankSchedule(), checkProvidersSchedule())
}
func (*Module) paymentsCleanups() []schedules.CleanupFunc { return nil }
