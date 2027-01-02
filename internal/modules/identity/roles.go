package identity

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"maps"
	"slices"
	"strings"
	"sync"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/identity/internal/store"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// RoleKeyOwner là nhóm Chủ: luôn đủ mọi quyền. "Chủ còn hoạt động" là nhân viên active thuộc nhóm này.
const RoleKeyOwner = "owner"

// roleKeyShipper là nhóm Nhân viên vận chuyển: có trong danh sách nhóm nhưng không có cột trên bảng tích.
const roleKeyShipper = "shipper"

// RoleDef là một nhóm quyền cố định: khóa, tên hiện cho nhân viên, quyền mẫu.
type RoleDef struct {
	Key, Name   string
	Permissions []Permission
}

// matrixRoles là 14 nhóm có cột trên bảng tích, đúng thứ tự cột của Nhanh (ADR-50).
func matrixRoles() []RoleDef {
	return []RoleDef{
		{Key: "data_entry", Name: "Nhập liệu"},
		{Key: "controller", Name: "Kiểm soát viên"},
		{Key: "reconciler", Name: "Đối soát viên"},
		{Key: "accounting", Name: "Kế toán"},
		{Key: "store_manager", Name: "Cửa hàng trưởng"},
		{Key: "cashier", Name: "Nhân viên thu ngân"},
		{Key: "cs_lead", Name: "Trưởng nhóm CSKH"},
		{Key: "cs", Name: "Chăm sóc khách hàng"},
		{Key: "purchaser", Name: "Nhân viên thu mua"},
		{Key: "sales", Name: "Nhân viên bán hàng"},
		{Key: "stock_keeper", Name: "Thủ kho"},
		{Key: "stock_staff", Name: "Nhân viên kho"},
		{Key: "director", Name: "Giám đốc"},
		{Key: "vendor", Name: "Nhà cung cấp"},
	}
}

// HasColumn cho biết nhóm key có cột trên bảng tích không (Chủ và Nhân viên vận chuyển không có).
func HasColumn(key string) bool {
	return slices.ContainsFunc(matrixRoles(), func(r RoleDef) bool { return r.Key == key })
}

// DefaultRoles là mọi nhóm quyền của CRM: Chủ (mọi quyền), 14 nhóm của bảng tích (quyền của các dòng tích sẵn trong
// functions.tsv), Nhân viên vận chuyển. Không tạo thêm nhóm (ADR-50).
var DefaultRoles = defaultRoles() //nolint:gochecknoglobals // danh sách hằng dựng một lần, không sửa lúc chạy

func defaultRoles() []RoleDef {
	all := make([]Permission, 0, len(Permissions))
	for _, d := range Permissions {
		all = append(all, d.Key)
	}
	out := []RoleDef{{Key: RoleKeyOwner, Name: "Chủ", Permissions: all}}
	for _, r := range matrixRoles() {
		var ticked []string
		for _, f := range loadFunctions() {
			if slices.Contains(f.DefaultFor, r.Key) {
				ticked = append(ticked, f.ID)
			}
		}
		r.Permissions = PermissionsOf(ticked)
		out = append(out, r)
	}
	return append(out, RoleDef{Key: roleKeyShipper, Name: "Nhân viên vận chuyển", Permissions: PermissionsOf(nil)})
}

// EnsureDefaultRoles thêm vai trò mẫu và quyền mẫu còn thiếu của tenant tenantID trong tx (mở bằng
// tenancy.WithTenant của đúng tenant đó). Không bớt quyền, không đổi tên vai trò đã có; chạy nhiều lần không đổi gì.
// Vai trò customized (chủ shop đã sửa) không được thêm quyền, trừ owner luôn đủ mọi quyền. Dòng vai trò được khóa
// FOR SHARE trước khi đọc customized, nên lần sửa vai trò chạy cùng lúc hoặc đã commit (đồng bộ thấy customized), hoặc
// chờ đồng bộ xong. Thứ tự khóa nhóm 2: roles → role_permissions.
func EnsureDefaultRoles(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID) error {
	q := store.New(tx)
	for _, r := range DefaultRoles {
		if err := q.InsertRoleIfMissing(ctx, store.InsertRoleIfMissingParams{TenantID: tenantID, Key: r.Key, Name: r.Name}); err != nil {
			return fmt.Errorf("ghi vai trò mẫu %s: %w", r.Key, err)
		}
		row, err := q.GetRoleByKey(ctx, r.Key)
		if err != nil {
			return fmt.Errorf("đọc vai trò mẫu %s: %w", r.Key, err)
		}
		if row.Customized && r.Key != RoleKeyOwner {
			continue
		}
		for _, p := range r.Permissions {
			if err := q.AddRolePermission(ctx, store.AddRolePermissionParams{TenantID: tenantID, RoleID: row.ID, Permission: string(p)}); err != nil {
				return fmt.Errorf("ghi quyền %s của vai trò %s: %w", p, r.Key, err)
			}
		}
	}
	return nil
}

