package identity_test

import (
	"slices"
	"testing"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/migrations"
)

// Migration 0870: ai có khóa chính nhận đúng các khóa kèm mới, một lần kể cả khi tệp chạy lại: quyền riêng, nhóm đã sửa,
// vai trò tự định nghĩa. Không có khóa chính thì không nhận gì.
func TestMigration0870_UnlockedScreens(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	body, err := migrations.FS.ReadFile("0870_unlocked_screens_permissions.sql")
	if err != nil {
		t.Fatal(err)
	}
	tenant := s.Tenant(t, "A")
	reader, editor, none := s.User(t, tenant, "xem@elimaz.test", "active"), s.User(t, tenant, "sua@elimaz.test", "active"), s.User(t, tenant, "khac@elimaz.test", "active")
	s.Exec(t, tenant, func(tx pgx.Tx) error {
		if err := identity.EnsureDefaultRoles(t.Context(), tx, tenant); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err := tx.Exec(t.Context(), `INSERT INTO identity.staff_access (tenant_id, user_id, own_permissions)
			VALUES ($1, $2, '{order.read}'), ($1, $3, '{order.update,cash.payments.record}'), ($1, $4, '{catalog.read}')`,
			tenant, reader, editor, none)
		return err //nolint:wrapcheck // test
	})
	execAll(t, s, tenant,
		`INSERT INTO identity.roles (tenant_id, key, name) VALUES (current_setting('app.tenant_id')::uuid, 'custom_ab12cd34', 'Tự đặt')`,
		`UPDATE identity.roles SET customized = true WHERE key = 'cs'`,
		`DELETE FROM identity.role_permissions WHERE role_id IN (SELECT id FROM identity.roles WHERE key IN ('cs', 'vendor'))`,
		`INSERT INTO identity.role_permissions (tenant_id, role_id, permission) SELECT tenant_id, id, 'order.update'
			FROM identity.roles WHERE key = 'cs'`,
		`INSERT INTO identity.role_permissions (tenant_id, role_id, permission) SELECT tenant_id, id, 'promotion.manage'
			FROM identity.roles WHERE key = 'custom_ab12cd34'`)
	for range 2 {
		if _, err := s.Owner.Pool.Exec(t.Context(), string(body)); err != nil {
			t.Fatal(err)
		}
	}
	list := func(sql, key string) []string {
		var out []string
		s.Exec(t, tenant, func(tx pgx.Tx) error {
			rows, err := tx.Query(t.Context(), sql, key)
			if err != nil {
				return err //nolint:wrapcheck // test
			}
			out, err = pgx.CollectRows(rows, pgx.RowTo[string])
			return err //nolint:wrapcheck // test
		})
		slices.Sort(out)
		return out
	}
	const own = `SELECT unnest(a.own_permissions) FROM identity.staff_access AS a JOIN identity.users AS u ON u.id = a.user_id WHERE u.email = $1`
	const role = `SELECT p.permission FROM identity.role_permissions AS p JOIN identity.roles AS r ON r.id = p.role_id WHERE r.key = $1`
	edit := []string{"cash.payments.record", "fulfillment.callbacks.work", "order.requests.manage", "order.update"}
	for _, c := range []struct {
		sql, key string
		want     []string
	}{
		{own, "xem@elimaz.test", []string{"order.read", "order.requests.read"}},
		{own, "sua@elimaz.test", edit},
		{own, "khac@elimaz.test", []string{"catalog.read"}},
		{role, "cs", edit},
		{role, "vendor", nil},
		{role, "custom_ab12cd34", []string{"promotion.birthday.manage", "promotion.flash.manage", "promotion.flash.read", "promotion.manage"}},
	} {
		if got := list(c.sql, c.key); !slices.Equal(got, c.want) {
			t.Errorf("%s có %v, muốn %v", c.key, got, c.want)
		}
	}
}
