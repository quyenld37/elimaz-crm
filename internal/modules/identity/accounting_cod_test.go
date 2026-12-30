package identity_test

import (
	"slices"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/testkit"
)

// accountingCod là ba khóa DS-3 cấp cho nhóm Kế toán (chủ shop 30/12/2026): nhập, chốt bảng kê COD và tải tệp lên.
func accountingCod() []identity.Permission {
	return []identity.Permission{"cash.statements.import", "cash.statements.confirm", "files.upload"}
}

func defaultPerms(t *testing.T, key string) []identity.Permission {
	t.Helper()
	i := slices.IndexFunc(identity.DefaultRoles, func(r identity.RoleDef) bool { return r.Key == key })
	if i < 0 {
		t.Fatalf("không có nhóm %s", key)
	}
	return identity.DefaultRoles[i].Permissions
}

// DS-3: Kế toán mặc định có ba khóa đối soát và vẫn xem được tiền COD, ghi hoàn tiền; không có điều chỉnh sổ
// (cash.adjust) hay đóng khoản hoàn (cash.refunds.waive): hai khóa đó vẫn chỉ chủ shop. Đúng một dòng của bảng tích
// ("Đối soát đơn tự vận chuyển") mang ba khóa; bỏ tích dòng đó thì mất cả ba mà vẫn xem được tiền COD. Không nhóm nào
// khác (kể cả Đối soát viên, và ba nhóm Nhanh tích sẵn dòng này) nhận nhập hay chốt.
func TestAccounting_NoAdjust(t *testing.T) {
	t.Parallel()
	got := defaultPerms(t, "accounting")
	for _, p := range append(accountingCod(), "cash.cod.read", "cash.refunds.record") {
		if !slices.Contains(got, p) {
			t.Errorf("Kế toán thiếu %s", p)
		}
	}
	only := identity.OwnerOnly()
	for _, p := range []identity.Permission{"cash.adjust", "cash.refunds.waive"} {
		if slices.Contains(got, p) {
			t.Errorf("Kế toán không được có %s", p)
		}
		if _, ok := only[p]; !ok {
			t.Errorf("%s phải còn ở ownerOnly", p)
		}
	}
	const row = "don-hang/quan-ly-don-hang/doi-soat-don-tu-van-chuyen"
	ticked := identity.TickedRows(got)
	if !slices.Contains(ticked, row) {
		t.Fatalf("Kế toán chưa được tích dòng %s: %v", row, ticked)
	}
	left := identity.PermissionsOf(slices.DeleteFunc(ticked, func(id string) bool { return id == row }))
	for _, p := range accountingCod()[:2] {
		if slices.Contains(left, p) {
			t.Errorf("bỏ tích dòng đối soát mà còn %s", p)
		}
	}
	if !slices.Contains(left, "cash.cod.read") {
		t.Error("bỏ tích dòng đối soát vẫn phải xem được tiền COD")
	}
	for _, r := range identity.DefaultRoles {
		if r.Key == "owner" || r.Key == "accounting" {
			continue
		}
		for _, p := range accountingCod()[:2] {
			if slices.Contains(r.Permissions, p) {
				t.Errorf("nhóm %s không được có %s", r.Key, p)
			}
		}
	}
}

// DS-3 không mở hai dòng còn lại của plan: khóa chính cash.cod.read đã thuộc dòng "Xem tiền thu hộ và khoản phải hoàn"
// (mỗi khóa đúng một dòng, TestFunctions_KeysUnique), nên hai dòng này vẫn khóa.
func TestFunctions_CodRows(t *testing.T) {
	t.Parallel()
	want := map[string]identity.FunctionState{
		"Đối soát đơn tự vận chuyển":            identity.FunctionReady,
		"Xem tiền thu hộ và khoản phải hoàn":    identity.FunctionReady,
		"Chênh lệch đối soát COD":               identity.FunctionLocked,
		"Báo cáo đơn đối soát chưa chuyển tiền": identity.FunctionLocked,
	}
	seen := 0
	for _, r := range leafRows() {
		if s, ok := want[r.Name]; ok {
			seen++
			if r.State != s {
				t.Errorf("%s: trạng thái %s, mong %s", r.Name, r.State, s)
			}
		}
	}
	if seen != len(want) {
		t.Errorf("thấy %d dòng, mong %d", seen, len(want))
	}
}

