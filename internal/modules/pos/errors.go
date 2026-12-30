package pos

import "errors"

// Lỗi nghiệp vụ của quầy; đổi sang mã HTTP ở internal/httpapi/errors_pos.go.
var (
	// ErrInvalidInput: số tiền âm, chi phí bằng 0, thiếu lý do chi phí, chữ quá dài.
	ErrInvalidInput = errors.New("pos: dữ liệu không hợp lệ")
	// ErrShiftNotFound: không có ca này (hay ca của cửa hàng khác).
	ErrShiftNotFound = errors.New("pos: không có ca này")
	// ErrShiftAlreadyOpen: cửa hàng đang có một ca mở.
	ErrShiftAlreadyOpen = errors.New("pos: đang có ca mở")
	// ErrShiftClosed: ca đã kết, không ghi thêm được.
	ErrShiftClosed = errors.New("pos: ca đã kết")
	// ErrShiftChanged: tiền mặt cuối ca màn hình đang hiện khác số máy chủ vừa tính lại.
	ErrShiftChanged = errors.New("pos: số của ca vừa đổi")
	// ErrNoteRequired: tiền đếm được lệch với máy tính mà chưa ghi chú.
	ErrNoteRequired = errors.New("pos: tiền lệch phải có ghi chú")
)
