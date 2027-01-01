package identity_test

import (
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/testkit"
)

// ADR-50: Chủ, 14 nhóm của Nhanh theo thứ tự cột, Nhân viên vận chuyển. Chủ đủ mọi quyền; quyền của 14 nhóm là quyền của
// các dòng tích sẵn (nên không nhóm nào có khóa chỉ chủ có hay quản trị nhân viên); vận chuyển chưa có dòng nào.
func TestDefaultRoles_Content(t *testing.T) {
	t.Parallel()
	names := []string{
		"Chủ", "Nhập liệu", "Kiểm soát viên", "Đối soát viên", "Kế toán", "Cửa hàng trưởng", "Nhân viên thu ngân",
		"Trưởng nhóm CSKH", "Chăm sóc khách hàng", "Nhân viên thu mua", "Nhân viên bán hàng", "Thủ kho", "Nhân viên kho",
		"Giám đốc", "Nhà cung cấp", "Nhân viên vận chuyển",
	}
	keys := slices.Concat([]string{"owner"}, nhanhRoles(), []string{"shipper"})
	if len(identity.DefaultRoles) != len(keys) {
		t.Fatalf("mong %d nhóm, có %d", len(keys), len(identity.DefaultRoles))
	}
	ownerOnly := identity.OwnerOnly()
	for i, r := range identity.DefaultRoles {
		if r.Key != keys[i] || r.Name != names[i] || identity.HasColumn(r.Key) != slices.Contains(nhanhRoles(), r.Key) {
			t.Errorf("nhóm %d: %s %q (có cột %v), mong %s %q", i, r.Key, r.Name, identity.HasColumn(r.Key), keys[i], names[i])
		}
		if r.Key == "owner" {
			if len(r.Permissions) != len(identity.Permissions) {
				t.Errorf("Chủ có %d quyền, mong %d", len(r.Permissions), len(identity.Permissions))
			}
			continue
		}
		if want := identity.PermissionsOf(tickedFor(r.Key)); !slices.Equal(r.Permissions, want) {
			t.Errorf("quyền của %s = %v, mong %v", r.Key, r.Permissions, want)
		}
		for _, p := range r.Permissions {
			if _, only := ownerOnly[p]; only || !identity.IsKnown(p) || strings.HasPrefix(string(p), "identity.") {
				t.Errorf("%s không được có %s", r.Key, p)
			}
		}
	}
}

// tickedFor: mã các dòng tích sẵn cho nhóm key.
func tickedFor(key string) []string {
	var ids []string
	for _, f := range leafRows() {
		if slices.Contains(f.DefaultFor, key) {
			ids = append(ids, f.ID)
		}
	}
	return ids
}

// TD-1: cài đặt tích điểm đi cùng nhóm với cài đặt coupon; tặng, trừ điểm tay mặc định chỉ Chủ, cấp thêm ở màn Phân quyền.
func TestDefaultRoles_Loyalty(t *testing.T) {
	t.Parallel()
	for p, want := range map[identity.Permission][]string{
		"promotion.loyalty.manage": {"controller", "cs_lead", "director", "owner", "store_manager"},
		"customer.points.adjust":   {"owner"},
		// Hóa đơn điện tử: Kế toán, Giám đốc làm trọn; Cửa hàng trưởng xem (chủ shop 01/01/2027).
		"invoice.settings.manage": {"accounting", "director", "owner"},
		"invoice.product.manage":  {"accounting", "director", "owner"},
		"invoice.read":            {"accounting", "director", "owner", "store_manager"},
		"invoice.draft.create":    {"accounting", "director", "owner"},
		"invoice.draft.delete":    {"accounting", "director", "owner"},
		"invoice.issue":           {"accounting", "director", "owner"},
		// Thanh toán trực tuyến (TT-3): mặc định chỉ Chủ.
		"payment.settings.manage": {"owner"},
	} {
		if got := rolesWith(p); !slices.Equal(got, want) {
			t.Errorf("nhóm có %s = %v, mong %v", p, got, want)
		}
	}
}

