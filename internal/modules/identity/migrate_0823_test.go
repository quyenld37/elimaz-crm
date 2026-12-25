package identity_test

import "testing"

// Migration 0823 (CD-3): vai trò đang có fulfillment.settings.manage (kể cả tự định nghĩa) nhận hai khóa mẫu in; vai trò
// chỉ in phiếu thì không; chạy lại không đổi.
func TestMigration0823_GrantsPrintTemplates(t *testing.T) {
	t.Parallel()
	checkGrantsFromFulfillmentSettings(t, "0823_identity_print_template_permissions.sql", "fulfillment.print",
		"print.templates.read", "print.templates.manage")
}
