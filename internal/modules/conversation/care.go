package conversation

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/conversation/internal/care"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/realtime"
	"elimaz.com.vn/crm/internal/platform/settings"
)

// Chăm sóc khách, đợt 1 (docs/plan/cham-soc-khach.md). Hiện thực ở internal/care. Tên, SĐT, ghi chú trong các kiểu dưới
// đây là dữ liệu cá nhân.

type (
	// CareWriter ghi việc, kết quả, cờ và kịch bản chăm sóc khách.
	CareWriter = care.Writer
	// CareTask là một việc trong danh sách.
	CareTask = care.Task
	// CareTaskDetail là popup của một việc.
	CareTaskDetail = care.TaskDetail
	// CareTaskFilter là bộ lọc danh sách việc.
	CareTaskFilter = care.TaskFilter
	// CareTaskPage là một trang việc kèm số đếm.
	CareTaskPage = care.TaskPage
	// CareTaskInput là việc nhân viên tự thêm.
	CareTaskInput = care.TaskInput
	// CareCounts là số việc của ba nhóm: quá hạn, hôm nay, tuần này.
	CareCounts = care.Counts
	// CareStaff là một nhân viên ở ô lọc người làm.
	CareStaff = care.Staff
	// CareResult là một lần liên hệ khách.
	CareResult = care.Result
	// CareResultInput là nội dung ghi của một lần liên hệ.
	CareResultInput = care.ResultInput
	// CareSaved là kết quả vừa ghi, kèm có cần hỏi tạo yêu cầu đổi trả không.
	CareSaved = care.Saved
	// CareHistoryFilter là bộ lọc lịch sử chăm sóc.
	CareHistoryFilter = care.HistoryFilter
	// CareProfile là phần chăm sóc ở hồ sơ khách.
	CareProfile = care.Profile
	// CareCustomer là thẻ khách của một việc.
	CareCustomer = care.Customer
	// CareRules là các kịch bản và số lần liên hệ mỗi tuần.
	CareRules = care.Rules
	// CareRuleInput là nội dung sửa một kịch bản.
	CareRuleInput = care.RuleInput
	// CareReason là một phản hồi của khách.
	CareReason = care.Reason
	// CareChanges là số việc đổi trong một lượt chạy nền.
	CareChanges = care.Changes
)

// TopicCare là chủ đề báo hiệu của Chăm sóc khách.
const TopicCare = care.Topic

// Lỗi của Chăm sóc khách (xem care).
var (
	ErrCareInvalid      = care.ErrInvalidInput
	ErrCareNotFound     = care.ErrNotFound
	ErrCareTaskDone     = care.ErrTaskDone
	ErrCareTaskExists   = care.ErrTaskExists
	ErrCareDoNotContact = care.ErrDoNotContact
	ErrCareNoAds        = care.ErrNoAds
	ErrCareResultLocked = care.ErrResultLocked
	ErrCareReasonExists = care.ErrReasonExists
	// ErrCareSettingsConflict: hai người lưu kịch bản hay phản hồi cùng lúc.
	ErrCareSettingsConflict = settings.ErrVersionConflict
)

// ListCareTasks trả một trang việc đang mở kèm số việc của ba nhóm.
func ListCareTasks(ctx context.Context, tx pgx.Tx, u identity.AuthUser, f CareTaskFilter, now time.Time) (CareTaskPage, error) {
	return care.ListTasks(ctx, tx, u, f, now) //nolint:wrapcheck // sentinel của phần
}

// CountCareTasks đếm việc quá hạn và hôm nay.
func CountCareTasks(ctx context.Context, tx pgx.Tx, now time.Time) (CareCounts, error) {
	return care.CountTasks(ctx, tx, now) //nolint:wrapcheck // phần đã bọc
}

// GetCareTask trả một việc trong popup làm việc.
func GetCareTask(ctx context.Context, tx pgx.Tx, u identity.AuthUser, id uuid.UUID, now time.Time) (CareTaskDetail, error) {
	return care.GetTask(ctx, tx, u, id, now) //nolint:wrapcheck // sentinel của phần
}

