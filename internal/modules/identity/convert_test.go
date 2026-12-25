package identity_test

import (
	"bytes"
	"fmt"
	"log/slog"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/testkit"
)

// oddPage là mã Page viết hoa: giữ nguyên văn khi chuyển, nên vẫn không khớp Page viết thường nào.
const oddPage = "AB000000-0000-4000-8000-00000000000A"

// oddWarehouses là các cách viết khác của mã kho 10 mà uuid.Parse vẫn nhận. Mô hình cũ so nguyên văn nên gán ở các mã này
// chưa bao giờ có hiệu lực ở kho nào.
func oddWarehouses() []identity.Scope {
	id := kho(10).String()
	var out []identity.Scope
	for _, odd := range []string{strings.ToUpper(id), "{" + id + "}", "urn:uuid:" + id, strings.ReplaceAll(id, "-", ""), "w1"} {
		out = append(out, identity.Scope{Type: identity.ScopeWarehouse, ID: odd})
	}
	return out
}

// Gán ở mã kho viết khác dạng chuẩn: phải xếp lại tay, không quyền nào. Mã Page giữ nguyên văn, không chuẩn hóa.
func TestConvertAccess_OddIDs(t *testing.T) {
	t.Parallel()
	perms := []identity.Permission{"inventory.read", "order.create", "conversation.read"}
	for _, at := range oddWarehouses() {
		u, review := identity.Converted([]identity.OldGrant{{RoleKey: "warehouse", Scope: at, Permissions: perms}})
		if !review || len(u.Grants) != 0 || u.InWarehouse(kho(10)) && identity.Can(u, "order.create", nil) {
			t.Errorf("%s: phải xếp lại = %v, quyền %v", at.ID, review, u.Grants)
		}
	}
	u, review := identity.Converted([]identity.OldGrant{{RoleKey: "sale", Scope: page(oddPage), Permissions: perms}})
	if review || !identity.Can(u, "conversation.read", ptr(page(oddPage))) || identity.Can(u, "conversation.read", ptr(page(strings.ToLower(oddPage)))) {
		t.Errorf("Page viết hoa: phải xếp lại = %v, quyền %v", review, u.Grants)
	}
}

// oldGrantsGen sinh các gán của mô hình cũ: vai trò owner có mọi quyền, vai trò khác có quyền ngẫu nhiên.
func oldGrantsGen() *rapid.Generator[[]identity.OldGrant] {
	scopes := append([]identity.Scope{scopeAll(), atKho(1), atKho(2), atKho(10), page("p1"), page("p2"), page(oddPage)}, oddWarehouses()...)
	return rapid.SliceOfN(rapid.Custom(func(rt *rapid.T) identity.OldGrant {
		g := identity.OldGrant{
			RoleKey: rapid.SampledFrom([]string{"owner", "manager", "sale", "custom_ab12cd34"}).Draw(rt, "role"),
			Scope:   rapid.SampledFrom(scopes).Draw(rt, "scope"),
		}
		g.Permissions = permissionKeys()
		if g.RoleKey != "owner" {
			g.Permissions = rapid.SliceOfNDistinct(rapid.SampledFrom(permissionKeys()), 0, 12, rapid.ID).Draw(rt, "perms")
		}
		return g
	}), 0, 3)
}

// oldUser là người đó theo mô hình cũ: mỗi quyền của mỗi gán là một grant ở phạm vi của gán.
func oldUser(grants []identity.OldGrant) identity.AuthUser {
	var u identity.AuthUser
	for _, g := range grants {
		for _, p := range g.Permissions {
			u.Grants = append(u.Grants, identity.Grant{Permission: p, Scope: g.Scope})
		}
	}
	return u
}

// Quy luật (rapid, 200 lượt, ADR-50): chuyển người không cho ai thêm quyền nào ở đích nào, kể cả kho được lên đơn; người
// chỉ có một phạm vi giữ đúng các quyền đang có hiệu lực; người có các phạm vi khác nhau (không phải chủ) không còn quyền
// nào và phải xếp lại tay, người có mã kho viết khác dạng chuẩn cũng vậy.
func TestConvertAccess_NeverGains(t *testing.T) {
	t.Parallel()
	kind := map[identity.Permission]string{}
	for _, c := range identity.PermissionCatalog() {
		kind[c.Key] = c.ScopeType
	}
	all := scopeAll()
	rapid.Check(t, func(rt *rapid.T) {
		grants := oldGrantsGen().Draw(rt, "grants")
		before := oldUser(grants)
		after, review := identity.Converted(grants)
		mixed := slices.ContainsFunc(grants, func(g identity.OldGrant) bool {
			return g.Scope != grants[0].Scope || slices.Contains(oddWarehouses(), g.Scope)
		})
		isOwner := slices.ContainsFunc(grants, func(g identity.OldGrant) bool { return g.RoleKey == "owner" && g.Scope == all })
		if review != (mixed && !isOwner) || review && len(after.Grants) != 0 {
			rt.Fatalf("%v: phải xếp lại = %v, còn %d quyền", grants, review, len(after.Grants))
		}
		c := conversion{grants: grants, before: before, after: after, review: review}
		for _, p := range permissionKeys() {
			c.checkPermission(rt, p, kind[p])
		}
		for _, id := range []uuid.UUID{kho(1), kho(2), kho(10)} {
			at := identity.Scope{Type: identity.ScopeWarehouse, ID: id.String()}
			c.check(rt, fmt.Sprintf("lên đơn ở kho %s", id), identity.GrantedAt(before, "order.create", at),
				identity.Can(after, "order.create", nil) && after.InWarehouse(id), false)
		}
	})
}

