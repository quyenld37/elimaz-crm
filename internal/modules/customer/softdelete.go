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
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/datadeletion"
)

// Xóa mềm 30 ngày của khách (Task 570 / S1, HV23; ADR-49). Xóa theo nhóm gộp: mọi hồ sơ cùng gốc nhận cùng mốc
// deleted_at; danh tính dời sang customer_deleted_identities (SĐT, PSID được nhả: đơn, tin mới tạo khách mới); hồ sơ
// sinh nhật dừng cùng mốc. Khôi phục trong SoftDeleteDays ngày đưa tất cả về như trước; danh tính đã thuộc khách khác →
// *IdentityTakenError, không đổi gì. Hàm dọn xóa dữ liệu cá nhân còn lại, giữ dòng cho đơn cũ.

const (
	// SoftDeleteDays là hạn khôi phục khách đã xóa.
	SoftDeleteDays = 30
	// maxDeletedCustomers: số dòng tối đa của "Đã xóa".
	maxDeletedCustomers = 200
	// purgeCustomerBatch: số nhóm tối đa mỗi lần dọn của một tenant.
	purgeCustomerBatch = 500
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

// PurgeDeleted là hàm dọn theo tenant (schedules.CleanupFunc): tối đa 500 nhóm xóa trước now − SoftDeleteDays ngày
// (khóa cả nhóm SKIP LOCKED, không chờ khóa) bị xóa hẳn danh tính đã cất, hồ sơ sinh nhật, dữ liệu địa chỉ; tên thành "Khách đã xóa", bỏ
// ngày sinh, đặt purged_at. Dòng khách còn cho đơn cũ. Trả số nhóm đã dọn.
func PurgeDeleted(ctx context.Context, tx pgx.Tx, now time.Time) (int64, error) {
	q := store.New(tx)
	cutoff := pgtype.Timestamptz{Time: now.Add(-SoftDeleteDays * 24 * time.Hour), Valid: true}
	roots, err := q.ListExpiredDeletedRoots(ctx, store.ListExpiredDeletedRootsParams{Cutoff: cutoff, Lim: purgeCustomerBatch})
	if err != nil {
		return 0, fmt.Errorf("đọc khách đã xóa quá hạn: %w", err)
	}
	if len(roots) == 0 {
		return 0, nil
	}
	ready, err := fullyLockedGroups(ctx, q, roots)
	if err != nil || len(ready) == 0 {
		return 0, err
	}
	members, err := q.PurgeGroupMembers(ctx, store.PurgeGroupMembersParams{
		Now: pgtype.Timestamptz{Time: now, Valid: true}, Roots: ready, Cutoff: cutoff,
	})
	if err != nil {
		return 0, fmt.Errorf("dọn hồ sơ khách đã xóa: %w", err)
	}
	if len(members) == 0 { // khôi phục vừa commit trước khi khóa
		return 0, nil
	}
	if err := q.DeleteParkedIdentities(ctx, members); err != nil {
		return 0, fmt.Errorf("xóa danh tính đã cất: %w", err)
	}
	if err := q.WipeGroupAddresses(ctx, store.WipeGroupAddressesParams{Now: now, Ids: members}); err != nil {
		return 0, fmt.Errorf("xóa địa chỉ của khách đã xóa: %w", err)
	}
	if err := q.DeleteGroupBirthdays(ctx, members); err != nil {
		return 0, fmt.Errorf("xóa hồ sơ sinh nhật của khách đã xóa: %w", err)
	}
	if err := wipeGroupContent(ctx, tx, q, purgedRoots(ready, members), members); err != nil {
		return 0, err
	}
	return int64(len(ready)), nil
}

// purgedRoots trả các gốc trong ready thật sự vừa dọn (gốc là một hồ sơ của nhóm mình: có trong members); nhóm
// khôi phục vừa commit trước khi khóa không có trong members nên không nhận audit customer.purge.
func purgedRoots(ready, members []uuid.UUID) []uuid.UUID {
	out := make([]uuid.UUID, 0, len(ready))
	for _, r := range ready {
		if slices.Contains(members, r) {
			out = append(out, r)
		}
	}
	return out
}

// wipeGroupContent (Task 607) xóa nội dung ghi chú, góp ý của các hồ sơ members (dưới cờ app.erasure) và ghi một dòng
// audit customer.purge (người làm system, chỉ tên phần đã xóa) cho mỗi nhóm của roots. Dữ liệu khách ở module khác do
// hàm dọn của module đó làm sau (đọc customers_v.purged_at).
func wipeGroupContent(ctx context.Context, tx pgx.Tx, q *store.Queries, roots, members []uuid.UUID) error {
	if err := datadeletion.WithErasure(ctx, tx, func() error {
		if _, err := q.WipeGroupNotes(ctx, store.WipeGroupNotesParams{Text: datadeletion.ErasedText, Ids: members}); err != nil {
			return fmt.Errorf("xóa ghi chú của khách đã xóa: %w", err)
		}
		if _, err := q.WipeGroupFeedback(ctx, store.WipeGroupFeedbackParams{Text: datadeletion.ErasedText, Ids: members}); err != nil {
			return fmt.Errorf("xóa góp ý của khách đã xóa: %w", err)
		}
		return nil
	}); err != nil {
		return err //nolint:wrapcheck // đã bọc ở trên hoặc trong datadeletion
	}
	tenantID, err := datadeletion.TenantOf(ctx, tx)
	if err != nil {
		return err //nolint:wrapcheck // datadeletion đã bọc
	}
	after := map[string]any{
		"name": true, "birthday": true, "identities": true, "addresses": true, "birthdayProfiles": true,
		"notes": true, "feedback": true,
	}
	for _, root := range roots {
		if err := identity.RecordAudit(ctx, tx, identity.AuditEntry{
			TenantID: tenantID, ActorType: ActorSystem, Action: "customer.purge", EntityType: "customer",
			EntityID: root.String(), After: after,
		}); err != nil {
			return fmt.Errorf("ghi audit customer.purge: %w", err)
		}
	}
	return nil
}

// fullyLockedGroups khóa (SKIP LOCKED, id tăng dần) mọi hồ sơ của các nhóm roots và trả các gốc mà mọi hồ sơ của nhóm
// đều đã khóa được; nhóm có hồ sơ đang bị giữ (khôi phục, gộp đang chạy) để kỳ dọn sau. Nhóm đã xóa không đổi thành
// viên (gộp, hoàn tác từ chối nhóm đã xóa) nên số đếm không khóa vẫn đúng.
func fullyLockedGroups(ctx context.Context, q *store.Queries, roots []uuid.UUID) ([]uuid.UUID, error) {
	counts, err := q.CountGroupMembers(ctx, roots)
	if err != nil {
		return nil, fmt.Errorf("đếm hồ sơ của nhóm đã xóa: %w", err)
	}
	locked, err := q.LockGroupsNoWait(ctx, roots)
	if err != nil {
		return nil, fmt.Errorf("khóa nhóm khách đã xóa: %w", err)
	}
	got := make(map[uuid.UUID]int32, len(roots))
	for _, r := range locked {
		got[r.RootID]++
	}
	ready := make([]uuid.UUID, 0, len(counts))
	for _, c := range counts {
		if got[c.RootID] == c.N {
			ready = append(ready, c.RootID)
		}
	}
	return ready, nil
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
