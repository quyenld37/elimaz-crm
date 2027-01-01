package identity_test

import (
	"slices"
	"testing"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/migrations"
)

// Migration 0850 (PQ-6): người có quyền riêng nhận customer.phone.read đúng một lần, kể cả khi tệp chạy lại; người đang
// không có quyền nào, người theo nhóm thì không; nhóm Chủ có, 14 nhóm còn lại không; vai trò tự định nghĩa có.
func TestMigration0850_KeepsPhones(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	body, err := migrations.FS.ReadFile("0850_phone_permission.sql")
	if err != nil {
		t.Fatal(err)
	}
	tenant := s.Tenant(t, "A")
	own := s.User(t, tenant, "rieng@elimaz.test", "active")
	s.Grant(t, tenant, own, []string{"order.read"}, "all", "")
	none, group := s.User(t, tenant, "trong@elimaz.test", "active"), s.User(t, tenant, "nhom@elimaz.test", "active")
	s.Exec(t, tenant, func(tx pgx.Tx) error {
		if err := identity.EnsureDefaultRoles(t.Context(), tx, tenant); err != nil {
			return err //nolint:wrapcheck // test
		}
		// Nhóm mẫu như lúc 0850 ra đời: chưa nhóm nào có sẵn khóa.
		_, err := tx.Exec(t.Context(), `DELETE FROM identity.role_permissions WHERE permission = 'customer.phone.read'
			AND role_id IN (SELECT id FROM identity.roles WHERE key <> 'owner')`)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err = tx.Exec(t.Context(), `INSERT INTO identity.staff_access (tenant_id, user_id, own_permissions)
			VALUES ($1, $2, '{}'), ($1, $3, NULL)`, tenant, none, group)
		if err == nil {
			_, err = tx.Exec(t.Context(), `INSERT INTO identity.roles (tenant_id, key, name) VALUES ($1, 'custom_ab12cd34', 'Tự đặt')`, tenant)
		}
		return err //nolint:wrapcheck // test
	})
	for range 2 {
		if _, err := s.Owner.Pool.Exec(t.Context(), string(body)); err != nil {
			t.Fatal(err)
		}
	}
	for email, want := range map[string]int{"rieng@elimaz.test": 1, "trong@elimaz.test": 0, "nhom@elimaz.test": 0} {
		if n := s.CountIn(t, tenant, `SELECT count(*) FROM identity.staff_access AS a JOIN identity.users AS u ON u.id = a.user_id,
			unnest(a.own_permissions) AS p WHERE u.email = $1 AND p = 'customer.phone.read'`, email); n != want {
			t.Errorf("%s có khóa %d lần, muốn %d", email, n, want)
		}
	}
	var roles []string
	s.Exec(t, tenant, func(tx pgx.Tx) error {
		rows, err := tx.Query(t.Context(), `SELECT r.key FROM identity.role_permissions AS p JOIN identity.roles AS r ON r.id = p.role_id
			WHERE p.permission = 'customer.phone.read' ORDER BY r.key`)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		roles, err = pgx.CollectRows(rows, pgx.RowTo[string])
		return err //nolint:wrapcheck // test
	})
	if !slices.Equal(roles, []string{"custom_ab12cd34", "owner"}) {
		t.Errorf("vai trò có khóa: %v, muốn chỉ Chủ và vai trò tự định nghĩa", roles)
	}
}
