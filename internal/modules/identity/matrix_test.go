package identity_test

import (
	"context"
	"errors"
	"slices"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity"
)

// Bảng tích của nhóm và quyền riêng từng người (PQ-4, ADR-50).

const (
	rowProductUpdate = "san-pham/quan-ly-san-pham/sua-san-pham"            // catalog.update, kèm catalog.manage
	rowProductStatus = "san-pham/quan-ly-san-pham/doi-trang-thai-san-pham" // catalog.status, kèm catalog.manage
	rowOrders        = "don-hang/quan-ly-don-hang/danh-sach-don-dat-hang"  // order.read, kèm fulfillment.read
	rowPrintLabel    = "don-hang/quan-ly-don-hang/in-nhan-don-hang"        // fulfillment.print
	rowDocumentEdit  = "kho-hang/phieu-xnk/sua-hoa-don-xnk"                // Nhân viên kho không có sẵn, theo kho
	rowRoles         = "doanh-nghiep/nhan-vien/phan-quyen-nhan-vien"       // identity.roles.manage
	rowPointsAdjust  = "crm/tich-diem/tich-diem/tang-tru-diem-cua-khach"   // customer.points.adjust
)

func rowInState(t *testing.T, state identity.FunctionState) string {
	t.Helper()
	i := slices.IndexFunc(leafRows(), func(r identity.FunctionRow) bool { return r.State == state })
	if i < 0 {
		t.Fatalf("không còn dòng nào ở trạng thái %s: bỏ ca này", state)
	}
	return leafRows()[i].ID
}

// readyFor: các dòng tích được và tích sẵn cho nhóm key.
func readyFor(key string) []string {
	return identity.TickedRows(identity.PermissionsOf(tickedFor(key)))
}

func grantsAll(ps ...identity.Permission) []identity.Grant {
	out := make([]identity.Grant, 0, len(ps))
	for _, p := range ps {
		out = append(out, identity.Grant{Permission: p, Scope: scopeAll()})
	}
	return out
}

// Không cần database: chỉ dòng chức năng đang mở mới tích được.
func TestCheckRows(t *testing.T) {
	t.Parallel()
	if err := identity.CheckRows([]string{rowProductUpdate, rowOrders, rowOrders}); err != nil {
		t.Errorf("dòng mở: %v", err)
	}
	wantErr(t, "dòng khóa", identity.CheckRows([]string{rowProductUpdate, rowInState(t, identity.FunctionLocked)}), identity.ErrFunctionLocked)
	wantErr(t, "dòng tiêu đề", identity.CheckRows([]string{"san-pham"}), identity.ErrFunctionLocked)
	wantErr(t, "mã lạ", identity.CheckRows([]string{"khong-co"}), identity.ErrInvalidInput)
}

