package fulfillment

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/fulfillment/internal/store"
	"elimaz.com.vn/crm/internal/platform/datadeletion"
)

// EraseCustomers là hàm dọn theo tenant (Task 607; ADR-49 mục 6; QĐ-607-4, 5) cho dữ liệu cá nhân trên vận đơn của
// khách đã dọn 30 ngày (customers_v.purged_at), chưa có dấu fulfillment.erased_customers và không còn đơn đang mở
// (ord.orders_v), tối đa datadeletion.ErasureBatch khách: khóa mọi vận đơn của khách (SKIP LOCKED, id tăng, ADR-46 nhóm
// 8; thiếu dòng → kỳ sau); bỏ tên, SĐT, số nhà trong ship_to và yêu cầu đổi địa chỉ (giữ tỉnh, xã), ghi chú yêu cầu;
// payload thô của hãng, ghi chú gọi lại về rỗng (cờ app.erasure); đánh dấu xóa nhãn đã in; ghi dấu và gọi audit (nil →
// không ghi). Không đổi số tiền, trạng thái, mã vận đơn. Trả số khách đã dọn. Chạy lại được.
func EraseCustomers(ctx context.Context, tx pgx.Tx, now time.Time, audit datadeletion.ErasureAudit) (int64, error) {
	q := store.New(tx)
	ids, err := q.ErasureCandidates(ctx, datadeletion.ErasureBatch)
	if err != nil {
		return 0, fmt.Errorf("chọn khách cần dọn dữ liệu vận đơn: %w", err)
	}
	return datadeletion.EraseEach(ctx, tx, ids, "fulfillment", audit, func(id uuid.UUID) (map[string]int64, bool, error) { //nolint:wrapcheck // lỗi đã bọc bên trong
		return eraseCustomerShipments(ctx, tx, q, id, now)
	})
}

// eraseCustomerShipments dọn vận đơn của một khách; ok false khi có vận đơn đang bị giữ hoặc lượt khác đã ghi dấu.
func eraseCustomerShipments(ctx context.Context, tx pgx.Tx, q *store.Queries, id uuid.UUID, now time.Time) (map[string]int64, bool, error) {
	counts := map[string]int64{}
	total, err := q.CountCustomerShipments(ctx, id)
	if err != nil {
		return counts, false, fmt.Errorf("đếm vận đơn của khách cần dọn: %w", err)
	}
	ids, err := q.LockCustomerShipments(ctx, id)
	if err != nil {
		return counts, false, fmt.Errorf("khóa vận đơn của khách cần dọn: %w", err)
	}
	if len(ids) != int(total) {
		return counts, false, nil
	}
	if err := eraseShipmentRows(ctx, tx, q, ids, counts); err != nil { // không có vận đơn: các câu đổi 0 dòng
		return counts, false, err
	}
	n, err := q.InsertErasedCustomer(ctx, store.InsertErasedCustomerParams{CustomerID: id, Now: now})
	if err != nil {
		return counts, false, fmt.Errorf("ghi dấu đã dọn dữ liệu vận đơn: %w", err)
	}
	return counts, n == 1, nil
}

// eraseShipmentRows xóa dữ liệu cá nhân của các vận đơn ids (đã khóa); ghi số dòng vào counts.
func eraseShipmentRows(ctx context.Context, tx pgx.Tx, q *store.Queries, ids []uuid.UUID, counts map[string]int64) error {
	var err error
	if counts["shipments"], err = q.EraseShipments(ctx, ids); err != nil {
		return fmt.Errorf("xóa địa chỉ trên vận đơn: %w", err)
	}
	if counts["addressChanges"], err = q.EraseAddressChanges(ctx, ids); err != nil {
		return fmt.Errorf("xóa yêu cầu đổi địa chỉ: %w", err)
	}
	if err := datadeletion.WithErasure(ctx, tx, func() (err error) {
		if counts["events"], err = q.EraseShipmentEvents(ctx, ids); err != nil {
			return fmt.Errorf("xóa payload thô của hãng: %w", err)
		}
		if counts["callbackNotes"], err = q.EraseCallbackLogs(ctx, ids); err != nil {
			return fmt.Errorf("xóa ghi chú gọi lại: %w", err)
		}
		return nil
	}); err != nil {
		return err //nolint:wrapcheck // đã bọc
	}
	labels, err := q.LabelFilesOfShipments(ctx, ids)
	if err != nil {
		return fmt.Errorf("đọc nhãn vận đơn: %w", err)
	}
	if counts["files"], err = datadeletion.MarkFilesDeleted(ctx, tx, labels); err != nil {
		return err //nolint:wrapcheck // datadeletion đã bọc
	}
	return nil
}
