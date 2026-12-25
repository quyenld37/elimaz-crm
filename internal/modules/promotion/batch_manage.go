package promotion

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/promotion/internal/store"
)

// BatchPatch là phần sửa của cả đợt mã: con trỏ nil là không đổi; MaxDiscount trỏ tới nil là bỏ trần giảm. Số lượng,
// tiền tố, danh sách mã, kênh, giới hạn mỗi khách không sửa được.
type BatchPatch struct {
	Name         *string
	Status       *string
	ValidFrom    *time.Time
	ValidTo      *time.Time
	MaxUses      *int32
	DiscountKind *string
	Value        *int64
	MaxDiscount  **int64
	MinSubtotal  *int64
}

// BatchChange là đợt trước và sau khi sửa (cho audit).
type BatchChange struct {
	Before Batch
	After  Batch
}

// UpdateBatch sửa đợt id khi version còn khớp rồi ghi các ô vừa đổi xuống mọi mã của đợt trong cùng tx; ô không đổi giữ
// giá trị riêng của từng mã. Khóa đợt rồi các mã theo id tăng dần (ADR-46 nhóm 10): đơn đang dùng mã hoặc xong trước,
// hoặc thấy điều khoản mới. Đã có mã dùng thì theo luật của mã lẻ (UpdateCoupon): chỉ tên, hạn cuối, số lần dùng, trạng
// thái, ô khác → ErrCouponLockedAfterUse; số lần dùng dưới số đã dùng của một mã → ErrMaxUsesBelowUsed. Bật lại đợt chỉ
// bật mã do đợt tắt. Đợt của website → ErrBatchManagedByWebsite; không có → ErrNotFound; version cũ → ErrVersionConflict.
func (w Writer) UpdateBatch(ctx context.Context, tx pgx.Tx, a Actor, id uuid.UUID, version int64, p BatchPatch) (
	BatchChange, error,
) {
	q := store.New(tx)
	before, err := lockBatch(ctx, q, id, version)
	if err != nil {
		return BatchChange{}, err
	}
	// Đợt chỉ có một tên: tên đợt và tên ghi trên từng mã đổi cùng nhau.
	old := before.Template.coupon(before.Status)
	old.Name = before.Name
	next := applyPatch(old, CouponPatch{
		Name: p.Name, DiscountKind: p.DiscountKind, Value: p.Value, MaxDiscount: p.MaxDiscount,
		MinSubtotal: p.MinSubtotal, MaxUses: p.MaxUses, ValidFrom: p.ValidFrom, ValidTo: p.ValidTo, Status: p.Status,
	})
	if err := validateTerms(next); err != nil {
		return BatchChange{}, err
	}
	if *next.MaxUses > maxBatchUses {
		return BatchChange{}, fmt.Errorf("số lần dùng của mỗi mã: %w", ErrInvalidInput)
	}
	params := changedTerms(old, next)
	params.BatchID = id
	if err := checkBatchCoupons(ctx, q, params, lockedChanged(old, next)); err != nil {
		return BatchChange{}, err
	}
	if _, err := q.UpdateBatchCoupons(ctx, params); err != nil {
		return BatchChange{}, fmt.Errorf("sửa mã của đợt: %w", err)
	}

	tpl := before.Template
	if params.Name.Valid {
		tpl.Name = next.Name
	}
	tpl.DiscountKind, tpl.Value, tpl.MaxDiscount, tpl.MinSubtotal = next.DiscountKind, next.Value, next.MaxDiscount, next.MinSubtotal
	tpl.MaxUses, tpl.ValidFrom, tpl.ValidTo = next.MaxUses, next.ValidFrom, next.ValidTo
	raw, err := json.Marshal(templateJSON(tpl))
	if err != nil {
		return BatchChange{}, fmt.Errorf("ghi mẫu đợt mã: %w", err)
	}
	row, err := q.UpdateBatch(ctx, store.UpdateBatchParams{
		ID: id, Name: next.Name, Template: raw, Status: next.Status, ValidFrom: next.ValidFrom, ValidTo: next.ValidTo,
	})
	if err != nil {
		return BatchChange{}, fmt.Errorf("sửa đợt mã: %w", err)
	}
	after, err := batchFrom(store.GetBatchRow(row))
	if err != nil {
		return BatchChange{}, err
	}
	return BatchChange{Before: before, After: after}, w.signal(ctx, tx, a.TenantID, "coupon_batch", id)
}

