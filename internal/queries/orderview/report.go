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

// reportColumn là luật của một cột: các nhãn cột nhận; loại hủy cột nhận ("" khi không nhận đơn đã hủy); lost: cột thuộc
// nhóm Hủy (gồm Hết hàng) hay Chuyển hoàn.
type reportColumn struct {
	key    ReportColumn
	labels []LabelKey
	kind   CancelKind
	lost   bool
}

// reportColumns là bảng luật của 17 cột theo thứ tự. Hết hàng nhận cả đơn đang chờ hàng lẫn đơn đã hủy vì hết hàng; hai
// cột CRM chưa có không nhận đơn nào.
func reportColumns() []reportColumn {
	return []reportColumn{
		{key: ReportNew, labels: []LabelKey{LabelDraft, LabelNew, LabelAwaitingPayment, LabelAwaitingDiscountApproval}},
		{key: ReportAwaiting, labels: []LabelKey{LabelAwaitingCustomer}},
		{key: ReportConfirmed, labels: []LabelKey{LabelConfirmed}},
		{key: ReportOutOfStock, labels: []LabelKey{LabelOutOfStock}, kind: CancelOutOfStock, lost: true},
		{key: ReportTransfer},
		{key: ReportPacking, labels: []LabelKey{LabelPacking}},
		{key: ReportPacked, labels: []LabelKey{LabelPacked}},
		{key: ReportAwaitingPickup, labels: []LabelKey{LabelAwaitingPickup}},
		{key: ReportShipping, labels: []LabelKey{LabelShipping}},
		{key: ReportDelivered, labels: []LabelKey{LabelDelivered}},
		{key: ReportFailed, labels: []LabelKey{LabelDeliveryFailed}},
		{key: ReportCancelCustomer, kind: CancelByCustomer, lost: true},
		{key: ReportCancelSystem, kind: CancelBySystem, lost: true},
		{key: ReportCancelCarrier, kind: CancelByCarrier, lost: true},
		{key: ReportReturning, labels: []LabelKey{LabelReturning}, lost: true},
		{key: ReportReturnConfirm, lost: true},
		{key: ReportReturned, labels: []LabelKey{LabelReturned}, lost: true},
	}
}

// ReportColumns trả 17 cột theo thứ tự; mỗi lần gọi một slice mới.
func ReportColumns() []ReportColumn {
	rules := reportColumns()
	out := make([]ReportColumn, 0, len(rules))
	for _, r := range rules {
		out = append(out, r.key)
	}
	return out
}

// ReportLost cho biết cột c là đơn hoàn hủy: cả nhóm Hủy (gồm Hết hàng) và cả nhóm Chuyển hoàn.
func ReportLost(c ReportColumn) bool {
	return slices.ContainsFunc(reportColumns(), func(r reportColumn) bool { return r.key == c && r.lost })
}

// ReportColumnLabels trả các nhãn của cột c, và loại hủy của cột ("" khi cột không nhận đơn đã hủy). Cột CRM chưa có và
// cột lạ: không nhãn, không loại hủy.
func ReportColumnLabels(c ReportColumn) ([]LabelKey, CancelKind) {
	for _, r := range reportColumns() {
		if r.key == c {
			return r.labels, r.kind
		}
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
	for _, r := range reportColumns() {
		if slices.Contains(r.labels, l) || (l == LabelCancelled && r.kind != "" && r.kind == cancelKind) {
			return r.key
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
	DateDelivered  DateBasis = "delivered"   // Lần giao xong cuối cùng
)
