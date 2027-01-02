package identity_test

import (
	"slices"
	"strings"
	"testing"

	"elimaz.com.vn/crm/internal/modules/identity"
)

// nhanhRoles là khóa 14 nhóm theo thứ tự cột của bảng Phân quyền nhóm.
func nhanhRoles() []string {
	return []string{
		"data_entry", "controller", "reconciler", "accounting", "store_manager", "cashier", "cs_lead", "cs",
		"purchaser", "sales", "stock_keeper", "stock_staff", "director", "vendor",
	}
}

func leafRows() []identity.FunctionRow {
	return slices.DeleteFunc(identity.Functions(), func(r identity.FunctionRow) bool { return r.Level != 3 })
}

// Bảng nhúng đọc đủ cột: ID duy nhất, cha có thật và đứng trước, trạng thái đã biết, nhóm tích sẵn là nhóm có cột.
func TestFunctions_Shape(t *testing.T) {
	t.Parallel()
	seen := map[string]int{}
	for _, r := range identity.Functions() {
		if _, dup := seen[r.ID]; dup || r.ID == "" || r.Name == "" {
			t.Errorf("mã dòng trùng hay rỗng: %+v", r)
		}
		seen[r.ID] = r.Level
		if parent, ok := seen[r.ParentID]; r.Level < 1 || r.Level > 3 || (r.Level == 1) != (r.ParentID == "") || r.Level > 1 && (!ok || parent >= r.Level) {
			t.Errorf("%s: cấp %d, cha %q (%d, có %v)", r.ID, r.Level, r.ParentID, parent, ok)
		}
		if (r.State == identity.FunctionLocked) != (r.Key == "") && r.Level == 3 {
			t.Errorf("%s: trạng thái %s, khóa %q", r.ID, r.State, r.Key)
		}
		if r.State != identity.FunctionReady && r.State != identity.FunctionWaiting && r.State != identity.FunctionLocked {
			t.Errorf("%s: trạng thái lạ %q", r.ID, r.State)
		}
		for _, role := range r.DefaultFor {
			if !slices.Contains(nhanhRoles(), role) {
				t.Errorf("%s: nhóm tích sẵn lạ %q", r.ID, role)
			}
		}
	}
}

// 438 dòng của Nhanh. Ô tích đã đối chiếu với trang Phân quyền nhóm (docs/luong-nhanh/phan-quyen.md mục 7), cộng các ô CRM
// tích thêm: Kế toán xem đơn, bán tại quầy, và bộ quyền mở rộng 01/01/2027 (TestFunctions_WholeJob). Số đếm giữ để ô tích
// không đổi mà không ai hay.
func TestFunctions_CountsMatchNhanh(t *testing.T) {
	t.Parallel()
	rows, ticks := 0, map[string]int{}
	for _, r := range leafRows() {
		if strings.HasPrefix(r.ID, "crm/") {
			continue
		}
		rows++
		for _, role := range r.DefaultFor {
			ticks[role]++
		}
	}
	if rows != 438 || ticks["director"] != 209 || ticks["stock_keeper"] != 118 {
		t.Fatalf("%d dòng, Giám đốc %d ô, Thủ kho %d ô; mong 438, 209, 118", rows, ticks["director"], ticks["stock_keeper"])
	}
}

// Khác Nhanh theo chủ shop (26/12/2026): Kế toán tích sẵn "Danh sách đơn đặt hàng", kèm khóa kèm của dòng đó.
func TestFunctions_AccountingReadsOrders(t *testing.T) {
	t.Parallel()
	i := slices.IndexFunc(identity.DefaultRoles, func(r identity.RoleDef) bool { return r.Key == "accounting" })
	got := identity.DefaultRoles[i].Permissions
	for _, p := range []identity.Permission{"order.read", "fulfillment.read"} {
		if !slices.Contains(got, p) {
			t.Errorf("Kế toán thiếu %s", p)
		}
	}
	if slices.Contains(got, "order.update") || slices.Contains(got, "order.create") {
		t.Errorf("Kế toán chỉ được xem đơn: %v", got)
	}
}

