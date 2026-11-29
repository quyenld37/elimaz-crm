package main

import (
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/platform/schedules"
)

// softDeleteCleanups là các hàm dọn theo tenant của xóa mềm 30 ngày (Task 570 / S1, HV23; ADR-49): mẫu, khách, nhà
// cung cấp đã xóa quá 30 ngày hết đường khôi phục (purged_at) và mất dữ liệu cá nhân còn lại. Chạy theo lịch
// platform.cleanup_tenant (mỗi 5 phút, trong WithTenant).
func softDeleteCleanups() []schedules.CleanupFunc {
	return []schedules.CleanupFunc{catalog.PurgeDeleted, customer.PurgeDeleted, inventory.PurgeDeletedSuppliers}
}
