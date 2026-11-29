package inventory_test

import (
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/inventory"
)

// Xóa mềm 30 ngày của nhà cung cấp (Task 570 / S1, HV23; ADR-49).

func (e *invEnv) deleteSupplier(id uuid.UUID, version int64) (inventory.DeletedSupplier, error) {
	var d inventory.DeletedSupplier
	err := e.app(func(tx pgx.Tx) error {
		var err error
		d, err = inventory.DeleteSupplier(e.t.Context(), tx, id, version, staffActor())
		return err //nolint:wrapcheck // test
	})
	return d, err
}

func (e *invEnv) restoreSupplier(id uuid.UUID, version int64) (inventory.Supplier, error) {
	var s inventory.Supplier
	err := e.app(func(tx pgx.Tx) error {
		var err error
		s, err = inventory.RestoreSupplier(e.t.Context(), tx, id, version, staffActor())
		return err //nolint:wrapcheck // test
	})
	return s, err
}

func (e *invEnv) deletedSuppliers() []uuid.UUID {
	e.t.Helper()
	var ids []uuid.UUID
	if err := e.app(func(tx pgx.Tx) error {
		ds, err := inventory.ListDeletedSuppliers(e.t.Context(), tx)
		for _, d := range ds {
			ids = append(ids, d.ID)
		}
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return ids
}

func supplierIDs(ss []inventory.Supplier) []uuid.UUID {
	out := make([]uuid.UUID, 0, len(ss))
	for _, s := range ss {
		out = append(out, s.ID)
	}
	return out
}

func TestSupplierSoftDelete_HideRestoreNameReuse(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	s, err := e.createSupplier(inventory.SupplierInput{Name: "Xưởng Hoa", Phone: "0911222333", Note: "Lụa"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := e.deleteSupplier(s.ID, s.Version+1); !errors.Is(err, inventory.ErrVersionConflict) {
		t.Fatalf("version lệch: %v", err)
	}
	d, err := e.deleteSupplier(s.ID, s.Version)
	if err != nil {
		t.Fatal(err)
	}
	if d.ID != s.ID || d.Name != "Xưởng Hoa" || d.Version != s.Version+1 ||
		!d.RestoreUntil.Equal(d.DeletedAt.Add(inventory.SoftDeleteDays*24*time.Hour)) {
		t.Fatalf("nhà cung cấp đã xóa = %+v", d)
	}
	if got := e.listSuppliers("", true); len(got) != 0 {
		t.Fatalf("danh sách (cả lưu trữ) còn nhà cung cấp đã xóa: %v", supplierIDs(got))
	}
	if got := e.deletedSuppliers(); len(got) != 1 || got[0] != s.ID {
		t.Fatalf("Đã xóa = %v", got)
	}
	if _, err := e.updateSupplier(s.ID, d.Version, inventory.SupplierPatch{Note: ptr("x")}); !errors.Is(err, inventory.ErrNotFound) {
		t.Fatalf("sửa nhà cung cấp đã xóa: %v", err)
	}
	if _, err := e.createDoc(inventory.DocumentInput{Kind: inventory.KindImport, SupplierID: &s.ID}); !errors.Is(err, inventory.ErrNotFound) {
		t.Fatalf("phiếu nhập với nhà cung cấp đã xóa: %v", err)
	}
	if _, err := e.deleteSupplier(s.ID, d.Version); !errors.Is(err, inventory.ErrNotFound) {
		t.Fatalf("xóa lần hai: %v", err)
	}

	// Tên của nhà cung cấp đã xóa dùng lại được; khôi phục khi tên đã có người dùng → ErrSupplierNameTaken, không đổi gì.
	other, err := e.createSupplier(inventory.SupplierInput{Name: "Xưởng Hoa"})
	if err != nil {
		t.Fatalf("tạo trùng tên của nhà cung cấp đã xóa: %v", err)
	}
	if _, err := e.restoreSupplier(s.ID, d.Version); !errors.Is(err, inventory.ErrSupplierNameTaken) {
		t.Fatalf("khôi phục trùng tên: %v, muốn ErrSupplierNameTaken", err)
	}
	if got := e.deletedSuppliers(); len(got) != 1 {
		t.Fatalf("khôi phục bị từ chối vẫn đổi Đã xóa: %v", got)
	}
	if _, err := e.updateSupplier(other.ID, other.Version, inventory.SupplierPatch{Name: ptr("Xưởng Hoa 2")}); err != nil {
		t.Fatal(err)
	}
	r, err := e.restoreSupplier(s.ID, d.Version)
	if err != nil {
		t.Fatal(err)
	}
	if r.Name != "Xưởng Hoa" || string(r.Phone) != "0911222333" || r.Note != "Lụa" || r.Status != inventory.SupplierActive ||
		r.Version != d.Version+1 {
		t.Fatalf("khôi phục = %+v", r)
	}
	if got := e.listSuppliers("hoa", false); len(got) != 2 {
		t.Fatalf("danh sách sau khôi phục: %v", supplierIDs(got))
	}
	if _, err := e.restoreSupplier(s.ID, r.Version); !errors.Is(err, inventory.ErrNotFound) {
		t.Fatalf("khôi phục nhà cung cấp đang dùng: %v", err)
	}
}

// Phiếu nhập nháp đang dùng nhà cung cấp → không xóa được (ADR-49 mục 4); phiếu đã ghi sổ thì xóa được, phiếu cũ vẫn
// đọc ra tên.
func TestSupplierSoftDelete_InUseByDraft(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	s, err := e.createSupplier(inventory.SupplierInput{Name: "Xưởng Lan"})
	if err != nil {
		t.Fatal(err)
	}
	doc := e.newDoc(inventory.DocumentInput{Kind: inventory.KindImport, SupplierID: &s.ID}, line(e.stock(1), 2))
	if _, err := e.deleteSupplier(s.ID, s.Version); !errors.Is(err, inventory.ErrSupplierInUse) {
		t.Fatalf("xóa khi còn phiếu nháp: %v, muốn ErrSupplierInUse", err)
	}
	if _, err := e.post(doc, staffActor()); err != nil {
		t.Fatal(err)
	}
	if _, err := e.deleteSupplier(s.ID, s.Version); err != nil {
		t.Fatalf("xóa sau khi phiếu đã ghi sổ: %v", err)
	}
	if got := e.getDoc(doc.ID); got.SupplierName != "Xưởng Lan" {
		t.Fatalf("phiếu cũ đọc ra tên %q", got.SupplierName)
	}
}

func TestSupplierSoftDelete_TenantExpiredPurge(t *testing.T) {
	t.Parallel()
	e := newInvEnv(t)
	old, err := e.createSupplier(inventory.SupplierInput{Name: "Cũ", Phone: "0911222333", Note: "ghi chú"})
	if err != nil {
		t.Fatal(err)
	}
	fresh, err := e.createSupplier(inventory.SupplierInput{Name: "Mới"})
	if err != nil {
		t.Fatal(err)
	}
	dOld, err := e.deleteSupplier(old.ID, old.Version)
	if err != nil {
		t.Fatal(err)
	}
	dFresh, err := e.deleteSupplier(fresh.ID, fresh.Version)
	if err != nil {
		t.Fatal(err)
	}
	// Tenant khác: không thấy, không khôi phục được.
	b := newInvEnvOn(t, e.staff, "B")
	if got := b.deletedSuppliers(); len(got) != 0 {
		t.Fatalf("tenant khác thấy Đã xóa: %v", got)
	}
	if _, err := b.restoreSupplier(fresh.ID, dFresh.Version); !errors.Is(err, inventory.ErrNotFound) {
		t.Fatalf("tenant khác khôi phục: %v", err)
	}

	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), "UPDATE inventory.suppliers SET deleted_at = now() - interval '31 days' WHERE id = $1", old.ID)
		return err //nolint:wrapcheck // test
	})
	if got := e.deletedSuppliers(); len(got) != 1 || got[0] != fresh.ID {
		t.Fatalf("Đã xóa (quá hạn không hiện) = %v", got)
	}
	if _, err := e.restoreSupplier(old.ID, dOld.Version); !errors.Is(err, inventory.ErrRestoreExpired) {
		t.Fatalf("khôi phục quá hạn: %v", err)
	}
	purge := e.purgeSuppliers
	if n := purge(); n != 1 {
		t.Fatalf("dọn: %d dòng, muốn 1", n)
	}
	if n := purge(); n != 0 {
		t.Fatalf("dọn lần hai: %d dòng", n)
	}
	if n := e.staff.CountIn(t, e.tenant, "SELECT count(*) FROM inventory.suppliers WHERE id = $1 AND purged_at IS NOT NULL AND phone = '' AND note = '' AND name = 'Cũ'", old.ID); n != 1 {
		t.Fatal("nhà cung cấp đã dọn còn SĐT, ghi chú hay mất tên")
	}
	if _, err := e.restoreSupplier(old.ID, dOld.Version); !errors.Is(err, inventory.ErrRestoreExpired) {
		t.Fatalf("khôi phục đã dọn: %v", err)
	}
	if _, err := e.restoreSupplier(fresh.ID, dFresh.Version); err != nil {
		t.Fatalf("khôi phục nhà cung cấp xóa hôm nay: %v", err)
	}
}

// purgeSuppliers chạy hàm dọn nhà cung cấp đã xóa lúc này (crm_app), trả số dòng đã dọn.
func (e *invEnv) purgeSuppliers() (n int64) {
	e.t.Helper()
	if err := e.app(func(tx pgx.Tx) (err error) {
		n, err = inventory.PurgeDeletedSuppliers(e.t.Context(), tx, time.Now())
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return n
}
