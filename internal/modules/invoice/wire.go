package invoice

import (
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/events"
)

// CommandHandlers trả lệnh ra ngoài của module cho worker; rỗng khi module dựng không có database.
func (m *Module) CommandHandlers() []commands.Handler { return m.handlers }

// Consumers trả consumer sự kiện của module: lập hóa đơn nháp khi đơn giao thành công (consumer.go, PR HD-3).
func (*Module) Consumers() []events.Consumer { return []events.Consumer{draftConsumer{}} }

// commandHandlers dựng các lệnh của Service s: lệnh kiểm kết nối tài khoản hãng (check.go). PR sau (phát hành, hỏi lại)
// thêm lệnh ở đây.
func commandHandlers(s *Service) []commands.Handler {
	return []commands.Handler{checkCommand{s: s}}
}
