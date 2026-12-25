package identity_test

import (
	"slices"
	"testing"

	"elimaz.com.vn/crm/internal/modules/identity"
)

// m4Permissions là 5 quyền Task 143 (M4-03) thêm; conversation.read đã có từ M0.
func m4Permissions() []identity.Permission {
	return []identity.Permission{
		"channel.manage", "conversation.reply", "conversation.assign", "conversation.settings", "live.operate",
	}
}

// Loại phạm vi của quyền M4 (Task 143): bốn quyền hội thoại, live theo đích Page; channel.manage (kết nối kênh, chế
// độ gửi) là chính sách toàn shop (luật Task 315, docs/quyen.md).
func TestPermissions_M4Scopes(t *testing.T) {
	t.Parallel()
	want := map[identity.Permission]identity.ScopeKind{
		"channel.manage":        identity.ScopeShop,
		"conversation.read":     identity.ScopeByTarget,
		"conversation.reply":    identity.ScopeByTarget,
		"conversation.assign":   identity.ScopeByTarget,
		"conversation.settings": identity.ScopeByTarget,
		"live.operate":          identity.ScopeByTarget,
	}
	for p, scope := range want {
		i := slices.IndexFunc(identity.Permissions, func(d identity.PermissionDef) bool { return d.Key == p })
		if i < 0 {
			t.Errorf("thiếu quyền %s", p)
			continue
		}
		if identity.Permissions[i].Scope != scope {
			t.Errorf("%s: phạm vi %v, mong %v", p, identity.Permissions[i].Scope, scope)
		}
	}
}

// PQ04 nền (Task 143): grant conversation.reply trên page:a có quyền ở Page a, không có ở Page b; ScopesFor trả [a];
// grant all có quyền ở mọi Page; channel.manage gán theo Page không có hiệu lực (toàn shop).
func TestCan_M4PageScope(t *testing.T) {
	t.Parallel()
	pa := identity.Scope{Type: identity.ScopePage, ID: "a"}
	pb := identity.Scope{Type: identity.ScopePage, ID: "b"}
	u := identity.AuthUser{Grants: []identity.Grant{
		{Permission: "conversation.reply", Scope: pa},
		{Permission: "live.operate", Scope: pa},
		{Permission: "channel.manage", Scope: pa},
	}}
	if !identity.Can(u, "conversation.reply", &pa) || !identity.Can(u, "live.operate", &pa) {
		t.Error("gán theo Page a phải có quyền ở Page a")
	}
	if identity.Can(u, "conversation.reply", &pb) || identity.Can(u, "live.operate", &pb) {
		t.Error("gán theo Page a không được có quyền ở Page b")
	}
	if all, ids := identity.ScopesFor(u, "conversation.reply"); all || len(ids) != 1 || ids[0] != "a" {
		t.Errorf("ScopesFor: mong [a], có all=%v %v", all, ids)
	}
	if identity.Can(u, "conversation.assign", &pa) {
		t.Error("không có grant conversation.assign thì không có quyền")
	}
	if identity.Can(u, "channel.manage", nil) {
		t.Error("channel.manage gán theo Page không được có hiệu lực (toàn shop)")
	}
	all := identity.AuthUser{Grants: []identity.Grant{{Permission: "conversation.reply", Scope: identity.Scope{Type: identity.ScopeAll}}}}
	if !identity.Can(all, "conversation.reply", &pb) {
		t.Error("grant all phải có quyền ở mọi Page")
	}
}

// Quyền hội thoại của các nhóm (ADR-50): nhóm bán hàng đọc, trả lời và gửi ảnh; Trưởng nhóm CSKH, Giám đốc thêm giao hội
// thoại, cài đặt, kết nối Page; nhóm kho, kế toán không có; vận hành Live chỉ Chủ (dòng Live đang khóa).
func TestDefaultRoles_M4(t *testing.T) {
	t.Parallel()
	talk := []string{"cs", "cs_lead", "director", "owner", "sales", "store_manager"}
	lead := []string{"cs_lead", "director", "owner"}
	for p, want := range map[identity.Permission][]string{
		"conversation.read": talk, "conversation.reply": talk, "conversation.assign": lead, "conversation.settings": lead,
		"channel.manage": lead, "live.operate": {"owner"},
	} {
		if got := rolesWith(p); !slices.Equal(got, want) {
			t.Errorf("%s: %v, mong %v", p, got, want)
		}
	}
	for _, key := range talk {
		if !slices.Contains(rolesWith("files.upload"), key) {
			t.Errorf("%s trả lời hội thoại mà thiếu files.upload (gửi ảnh cho khách)", key)
		}
	}
}

// EnsureDefaultRoles với quyền M4: nhóm sales đã sửa (customized) không được nhận lại, cs_lead chưa sửa và owner (kể cả đã
// sửa) thì có.
func TestEnsureDefaultRoles_M4(t *testing.T) {
	t.Parallel()
	s, a := rolesTenant(t)
	execAll(t, s, a,
		"DELETE FROM identity.role_permissions WHERE permission IN ('conversation.reply', 'live.operate', 'channel.manage')",
		"UPDATE identity.roles SET customized = true WHERE key IN ('sales', 'owner')",
	)
	ensureRoles(t, s, a)
	r := rolesByKey(t, s, a)
	if slices.Contains(r["sales"].Permissions, "conversation.reply") {
		t.Error("sales đã sửa không được nhận lại conversation.reply")
	}
	requireRolesHave(t, r, m4Permissions(), "owner")
	requireRolesHave(t, r, []identity.Permission{"conversation.reply", "channel.manage"}, "cs_lead")
}
