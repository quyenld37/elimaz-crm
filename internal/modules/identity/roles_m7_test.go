package identity_test

import (
	"slices"
	"testing"

	"elimaz.com.vn/crm/internal/modules/identity"
)

// m7Permissions là 10 quyền nhân viên Task 260 (M7-15) thêm cho phần khởi động.
func m7Permissions() []identity.Permission {
	return []identity.Permission{
		"catalog.launch.publish", "inventory.stocktake.opening", "inventory.legacy_return.create",
		"fulfillment.unmatched.read", "conversation.t2.read", "channel.golive", "order.fallback.import",
		"reporting.launch.read", "reporting.launch.run", "reporting.launch.decide",
	}
}

// Đích của quyền M7 theo đích trong danh mục quyền của màn Vai trò (loại phạm vi của mọi quyền kiểm ở
// TestPermissionsList; QĐ-260-2: lượt chạy và quyết đêm mở là toàn shop).
func TestPermissions_M7Targets(t *testing.T) {
	t.Parallel()
	target := map[identity.Permission]string{
		"inventory.stocktake.opening": identity.ScopeWarehouse, "inventory.legacy_return.create": identity.ScopeWarehouse,
		"conversation.t2.read": identity.ScopePage, "channel.golive": identity.ScopePage,
		"reporting.launch.run": "shop", "reporting.launch.decide": "shop", "reporting.launch.read": "none",
	}
	for _, c := range identity.PermissionCatalog() {
		if want, ok := target[c.Key]; ok && c.ScopeType != want {
			t.Errorf("%s: đích %q, mong %q", c.Key, c.ScopeType, want)
		}
	}
}

// Việc của đợt chuyển sang CRM chỉ Chủ có (ADR-50): không dòng nào của bảng tích nói tới, trừ hiện hàng loạt sản phẩm.
func TestDefaultRoles_M7(t *testing.T) {
	t.Parallel()
	for _, p := range m7Permissions() {
		if p == "catalog.launch.publish" { // từ 28/12/2026 đi kèm dòng Sửa sản phẩm
			continue
		}
		if rs := rolesWith(p); !slices.Equal(rs, []string{"owner"}) {
			t.Errorf("%s chỉ owner, có %v", p, rs)
		}
	}
}

// Quyền toàn shop của đêm mở gán theo Page không có hiệu lực, gán all thì có; channel.golive gán theo Page p1 chỉ có
// hiệu lực ở p1; inventory.stocktake.opening gán theo kho w1 không lọt sang kho w2.
func TestCan_M7(t *testing.T) {
	t.Parallel()
	page := func(id string) identity.Scope { return identity.Scope{Type: identity.ScopePage, ID: id} }
	wh := func(id string) identity.Scope { return identity.Scope{Type: identity.ScopeWarehouse, ID: id} }
	p1, p2, w1, w2 := page("p1"), page("p2"), wh("w1"), wh("w2")
	u := identity.AuthUser{Grants: []identity.Grant{
		{Permission: "reporting.launch.decide", Scope: p1},
		{Permission: "reporting.launch.run", Scope: w1},
		{Permission: "reporting.launch.read", Scope: w1},
		{Permission: "channel.golive", Scope: p1},
		{Permission: "inventory.stocktake.opening", Scope: w1},
	}}
	all := identity.AuthUser{Grants: []identity.Grant{{Permission: "reporting.launch.decide", Scope: identity.Scope{Type: identity.ScopeAll}}}}
	for _, c := range []struct {
		name   string
		u      identity.AuthUser
		p      identity.Permission
		target *identity.Scope
		want   bool
	}{
		{"decide gán theo Page", u, "reporting.launch.decide", nil, false},
		{"run gán theo kho", u, "reporting.launch.run", nil, false},
		{"read (none) gán theo kho", u, "reporting.launch.read", nil, true},
		{"golive ở p1", u, "channel.golive", &p1, true},
		{"golive ở p2", u, "channel.golive", &p2, false},
		{"opening ở w1", u, "inventory.stocktake.opening", &w1, true},
		{"opening ở w2", u, "inventory.stocktake.opening", &w2, false},
		{"decide gán all", all, "reporting.launch.decide", nil, true},
	} {
		if got := identity.Can(c.u, c.p, c.target); got != c.want {
			t.Errorf("%s: Can = %v, mong %v", c.name, got, c.want)
		}
	}
}
