package catalog

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/catalog/internal/store"
	"elimaz.com.vn/crm/internal/modules/identity"
)

// Xóa mềm 30 ngày của mẫu (Task 570 / S1, HV23; ADR-49): xóa là đặt deleted_at (mọi đường đọc của catalog, website
// và variants_v.sellable đã bỏ mẫu đã xóa); "Đã xóa" và khôi phục trong RestoreDays ngày; hàm dọn đặt purged_at. Mã mẫu,
// SKU, barcode vẫn giữ chỗ (tem đã in), kể cả sau dọn.

const (
	// maxDeletedList: số dòng tối đa của "Đã xóa" (mới xóa trước).
	maxDeletedList = 200
	// purgeBatch: số mẫu tối đa mỗi lần dọn của một tenant.
	purgeBatch = 500
)

// DeletedProduct là một mẫu trong "Đã xóa": RestoreUntil = DeletedAt + RestoreDays ngày; DeletedBy nil khi không rõ.
type DeletedProduct struct {
	ID           uuid.UUID
	Code, Name   string
	Status       ProductStatus
	Version      int64
	DeletedAt    time.Time
	RestoreUntil time.Time
	DeletedBy    *uuid.UUID
}

// DeleteProduct chuyển mẫu id của người bán sellerID vào "Đã xóa" khi version còn khớp (khóa dòng rồi so); version
// tăng 1, phát product.updated (website gỡ mẫu), báo hiệu, audit. Tồn kho không đổi (ADR-49 mục 4). Lỗi: ErrNotFound
// (không có, đã xóa, người bán hay tenant khác), ErrVersionConflict.
func (w Writer) DeleteProduct(ctx context.Context, tx pgx.Tx, sellerID, id uuid.UUID, version int64, actor identity.AuthUser,
) (DeletedProduct, error) {
	if err := w.check(); err != nil {
		return DeletedProduct{}, err
	}
	p, err := lockProduct(ctx, tx, sellerID, id, version)
	if err != nil {
		return DeletedProduct{}, err
	}
	row, err := store.New(tx).SoftDeleteProduct(ctx, store.SoftDeleteProductParams{
		SellerID: sellerID, ID: id, Version: version, DeletedBy: &actor.UserID,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return DeletedProduct{}, ErrVersionConflict // không xảy ra khi đã giữ khóa dòng; giữ để an toàn
	}
	if err != nil {
		return DeletedProduct{}, fmt.Errorf("xóa mẫu: %w", err)
	}
	if err := w.productChanged(ctx, tx, actor.TenantID, sellerID, id, row.Version); err != nil {
		return DeletedProduct{}, err
	}
	before := productAudit(p)
	p.Version = row.Version
	if err := w.audit(ctx, tx, actor, "catalog.product.delete", "catalog.product", id, before, productAudit(p)); err != nil {
		return DeletedProduct{}, err
	}
	return deletedOf(p.ID, p.Code, p.Name, p.Status, row.Version, row.DeletedAt.Time, &actor.UserID), nil
}

// RestoreProduct đưa mẫu id của người bán sellerID từ "Đã xóa" về như trước khi version còn khớp; version tăng 1,
// phát product.updated, báo hiệu, audit; trả mẫu kèm biến thể. Lỗi: ErrNotFound (không có, đang dùng, người bán hay
// tenant khác), ErrVersionConflict, ErrRestoreExpired (xóa quá RestoreDays ngày hay đã dọn).
func (w Writer) RestoreProduct(ctx context.Context, tx pgx.Tx, sellerID, id uuid.UUID, version int64, actor identity.AuthUser,
) (Product, error) {
	if err := w.check(); err != nil {
		return Product{}, err
	}
	q := store.New(tx)
	cur, err := q.LockDeletedProduct(ctx, store.LockDeletedProductParams{SellerID: sellerID, ID: id, KeepDays: RestoreDays})
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return Product{}, ErrNotFound
	case err != nil:
		return Product{}, fmt.Errorf("khóa mẫu đã xóa: %w", err)
	case cur.Expired:
		return Product{}, ErrRestoreExpired
	case cur.Version != version:
		return Product{}, ErrVersionConflict
	}
	nv, err := q.RestoreDeletedProduct(ctx, store.RestoreDeletedProductParams{SellerID: sellerID, ID: id, Version: version})
	if errors.Is(err, pgx.ErrNoRows) {
		return Product{}, ErrVersionConflict // không xảy ra khi đã giữ khóa dòng; giữ để an toàn
	}
	if err != nil {
		return Product{}, fmt.Errorf("khôi phục mẫu: %w", err)
	}
	p, err := GetProduct(ctx, tx, sellerID, id)
	if err != nil {
		return Product{}, err
	}
	if err := w.productChanged(ctx, tx, actor.TenantID, sellerID, id, nv); err != nil {
		return Product{}, err
	}
	if err := w.audit(ctx, tx, actor, "catalog.product.restore", "catalog.product", id, nil, productAudit(p)); err != nil {
		return Product{}, err
	}
	return p, nil
}

