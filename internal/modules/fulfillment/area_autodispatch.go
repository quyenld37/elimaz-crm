package fulfillment

import (
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/schedules"
)

// Vùng autoDispatch (tự gửi hãng, Task 582): lệnh và lịch fulfillment.auto_dispatch (auto_dispatch_run.go). Chỉ nối khi
// có database và hãng có adapter (việc nền báo phí và gửi hãng qua adapter); cài đặt mặc định TẮT nên lệnh chạy mà
// không làm gì cho tới khi shop bật.

func (m *Module) autoDispatchHandlers() []commands.Handler {
	if m.d.DB == nil || m.d.Carriers == nil || len(m.d.Carriers.Keys()) == 0 {
		return nil
	}
	return []commands.Handler{NewAutoDispatchCommand(m.Service)}
}

func (m *Module) autoDispatchSchedules() []schedules.Schedule {
	if m.d.DB == nil || m.d.Carriers == nil || len(m.d.Carriers.Keys()) == 0 {
		return nil
	}
	return []schedules.Schedule{autoDispatchSchedule()}
}