// Không cần database: chỉ phần thêm phải nằm trong quyền và kho của người thao tác; phần bớt thì không.
func TestCoversAdded(t *testing.T) {
	t.Parallel()
	kho1, kho2 := []uuid.UUID{kho(1)}, []uuid.UUID{kho(2)}
	at := func(n byte, p identity.Permission) []identity.Grant {
		return []identity.Grant{{Permission: p, Scope: atKho(n)}}
	}
	user := func(warehouses []uuid.UUID, grants []identity.Grant) identity.AuthUser {
		return identity.AuthUser{WarehouseIDs: warehouses, Grants: grants}
	}
	for name, c := range map[string]struct {
		actor, before, after identity.AuthUser
		want                 bool
	}{
		"bớt quyền mình thiếu":            {user(nil, nil), user(nil, grantsAll("audit.read")), user(nil, nil), true},
		"giữ quyền mình thiếu":            {user(nil, nil), user(nil, grantsAll("audit.read")), user(nil, grantsAll("audit.read")), true},
		"thêm quyền mình có":              {user(nil, grantsAll("order.read")), user(nil, nil), user(nil, grantsAll("order.read")), true},
		"thêm quyền mình thiếu":           {user(nil, nil), user(nil, nil), user(nil, grantsAll("order.read")), false},
		"thêm ở đúng kho mình":            {user(kho1, at(1, "inventory.read")), user(kho1, nil), user(kho1, at(1, "inventory.read")), true},
		"thêm ở kho khác":                 {user(kho1, at(1, "inventory.read")), user(kho2, nil), user(kho2, at(2, "inventory.read")), false},
		"thêm lên đơn cho người kho khác": {user(kho1, grantsAll("order.create")), user(kho2, nil), user(kho2, grantsAll("order.create")), false},
		"thêm cho người toàn shop":        {user(kho1, grantsAll("order.create")), user(nil, nil), user(nil, grantsAll("order.create")), false},
		"bớt của người kho khác":          {user(kho1, nil), user(kho2, at(2, "inventory.read")), user(nil, nil), true},
		"quyền ai cũng có":                {user(nil, nil), user(nil, nil), user(nil, grantsAll("realtime.subscribe")), true},
	} {
		if got := identity.CoversAdded(c.actor, c.before, c.after); got != c.want {
			t.Errorf("%s: %v, mong %v", name, got, c.want)
		}
	}
}

// Không cần database: quyền thêm vào nhóm phải có ở toàn shop; người giới hạn kho không cho nhóm quyền lên đơn.
func TestAddsWithin(t *testing.T) {
	t.Parallel()
	all := identity.AuthUser{Grants: grantsAll("order.create", "order.read")}
	limited := identity.AuthUser{WarehouseIDs: []uuid.UUID{kho(1)}, Grants: append(grantsAll("order.create", "order.read"),
		identity.Grant{Permission: "inventory.read", Scope: atKho(1)})}
	for name, c := range map[string]struct {
		actor         identity.AuthUser
		before, after []identity.Permission
		want          bool
	}{
		"thêm quyền có":                 {all, nil, perms("order.create"), true},
		"thêm quyền thiếu":              {all, nil, perms("audit.read"), false},
		"bớt quyền thiếu":               {all, perms("audit.read"), nil, true},
		"quyền theo kho chỉ ở một kho":  {limited, nil, perms("inventory.read"), false},
		"lên đơn khi bị giới hạn kho":   {limited, nil, perms("order.create"), false},
		"quyền khác khi giới hạn kho":   {limited, nil, perms("order.read"), true},
		"nhóm đã có quyền lên đơn sẵn":  {limited, perms("order.create"), perms("order.create"), true},
		"không đổi quyền mình không có": {all, perms("audit.read"), perms("audit.read"), true},
	} {
		if got := identity.AddsWithin(c.actor, c.before, c.after); got != c.want {
			t.Errorf("%s: %v, mong %v", name, got, c.want)
		}
	}
}

// Không cần database: khóa của quyền riêng cũ không dòng nào thể hiện, và khóa kèm còn thiếu của dòng đang tích.
func TestOwnView(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		own                    []string
		ticked, extra, missing []string
	}{
		"đúng bảng":     {permStrings(identity.PermissionsOf([]string{rowOrders})), []string{rowOrders}, []string{}, []string{}},
		"khóa ẩn":       {[]string{"audit.read", "catalog.manage", "khong.co"}, []string{}, []string{"audit.read", "catalog.manage"}, []string{}},
		"thiếu kèm":     {[]string{"order.read"}, []string{rowOrders}, []string{}, []string{"fulfillment.read", "order.requests.read"}},
		"rỗng":          {[]string{}, []string{}, []string{}, []string{}},
		"chỉ quyền nền": {[]string{"realtime.subscribe"}, []string{}, []string{}, []string{}},
	} {
		ticked, extra, missing := identity.OwnView(c.own)
		if !slices.Equal(ticked, c.ticked) || !slices.Equal(extra, c.extra) || !slices.Equal(missing, c.missing) || ticked == nil || extra == nil || missing == nil {
			t.Errorf("%s: %v, %v, %v", name, ticked, extra, missing)
		}
	}
}