// TouchCareTask ghi u đang mở việc id.
func TouchCareTask(ctx context.Context, tx pgx.Tx, u identity.AuthUser, id uuid.UUID, now time.Time) error {
	return care.TouchTask(ctx, tx, u, id, now) //nolint:wrapcheck // sentinel của phần
}

// ListCareStaff trả người có ghi chăm sóc gần đây.
func ListCareStaff(ctx context.Context, tx pgx.Tx, now time.Time) ([]CareStaff, error) {
	return care.ListStaff(ctx, tx, now) //nolint:wrapcheck // phần đã bọc
}

// ListCareHistory trả một trang lịch sử chăm sóc.
func ListCareHistory(ctx context.Context, tx pgx.Tx, u identity.AuthUser, f CareHistoryFilter, now time.Time,
) ([]CareResult, *PageCursor, error) {
	return care.ListHistory(ctx, tx, u, f, now) //nolint:wrapcheck // sentinel của phần
}

// GetCareProfile trả phần chăm sóc trong hồ sơ khách.
func GetCareProfile(ctx context.Context, tx pgx.Tx, u identity.AuthUser, customerID uuid.UUID, now time.Time) (CareProfile, error) {
	return care.GetProfile(ctx, tx, u, customerID, now) //nolint:wrapcheck // sentinel của phần
}

// ListCareRules trả các kịch bản.
func ListCareRules(ctx context.Context, tx pgx.Tx) (CareRules, error) {
	return care.ListRules(ctx, tx) //nolint:wrapcheck // phần đã bọc
}

// UpdateCareRule sửa một kịch bản.
func UpdateCareRule(ctx context.Context, tx pgx.Tx, bus realtime.Bus, u identity.AuthUser, key string, in CareRuleInput,
	now time.Time,
) (CareRules, error) {
	return care.UpdateRule(ctx, tx, bus, u, key, in, now) //nolint:wrapcheck // sentinel của phần
}

// SetCareWeeklyMax đặt số lần liên hệ tối đa mỗi khách mỗi tuần.
func SetCareWeeklyMax(ctx context.Context, tx pgx.Tx, u identity.AuthUser, n int, requestID string, now time.Time) (CareRules, error) {
	return care.SetWeeklyMax(ctx, tx, u, n, requestID, now) //nolint:wrapcheck // sentinel của phần
}

// PreviewCareRule ước số việc mỗi tuần của một kịch bản.
func PreviewCareRule(ctx context.Context, tx pgx.Tx, key string, days int, now time.Time) (int, error) {
	return care.Preview(ctx, tx, key, days, now) //nolint:wrapcheck // sentinel của phần
}

// ListCareReasons trả các phản hồi của khách.
func ListCareReasons(ctx context.Context, tx pgx.Tx) ([]CareReason, error) {
	return care.ListReasons(ctx, tx) //nolint:wrapcheck // phần đã bọc
}

// SaveCareReason thêm hay sửa một phản hồi.
func SaveCareReason(ctx context.Context, tx pgx.Tx, bus realtime.Bus, u identity.AuthUser, in CareReason, requestID string,
	now time.Time,
) (CareReason, error) {
	return care.SaveReason(ctx, tx, bus, u, in, requestID, now) //nolint:wrapcheck // sentinel của phần
}

// OrderCareReasons xếp lại thứ tự phản hồi.
func OrderCareReasons(ctx context.Context, tx pgx.Tx, bus realtime.Bus, u identity.AuthUser, ids []string, requestID string,
	now time.Time,
) ([]CareReason, error) {
	return care.OrderReasons(ctx, tx, bus, u, ids, requestID, now) //nolint:wrapcheck // sentinel của phần
}

// RunCare chạy một lượt kịch bản của tenant (lịch conversation.care).
func RunCare(ctx context.Context, tx pgx.Tx, bus realtime.Bus, tenantID uuid.UUID, now time.Time) (CareChanges, error) {
	return care.Run(ctx, tx, bus, tenantID, now) //nolint:wrapcheck // phần đã bọc
}
