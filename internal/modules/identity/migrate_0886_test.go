package identity_test

import (
	"slices"
	"testing"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/migrations"
)

// Migration 0886: bốn nhóm quầy đã bị sửa vẫn nhận ba khóa bán tại quầy, một lần kể cả khi tệp chạy lại; nhóm khác và
// quyền riêng không nhận gì.
func TestMigration0886_PosPermissions(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	body, err := migrations.FS.ReadFile("0886_pos_permissions.sql")
	if err != nil {
		t.Fatal(err)
	}
	tenant := s.Tenant(t, "A")
	s.User(t, tenant, "rieng@elimaz.test", "active")
	s.Exec(t, tenant, func(tx pgx.Tx) error { return identity.EnsureDefaultRoles(t.Context(), tx, tenant) })
	execAll(t, s, tenant,
		`UPDATE identity.roles SET customized = true WHERE key IN ('cashier', 'store_manager', 'cs_lead', 'director', 'cs')`,
		`DELETE FROM identity.role_permissions WHERE permission LIKE 'pos.%'
			AND role_id IN (SELECT id FROM identity.roles WHERE key <> 'owner')`,
		`INSERT INTO identity.staff_access (tenant_id, user_id, own_permissions) SELECT tenant_id, id, '{order.create}'
			FROM identity.users WHERE tenant_id = current_setting('app.tenant_id')::uuid`)
	twice := string(body) + string(body) // lần hai không được thêm gì
	if _, runErr := s.Owner.Pool.Exec(t.Context(), twice); runErr != nil {
		t.Fatalf("chạy 0886 hai lần: %v", runErr)
	}
	for _, key := range []string{"pos.sell", "pos.return", "pos.shift"} {
		got := sortedTexts(t, s, tenant, `SELECT r.key FROM identity.role_permissions AS p
			JOIN identity.roles AS r ON r.id = p.role_id WHERE p.permission = $1`, key)
		if want := []string{"cashier", "cs_lead", "director", "owner", "store_manager"}; !slices.Equal(got, want) {
			t.Errorf("nhóm có %s = %v, muốn %v", key, got, want)
		}
	}
	if own := sortedStrings(t, s, tenant, `SELECT p FROM identity.staff_access, unnest(own_permissions) AS p`); !slices.Equal(own, []string{"order.create"}) {
		t.Errorf("quyền riêng đổi: %v", own)
	}
}