// SyncDefaultRoles (vai trò migrate, sau khi áp dụng migration; chạy bằng chủ bảng) chạy EnsureDefaultRoles cho mọi
// tenant, mỗi tenant một transaction: shop chưa có vai trò mẫu nhận đủ; quyền mới của DefaultRoles vào vai trò mẫu
// chưa bị chủ shop sửa (customized), owner luôn đủ; vai trò đã sửa và vai trò tự định nghĩa không đổi. Chạy lại không
// đổi gì. Trả số tenant đã đồng bộ.
func SyncDefaultRoles(ctx context.Context, owner *db.DB) (int, error) {
	ids, err := tenancy.ListTenantIDs(ctx, owner)
	if err != nil {
		return 0, fmt.Errorf("đồng bộ vai trò mẫu: %w", err)
	}
	for i, id := range ids {
		if err := tenancy.WithTenant(ctx, owner, id, func(tx pgx.Tx) error { return EnsureDefaultRoles(ctx, tx, id) }); err != nil {
			return i, fmt.Errorf("đồng bộ vai trò mẫu của tenant %s: %w", id, err)
		}
	}
	return len(ids), nil
}

// RoleRow là một vai trò của tenant kèm quyền (đã sắp). HolderCount: số nhân viên active ở nhóm này.
type RoleRow struct {
	ID          uuid.UUID
	Key, Name   string
	Status      string
	Customized  bool
	Version     int64
	HolderCount int64
	Permissions []Permission
}

// ListRoles trả mọi vai trò của tenant trong ngữ cảnh của tx, theo thứ tự tạo.
func ListRoles(ctx context.Context, tx pgx.Tx) ([]RoleRow, error) {
	rows, err := store.New(tx).ListRolesWithPermissions(ctx)
	if err != nil {
		return nil, fmt.Errorf("liệt kê vai trò: %w", err)
	}
	out := make([]RoleRow, 0, len(rows))
	for _, r := range rows {
		perms := make([]Permission, 0, len(r.Permissions))
		for _, p := range r.Permissions {
			perms = append(perms, Permission(p))
		}
		out = append(out, RoleRow{
			ID: r.ID, Key: r.Key, Name: r.Name, Status: r.Status, Customized: r.Customized, Version: r.Version,
			HolderCount: r.HolderCount, Permissions: perms,
		})
	}
	return out, nil
}

// Lỗi của nhóm quyền (Task M1-56, ADR-50). Dùng cùng ErrGrantExceedsActor, ErrVersionConflict, ErrInvalidInput,
// ErrLocked của quản lý nhân viên. Lớp HTTP đổi sang mã ở internal/httpapi/errors.go.
var (
	// ErrOwnerRoleLocked: nhóm Chủ luôn đủ mọi quyền, không sửa được; không xếp ai vào hay ra khỏi nhóm này, không khóa
	// tài khoản chủ từ màn.
	ErrOwnerRoleLocked = errors.New("identity: nhóm Chủ không sửa, không gán được; tài khoản chủ không khóa được")
	// ErrRolesFixed: danh sách nhóm là cố định, không tạo hay lưu trữ nhóm.
	ErrRolesFixed = errors.New("identity: danh sách nhóm quyền là cố định")
	// ErrUnknownPermission: quyền không có trong Permissions.
	ErrUnknownPermission = errors.New("identity: quyền không có trong hệ thống")
	// ErrRoleNameTaken: đã có vai trò đang dùng cùng tên (không phân biệt hoa thường).
	ErrRoleNameTaken = errors.New("identity: đã có vai trò cùng tên")
	// ErrRoleArchived: vai trò đã lưu trữ, không sửa và không gán mới được.
	ErrRoleArchived = errors.New("identity: vai trò đã lưu trữ")
	// ErrRoleNotFound: không có vai trò với mã này trong tenant.
	ErrRoleNotFound = errors.New("identity: không có vai trò này")
)

const (
	permRolesManage    Permission = "identity.roles.manage"
	permOrderCreate    Permission = "order.create"
	roleStatusArchived string     = "archived"
	maxRoleName                   = 100
	maxRolePermissions            = 200
)

// RoleInput là tên và bộ quyền của một vai trò khi tạo hay sửa.
type RoleInput struct {
	Name        string
	Permissions []Permission
}

// RoleChange là vai trò trước và sau một lần ghi (để ghi audit).
type RoleChange struct {
	Before, After RoleRow
}

