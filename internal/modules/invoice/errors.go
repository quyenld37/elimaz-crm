// Package invoice là module Hóa đơn điện tử (docs/plan/hoa-don-dien-tu.md, docs/plan/ky-thuat/hoa-don-dien-tu-may-chu.md):
// cài đặt, pháp nhân, tên xuất hóa đơn, hóa đơn sinh từ đơn hàng và gửi hãng hóa đơn.
package invoice

import (
	"errors"
	"fmt"
)

// Lỗi nghiệp vụ của hóa đơn điện tử; đổi sang mã HTTP ở internal/httpapi/errors_invoice.go.
var (
	// ErrVersionConflict: version gửi lên không khớp bản đang lưu.
	ErrVersionConflict = errors.New("invoice: version không khớp")
	// ErrSettingOutOfRange: một ô cài đặt sai luật; lỗi cụ thể là *SettingOutOfRangeError (tên ô).
	ErrSettingOutOfRange = errors.New("invoice: cài đặt ngoài khoảng cho phép")
)

// SettingOutOfRangeError là chi tiết của ErrSettingOutOfRange: tên ô (như trong hợp đồng API).
type SettingOutOfRangeError struct {
	Field string
}

func (e *SettingOutOfRangeError) Error() string {
	return fmt.Sprintf("invoice: cài đặt %s ngoài khoảng cho phép", e.Field)
}

// Is cho errors.Is(err, ErrSettingOutOfRange).
func (e *SettingOutOfRangeError) Is(target error) bool { return target == ErrSettingOutOfRange }