// SP-2: đúng ba nhóm và Chủ xem được giá nhập, giá vốn; nhóm nào xem được nhật ký thao tác thì cũng xem được giá, vì nhật
// ký sửa sản phẩm lưu cả giá nhập cũ và mới.
func TestDefaultRoles_CostRead(t *testing.T) {
	t.Parallel()
	const cost = identity.Permission("catalog.cost.read")
	if got := rolesWith(cost); !slices.Equal(got, []string{"director", "owner", "purchaser", "stock_keeper"}) {
		t.Errorf("nhóm có %s = %v", cost, got)
	}
	for _, r := range identity.DefaultRoles {
		if slices.Contains(r.Permissions, "audit.read") && !slices.Contains(r.Permissions, cost) {
			t.Errorf("%s có audit.read mà thiếu %s", r.Key, cost)
		}
	}
}

// KHO-1: lưu phiếu nhập, xuất là soạn rồi ghi sổ, nên Thủ kho cần cả hai quyền.
func TestDefaultRoles_WarehousePosts(t *testing.T) {
	t.Parallel()
	for _, p := range []identity.Permission{"inventory.documents.create", "inventory.documents.post"} {
		if !slices.Contains(rolesWith(p), "stock_keeper") {
			t.Errorf("Thủ kho thiếu %s", p)
		}
	}
}

// rolesTenant: database thử có một tenant đã chạy EnsureDefaultRoles một lần.
func rolesTenant(t *testing.T) (*testkit.Staff, uuid.UUID) {
	t.Helper()
	s := testkit.OpenStaff(t)
	a := s.Tenant(t, "A")
	ensureRoles(t, s, a)
	return s, a
}

func ensureRoles(t *testing.T, s *testkit.Staff, a uuid.UUID) {
	t.Helper()
	s.Exec(t, a, func(tx pgx.Tx) error { return identity.EnsureDefaultRoles(t.Context(), tx, a) })
}

func listRoles(t *testing.T, s *testkit.Staff, a uuid.UUID) []identity.RoleRow {
	t.Helper()
	var rows []identity.RoleRow
	s.Exec(t, a, func(tx pgx.Tx) error {
		var err error
		rows, err = identity.ListRoles(t.Context(), tx)
		return err //nolint:wrapcheck // test
	})
	return rows
}

func countRoleRows(t *testing.T, s *testkit.Staff, a uuid.UUID) (roles, perms int) {
	t.Helper()
	for _, r := range listRoles(t, s, a) {
		roles++
		perms += len(r.Permissions)
	}
	return roles, perms
}

// EnsureDefaultRoles chạy hai lần không đổi gì (số dòng roles, role_permissions giữ nguyên).
func TestEnsureDefaultRoles_Idempotent(t *testing.T) {
	t.Parallel()
	s, a := rolesTenant(t)
	r1, p1 := countRoleRows(t, s, a)
	wantPerms := 0
	for _, d := range identity.DefaultRoles {
		wantPerms += len(d.Permissions)
	}
	if r1 != len(identity.DefaultRoles) || p1 != wantPerms {
		t.Fatalf("lần 1: %d vai trò, %d quyền; mong %d, %d", r1, p1, len(identity.DefaultRoles), wantPerms)
	}
	ensureRoles(t, s, a)
	if r2, p2 := countRoleRows(t, s, a); r2 != r1 || p2 != p1 {
		t.Fatalf("lần 2 đổi số dòng: %d/%d → %d/%d", r1, p1, r2, p2)
	}
	for _, r := range listRoles(t, s, a) {
		if r.Status != "active" || r.Customized {
			t.Errorf("vai trò %s: trạng thái %s, customized %v", r.Key, r.Status, r.Customized)
		}
	}
}

