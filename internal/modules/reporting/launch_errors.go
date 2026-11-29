package reporting

import "errors"

// Lỗi nghiệp vụ của sổ đêm mở (kế hoạch M7, Task 270). Lớp HTTP đổi sang mã ở errors_reports.go.
var (
	// ErrRunInProgress: đã có một lượt đang chạy (409 run_in_progress).
	ErrRunInProgress = errors.New("reporting: đang có lượt chạy đêm mở")
	// ErrStepOutOfOrder: bước trước chưa xong, hay bước không ở trạng thái làm được thao tác (409 step_out_of_order).
	ErrStepOutOfOrder = errors.New("reporting: bước sai thứ tự")
	// ErrStepNotSkippable: bước 2, 6, 7 không được bỏ qua (422 step_not_skippable).
	ErrStepNotSkippable = errors.New("reporting: bước không được bỏ qua")
	// ErrCheckpointNotPassed: mốc A hay B chưa có lần đánh giá đạt mới nhất (409 checkpoint_not_passed).
	ErrCheckpointNotPassed = errors.New("reporting: mốc chưa đạt")
	// ErrCheckpointStale: lần đạt mới nhất cũ hơn 30 phút (409 checkpoint_stale).
	ErrCheckpointStale = errors.New("reporting: kết quả mốc đã cũ")
	// ErrNotDecider: người gọi không phải người quyết của lượt (403 not_decider).
	ErrNotDecider = errors.New("reporting: không phải người quyết của lượt")
	// ErrLiveAlreadyCompleted: đã có lượt live hoàn tất (409 live_already_completed).
	ErrLiveAlreadyCompleted = errors.New("reporting: đêm mở thật đã hoàn tất")
	// ErrRunClosed: lượt đã dừng hay hoàn tất (409 run_closed).
	ErrRunClosed = errors.New("reporting: lượt chạy đã đóng")
	// ErrDeciderInvalid: người quyết không phải nhân viên đang hoạt động có reporting.launch.decide (422 decider_invalid).
	ErrDeciderInvalid = errors.New("reporting: người quyết không hợp lệ")
)

// ErrExitNotMet báo theo dõi sát chưa đủ tiêu chí kết thúc (chưa đủ 14 ngày, hay 7 ngày gần nhất chưa liền nhau đều xanh;
// 409 exit_not_met; Task 271).
var ErrExitNotMet = errors.New("reporting: chưa đủ tiêu chí kết thúc theo dõi")
