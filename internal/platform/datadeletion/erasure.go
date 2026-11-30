package datadeletion

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/platform/files"
	"elimaz.com.vn/crm/internal/platform/internal/store"
)

// Dọn dữ liệu cá nhân của khách đã xóa quá 30 ngày (Task 607; ADR-49 mục 6): customer.PurgeDeleted đặt purged_at, rồi
// mỗi module giữ dữ liệu khách (conversation, order, fulfillment) có một hàm dọn theo tenant (lịch
// platform.cleanup_tenant) chọn khách có customers_v.purged_at mà chưa có dấu của module, xóa dữ liệu của mình, ghi dấu
// và gọi ErasureAudit. Gói này chỉ giữ phần chung: cờ app.erasure và kiểu của dòng audit.

const (
	// ErasureBatch là số khách tối đa mỗi module dọn trong một lượt (phần còn lại để kỳ sau).
	ErasureBatch = 50
	// ErasedText thay nội dung của cột bắt buộc có độ dài ≥ 1 (ghi chú, tin yêu cầu, góp ý) khi dọn.
	ErasedText = "Đã xóa theo yêu cầu của khách"
)

// CustomerErasure là kết quả dọn một khách ở một vùng: Area là tên vùng ("conversation", "order", "fulfillment"),
// Counts là số dòng đã xóa hay ẩn danh theo loại (không chứa dữ liệu cá nhân).
type CustomerErasure struct {
	TenantID, CustomerID uuid.UUID
	Area                 string
	Counts               map[string]int64
}

// ErasureAudit ghi audit của một lần dọn trong tx của bên gọi (cmd/crm nối identity.RecordAudit, vì order và
// fulfillment không được nhập identity). nil → không ghi.
type ErasureAudit func(ctx context.Context, tx pgx.Tx, e CustomerErasure) error

// WithErasure bật cờ app.erasure trong tx, chạy fn rồi tắt cờ (cờ chỉ sống tới hết tx; tắt để hàm dọn khác chạy sau
// trong cùng tx không được nới trigger). fn lỗi thì trả lỗi đó (tx sẽ lùi, cờ lùi theo).
func WithErasure(ctx context.Context, tx pgx.Tx, fn func() error) error {
	q := store.New(tx)
	if err := q.SetErasureFlag(ctx, "on"); err != nil {
		return fmt.Errorf("bật cờ dọn dữ liệu khách: %w", err)
	}
	if err := fn(); err != nil {
		return err
	}
	if err := q.SetErasureFlag(ctx, ""); err != nil {
		return fmt.Errorf("tắt cờ dọn dữ liệu khách: %w", err)
	}
	return nil
}

// TenantOf trả tenant đang đặt của tx (hàm dọn theo tenant chạy trong WithTenant), để ghi audit của lần dọn.
func TenantOf(ctx context.Context, tx pgx.Tx) (uuid.UUID, error) {
	id, err := store.New(tx).CurrentTenant(ctx)
	if err != nil || id == uuid.Nil {
		return uuid.Nil, fmt.Errorf("đọc tenant của việc dọn: %w", errors.Join(err, errNoTenant))
	}
	return id, nil
}

// errNoTenant: tx không đặt tenant (hàm dọn theo tenant bị gọi ngoài WithTenant).
var errNoTenant = errors.New("datadeletion: transaction chưa đặt tenant")

// EraseEach chạy erase cho từng khách ids của vùng area trong tx (một hàm dọn theo tenant): erase trả số dòng theo
// loại và ok (false: khách để kỳ sau, vd dòng đang bị giữ hay lượt khác đã ghi dấu); mỗi khách ok gọi audit (nil →
// không ghi) với tenant của tx. Trả số khách đã dọn. Lỗi của erase hay audit trả ngay (tx sẽ lùi cả lượt).
func EraseEach(ctx context.Context, tx pgx.Tx, ids []uuid.UUID, area string, audit ErasureAudit,
	erase func(id uuid.UUID) (counts map[string]int64, ok bool, err error),
) (int64, error) {
	if len(ids) == 0 {
		return 0, nil
	}
	tenantID, err := TenantOf(ctx, tx)
	if err != nil {
		return 0, err
	}
	var done int64
	for _, id := range ids {
		counts, ok, err := erase(id)
		if err != nil {
			return 0, err
		}
		if !ok {
			continue
		}
		if audit != nil {
			if err := audit(ctx, tx, CustomerErasure{TenantID: tenantID, CustomerID: id, Area: area, Counts: counts}); err != nil {
				return 0, err
			}
		}
		done++
	}
	return done, nil
}

// MarkFilesDeleted đánh dấu xóa các tệp ids (bên gọi xếp id tăng dần, platform.files nhóm 12b) của khách đã dọn bằng
// files.MarkDeleted (người làm: hệ thống); tệp không có (đã xóa, chưa tải) bỏ qua. Trả số tệp đã đánh dấu.
func MarkFilesDeleted(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (int64, error) {
	var n int64
	for _, id := range ids {
		switch err := files.MarkDeleted(ctx, tx, id, uuid.Nil); {
		case errors.Is(err, files.ErrNotFound):
			continue
		case err != nil:
			return n, err //nolint:wrapcheck // files đã bọc
		}
		n++
	}
	return n, nil
}
