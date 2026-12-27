package identity_test

import (
	"errors"
	"slices"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/testkit"
)

// newPropEnv: database riêng, chưa có tenant; mỗi lượt rapid tự dựng tenant (newPropRun).
func newPropEnv(t *testing.T) *staffEnv {
	t.Helper()
	return &staffEnv{t: t, s: testkit.OpenStaff(t), ids: map[string]uuid.UUID{}}
}

// Quy luật (rapid, 200 lượt, PQ07, ADR-50): chuỗi ngẫu nhiên các lần xếp nhóm, khóa, mở của 2–5 nhân viên →
// (1) số Chủ hoạt động không đổi, không ai vào hay ra khỏi nhóm Chủ; (2) mỗi lần xếp nhóm thành công, người thao
// tác có mọi quyền và mọi kho của người bị đổi cả trước lẫn sau; (3) không ai sửa được chính mình.
func TestStaffInvariantsProperty(t *testing.T) {
	t.Parallel()
	e := newPropEnv(t)
	rapid.Check(t, func(rt *rapid.T) {
		run := newPropRun(e, rt)
		for range rapid.IntRange(1, 12).Draw(rt, "steps") {
			run.step(rt)
		}
	})
}

// propRun là một lượt rapid: tenant mới, nhân viên 0 là Chủ, người khác ở một nhóm ngẫu nhiên.
type propRun struct {
	e      *staffEnv
	emails []string
	ids    []uuid.UUID
	roles  map[string]identity.RoleRow
	owners int
}

func genAccess() *rapid.Generator[identity.AccessInput] {
	return rapid.Custom(func(rt *rapid.T) identity.AccessInput {
		return identity.AccessInput{
			RoleKey:      rapid.SampledFrom([]string{"owner", "director", "controller", "sales", "stock_staff", "vendor", "hr"}).Draw(rt, "role"),
			WarehouseIDs: rapid.SampledFrom([][]uuid.UUID{nil, {kho(1)}, {kho(2)}, {kho(1), kho(2)}}).Draw(rt, "warehouses"),
		}
	})
}

func newPropRun(e *staffEnv, rt *rapid.T) *propRun {
	t, s := e.t, e.s
	e.tenant = s.Tenant(t, "P")
	e.seedTenant(e.tenant)
	// Nhóm "hr": được quản lý nhân viên, nhóm quyền nhưng ít quyền khác, để có người thao tác không phải Chủ.
	s.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `WITH r AS (INSERT INTO identity.roles (tenant_id, key, name) VALUES ($1, 'hr', 'HR') RETURNING id)
			INSERT INTO identity.role_permissions (tenant_id, role_id, permission)
			SELECT $1, r.id, p FROM r, unnest(ARRAY['identity.users.manage', 'identity.roles.manage', 'catalog.read', 'inventory.read',
				'conversation.read', 'conversation.reply', 'files.upload', 'realtime.subscribe']) AS p`, e.tenant)
		return err //nolint:wrapcheck // test
	})
	run := &propRun{e: e}
	for i := range rapid.IntRange(2, 5).Draw(rt, "people") {
		in := identity.AccessInput{RoleKey: "owner"}
		if i > 0 {
			in = genAccess().Draw(rt, "initial")
		}
		if in.RoleKey == "owner" {
			in.WarehouseIDs = nil
			run.owners++
		}
		email := uuid.NewString() + "@elimaz.test"
		run.emails = append(run.emails, email)
		run.ids = append(run.ids, e.user(e.tenant, email, in.RoleKey, in.WarehouseIDs...))
	}
	return run
}

// load nạp nhân viên thứ i; ok = false khi đang bị khóa (lớp HTTP chặn trước khi tới module).
func (r *propRun) load(rt *rapid.T, i int) (identity.AuthUser, bool) {
	u, err := identity.LoadUser(r.e.t.Context(), r.e.s.App, r.emails[i])
	if errors.Is(err, identity.ErrLocked) {
		return u, false
	}
	if err != nil {
		rt.Fatalf("nạp nhân viên: %v", err)
	}
	return u, true
}

// step: một thao tác ngẫu nhiên (xếp nhóm, khóa, mở) của một người lên một người, rồi kiểm ba quy luật.
func (r *propRun) step(rt *rapid.T) {
	e := r.e
	ai := rapid.IntRange(0, len(r.ids)-1).Draw(rt, "actor")
	ti := rapid.IntRange(0, len(r.ids)-1).Draw(rt, "target")
	actor, ok := r.load(rt, ai)
	if !ok {
		return
	}
	row := e.staff(r.ids[ti])
	before, wasActive := r.load(rt, ti)
	var err error
	switch rapid.IntRange(0, 2).Draw(rt, "op") {
	case 0:
		in := genAccess().Draw(rt, "access")
		err = e.setAccessAt(actor, r.ids[ti], row.Version, in)
		if err == nil && (in.RoleKey == "owner" || row.IsOwner) {
			rt.Fatalf("nhóm Chủ bị đổi: %+v → %s", row, in.RoleKey)
		}
		if after, active := r.load(rt, ti); err == nil && active && wasActive {
			checkAuthority(rt, actor, before)
			checkAuthority(rt, actor, after)
		}
	case 1:
		err = e.lock(actor, r.ids[ti], true)
	default:
		err = e.lock(actor, r.ids[ti], false)
	}
	switch {
	case err == nil && ai == ti:
		rt.Fatalf("%s tự sửa chính mình", r.emails[ai])
	case err != nil && !isRefusal(err):
		rt.Fatalf("lỗi lạ: %v", err)
	}
	if c := e.activeOwners(e.tenant); c != r.owners {
		rt.Fatalf("số Chủ hoạt động %d → %d sau bước của %s lên %s", r.owners, c, r.emails[ai], r.emails[ti])
	}
}

// checkAuthority: actor có mọi quyền của target ở đúng phạm vi, và mọi kho của target.
func checkAuthority(rt *rapid.T, actor, target identity.AuthUser) {
	for _, g := range target.Grants {
		if !identity.Can(actor, g.Permission, &g.Scope) {
			rt.Fatalf("%s đổi người có %v mà thiếu quyền đó", actor.Email, g)
		}
	}
	if len(target.Grants) == 0 || actor.WarehouseIDs == nil {
		return
	}
	if target.WarehouseIDs == nil || slices.ContainsFunc(target.WarehouseIDs, func(id uuid.UUID) bool { return !actor.InWarehouse(id) }) {
		rt.Fatalf("%s (kho %v) đổi người ở kho %v", actor.Email, actor.WarehouseIDs, target.WarehouseIDs)
	}
}

func isRefusal(err error) bool {
	for _, want := range []error{
		identity.ErrSelfModify, identity.ErrGrantExceedsActor, identity.ErrLastOwner, identity.ErrLocked, identity.ErrRoleArchived,
		identity.ErrOwnerRoleLocked,
	} {
		if errors.Is(err, want) {
			return true
		}
	}
	return false
}
