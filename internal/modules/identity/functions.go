package identity

import (
	_ "embed"
	"maps"
	"slices"
	"strconv"
	"strings"
	"sync"
)

// FunctionState là trạng thái một dòng của bảng tích.
type FunctionState string

// Trạng thái của dòng: tích được; chờ máy chủ (khóa chính chưa có trong Permissions); khóa (CRM chưa làm việc này).
const (
	FunctionReady   FunctionState = "ready"
	FunctionWaiting FunctionState = "waiting"
	FunctionLocked  FunctionState = "locked"
)

const permRealtime Permission = "realtime.subscribe"

// functionLevelRow là cấp của dòng chức năng; cấp 1 (module) và 2 (nhóm chức năng) là dòng tiêu đề, không có khóa.
const functionLevelRow = 3

// FunctionRow là một dòng của bảng tích (438 dòng của Nhanh và dòng CRM thêm). Key: khóa chính, không dòng nào trùng, ô
// tích đọc khóa này. With: khóa kèm, tự có khi dòng được tích. DefaultFor: khóa các nhóm được tích sẵn (kể cả ở dòng
// đang khóa: ô tích của Nhanh).
type FunctionRow struct {
	ID, ParentID, Name string
	Level              int
	State              FunctionState
	Key                Permission
	With               []Permission
	DefaultFor         []string
}

// functionsTSV sinh một lần từ docs/luong-nhanh/phan-quyen.md mục 7 và docs/plan/phan-quyen-bang-khop.md; ID không đổi về
// sau. Dòng tiêu đề để trống trạng thái: tính theo các dòng con.
//
//go:embed functions.tsv
var functionsTSV string

// loadFunctions đọc bảng một lần. Tệp nhúng sai cột là lỗi lập trình, mọi test của gói đỏ ngay.
var loadFunctions = sync.OnceValue(func() []FunctionRow { //nolint:gochecknoglobals // bảng hằng đọc một lần
	lines := strings.Split(strings.TrimSuffix(functionsTSV, "\n"), "\n")
	rows := make([]FunctionRow, 0, len(lines))
	for _, line := range lines[1:] {
		c := strings.Split(line, "\t")
		level, _ := strconv.Atoi(c[2]) //nolint:errcheck // cấp sai thành 0, TestFunctions_Shape bắt
		r := FunctionRow{
			ID: c[0], ParentID: c[1], Level: level, Name: c[3], State: FunctionState(c[4]), Key: Permission(c[5]),
			DefaultFor: strings.Fields(c[7]),
		}
		for _, p := range strings.Fields(c[6]) {
			r.With = append(r.With, Permission(p))
		}
		if r.State == FunctionReady && !IsKnown(r.Key) {
			r.State = FunctionWaiting
		}
		rows = append(rows, r)
	}
	for i, r := range rows {
		if r.Level < functionLevelRow {
			rows[i].State = headerState(rows, r.ID)
		}
	}
	return rows
})

// headerState: dòng tiêu đề tích được khi có dòng con tích được; không thì chờ khi có dòng con đang chờ; còn lại khóa.
func headerState(rows []FunctionRow, id string) FunctionState {
	state := FunctionLocked
	for _, r := range rows {
		if r.Level != functionLevelRow || !strings.HasPrefix(r.ID, id+"/") {
			continue
		}
		switch r.State {
		case FunctionReady:
			return FunctionReady
		case FunctionWaiting:
			state = FunctionWaiting
		case FunctionLocked:
		}
	}
	return state
}

// Functions trả mọi dòng của bảng tích theo thứ tự hiện (bản sao, bên gọi sửa được danh sách ngoài).
func Functions() []FunctionRow { return slices.Clone(loadFunctions()) }

// PermissionsOf trả quyền của một tập dòng được tích (mã dòng): khóa chính, khóa kèm của các dòng tích được, và
// "realtime.subscribe" (mọi nhân viên đều có). Đã sắp, không trùng. Mã lạ, dòng tiêu đề, dòng chờ hay khóa không cho gì.
func PermissionsOf(ticked []string) []Permission {
	set := map[Permission]bool{permRealtime: true}
	for _, r := range loadFunctions() {
		if r.Level != functionLevelRow || r.State != FunctionReady || !slices.Contains(ticked, r.ID) {
			continue
		}
		set[r.Key] = true
		for _, p := range r.With {
			set[p] = true
		}
	}
	return slices.Sorted(maps.Keys(set))
}

