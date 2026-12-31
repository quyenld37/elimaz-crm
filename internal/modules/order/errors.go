package order

import (
	"errors"
	"fmt"

	"github.com/google/uuid"
)

// Lỗi nghiệp vụ của order. Lớp HTTP đổi sang mã ở internal/httpapi/errors.go. Mọi lỗi: bên gọi lùi transaction.
var (
	// ErrOutOfStock: một dòng không đủ hàng có thể bán; lỗi cụ thể là *OutOfStockError.
	ErrOutOfStock = errors.New("order: hết hàng")
	// ErrNotForSale: biến thể của người bán của đơn nhưng ngừng bán (hoặc mẫu ngừng bán, đã xóa; KH12).
	ErrNotForSale = errors.New("order: biến thể không bán được")
	// ErrMixedSellers: biến thể không thuộc người bán của đơn (của người bán khác, hoặc không có; KH14, ADR-29).
	ErrMixedSellers = errors.New("order: biến thể không thuộc người bán của đơn")
	// ErrTotalOverflow: tiền dòng, tạm tính hay tổng đơn vượt 9007199254740991 đồng.
	ErrTotalOverflow = errors.New("order: tổng tiền vượt giới hạn")
	// ErrInvalidInput: thiếu khóa, không có dòng, số lượng ≤ 0, phí âm, địa chỉ giao sai.
	ErrInvalidInput = errors.New("order: dữ liệu đơn không hợp lệ")
	// ErrDuplicateOrder: khóa nghiệp vụ idempotency_key đã có đơn (04 mục 5.5).
	ErrDuplicateOrder = errors.New("order: khóa tạo đơn đã được dùng")
	// ErrNotFound: không có đơn, hoặc của người bán, tenant khác (không cho biết là có).
	ErrNotFound = errors.New("order: không có đơn")
	// ErrShipmentAlreadyAttached: đơn đã có vận đơn hiện hành khác (05 mục 2, B1).
	ErrShipmentAlreadyAttached = errors.New("order: đơn đã có vận đơn hiện hành khác")
	// ErrStatusConflict: đơn không ở trạng thái cho việc này, hoặc giữ hàng của đơn lệch trạng thái đơn.
	ErrStatusConflict = errors.New("order: đơn không ở trạng thái cần")

	// Sentinel của M2 (kế hoạch M2, Task M2-02 khai một lần; task sau chỉ dùng).

	// ErrVersionConflict: version gửi lên khác version hiện tại của đơn (người khác vừa sửa).
	ErrVersionConflict = errors.New("order: đơn đã đổi phiên bản")
	// ErrInvalidTransition: cặp trạng thái không có trong sơ đồ (05 mục 2), hoặc trường không sửa được ở trạng thái này.
	ErrInvalidTransition = errors.New("order: không chuyển được trạng thái")
	// ErrOrderNotDeletable: đơn không xóa được (đã có vận đơn, đang yêu cầu hủy, đã giao, đã hoàn; PR 3 plan đơn hàng).
	ErrOrderNotDeletable = errors.New("order: đơn không xóa được")
	// ErrAddressIncomplete: chốt đơn khi địa chỉ giao chưa đủ tỉnh, xã, số nhà.
	ErrAddressIncomplete = errors.New("order: địa chỉ giao chưa đủ")
	// ErrAwaitingPayment: đơn đang chờ khách chuyển khoản (pending_reason awaiting_payment): chưa xác nhận, chưa gửi hãng,
	// chưa đổi lý do chờ được.
	ErrAwaitingPayment = errors.New("order: đơn chờ khách chuyển khoản")
	// ErrNeedsApproval: đơn đang chờ duyệt giảm giá, chưa xác nhận được.
	ErrNeedsApproval = errors.New("order: đơn chờ duyệt giảm giá")
	// ErrDiscountNeedsApproval: sửa đơn đã xác nhận làm giảm giá vượt ngưỡng mà người sửa không có quyền duyệt.
	ErrDiscountNeedsApproval = errors.New("order: giảm giá vượt ngưỡng cần người có quyền duyệt")
	// ErrVariantNotFound: biến thể không có (kể cả của tenant khác).
	ErrVariantNotFound = errors.New("order: không có biến thể")
	// ErrLineDiscountExceeds: giảm giá dòng lớn hơn thành tiền dòng.
	ErrLineDiscountExceeds = errors.New("order: giảm giá dòng vượt thành tiền dòng")
	// ErrOrderDiscountExceeds: giảm cấp đơn cộng giảm mã lớn hơn tạm tính sau giảm dòng.
	ErrOrderDiscountExceeds = errors.New("order: giảm giá đơn vượt tạm tính")
	// ErrLockedByShipment: đơn có vận đơn hiện hành, trường này không sửa được (Q25).
	ErrLockedByShipment = errors.New("order: đơn đã gửi hãng, không sửa được trường này")
	// ErrTrafficSourceInactive: nguồn đơn không có hoặc đã tắt.
	ErrTrafficSourceInactive = errors.New("order: nguồn đơn không dùng được")
	// ErrReturnQtyExceeds: số trả vượt số đã mua trừ số đã trả (kể cả phiếu đang mở).
	ErrReturnQtyExceeds = errors.New("order: số lượng trả vượt số còn trả được")
	// ErrQtyMismatch: số kho nhận không khớp phiếu: thiếu dòng, dòng lạ hay trùng, tốt + hỏng + thiếu khác số của dòng
	// (Task M3-23).
	ErrQtyMismatch = errors.New("order: số lượng nhận không khớp phiếu trả")
	// ErrReturnNotAllowed: đơn không ở trạng thái cho tạo phiếu trả, hoặc phiếu không ở trạng thái cho việc này.
	ErrReturnNotAllowed = errors.New("order: không trả hàng được")
	// ErrStoreSaleReturned: mọi món của hóa đơn tại quầy đã trả hết.
	ErrStoreSaleReturned = errors.New("order: hóa đơn đã trả hết")
	// ErrReturnFeeExceeds: phí trả hàng ở quầy lớn hơn tiền hàng trả.
	ErrReturnFeeExceeds = errors.New("order: phí trả hàng lớn hơn tiền hàng trả")
	// ErrSettingOutOfRange: cài đặt đơn ngoài khoảng cho phép; chi tiết (tên trường) là *SettingOutOfRangeError.
	ErrSettingOutOfRange = errors.New("order: cài đặt ngoài khoảng cho phép")
	// ErrTrafficSourceNameTaken: đã có nguồn đơn cùng tên trong shop (Task M2-15).
	ErrTrafficSourceNameTaken = errors.New("order: đã có nguồn đơn cùng tên")

	// Sentinel của M5 (Task 456).

	// ErrReasonRequired: tạm dừng nhận đơn web mà không có lý do.
	ErrReasonRequired = errors.New("order: thiếu lý do")
	// ErrWebIntakePaused: shop đang tạm dừng nhận đơn web, đơn website gửi thẳng (sync) bị từ chối.
	ErrWebIntakePaused = errors.New("order: đang tạm dừng nhận đơn web")

	// Sentinel của yêu cầu về đơn hàng (Task 195, M5-12).

	// ErrWindowClosed: yêu cầu đổi, trả sau hạn đổi (Settings.ExchangeWindowDays ngày từ lần giao).
	ErrWindowClosed = errors.New("order: quá hạn đổi, trả")
	// ErrQtyExceeded: số đổi, trả vượt số đã mua trừ số đang nằm trong yêu cầu khác.
	ErrQtyExceeded = errors.New("order: số lượng yêu cầu vượt số còn đổi được")
	// ErrPhotoRequired: đổi, trả vì hàng lỗi hay giao nhầm mà không kèm ảnh.
	ErrPhotoRequired = errors.New("order: cần ảnh kèm yêu cầu")
	// ErrTooManyFiles: quá MaxRequestFiles ảnh.
	ErrTooManyFiles = errors.New("order: quá nhiều ảnh kèm yêu cầu")
	// ErrDuplicateOpen: đơn đã có yêu cầu hủy đang mở.
	ErrDuplicateOpen = errors.New("order: đã có yêu cầu hủy đang mở")
	// ErrFileRejected: ảnh kèm không phải ảnh hợp lệ (imager của M1 đã từ chối, R10).
	ErrFileRejected = errors.New("order: ảnh kèm bị từ chối")
	// ErrFileNotFound: ảnh kèm không có, của tenant khác, sai mục đích, đã xóa hay đã gắn yêu cầu khác.
	ErrFileNotFound = errors.New("order: không dùng được ảnh kèm")
	// ErrRequestNotAllowed: đơn hay yêu cầu không ở trạng thái cho việc này (hủy đơn đã giao, đổi đơn chưa giao, khách
	// rút yêu cầu nhân viên đã nhận, khách trả lời khi không được hỏi).
	ErrRequestNotAllowed = errors.New("order: không gửi được yêu cầu này")
	// ErrRequestNotFound: không có yêu cầu (kể cả của tenant khác, đơn khác).
	ErrRequestNotFound = errors.New("order: không có yêu cầu")
	// ErrRequestLimit: đơn đã có MaxRequestsPerOrder24 yêu cầu trong 24 giờ.
	ErrRequestLimit = errors.New("order: quá nhiều yêu cầu cho một đơn")
	// ErrCannotCancel: khách không hủy được đơn web ở trạng thái này (đã giao, đã hoàn, đã hủy; Task 196).
	ErrCannotCancel = errors.New("order: đơn web không hủy được")
	// ErrFallbackImportExists: tệp bảng tính dự phòng (cùng nội dung) đã nhập; lỗi cụ thể là *FallbackImportExistsError
	// (Task 268).
	ErrFallbackImportExists = errors.New("order: tệp đơn dự phòng đã nhập")

	// Sentinel của tách khóa quyền (PQ-1).

	// ErrSourceOrderNotFound: đơn gốc của lần sao chép không có hoặc đã xóa.
	ErrSourceOrderNotFound = errors.New("order: không có đơn gốc để sao chép")
	// ErrDiscountForbidden: người sửa không được đổi giảm tay (EditInput.KeepDiscounts) mà giảm tay sau sửa khác bản đang
	// lưu.
	ErrDiscountForbidden = errors.New("order: không được đổi giảm giá tay")
	// ErrPriceForbidden: người lên, sửa đơn không được gõ giá bán (KeepPrices) mà đơn giá khác giá niêm yết (đơn mới,
	// dòng mới) hay khác giá đang lưu (dòng đang có).
	ErrPriceForbidden = errors.New("order: không được sửa giá bán")
	// ErrCampaignChanged: chiến dịch bên gọi nêu cho dòng đơn đã đổi giá, đã hết hay không áp cho đơn nhân viên (KM-5); lỗi
	// cụ thể là *CampaignChangedError.
	ErrCampaignChanged = errors.New("order: chiến dịch của dòng đơn đã đổi")
)

