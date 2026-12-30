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
	// ErrEntityMissing là shop chưa có pháp nhân xuất hóa đơn.
	ErrEntityMissing = errors.New("invoice: chưa có pháp nhân xuất hóa đơn")
	// ErrProviderUnknown là hãng hóa đơn không bật ở máy chủ này.
	ErrProviderUnknown = errors.New("invoice: hãng hóa đơn không có")
	// ErrTaxCodeInvalid là mã số thuế không phải 10 hoặc 13 chữ số.
	ErrTaxCodeInvalid = errors.New("invoice: mã số thuế sai dạng")
	// ErrSeriesInvalid là ký hiệu hóa đơn không viết liền 6 đến 8 ký tự chữ hoa và số.
	ErrSeriesInvalid = errors.New("invoice: ký hiệu hóa đơn sai dạng")
	// ErrKeysMissing là tiến trình không có FIELD_ENC_KEYS mà cần niêm, mở mật khẩu hãng.
	ErrKeysMissing = errors.New("invoice: chưa cấu hình khóa mã hóa trường")
	// ErrNameTaken là tên xuất hóa đơn trùng tên đã có (không phân biệt hoa thường, khoảng trắng; có phân biệt dấu).
	ErrNameTaken = errors.New("invoice: tên xuất hóa đơn đã có")
	// ErrNameInactive là ghép sản phẩm vào tên xuất hóa đơn đã tắt.
	ErrNameInactive = errors.New("invoice: tên xuất hóa đơn đã tắt")
	// ErrNameNotFound là tên xuất hóa đơn không có trong shop.
	ErrNameNotFound = errors.New("invoice: không có tên xuất hóa đơn")
	// ErrVariantNotFound là sản phẩm (màu, size) cần ghép không có, đã xóa hoặc của người bán khác.
	ErrVariantNotFound = errors.New("invoice: không có sản phẩm cần ghép")
	// ErrInvoiceNotFound là hóa đơn không có trong shop (hoặc thuộc đơn người gọi không được xem).
	ErrInvoiceNotFound = errors.New("invoice: không có hóa đơn")
	// ErrOrderNotDelivered là đơn chưa ở trạng thái Thành công nên chưa tạo được hóa đơn.
	ErrOrderNotDelivered = errors.New("invoice: đơn chưa giao thành công")
	// ErrOrderBeforeStart là đơn tạo trước ngày bắt đầu áp dụng xuất hóa đơn (hoặc shop chưa chọn ngày).
	ErrOrderBeforeStart = errors.New("invoice: đơn tạo trước ngày áp dụng")
	// ErrOrderUnsupported là loại đơn không lập hóa đơn: đơn đổi, trả hoặc đơn bán lẻ tại cửa hàng.
	ErrOrderUnsupported = errors.New("invoice: loại đơn không lập hóa đơn")
	// ErrEntityInactive là pháp nhân đang tắt hoặc hãng chưa nhận tài khoản.
	ErrEntityInactive = errors.New("invoice: pháp nhân chưa dùng được")
	// ErrIssuedLocked là hóa đơn đang hoặc đã phát hành, không sửa, xóa, dựng lại được.
	ErrIssuedLocked = errors.New("invoice: hóa đơn đã phát hành")
	// ErrIssuingInProgress là còn hóa đơn Đang phát hành nên chưa đổi được hãng, mã số thuế của pháp nhân (lần hỏi lại
	// hãng phải hỏi đúng sổ của đơn vị đã gửi).
	ErrIssuingInProgress = errors.New("invoice: còn hóa đơn đang phát hành")
	// ErrNotIssued là hóa đơn chưa phát hành nên hãng chưa có tệp.
	ErrNotIssued = errors.New("invoice: hóa đơn chưa phát hành")
	// ErrProviderUnavailable là không lấy được tệp từ hãng (hãng không bật, không mở được tài khoản, hãng lỗi).
	ErrProviderUnavailable = errors.New("invoice: không lấy được tệp từ hãng")
	// ErrTooMany là lệnh nhiều dòng không có mã nào hoặc quá MaxBulk mã.
	ErrTooMany = errors.New("invoice: số hóa đơn của lệnh ngoài khoảng cho phép")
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
