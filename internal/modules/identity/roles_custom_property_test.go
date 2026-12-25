package identity_test

import (
	"maps"
	"slices"
	"testing"

	"github.com/jackc/pgx/v5"
	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/modules/identity"
)

// Quy luật (rapid, 200 lượt): xen kẽ ngẫu nhiên xếp nhóm, khóa, mở, sửa quyền của nhóm → (1) luôn còn ít nhất một Chủ
// hoạt động; (2) mọi quyền được thêm vào hay gỡ khỏi nhóm nằm trong quyền phạm vi all của người sửa lúc sửa; (3) nhóm
// owner luôn đủ mọi quyền.
func TestRoleInvariantsProperty(t *testing.T) {
	t.Parallel()
	e := newPropEnv(t)
	rapid.Check(t, func(rt *rapid.T) {
		run := newPropRun(e, rt)
		run.refreshRoles()
		for range rapid.IntRange(1, 12).Draw(rt, "steps") {
			run.roleStep(rt)
		}
	})
}

func (r *propRun) refreshRoles() {
	e := r.e
	r.roles = map[string]identity.RoleRow{}
	e.s.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		rows, err := identity.ListRoles(e.t.Context(), tx)
		for _, row := range rows {
			r.roles[row.Key] = row
		}
		return err //nolint:wrapcheck // test
	})
}

func genPerms() *rapid.Generator[[]identity.Permission] {
	keys := make([]identity.Permission, 0, len(identity.Permissions))
	for _, d := range identity.Permissions {
		keys = append(keys, d.Key)
	}
	return rapid.SliceOfNDistinct(rapid.SampledFrom(keys), 0, 6, func(p identity.Permission) identity.Permission { return p })
}

// roleStep: thao tác lên nhân viên (step) hoặc sửa quyền một nhóm của một người ngẫu nhiên, rồi kiểm quy luật.
func (r *propRun) roleStep(rt *rapid.T) {
	if rapid.Bool().Draw(rt, "staffOp") {
		r.step(rt)
		return
	}
	e := r.e
	actor, ok := r.load(rt, rapid.IntRange(0, len(r.ids)-1).Draw(rt, "actor"))
	if !ok {
		return
	}
	keys := slices.Sorted(maps.Keys(r.roles))
	target := r.roles[rapid.SampledFrom(keys).Draw(rt, "role")]
	want := genPerms().Draw(rt, "perms")
	_, err := e.updateRole(actor, target.ID, target.Version, target.Name, permStrings(want)...)
	if err == nil {
		checkRoleAuthority(rt, actor, target.Permissions, want)
	}
	if err != nil && !isRefusal(err) {
		rt.Fatalf("lỗi lạ: %v", err)
	}
	r.refreshRoles()
	if got := r.roles["owner"].Permissions; len(got) != len(identity.Permissions) {
		rt.Fatalf("owner có %d quyền, mong %d", len(got), len(identity.Permissions))
	}
}

func permStrings(ps []identity.Permission) []string {
	out := make([]string, 0, len(ps))
	for _, p := range ps {
		out = append(out, string(p))
	}
	return out
}

// checkRoleAuthority: mọi quyền được thêm vào hay gỡ khỏi vai trò nằm trong quyền phạm vi all của actor.
func checkRoleAuthority(rt *rapid.T, actor identity.AuthUser, before, after []identity.Permission) {
	all := identity.Scope{Type: identity.ScopeAll}
	if !identity.Can(actor, "identity.roles.manage", nil) {
		rt.Fatalf("%s sửa vai trò mà không có identity.roles.manage", actor.Email)
	}
	for _, p := range append(slices.Clone(before), after...) {
		if slices.Contains(before, p) == slices.Contains(after, p) {
			continue
		}
		if !identity.Can(actor, p, &all) {
			rt.Fatalf("%s thêm/gỡ %s mà không có quyền đó ở toàn shop", actor.Email, p)
		}
	}
}
