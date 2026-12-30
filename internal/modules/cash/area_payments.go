package cash

import (
	"elimaz.com.vn/crm/internal/modules/cash/internal/refunds"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/schedules"
	"elimaz.com.vn/crm/internal/platform/webhooks"
)

// Vùng payments (kế hoạch M3, Task M3-30): phiếu thu, cọc (payments.go), nghĩa vụ hoàn (refunds.go).
// Lượt thanh toán chuyển khoản (attempts.go, attempt_expire.go; TT-4).

// paymentsHandlers: lệnh đóng lượt thanh toán quá hạn khi có database (cùng điều kiện với lịch).
func (m *Module) paymentsHandlers() []commands.Handler {
	return withDB(m.d.DB, commands.Handler(expireAttemptsCommand{s: m.Service}))
}
func (*Module) paymentsInbound() []webhooks.InboundHandler { return nil }

// paymentsConsumers: consumer cash_refunds (mở nghĩa vụ hoàn theo sự kiện đơn, cấn trừ đổi hàng qua order.Writer).
func (m *Module) paymentsConsumers() []events.Consumer {
	return []events.Consumer{refunds.Consumer{Orders: m.Service.orderWriter(), Now: m.d.Now}}
}

// paymentsSchedules: lịch cash.expire_attempts (30 giây, theo tenant) khi có database.
func (m *Module) paymentsSchedules() []schedules.Schedule {
	return withDB(m.d.DB, expireAttemptsSchedule())
}
func (*Module) paymentsCleanups() []schedules.CleanupFunc { return nil }
