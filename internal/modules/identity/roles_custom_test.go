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

	"elimaz.com.vn/crm/internal/modules/identity"
)

// Sửa quyền của nhóm (Task M1-56, ADR-50). Bộ dữ liệu của staffEnv: Chủ A, Chủ B, Giám đốc M (toàn shop) và Nhân viên kho
// K (kho 1); M được cấp thêm identity.roles.manage ở các ca cần.

func perms(ps ...string) []identity.Permission {
	out := make([]identity.Permission, 0, len(ps))
	for _, p := range ps {
		out = append(out, identity.Permission(p))
	}
	return out
}

func (e *staffEnv) updateRole(actor identity.AuthUser, id uuid.UUID, version int64, name string, ps ...string) (identity.RoleChange, error) {
	var c identity.RoleChange
	err := e.app(func(tx pgx.Tx) error {
		var err error
		c, err = identity.UpdateRole(context.Background(), tx, actor, id, version, identity.RoleInput{Name: name, Permissions: perms(ps...)})
		return err //nolint:wrapcheck // test
	})
	return c, err
}

// roleByKey đọc vai trò theo khóa (crm_app, ListRoles).
func (e *staffEnv) roleByKey(key string) identity.RoleRow {
	e.t.Helper()
	var rows []identity.RoleRow
	if err := e.app(func(tx pgx.Tx) error {
		var err error
		rows, err = identity.ListRoles(context.Background(), tx)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	i := slices.IndexFunc(rows, func(r identity.RoleRow) bool { return r.Key == key })
	if i < 0 {
		e.t.Fatalf("không có vai trò %s", key)
	}
	return rows[i]
}

func (e *staffEnv) withRolesManager() identity.AuthUser {
	e.t.Helper()
	e.s.Grant(e.t, e.tenant, e.ids[emailM], []string{"identity.roles.manage"}, identity.ScopeAll, "")
	return e.actor(emailM)
}

func TestUpdateRole_CannotExceedActor(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	m := e.withRolesManager()
	r := e.roleByKey("vendor") // catalog.read, realtime.subscribe
	c, err := e.updateRole(m, r.ID, r.Version, r.Name, "realtime.subscribe", "catalog.read", "inventory.read")
	if err != nil {
		t.Fatalf("M thêm quyền mình có: %v", err)
	}
	if !c.After.Customized || c.After.Version != 2 || !slices.Equal(c.Before.Permissions, perms("catalog.read", "realtime.subscribe")) ||
		!slices.Equal(c.After.Permissions, perms("catalog.read", "inventory.read", "realtime.subscribe")) {
		t.Fatalf("thay đổi: %+v", c)
	}
	_, err = e.updateRole(m, r.ID, 2, r.Name, "catalog.read", "identity.users.manage")
	wantErr(t, "M thêm quyền mình thiếu", err, identity.ErrGrantExceedsActor)
	// Không tự nâng quyền qua nhóm mình đang ở.
	d := e.roleByKey("director")
	_, err = e.updateRole(m, d.ID, d.Version, d.Name, append(permStrings(d.Permissions), "audit.read")...)
	wantErr(t, "M thêm audit.read vào nhóm của mình", err, identity.ErrGrantExceedsActor)
	// Gỡ quyền M không có cũng bị chặn.
	ctl := e.roleByKey("controller")
	_, err = e.updateRole(m, ctl.ID, ctl.Version, ctl.Name, "catalog.read")
	wantErr(t, "M gỡ quyền mình thiếu", err, identity.ErrGrantExceedsActor)

	// Quyền theo kho chỉ ở một kho không đủ: sửa nhóm là cho mọi kho.
	e.s.Grant(t, e.tenant, e.ids[emailK], []string{"identity.roles.manage"}, identity.ScopeAll, "")
	k := e.actor(emailK)
	_, err = e.updateRole(k, r.ID, 2, r.Name, "catalog.read", "inventory.read", "inventory.stocktake", "realtime.subscribe")
	wantErr(t, "K chỉ có đếm kiểm kho ở kho 1", err, identity.ErrGrantExceedsActor)
	if _, err = e.updateRole(k, r.ID, 2, r.Name, "catalog.read", "inventory.read", "order.read", "realtime.subscribe"); err != nil {
		t.Fatalf("K thêm quyền không theo kho mình có: %v", err)
	}
	// Không có identity.roles.manage: module tự từ chối (không chỉ guard).
	e.assign(e.tenant, e.ids[emailK], "stock_staff", kho(1))
	_, err = e.updateRole(e.actor(emailK), r.ID, 3, r.Name, "catalog.read")
	wantErr(t, "K không có identity.roles.manage", err, identity.ErrGrantExceedsActor)
}

func TestUpdateRole_OwnerLocked(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	owner := e.roleByKey("owner")
	_, err := e.updateRole(e.actor(emailA), owner.ID, owner.Version, "Chủ shop", "catalog.read")
	wantErr(t, "A sửa owner", err, identity.ErrOwnerRoleLocked)
	if got := e.roleByKey("owner"); got.Name != "Chủ" || len(got.Permissions) != len(identity.Permissions) || got.Status != "active" {
		t.Fatalf("owner bị đổi: %+v", got)
	}
}

// Sửa nhóm mẫu bỏ inventory.stocktake → customized; EnsureDefaultRoles không thêm lại; owner vẫn đủ.
func TestUpdateRole_DefaultRoleCustomized(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	w := e.roleByKey("stock_staff")
	keep := slices.DeleteFunc(permStrings(w.Permissions), func(p string) bool { return p == "inventory.stocktake" })
	c, err := e.updateRole(e.actor(emailA), w.ID, w.Version, w.Name, keep...)
	if err != nil {
		t.Fatal(err)
	}
	if !c.After.Customized || slices.Contains(c.After.Permissions, "inventory.stocktake") || c.Before.Customized {
		t.Fatalf("sau khi sửa: %+v", c)
	}
	e.seedTenant(e.tenant)
	if got := e.roleByKey("stock_staff"); slices.Contains(got.Permissions, "inventory.stocktake") || !got.Customized || got.HolderCount != 1 {
		t.Fatalf("EnsureDefaultRoles thêm lại quyền đã gỡ: %+v", got)
	}
	if got := e.roleByKey("owner"); len(got.Permissions) != len(identity.Permissions) {
		t.Fatalf("owner không đủ quyền: %d", len(got.Permissions))
	}
	// K (đang ở nhóm này) mất quyền ngay ở yêu cầu kế tiếp.
	if identity.Can(e.actor(emailK), "inventory.stocktake", nil) {
		t.Fatal("K vẫn còn inventory.stocktake")
	}
}

func TestUpdateRole_Input(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	a, r := e.actor(emailA), e.roleByKey("vendor")
	for _, c := range []struct {
		name, roleName, perm string
		want                 error
	}{
		{"quyền lạ", "x", "foo.bar", identity.ErrUnknownPermission},
		{"quyền của khóa dịch vụ", "x", "web.catalog.read", identity.ErrUnknownPermission},
		{"trùng tên (hoa thường, khoảng trắng)", "  thủ KHO ", "catalog.read", identity.ErrRoleNameTaken},
		{"tên rỗng", "   ", "catalog.read", identity.ErrInvalidInput},
		{"tên quá dài", strings.Repeat("a", 101), "catalog.read", identity.ErrInvalidInput},
		{"ký tự điều khiển", "a\x07b", "catalog.read", identity.ErrInvalidInput},
	} {
		_, err := e.updateRole(a, r.ID, r.Version, c.roleName, c.perm)
		wantErr(t, c.name, err, c.want)
	}
	_, err := e.updateRole(a, r.ID, r.Version+5, r.Name, "catalog.read")
	wantErr(t, "version cũ", err, identity.ErrVersionConflict)
	_, err = e.updateRole(a, uuid.New(), 1, "x", "catalog.read")
	wantErr(t, "không có nhóm", err, identity.ErrRoleNotFound)
	// Giữ nguyên tên chính nó (khác hoa thường) được.
	if _, err := e.updateRole(a, r.ID, r.Version, strings.ToUpper(r.Name), "catalog.read"); err != nil {
		t.Fatalf("đổi hoa thường tên của chính nó: %v", err)
	}
	// Đã lưu trữ thì không sửa được, và tên của nó dùng lại được (vai trò Kế toán của mô hình cũ).
	execAll(t, e.s, e.tenant, "UPDATE identity.roles SET status = 'archived' WHERE key = 'vendor'")
	_, err = e.updateRole(a, r.ID, r.Version+1, r.Name, "catalog.read")
	wantErr(t, "nhóm đã lưu trữ", err, identity.ErrRoleArchived)
	c := e.roleByKey("cashier")
	if _, err := e.updateRole(a, c.ID, c.Version, r.Name, permStrings(c.Permissions)...); err != nil {
		t.Fatalf("dùng tên của nhóm đã lưu trữ: %v", err)
	}
}

// Nhóm đã lưu trữ không cho quyền.
func TestRole_ArchivedGivesNothing(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	if !identity.Can(e.actor(emailK), "inventory.read", nil) {
		t.Fatal("K phải có inventory.read trước khi lưu trữ")
	}
	execAll(t, e.s, e.tenant, "UPDATE identity.roles SET status = 'archived' WHERE key = 'stock_staff'")
	if u := e.actor(emailK); len(u.Grants) != 0 {
		t.Fatalf("nhóm đã lưu trữ vẫn cho quyền: %v", u.Grants)
	}
}

// Song song (50 lượt): hai người đặt cùng một tên cho hai nhóm → đúng một lần thành công, lần kia ErrRoleNameTaken.
func TestUpdateRole_NameTakenConcurrent(t *testing.T) {
	t.Parallel()
	e := newStaffEnv(t)
	actors := []identity.AuthUser{e.actor(emailA), e.actor(emailB)}
	for round := range 50 {
		name := "Tên " + uuid.NewString()[:8]
		roles := []identity.RoleRow{e.roleByKey("vendor"), e.roleByKey("cashier")}
		errs := make([]error, 2)
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i, actor := range actors {
			wg.Go(func() {
				<-start
				_, errs[i] = e.updateRole(actor, roles[i].ID, roles[i].Version, name, permStrings(roles[i].Permissions)...)
			})
		}
		close(start)
		wg.Wait()
		ok := 0
		for _, err := range errs {
			switch {
			case err == nil:
				ok++
			case !errors.Is(err, identity.ErrRoleNameTaken):
				t.Fatalf("lượt %d: lỗi lạ %v", round, err)
			}
		}
		if ok != 1 {
			t.Fatalf("lượt %d: %d lần đặt thành công (%v)", round, ok, errs)
		}
	}
}

// Mọi quyền có đúng một dòng với nhãn tiếng Việt, nhóm và loại phạm vi; dòng xếp liền theo nhóm.
func TestPermissionCatalog_Complete(t *testing.T) {
	t.Parallel()
	cat := identity.PermissionCatalog()
	if len(cat) != len(identity.Permissions) {
		t.Fatalf("danh mục có %d quyền, mong %d", len(cat), len(identity.Permissions))
	}
	byKey := map[identity.Permission]identity.PermissionInfo{}
	var groups []string
	for _, c := range cat {
		byKey[c.Key] = c
		if len(groups) == 0 || groups[len(groups)-1] != c.Group {
			if slices.Contains(groups, c.Group) {
				t.Errorf("nhóm %q không liền nhau", c.Group)
			}
			groups = append(groups, c.Group)
		}
	}
	for _, d := range identity.Permissions {
		c, ok := byKey[d.Key]
		if !ok || strings.TrimSpace(c.Label) == "" || strings.TrimSpace(c.Group) == "" {
			t.Errorf("quyền %s: %+v", d.Key, c)
		}
		want := map[identity.ScopeKind][]string{
			identity.ScopeNone: {"none"}, identity.ScopeShop: {"shop"}, identity.ScopeByTarget: {"warehouse", "page"},
		}[d.Scope]
		if !slices.Contains(want, c.ScopeType) {
			t.Errorf("quyền %s: loại phạm vi %q, mong một trong %v", d.Key, c.ScopeType, want)
		}
	}
}
