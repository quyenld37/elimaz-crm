package customer

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/customer/internal/store"
)

// Xóa mềm 30 ngày của khách (Task 570 / S1, HV23; ADR-49). Xóa theo nhóm gộp: mọi hồ sơ cùng gốc nhận cùng mốc
// deleted_at; danh tính dời sang customer_deleted_identities (SĐT, PSID được nhả: đơn, tin mới tạo khách mới); hồ sơ
// sinh nhật dừng cùng mốc. Khôi phục trong SoftDeleteDays ngày đưa tất cả về như trước; danh tính đã thuộc khách khác →
// *IdentityTakenError, không đổi gì. Quá hạn chỉ hết đường khôi phục: hồ sơ giữ nguyên, không bị
// xóa hay ẩn danh (Task 713, chủ shop 17/12).

const (
	// SoftDeleteDays là hạn khôi phục khách đã xóa.
	SoftDeleteDays = 30
	// maxDeletedCustomers: số dòng tối đa của "Đã xóa".
	maxDeletedCustomers = 200
)

var (
	// ErrCustomerDeleted là lỗi khi hồ sơ khách đã xóa (đang ở "Đã xóa"): không gắn được vào đơn mới.
	ErrCustomerDeleted = errors.New("customer: khách đã xóa")
	// ErrRestoreExpired là lỗi khi khách đã xóa quá SoftDeleteDays ngày (hay đã dọn): không khôi phục được.
	ErrRestoreExpired = errors.New("customer: quá hạn khôi phục")
)

// DeletedCustomer là một nhóm khách trong "Đã xóa" (theo hồ sơ gốc): RestoreUntil = DeletedAt + SoftDeleteDays ngày;
// DeletedBy nil khi không rõ. FullName là dữ liệu cá nhân (kiểu Name tự che khi ghi log).
type DeletedCustomer struct {
	ID           uuid.UUID
	Code         string
	FullName     Name
	Version      int64
	DeletedAt    time.Time
	RestoreUntil time.Time
	DeletedBy    *uuid.UUID
}

// lockedGroup là nhóm khách đã khóa (mọi hồ sơ, id tăng dần) cùng trạng thái xóa của gốc đọc dưới khóa.
type lockedGroup struct {
	tenantID, rootID uuid.UUID
	members          []uuid.UUID
	state            store.GetDeletedStateRow
}

// lockGroup khóa mọi hồ sơ của nhóm có id (ADR-46 nhóm 5: customers theo id tăng dần, như LockCustomers của gộp) và
// đọc trạng thái của gốc dưới khóa. Nhóm đổi giữa lúc đọc và lúc khóa (gộp, hoàn tác song song) → ErrVersionConflict.
func lockGroup(ctx context.Context, tx pgx.Tx, id uuid.UUID) (lockedGroup, error) {
	root, err := RootOf(ctx, tx, id)
	if err != nil {
		return lockedGroup{}, err
	}
	members, err := GroupMembers(ctx, tx, root)
	if err != nil {
		return lockedGroup{}, err
	}
	q := store.New(tx)
	locked, err := q.LockCustomers(ctx, members)
	if err != nil {
		return lockedGroup{}, fmt.Errorf("khóa nhóm khách: %w", err)
	}
	if len(locked) != len(members) || len(locked) == 0 {
		return lockedGroup{}, ErrVersionConflict
	}
	for _, r := range locked {
		if r.RootID != root {
			return lockedGroup{}, ErrVersionConflict
		}
	}
	again, err := GroupMembers(ctx, tx, root)
	switch {
	case err != nil:
		return lockedGroup{}, err
	case !slices.Equal(again, members):
		return lockedGroup{}, ErrVersionConflict
	}
	st, err := q.GetDeletedState(ctx, root)
	if err != nil {
		return lockedGroup{}, fmt.Errorf("đọc trạng thái xóa của khách: %w", err)
	}
	return lockedGroup{tenantID: locked[0].TenantID, rootID: root, members: members, state: st}, nil
}