// UpdateRole đặt tên và bộ quyền của roleID khi version còn khớp; version tăng 1, customized = true (EnsureDefaultRoles
// không thêm lại quyền đã gỡ khỏi vai trò mẫu). Luật (vùng rủi ro cao): actor thiếu identity.roles.manage →
// ErrGrantExceedsActor; tên rỗng, dài quá 100 ký tự hay có ký tự điều khiển → ErrInvalidInput; quyền lạ →
// ErrUnknownPermission; actor vừa bị khóa → ErrLocked; trùng tên vai trò đang dùng → ErrRoleNameTaken (kiểm dưới khóa tư
// vấn của tenant); không có vai trò → ErrRoleNotFound; vai trò
// owner → ErrOwnerRoleLocked; đã lưu trữ → ErrRoleArchived; version khác → ErrVersionConflict; mọi quyền thêm vào hay gỡ
// khỏi vai trò phải có ở actor phạm vi all → ErrGrantExceedsActor (nên không ai tự nâng quyền bằng cách sửa vai trò
// mình giữ; gỡ quyền lạ còn sót trong database thì không cần). Khóa: tư vấn tên → dòng roles FOR UPDATE →
// role_permissions (ADR-46 nhóm 2), không khóa users.
func UpdateRole(ctx context.Context, tx pgx.Tx, actor AuthUser, roleID uuid.UUID, version int64, in RoleInput) (RoleChange, error) {
	q := store.New(tx)
	name, want, fresh, err := beginRoleWrite(ctx, q, actor, in)
	if err != nil {
		return RoleChange{}, err
	}
	if err := q.LockRoleNames(ctx); err != nil {
		return RoleChange{}, fmt.Errorf("khóa tên vai trò: %w", err)
	}
	before, err := lockRole(ctx, tx, q, roleID, version)
	if err != nil {
		return RoleChange{}, err
	}
	if !canChangePermissions(fresh, before.Permissions, want) {
		return RoleChange{}, ErrGrantExceedsActor
	}
	if err := checkRoleName(ctx, tx, name, roleID); err != nil {
		return RoleChange{}, err
	}
	if err := writeRolePermissions(ctx, q, actor.TenantID, before, want); err != nil {
		return RoleChange{}, err
	}
	if _, err := q.UpdateRoleRow(ctx, store.UpdateRoleRowParams{ID: roleID, Name: name}); err != nil {
		return RoleChange{}, fmt.Errorf("sửa vai trò: %w", err)
	}
	after, err := getRole(ctx, tx, roleID)
	if err != nil {
		return RoleChange{}, err
	}
	return RoleChange{Before: before, After: after}, nil
}

// beginRoleWrite: phần đầu của sửa vai trò — quyền identity.roles.manage, chuẩn hóa đầu vào, quyền của
// actor đọc lại trong transaction.
func beginRoleWrite(ctx context.Context, q *store.Queries, actor AuthUser, in RoleInput) (string, []Permission, AuthUser, error) {
	if !Can(actor, permRolesManage, nil) {
		return "", nil, AuthUser{}, ErrGrantExceedsActor
	}
	name, want, err := normalizeRoleInput(in)
	if err != nil {
		return "", nil, AuthUser{}, err
	}
	fresh, err := checkRolesManager(ctx, q, actor)
	if err != nil {
		return "", nil, AuthUser{}, err
	}
	return name, want, fresh, nil
}

// checkRolesManager: actor có identity.roles.manage theo AuthUser của yêu cầu và theo grant đọc lại trong transaction
// (actor vừa bị khóa → ErrLocked, vừa bị hạ quyền → ErrGrantExceedsActor). Trả AuthUser đọc lại.
func checkRolesManager(ctx context.Context, q *store.Queries, actor AuthUser) (AuthUser, error) {
	if !Can(actor, permRolesManage, nil) {
		return AuthUser{}, ErrGrantExceedsActor
	}
	u, err := q.GetStaffUser(ctx, actor.UserID)
	if errors.Is(err, pgx.ErrNoRows) {
		return AuthUser{}, ErrLocked
	}
	if err != nil {
		return AuthUser{}, fmt.Errorf("đọc lại người thao tác: %w", err)
	}
	if u.Status != statusActive {
		return AuthUser{}, ErrLocked
	}
	fresh, err := withAccess(ctx, q, actor)
	if err != nil {
		return AuthUser{}, err
	}
	if !Can(fresh, permRolesManage, nil) {
		return AuthUser{}, ErrGrantExceedsActor
	}
	return fresh, nil
}

// lockRole khóa dòng vai trò FOR UPDATE và kiểm: có (ErrRoleNotFound), không phải owner (ErrOwnerRoleLocked), chưa lưu
// trữ (ErrRoleArchived), version khớp (ErrVersionConflict). Trả vai trò (kèm quyền) đọc sau khi khóa.
func lockRole(ctx context.Context, tx pgx.Tx, q *store.Queries, roleID uuid.UUID, version int64) (RoleRow, error) {
	row, err := q.LockRole(ctx, roleID)
	if errors.Is(err, pgx.ErrNoRows) {
		return RoleRow{}, ErrRoleNotFound
	}
	if err != nil {
		return RoleRow{}, fmt.Errorf("khóa vai trò: %w", err)
	}
	switch {
	case row.Key == RoleKeyOwner:
		return RoleRow{}, ErrOwnerRoleLocked
	case row.Status == roleStatusArchived:
		return RoleRow{}, ErrRoleArchived
	case row.Version != version:
		return RoleRow{}, ErrVersionConflict
	}
	return getRole(ctx, tx, roleID)
}

// getRole đọc một vai trò (kèm quyền, số người giữ) theo mã; không có → ErrRoleNotFound.
func getRole(ctx context.Context, tx pgx.Tx, roleID uuid.UUID) (RoleRow, error) {
	return findRole(ctx, tx, ErrRoleNotFound, func(r RoleRow) bool { return r.ID == roleID })
}

// findRole đọc vai trò đầu tiên thỏa match; không có → missing.
func findRole(ctx context.Context, tx pgx.Tx, missing error, match func(RoleRow) bool) (RoleRow, error) {
	roles, err := ListRoles(ctx, tx)
	if err != nil {
		return RoleRow{}, err
	}
	i := slices.IndexFunc(roles, match)
	if i < 0 {
		return RoleRow{}, missing
	}
	return roles[i], nil
}

