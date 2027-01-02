package identity_test

import (
	"slices"
	"testing"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/migrations"
)

// Migration 0922: nhóm (kể cả đã sửa) và quyền riêng đang có order.cancel nhận order.duplicates.resolve đúng một lần, kể cả
// khi tệp chạy lại; nhóm và người không có order.cancel không nhận.
func TestMigration0922_DuplicateResolve(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	body, err := migrations.FS.ReadFile("0922_duplicate_resolve_permission.sql")
	if err != nil {
		t.Fatal(err)
	}
	tenant := s.Tenant(t, "A")
	s.User(t, tenant, "huy@elimaz.test", "active")
	s.User(t, tenant, "xem@elimaz.test", "active")
	s.Exec(t, tenant, func(tx pgx.Tx) error { return identity.EnsureDefaultRoles(t.Context(), tx, tenant) })
	execAll(t, s, tenant,
		`UPDATE identity.roles SET customized = true WHERE key IN ('sales', 'cs')`,
		`DELETE FROM identity.role_permissions WHERE permission = 'order.cancel'
			AND role_id IN (SELECT id FROM identity.roles WHERE key = 'cs')`,
		`DELETE FROM identity.role_permissions WHERE permission = 'order.duplicates.resolve'
			AND role_id IN (SELECT id FROM identity.roles WHERE key <> 'owner')`,
		`INSERT INTO identity.staff_access (tenant_id, user_id, own_permissions)
			SELECT tenant_id, id, CASE email WHEN 'huy@elimaz.test' THEN '{order.read,order.cancel}'::text[] ELSE '{order.read}' END
			FROM identity.users WHERE tenant_id = current_setting('app.tenant_id')::uuid`)
	twice := string(body) + string(body) // lần hai không được thêm gì
	if _, runErr := s.Owner.Pool.Exec(t.Context(), twice); runErr != nil {
		t.Fatalf("chạy 0922 hai lần: %v", runErr)
	}
	const withKey = `SELECT r.key FROM identity.role_permissions AS p JOIN identity.roles AS r ON r.id = p.role_id WHERE p.permission = $1`
	got, want := sortedTexts(t, s, tenant, withKey, "order.duplicates.resolve"), sortedTexts(t, s, tenant, withKey, "order.cancel")
	if !slices.Equal(got, want) || !slices.Contains(got, "sales") || slices.Contains(got, "cs") {
		t.Errorf("nhóm có order.duplicates.resolve = %v, muốn đúng các nhóm có order.cancel %v", got, want)
	}
	own := sortedStrings(t, s, tenant, `SELECT p FROM identity.staff_access, unnest(own_permissions) AS p`)
	if !slices.Equal(own, []string{"order.cancel", "order.duplicates.resolve", "order.read", "order.read"}) {
		t.Errorf("quyền riêng = %v", own)
	}
}