// Chủ shop đã sửa nhóm Nhân viên bán hàng (bỏ catalog.read) và owner (bỏ audit.read): nhóm đã sửa giữ nguyên, owner được thêm lại.
func TestEnsureDefaultRoles_CustomizedKept(t *testing.T) {
	t.Parallel()
	s, a := rolesTenant(t)
	s.Exec(t, a, func(tx pgx.Tx) error {
		for _, q := range []string{
			"UPDATE identity.roles SET customized = true WHERE key IN ('sales', 'owner')",
			"DELETE FROM identity.role_permissions WHERE permission = 'catalog.read' AND role_id = (SELECT id FROM identity.roles WHERE key = 'sales')",
			"DELETE FROM identity.role_permissions WHERE permission = 'audit.read' AND role_id = (SELECT id FROM identity.roles WHERE key = 'owner')",
		} {
			if _, err := tx.Exec(t.Context(), q); err != nil {
				return err //nolint:wrapcheck // test
			}
		}
		return nil
	})
	ensureRoles(t, s, a)
	rows := listRoles(t, s, a)
	idx := slices.IndexFunc(rows, func(r identity.RoleRow) bool { return r.Key == "sales" })
	if idx < 0 || slices.Contains(rows[idx].Permissions, "catalog.read") || !rows[idx].Customized {
		t.Errorf("sales đã sửa bị thêm lại quyền: %+v", rows)
	}
	idx = slices.IndexFunc(rows, func(r identity.RoleRow) bool { return r.Key == "owner" })
	if idx < 0 || len(rows[idx].Permissions) != len(identity.Permissions) {
		t.Errorf("owner phải đủ %d quyền: %+v", len(identity.Permissions), rows)
	}
}

// Bước đồng bộ sau migrate (Task 315): shop chưa có vai trò nhận đủ vai trò mẫu; quyền mới của bảng quyền (giả lập
// bằng cách xóa dòng role_permissions như database có trước khi quyền đó được thêm vào mã) vào vai trò mẫu chưa sửa;
// vai trò mẫu đã sửa (customized) và vai trò tự định nghĩa không đổi; chạy lần hai không đổi thêm.
func TestSyncDefaultRoles(t *testing.T) {
	t.Parallel()
	s, a := rolesTenant(t)
	b := s.Tenant(t, "B") // shop mới, chưa có vai trò nào
	s.Exec(t, a, func(tx pgx.Tx) error {
		for _, q := range []string{
			"UPDATE identity.roles SET customized = true WHERE key = 'cashier'",
			"DELETE FROM identity.role_permissions WHERE permission = 'order.read' AND role_id IN (SELECT id FROM identity.roles WHERE key IN ('reconciler', 'cashier'))",
			"INSERT INTO identity.roles (tenant_id, key, name) VALUES (current_setting('app.tenant_id')::uuid, 'tu-dat', 'Tự đặt')",
		} {
			if _, err := tx.Exec(t.Context(), q); err != nil {
				return err //nolint:wrapcheck // test
			}
		}
		return nil
	})
	n, err := identity.SyncDefaultRoles(t.Context(), s.Owner)
	if err != nil || n != 2 {
		t.Fatalf("SyncDefaultRoles = %d, %v; mong 2 tenant", n, err)
	}
	byKey := func(tenant uuid.UUID) map[string]identity.RoleRow {
		m := map[string]identity.RoleRow{}
		for _, r := range listRoles(t, s, tenant) {
			m[r.Key] = r
		}
		return m
	}
	ra := byKey(a)
	if !slices.Contains(ra["reconciler"].Permissions, "order.read") {
		t.Errorf("reconciler chưa sửa phải nhận lại order.read: %v", ra["reconciler"].Permissions)
	}
	if slices.Contains(ra["cashier"].Permissions, "order.read") || !ra["cashier"].Customized {
		t.Errorf("cashier đã sửa không được đổi: %+v", ra["cashier"])
	}
	if len(ra["tu-dat"].Permissions) != 0 {
		t.Errorf("vai trò tự định nghĩa không được thêm quyền: %v", ra["tu-dat"].Permissions)
	}
	rb := byKey(b)
	for _, d := range identity.DefaultRoles {
		if r, ok := rb[d.Key]; !ok || len(r.Permissions) != len(d.Permissions) {
			t.Errorf("shop mới thiếu vai trò mẫu %s hoặc thiếu quyền: %+v", d.Key, r)
		}
	}
	ra1, pa1 := countRoleRows(t, s, a)
	rb1, pb1 := countRoleRows(t, s, b)
	if _, err := identity.SyncDefaultRoles(t.Context(), s.Owner); err != nil {
		t.Fatal(err)
	}
	ra2, pa2 := countRoleRows(t, s, a)
	rb2, pb2 := countRoleRows(t, s, b)
	if ra1 != ra2 || pa1 != pa2 || rb1 != rb2 || pb1 != pb2 {
		t.Fatalf("lần hai đổi số dòng: A %d/%d → %d/%d, B %d/%d → %d/%d", ra1, pa1, ra2, pa2, rb1, pb1, rb2, pb2)
	}
}

