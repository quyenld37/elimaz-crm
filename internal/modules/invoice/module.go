package invoice

import (
	"time"

	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// Deps là phụ thuộc của module hóa đơn điện tử, cmd/crm dựng một lần mỗi tiến trình.
type Deps struct {
	// DB cho lệnh nền đọc pháp nhân ngoài transaction của bên gọi; nil: không lệnh nào được đăng ký.
	DB *db.DB
	// Queue ghi lệnh trong transaction của bên gọi; nil → queue.NewQueue().
	Queue queue.JobQueue
	// Keys niêm, mở mật khẩu hãng (FIELD_ENC_KEYS); nil: lưu tài khoản hãng trả ErrKeysMissing.
	Keys *fieldcrypt.Keyring
	// Providers là bộ hãng bật ở máy chủ này (internal/adapters/invoice.Providers); nil: không hãng nào.
	Providers *Registry
	// Now là đồng hồ của lịch hỏi lại hãng; nil → time.Now.
	Now func() time.Time
	// PollBatch là số hóa đơn lịch hỏi lại chọn mỗi lượt; 0 → 50.
	PollBatch int32
}

// Service là public API của module cho lớp HTTP: pháp nhân, tài khoản hãng, kiểm kết nối, phát hành, hỏi lại, tải tệp. Cài đặt (settings.go) là hàm
// cấp gói vì không cần phụ thuộc nào.
type Service struct {
	d Deps
}

// Module là phần nối của invoice: Service cho lớp HTTP và các phần chạy nền (wire.go).
type Module struct {
	Service  *Service
	handlers []commands.Handler
}

// New dựng Module từ d.
func New(d Deps) *Module {
	if d.Queue == nil {
		d.Queue = queue.NewQueue()
	}
	if d.Now == nil {
		d.Now = time.Now
	}
	if d.PollBatch <= 0 {
		d.PollBatch = pollBatch
	}
	m := &Module{Service: &Service{d: d}}
	if d.DB != nil {
		m.handlers = commandHandlers(m.Service)
	}
	return m
}