// ListDeletedProducts trả "Đã xóa" của người bán sellerID: mẫu xóa trong RestoreDays ngày gần nhất, chưa dọn, mới xóa
// trước, tối đa 200 dòng.
func ListDeletedProducts(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID) ([]DeletedProduct, error) {
	rows, err := store.New(tx).ListDeletedProducts(ctx, store.ListDeletedProductsParams{
		SellerID: sellerID, KeepDays: RestoreDays, Lim: maxDeletedList,
	})
	if err != nil {
		return nil, fmt.Errorf("đọc mẫu đã xóa: %w", err)
	}
	out := make([]DeletedProduct, 0, len(rows))
	for _, r := range rows {
		out = append(out, deletedOf(r.ID, r.Code, r.Name, ProductStatus(r.Status), r.Version, r.DeletedAt.Time, r.DeletedBy))
	}
	return out, nil
}

// PurgeDeleted là hàm dọn theo tenant (schedules.CleanupFunc, lịch platform.cleanup_tenant): đặt purged_at cho tối đa
// 500 mẫu xóa trước now − RestoreDays ngày (mọi người bán của tenant); trả số mẫu đã dọn. Không xóa dòng, không nhả mã.
func PurgeDeleted(ctx context.Context, tx pgx.Tx, now time.Time) (int64, error) {
	q := store.New(tx)
	sellers, err := q.ListSellerIDs(ctx)
	if err != nil {
		return 0, fmt.Errorf("đọc người bán: %w", err)
	}
	if len(sellers) == 0 {
		return 0, nil
	}
	n, err := q.PurgeExpiredProducts(ctx, store.PurgeExpiredProductsParams{
		Now: now.UTC(), Sellers: sellers, Cutoff: now.Add(-RestoreDays * 24 * time.Hour).UTC(), Lim: purgeBatch,
	})
	if err != nil {
		return 0, fmt.Errorf("dọn mẫu đã xóa: %w", err)
	}
	return n, nil
}

func deletedOf(id uuid.UUID, code, name string, status ProductStatus, version int64, at time.Time, by *uuid.UUID,
) DeletedProduct {
	return DeletedProduct{
		ID: id, Code: code, Name: name, Status: status, Version: version, DeletedAt: at,
		RestoreUntil: at.Add(RestoreDays * 24 * time.Hour), DeletedBy: by,
	}
}

// codeHeldByDeleted trả ErrCodeDeleted khi mã code của người bán sellerID đang bị một mẫu đã xóa giữ chỗ.
func codeHeldByDeleted(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, code string) error {
	held, err := store.New(tx).DeletedProductCode(ctx, store.DeletedProductCodeParams{SellerID: sellerID, Code: code})
	if err != nil {
		return fmt.Errorf("đọc mã của mẫu đã xóa: %w", err)
	}
	if held {
		return ErrCodeDeleted
	}
	return nil
}
