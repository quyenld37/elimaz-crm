// Package promotion là mã giảm giá, đợt mã và lượt dùng mã (spec 05 mục 6; kế hoạch M2, Task M2-06, M2-14). Lượt mã
// chỉ đổi qua public API của gói này, trong transaction của bên gọi (đơn).
//
// Khi nào không dùng: module khác không đọc bảng promotion.* (đọc view promotion.coupons_v); không ghi SĐT gắn mã vào
// log, lỗi, sự kiện.
package promotion

import (
	"errors"
	"fmt"
)

// Lỗi nghiệp vụ của promotion (kế hoạch M2, Task M2-02 khai một lần; task sau chỉ dùng). Lớp HTTP đổi sang mã ở
// internal/httpapi/errors.go.
var (
	// ErrCouponRejected: mã không dùng được cho đơn này; lỗi cụ thể là *RejectError (kèm lý do).
	ErrCouponRejected = errors.New("promotion: mã không dùng được")
	// ErrCouponLockedAfterUse: mã đã có lượt dùng, chỉ được đổi tên, hạn cuối, số lượt tối đa, trạng thái.
	ErrCouponLockedAfterUse = errors.New("promotion: mã đã dùng, không đổi được điều kiện")
	// ErrMaxUsesBelowUsed: số lượt tối đa mới nhỏ hơn số lượt đã dùng.
	ErrMaxUsesBelowUsed = errors.New("promotion: số lượt tối đa nhỏ hơn số đã dùng")
	// ErrCodeTaken: đã có mã cùng chữ (không phân biệt hoa thường) trong shop.
	ErrCodeTaken = errors.New("promotion: mã đã có")
	// ErrNotFound: không có mã hay đợt mã này trong shop (Task M2-14, Q-T71-2).
	ErrNotFound = errors.New("promotion: không có")
	// ErrVersionConflict: mã đã bị người khác sửa (version gửi lên đã cũ).
	ErrVersionConflict = errors.New("promotion: version đã đổi")
	// ErrInvalidInput: điều khoản, mã, đợt mã hay khách gắn mã không hợp lệ.
	ErrInvalidInput = errors.New("promotion: đầu vào không hợp lệ")
	// ErrBatchConflict: website xin lô (purpose, tên) đã có với số lượng, điều khoản hay SĐT khác (Task 197).
	ErrBatchConflict = errors.New("promotion: đã có lô cùng tên với điều khoản khác")
	// ErrBatchManagedByWebsite: đợt do website tạo (quà sinh nhật, mã nhập): nhân viên không sửa, không xóa (KM-2).
	ErrBatchManagedByWebsite = errors.New("promotion: đợt mã do website quản lý")
	// ErrRunInProgress: một lượt phát quà sinh nhật khác của shop đang chạy (Task 468).
	ErrRunInProgress = errors.New("promotion: lượt phát quà sinh nhật khác đang chạy")
	// ErrInvalidGiftSettings: cài đặt quà sinh nhật ngoài giới hạn (mệnh giá, đơn tối thiểu, số ngày; Task 468).
	ErrInvalidGiftSettings = errors.New("promotion: cài đặt quà sinh nhật không hợp lệ")
	// ErrSettingOutOfRange: cài đặt tích điểm ngoài khoảng; lỗi cụ thể là *SettingOutOfRangeError (tên ô).
	ErrSettingOutOfRange = errors.New("promotion: cài đặt ngoài khoảng cho phép")
	// ErrPointsInsufficient: khách không đủ điểm để trừ; lỗi cụ thể là *PointsInsufficientError (số đang có).
	ErrPointsInsufficient = errors.New("promotion: khách không đủ điểm")
	// ErrPointsDisabled: chương trình tích điểm đang tắt, đơn không tiêu điểm được.
	ErrPointsDisabled = errors.New("promotion: chương trình tích điểm đang tắt")
	// ErrPointsBelowMin: số điểm tiêu dưới mức tối thiểu của cài đặt.
	ErrPointsBelowMin = errors.New("promotion: số điểm tiêu dưới mức tối thiểu")
	// ErrPointsOverLimit: tiền giảm do tiêu điểm quá phần trăm tiền hàng cho phép; lỗi cụ thể là *PointsOverLimitError.
	ErrPointsOverLimit = errors.New("promotion: tiêu điểm quá mức của đơn")
)