// DeleteCustomer chuyển cả nhóm của hồ sơ id (gốc hay hồ sơ con) vào "Đã xóa" khi version của gốc còn khớp: mốc
// deleted_at = now cho mọi hồ sơ (version tăng 1), danh tính dời sang bảng cất, hồ sơ sinh nhật đang nhận quà dừng cùng
// mốc; audit customer.delete (chỉ mã), báo hiệu customer.changed. Đơn cũ giữ nguyên. Lỗi: ErrNotFound (không có, đã
// xóa, tenant khác), ErrVersionConflict.
func (w Writer) DeleteCustomer(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, a Actor, now time.Time,
) (DeletedCustomer, error) {
	if err := w.check(); err != nil {
		return DeletedCustomer{}, err
	}
	g, err := lockGroup(ctx, tx, id)
	switch {
	case err != nil:
		return DeletedCustomer{}, err
	case g.state.DeletedAt.Valid:
		return DeletedCustomer{}, ErrNotFound
	case g.state.Version != version:
		return DeletedCustomer{}, ErrVersionConflict
	}
	q := store.New(tx)
	at := pgtype.Timestamptz{Time: now, Valid: true}
	if _, err := q.SoftDeleteGroup(ctx, store.SoftDeleteGroupParams{Now: at, DeletedBy: a.createdBy(), Ids: g.members}); err != nil {
		return DeletedCustomer{}, fmt.Errorf("xóa nhóm khách: %w", err)
	}
	parked, err := q.ParkGroupIdentities(ctx, g.members)
	if err != nil {
		return DeletedCustomer{}, fmt.Errorf("cất danh tính của khách đã xóa: %w", err)
	}
	if err := q.StopGroupBirthdays(ctx, store.StopGroupBirthdaysParams{At: at, Ids: g.members}); err != nil {
		return DeletedCustomer{}, fmt.Errorf("dừng hồ sơ sinh nhật của khách đã xóa: %w", err)
	}
	if err := w.audit(ctx, tx, g.tenantID, a, "customer.delete", g.rootID, map[string]any{"version": version},
		map[string]any{"version": version + 1, "members": len(g.members), "identities": parked}); err != nil {
		return DeletedCustomer{}, err
	}
	if err := w.signal(ctx, tx, g.tenantID, g.rootID); err != nil {
		return DeletedCustomer{}, err
	}
	return deletedCustomerOf(g.rootID, g.state.Code, g.state.FullName, version+1, now, a.createdBy()), nil
}

