package identity_test

import (
	"context"
	"errors"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit"
)

// staffEnv: tenant có nhóm mẫu, Chủ A, Chủ B, Giám đốc M (toàn shop) và Nhân viên kho K (kho 1).
type staffEnv struct {
	t      *testing.T
	s      *testkit.Staff
	tenant uuid.UUID
	ids    map[string]uuid.UUID
}

const (
	emailA = "a@elimaz.test"
	emailB = "b@elimaz.test"
	emailM = "m@elimaz.test"
	emailK = "k@elimaz.test"
)

// kho trả mã cố định của kho thử thứ n (SetAccess không kiểm mã kho có thật).
func kho(n byte) uuid.UUID { return uuid.UUID{0: 0x11, 6: 0x40, 8: 0x80, 15: n} }

// atKho là phạm vi kho thử thứ n.
func atKho(n byte) identity.Scope {
	return identity.Scope{Type: identity.ScopeWarehouse, ID: kho(n).String()}
}

func newStaffEnv(t *testing.T) *staffEnv {
	t.Helper()
	s := testkit.OpenStaff(t)
	e := &staffEnv{t: t, s: s, ids: map[string]uuid.UUID{}}
	e.tenant = s.Tenant(t, "A")
	e.seedTenant(e.tenant)
	e.ids[emailA] = e.user(e.tenant, emailA, "owner")
	e.ids[emailB] = e.user(e.tenant, emailB, "owner")
	e.ids[emailM] = e.user(e.tenant, emailM, "director")
	e.ids[emailK] = e.user(e.tenant, emailK, "stock_staff", kho(1))
	return e
}

func (e *staffEnv) seedTenant(tenant uuid.UUID) {
	e.t.Helper()
	e.s.Exec(e.t, tenant, func(tx pgx.Tx) error { return identity.EnsureDefaultRoles(e.t.Context(), tx, tenant) })
}

// user chèn nhân viên đang hoạt động, xếp vào nhóm roleKey (rỗng: chưa xếp) ở các kho (không kho nào: toàn shop).
func (e *staffEnv) user(tenant uuid.UUID, email, roleKey string, warehouses ...uuid.UUID) uuid.UUID {
	e.t.Helper()
	id := e.s.User(e.t, tenant, email, "active")
	if roleKey != "" {
		e.assign(tenant, id, roleKey, warehouses...)
	}
	return id
}

// assign xếp nhóm bằng chủ bảng (dựng dữ liệu, không qua luật).
func (e *staffEnv) assign(tenant, userID uuid.UUID, roleKey string, warehouses ...uuid.UUID) {
	e.t.Helper()
	e.s.Exec(e.t, tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(e.t.Context(), `INSERT INTO identity.staff_access (tenant_id, user_id, role_id, warehouse_ids)
			SELECT $1, $2, id, $4 FROM identity.roles WHERE key = $3
			ON CONFLICT (tenant_id, user_id) DO UPDATE SET role_id = EXCLUDED.role_id, warehouse_ids = EXCLUDED.warehouse_ids,
				own_permissions = NULL`, tenant, userID, roleKey, warehouses)
		return err //nolint:wrapcheck // test
	})
}

// withUsersManager cho Giám đốc M thêm identity.users.manage (quyền riêng) rồi nạp M.
func (e *staffEnv) withUsersManager() identity.AuthUser {
	e.t.Helper()
	e.s.Grant(e.t, e.tenant, e.ids[emailM], []string{"identity.users.manage"}, identity.ScopeAll, "")
	return e.actor(emailM)
}

// actor nạp nhân viên như lớp HTTP (LoadUser bằng crm_app).
func (e *staffEnv) actor(email string) identity.AuthUser {
	e.t.Helper()
	u, err := identity.LoadUser(e.t.Context(), e.s.App, email)
	if err != nil {
		e.t.Fatalf("nạp %s: %v", email, err)
	}
	return u
}

