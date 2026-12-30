package identity_test

import (
	"slices"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/migrations"
)

// Migration 0877: nhóm quản lý đã bị sửa vẫn nhận quyền xử lý sự cố; quyền riêng có fulfillment.correct thì giữ được việc đóng
// sự cố; nhóm và người khác không nhận gì; chạy lại không đổi.
func TestMigration0877_IncidentPermission(t *testing.T) {
	t.Parallel()
	const key = "fulfillment.incidents.work"
	s := testkit.OpenStaff(t)
	tenant := s.Tenant(t, "A")
	s.User(t, tenant, "sua-sai@elimaz.test", "active")
	s.User(t, tenant, "khac@elimaz.test", "active")
	body, err := migrations.FS.ReadFile("0877_incident_permission.sql")
	if err != nil {
		t.Fatal(err)
	}
	execAll(t, s, tenant,
		`INSERT INTO identity.staff_access (tenant_id, user_id, own_permissions) SELECT tenant_id, id, CASE email
			WHEN 'sua-sai@elimaz.test' THEN '{fulfillment.correct}'::text[] ELSE '{fulfillment.read}' END
			FROM identity.users WHERE tenant_id = current_setting('app.tenant_id')::uuid`,
		`INSERT INTO identity.roles (tenant_id, key, name, customized) SELECT current_setting('app.tenant_id')::uuid, k, k, true
			FROM unnest('{store_manager,director,cs}'::text[]) AS k ON CONFLICT (tenant_id, key) DO UPDATE SET customized = true`,
		`DELETE FROM identity.role_permissions WHERE permission = '`+key+`'`)
	for range 2 {
		if _, err = s.Owner.Pool.Exec(t.Context(), string(body)); err != nil {
			t.Fatalf("chạy 0877: %v", err)
		}
	}
	for _, c := range []struct {
		sql  string
		want []string
	}{
		{`SELECT r.key FROM identity.role_permissions AS p JOIN identity.roles AS r ON r.id = p.role_id
			WHERE p.permission = $1 AND r.key <> 'owner'`, []string{"director", "store_manager"}},
		{`SELECT u.email::text FROM identity.staff_access AS a JOIN identity.users AS u ON u.id = a.user_id,
			unnest(a.own_permissions) AS p WHERE p = $1`, []string{"sua-sai@elimaz.test"}},
	} {
		got := sortedTexts(t, s, tenant, c.sql, key)
		if !slices.Equal(got, c.want) {
			t.Errorf("có %v, muốn %v", got, c.want)
		}
	}
}

// sortedTexts chạy câu đọc một cột chữ trong tenant, trả các giá trị đã sắp.
func sortedTexts(t *testing.T, s *testkit.Staff, tenant uuid.UUID, sql, arg string) []string {
	t.Helper()
	var got []string
	s.Exec(t, tenant, func(tx pgx.Tx) error {
		rows, err := tx.Query(t.Context(), sql, arg)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		got, err = pgx.CollectRows(rows, pgx.RowTo[string])
		return err //nolint:wrapcheck // test
	})
	slices.Sort(got)
	return got
}