func (e *staffEnv) setFunction(actor identity.AuthUser, role string, version int64, row string, on bool) (identity.RoleChange, error) {
	var c identity.RoleChange
	err := e.app(func(tx pgx.Tx) (err error) {
		c, err = identity.SetRoleFunction(context.Background(), tx, actor, role, version, row, on)
		return err //nolint:wrapcheck // test
	})
	return c, err
}

func (e *staffEnv) resetRoles(actor identity.AuthUser) ([]identity.RoleChange, error) {
	var c []identity.RoleChange
	err := e.app(func(tx pgx.Tx) (err error) {
		c, err = identity.ResetRoles(context.Background(), tx, actor)
		return err //nolint:wrapcheck // test
	})
	return c, err
}

func (e *staffEnv) setOwnAt(actor identity.AuthUser, target uuid.UUID, version int64, ticked ...string) (identity.OwnChange, error) {
	var c identity.OwnChange
	err := e.app(func(tx pgx.Tx) (err error) {
		c, err = identity.SetOwnPermissions(context.Background(), tx, actor, target, version, ticked)
		return err //nolint:wrapcheck // test
	})
	return c, err
}

func (e *staffEnv) setOwn(actor identity.AuthUser, target uuid.UUID, ticked ...string) (identity.OwnChange, error) {
	e.t.Helper()
	return e.setOwnAt(actor, target, e.staff(target).Version, ticked...)
}

func (e *staffEnv) clearOwn(actor identity.AuthUser, target uuid.UUID) (identity.OwnChange, error) {
	e.t.Helper()
	version := e.staff(target).Version
	var c identity.OwnChange
	err := e.app(func(tx pgx.Tx) (err error) {
		c, err = identity.ClearOwnPermissions(context.Background(), tx, actor, target, version)
		return err //nolint:wrapcheck // test
	})
	return c, err
}

