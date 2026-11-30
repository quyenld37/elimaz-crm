package main

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/conversation"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/datadeletion"
	"elimaz.com.vn/crm/internal/platform/schedules"
)

// softDeleteCleanups là các hàm dọn theo tenant của xóa mềm 30 ngày (Task 570 / S1, HV23; ADR-49): mẫu, khách, nhà
// cung cấp đã xóa quá 30 ngày hết đường khôi phục (purged_at) và mất dữ liệu cá nhân còn lại; sau customer.PurgeDeleted
// (cùng transaction) là các hàm dọn dữ liệu khách ở module khác (Task 607, ADR-49 mục 6). Chạy theo lịch
// platform.cleanup_tenant (mỗi 5 phút, trong WithTenant).
func softDeleteCleanups() []schedules.CleanupFunc {
	fns := []schedules.CleanupFunc{catalog.PurgeDeleted, customer.PurgeDeleted, inventory.PurgeDeletedSuppliers}
	for _, erase := range customerErasers() {
		fns = append(fns, func(ctx context.Context, tx pgx.Tx, now time.Time) (int64, error) {
			return erase(ctx, tx, now, auditErasure)
		})
	}
	return fns
}

// customerEraser là hàm dọn dữ liệu của khách đã dọn 30 ngày ở một module (Task 607).
type customerEraser func(ctx context.Context, tx pgx.Tx, now time.Time, audit datadeletion.ErasureAudit) (int64, error)

// customerErasers là các module giữ dữ liệu cá nhân của khách ngoài customer (QĐ-607-4, 7, 8): chat, đơn, vận đơn.
func customerErasers() []customerEraser {
	return []customerEraser{conversation.EraseCustomers, order.EraseCustomers, fulfillment.EraseCustomers}
}

// auditErasure ghi audit customer.erase của một lần dọn (người làm system; chỉ tên vùng và số dòng, không dữ liệu cá
// nhân; QĐ-607-9) trong tx của việc dọn.
func auditErasure(ctx context.Context, tx pgx.Tx, e datadeletion.CustomerErasure) error {
	after := map[string]any{"area": e.Area}
	for k, n := range e.Counts {
		after[k] = n
	}
	if err := identity.RecordAudit(ctx, tx, identity.AuditEntry{
		TenantID: e.TenantID, ActorType: "system", Action: "customer.erase", EntityType: "customer",
		EntityID: e.CustomerID.String(), After: after,
	}); err != nil {
		return fmt.Errorf("ghi audit customer.erase: %w", err)
	}
	return nil
}