// app chạy fn bằng crm_app trong ngữ cảnh tenant của e.
func (e *staffEnv) app(fn func(tx pgx.Tx) error) error {
	return tenancy.WithTenant(context.Background(), e.s.App, e.tenant, fn) //nolint:wrapcheck // test
}

func (e *staffEnv) staff(id uuid.UUID) identity.StaffRow {
	e.t.Helper()
	var row identity.StaffRow
	if err := e.app(func(tx pgx.Tx) error {
		var err error
		row, err = identity.GetStaff(context.Background(), tx, id)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatalf("đọc nhân viên: %v", err)
	}
	return row
}

func (e *staffEnv) setAccess(actor identity.AuthUser, target uuid.UUID, roleKey string, warehouses ...uuid.UUID) error {
	e.t.Helper()
	return e.setAccessAt(actor, target, e.staff(target).Version, identity.AccessInput{RoleKey: roleKey, WarehouseIDs: warehouses})
}

func (e *staffEnv) setAccessAt(actor identity.AuthUser, target uuid.UUID, version int64, in identity.AccessInput) error {
	return e.app(func(tx pgx.Tx) error {
		_, err := identity.SetAccess(context.Background(), tx, actor, target, version, in)
		return err //nolint:wrapcheck // test
	})
}

func (e *staffEnv) lock(actor identity.AuthUser, target uuid.UUID, locked bool) error {
	return e.app(func(tx pgx.Tx) error {
		_, err := identity.SetLocked(context.Background(), tx, actor, target, locked)
		return err //nolint:wrapcheck // test
	})
}

// activeOwners đếm nhân viên active ở nhóm Chủ.
func (e *staffEnv) activeOwners(tenant uuid.UUID) int {
	e.t.Helper()
	return e.s.CountIn(e.t, tenant, `SELECT count(*) FROM identity.users u
		JOIN identity.staff_access a ON a.user_id = u.id JOIN identity.roles r ON r.id = a.role_id AND r.key = 'owner'
		WHERE u.status = 'active'`)
}

func wantErr(t *testing.T, name string, err, want error) {
	t.Helper()
	if !errors.Is(err, want) {
		t.Errorf("%s: lỗi %v, mong %v", name, err, want)
	}
}

// Người gán phải có mọi quyền của người bị đổi, trước và sau khi đổi; nhóm Chủ không gán vào hay gỡ ra được từ màn.
func TestSetAccess_ExceedsActor(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	m, k := e.withUsersManager(), e.ids[emailK]

	wantErr(t, "M xếp K vào nhóm có quyền M thiếu", e.setAccess(m, k, "accounting"), identity.ErrGrantExceedsActor)
	if err := e.setAccess(m, k, "sales", kho(2), kho(1), kho(2)); err != nil {
		t.Fatalf("M xếp K vào Nhân viên bán hàng ở hai kho: %v", err)
	}
	if got := e.staff(k); got.RoleKey != "sales" || got.RoleName != "Nhân viên bán hàng" || got.HasOwn || got.IsOwner ||
		!slices.Equal(got.WarehouseIDs, []uuid.UUID{kho(1), kho(2)}) {
		t.Fatalf("K sau khi xếp: %+v", got)
	}
	// Gỡ cũng phải trong quyền của người gỡ: Kế toán có quyền M thiếu (đối soát COD).
	c := e.user(e.tenant, "ke-toan@elimaz.test", "accounting")
	wantErr(t, "M hạ Kế toán", e.setAccess(m, c, "sales"), identity.ErrGrantExceedsActor)
	wantErr(t, "M khóa A", e.lock(m, e.ids[emailA], true), identity.ErrOwnerRoleLocked)
	// K không có identity.users.manage: module cũng từ chối (không chỉ guard).
	wantErr(t, "K xếp M", e.setAccess(e.actor(emailK), e.ids[emailM], "sales"), identity.ErrGrantExceedsActor)
	if a := e.staff(e.ids[emailA]); a.Status != "active" || !a.IsOwner {
		t.Fatalf("A bị đổi: %+v", a)
	}
}

// Không ai vào hay ra khỏi nhóm Chủ qua SetAccess, kể cả người thao tác là chủ.
func TestSetAccess_OwnerLocked(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	a := e.actor(emailA)
	wantErr(t, "A xếp K vào nhóm Chủ", e.setAccess(a, e.ids[emailK], "owner"), identity.ErrOwnerRoleLocked)
	wantErr(t, "A chuyển B khỏi nhóm Chủ", e.setAccess(a, e.ids[emailB], "sales"), identity.ErrOwnerRoleLocked)
	if n := e.activeOwners(e.tenant); n != 2 || e.staff(e.ids[emailK]).RoleKey != "stock_staff" {
		t.Fatalf("%d chủ, K ở nhóm %q", n, e.staff(e.ids[emailK]).RoleKey)
	}
}

// Người bị giới hạn kho 1 (vẫn có identity.users.manage) chỉ xếp được người trong kho 1: không nới ra kho khác hay toàn
// shop, không chạm người đang ở kho khác, kể cả khi nhóm được xếp không có quyền nào theo kho.
func TestSetAccess_CannotWidenWarehouse(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	e.assign(e.tenant, e.ids[emailM], "director", kho(1))
	m, k := e.withUsersManager(), e.ids[emailK]
	if err := e.setAccess(m, k, "stock_staff", kho(1)); err != nil {
		t.Fatalf("trong kho 1: %v", err)
	}
	for _, role := range []string{"stock_staff", "vendor"} {
		wantErr(t, role+" ở kho 2", e.setAccess(m, k, role, kho(2)), identity.ErrGrantExceedsActor)
		wantErr(t, role+" ở kho 1 và 2", e.setAccess(m, k, role, kho(1), kho(2)), identity.ErrGrantExceedsActor)
		wantErr(t, role+" toàn shop", e.setAccess(m, k, role), identity.ErrGrantExceedsActor)
	}
	other := e.user(e.tenant, "kho2@elimaz.test", "stock_staff", kho(2))
	wantErr(t, "người ở kho 2", e.setAccess(m, other, "stock_staff", kho(1)), identity.ErrGrantExceedsActor)
	wantErr(t, "khóa người ở kho 2", e.lock(m, other, true), identity.ErrGrantExceedsActor)
	if got := e.staff(k); !slices.Equal(got.WarehouseIDs, []uuid.UUID{kho(1)}) {
		t.Fatalf("kho của K: %v", got.WarehouseIDs)
	}
}

// Đổi nhóm bỏ quyền riêng; chỉ đổi kho thì quyền riêng còn nguyên.
func TestSetAccess_ClearsOwn(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	a, k := e.actor(emailA), e.ids[emailK]
	e.s.Grant(t, e.tenant, k, []string{"audit.read"}, identity.ScopeAll, "")
	if err := e.setAccess(a, k, "stock_staff", kho(2)); err != nil {
		t.Fatal(err)
	}
	u := e.actor(emailK)
	at1, at2 := atKho(1), atKho(2)
	if !e.staff(k).HasOwn || !identity.Can(u, "audit.read", nil) || !identity.Can(u, "inventory.read", &at2) || identity.Can(u, "inventory.read", &at1) {
		t.Fatalf("chỉ đổi kho: %+v, quyền %v", e.staff(k), u.Grants)
	}
	if err := e.setAccess(a, k, "sales", kho(2)); err != nil {
		t.Fatal(err)
	}
	if u = e.actor(emailK); e.staff(k).HasOwn || identity.Can(u, "audit.read", nil) || !identity.Can(u, "conversation.reply", nil) {
		t.Fatalf("sau khi đổi nhóm: %+v, quyền %v", e.staff(k), u.Grants)
	}
}

// Người giao một kho vẫn có mọi quyền không theo kho của nhóm (kể cả quyền toàn shop); quyền theo kho chỉ ở kho đó.
func TestAccess_WarehouseKeepsShopRights(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	e.user(e.tenant, "ksv@elimaz.test", "controller", kho(1))
	u := e.actor("ksv@elimaz.test")
	for _, p := range []identity.Permission{"catalog.read", "order.create", "order.settings.manage", "promotion.manage"} {
		if !identity.Can(u, p, nil) {
			t.Errorf("thiếu %s", p)
		}
	}
	at1, at2, shop := atKho(1), atKho(2), scopeAll()
	for _, p := range []identity.Permission{"inventory.read", "inventory.documents.post", "fulfillment.ship"} {
		if !identity.Can(u, p, &at1) || identity.Can(u, p, &at2) || identity.Can(u, p, &shop) {
			t.Errorf("%s phải có đúng ở kho 1", p)
		}
	}
	if !u.InWarehouse(kho(1)) || u.InWarehouse(kho(2)) {
		t.Errorf("kho được giao: %v", u.WarehouseIDs)
	}
}

func TestSetAccess_SelfModify(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	a := e.actor(emailA)
	wantErr(t, "A đổi nhóm của A", e.setAccess(a, e.ids[emailA], "sales"), identity.ErrSelfModify)
	wantErr(t, "A khóa A", e.lock(a, e.ids[emailA], true), identity.ErrSelfModify)
	wantErr(t, "A mở A", e.lock(a, e.ids[emailA], false), identity.ErrSelfModify)
}

func TestSetAccess_VersionAndInput(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	a, k := e.actor(emailA), e.ids[emailK]
	v := e.staff(k).Version
	sales := identity.AccessInput{RoleKey: "sales"}
	if err := e.setAccessAt(a, k, v, sales); err != nil {
		t.Fatal(err)
	}
	if got := e.staff(k); got.Version != v+1 || got.WarehouseIDs != nil {
		t.Fatalf("sau khi xếp: %+v, mong version %d, toàn shop", got, v+1)
	}
	wantErr(t, "version cũ", e.setAccessAt(a, k, v, sales), identity.ErrVersionConflict)
	for name, in := range map[string]identity.AccessInput{
		"nhóm lạ":            {RoleKey: "khong-co"},
		"không nhóm":         {},
		"danh sách kho rỗng": {RoleKey: "sales", WarehouseIDs: []uuid.UUID{}},
		"mã kho rỗng":        {RoleKey: "sales", WarehouseIDs: []uuid.UUID{uuid.Nil}},
		"quá nhiều kho":      {RoleKey: "sales", WarehouseIDs: slices.Repeat([]uuid.UUID{kho(1)}, 101)},
	} {
		wantErr(t, name, e.setAccessAt(a, k, v+1, in), identity.ErrInvalidInput)
	}
	wantErr(t, "nhân viên không có", e.setAccessAt(a, uuid.New(), 1, sales), identity.ErrStaffNotFound)
	execAll(t, e.s, e.tenant, "UPDATE identity.roles SET status = 'archived' WHERE key = 'cashier'")
	wantErr(t, "nhóm đã lưu trữ", e.setAccess(a, k, "cashier"), identity.ErrRoleArchived)
}

// Nhóm và kho của shop khác: không thấy, không đổi được.
func TestStaffAccess_OtherTenant(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	other := e.s.Tenant(t, "B")
	e.seedTenant(other)
	theirs := e.user(other, "nv-b@elimaz.test", "sales", kho(3))
	wantErr(t, "xếp người của shop khác", e.setAccessAt(e.actor(emailA), theirs, 1, identity.AccessInput{RoleKey: "cashier"}), identity.ErrStaffNotFound)
	count := func(q string) int {
		t.Helper()
		var n int
		if err := e.app(func(tx pgx.Tx) error { return tx.QueryRow(t.Context(), q, theirs).Scan(&n) }); err != nil {
			t.Fatal(err)
		}
		return n
	}
	if a, v := count("SELECT count(*) FROM identity.staff_access WHERE user_id = $1"),
		count("SELECT count(*) FROM identity.staff_permissions_v WHERE user_id = $1"); a != 0 || v != 0 {
		t.Fatalf("shop A thấy %d dòng nhóm, %d quyền của người shop B", a, v)
	}
	if err := e.app(func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), "INSERT INTO identity.staff_access (tenant_id, user_id) VALUES ($1, $2)", other, theirs)
		return err //nolint:wrapcheck // test
	}); err == nil || !strings.Contains(err.Error(), "row-level security") {
		t.Fatalf("ghi dòng của shop khác phải bị RLS chặn, có %v", err)
	}
}