func (e *staffEnv) permissionsOf(target uuid.UUID) identity.StaffPermissions {
	e.t.Helper()
	var p identity.StaffPermissions
	if err := e.app(func(tx pgx.Tx) (err error) {
		p, err = identity.GetStaffPermissions(context.Background(), tx, target)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return p
}

// Khóa kèm dùng chung chỉ mất khi không còn dòng nào cần.
func TestSetRoleFunction_KeepsSharedKey(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	a := e.actor(emailA)
	version := e.roleByKey("vendor").Version
	step := func(row string, on, manage bool) {
		t.Helper()
		c, err := e.setFunction(a, "vendor", version, row, on)
		if err != nil {
			t.Fatal(err)
		}
		version++
		if c.After.Version != version || !c.After.Customized || slices.Contains(c.After.Permissions, "catalog.manage") != manage ||
			slices.Contains(identity.TickedRows(c.After.Permissions), row) != on {
			t.Fatalf("%s %v: %+v", row, on, c.After)
		}
	}
	step(rowProductUpdate, true, true)
	step(rowProductStatus, true, true)
	step(rowProductUpdate, false, true)
	step(rowProductStatus, false, false)
}

// TD-1: tặng, trừ điểm mặc định không nhóm nào có; chủ shop cấp được cho một nhóm và cho một người qua bảng tích, bỏ tích
// thì mất.
func TestSetRoleFunction_PointsAdjust(t *testing.T) {
	t.Parallel()
	const key = identity.Permission("customer.points.adjust")
	e := newStaffEnv(t)
	a := e.actor(emailA)
	for _, r := range identity.DefaultRoles {
		if r.Key != identity.RoleKeyOwner && slices.Contains(r.Permissions, key) {
			t.Fatalf("mặc định %s đã có %s", r.Key, key)
		}
	}
	v := e.roleByKey("cs_lead").Version
	c, err := e.setFunction(a, "cs_lead", v, rowPointsAdjust, true)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Contains(c.After.Permissions, key) || !slices.Contains(identity.TickedRows(c.After.Permissions), rowPointsAdjust) {
		t.Fatalf("tích xong: %v", c.After.Permissions)
	}
	c, err = e.setFunction(a, "cs_lead", v+1, rowPointsAdjust, false)
	if err != nil {
		t.Fatal(err)
	}
	if slices.Contains(c.After.Permissions, key) {
		t.Fatalf("bỏ tích mà còn: %v", c.After.Permissions)
	}
	own, err := e.setOwn(a, e.ids[emailK], rowPointsAdjust)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Contains(own.RowsAfter, rowPointsAdjust) {
		t.Fatalf("quyền riêng: %v", own.RowsAfter)
	}
}

// Lệch version: từ chối, kèm bản mới của nhóm.
func TestSetRoleFunction_Conflict(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	a := e.actor(emailA)
	v := e.roleByKey("vendor").Version
	if _, err := e.setFunction(a, "vendor", v, rowOrders, true); err != nil {
		t.Fatal(err)
	}
	_, err := e.setFunction(e.actor(emailB), "vendor", v, rowPrintLabel, true)
	wantErr(t, "version cũ", err, identity.ErrVersionConflict)
	conflict, ok := errors.AsType[*identity.RoleConflictError](err)
	if !ok || conflict.Current.Version != v+1 || !slices.Contains(conflict.Current.Permissions, "order.read") {
		t.Fatalf("lỗi phải kèm bản mới: %v", err)
	}
	if slices.Contains(e.roleByKey("vendor").Permissions, "fulfillment.print") {
		t.Fatal("lần bị từ chối vẫn ghi")
	}
}

func TestSetRoleFunction_Refused(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	a, k := e.actor(emailA), e.actor(emailK)
	for name, c := range map[string]struct {
		actor     identity.AuthUser
		role, row string
		want      error
	}{
		"nhóm Chủ":         {a, "owner", rowOrders, identity.ErrOwnerRoleLocked},
		"nhóm không cột":   {a, "shipper", rowOrders, identity.ErrRoleNotFound},
		"nhóm lạ":          {a, "khong-co", rowOrders, identity.ErrRoleNotFound},
		"dòng lạ":          {a, "vendor", "khong-co", identity.ErrInvalidInput},
		"dòng tiêu đề":     {a, "vendor", "san-pham", identity.ErrFunctionLocked},
		"dòng khóa":        {a, "vendor", rowInState(t, identity.FunctionLocked), identity.ErrFunctionLocked},
		"thiếu quyền quản": {k, "vendor", rowOrders, identity.ErrGrantExceedsActor},
	} {
		_, err := e.setFunction(c.actor, c.role, 1, c.row, true)
		wantErr(t, name, err, c.want)
	}
}

// Không tự nâng quyền qua nhóm mình đang ở; bỏ tích dòng mình không có thì được.
func TestSetRoleFunction_ExceedsActor(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	const manager = "quan-nhom@elimaz.test"
	e.assignOwnGroup(manager, "vendor")
	m := e.actor(manager)
	v := e.roleByKey("vendor").Version
	_, err := e.setFunction(m, "vendor", v, rowOrders, true)
	wantErr(t, "tích dòng mình thiếu cho nhóm mình", err, identity.ErrGrantExceedsActor)
	d := e.roleByKey("director").Version
	if _, err := e.setFunction(m, "director", d, rowOrders, false); err != nil {
		t.Fatalf("bỏ tích dòng mình thiếu: %v", err)
	}
	_, err = e.setFunction(m, "director", d+1, rowOrders, true)
	wantErr(t, "tích lại dòng mình thiếu", err, identity.ErrGrantExceedsActor)
}

// assignOwnGroup dựng một người ở nhóm roleKey, nhóm đó được Chủ tích thêm dòng Phân quyền nhân viên.
func (e *staffEnv) assignOwnGroup(email, roleKey string) {
	e.t.Helper()
	if _, err := e.setFunction(e.actor(emailA), roleKey, e.roleByKey(roleKey).Version, rowRoles, true); err != nil {
		e.t.Fatal(err)
	}
	e.ids[email] = e.user(e.tenant, email, roleKey)
}

// Hai người tích hai dòng khác nhau của cùng nhóm, cùng version (30 lượt): đúng một lần thành công, không mất ô nào.
func TestSetRoleFunction_Concurrent(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	actors := []identity.AuthUser{e.actor(emailA), e.actor(emailB)}
	rows := []string{rowOrders, rowPrintLabel}
	for round := range 30 {
		before := e.roleByKey("vendor")
		on := !slices.Contains(identity.TickedRows(before.Permissions), rows[0])
		errs := race(2, func(i int) error {
			_, err := e.setFunction(actors[i], "vendor", before.Version, rows[i], on)
			return err
		})
		if after := e.roleByKey("vendor"); countNil(t, errs, identity.ErrVersionConflict) != 1 || after.Version != before.Version+1 {
			t.Fatalf("lượt %d: %v, version %d → %d", round, errs, before.Version, after.Version)
		}
		// Đưa hai dòng về cùng trạng thái cho lượt sau.
		for _, row := range rows {
			if _, err := e.setFunction(actors[0], "vendor", e.roleByKey("vendor").Version, row, on); err != nil {
				t.Fatal(err)
			}
		}
	}
}

// race chạy fn n lần cùng lúc và trả lỗi của từng lần.
func race(n int, fn func(i int) error) []error {
	errs := make([]error, n)
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i := range n {
		wg.Go(func() { <-start; errs[i] = fn(i) })
	}
	close(start)
	wg.Wait()
	return errs
}

// countNil đếm lần thành công; lần còn lại phải là lỗi want.
func countNil(t *testing.T, errs []error, want error) int {
	t.Helper()
	ok := 0
	for _, err := range errs {
		if err == nil {
			ok++
		} else {
			wantErr(t, "lần bị từ chối", err, want)
		}
	}
	return ok
}

// Khởi tạo mặc định: 14 nhóm về ô mẫu, bỏ cờ đã sửa; quyền riêng, nhóm Chủ, nhóm không cột giữ nguyên; chạy lại không đổi gì.
func TestReset_KeepsOwn(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	a, k := e.actor(emailA), e.ids[emailK]
	if _, err := e.setOwn(a, k, rowPrintLabel); err != nil {
		t.Fatal(err)
	}
	if _, err := e.setFunction(a, "vendor", 1, rowOrders, true); err != nil {
		t.Fatal(err)
	}
	if _, err := e.setFunction(a, "stock_keeper", 1, rowProductUpdate, false); err != nil {
		t.Fatal(err)
	}
	own := e.staff(k)
	changes, err := e.resetRoles(a)
	if err != nil {
		t.Fatal(err)
	}
	if len(changes) != 2 {
		t.Fatalf("đổi %d nhóm, mong 2", len(changes))
	}
	for _, key := range []string{"vendor", "stock_keeper"} {
		if r := e.roleByKey(key); r.Customized || r.Version != 3 || !slices.Equal(identity.TickedRows(r.Permissions), readyFor(key)) {
			t.Errorf("%s sau khởi tạo: %+v", key, r)
		}
	}
	if got := e.staff(k); got.Version != own.Version || !slices.Equal(got.OwnPermissions, own.OwnPermissions) {
		t.Errorf("quyền riêng của K bị đổi: %+v", got)
	}
	if changes, err = e.resetRoles(a); err != nil || len(changes) != 0 {
		t.Errorf("chạy lại: %d nhóm, %v", len(changes), err)
	}
}

// Khởi tạo mặc định không trả lại cho người gọi quyền chủ đã gỡ khỏi nhóm của họ.
func TestReset_CannotRaiseSelf(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	const manager = "quan-nhom@elimaz.test"
	e.assignOwnGroup(manager, "director")
	if _, err := e.setFunction(e.actor(emailA), "director", e.roleByKey("director").Version, rowOrders, false); err != nil {
		t.Fatal(err)
	}
	_, err := e.resetRoles(e.actor(manager))
	wantErr(t, "khởi tạo để lấy lại quyền", err, identity.ErrGrantExceedsActor)
	if slices.Contains(e.roleByKey("director").Permissions, "order.read") {
		t.Fatal("nhóm Giám đốc có lại order.read")
	}
	_, err = e.resetRoles(e.actor(emailK))
	wantErr(t, "K không quản nhóm", err, identity.ErrGrantExceedsActor)
}

// Chủ gỡ quyền khỏi nhóm của người đang bấm Khởi tạo, chưa commit: lần khởi tạo chờ dòng nhóm rồi đọc quyền mới của người
// bấm, nên không lấy lại được quyền vừa bị gỡ.
func TestReset_ReadsActorAfterLock(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	const manager = "quan-nhom@elimaz.test"
	e.assignOwnGroup(manager, "director")
	m := e.actor(manager)
	errc := make(chan error, 1)
	e.s.Exec(t, e.tenant, func(tx pgx.Tx) error {
		if _, err := tx.Exec(t.Context(), "SELECT 1 FROM identity.roles WHERE key = 'director' FOR UPDATE"); err != nil {
			return err //nolint:wrapcheck // test
		}
		if _, err := tx.Exec(t.Context(), `DELETE FROM identity.role_permissions WHERE permission = 'order.read'
			AND role_id = (SELECT id FROM identity.roles WHERE key = 'director')`); err != nil {
			return err //nolint:wrapcheck // test
		}
		go func() { _, err := e.resetRoles(m); errc <- err }()
		_, err := tx.Exec(t.Context(), "SELECT pg_sleep(0.3)")
		return err //nolint:wrapcheck // test
	})
	wantErr(t, "khởi tạo", <-errc, identity.ErrGrantExceedsActor)
	if slices.Contains(e.roleByKey("director").Permissions, "order.read") {
		t.Fatal("nhóm Giám đốc có lại order.read")
	}
}

// Quyền riêng thay hẳn quyền nhóm; bỏ quyền riêng thì về nhóm.
func TestClearOwn_BackToRole(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	a, k := e.actor(emailA), e.ids[emailK]
	c, err := e.setOwn(a, k, rowDocumentEdit)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(c.Result.Own, []string{rowDocumentEdit}) || !slices.Equal(c.Result.Role, readyFor("stock_staff")) || c.Result.Version != 2 ||
		!slices.Equal(c.RowsBefore, readyFor("stock_staff")) || !slices.Equal(c.RowsAfter, []string{rowDocumentEdit}) {
		t.Fatalf("sau khi đặt: %+v", c)
	}
	at1, at2 := atKho(1), atKho(2)
	if u := e.actor(emailK); identity.Can(u, "order.read", nil) || !identity.Can(u, "inventory.documents.update", &at1) || identity.Can(u, "inventory.documents.update", &at2) {
		t.Fatalf("quyền của K: %v", u.Grants)
	}
	if c, err = e.clearOwn(a, k); err != nil || c.Result.Own != nil || c.Result.Version != 3 {
		t.Fatalf("bỏ quyền riêng: %+v, %v", c, err)
	}
	if u := e.actor(emailK); !identity.Can(u, "order.read", nil) || identity.Can(u, "inventory.documents.update", nil) || e.staff(k).HasOwn {
		t.Fatalf("K phải về quyền nhóm: %v", u.Grants)
	}
}

// Danh sách rỗng là không quyền nào, khác với bỏ quyền riêng.
func TestOwnPermissions_Empty(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	c, err := e.setOwn(e.actor(emailA), e.ids[emailK])
	if err != nil {
		t.Fatal(err)
	}
	if c.Result.Own == nil || len(c.Result.Own) != 0 || !e.staff(e.ids[emailK]).HasOwn || len(e.actor(emailK).Grants) != 0 {
		t.Fatalf("tích rỗng: %+v, quyền %v", c.Result, e.actor(emailK).Grants)
	}
}

// Không ai sửa quyền riêng của chính mình và của tài khoản chủ, kể cả Chủ khác.
func TestOwnPermissions_SelfAndOwner(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	a := e.actor(emailA)
	_, err := e.setOwn(a, e.ids[emailA], rowOrders)
	wantErr(t, "A đặt cho A", err, identity.ErrSelfModify)
	_, err = e.clearOwn(a, e.ids[emailA])
	wantErr(t, "A bỏ của A", err, identity.ErrSelfModify)
	_, err = e.setOwn(a, e.ids[emailB], rowOrders)
	wantErr(t, "A đặt cho B", err, identity.ErrOwnerRoleLocked)
	_, err = e.clearOwn(a, e.ids[emailB])
	wantErr(t, "A bỏ của B", err, identity.ErrOwnerRoleLocked)
	_, err = e.setOwn(e.actor(emailK), e.ids[emailM], rowOrders)
	wantErr(t, "K không có quyền", err, identity.ErrGrantExceedsActor)
	if b := e.staff(e.ids[emailB]); b.HasOwn || b.Version != 1 || !slices.Contains(e.permissionsOf(e.ids[emailB]).Role, rowRoles) {
		t.Fatalf("B bị đổi: %+v", b)
	}
}

// Chỉ phần thêm phải nằm trong quyền người gọi: bớt quyền mình thiếu được, thêm (kể cả bằng cách bỏ quyền riêng) thì không.
func TestOwnPermissions_ExceedsActor(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	const manager = "quan-nhom@elimaz.test"
	e.assignOwnGroup(manager, "vendor")
	m, k := e.actor(manager), e.ids[emailK]
	_, err := e.setOwn(m, k, rowOrders, rowDocumentEdit)
	wantErr(t, "thêm Sửa phiếu kho", err, identity.ErrGrantExceedsActor)
	if _, err := e.setOwn(m, k, rowOrders); err != nil {
		t.Fatalf("chỉ bớt: %v", err)
	}
	_, err = e.clearOwn(m, k)
	wantErr(t, "về nhóm có quyền mình thiếu", err, identity.ErrGrantExceedsActor)
}

// Người gọi vừa mất quyền quản sau khi đã đọc quyền (thẻ cũ): đọc lại dưới khóa rồi từ chối.
func TestOwnPermissions_ActorLostManage(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	m := e.withRolesManager()
	e.assign(e.tenant, e.ids[emailM], "director")
	_, err := e.setOwn(m, e.ids[emailK], rowOrders)
	wantErr(t, "M đã mất quyền quản", err, identity.ErrGrantExceedsActor)
	e.s.SetStatus(t, e.tenant, e.ids[emailM], "locked")
	_, err = e.setOwn(m, e.ids[emailK], rowOrders)
	wantErr(t, "M đã bị khóa", err, identity.ErrLocked)
}

// Người chuyển từ mô hình cũ giữ khóa không thuộc dòng nào: thấy được, và lưu lại thì mất, không cộng thêm khóa nào ngoài
// các dòng đã tích.
func TestOwnPermissions_HiddenKeys(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	id := e.user(e.tenant, "cu@elimaz.test", "")
	e.s.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `INSERT INTO identity.staff_access (tenant_id, user_id, own_permissions)
			VALUES ($1, $2, '{audit.read,order.read}')`, e.tenant, id)
		return err //nolint:wrapcheck // test
	})
	p := e.permissionsOf(id)
	if !slices.Equal(p.Own, []string{rowOrders}) || !slices.Equal(p.ExtraKeys, []string{"audit.read"}) ||
		!slices.Equal(p.MissingKeys, []string{"fulfillment.read", "order.requests.read"}) || len(p.Role) != 0 {
		t.Fatalf("đọc: %+v", p)
	}
	if _, err := e.setOwn(e.actor(emailA), id, p.Own...); err != nil {
		t.Fatal(err)
	}
	if got := e.staff(id).OwnPermissions; !slices.Equal(got, permStrings(identity.PermissionsOf([]string{rowOrders}))) {
		t.Fatalf("sau khi lưu lại: %v", got)
	}
}

