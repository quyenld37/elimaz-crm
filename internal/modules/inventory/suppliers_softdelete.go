package inventory

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/inventory/internal/store"
)

// Xóa mềm 30 ngày của nhà cung cấp (Task 570 / S1, HV23; ADR-49): xóa là đặt deleted_at (không liệt kê, không sửa,
// không gắn phiếu mới; phiếu cũ vẫn đọc ra tên); "Đã xóa" và khôi phục trong SoftDeleteDays ngày; tên duy nhất chỉ
// giữa nhà cung cấp chưa xóa; hàm dọn đặt purged_at, xóa SĐT, ghi chú.

const (
	// SoftDeleteDays là hạn khôi phục nhà cung cấp đã xóa.
	SoftDeleteDays = 30
	// maxDeletedSuppliers: số dòng tối đa của "Đã xóa".
	maxDeletedSuppliers = 200
	// purgeSupplierBatch: số nhà cung cấp tối đa mỗi lần dọn của một tenant.
	purgeSupplierBatch = 500
)

// DeletedSupplier là một nhà cung cấp trong "Đã xóa": RestoreUntil = DeletedAt + SoftDeleteDays ngày; DeletedBy nil
// khi không rõ (hệ thống).
type DeletedSupplier struct {
	ID           uuid.UUID
	Name, Status string
	Version      int64
	DeletedAt    time.Time
	RestoreUntil time.Time
	DeletedBy    *uuid.UUID
}

// DeleteSupplier chuyển nhà cung cấp id vào "Đã xóa" khi version còn khớp (khóa dòng rồi so); version tăng 1. Lỗi:
// ErrNotFound (không có, đã xóa, tenant khác), ErrVersionConflict, ErrSupplierInUse (còn phiếu nhập nháp),
// ErrInvalidInput (tác nhân lạ).
func DeleteSupplier(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, a Actor) (DeletedSupplier, error) {
	if !a.valid() {
		return DeletedSupplier{}, fmt.Errorf("%w: tác nhân %q", ErrInvalidInput, a.Type)
	}
	q := store.New(tx)
	if _, err := lockSupplier(ctx, q, id, version); err != nil {
		return DeletedSupplier{}, err
	}
	inUse, err := q.SupplierHasDraftImport(ctx, pgtype.UUID{Bytes: id, Valid: true})
	if err != nil {
		return DeletedSupplier{}, fmt.Errorf("đọc phiếu nháp của nhà cung cấp: %w", err)
	}
	if inUse {
		return DeletedSupplier{}, ErrSupplierInUse
	}
	by := pgtype.UUID{Bytes: a.ID, Valid: a.ID != uuid.Nil}
	row, err := q.SoftDeleteSupplier(ctx, store.SoftDeleteSupplierParams{ID: id, Version: version, DeletedBy: by})
	if errors.Is(err, pgx.ErrNoRows) {
		return DeletedSupplier{}, ErrVersionConflict // không xảy ra khi đã giữ khóa dòng; giữ để an toàn
	}
	if err != nil {
		return DeletedSupplier{}, fmt.Errorf("xóa nhà cung cấp: %w", err)
	}
	return deletedSupplierOf(row.ID, row.Name, row.Status, row.Version, row.DeletedAt.Time, by), nil
}

// RestoreSupplier đưa nhà cung cấp id từ "Đã xóa" về như trước khi version còn khớp; version tăng 1. Lỗi: ErrNotFound
// (không có, đang dùng, tenant khác), ErrVersionConflict, ErrRestoreExpired (quá SoftDeleteDays ngày hay đã dọn),
// ErrSupplierNameTaken (tên đã có nhà cung cấp khác dùng: lỗi của database, tx phải lùi), ErrInvalidInput.
func RestoreSupplier(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, a Actor) (Supplier, error) {
	q := store.New(tx)
	if !a.valid() {
		return Supplier{}, fmt.Errorf("%w: tác nhân %q", ErrInvalidInput, a.Type)
	}
	cur, err := q.LockDeletedSupplier(ctx, store.LockDeletedSupplierParams{ID: id, KeepDays: SoftDeleteDays})
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return Supplier{}, ErrNotFound
	case err != nil:
		return Supplier{}, fmt.Errorf("khóa nhà cung cấp đã xóa: %w", err)
	case cur.Expired:
		return Supplier{}, ErrRestoreExpired
	case cur.Version != version:
		return Supplier{}, ErrVersionConflict
	}
	row, err := q.RestoreDeletedSupplier(ctx, store.RestoreDeletedSupplierParams{ID: id, Version: version})
	if errors.Is(err, pgx.ErrNoRows) {
		return Supplier{}, ErrVersionConflict // không xảy ra khi đã giữ khóa dòng; giữ để an toàn
	}
	if err != nil {
		return Supplier{}, fmt.Errorf("khôi phục nhà cung cấp: %w", mapSupplierError(err))
	}
	return supplierOf(store.ListSuppliersRow(row)), nil
}

// ListDeletedSuppliers trả "Đã xóa": nhà cung cấp xóa trong SoftDeleteDays ngày gần nhất, chưa dọn, mới xóa trước,
// tối đa 200 dòng.
func ListDeletedSuppliers(ctx context.Context, tx pgx.Tx) ([]DeletedSupplier, error) {
	rows, err := store.New(tx).ListDeletedSuppliers(ctx, store.ListDeletedSuppliersParams{
		KeepDays: SoftDeleteDays, Lim: maxDeletedSuppliers,
	})
	if err != nil {
		return nil, fmt.Errorf("đọc nhà cung cấp đã xóa: %w", err)
	}
	out := make([]DeletedSupplier, 0, len(rows))
	for _, r := range rows {
		out = append(out, deletedSupplierOf(r.ID, r.Name, r.Status, r.Version, r.DeletedAt.Time, r.DeletedBy))
	}
	return out, nil
}

// PurgeDeletedSuppliers là hàm dọn theo tenant (schedules.CleanupFunc): đặt purged_at, xóa SĐT, ghi chú của tối đa 500
// nhà cung cấp xóa trước now − SoftDeleteDays ngày; trả số dòng đã dọn. Không xóa dòng (phiếu cũ đọc ra tên).
func PurgeDeletedSuppliers(ctx context.Context, tx pgx.Tx, now time.Time) (int64, error) {
	n, err := store.New(tx).PurgeExpiredSuppliers(ctx, store.PurgeExpiredSuppliersParams{
		Now: now.UTC(), Cutoff: now.Add(-SoftDeleteDays * 24 * time.Hour).UTC(), Lim: purgeSupplierBatch,
	})
	if err != nil {
		return 0, fmt.Errorf("dọn nhà cung cấp đã xóa: %w", err)
	}
	return n, nil
}

func deletedSupplierOf(id uuid.UUID, name, status string, version int64, at time.Time, by pgtype.UUID) DeletedSupplier {
	d := DeletedSupplier{
		ID: id, Name: name, Status: status, Version: version, DeletedAt: at,
		RestoreUntil: at.Add(SoftDeleteDays * 24 * time.Hour),
	}
	if by.Valid {
		u := uuid.UUID(by.Bytes)
		d.DeletedBy = &u
	}
	return d
}
