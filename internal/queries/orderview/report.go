package orderview

import "slices"

// ReportColumn là một cột của báo cáo Đơn hàng theo trạng thái, chế độ chi tiết (docs/plan/bao-cao.md việc 3): mỗi đơn
// giao hàng thuộc đúng một cột. Khóa trùng StatusCol của màn hình.
type ReportColumn string

// 17 cột theo thứ tự của Nhanh (bỏ "Đang xác nhận", CRM không có); chú thích là chữ hiển thị.
const (
	ReportNew            ReportColumn = "new"             // Mới
	ReportAwaiting       ReportColumn = "awaiting"        // Chờ xác nhận
	ReportConfirmed      ReportColumn = "confirmed"       // Đã xác nhận
	ReportOutOfStock     ReportColumn = "out_of_stock"    // Hết hàng
	ReportTransfer       ReportColumn = "transfer"        // Đổi kho hàng (CRM chưa có, luôn 0)
	ReportPacking        ReportColumn = "packing"         // Đang đóng gói
	ReportPacked         ReportColumn = "packed"          // Đã đóng gói
	ReportAwaitingPickup ReportColumn = "awaiting_pickup" // Chờ thu gom
	ReportShipping       ReportColumn = "shipping"        // Đang chuyển
	ReportDelivered      ReportColumn = "delivered"       // Thành công
	ReportFailed         ReportColumn = "failed"          // Thất bại
	ReportCancelCustomer ReportColumn = "cancel_customer" // Khách hủy
	ReportCancelSystem   ReportColumn = "cancel_system"   // Hệ thống hủy
	ReportCancelCarrier  ReportColumn = "cancel_carrier"  // HVC hủy
	ReportReturning      ReportColumn = "returning"       // Đang hoàn
	ReportReturnConfirm  ReportColumn = "return_confirm"  // Xác nhận hoàn (CRM chưa có, luôn 0)
	ReportReturned       ReportColumn = "returned"        // Đã hoàn
)

// ReportColumns trả 17 cột theo thứ tự; mỗi lần gọi một slice mới.
func ReportColumns() []ReportColumn {
	return []ReportColumn{
		ReportNew, ReportAwaiting, ReportConfirmed, ReportOutOfStock, ReportTransfer, ReportPacking, ReportPacked,
		ReportAwaitingPickup, ReportShipping, ReportDelivered, ReportFailed, ReportCancelCustomer, ReportCancelSystem,
		ReportCancelCarrier, ReportReturning, ReportReturnConfirm, ReportReturned,
	}
}

// ReportLost cho biết cột c là đơn hoàn hủy: cả nhóm Hủy (gồm Hết hàng) và cả nhóm Chuyển hoàn.
func ReportLost(c ReportColumn) bool {
	return slices.Contains([]ReportColumn{
		ReportOutOfStock, ReportCancelCustomer, ReportCancelSystem, ReportCancelCarrier,
		ReportReturning, ReportReturnConfirm, ReportReturned,
	}, c)
}

// ReportColumnLabels trả các nhãn của cột c, và loại hủy của cột ("" khi cột không nhận đơn đã hủy). Hết hàng nhận cả đơn
// đang chờ hàng lẫn đơn đã hủy vì hết hàng. Cột CRM chưa có và cột lạ: không nhãn, không loại hủy.
func ReportColumnLabels(c ReportColumn) ([]LabelKey, CancelKind) {
	switch c {
	case ReportNew:
		return []LabelKey{LabelDraft, LabelNew, LabelAwaitingDiscountApproval}, ""
	case ReportAwaiting:
		return []LabelKey{LabelAwaitingCustomer}, ""
	case ReportConfirmed, ReportPacking, ReportPacked, ReportAwaitingPickup, ReportShipping, ReportDelivered,
		ReportReturning, ReportReturned:
		return []LabelKey{LabelKey(c)}, ""
	case ReportFailed:
		return []LabelKey{LabelDeliveryFailed}, ""
	case ReportOutOfStock:
		return []LabelKey{LabelOutOfStock}, CancelOutOfStock
	case ReportCancelCustomer:
		return nil, CancelByCustomer
	case ReportCancelSystem:
		return nil, CancelBySystem
	case ReportCancelCarrier:
		return nil, CancelByCarrier
	case ReportTransfer, ReportReturnConfirm:
	}
	return nil, ""
}

// ReportColumnOf trả cột của đơn có ba trục a; cancelKind là loại hủy (CancelKindOf) của đơn cancelled. Đơn đang gửi hãng,
// đang yêu cầu hủy tính ở nhãn trước đó (LabelBefore). "" chỉ khi trạng thái đơn lạ. Điều kiện SQL khớp:
// queries.reportColumnCond.
func ReportColumnOf(a Axes, cancelKind CancelKind) ReportColumn {
	l := Label(a)
	if before := LabelBefore(a); before != "" {
		l = before
	}
	if l == LabelSending { // yêu cầu hủy lúc còn đang gửi hãng: bỏ tiếp bước gửi
		a.Status = "confirmed"
		l = LabelBefore(a)
	}
	for _, c := range ReportColumns() {
		labels, kind := ReportColumnLabels(c)
		if slices.Contains(labels, l) || (l == LabelCancelled && kind != "" && kind == cancelKind) {
			return c
		}
	}
	return ""
}

// DateBasis là ngày mà báo cáo dùng để xếp đơn vào kỳ. Mỗi đơn có tối đa một ngày theo mỗi cơ sở.
type DateBasis string

// Ba cơ sở ngày.
const (
	DateCreated    DateBasis = "created"     // Ngày tạo
	DateHandedOver DateBasis = "handed_over" // Lần đầu gửi hãng của vận đơn hiện hành
	DateDelivered  DateBasis = "delivered"   // Lần đầu giao xong
)
