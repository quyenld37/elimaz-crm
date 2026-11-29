package customer_test

import (
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
)

// Xóa mềm 30 ngày của khách (Task 570 / S1, HV23; ADR-49): xóa theo nhóm gộp, nhả SĐT, khôi phục, quá hạn, dọn.

func (e *writeEnv) deleteCustomer(tenant, id uuid.UUID, version int64, now time.Time) (customer.DeletedCustomer, error) {
	var d customer.DeletedCustomer
	err := e.try(tenant, func(tx pgx.Tx) error {
		var err error
		d, err = e.w.DeleteCustomer(e.t.Context(), tx, id, version, e.actor, now)
		return err //nolint:wrapcheck // test
	})
	return d, err
}

func (e *writeEnv) restoreCustomer(tenant, id uuid.UUID, version int64, now time.Time) (customer.Customer, error) {
	var c customer.Customer
	err := e.try(tenant, func(tx pgx.Tx) error {
		var err error
		c, err = e.w.RestoreCustomer(e.t.Context(), tx, id, version, e.actor, now)
		return err //nolint:wrapcheck // test
	})
	return c, err
}

func (e *writeEnv) deletedCustomers(tenant uuid.UUID, now time.Time) []uuid.UUID {
	e.t.Helper()
	var ids []uuid.UUID
	if err := e.try(tenant, func(tx pgx.Tx) error {
		ds, err := customer.ListDeleted(e.t.Context(), tx, now)
		for _, d := range ds {
			ids = append(ids, d.ID)
		}
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return ids
}

func (e *writeEnv) searchRoots(q string) []uuid.UUID {
	e.t.Helper()
	var ids []uuid.UUID
	e.inTx(func(tx pgx.Tx) error {
		hits, err := customer.Search(e.t.Context(), tx, q, 20)
		for _, h := range hits {
			ids = append(ids, h.RootID)
		}
		return err //nolint:wrapcheck // test
	})
	return ids
}

func (e *writeEnv) listRoots() []uuid.UUID {
	e.t.Helper()
	var ids []uuid.UUID
	e.inTx(func(tx pgx.Tx) error {
		hits, _, err := customer.List(e.t.Context(), tx, customer.ListFilter{Limit: 50})
		for _, h := range hits {
			ids = append(ids, h.RootID)
		}
		return err //nolint:wrapcheck // test
	})
	return ids
}

// seedBirthday thêm hồ sơ sinh nhật (chủ bảng) cho hồ sơ id; stopped: đã dừng từ trước.
func (e *writeEnv) seedBirthday(id uuid.UUID, phone, token string, stopped bool) {
	e.t.Helper()
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(e.t.Context(), `INSERT INTO customer.birthday_profiles (tenant_id, customer_id, phone, day, month,
			stop_token, source, stopped_at) VALUES ($1, $2, $3, 5, 6, $4, 'staff', CASE WHEN $5 THEN now() END)`,
			e.tenant, id, phone, token, stopped)
		return err //nolint:wrapcheck // test
	})
}

func contains(ids []uuid.UUID, id uuid.UUID) bool {
	for _, x := range ids {
		if x == id {
			return true
		}
	}
	return false
}

func TestDeleteCustomer_GroupHiddenPhoneReleasedRestore(t *testing.T) {
	t.Parallel()
	e := newWriteEnv(t)
	a := e.create(customer.CreateInput{FullName: "Nguyễn Lan", Phone: "0912345678", Address: ptrAddr(addrIn("T01001"))})
	b := e.create(customer.CreateInput{FullName: "Lan Nguyễn", Phone: "0987654321"})
	e.mustMerge(a.ID, b.ID)
	e.seedBirthday(a.ID, "+84912345678", "tok-a-0000000000000001", false)
	e.seedBirthday(b.ID, "+84987654321", "tok-b-0000000000000001", true) // đã dừng trước khi xóa: giữ dừng
	root := e.get(a.ID)

	if _, err := e.deleteCustomer(e.tenant, b.ID, root.Version+1, e.now); !errors.Is(err, customer.ErrVersionConflict) {
		t.Fatalf("version lệch: %v", err)
	}
	// Xóa từ hồ sơ con: cả nhóm vào "Đã xóa" (một dòng là gốc).
	d, err := e.deleteCustomer(e.tenant, b.ID, root.Version, e.now)
	if err != nil {
		t.Fatal(err)
	}
	if d.ID != a.ID || d.Code != a.Code || d.Version != root.Version+1 || !d.DeletedAt.Equal(e.now) ||
		!d.RestoreUntil.Equal(e.now.Add(customer.SoftDeleteDays*24*time.Hour)) {
		t.Fatalf("khách đã xóa = %+v", d)
	}
	e.checkDeletedHidden(a, b)
	e.checkDeletedRefusesWrites(a, b, d)
	e.checkRestoreAfterPhoneReuse(a, b, d)
}