// Không cần database: khóa tài khoản chủ bị từ chối, mở thì được; người khác khóa, mở đều được.
func TestCheckLock(t *testing.T) {
	t.Parallel()
	owner, sales := identity.StaffRow{RoleKey: "owner", IsOwner: true}, identity.StaffRow{RoleKey: "sales"}
	wantErr(t, "khóa chủ", identity.CheckLock(owner, true), identity.ErrOwnerRoleLocked)
	wantErr(t, "mở chủ", identity.CheckLock(owner, false), nil)
	wantErr(t, "khóa nhân viên", identity.CheckLock(sales, true), nil)
	wantErr(t, "mở nhân viên", identity.CheckLock(sales, false), nil)
}

// Không ai khóa được tài khoản chủ, kể cả Chủ khác hay người đủ mọi quyền; Chủ mở được tài khoản chủ đang bị khóa từ trước.
func TestLock_Owner(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	a, b := e.actor(emailA), e.actor(emailB)
	const full = "du-quyen@elimaz.test"
	e.s.Grant(t, e.tenant, e.s.User(t, e.tenant, full, "active"), permStrings(permissionKeys()), identity.ScopeAll, "")
	wantErr(t, "A khóa B", e.lock(a, e.ids[emailB], true), identity.ErrOwnerRoleLocked)
	wantErr(t, "người đủ quyền khóa A", e.lock(e.actor(full), e.ids[emailA], true), identity.ErrOwnerRoleLocked)
	if n := e.activeOwners(e.tenant); n != 2 {
		t.Fatalf("số Chủ hoạt động = %d, mong 2", n)
	}

	// B bị khóa từ trước (chủ bảng): AuthUser nạp trước đó không làm được việc gì; A mở lại được.
	e.s.SetStatus(t, e.tenant, e.ids[emailB], "locked")
	wantErr(t, "B đã khóa khóa A", e.lock(b, e.ids[emailA], true), identity.ErrLocked)
	wantErr(t, "B đã khóa xếp K", e.setAccess(b, e.ids[emailK], "sales"), identity.ErrLocked)
	wantErr(t, "A khóa B đang khóa", e.lock(a, e.ids[emailB], true), identity.ErrOwnerRoleLocked)
	wantErr(t, "M mở B", e.lock(e.withUsersManager(), e.ids[emailB], false), identity.ErrGrantExceedsActor)
	if err := e.lock(a, e.ids[emailB], false); err != nil {
		t.Fatalf("A mở B: %v", err)
	}
	if n := e.activeOwners(e.tenant); n != 2 {
		t.Fatalf("số Chủ hoạt động = %d, mong 2", n)
	}
}