// conversion là một lần chuyển người: các gán cũ, quyền trước và sau.
type conversion struct {
	grants        []identity.OldGrant
	before, after identity.AuthUser
	review        bool
}

// check: trước không có thì sau không có; trước có thì sau có, trừ người phải xếp lại và quyền vốn vô dụng.
func (c conversion) check(rt *rapid.T, what string, was, is, useless bool) {
	rt.Helper()
	if is && !was {
		rt.Fatalf("%v: được thêm %s", c.grants, what)
	}
	if was && !is && !c.review && !useless {
		rt.Fatalf("%v: mất %s", c.grants, what)
	}
}

// checkPermission so quyền p (đích loại kind) ở mọi đích. Quyền theo kho hỏi ở Page (hay ngược lại), quyền theo đích hỏi
// không kèm đích và order.create hỏi ngoài việc lên đơn không cho làm được việc gì.
func (c conversion) checkPermission(rt *rapid.T, p identity.Permission, kind string) {
	rt.Helper()
	all := scopeAll()
	byTarget := kind == identity.ScopeWarehouse || kind == identity.ScopePage
	for _, target := range []*identity.Scope{
		nil, &all, ptr(atKho(1)), ptr(atKho(2)), ptr(atKho(10)), ptr(page("p1")), ptr(page("p2")), ptr(page(oddPage)),
		ptr(page(strings.ToLower(oddPage))),
	} {
		useless := byTarget && (target == nil || *target != all && target.Type != kind) || p == "order.create"
		c.check(rt, fmt.Sprintf("%s ở %v", p, target), identity.Can(c.before, p, target), identity.Can(c.after, p, target), useless)
	}
}

// oldModel dựng vai trò và gán của mô hình cũ trong một tenant.
type oldModel struct {
	*staffEnv

	log bytes.Buffer
}

func (o *oldModel) role(key string, ps ...string) {
	o.t.Helper()
	o.s.Exec(o.t, o.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(o.t.Context(), `WITH r AS (INSERT INTO identity.roles (tenant_id, key, name) VALUES ($1, $2, $2) RETURNING id)
			INSERT INTO identity.role_permissions (tenant_id, role_id, permission) SELECT $1, r.id, p FROM r, unnest($3::text[]) AS p`,
			o.tenant, key, ps)
		return err //nolint:wrapcheck // test
	})
}

// person tạo nhân viên có các gán viết "<vai trò>@<phạm vi>[:<đích>]".
func (o *oldModel) person(email string, grants ...string) uuid.UUID {
	o.t.Helper()
	id := o.s.User(o.t, o.tenant, email, "active")
	for _, g := range grants {
		role, scope, _ := strings.Cut(g, "@")
		typ, target, _ := strings.Cut(scope, ":")
		o.s.Exec(o.t, o.tenant, func(tx pgx.Tx) error {
			_, err := tx.Exec(o.t.Context(), `INSERT INTO identity.user_role_grants (tenant_id, user_id, role_id, scope_type, scope_id)
				SELECT $1, $2, id, $4, $5 FROM identity.roles WHERE key = $3`, o.tenant, id, role, typ, target)
			return err //nolint:wrapcheck // test
		})
	}
	return id
}

func (o *oldModel) convert() {
	o.t.Helper()
	if err := identity.ConvertAccess(o.t.Context(), o.s.Owner, slog.New(slog.NewTextHandler(&o.log, nil))); err != nil {
		o.t.Fatal(err)
	}
}

// snapshot là mọi thứ ConvertAccess ghi, dạng chữ.
func (o *oldModel) snapshot() string {
	o.t.Helper()
	var out string
	o.s.Exec(o.t, o.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(o.t.Context(), `SELECT concat_ws(E'\n',
			(SELECT string_agg(a::text, ';' ORDER BY a.user_id) FROM identity.staff_access a),
			(SELECT string_agg(r::text, ';' ORDER BY r.id) FROM identity.roles r),
			(SELECT count(*) FROM identity.audit_logs))`).Scan(&out)
	})
	return out
}