// expectCount đòi câu đếm q (chủ bảng, tenant A) ra want.
func (e *writeEnv) expectCount(name string, want int, q string, args ...any) {
	e.t.Helper()
	if n := e.count(q, args...); n != want {
		e.t.Errorf("%s: %d, muốn %d", name, n, want)
	}
}

// checkDeletedHidden: nhóm a (gốc), b (con) vừa xóa lúc e.now: mốc xóa cả nhóm, danh tính đã cất, sinh nhật dừng theo
// lần xóa, không ở danh sách và tìm; vẫn đọc theo mã (đơn cũ) và mang DeletedAt.
func (e *writeEnv) checkDeletedHidden(a, b customer.Customer) {
	e.t.Helper()
	if got := e.deletedCustomers(e.tenant, e.now); len(got) != 1 || got[0] != a.ID {
		e.t.Fatalf("Đã xóa = %v", got)
	}
	e.expectCount("hồ sơ của nhóm có mốc xóa", 2, `SELECT count(*) FROM customer.customers WHERE root_id = $1 AND deleted_at = $2`, a.ID, e.now)
	e.expectCount("danh tính còn trong customer_identities", 0, `SELECT count(*) FROM customer.customer_identities WHERE customer_id IN ($1, $2)`, a.ID, b.ID)
	e.expectCount("danh tính đã cất", 2, `SELECT count(*) FROM customer.customer_deleted_identities WHERE customer_id IN ($1, $2)`, a.ID, b.ID)
	e.expectCount("hồ sơ sinh nhật dừng theo lần xóa", 1, `SELECT count(*) FROM customer.birthday_profiles WHERE stopped_at = $1`, e.now)
	e.expectCount("customers_v có deleted_at", 1, `SELECT count(*) FROM customer.customers_v WHERE id = $1 AND deleted_at IS NOT NULL`, a.ID)
	for _, q := range []string{"0912345678", a.Code, "Nguyễn Lan"} {
		if contains(e.searchRoots(q), a.ID) {
			e.t.Errorf("tìm %q ra khách đã xóa", q)
		}
	}
	if contains(e.listRoots(), a.ID) {
		e.t.Error("danh sách có khách đã xóa")
	}
	if p := e.get(b.ID); p.DeletedAt == nil || !p.DeletedAt.Equal(e.now) || p.ID != a.ID {
		e.t.Fatalf("hồ sơ đã xóa đọc theo mã: %+v", p.Customer)
	}
}

// checkDeletedRefusesWrites: đường ghi của nhân viên coi khách đã xóa là không có; lên đơn với mã khách đã xóa →
// ErrCustomerDeleted; gộp hai chiều, xóa lần hai → ErrNotFound.
func (e *writeEnv) checkDeletedRefusesWrites(a, b customer.Customer, d customer.DeletedCustomer) {
	e.t.Helper()
	other := e.create(customer.CreateInput{FullName: "Hà"})
	checks := []struct {
		name string
		err  error
		want error
	}{
		{"thêm SĐT", second(e.addIdentity(e.tenant, a.ID, customer.IdentityInput{Kind: customer.IdentityPhone, Value: "0900000001"})), customer.ErrNotFound},
		{"sửa hồ sơ", second(e.updateDeleted(a.ID, d.Version)), customer.ErrNotFound},
		{"lên đơn với mã khách", second(e.forOrder(customer.OrderCustomerInput{CustomerID: &b.ID, FullName: "x"})), customer.ErrCustomerDeleted},
		{"gộp khách đã xóa", second(e.merge(other.ID, a.ID)), customer.ErrNotFound},
		{"gộp vào khách đã xóa", second(e.merge(a.ID, other.ID)), customer.ErrNotFound},
		{"xóa lần hai", second(e.deleteCustomer(e.tenant, a.ID, d.Version, e.now)), customer.ErrNotFound},
	}
	for _, c := range checks {
		if !errors.Is(c.err, c.want) {
			e.t.Errorf("%s: %v, muốn %v", c.name, c.err, c.want)
		}
	}
}