// Lớp chặn cuối: thao tác nào kết thúc mà shop không còn Chủ hoạt động thì bị lùi, dù người bị đổi không phải Chủ.
func TestLock_LastOwner(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	const full = "du-quyen@elimaz.test"
	e.s.Grant(t, e.tenant, e.s.User(t, e.tenant, full, "active"), permStrings(permissionKeys()), identity.ScopeAll, "")
	for _, email := range []string{emailA, emailB} {
		e.s.SetStatus(t, e.tenant, e.ids[email], "locked")
	}
	wantErr(t, "khóa K khi không còn Chủ", e.lock(e.actor(full), e.ids[emailK], true), identity.ErrLastOwner)
	if st := e.staff(e.ids[emailK]); st.Status != "active" {
		t.Fatalf("K bị khóa dù thao tác bị từ chối: %+v", st)
	}
}

// Hai Chủ cùng lúc khóa nhau (50 lượt): cả hai bị từ chối, cả hai còn hoạt động.
func TestLock_LastOwnerConcurrent(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	ida, idb := e.ids[emailA], e.ids[emailB]
	a, b := e.actor(emailA), e.actor(emailB)
	for round := range 50 {
		var wg sync.WaitGroup
		start := make(chan struct{})
		errs := make([]error, 2)
		wg.Go(func() { <-start; errs[0] = e.lock(a, idb, true) })
		wg.Go(func() { <-start; errs[1] = e.lock(b, ida, true) })
		close(start)
		wg.Wait()
		for _, err := range errs {
			if !errors.Is(err, identity.ErrOwnerRoleLocked) {
				t.Fatalf("lượt %d: lỗi %v, mong ErrOwnerRoleLocked", round, err)
			}
		}
		if n := e.activeOwners(e.tenant); n != 2 {
			t.Fatalf("lượt %d: %d Chủ hoạt động, mong 2", round, n)
		}
	}
}

