package identity_test

import (
	"slices"
	"testing"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/migrations"
)

// Migration 0877: ai có promotion.manage (dòng Cài đặt Coupon, cùng nhóm tích sẵn với Cài đặt tích điểm) nhận thêm
// promotion.loyalty.manage, một lần kể cả khi tệp chạy lại: nhóm đã sửa và quyền riêng. Không có khóa chính thì không nhận.
func TestMigration0877_Loyalty(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	body, err := migrations.FS.ReadFile("0877_loyalty_permissions.sql")
	if err != nil {
		t.Fatal(err)
	}
	tenant := s.Tenant(t, "A")
	for _, email := range []string{"co@elimaz.test", "khong@elimaz.test"} {
		s.User(t, tenant, email, "active")
	}
	s.Exec(t, tenant, func(tx pgx.Tx) error { return identity.EnsureDefaultRoles(t.Context(), tx, tenant) })
	execAll(t, s, tenant,
		`INSERT INTO identity.staff_access (tenant_id, user_id, own_permissions) SELECT tenant_id, id, CASE email
			WHEN 'co@elimaz.test' THEN '{promotion.manage}'::text[] ELSE '{promotion.read}' END
			FROM identity.users WHERE tenant_id = current_setting('app.tenant_id')::uuid`,
		`UPDATE identity.roles SET customized = true WHERE key IN ('cs_lead', 'controller')`,
		`DELETE FROM identity.role_permissions WHERE permission = 'promotion.loyalty.manage'`,
		`DELETE FROM identity.role_permissions WHERE permission = 'promotion.manage'
			AND role_id IN (SELECT id FROM identity.roles WHERE key = 'controller')`)
	for range 2 {
		if _, err := s.Owner.Pool.Exec(t.Context(), string(body)); err != nil {
			t.Fatal(err)
		}
	}
	list := func(sql string) []string {
		var out []string
		s.Exec(t, tenant, func(tx pgx.Tx) error {
			rows, err := tx.Query(t.Context(), sql)
			if err != nil {
				return err //nolint:wrapcheck // test
			}
			out, err = pgx.CollectRows(rows, pgx.RowTo[string])
			return err //nolint:wrapcheck // test
		})
		slices.Sort(out)
		return out
	}
	roles := list(`SELECT r.key FROM identity.role_permissions AS p JOIN identity.roles AS r ON r.id = p.role_id
		WHERE p.permission = 'promotion.loyalty.manage'`)
	if want := []string{"cs_lead", "owner"}; !slices.Equal(roles, want) {
		t.Errorf("nhóm có khóa = %v, muốn %v", roles, want)
	}
	own := list(`SELECT u.email FROM identity.staff_access AS a JOIN identity.users AS u ON u.id = a.user_id
		WHERE 'promotion.loyalty.manage' = ANY (a.own_permissions)`)
	if want := []string{"co@elimaz.test"}; !slices.Equal(own, want) {
		t.Errorf("quyền riêng có khóa = %v, muốn %v", own, want)
	}
}