// checkRestoreAfterPhoneReuse: SĐT đã nhả cho khách mới → khôi phục bị từ chối (IdentityTakenError), không đổi gì; xóa
// khách mới rồi khôi phục → danh tính, hồ sơ sinh nhật (chỉ hồ sơ dừng vì lần xóa) trở về, tìm và danh sách thấy lại.
func (e *writeEnv) checkRestoreAfterPhoneReuse(a, b customer.Customer, d customer.DeletedCustomer) {
	e.t.Helper()
	fresh := e.mustForOrder(customer.OrderCustomerInput{FullName: "Lan mới", Phone: "0912345678", PhoneIsCustomers: true, Source: customer.SourceWeb})
	if !fresh.Created || fresh.RootID == a.ID {
		e.t.Fatalf("đơn mới cùng SĐT: %+v", fresh)
	}
	_, err := e.restoreCustomer(e.tenant, a.ID, d.Version, e.now.Add(time.Hour))
	var taken *customer.IdentityTakenError
	if !errors.As(err, &taken) || taken.OwnerRootID != fresh.RootID {
		e.t.Fatalf("khôi phục trùng SĐT: %v, muốn IdentityTakenError của %s", err, fresh.RootID)
	}
	if got := e.deletedCustomers(e.tenant, e.now); len(got) != 1 {
		e.t.Fatalf("khôi phục bị từ chối vẫn đổi Đã xóa: %v", got)
	}
	if _, err := e.deleteCustomer(e.tenant, fresh.RootID, e.get(fresh.RootID).Version, e.now); err != nil {
		e.t.Fatal(err)
	}
	r, err := e.restoreCustomer(e.tenant, a.ID, d.Version, e.now.Add(time.Hour))
	if err != nil {
		e.t.Fatal(err)
	}
	if r.ID != a.ID || r.Version != d.Version+1 || r.DeletedAt != nil {
		e.t.Fatalf("khôi phục = %+v", r)
	}
	e.expectCount("danh tính sau khôi phục", 2, `SELECT count(*) FROM customer.customer_identities WHERE customer_id IN ($1, $2)`, a.ID, b.ID)
	e.expectCount("danh tính còn trong bảng cất", 0, `SELECT count(*) FROM customer.customer_deleted_identities WHERE customer_id IN ($1, $2)`, a.ID, b.ID)
	e.expectCount("hồ sơ sinh nhật bật lại", 1, `SELECT count(*) FROM customer.birthday_profiles WHERE customer_id = $1 AND stopped_at IS NULL`, a.ID)
	e.expectCount("hồ sơ sinh nhật dừng từ trước vẫn dừng", 1, `SELECT count(*) FROM customer.birthday_profiles WHERE customer_id = $1 AND stopped_at IS NOT NULL`, b.ID)
	for _, action := range []string{"customer.delete", "customer.restore"} {
		e.expectCount("audit "+action, 1, `SELECT count(*) FROM identity.audit_logs WHERE action = $1 AND entity_id = $2`, action, a.ID.String())
	}
	if !contains(e.searchRoots("0987654321"), a.ID) || !contains(e.listRoots(), a.ID) {
		e.t.Fatal("tìm SĐT của hồ sơ con, danh sách sau khôi phục thiếu khách")
	}
	if _, err := e.restoreCustomer(e.tenant, a.ID, r.Version, e.now); !errors.Is(err, customer.ErrNotFound) {
		e.t.Errorf("khôi phục khách đang dùng: %v", err)
	}
}

