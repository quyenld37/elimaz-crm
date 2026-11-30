package order

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/order/internal/store"
	"elimaz.com.vn/crm/internal/platform/datadeletion"
)

// EraseCustomers là hàm dọn theo tenant (Task 607; ADR-49 mục 6; QĐ-607-4, 5) cho dữ liệu cá nhân trên đơn của khách
// đã dọn 30 ngày (customers_v.purged_at), chưa có dấu ord.erased_customers và không còn đơn đang mở, tối đa
// datadeletion.ErasureBatch khách: khóa mọi đơn của khách (SKIP LOCKED, id tăng, ADR-46 nhóm 7; thiếu dòng → kỳ sau);
// bỏ tên, SĐT, số nhà trong địa chỉ giao (giữ tỉnh, xã), SĐT tra cứu, ghi chú cho hãng; ghi chú đơn, tin yêu cầu (cờ
// app.erasure) thay bằng datadeletion.ErasedText; ghi chú khách của yêu cầu về rỗng; đánh dấu xóa ảnh khách gửi kèm
// yêu cầu; ghi dấu và gọi audit (nil → không ghi). Không đổi số tiền, trạng thái, dòng hàng, version. Trả số khách đã
// dọn. Chạy lại được.
func EraseCustomers(ctx context.Context, tx pgx.Tx, now time.Time, audit datadeletion.ErasureAudit) (int64, error) {
	q := store.New(tx)
	ids, err := q.ErasureCandidates(ctx, datadeletion.ErasureBatch)
	if err != nil {
		return 0, fmt.Errorf("chọn khách cần dọn dữ liệu đơn: %w", err)
	}
	return datadeletion.EraseEach(ctx, tx, ids, "order", audit, func(id uuid.UUID) (map[string]int64, bool, error) { //nolint:wrapcheck // lỗi đã bọc bên trong
		return eraseCustomerOrders(ctx, tx, q, id, now)
	})
}

// eraseCustomerOrders dọn đơn của một khách; ok false khi có đơn đang bị giữ (hay vừa mở lại) hoặc lượt khác đã ghi dấu.
func eraseCustomerOrders(ctx context.Context, tx pgx.Tx, q *store.Queries, id uuid.UUID, now time.Time) (map[string]int64, bool, error) {
	counts := map[string]int64{}
	total, err := q.CountCustomerOrders(ctx, id)
	if err != nil {
		return counts, false, fmt.Errorf("đếm đơn của khách cần dọn: %w", err)
	}
	ids, err := q.LockCustomerOrders(ctx, id)
	if err != nil {
		return counts, false, fmt.Errorf("khóa đơn của khách cần dọn: %w", err)
	}
	if len(ids) != int(total) {
		return counts, false, nil
	}
	if len(ids) > 0 {
		if err := eraseOrderRows(ctx, tx, q, ids, counts); err != nil {
			return counts, false, err
		}
	}
	n, err := q.InsertErasedCustomer(ctx, store.InsertErasedCustomerParams{CustomerID: id, Now: now})
	if err != nil {
		return counts, false, fmt.Errorf("ghi dấu đã dọn dữ liệu đơn: %w", err)
	}
	return counts, n == 1, nil
}

// eraseOrderRows xóa dữ liệu cá nhân của các đơn ids (đã khóa); ghi số dòng vào counts.
func eraseOrderRows(ctx context.Context, tx pgx.Tx, q *store.Queries, ids []uuid.UUID, counts map[string]int64) error {
	var err error
	if counts["orders"], err = q.EraseOrders(ctx, ids); err != nil {
		return fmt.Errorf("xóa địa chỉ giao trên đơn: %w", err)
	}
	if counts["requestNotes"], err = q.EraseRequestNotes(ctx, ids); err != nil {
		return fmt.Errorf("xóa ghi chú yêu cầu: %w", err)
	}
	if err := datadeletion.WithErasure(ctx, tx, func() (err error) {
		if counts["orderNotes"], err = q.EraseOrderNotes(ctx, store.EraseOrderNotesParams{Text: datadeletion.ErasedText, Ids: ids}); err != nil {
			return fmt.Errorf("xóa ghi chú đơn: %w", err)
		}
		if counts["requestMessages"], err = q.EraseRequestMessages(ctx, store.EraseRequestMessagesParams{Text: datadeletion.ErasedText, Ids: ids}); err != nil {
			return fmt.Errorf("xóa tin yêu cầu: %w", err)
		}
		return nil
	}); err != nil {
		return err //nolint:wrapcheck // đã bọc
	}
	fileIDs, err := q.RequestFilesOfOrders(ctx, ids)
	if err != nil {
		return fmt.Errorf("đọc ảnh yêu cầu: %w", err)
	}
	if counts["files"], err = datadeletion.MarkFilesDeleted(ctx, tx, fileIDs); err != nil { // id tăng dần
		return err //nolint:wrapcheck // datadeletion đã bọc
	}
	return nil
}
