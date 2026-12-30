package invoice

import (
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/events"
)

// CommandHandlers trả lệnh ra ngoài của module cho worker; rỗng khi module dựng không có database.
func (m *Module) CommandHandlers() []commands.Handler { return m.handlers }

// Consumers trả consumer sự kiện của module: lập hóa đơn nháp khi đơn giao thành công (consumer.go, PR HD-3), kèm tự
// phát hành khi cài đặt chọn (PR HD-4).
func (m *Module) Consumers() []events.Consumer {
	return []events.Consumer{draftConsumer{queue: m.Service.d.Queue}}
}

// commandHandlers dựng các lệnh của Service s: kiểm kết nối tài khoản hãng (check.go), phát hành (issue_command.go), hỏi
// hãng và lịch hỏi lại (poll.go). Lệnh cảnh báo (alert.go) do cmd/crm nối cùng Alerter chung.
func commandHandlers(s *Service) []commands.Handler {
	return []commands.Handler{checkCommand{s: s}, issueCommand{s: s}, lookupCommand{s: s}, pollCommand{s: s}}
}