// RestoreCustomer đưa nhóm của hồ sơ id từ "Đã xóa" về như trước khi version của gốc còn khớp: danh tính chèn lại,
// hồ sơ sinh nhật dừng vì lần xóa đó bật lại, version tăng 1; audit customer.restore, báo hiệu. Lỗi: ErrNotFound (không
// có, đang dùng, tenant khác), ErrVersionConflict, ErrRestoreExpired (xóa quá SoftDeleteDays ngày tính tới now, hay đã
// dọn), *IdentityTakenError (một SĐT, PSID đã thuộc khách khác: không đổi gì; tx phải lùi).
func (w Writer) RestoreCustomer(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, a Actor, now time.Time,
) (Customer, error) {
	if err := w.check(); err != nil {
		return Customer{}, err
	}
	g, err := lockGroup(ctx, tx, id)
	switch {
	case err != nil:
		return Customer{}, err
	case !g.state.DeletedAt.Valid:
		return Customer{}, ErrNotFound
	case g.state.PurgedAt.Valid || !now.Before(g.state.DeletedAt.Time.Add(SoftDeleteDays*24*time.Hour)):
		return Customer{}, ErrRestoreExpired
	case g.state.Version != version:
		return Customer{}, ErrVersionConflict
	}
	q := store.New(tx)
	owner, err := q.FirstTakenParkedIdentity(ctx, g.members)
	switch {
	case err == nil:
		return Customer{}, &IdentityTakenError{OwnerRootID: owner}
	case !errors.Is(err, pgx.ErrNoRows):
		return Customer{}, fmt.Errorf("kiểm danh tính đã cất: %w", err)
	}
	want, err := q.CountParkedIdentities(ctx, g.members)
	if err != nil {
		return Customer{}, fmt.Errorf("đếm danh tính đã cất: %w", err)
	}
	got, err := q.UnparkGroupIdentities(ctx, g.members)
	if err != nil {
		return Customer{}, fmt.Errorf("chèn lại danh tính: %w", err)
	}
	if got != int64(want) { // một yêu cầu song song vừa giữ một danh tính sau lần kiểm trên
		return Customer{}, ErrIdentityTaken
	}
	if err := q.DeleteParkedIdentities(ctx, g.members); err != nil {
		return Customer{}, fmt.Errorf("xóa danh tính đã cất: %w", err)
	}
	if _, err := q.RestoreGroup(ctx, store.RestoreGroupParams{Now: now, Ids: g.members}); err != nil {
		return Customer{}, fmt.Errorf("khôi phục nhóm khách: %w", err)
	}
	if err := q.ResumeGroupBirthdays(ctx, store.ResumeGroupBirthdaysParams{
		Now: now, Ids: g.members, DeletedAt: g.state.DeletedAt,
	}); err != nil {
		return Customer{}, fmt.Errorf("bật lại hồ sơ sinh nhật: %w", err)
	}
	if err := w.audit(ctx, tx, g.tenantID, a, "customer.restore", g.rootID, map[string]any{"version": version},
		map[string]any{"version": version + 1, "members": len(g.members), "identities": got}); err != nil {
		return Customer{}, err
	}
	if err := w.signal(ctx, tx, g.tenantID, g.rootID); err != nil {
		return Customer{}, err
	}
	return getOne(ctx, tx, g.rootID)
}

// ListDeleted trả "Đã xóa": nhóm khách (theo gốc) xóa trong SoftDeleteDays ngày tính tới now, chưa dọn, mới xóa trước,
// tối đa 200 dòng.
func ListDeleted(ctx context.Context, tx pgx.Tx, now time.Time) ([]DeletedCustomer, error) {
	rows, err := store.New(tx).ListDeletedRoots(ctx, store.ListDeletedRootsParams{
		Since: pgtype.Timestamptz{Time: now.Add(-SoftDeleteDays * 24 * time.Hour), Valid: true}, Lim: maxDeletedCustomers,
	})
	if err != nil {
		return nil, fmt.Errorf("đọc khách đã xóa: %w", err)
	}
	out := make([]DeletedCustomer, 0, len(rows))
	for _, r := range rows {
		out = append(out, deletedCustomerOf(r.ID, r.Code, r.FullName, r.Version, r.DeletedAt.Time, r.DeletedBy))
	}
	return out, nil
}

// liveRootOf trả gốc của hồ sơ id chưa xóa; không có, đã xóa, tenant khác → ErrNotFound.
func liveRootOf(ctx context.Context, tx pgx.Tx, id uuid.UUID) (uuid.UUID, error) {
	root, err := store.New(tx).GetLiveRootOf(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, ErrNotFound
	}
	if err != nil {
		return uuid.Nil, fmt.Errorf("đọc gốc của khách: %w", err)
	}
	return root, nil
}

// deletedCustomerOf dựng một dòng "Đã xóa"; by là cột deleted_by (rỗng: không rõ người xóa).
func deletedCustomerOf(id uuid.UUID, code, name string, version int64, at time.Time, by pgtype.UUID) DeletedCustomer {
	var who *uuid.UUID
	if u := uuid.UUID(by.Bytes); by.Valid {
		who = &u
	}
	return DeletedCustomer{
		ID: id, Code: code, FullName: Name(name), Version: version, DeletedAt: at,
		RestoreUntil: at.AddDate(0, 0, SoftDeleteDays), DeletedBy: who,
	}
}