// checkRoleName: không vai trò đang dùng nào khác except có cùng tên (không phân biệt hoa thường). Vai trò đã lưu trữ
// không tính: vai trò Kế toán của mô hình cũ trùng tên nhóm Kế toán.
func checkRoleName(ctx context.Context, tx pgx.Tx, name string, except uuid.UUID) error {
	roles, err := ListRoles(ctx, tx)
	if err != nil {
		return err
	}
	for _, r := range roles {
		if r.ID != except && r.Status != roleStatusArchived && strings.EqualFold(strings.TrimSpace(r.Name), name) {
			return ErrRoleNameTaken
		}
	}
	return nil
}

// normalizeRoleInput: tên bỏ khoảng trắng hai đầu (1–100 ký tự, không ký tự điều khiển); quyền bỏ trùng, sắp, đều có
// trong Permissions.
func normalizeRoleInput(in RoleInput) (string, []Permission, error) {
	name := strings.TrimSpace(in.Name)
	if name == "" || utf8.RuneCountInString(name) > maxRoleName || !utf8.ValidString(name) ||
		strings.ContainsFunc(name, unicode.IsControl) || len(in.Permissions) > maxRolePermissions {
		return "", nil, ErrInvalidInput
	}
	want := slices.Clone(in.Permissions)
	for _, p := range want {
		// Quyền web.* chỉ khóa dịch vụ giữ (ServiceKeyPermissions), vai trò nhân viên không nhận.
		if !IsKnown(p) || IsServiceKeyPermission(p) {
			return "", nil, ErrUnknownPermission
		}
	}
	slices.Sort(want)
	return name, nonNil(slices.Compact(want)), nil
}

// canChangePermissions: mọi quyền thêm vào vai trò thỏa addsWithin, mọi quyền gỡ khỏi vai trò thỏa Can(actor, p, all). Quyền lạ còn sót trong database (không có trong Permissions) không cho ai gì nên gỡ tự do.
func canChangePermissions(actor AuthUser, before, after []Permission) bool {
	all := Scope{Type: ScopeAll}
	for _, p := range before {
		if !slices.Contains(after, p) && IsKnown(p) && !Can(actor, p, &all) {
			return false
		}
	}
	return addsWithin(actor, before, after)
}

// PermissionInfo mô tả một quyền cho màn soạn vai trò: nhóm, nhãn tiếng Việt và loại phạm vi ("none": toàn shop từ
// gán bất kỳ; "shop": quyền quản trị, chỉ hiệu lực khi gán toàn shop; "warehouse", "page": theo kho, theo Page).
type PermissionInfo struct {
	Key       Permission
	ScopeType string
	Group     string
	Label     string
}

// Nhóm quyền theo thứ tự hiện trên màn Vai trò (mockup docs/mockups/m1/vai-tro.html).
const (
	groupCatalog   = "Sản phẩm"
	groupInventory = "Kho"
	groupOrder     = "Đơn hàng"
	groupShipping  = "Vận chuyển và tiền"
	groupCustomer  = "Khách hàng"
	groupChat      = "Hội thoại"
	groupPromo     = "Khuyến mại, báo cáo, cộng tác viên"
	groupFiles     = "Tệp"
	groupSystem    = "Hệ thống"
	groupAdmin     = "Quản trị"
)

func permissionGroups() []string {
	return []string{
		groupCatalog, groupInventory, groupOrder, groupShipping, groupCustomer, groupChat, groupPromo, groupFiles,
		groupSystem, groupAdmin,
	}
}