// updateDeleted gọi Writer.Update đổi tên hồ sơ id ở version.
func (e *writeEnv) updateDeleted(id uuid.UUID, version int64) (customer.Customer, error) {
	var c customer.Customer
	name := "Tên mới"
	err := e.try(e.tenant, func(tx pgx.Tx) error {
		var err error
		c, err = e.w.Update(e.t.Context(), tx, id, version, customer.UpdateInput{FullName: &name}, e.actor, e.now)
		return err //nolint:wrapcheck // test
	})
	return c, err
}

func second[T any](_ T, err error) error { return err }

func TestDeleteCustomer_TenantExpiredPurge(t *testing.T) {
	t.Parallel()
	e := newWriteEnv(t)
	a := e.create(customer.CreateInput{FullName: "Nguyễn Lan", Phone: "0912345678", Address: ptrAddr(addrIn("T01001"))})
	e.seedBirthday(a.ID, "+84912345678", "tok-a-0000000000000002", false)
	keep := e.create(customer.CreateInput{FullName: "Còn trong hạn", Phone: "0911111111"})
	d, err := e.deleteCustomer(e.tenant, a.ID, a.Version, e.now)
	if err != nil {
		t.Fatal(err)
	}
	later := e.now.Add(10 * 24 * time.Hour)
	dKeep, err := e.deleteCustomer(e.tenant, keep.ID, keep.Version, later)
	if err != nil {
		t.Fatal(err)
	}
	// Tenant khác: không thấy, không xóa, không khôi phục.
	if got := e.deletedCustomers(e.other, later); len(got) != 0 {
		t.Fatalf("tenant khác thấy Đã xóa: %v", got)
	}
	if _, err := e.restoreCustomer(e.other, a.ID, d.Version, later); !errors.Is(err, customer.ErrNotFound) {
		t.Fatalf("tenant khác khôi phục: %v", err)
	}
	if _, err := e.deleteCustomer(e.other, a.ID, d.Version, later); !errors.Is(err, customer.ErrNotFound) {
		t.Fatalf("tenant khác xóa: %v", err)
	}

	expiredAt := e.now.Add((customer.SoftDeleteDays*24 + 1) * time.Hour)
	if got := e.deletedCustomers(e.tenant, expiredAt); len(got) != 1 || got[0] != keep.ID {
		t.Fatalf("Đã xóa lúc quá hạn = %v", got)
	}
	if _, err := e.restoreCustomer(e.tenant, a.ID, d.Version, expiredAt); !errors.Is(err, customer.ErrRestoreExpired) {
		t.Fatalf("khôi phục quá hạn: %v", err)
	}
	purge := e.purgeAt
	if n := purge(expiredAt); n != 1 {
		t.Fatalf("dọn: %d nhóm, muốn 1", n)
	}
	if n := purge(expiredAt); n != 0 {
		t.Fatalf("dọn lần hai: %d", n)
	}
	checks := map[string]string{
		"tên, ngày sinh, mốc dọn": `SELECT count(*) FROM customer.customers WHERE id = $1 AND purged_at IS NOT NULL
			AND full_name = 'Khách đã xóa' AND birthday IS NULL`,
		"danh tính đã cất còn": `SELECT 1 - count(*) FROM customer.customer_deleted_identities WHERE customer_id = $1`,
		"địa chỉ còn dữ liệu": `SELECT 1 - count(*) FROM customer.customer_addresses WHERE customer_id = $1
			AND (phone <> '' OR street <> '' OR recipient_name <> '' OR deleted_at IS NULL)`,
		"hồ sơ sinh nhật còn": `SELECT 1 - count(*) FROM customer.birthday_profiles WHERE customer_id = $1`,
	}
	for name, q := range checks {
		if n := e.count(q, a.ID); n != 1 {
			t.Errorf("sau dọn: %s (%d)", name, n)
		}
	}
	if _, err := e.restoreCustomer(e.tenant, a.ID, d.Version, e.now); !errors.Is(err, customer.ErrRestoreExpired) {
		t.Fatalf("khôi phục khách đã dọn: %v", err)
	}
	if _, err := e.restoreCustomer(e.tenant, keep.ID, dKeep.Version, expiredAt); err != nil {
		t.Fatalf("khách còn trong hạn khôi phục được: %v", err)
	}
}