// Màn mở khóa 28/12/2026: khóa đi kèm dòng chính, bỏ tích dòng chính thì mất.
func TestFunctions_UnlockedScreens(t *testing.T) {
	t.Parallel()
	perms := func(key string) []identity.Permission {
		i := slices.IndexFunc(identity.DefaultRoles, func(r identity.RoleDef) bool { return r.Key == key })
		return identity.DefaultRoles[i].Permissions
	}
	requests := []identity.Permission{
		"order.requests.read", "order.requests.manage", "fulfillment.callbacks.work", "cash.payments.record",
	}
	promo := []identity.Permission{"promotion.flash.read", "promotion.flash.manage", "promotion.birthday.manage"}
	for _, c := range []struct {
		role      string
		has, none []identity.Permission
	}{
		{"cs", requests, append([]identity.Permission{"cash.adjust", "cash.refunds.record", "cash.statements.import"}, promo...)},
		{"cs_lead", slices.Concat(requests, promo), nil},
		{"accounting", requests[:1], requests[1:]},
		{"stock_keeper", []identity.Permission{"catalog.launch.publish"}, promo},
		{"sales", requests, slices.Concat(promo, []identity.Permission{"catalog.launch.publish"})},
	} {
		got := perms(c.role)
		for _, p := range c.has {
			if !slices.Contains(got, p) {
				t.Errorf("%s thiếu %s", c.role, p)
			}
		}
		for _, p := range c.none {
			if slices.Contains(got, p) {
				t.Errorf("%s không được có %s", c.role, p)
			}
		}
	}
	left := slices.DeleteFunc(identity.TickedRows(perms("cs")), func(id string) bool {
		return id == "don-hang/quan-ly-don-hang/sua-don-hang"
	})
	got := identity.PermissionsOf(left)
	for _, p := range requests[1:] {
		if slices.Contains(got, p) {
			t.Errorf("bỏ tích Sửa đơn hàng mà còn %s", p)
		}
	}
	if !slices.Contains(got, "order.requests.read") {
		t.Error("còn Danh sách đơn thì vẫn xem được yêu cầu")
	}
}

// Chủ shop 30/12/2026: quản lý (Cửa hàng trưởng, Giám đốc) xử lý sự cố giao hàng, không kèm quyền sửa đơn Thành công, giao một
// phần hay ghi tay trạng thái; nhóm khác không có.
func TestFunctions_ManagersWorkIncidents(t *testing.T) {
	t.Parallel()
	for _, r := range identity.DefaultRoles {
		manager := r.Key == "store_manager" || r.Key == "director"
		if slices.Contains(r.Permissions, "fulfillment.incidents.work") != (manager || r.Key == identity.RoleKeyOwner) {
			t.Errorf("%s: quyền xử lý sự cố sai", r.Key)
		}
		for _, p := range []identity.Permission{"fulfillment.correct", "fulfillment.manual_status"} {
			if manager && slices.Contains(r.Permissions, p) {
				t.Errorf("%s không được có %s", r.Key, p)
			}
		}
	}
}

// Bán tại quầy (docs/plan/kenh-ban.md): Thu ngân, Cửa hàng trưởng, Trưởng nhóm CSKH, Giám đốc (và Chủ) có đủ các khóa quầy;
// nhóm khác không có khóa nào.
func TestFunctions_Pos(t *testing.T) {
	t.Parallel()
	counter := []string{identity.RoleKeyOwner, "cashier", "store_manager", "cs_lead", "director"}
	for _, r := range identity.DefaultRoles {
		for _, p := range []identity.Permission{"pos.sell", "pos.shift", "pos.return"} {
			if slices.Contains(r.Permissions, p) != slices.Contains(counter, r.Key) {
				t.Errorf("%s: khóa %s sai", r.Key, p)
			}
		}
	}
}

// Chủ shop 01/01/2027 ("phân quyền đầy đủ, đừng khắt khe"): mỗi nhóm làm trọn việc của mình, không phải nhờ tài khoản chủ.
// Xóa khách, xóa phiếu kho, nhân viên, phân quyền, tài khoản nhận tiền vẫn chỉ Chủ; Giám đốc không đổi tài khoản hãng vận
// chuyển (nơi nhận COD).
func TestFunctions_WholeJob(t *testing.T) {
	t.Parallel()
	pack := []identity.Permission{
		"order.read", "fulfillment.pack", "fulfillment.print", "fulfillment.ship", "fulfillment.cancel", "order.return.read",
		"order.return.receive", "inventory.receipt.create", "customer.phone.read",
	}
	sell := []identity.Permission{
		"order.create", "order.update", "order.confirm", "order.cancel", "order.duplicates.resolve", "order.return", "order.return.read", "customer.create",
		"customer.detail", "customer.phone.read", "inventory.balance.read",
	}
	for role, want := range map[string][]identity.Permission{
		"stock_keeper": pack, "stock_staff": pack, "store_manager": slices.Concat(pack, sell), "director": slices.Concat(pack, sell),
		"sales": sell, "cs": sell, "cs_lead": sell, "cashier": {"order.return.read", "customer.create", "customer.phone.read"},
		"purchaser":  {"inventory.receipt.create", "inventory.documents.read"},
		"accounting": {"order.return.read", "invoice.read", "invoice.issue", "invoice.settings.manage"},
	} {
		i := slices.IndexFunc(identity.DefaultRoles, func(r identity.RoleDef) bool { return r.Key == role })
		for _, p := range want {
			if !slices.Contains(identity.DefaultRoles[i].Permissions, p) {
				t.Errorf("%s thiếu %s", role, p)
			}
		}
	}
	if slices.Contains(rolesWith("fulfillment.carrier_accounts.manage"), "director") {
		t.Error("Giám đốc không được đổi tài khoản hãng vận chuyển")
	}
	for _, p := range []identity.Permission{
		"identity.roles.manage", "identity.users.manage", "payment.settings.manage", "shop.settings.manage", "customer.delete",
		"inventory.documents.delete", "inventory.move_lines.delete",
	} {
		if got := rolesWith(p); !slices.Equal(got, []string{identity.RoleKeyOwner}) {
			t.Errorf("nhóm có %s = %v, mong chỉ Chủ", p, got)
		}
	}
}