// permissionLabels là bảng nhãn của mọi quyền: nhóm, nhãn, đích của quyền theo đích (warehouse, page). Quyền mới của
// mốc sau thêm một dòng ở đây (test TestPermissionCatalog_Complete đỏ khi thiếu).
func permissionLabels() map[Permission][3]string {
	labels := map[Permission][3]string{
		"catalog.read":               {groupCatalog, "Xem sản phẩm", ""},
		"catalog.manage":             {groupCatalog, "Mở màn sửa sản phẩm", ""},
		"catalog.import":             {groupCatalog, "Nhập sản phẩm từ Excel", ""},
		"inventory.read":             {groupInventory, "Xem kho, nhà cung cấp, lịch sử tồn", ScopeWarehouse},
		"inventory.documents.create": {groupInventory, "Soạn phiếu kho", ScopeWarehouse},
		"inventory.documents.post":   {groupInventory, "Ghi sổ phiếu kho", ScopeWarehouse},
		"inventory.stocktake":        {groupInventory, "Đếm kiểm kho", ScopeWarehouse},
		"inventory.stocktake.apply":  {groupInventory, "Áp dụng kiểm kho", ScopeWarehouse},
		"inventory.suppliers.manage": {groupInventory, "Quản lý nhà cung cấp", ""},
		"order.create":               {groupOrder, "Lên đơn", ""},
		"order.read":                 {groupOrder, "Xem đơn", ""},
		"order.update":               {groupOrder, "Sửa đơn", ""},
		"order.confirm":              {groupOrder, "Xác nhận đơn", ""},
		"order.cancel":               {groupOrder, "Hủy đơn, đặt trạng thái chờ khách", ""},
		"order.discount.approve":     {groupOrder, "Duyệt giảm giá vượt ngưỡng", ""},
		"order.return":               {groupOrder, "Tạo phiếu trả, đổi hàng", ""},
		"order.return.receive":       {groupOrder, "Nhận hàng trả về kho", ""},
		"order.duplicates.resolve":   {groupOrder, "Xử lý đơn trùng", ""},
		"order.settings.manage":      {groupOrder, "Cài đặt đơn", ""},
		"order.web_intake.manage":    {groupOrder, "Tạm dừng, mở lại nhận đơn web", ""},
		"order.requests.read":        {groupOrder, "Xem yêu cầu về đơn của khách", ""},
		"order.requests.manage":      {groupOrder, "Trả lời, xử lý yêu cầu về đơn", ""},
		"customer.read":              {groupCustomer, "Xem danh sách khách hàng", ""},
		"customer.write":             {groupCustomer, "Sửa hồ sơ khách", ""},
		"customer.merge":             {groupCustomer, "Gộp khách, hoàn tác gộp", ""},
		"customer.import":            {groupCustomer, "Nhập khách từ Excel", ""},
		"customer.tags.manage":       {groupCustomer, "Quản lý nhãn khách", ""},
		"customer.feedback.read":     {groupCustomer, "Xem góp ý của khách", ""},
		"customer.feedback.manage":   {groupCustomer, "Đổi trạng thái, ghi chú góp ý của khách", ""},
		"promotion.read":             {groupPromo, "Xem mã giảm giá", ""},
		"promotion.manage":           {groupPromo, "Tạo, sửa mã giảm giá và đợt mã", ""},
		"promotion.loyalty.manage":   {groupPromo, "Cài đặt tích điểm, cấp độ khách hàng", ""},
		"customer.points.adjust":     {groupCustomer, "Tặng, trừ điểm của khách", ""},
		"promotion.birthday.manage":  {groupPromo, "Cài đặt quà sinh nhật, tạo mã ngay, đánh dấu đã nhắn, xuất danh sách", ""},
		"promotion.flash.read":       {groupPromo, "Xem đợt flash sale", ""},
		"promotion.flash.manage":     {groupPromo, "Soạn đợt flash sale (tên, giờ, món, giá, số suất)", ""},
		"content.read":               {groupPromo, "Xem nội dung trang chủ website (banner)", ""},
		"content.manage":             {groupPromo, "Sửa nội dung trang chủ website (banner)", ""},
		"website.manage":             {groupPromo, "Cài đặt website", ""},
		"fulfillment.read":           {groupShipping, "Xem vận đơn", ScopeWarehouse},
		"fulfillment.ship":           {groupShipping, "Tạo vận đơn, giao hàng", ScopeWarehouse},
		// M3 (Task M3-04).
		"fulfillment.carrier_accounts.read":   {groupShipping, "Xem kết nối hãng vận chuyển", ""},
		"fulfillment.carrier_accounts.manage": {groupShipping, "Quản lý kết nối hãng, khóa API, địa chỉ lấy hàng", ""},
		"fulfillment.settings.manage":         {groupShipping, "Cài đặt vận chuyển", ""},
		"fulfillment.quote":                   {groupShipping, "So phí các hãng", ScopeWarehouse},
		"fulfillment.cancel":                  {groupShipping, "Hủy vận đơn, đổi hãng", ScopeWarehouse},
		"fulfillment.print":                   {groupShipping, "In tem, phiếu nhặt hàng", ScopeWarehouse},
		"fulfillment.pack":                    {groupShipping, "Đánh dấu đóng gói", ScopeWarehouse},
		"fulfillment.manual_status":           {groupShipping, "Cập nhật tay trạng thái vận đơn", ScopeWarehouse},
		"fulfillment.correct":                 {groupShipping, "Sửa sai vận đơn, giao một phần", ""},
		"fulfillment.callbacks.work":          {groupShipping, "Gọi lại khách giao thất bại", ""},
		"fulfillment.incidents.work":          {groupShipping, "Xử lý sự cố giao hàng", ""},
		"cash.cod.read":                       {groupShipping, "Xem tiền COD, bảng kê, khoản hoàn", ""},
		"cash.statements.import":              {groupShipping, "Nhập bảng kê COD", ""},
		"cash.statements.confirm":             {groupShipping, "Chốt bảng kê COD", ""},
		"cash.adjust":                         {groupShipping, "Điều chỉnh sổ COD", ""},
		"cash.refunds.record":                 {groupShipping, "Ghi phiếu chi hoàn tiền", ""},
		"cash.refunds.waive":                  {groupShipping, "Đóng khoản hoàn không hoàn tiền", ""},
		"inventory.aged.read":                 {groupInventory, "Xem hàng giữ quá hạn", ScopeWarehouse},
		"files.upload":                        {groupFiles, "Tải tệp lên", ""},
		"platform.files.manage":               {groupFiles, "Kiểm tệp, tạo lại cỡ ảnh", ""},
		"realtime.subscribe":                  {groupSystem, "Nhận cập nhật tức thì", ""},
		"platform.health.read":                {groupSystem, "Xem sức khỏe hệ thống", ""},
		"platform.jobs.manage":                {groupSystem, "Xử lý việc nền hỏng", ""},
		"audit.read":                          {groupSystem, "Xem nhật ký thao tác", ""},
		"identity.users.manage":               {groupAdmin, "Quản lý nhân viên", ""},
		"identity.roles.manage":               {groupAdmin, "Quản lý vai trò", ""},
		"identity.service_keys.manage":        {groupAdmin, "Quản lý khóa cho website", ""},
		"identity.view_limits.manage":         {groupAdmin, "Phân quyền xem dữ liệu", ""},
	}
	maps.Copy(labels, chatPermissionLabels())
	maps.Copy(labels, carePermissionLabels())
	maps.Copy(labels, reportPermissionLabels())
	maps.Copy(labels, launchPermissionLabels())
	maps.Copy(labels, splitPermissionLabels())
	maps.Copy(labels, splitStockPermissionLabels())
	maps.Copy(labels, invoicePermissionLabels())
	return labels
}