// Reason là lý do mã bị từ chối (CouponRejectReason của hợp đồng API).
type Reason string

// Lý do từ chối mã (kế hoạch M2, Task M2-06).
const (
	ReasonNotFound      Reason = "not_found"
	ReasonDisabled      Reason = "disabled"
	ReasonNotStarted    Reason = "not_started"
	ReasonExpired       Reason = "expired"
	ReasonExhausted     Reason = "exhausted"
	ReasonMinSubtotal   Reason = "min_subtotal"
	ReasonChannel       Reason = "channel"
	ReasonBoundOther    Reason = "bound_other"
	ReasonCustomerLimit Reason = "customer_limit"
	ReasonSeller        Reason = "seller"
	// ReasonZeroDiscount: mã đạt mọi luật nhưng phần giảm tính ra 0 đồng (Task 433, C-05): không áp, không tiêu lượt.
	ReasonZeroDiscount Reason = "zero_discount"
)

// RejectError là chi tiết của ErrCouponRejected.
type RejectError struct {
	Reason Reason
}

func (e *RejectError) Error() string {
	return fmt.Sprintf("promotion: mã bị từ chối (%s)", e.Reason)
}

// Is cho errors.Is(err, ErrCouponRejected).
func (e *RejectError) Is(target error) bool { return target == ErrCouponRejected }

// CodesTakenError là chi tiết của ErrCodeTaken khi tạo đợt mã tự nhập: tối đa 20 mã trùng nhau trong danh sách hoặc
// trùng mã có sẵn, theo thứ tự nhập.
type CodesTakenError struct {
	Codes []string
}

func (e *CodesTakenError) Error() string {
	return fmt.Sprintf("promotion: danh sách có mã trùng (kê %d mã)", len(e.Codes))
}

// Is cho errors.Is(err, ErrCodeTaken).
func (e *CodesTakenError) Is(target error) bool { return target == ErrCodeTaken }

// SettingOutOfRangeError là chi tiết của ErrSettingOutOfRange: tên ô (như trong hợp đồng API).
type SettingOutOfRangeError struct {
	Field string
}

func (e *SettingOutOfRangeError) Error() string {
	return fmt.Sprintf("promotion: cài đặt %s ngoài khoảng cho phép", e.Field)
}

// Is cho errors.Is(err, ErrSettingOutOfRange).
func (e *SettingOutOfRangeError) Is(target error) bool { return target == ErrSettingOutOfRange }

// PointsInsufficientError là chi tiết của ErrPointsInsufficient: số điểm khách đang có.
type PointsInsufficientError struct {
	Balance int
}

func (e *PointsInsufficientError) Error() string {
	return fmt.Sprintf("promotion: khách chỉ có %d điểm", e.Balance)
}

// Is cho errors.Is(err, ErrPointsInsufficient).
func (e *PointsInsufficientError) Is(target error) bool { return target == ErrPointsInsufficient }

// PointsOverLimitError là chi tiết của ErrPointsOverLimit: số điểm nhiều nhất đơn này tiêu được theo cài đặt hiện hành; 0:
// không tiêu được điểm nào (tiền hàng quá ít so với mức tối thiểu, chương trình tắt).
type PointsOverLimitError struct {
	MaxPoints int
}

func (e *PointsOverLimitError) Error() string {
	return fmt.Sprintf("promotion: đơn tiêu tối đa %d điểm", e.MaxPoints)
}

// Is cho errors.Is(err, ErrPointsOverLimit).
func (e *PointsOverLimitError) Is(target error) bool { return target == ErrPointsOverLimit }