// Shop có trước DS-3 (xóa ba khóa như database cũ): nhóm Kế toán chưa sửa nhận đủ ba khóa khi đồng bộ; nhóm đã sửa tay
// thì đồng bộ không thêm (phần đó là việc của migration 0880, TestMigration_CustomizedAccountingRole).
func TestSyncDefaultRoles_AccountingCod(t *testing.T) {
	t.Parallel()
	for _, customized := range []bool{false, true} {
		s, a := rolesTenant(t)
		qs := []string{`DELETE FROM identity.role_permissions WHERE permission IN
			('cash.statements.import', 'cash.statements.confirm', 'files.upload')
			AND role_id = (SELECT id FROM identity.roles WHERE key = 'accounting')`}
		if customized {
			qs = append(qs, "UPDATE identity.roles SET customized = true WHERE key = 'accounting'")
		}
		execAll(t, s, a, qs...)
		if _, err := identity.SyncDefaultRoles(t.Context(), s.Owner); err != nil {
			t.Fatal(err)
		}
		got := rolesByKey(t, s, a)["accounting"].Permissions
		for _, p := range accountingCod() {
			if slices.Contains(got, p) == customized {
				t.Errorf("đã sửa tay %v: có %s = %v", customized, p, !customized)
			}
		}
	}
}

// Migration 0880 trên dữ liệu cũ, hai shop. Shop A: nhóm Kế toán đã sửa tay (chỉ còn order.read) nhận đủ ba khóa, giữ
// quyền cũ và cờ đã sửa; nhóm khác (Chăm sóc khách hàng) không nhận gì. Shop B: nhóm Kế toán đã có sẵn files.upload →
// không lỗi trùng, đủ ba khóa. Không nhóm nào nhận cash.adjust.
func TestMigration_CustomizedAccountingRole(t *testing.T) {
	t.Parallel()
	_, ownerURL, _ := testkit.CreateDatabase(t)
	testkit.MigrateBefore(t, ownerURL, "0880")
	owner := testkit.OpenDB(t, ownerURL)
	var tenants [2]uuid.UUID
	for i, name := range []string{"A", "B"} {
		if err := owner.Pool.QueryRow(t.Context(), "INSERT INTO platform.tenants (name) VALUES ($1) RETURNING id", name).
			Scan(&tenants[i]); err != nil {
			t.Fatal(err)
		}
	}
	seed := func(tenant uuid.UUID, key string, customized bool, perms ...string) {
		testkit.InTenant(t, owner, tenant, func(tx pgx.Tx) error {
			var role uuid.UUID
			if err := tx.QueryRow(t.Context(), `INSERT INTO identity.roles (tenant_id, key, name, customized)
				VALUES ($1, $2, $2, $3) RETURNING id`, tenant, key, customized).Scan(&role); err != nil {
				return err //nolint:wrapcheck // test
			}
			for _, p := range perms {
				if _, err := tx.Exec(t.Context(), `INSERT INTO identity.role_permissions (tenant_id, role_id, permission)
					VALUES ($1, $2, $3)`, tenant, role, p); err != nil {
					return err //nolint:wrapcheck // test
				}
			}
			return nil
		})
	}
	seed(tenants[0], "accounting", true, "order.read")
	seed(tenants[0], "cs", true, "order.read")
	seed(tenants[1], "accounting", false, "files.upload", "cash.cod.read")
	if _, err := db.Migrate(t.Context(), ownerURL); err != nil {
		t.Fatalf("migrate 0880: %v", err)
	}
	perms := func(tenant uuid.UUID, key string) (out []string, customized bool) {
		testkit.InTenant(t, owner, tenant, func(tx pgx.Tx) error {
			return tx.QueryRow(t.Context(), `SELECT r.customized, coalesce(array_agg(p.permission ORDER BY p.permission)
				FILTER (WHERE p.permission IS NOT NULL), '{}')
				FROM identity.roles r LEFT JOIN identity.role_permissions p ON p.tenant_id = r.tenant_id AND p.role_id = r.id
				WHERE r.key = $1 GROUP BY r.id`, key).Scan(&customized, &out)
		})
		return out, customized
	}
	if got, customized := perms(tenants[0], "accounting"); !customized ||
		!slices.Equal(got, []string{"cash.statements.confirm", "cash.statements.import", "files.upload", "order.read"}) {
		t.Errorf("shop A, Kế toán đã sửa tay: %v (đã sửa %v)", got, customized)
	}
	if got, _ := perms(tenants[0], "cs"); !slices.Equal(got, []string{"order.read"}) {
		t.Errorf("shop A, nhóm khác không được nhận gì: %v", got)
	}
	if got, _ := perms(tenants[1], "accounting"); !slices.Equal(got,
		[]string{"cash.cod.read", "cash.statements.confirm", "cash.statements.import", "files.upload"}) {
		t.Errorf("shop B, Kế toán: %v", got)
	}
}