// invoicePermissionLabels là nhãn của quyền Hóa đơn điện tử (HD-1, HD-2) và thu tiền khách (phiếu thu, thanh toán
// trực tuyến TT-3); quyền mới của hai phần này thêm dòng ở đây.
func invoicePermissionLabels() map[Permission][3]string {
	return map[Permission][3]string{
		"invoice.settings.manage": {groupShipping, "Cài đặt hóa đơn điện tử", ""},
		"invoice.product.manage":  {groupShipping, "Danh sách sản phẩm xuất hóa đơn điện tử", ""},
		"invoice.read":            {groupShipping, "Danh sách hóa đơn điện tử", ""},
		"invoice.draft.create":    {groupShipping, "Tạo hóa đơn điện tử nháp", ""},
		"invoice.draft.delete":    {groupShipping, "Xóa hóa đơn điện tử nháp", ""},
		"invoice.issue":           {groupShipping, "Phát hành hóa đơn điện tử", ""},
		"payment.settings.manage": {groupShipping, "Cài đặt thanh toán trực tuyến, tài khoản nhận tiền", ""},
		"cash.payments.record":    {groupShipping, "Ghi phiếu thu, cọc", ""},
	}
}

// targetTypes là đích của từng quyền theo đích (warehouse, page), lấy từ bảng nhãn một lần.
var targetTypes = sync.OnceValue(func() map[Permission]string { //nolint:gochecknoglobals // bảng hằng dựng một lần
	out := map[Permission]string{}
	for p, l := range permissionLabels() {
		if l[2] != "" {
			out[p] = l[2]
		}
	}
	return out
})

// targetType trả đích của quyền p: ScopeWarehouse, ScopePage; rỗng khi p không kiểm theo đích.
func targetType(p Permission) string { return targetTypes()[p] }

// chatPermissionLabels là nhãn của quyền Hộp chat, Live, kết nối Page (M4, Task 143).
func chatPermissionLabels() map[Permission][3]string {
	return map[Permission][3]string{
		"conversation.read":     {groupChat, "Xem hội thoại", ScopePage},
		"conversation.reply":    {groupChat, "Trả lời khách, comment, ghi chú, nhắc việc", ScopePage},
		"conversation.assign":   {groupChat, "Giao hội thoại cho nhân viên", ScopePage},
		"conversation.settings": {groupChat, "Cài đặt hộp chat: nhãn, mẫu trả lời, tự động", ScopePage},
		"live.operate":          {groupChat, "Chốt đơn từ comment Live", ScopePage},
		"channel.manage":        {groupChat, "Kết nối Page, bật gửi thật", ""},
	}
}

// carePermissionLabels là nhãn của quyền chăm sóc khách.
func carePermissionLabels() map[Permission][3]string {
	return map[Permission][3]string{
		"customer.care.read":   {groupCustomer, "Xem việc và lịch sử chăm sóc", ""},
		"customer.care.work":   {groupCustomer, "Làm việc, ghi kết quả chăm sóc", ""},
		"customer.care.manage": {groupCustomer, "Sửa kịch bản, nhóm khách và phản hồi chăm sóc", ""},
	}
}

// reportPermissionLabels là nhãn của quyền báo cáo, xuất tệp.
func reportPermissionLabels() map[Permission][3]string {
	return map[Permission][3]string{
		// M6 (Task 225).
		"report.sales.read":     {groupPromo, "Xem báo cáo bán hàng", ScopePage},
		"report.inventory.read": {groupPromo, "Xem báo cáo tồn kho", ScopeWarehouse},
		"report.export":         {groupPromo, "Xuất báo cáo ra Excel", ""},
		"report.exports.manage": {groupPromo, "Xem, tải tệp xuất của mọi người", ""},
		"customer.export":       {groupCustomer, "Xuất danh sách khách ra Excel", ""},
	}
}