// Mỗi khóa là khóa chính của nhiều nhất một dòng: tích dòng này không đổi dòng kia. Khóa kèm phải có trong hệ thống.
func TestFunctions_KeysUnique(t *testing.T) {
	t.Parallel()
	owner := map[identity.Permission]string{}
	for _, r := range leafRows() {
		if r.Key == "" {
			continue
		}
		if other, dup := owner[r.Key]; dup {
			t.Errorf("khóa %s là khóa chính của hai dòng: %s, %s", r.Key, other, r.ID)
		}
		owner[r.Key] = r.ID
		for _, p := range r.With {
			if !identity.IsKnown(p) {
				t.Errorf("%s: khóa kèm lạ %s", r.ID, p)
			}
		}
	}
}

// Mọi khóa của hệ thống: hoặc có dòng tích được cho nó (khóa chính hay kèm), hoặc nằm ở ownerOnly có lý do; không cả hai.
func TestPermissions_AllReachable(t *testing.T) {
	t.Parallel()
	var all []string
	for _, r := range identity.Functions() {
		all = append(all, r.ID)
	}
	reachable := identity.PermissionsOf(all)
	only := identity.OwnerOnly()
	for _, d := range identity.Permissions {
		reason, isOwner := only[d.Key]
		if slices.Contains(reachable, d.Key) == isOwner {
			t.Errorf("%s: có dòng %v, ownerOnly %v; phải đúng một", d.Key, !isOwner, isOwner)
		}
		if isOwner && reason == "" {
			t.Errorf("%s ở ownerOnly không có lý do", d.Key)
		}
		delete(only, d.Key)
	}
	for p := range only {
		t.Errorf("ownerOnly có khóa lạ %s", p)
	}
}

// Dòng của PR sau (khóa chưa có trong Permissions) là dòng chờ, tự mở khi khóa có; dòng khóa cố ý vẫn khóa.
func TestFunctions_States(t *testing.T) {
	t.Parallel()
	state := map[string]identity.FunctionState{}
	for _, r := range leafRows() {
		state[r.Name] = r.State
		if r.State == identity.FunctionWaiting && identity.IsKnown(r.Key) {
			t.Errorf("%s: khóa %s đã có mà dòng còn chờ", r.ID, r.Key)
		}
	}
	if state["Xem toàn bộ khách hàng"] != identity.FunctionLocked || state["Vận hành phiên Live"] != identity.FunctionLocked ||
		state["Xóa phiếu XNK"] != identity.FunctionReady || state["Cài đặt tích điểm"] != identity.FunctionReady ||
		state["Tặng, trừ điểm của khách"] != identity.FunctionReady {
		t.Errorf("trạng thái sai: %v", state)
	}
}

// PermissionsOf: khóa chính, khóa kèm và quyền mọi nhân viên có; dòng khóa, dòng tiêu đề, mã lạ không cho gì. TickedRows
// chỉ đọc khóa chính: có khóa kèm không làm dòng khác sáng lên.
func TestPermissionsOf_TickedRows(t *testing.T) {
	t.Parallel()
	const row = "san-pham/quan-ly-san-pham/sua-san-pham"
	got := identity.PermissionsOf([]string{row, "san-pham", "live", "khong-co"})
	if want := []identity.Permission{"catalog.launch.publish", "catalog.manage", "catalog.update", "realtime.subscribe"}; !slices.Equal(got, want) {
		t.Errorf("PermissionsOf = %v, mong %v", got, want)
	}
	if ticked := identity.TickedRows(got); !slices.Equal(ticked, []string{row}) {
		t.Errorf("TickedRows = %v", ticked)
	}
	if got := identity.PermissionsOf(nil); !slices.Equal(got, []identity.Permission{"realtime.subscribe"}) {
		t.Errorf("không tích dòng nào: %v", got)
	}
}