func newOldModel(t *testing.T) *oldModel {
	t.Helper()
	o := &oldModel{staffEnv: &staffEnv{t: t, s: testkit.OpenStaff(t)}}
	o.tenant = o.s.Tenant(t, "A")
	o.seedTenant(o.tenant)
	o.role("sale", "order.create", "order.read", "conversation.read", "promotion.manage")
	o.role("warehouse", "inventory.read", "catalog.read", "audit.read")
	o.role("custom_ab12cd34", "customer.read")
	return o
}

// Chuyển người cũ trên database: giữ quyền đang có hiệu lực, không thêm; chủ vẫn là chủ; người khác phạm vi về không quyền
// và chỉ mã người dùng vào log; vai trò cũ lưu trữ kèm audit; chạy lại không đổi gì, không đụng người đã xếp nhóm.
func TestConvertAccess(t *testing.T) {
	t.Parallel()
	o := newOldModel(t)
	at1, at2 := "@warehouse:"+kho(1).String(), "@warehouse:"+kho(2).String()
	owner := o.person("chu@elimaz.test", "owner@all", "warehouse"+at1)
	o.person("hai-vai@elimaz.test", "sale@all", "custom_ab12cd34@all")
	o.person("kho-1@elimaz.test", "warehouse"+at1, "custom_ab12cd34"+at1)
	mixed := o.person("hai-kho@elimaz.test", "warehouse"+at1, "sale"+at2)
	badID := o.person("kho-hong@elimaz.test", "warehouse@warehouse:w1")
	o.person("page@elimaz.test", "sale@page:p1")
	fresh := o.person("moi@elimaz.test")
	o.convert()

	want := map[string][]string{
		"hai-vai@elimaz.test": {"conversation.read all:", "customer.read all:", "order.create all:", "order.read all:", "promotion.manage all:"},
		// audit.read (toàn shop) gán theo kho chưa bao giờ có hiệu lực.
		"kho-1@elimaz.test":    {"catalog.read all:", "customer.read all:", "inventory.read warehouse:" + kho(1).String()},
		"hai-kho@elimaz.test":  {},
		"kho-hong@elimaz.test": {},
		"page@elimaz.test":     {"conversation.read page:p1", "order.read all:"},
		"moi@elimaz.test":      {},
	}
	for email, w := range want {
		got := []string{}
		for _, g := range o.actor(email).Grants {
			got = append(got, fmt.Sprintf("%s %s:%s", g.Permission, g.Scope.Type, g.Scope.ID))
		}
		slices.Sort(got)
		if !slices.Equal(got, w) {
			t.Errorf("%s: %v, mong %v", email, got, w)
		}
	}
	if u := o.actor("chu@elimaz.test"); !o.staff(owner).IsOwner || o.activeOwners(o.tenant) != 1 || !identity.Can(u, "identity.users.manage", nil) {
		t.Errorf("chủ sau khi chuyển: %+v", o.staff(owner))
	}
	if st := o.staff(fresh); st.HasOwn || st.RoleKey != "" {
		t.Errorf("người chưa từng được gán: %+v", st)
	}
	logged := o.log.String()
	if !strings.Contains(logged, mixed.String()) || !strings.Contains(logged, badID.String()) || strings.Contains(logged, owner.String()) ||
		strings.Contains(logged, "elimaz.test") {
		t.Errorf("log phải có mã đúng hai người cần xếp lại, không email:\n%s", logged)
	}
	for _, key := range []string{"sale", "warehouse", "custom_ab12cd34"} {
		if r := o.roleByKey(key); r.Status != "archived" {
			t.Errorf("%s: %s, mong archived", key, r.Status)
		}
	}
	if n := o.s.CountIn(t, o.tenant, "SELECT count(*) FROM identity.audit_logs WHERE action = 'identity.role.archive'"); n != 3 {
		t.Errorf("%d dòng audit lưu trữ vai trò, mong 3", n)
	}
	if n := o.s.CountIn(t, o.tenant, "SELECT count(*) FROM identity.user_role_grants"); n != 10 {
		t.Errorf("gán cũ còn %d dòng, mong giữ đủ 10 làm đường lui", n)
	}

	// Chủ xếp lại người khác phạm vi; bản sau chạy lại bước chuyển không đổi gì.
	if err := o.setAccess(o.actor("chu@elimaz.test"), mixed, "stock_staff", kho(1)); err != nil {
		t.Fatalf("xếp lại: %v", err)
	}
	before := o.snapshot()
	o.convert()
	if after := o.snapshot(); after != before {
		t.Errorf("chạy lại đổi dữ liệu:\n%s\n→\n%s", before, after)
	}
}