// splitPermissionLabels là nhãn của các khóa tách theo dòng của bảng tích (PQ-1).
func splitPermissionLabels() map[Permission][3]string {
	return map[Permission][3]string{
		"order.copy":               {groupOrder, "Sao chép đơn", ""},
		"order.note":               {groupOrder, "Thêm ghi chú đơn", ""},
		"order.discount":           {groupOrder, "Tự sửa chiết khấu", ""},
		"order.price":              {groupOrder, "Sửa giá sản phẩm khi lên, sửa đơn", ""},
		"pos.sell":                 {groupOrder, "Bán tại quầy: lập và xem hóa đơn", ""},
		"pos.shift":                {groupOrder, "Kết ca: mở ca, chi phí, kết ca, lịch sử", ""},
		"pos.return":               {groupOrder, "Trả hàng tại quầy: lập và xem phiếu trả", ""},
		"order.deleted.read":       {groupOrder, "Xem đơn đã xóa", ""},
		"order.return.read":        {groupOrder, "Xem phiếu trả hàng", ""},
		"customer.detail":          {groupCustomer, "Xem chi tiết khách hàng", ""},
		"customer.create":          {groupCustomer, "Thêm khách hàng", ""},
		"customer.delete":          {groupCustomer, "Xóa, khôi phục khách hàng", ""},
		"customer.phone.read":      {groupCustomer, "Hiển thị số điện thoại khách hàng", ""},
		"report.revenue.read":      {groupPromo, "Xem báo cáo doanh thu", ""},
		"report.order_status.read": {groupPromo, "Xem báo cáo trạng thái đơn hàng", ""},
		"report.source.read":       {groupPromo, "Xem báo cáo theo nguồn", ""},
		"report.channel.read":      {groupPromo, "Xem báo cáo theo kênh bán", ""},
		"report.best_sellers.read": {groupPromo, "Xem báo cáo bán chạy", ""},
	}
}

// splitStockPermissionLabels là nhãn của các khóa tách theo dòng của bảng tích (PQ-2).
func splitStockPermissionLabels() map[Permission][3]string {
	return map[Permission][3]string{
		"catalog.detail":                      {groupCatalog, "Xem chi tiết sản phẩm", ""},
		"catalog.create":                      {groupCatalog, "Thêm sản phẩm", ""},
		"catalog.update":                      {groupCatalog, "Sửa thông tin, mẫu mã sản phẩm", ""},
		"catalog.status":                      {groupCatalog, "Đổi trạng thái sản phẩm", ""},
		"catalog.delete":                      {groupCatalog, "Xóa, khôi phục sản phẩm", ""},
		"catalog.image.upload":                {groupCatalog, "Thêm ảnh sản phẩm", ""},
		"catalog.image.delete":                {groupCatalog, "Xóa ảnh sản phẩm", ""},
		"catalog.attribute.manage":            {groupCatalog, "Quản lý thuộc tính", ""},
		"catalog.attribute_value.manage":      {groupCatalog, "Quản lý giá trị thuộc tính", ""},
		"catalog.category.manage":             {groupCatalog, "Quản lý danh mục sản phẩm", ""},
		"catalog.brand.manage":                {groupCatalog, "Quản lý thương hiệu sản phẩm", ""},
		"catalog.wholesale.read":              {groupCatalog, "Xem, sửa giá sỉ", ""},
		"catalog.log.read":                    {groupCatalog, "Xem lịch sử sửa sản phẩm", ""},
		"inventory.balance.read":              {groupInventory, "Xem sản phẩm tồn kho", ScopeWarehouse},
		"inventory.documents.read":            {groupInventory, "Xem danh sách phiếu xuất nhập kho", ScopeWarehouse},
		"inventory.documents.detail":          {groupInventory, "Xem chi tiết phiếu xuất nhập kho", ScopeWarehouse},
		"inventory.stocktake.read":            {groupInventory, "Xem phiếu kiểm kho", ScopeWarehouse},
		"inventory.move_lines.read":           {groupInventory, "Xem sản phẩm xuất nhập kho", ScopeWarehouse},
		"inventory.receipt.create":            {groupInventory, "Thêm phiếu nhập nhà cung cấp", ScopeWarehouse},
		"inventory.supplier_return.create":    {groupInventory, "Thêm phiếu trả nhà cung cấp", ScopeWarehouse},
		"inventory.documents.update":          {groupInventory, "Sửa phiếu xuất nhập kho", ScopeWarehouse},
		"inventory.supplier_documents.update": {groupInventory, "Sửa phiếu nhập, trả nhà cung cấp", ScopeWarehouse},
		"inventory.documents.note":            {groupInventory, "Sửa ghi chú phiếu xuất nhập kho", ScopeWarehouse},
		"inventory.documents.delete":          {groupInventory, "Xóa phiếu xuất nhập kho", ScopeWarehouse},
		"inventory.move_lines.update":         {groupInventory, "Sửa sản phẩm trong phiếu xuất nhập kho", ScopeWarehouse},
		"inventory.move_lines.delete":         {groupInventory, "Xóa sản phẩm khỏi phiếu xuất nhập kho", ScopeWarehouse},
		"order.source.manage":                 {groupOrder, "Quản lý nguồn đơn", ""},
	}
}

