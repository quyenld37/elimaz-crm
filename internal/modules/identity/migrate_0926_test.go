package identity_test

import (
	"slices"
	"testing"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/migrations"
)

// Migration 0926: nhóm đã bị sửa vẫn nhận khóa thương hiệu, giá sỉ đúng ô tích của Nhanh, một lần kể cả khi chạy lại.
func TestMigration_CatalogDetailPermissions(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	body, err := migrations.FS.ReadFile("0926_catalog_detail_permissions.sql")
	if err != nil {
		t.Fatal(err)
	}
	tenant := s.Tenant(t, "A")
	s.Exec(t, tenant, func(tx pgx.Tx) error { return identity.EnsureDefaultRoles(t.Context(), tx, tenant) })
	execAll(t, s, tenant,
		`UPDATE identity.roles SET customized = true WHERE key <> 'owner'`,
		`DELETE FROM identity.role_permissions WHERE permission IN ('catalog.brand.manage', 'catalog.wholesale.read')
			AND role_id IN (SELECT id FROM identity.roles WHERE key <> 'owner')`)
	if _, err := s.Owner.Pool.Exec(t.Context(), string(body)+string(body)); err != nil {
		t.Fatalf("chạy 0926 hai lần: %v", err)
	}
	for key, want := range map[string][]string{
		"catalog.brand.manage":   {"controller", "cs_lead", "owner"},
		"catalog.wholesale.read": {"accounting", "cs_lead", "director", "owner", "reconciler", "stock_staff", "store_manager"},
		"catalog.log.read":       {"owner"},
	} {
		got := sortedTexts(t, s, tenant, `SELECT r.key FROM identity.role_permissions AS p
			JOIN identity.roles AS r ON r.id = p.role_id WHERE p.permission = $1`, key)
		if !slices.Equal(got, want) {
			t.Errorf("nhóm có %s = %v, muốn %v", key, got, want)
		}
	}
}