// m2Permissions là 15 quyền Task M2-01 thêm (order.read, order.create có từ M1).
func m2Permissions() []identity.Permission {
	return []identity.Permission{
		"customer.read", "customer.write", "customer.merge", "customer.import", "customer.tags.manage", "order.update",
		"order.confirm", "order.cancel", "order.discount.approve", "order.return", "order.return.receive",
		"order.duplicates.resolve", "order.settings.manage", "promotion.read", "promotion.manage",
	}
}

func rolesByKey(t *testing.T, s *testkit.Staff, a uuid.UUID) map[string]identity.RoleRow {
	t.Helper()
	m := map[string]identity.RoleRow{}
	for _, r := range listRoles(t, s, a) {
		m[r.Key] = r
	}
	return m
}

func execAll(t *testing.T, s *testkit.Staff, a uuid.UUID, qs ...string) {
	t.Helper()
	s.Exec(t, a, func(tx pgx.Tx) error {
		for _, q := range qs {
			if _, err := tx.Exec(t.Context(), q); err != nil {
				return err //nolint:wrapcheck // test
			}
		}
		return nil
	})
}

// sortedStrings chạy một câu đọc một cột chữ trong tenant a, trả về đã xếp.
func sortedStrings(t *testing.T, s *testkit.Staff, a uuid.UUID, sql string) []string {
	t.Helper()
	var out []string
	s.Exec(t, a, func(tx pgx.Tx) error {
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

// Chỉ thêm, không bớt: quyền mẫu bị xóa tay khỏi nhóm chưa sửa được thêm lại; quyền ngoài mẫu thêm tay vẫn còn.
func TestEnsureDefaultRoles_M2AddOnly(t *testing.T) {
	t.Parallel()
	s, a := rolesTenant(t)
	_, p1 := countRoleRows(t, s, a)
	ensureRoles(t, s, a)
	if _, p2 := countRoleRows(t, s, a); p2 != p1 {
		t.Fatalf("gọi lần hai đổi số quyền: %d → %d", p1, p2)
	}
	role := "(SELECT id FROM identity.roles WHERE key = 'cs')"
	execAll(t, s, a,
		"DELETE FROM identity.role_permissions WHERE permission = 'order.cancel' AND role_id = "+role,
		"INSERT INTO identity.role_permissions (tenant_id, role_id, permission) VALUES (current_setting('app.tenant_id')::uuid, "+role+", 'customer.merge')",
	)
	ensureRoles(t, s, a)
	got := rolesByKey(t, s, a)["cs"]
	if got.Customized || !slices.Contains(got.Permissions, "order.cancel") {
		t.Errorf("nhóm chưa sửa phải được thêm lại order.cancel: %+v", got)
	}
	if !slices.Contains(got.Permissions, "customer.merge") {
		t.Errorf("quyền thêm tay customer.merge bị xóa: %v", got.Permissions)
	}
}

// Thay migration 0200 (Q-T57-6): tenant có trước M2 (giả lập bằng cách xóa mọi quyền M2 khỏi role_permissions) chạy
// SyncDefaultRoles: owner (kể cả đã customized) nhận đủ 15 quyền và chủ shop dùng được ngay (LoadUser → Can); cs_lead
// chưa sửa nhận đúng phần M2 của mình; controller đã customized và vai trò tự định nghĩa không nhận quyền M2 nào.
func TestSyncDefaultRoles_M2(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	a := s.Tenant(t, "A")
	const email = "chu-m2@elimaz.test"
	s.User(t, a, email, "active")
	if err := identity.SeedOwner(t.Context(), s.Owner, a, email); err != nil {
		t.Fatal(err)
	}
	m2 := make([]string, 0, len(m2Permissions()))
	for _, p := range m2Permissions() {
		m2 = append(m2, "'"+string(p)+"'")
	}
	execAll(t, s, a,
		"DELETE FROM identity.role_permissions WHERE permission IN ("+strings.Join(m2, ", ")+")",
		"UPDATE identity.roles SET customized = true WHERE key IN ('controller', 'owner')",
		"INSERT INTO identity.roles (tenant_id, key, name, customized) VALUES (current_setting('app.tenant_id')::uuid, 'custom_ab12cd34', 'Tự đặt', true)",
		"INSERT INTO identity.role_permissions (tenant_id, role_id, permission) SELECT tenant_id, id, 'catalog.read' FROM identity.roles WHERE key = 'custom_ab12cd34'",
	)
	r := syncOldTenant(t, s, a, email, "customer.merge")
	for _, p := range m2Permissions() {
		if !slices.Contains(r["owner"].Permissions, p) {
			t.Errorf("owner (customized) thiếu %s", p)
		}
		if slices.Contains(r["controller"].Permissions, p) {
			t.Errorf("controller đã sửa không được nhận %s", p)
		}
		if slices.Contains(r["custom_ab12cd34"].Permissions, p) {
			t.Errorf("vai trò tự định nghĩa không được nhận %s", p)
		}
	}
	if got := r["custom_ab12cd34"].Permissions; !slices.Equal(got, []identity.Permission{"catalog.read"}) {
		t.Errorf("vai trò tự định nghĩa bị đổi: %v", got)
	}
	for _, p := range []identity.Permission{"customer.read", "customer.write", "order.update", "order.confirm", "order.cancel", "promotion.manage", "promotion.read"} {
		if !slices.Contains(r["cs_lead"].Permissions, p) {
			t.Errorf("cs_lead chưa sửa thiếu %s sau đồng bộ", p)
		}
	}
	u, err := identity.LoadUser(t.Context(), s.App, email)
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range m2Permissions() {
		if !identity.Can(u, p, nil) {
			t.Errorf("chủ shop không có %s sau đồng bộ", p)
		}
	}
}

// m3Permissions là 18 quyền Task M3-04 thêm (quyền M1, M2 dùng lại không khai lại).
func m3Permissions() []identity.Permission {
	return []identity.Permission{
		"fulfillment.carrier_accounts.read", "fulfillment.carrier_accounts.manage", "fulfillment.settings.manage",
		"fulfillment.quote", "fulfillment.cancel", "fulfillment.print", "fulfillment.pack", "fulfillment.manual_status",
		"fulfillment.correct", "fulfillment.callbacks.work", "inventory.aged.read", "cash.cod.read",
		"cash.statements.import", "cash.statements.confirm", "cash.adjust", "cash.payments.record",
		"cash.refunds.record", "cash.refunds.waive",
	}
}

// Thay migration 0305 (Q-T91-5): tenant có trước M3 (xóa mọi quyền M3) chạy SyncDefaultRoles: owner (đã customized)
// đủ 18 quyền và dùng được ngay; cs chưa sửa nhận phần M3 của mình; accounting đã customized không nhận gì.
func TestSyncDefaultRoles_M3(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	a := s.Tenant(t, "A")
	const email = "chu-m3@elimaz.test"
	s.User(t, a, email, "active")
	if err := identity.SeedOwner(t.Context(), s.Owner, a, email); err != nil {
		t.Fatal(err)
	}
	m3 := make([]string, 0, len(m3Permissions()))
	for _, p := range m3Permissions() {
		m3 = append(m3, "'"+string(p)+"'")
	}
	execAll(t, s, a,
		"DELETE FROM identity.role_permissions WHERE permission IN ("+strings.Join(m3, ", ")+")",
		"UPDATE identity.roles SET customized = true WHERE key IN ('accounting', 'owner')",
	)
	r := syncOldTenant(t, s, a, email, "cash.adjust")
	for _, p := range m3Permissions() {
		if !slices.Contains(r["owner"].Permissions, p) {
			t.Errorf("owner (customized) thiếu %s", p)
		}
		if slices.Contains(r["accounting"].Permissions, p) {
			t.Errorf("accounting đã sửa không được nhận %s", p)
		}
	}
	for _, p := range []identity.Permission{"fulfillment.print", "fulfillment.pack", "fulfillment.quote"} {
		if !slices.Contains(r["cs"].Permissions, p) {
			t.Errorf("cs chưa sửa thiếu %s sau đồng bộ", p)
		}
	}
	u, err := identity.LoadUser(t.Context(), s.App, email)
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range m3Permissions() {
		if !identity.Can(u, p, nil) {
			t.Errorf("chủ shop không có %s sau đồng bộ", p)
		}
	}
}

// syncOldTenant kiểm chủ shop email chưa có quyền missing (giả lập tenant cũ đúng), chạy SyncDefaultRoles rồi trả vai
// trò của tenant a theo khóa.
func syncOldTenant(t *testing.T, s *testkit.Staff, a uuid.UUID, email string, missing identity.Permission) map[string]identity.RoleRow {
	t.Helper()
	before, err := identity.LoadUser(t.Context(), s.App, email)
	if err != nil {
		t.Fatal(err)
	}
	if identity.Can(before, missing, nil) {
		t.Fatalf("giả lập tenant cũ hỏng: chủ đã có %s trước khi đồng bộ", missing)
	}
	if _, err := identity.SyncDefaultRoles(t.Context(), s.Owner); err != nil {
		t.Fatal(err)
	}
	return rolesByKey(t, s, a)
}

// Kế toán của shop có trước 26/12/2026: chưa sửa thì đồng bộ thêm quyền xem đơn, đã sửa thì không.
func TestSyncDefaultRoles_AccountingReadsOrders(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	fresh, edited := s.Tenant(t, "A"), s.Tenant(t, "B")
	for _, tenant := range []uuid.UUID{fresh, edited} {
		s.Exec(t, tenant, func(tx pgx.Tx) error { return identity.EnsureDefaultRoles(t.Context(), tx, tenant) })
		execAll(t, s, tenant, `DELETE FROM identity.role_permissions WHERE permission IN ('order.read', 'fulfillment.read')
			AND role_id = (SELECT id FROM identity.roles WHERE key = 'accounting')`)
	}
	execAll(t, s, edited, "UPDATE identity.roles SET customized = true WHERE key = 'accounting'")
	if _, err := identity.SyncDefaultRoles(t.Context(), s.Owner); err != nil {
		t.Fatal(err)
	}
	for tenant, want := range map[uuid.UUID]bool{fresh: true, edited: false} {
		got := rolesByKey(t, s, tenant)["accounting"].Permissions
		if slices.Contains(got, "order.read") != want || slices.Contains(got, "fulfillment.read") != want {
			t.Errorf("đã sửa %v: Kế toán có %v", !want, got)
		}
	}
}