// TickedRows trả mã các dòng tích được có khóa chính trong perms, theo thứ tự hiện.
func TickedRows(perms []Permission) []string {
	out := []string{}
	for _, r := range loadFunctions() {
		if r.Level == functionLevelRow && r.State == FunctionReady && slices.Contains(perms, r.Key) {
			out = append(out, r.ID)
		}
	}
	return out
}

// Lý do một khóa chỉ chủ shop có (ADR-50).
const (
	ownerSystem    = "vận hành hệ thống, nhật ký, khóa của website"
	ownerLaunch    = "việc của đợt chuyển sang CRM"
	ownerSwitch    = "công tắc ảnh hưởng cả shop"
	ownerNoScreen  = "màn chưa mở"
	ownerBulk      = "nhập hàng loạt từ tệp"
	ownerRowLocked = "dòng tương ứng của bảng tích đang khóa"
	ownerNoRow     = "không dòng nào của bảng tích nói tới việc này"
	ownerMoney     = "tiền; chưa có dòng"
)

// ownerOnly là các khóa không thuộc dòng nào của bảng tích, kèm lý do: chỉ tài khoản chủ có, và người chuyển từ mô hình
// cũ còn giữ ở quyền riêng. Mở màn nào thì xếp dòng cho màn đó và bỏ khóa khỏi đây (TestPermissions_AllReachable).
func ownerOnly() map[Permission]string {
	return map[Permission]string{
		"platform.jobs.manage":              ownerSystem,
		"platform.health.read":              ownerSystem,
		"platform.files.manage":             ownerSystem,
		"audit.read":                        ownerSystem,
		"identity.service_keys.manage":      ownerSystem,
		"reporting.launch.read":             ownerLaunch,
		"reporting.launch.run":              ownerLaunch,
		"reporting.launch.decide":           ownerLaunch,
		"catalog.launch.publish":            ownerLaunch,
		"channel.golive":                    ownerLaunch,
		"conversation.t2.read":              ownerLaunch,
		"inventory.stocktake.opening":       ownerLaunch,
		"inventory.legacy_return.create":    ownerLaunch,
		"fulfillment.unmatched.read":        ownerLaunch,
		"fulfillment.auto_dispatch.manage":  ownerSwitch,
		"fulfillment.auto_dispatch.go_live": ownerSwitch,
		"order.web_intake.manage":           ownerSwitch,
		"order.fallback.import":             ownerSwitch,
		"content.read":                      ownerNoScreen,
		"content.manage":                    ownerNoScreen,
		"promotion.birthday.manage":         ownerNoScreen,
		"promotion.flash.read":              ownerNoScreen,
		"promotion.flash.manage":            ownerNoScreen,
		"catalog.import":                    ownerBulk,
		"customer.import":                   ownerBulk,
		"order.duplicates.resolve":          ownerRowLocked,
		"fulfillment.manual_status":         ownerRowLocked,
		"inventory.suppliers.manage":        ownerRowLocked,
		"live.operate":                      ownerRowLocked,
		"report.export":                     ownerRowLocked,
		"report.exports.manage":             ownerRowLocked,
		"customer.export":                   ownerRowLocked,
		"customer.merge":                    ownerNoRow,
		"customer.tags.manage":              ownerNoRow,
		"customer.feedback.read":            ownerNoRow,
		"customer.feedback.manage":          ownerNoRow,
		"order.discount.approve":            ownerNoRow,
		"order.requests.read":               ownerNoRow,
		"order.requests.manage":             ownerNoRow,
		"fulfillment.correct":               ownerNoRow,
		"fulfillment.callbacks.work":        ownerNoRow,
		"inventory.aged.read":               ownerNoRow,
		"cash.statements.import":            ownerMoney,
		"cash.statements.confirm":           ownerMoney,
		"cash.adjust":                       ownerMoney,
		"cash.payments.record":              ownerMoney,
		"cash.refunds.waive":                ownerMoney,
	}
}
