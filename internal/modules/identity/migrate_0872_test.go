package identity_test

import (
	"slices"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/migrations"
)

// Migration 0872, phần quyền: ai trả lời Hộp chat nhận xem và làm việc chăm sóc, ai cài đặt Hộp chat nhận sửa kịch bản; quyền
// riêng và nhóm; chạy lại không đổi, người khác không nhận gì.
func TestMigration0872_CarePermissions(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	file, err := migrations.FS.ReadFile("0872_customer_care.sql")
	if err != nil {
		t.Fatal(err)
	}
	_, body, ok := strings.Cut(string(file), "-- +goose StatementBegin")
	if !ok {
		t.Fatal("0872 không có khối cấp quyền")
	}
	tenant := s.Tenant(t, "A")
	for _, email := range []string{"tra-loi@elimaz.test", "cai-dat@elimaz.test", "khac@elimaz.test"} {
		s.User(t, tenant, email, "active")
	}
	execAll(t, s, tenant,
		`INSERT INTO identity.staff_access (tenant_id, user_id, own_permissions) SELECT tenant_id, id, CASE email
			WHEN 'tra-loi@elimaz.test' THEN '{conversation.reply}'::text[]
			WHEN 'cai-dat@elimaz.test' THEN '{conversation.settings}'
			ELSE '{conversation.read}' END
			FROM identity.users WHERE tenant_id = current_setting('app.tenant_id')::uuid`,
		`INSERT INTO identity.roles (tenant_id, key, name) VALUES (current_setting('app.tenant_id')::uuid, 'custom_ab12cd34', 'Tự đặt')`,
		`INSERT INTO identity.role_permissions (tenant_id, role_id, permission) SELECT tenant_id, id, 'conversation.reply'
			FROM identity.roles WHERE key = 'custom_ab12cd34'`)
	for range 2 {
		if _, err := s.Owner.Pool.Exec(t.Context(), body); err != nil {
			t.Fatal(err)
		}
	}
	const own = `SELECT unnest(a.own_permissions) FROM identity.staff_access AS a JOIN identity.users AS u ON u.id = a.user_id WHERE u.email = $1`
	const role = `SELECT p.permission FROM identity.role_permissions AS p JOIN identity.roles AS r ON r.id = p.role_id WHERE r.key = $1`
	work := []string{"conversation.reply", "customer.care.read", "customer.care.work"}
	for _, c := range []struct {
		sql, key string
		want     []string
	}{
		{own, "tra-loi@elimaz.test", work},
		{own, "cai-dat@elimaz.test", []string{"conversation.settings", "customer.care.manage", "customer.care.read"}},
		{own, "khac@elimaz.test", []string{"conversation.read"}},
		{role, "custom_ab12cd34", work},
	} {
		var got []string
		s.Exec(t, tenant, func(tx pgx.Tx) error {
			rows, err := tx.Query(t.Context(), c.sql, c.key)
			if err != nil {
				return err //nolint:wrapcheck // test
			}
			got, err = pgx.CollectRows(rows, pgx.RowTo[string])
			return err //nolint:wrapcheck // test
		})
		slices.Sort(got)
		if !slices.Equal(got, c.want) {
			t.Errorf("%s có %v, muốn %v", c.key, got, c.want)
		}
	}
}