// Hai người cùng xóa một khách cùng version: đúng một người thành công.
func TestDeleteCustomer_ConcurrentOnce(t *testing.T) {
	t.Parallel()
	e := newWriteEnv(t)
	a := e.create(customer.CreateInput{FullName: "Lan", Phone: "0912345678"})
	var wg sync.WaitGroup
	errs := make([]error, 2)
	for i := range errs {
		wg.Go(func() { _, errs[i] = e.deleteCustomer(e.tenant, a.ID, a.Version, e.now) })
	}
	wg.Wait()
	ok := 0
	for _, err := range errs {
		switch {
		case err == nil:
			ok++
		case errors.Is(err, customer.ErrNotFound), errors.Is(err, customer.ErrVersionConflict):
		default:
			t.Fatalf("lỗi lạ: %v", err)
		}
	}
	if ok != 1 {
		t.Fatalf("%d lần xóa thành công (%v)", ok, errs)
	}
	if n := e.count(`SELECT count(*) FROM customer.customer_deleted_identities WHERE customer_id = $1`, a.ID); n != 1 {
		t.Fatalf("danh tính đã cất: %d/1", n)
	}
}

// purgeAt chạy hàm dọn khách đã xóa lúc now (crm_app, tenant A), trả số nhóm đã dọn.
func (e *writeEnv) purgeAt(now time.Time) int64 {
	e.t.Helper()
	var n int64
	e.inTx(func(tx pgx.Tx) (err error) {
		n, err = customer.PurgeDeleted(e.t.Context(), tx, now)
		return err //nolint:wrapcheck // test
	})
	return n
}

func ptrAddr(a customer.AddressInput) *customer.AddressInput { return &a }

// Hàm dọn không chờ khóa (SKIP LOCKED cả nhóm, ADR-46 nhóm 5): một hồ sơ con đang bị giữ (khôi phục, gộp đang chạy) →
// nhóm để kỳ sau, không đổi gì; khi nhả khóa thì dọn được.
func TestPurgeDeleted_SkipsGroupWithLockedMember(t *testing.T) {
	t.Parallel()
	e := newWriteEnv(t)
	a := e.create(customer.CreateInput{FullName: "Gốc", Phone: "0912345678"})
	b := e.create(customer.CreateInput{FullName: "Con", Phone: "0987654321"})
	e.mustMerge(a.ID, b.ID)
	if _, err := e.deleteCustomer(e.tenant, a.ID, e.get(a.ID).Version, e.now); err != nil {
		t.Fatal(err)
	}
	expiredAt := e.now.Add((customer.SoftDeleteDays*24 + 1) * time.Hour)
	purge := func() int64 { return e.purgeAt(expiredAt) }
	holder, err := e.staff.App.Pool.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = holder.Rollback(t.Context()) }()
	if _, err := holder.Exec(t.Context(), `SELECT set_config('app.tenant_id', $1, true)`, e.tenant.String()); err != nil {
		t.Fatal(err)
	}
	if _, err := holder.Exec(t.Context(), `SELECT 1 FROM customer.customers WHERE id = $1 FOR UPDATE`, b.ID); err != nil {
		t.Fatal(err)
	}
	if n := purge(); n != 0 {
		t.Fatalf("dọn khi hồ sơ con đang bị giữ: %d nhóm, muốn 0", n)
	}
	if n := e.count(`SELECT count(*) FROM customer.customers WHERE root_id = $1 AND purged_at IS NULL`, a.ID); n != 2 {
		t.Fatalf("nhóm bị dọn dở: %d/2 hồ sơ chưa dọn", n)
	}
	if err := holder.Rollback(t.Context()); err != nil {
		t.Fatal(err)
	}
	if n := purge(); n != 1 {
		t.Fatalf("dọn sau khi nhả khóa: %d nhóm, muốn 1", n)
	}
	if n := e.count(`SELECT count(*) FROM customer.customers WHERE root_id = $1 AND purged_at IS NOT NULL`, a.ID); n != 2 {
		t.Fatalf("hồ sơ đã dọn: %d/2", n)
	}
}