// affiliatePermissionLabels là nhãn của quyền module CTV (Task 282).
func affiliatePermissionLabels() map[Permission][3]string {
	return map[Permission][3]string{
		"affiliate.read":                 {groupPromo, "Xem CTV, hoa hồng, kỳ chi, báo cáo CTV", ""},
		"affiliate.manage":               {groupPromo, "Tạo, xác thực, duyệt, tạm dừng CTV; nhập hồ sơ nhận tiền", ""},
		"affiliate.attribution.manage":   {groupPromo, "Xử lý đơn tạm giữ, gắn CTV cho đơn chưa giao", ""},
		"affiliate.attribution.override": {groupPromo, "Đổi CTV của đơn đã giao, hủy, hoàn", ""},
		"affiliate.attribution.release":  {groupPromo, "Cho tính đơn tạm giữ, duyệt đề nghị gắn, đổi CTV", ""},
		"affiliate.rules.manage":         {groupPromo, "Soạn quy tắc hoa hồng", ""},
		"affiliate.rules.approve":        {groupPromo, "Duyệt, ngừng quy tắc hoa hồng", ""},
		"affiliate.adjust":               {groupPromo, "Điều chỉnh sổ hoa hồng có lý do", ""},
		"affiliate.payout.prepare":       {groupPromo, "Lập, làm mới, hủy kỳ chi hoa hồng", ""},
		"affiliate.payout.approve":       {groupPromo, "Duyệt kỳ chi, ghi đã trả, duyệt hồ sơ nhận tiền", ""},
		"affiliate.payout_profile.read":  {groupPromo, "Xem số tài khoản, giấy tờ CTV đầy đủ (có nhật ký)", ""},
		"affiliate.settings.manage":      {groupPromo, "Cài đặt chương trình CTV, điều khoản, thuế", ""},
	}
}

// launchPermissionLabels là nhãn của quyền phần khởi động M7 (Task 260), quyền tự gửi hãng (Task 580), quyền xem giá
// nhập, giá vốn (SP-2) và quyền CTV (Task 282, affiliatePermissionLabels).
func launchPermissionLabels() map[Permission][3]string {
	out := map[Permission][3]string{
		"catalog.cost.read":              {groupCatalog, "Xem giá nhập, giá vốn", ""},
		"catalog.launch.publish":         {groupCatalog, "Hiện, ẩn sản phẩm hàng loạt (mở bán)", ""},
		"inventory.stocktake.opening":    {groupInventory, "Kiểm kho mở sổ", ScopeWarehouse},
		"inventory.legacy_return.create": {groupInventory, "Nhập hàng hoàn của đơn cũ", ScopeWarehouse},
		"fulfillment.unmatched.read":     {groupShipping, "Xem sự kiện hãng của đơn ngoài hệ thống", ""},
		"conversation.t2.read":           {groupChat, "Xem báo cáo đối chiếu tin (chạy chỉ xem)", ScopePage},
		"channel.golive":                 {groupChat, "Mở gửi Page, trả Page về chỉ xem", ScopePage},
		"order.fallback.import":          {groupOrder, "Tải mẫu, nhập lại bảng tính đơn dự phòng", ""},
		"order.delete":                   {groupOrder, "Xóa đơn (không khôi phục)", ""},
		"shop.settings.manage":           {groupSystem, "Cài đặt chung: thông tin shop", ""},
		"print.templates.read":           {groupSystem, "Xem lịch sử mẫu in", ""},
		"print.templates.manage":         {groupSystem, "Sửa mẫu in", ""},
		"reporting.launch.read":          {groupPromo, "Xem báo cáo sẵn sàng, đêm mở, theo dõi sau mở", ""},
		"reporting.launch.run":           {groupPromo, "Chạy các bước của đêm mở", ""},
		"reporting.launch.decide":        {groupPromo, "Quyết đi/dừng, mở bán đêm mở", ""},
		// Tự gửi hãng (Task 580).
		"fulfillment.auto_dispatch.manage":  {groupShipping, "Cài đặt tự gửi hãng, xem nhật ký đổi cài đặt", ""},
		"fulfillment.auto_dispatch.go_live": {groupShipping, "Bật tự gửi hãng thật (hết chạy thử bóng)", ""},
	}
	maps.Copy(out, affiliatePermissionLabels())
	return out
}

// PermissionCatalog trả mọi quyền của Permissions kèm nhóm, nhãn, loại phạm vi; sắp theo nhóm (thứ tự của màn) rồi theo
// thứ tự trong Permissions. Quyền thiếu nhãn có Group, Label rỗng (test bắt).
func PermissionCatalog() []PermissionInfo {
	labels := permissionLabels()
	groups := permissionGroups()
	out := make([]PermissionInfo, 0, len(Permissions))
	for _, d := range Permissions {
		l := labels[d.Key]
		scope := "none"
		switch d.Scope {
		case ScopeShop:
			scope = "shop"
		case ScopeByTarget:
			scope = l[2]
		case ScopeNone:
		}
		out = append(out, PermissionInfo{Key: d.Key, ScopeType: scope, Group: l[0], Label: l[1]})
	}
	slices.SortStableFunc(out, func(a, b PermissionInfo) int {
		return cmp.Compare(groupRank(groups, a.Group), groupRank(groups, b.Group))
	})
	return out
}

func groupRank(groups []string, g string) int {
	if i := slices.Index(groups, g); i >= 0 {
		return i
	}
	return len(groups)
}