// FallbackImportExistsError là chi tiết của ErrFallbackImportExists: bản nhập đã có của cùng tệp.
type FallbackImportExistsError struct {
	ExistingID uuid.UUID
}

func (e *FallbackImportExistsError) Error() string {
	return "order: tệp đơn dự phòng đã nhập ở bản nhập " + e.ExistingID.String()
}

// Is cho errors.Is(err, ErrFallbackImportExists).
func (e *FallbackImportExistsError) Is(target error) bool { return target == ErrFallbackImportExists }

// OutOfStockError là chi tiết của ErrOutOfStock: dòng đầu tiên (theo thứ tự khóa) không đủ hàng. Short: đủ danh sách món
// thiếu, kể cả dòng đầu; chỉ lần mở lại đơn (Reopen) điền, đường khác để nil.
type OutOfStockError struct {
	VariantID uuid.UUID
	Available int32
	Short     []ShortItem
}

// ShortItem là một món không đủ hàng và số còn có thể bán.
type ShortItem struct {
	VariantID uuid.UUID
	Available int32
}

func (e *OutOfStockError) Error() string {
	return fmt.Sprintf("order: hết hàng biến thể %s (có thể bán %d)", e.VariantID, e.Available)
}

// Is cho errors.Is(err, ErrOutOfStock).
func (e *OutOfStockError) Is(target error) bool { return target == ErrOutOfStock }