// K thành Chủ trong một transaction chưa xong (như lệnh seed): lần khóa, xếp nhóm gọi song song chờ dòng của K rồi đọc lại,
// thấy K là Chủ nên từ chối. Gọi trước hay sau lúc commit đều phải bị từ chối.
func TestOwnerLocked_ReadAfterRowLock(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	a, k := e.actor(emailA), e.ids[emailK]
	version := e.staff(k).Version
	var wg sync.WaitGroup
	errs := make([]error, 2)
	e.s.Exec(t, e.tenant, func(tx pgx.Tx) error {
		if _, err := tx.Exec(t.Context(), "SELECT 1 FROM identity.users WHERE id = $1 FOR UPDATE", k); err != nil {
			return err //nolint:wrapcheck // test
		}
		if _, err := tx.Exec(t.Context(), `UPDATE identity.staff_access SET warehouse_ids = NULL,
			role_id = (SELECT id FROM identity.roles WHERE key = 'owner') WHERE user_id = $1`, k); err != nil {
			return err //nolint:wrapcheck // test
		}
		wg.Go(func() { errs[0] = e.lock(a, k, true) })
		wg.Go(func() { errs[1] = e.setAccessAt(a, k, version, identity.AccessInput{RoleKey: "sales"}) })
		_, err := tx.Exec(t.Context(), "SELECT pg_sleep(0.3)")
		return err //nolint:wrapcheck // test
	})
	wg.Wait()
	wantErr(t, "khóa K", errs[0], identity.ErrOwnerRoleLocked)
	wantErr(t, "xếp K", errs[1], identity.ErrOwnerRoleLocked)
	if st := e.staff(k); !st.IsOwner || st.Status != "active" {
		t.Fatalf("K sau hai lần gọi: %+v", st)
	}
}

