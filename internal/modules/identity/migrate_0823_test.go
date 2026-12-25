package identity_test

import (
	"testing"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/migrations"
)

// Migration 0823 (CD-3): vai trò đang có fulfillment.settings.manage (kể cả tự định nghĩa) nhận hai khóa mẫu in; vai trò
// chỉ in phiếu thì không; chạy lại không đổi.
func TestMigration0823_GrantsPrintTemplates(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	body, err := migrations.FS.ReadFile("0823_identity_print_template_permissions.sql")
	if err != nil {
		t.Fatal(err)
	}
	a, b := s.Tenant(t, "A"), s.Tenant(t, "B")
	grant := func(tenant uuid.UUID, email, perm string) {
		s.Grant(t, tenant, s.User(t, tenant, email, "active"), []string{perm}, "all", "")
	}
	grant(a, "co-a@elimaz.test", "fulfillment.settings.manage")
	grant(a, "khong-a@elimaz.test", "fulfillment.print")
	grant(b, "co-b@elimaz.test", "fulfillment.settings.manage")
	for range 2 {
		if _, err := s.Owner.Pool.Exec(t.Context(), string(body)); err != nil {
			t.Fatal(err)
		}
	}
	for _, tenant := range []uuid.UUID{a, b} {
		got := s.CountIn(t, tenant, `SELECT count(*) FROM identity.role_permissions AS n
			JOIN identity.role_permissions AS o ON o.tenant_id = n.tenant_id AND o.role_id = n.role_id
			WHERE n.permission IN ('print.templates.read', 'print.templates.manage')
			  AND o.permission = 'fulfillment.settings.manage'`)
		all := s.CountIn(t, tenant, "SELECT count(*) FROM identity.role_permissions WHERE permission LIKE 'print.templates.%'")
		if got != 2 || all != 2 {
			t.Errorf("tenant %s: %d khóa mới đúng vai trò, %d khóa mới tất cả; mong 2, 2", tenant, got, all)
		}
	}
}