// Người chưa có dòng nhóm nào vẫn đặt được quyền riêng; shop khác thì không thấy người, không thấy nhóm.
func TestOwnPermissions_NewStaffAndOtherTenant(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	a := e.actor(emailA)
	id := e.user(e.tenant, "moi@elimaz.test", "")
	if _, err := e.setOwn(a, id, rowOrders); err != nil {
		t.Fatal(err)
	}
	if !identity.Can(e.actor("moi@elimaz.test"), "order.read", nil) {
		t.Fatal("người mới chưa có order.read")
	}
	other := e.s.Tenant(t, "B")
	e.seedTenant(other)
	theirs := e.user(other, "nv-b@elimaz.test", "sales")
	_, err := e.setOwnAt(a, theirs, 1, rowOrders)
	wantErr(t, "đặt cho người shop khác", err, identity.ErrStaffNotFound)
	wantErr(t, "đọc người shop khác", e.app(func(tx pgx.Tx) error {
		_, err := identity.GetStaffPermissions(t.Context(), tx, theirs)
		return err //nolint:wrapcheck // test
	}), identity.ErrStaffNotFound)
	if _, err := e.setFunction(a, "vendor", 1, rowOrders, true); err != nil {
		t.Fatal(err)
	}
	if _, err := e.resetRoles(a); err != nil {
		t.Fatal(err)
	}
	if n := e.s.CountIn(t, other, "SELECT count(*) FROM identity.roles WHERE version <> 1 OR customized"); n != 0 {
		t.Fatalf("%d nhóm của shop B bị đổi", n)
	}
}

