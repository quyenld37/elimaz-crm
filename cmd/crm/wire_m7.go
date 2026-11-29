package main

import (
	"time"

	"elimaz.com.vn/crm/internal/httpapi"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/background"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/files"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/realtime"
	"elimaz.com.vn/crm/internal/platform/schedules"
)

// m7Parts là phần chạy nền của phần khởi động M7 cần kho tệp mà module chưa có chỗ nối: nhập số đếm (Task 263, việc
// nền), nhập đơn dự phòng (Task 268, lệnh: đọc kho tệp, mỗi đơn một transaction). Lịch, lệnh của conversation (Task
// 266) và reporting (Task 270, 271) đi qua chỗ nối có sẵn của module (wireM4, wireM6), không qua đây (QĐ-260-4).
type m7Parts struct {
	Jobs     []queue.Handler
	Commands []commands.Handler
	// Cleanups là hàm dọn theo tenant: tệp bảng tính dự phòng quá hạn giữ (Task 268).
	Cleanups []schedules.CleanupFunc
}

// wireM7 gọi một lần hàm nối dây của inventory, order (khung Task 260); task sau chỉ sửa tệp của mình trong module.
// fs nil (vai trò không có kho tệp): lệnh cần tệp chờ trong hàng đợi như lệnh của M3. evs, bus: sổ sự kiện, báo hiệu
// của đường tạo đơn (order.Writer); audit do httpapi.RecordOrderAudit ghi (order không nhập identity).
func wireM7(d *db.DB, fs files.FileStore, evs *events.Registry, bus realtime.Bus) m7Parts {
	w := order.Writer{Events: evs, Queue: queue.NewQueue(), Realtime: bus}
	return m7Parts{
		Jobs: background.Collect(inventory.CountImportJobs(inventory.CountImportDeps{Now: time.Now})),
		Commands: order.FallbackImportCommands(order.FallbackImportDeps{
			DB: d, Files: fs, Writer: w, Audit: httpapi.RecordOrderAudit, Now: time.Now,
		}),
		Cleanups: []schedules.CleanupFunc{order.FallbackFilesCleanup},
	}
}
