package identity_test

import (
	"testing"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/migrations"
)

// Migration 0817 (CD-1): vai trò đang có fulfillment.settings.manage (kể cả tự định nghĩa) nhận shop.settings.manage;
// vai trò không có thì không; chạy lại không đổi.
func TestMigration0817_GrantsShopSettings(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	body, err := migrations.FS.ReadFile("0817_identity_shop_settings_permission.sql")
	if err != nil {
		t.Fatal(err)
	}
	a, b := s.Tenant(t, "A"), s.Tenant(t, "B")
	grant := func(tenant uuid.UUID, email, perm string) {
		s.Grant(t, tenant, s.User(t, tenant, email, "active"), []string{perm}, "all", "")
	}
	grant(a, "co-a@elimaz.test", "fulfillment.settings.manage")
	grant(a, "khong-a@elimaz.test", "order.read")
	grant(b, "co-b@elimaz.test", "fulfillment.settings.manage")
	for range 2 {
		if _, err := s.Owner.Pool.Exec(t.Context(), string(body)); err != nil {
			t.Fatal(err)
		}
	}
	for _, tenant := range []uuid.UUID{a, b} {
		got := s.CountIn(t, tenant, `SELECT count(*) FROM identity.role_permissions AS n
			JOIN identity.role_permissions AS o ON o.tenant_id = n.tenant_id AND o.role_id = n.role_id
			WHERE n.permission = 'shop.settings.manage' AND o.permission = 'fulfillment.settings.manage'`)
		all := s.CountIn(t, tenant, "SELECT count(*) FROM identity.role_permissions WHERE permission = 'shop.settings.manage'")
		if got != 1 || all != 1 {
			t.Errorf("tenant %s: %d vai trò có cả hai khóa, %d vai trò có khóa mới; mong 1, 1", tenant, got, all)
		}
	}
}