// Hai người lưu quyền riêng của một người cùng lúc, cùng version (30 lượt): đúng một lần thành công. Hai người quản lý
// nhóm gỡ quyền quản của nhau cùng lúc: không có cả hai cùng thành công.
func TestOwnPermissions_Concurrent(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	actors, k := []identity.AuthUser{e.actor(emailA), e.actor(emailB)}, e.ids[emailK]
	rows := []string{rowOrders, rowPrintLabel}
	for round := range 30 {
		v := e.staff(k).Version
		errs := race(2, func(i int) error { _, err := e.setOwnAt(actors[i], k, v, rows[i]); return err })
		if countNil(t, errs, identity.ErrVersionConflict) != 1 || e.staff(k).Version != v+1 {
			t.Fatalf("lượt %d: %v, version %d", round, errs, e.staff(k).Version)
		}
	}
	emails := []string{emailM, emailK}
	for round := range 20 {
		for _, email := range emails {
			e.s.Grant(t, e.tenant, e.ids[email], []string{"identity.roles.manage"}, identity.ScopeAll, "")
		}
		pair := []identity.AuthUser{e.actor(emailM), e.actor(emailK)}
		errs := race(2, func(i int) error { _, err := e.setOwn(pair[i], e.ids[emails[1-i]]); return err })
		if countNil(t, errs, identity.ErrGrantExceedsActor) != 1 {
			t.Fatalf("lượt %d: %v, mong đúng một lần thành công", round, errs)
		}
	}
}