func TestCreateStaff(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	a := e.actor(emailA)
	other := e.s.Tenant(t, "B")
	e.s.User(t, other, "taken@elimaz.test", "active")

	var u identity.User
	if err := e.app(func(tx pgx.Tx) error {
		var err error
		u, err = identity.CreateStaff(context.Background(), tx, a, "  Moi@Elimaz.test ", "Nhân viên mới")
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	if u.Email != "moi@elimaz.test" || u.DisplayName != "Nhân viên mới" || u.Status != "active" || u.Version != 1 {
		t.Fatalf("nhân viên mới: %+v", u)
	}
	// Có tuyến email → tenant A; chưa xếp nhóm.
	if id, ok, err := tenancy.Resolve(t.Context(), e.s.App, identity.RouteKindStaffEmail, "moi@elimaz.test"); err != nil || !ok || id != e.tenant {
		t.Fatalf("tuyến email: %v %v %v", id, ok, err)
	}
	if st := e.staff(u.ID); st.RoleKey != "" || st.HasOwn {
		t.Fatalf("nhân viên mới không được có nhóm: %+v", st)
	}
	if mu := e.actor("moi@elimaz.test"); len(mu.Grants) != 0 {
		t.Fatalf("AuthUser của nhân viên mới có grant: %+v", mu)
	}

	create := func(email string) error {
		return e.app(func(tx pgx.Tx) error {
			_, err := identity.CreateStaff(context.Background(), tx, a, email, "x")
			return err //nolint:wrapcheck // test
		})
	}
	wantErr(t, "email đã có tuyến ở tenant khác", create("Taken@elimaz.test"), identity.ErrEmailTaken)
	wantErr(t, "email đã có trong tenant", create("moi@elimaz.test"), identity.ErrEmailTaken)
	wantErr(t, "email rỗng", create("  "), identity.ErrInvalidInput)
	wantErr(t, "email sai", create("khong-co-a-cong"), identity.ErrInvalidInput)
	wantErr(t, "K không có identity.users.manage", e.app(func(tx pgx.Tx) error {
		_, err := identity.CreateStaff(context.Background(), tx, e.actor(emailK), "k2@elimaz.test", "x")
		return err //nolint:wrapcheck // test
	}), identity.ErrGrantExceedsActor)
}

func TestAddStaffRoute(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	other := e.s.Tenant(t, "B")
	ctx := t.Context()
	// Trong ngữ cảnh tenant B, hàm chỉ ghi được tuyến cho B (không có tham số tenant).
	if err := tenancy.WithTenant(ctx, e.s.App, other, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, "SELECT platform.add_staff_route('Route@Elimaz.test')")
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	if id, ok, _ := tenancy.Resolve(ctx, e.s.App, identity.RouteKindStaffEmail, "route@elimaz.test"); !ok || id != other {
		t.Fatalf("tuyến phải trỏ tenant B, có %v %v", id, ok)
	}
	// Thiếu ngữ cảnh tenant → lỗi.
	if _, err := e.s.App.Pool.Exec(ctx, "SELECT platform.add_staff_route('x@elimaz.test')"); err == nil {
		t.Fatal("gọi ngoài ngữ cảnh tenant phải lỗi")
	}
	// crm_app không chèn thẳng được vào platform.tenant_routes.
	err := tenancy.WithTenant(ctx, e.s.App, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, "INSERT INTO platform.tenant_routes (kind, external_key, tenant_id) VALUES ('staff_email', 'y@elimaz.test', $1)", e.tenant)
		return err //nolint:wrapcheck // test
	})
	if pgErr, ok := errors.AsType[*pgconn.PgError](err); !ok || pgErr.Code != "42501" {
		t.Fatalf("crm_app INSERT tenant_routes: mong 42501, có %v", err)
	}
}

