package invoice

import "elimaz.com.vn/crm/internal/platform/commands"

// CommandHandlers trả lệnh ra ngoài của module cho worker; rỗng khi module dựng không có database.
func (m *Module) CommandHandlers() []commands.Handler { return m.handlers }

// commandHandlers dựng các lệnh của Service s: lệnh kiểm kết nối tài khoản hãng (check.go). PR sau (phát hành, hỏi lại)
// thêm lệnh ở đây.
func commandHandlers(s *Service) []commands.Handler {
	return []commands.Handler{checkCommand{s: s}}
}