// DeleteBatch xóa đợt id và mọi mã của đợt khi version còn khớp, chưa mã nào từng dùng và chưa mã nào trao cho khách;
// không thì ErrCouponLockedAfterUse, không xóa gì. Lỗi khác như UpdateBatch. Trả đợt trước khi xóa cho audit.
func (w Writer) DeleteBatch(ctx context.Context, tx pgx.Tx, a Actor, id uuid.UUID, version int64) (Batch, error) {
	q := store.New(tx)
	before, err := lockBatch(ctx, q, id, version)
	if err != nil {
		return Batch{}, err
	}
	locked, used, err := lockBatchCoupons(ctx, q, id)
	if err != nil {
		return Batch{}, err
	}
	if used || locked.Given > 0 {
		return Batch{}, ErrCouponLockedAfterUse
	}
	if _, err := q.DeleteBatchCoupons(ctx, id); err != nil {
		return Batch{}, fmt.Errorf("xóa mã của đợt: %w", err)
	}
	if _, err := q.DeleteBatch(ctx, id); err != nil {
		return Batch{}, fmt.Errorf("xóa đợt mã: %w", err)
	}
	return before, w.signal(ctx, tx, a.TenantID, "coupon_batch", id)
}

// lockBatch khóa dòng đợt, từ chối đợt của website và version cũ.
func lockBatch(ctx context.Context, q *store.Queries, id uuid.UUID, version int64) (Batch, error) {
	row, err := q.BatchByIDForUpdate(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return Batch{}, ErrNotFound
	}
	if err != nil {
		return Batch{}, fmt.Errorf("khóa đợt mã: %w", err)
	}
	b, err := batchFrom(store.GetBatchRow(row))
	switch {
	case err != nil:
		return Batch{}, err
	case b.Purpose != PurposeManual:
		return Batch{}, ErrBatchManagedByWebsite
	case b.Version != version:
		return Batch{}, ErrVersionConflict
	}
	return b, nil
}

// lockBatchCoupons khóa mọi mã của đợt; used: một mã đang có hay từng có lượt dùng.
func lockBatchCoupons(ctx context.Context, q *store.Queries, id uuid.UUID) (
	locked store.LockBatchCouponsRow, used bool, err error,
) {
	if locked, err = q.LockBatchCoupons(ctx, id); err != nil {
		return locked, false, fmt.Errorf("khóa mã của đợt: %w", err)
	}
	if locked.MaxUsed > 0 {
		return locked, true, nil
	}
	if used, err = q.BatchHasUses(ctx, id); err != nil {
		return locked, false, fmt.Errorf("đọc lượt dùng của đợt: %w", err)
	}
	return locked, used, nil
}

// checkBatchCoupons khóa mã của đợt rồi kiểm phần sửa p với từng mã: ô bị khóa sau khi dùng, số lần dùng, và hạn của mã
// nhân viên đã sửa riêng (đợt chỉ đổi một đầu của hạn có thể làm hạn của mã đó ngược).
func checkBatchCoupons(ctx context.Context, q *store.Queries, p store.UpdateBatchCouponsParams, lockedChange bool) error {
	locked, used, err := lockBatchCoupons(ctx, q, p.BatchID)
	switch {
	case err != nil:
		return err
	case used && lockedChange:
		return ErrCouponLockedAfterUse
	case p.MaxUses.Valid && p.MaxUses.Int32 < locked.MaxUsed:
		return ErrMaxUsesBelowUsed
	case p.ValidTo.Valid && !p.ValidFrom.Valid && !p.ValidTo.Time.After(locked.LatestFrom),
		p.ValidFrom.Valid && !p.ValidTo.Valid && !locked.EarliestTo.After(p.ValidFrom.Time):
		return fmt.Errorf("thời hạn của mã sửa riêng trong đợt: %w", ErrInvalidInput)
	}
	return nil
}

// changedTerms là các ô khác nhau giữa old và next, để ghi xuống từng mã. Loại và mức giảm đi cùng nhau (CHECK của bảng
// ràng hai cột này với nhau).
func changedTerms(old, next Coupon) store.UpdateBatchCouponsParams {
	var p store.UpdateBatchCouponsParams
	if old.Name != next.Name {
		p.Name = pgtype.Text{String: next.Name, Valid: true}
	}
	if old.DiscountKind != next.DiscountKind || old.Value != next.Value {
		p.DiscountKind = pgtype.Text{String: next.DiscountKind, Valid: true}
		p.Value = pgtype.Int8{Int64: next.Value, Valid: true}
	}
	if !eqPtr(old.MaxDiscount, next.MaxDiscount) {
		p.SetMaxDiscount = true
		if next.MaxDiscount != nil {
			p.MaxDiscount = pgtype.Int8{Int64: *next.MaxDiscount, Valid: true}
		}
	}
	if old.MinSubtotal != next.MinSubtotal {
		p.MinSubtotal = pgtype.Int8{Int64: next.MinSubtotal, Valid: true}
	}
	if !eqPtr(old.MaxUses, next.MaxUses) {
		p.MaxUses = pgtype.Int4{Int32: *next.MaxUses, Valid: true}
	}
	if !old.ValidFrom.Equal(next.ValidFrom) {
		p.ValidFrom = pgtype.Timestamptz{Time: next.ValidFrom, Valid: true}
	}
	if !old.ValidTo.Equal(next.ValidTo) {
		p.ValidTo = pgtype.Timestamptz{Time: next.ValidTo, Valid: true}
	}
	if old.Status != next.Status {
		p.Status = pgtype.Text{String: next.Status, Valid: true}
	}
	return p
}