func TestUsersView(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	ctx := t.Context()
	var cols []string
	if err := e.s.Owner.Pool.QueryRow(ctx, `SELECT array_agg(column_name::text ORDER BY ordinal_position)
		FROM information_schema.columns WHERE table_schema = 'identity' AND table_name = 'users_v'`).Scan(&cols); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(cols, []string{"id", "display_name", "status"}) {
		t.Fatalf("cột của identity.users_v = %v", cols)
	}
	var opts []string
	if err := e.s.Owner.Pool.QueryRow(ctx, "SELECT coalesce(reloptions, '{}') FROM pg_class WHERE oid = 'identity.users_v'::regclass").Scan(&opts); err != nil {
		t.Fatal(err)
	}
	if !slices.Contains(opts, "security_invoker=true") {
		t.Fatalf("identity.users_v thiếu security_invoker: %v", opts)
	}
	other := e.s.Tenant(t, "B")
	e.s.User(t, other, "khac@elimaz.test", "active")
	count := func(tenant uuid.UUID) int {
		var n int
		if err := tenancy.WithTenant(ctx, e.s.App, tenant, func(tx pgx.Tx) error {
			return tx.QueryRow(ctx, "SELECT count(*) FROM identity.users_v").Scan(&n)
		}); err != nil {
			t.Fatal(err)
		}
		return n
	}
	if a, b := count(e.tenant), count(other); a != 4 || b != 1 {
		t.Fatalf("users_v theo tenant: A=%d (mong 4), B=%d (mong 1)", a, b)
	}
}

func TestListStaff(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	var rows []identity.StaffRow
	if err := e.app(func(tx pgx.Tx) error {
		var err error
		rows, err = identity.ListStaff(context.Background(), tx)
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	if len(rows) != 4 {
		t.Fatalf("mong 4 nhân viên, có %d", len(rows))
	}
	for _, r := range rows {
		if r.ID == e.ids[emailK] {
			if r.RoleKey != "stock_staff" || !slices.Equal(r.WarehouseIDs, []uuid.UUID{kho(1)}) ||
				!strings.EqualFold(r.Email, emailK) || r.Version != 1 {
				t.Fatalf("dòng của K: %+v", r)
			}
		}
	}
}

// Người thao tác bị gỡ identity.users.manage sau khi đã đọc quyền (thẻ cũ trong yêu cầu đang chạy): lần kiểm lại sau khi
// khóa dòng đọc quyền mới và từ chối, dù nhóm được xếp vẫn nằm trong quyền còn lại của người đó.
func TestSetAccess_ActorLostManageMeanwhile(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	m, k := e.withUsersManager(), e.ids[emailK]
	e.assign(e.tenant, e.ids[emailM], "director")
	wantErr(t, "M (đã mất quyền) xếp K", e.setAccess(m, k, "sales"), identity.ErrGrantExceedsActor)
	if got := e.staff(k); got.RoleKey != "stock_staff" || got.Version != 1 {
		t.Fatalf("K bị đổi: %+v", got)
	}
}

// StaffHas: quyền none của nhóm (sales có conversation.reply), Nhân viên kho không có quyền đó, bị
// khóa → false, không có nhân viên → false, vai trò đã lưu trữ không tính; chạy trong tx của crm_app.
func TestStaffHas(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	sale := e.user(e.tenant, "sale@elimaz.test", "sales")
	locked := e.user(e.tenant, "khoa@elimaz.test", "sales")
	e.s.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `UPDATE identity.users SET status = 'locked' WHERE id = $1`, locked)
		return err //nolint:wrapcheck // test
	})
	const p = identity.Permission("conversation.reply")
	has := func(id uuid.UUID) bool {
		t.Helper()
		var ok bool
		if err := tenancy.WithTenant(t.Context(), e.s.App, e.tenant, func(tx pgx.Tx) (err error) {
			ok, err = identity.StaffHas(t.Context(), tx, id, p)
			return err //nolint:wrapcheck // test
		}); err != nil {
			t.Fatal(err)
		}
		return ok
	}
	for _, c := range []struct {
		name string
		id   uuid.UUID
		want bool
	}{
		{"sale", sale, true},
		{"chủ", e.ids[emailA], true},
		{"kho", e.ids[emailK], false},
		{"bị khóa", locked, false},
		{"không có", uuid.New(), false},
	} {
		if got := has(c.id); got != c.want {
			t.Fatalf("%s: StaffHas = %v, muốn %v", c.name, got, c.want)
		}
	}
	e.s.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `UPDATE identity.roles SET status = 'archived' WHERE key = 'sales'`)
		return err //nolint:wrapcheck // test
	})
	if has(sale) {
		t.Fatal("vai trò đã lưu trữ vẫn cho quyền")
	}
}
