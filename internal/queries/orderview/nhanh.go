package orderview

import "slices"

// Cách gom của Nhanh (chủ shop chốt 29/11, đối chiếu Nhanh; spec 10-thuat-ngu mục "Nhãn trạng thái đơn theo Nhanh",
// Task 635): thanh danh sách đơn gom 18 nhãn thành 6 nhóm; đơn hủy hiện theo loại (Khách hủy / Hết hàng / Hệ thống hủy /
// HVC hủy). Chữ tiếng Việt ở màn hình; chú thích là chữ hiển thị.

// CancelKind là loại hủy của đơn cancelled theo cách gọi của Nhanh.
type CancelKind string

// 4 loại hủy.
const (
	CancelByCustomer CancelKind = "customer"     // Khách hủy
	CancelOutOfStock CancelKind = "out_of_stock" // Hết hàng (đơn đã hủy vì hết hàng, như Nhanh)
	CancelBySystem   CancelKind = "system"       // Hệ thống hủy
	CancelByCarrier  CancelKind = "carrier"      // HVC hủy
)

// CancelKinds trả 4 loại hủy theo thứ tự nhãn con của nhóm Hủy; mỗi lần gọi một slice mới.
func CancelKinds() []CancelKind {
	return []CancelKind{CancelByCustomer, CancelOutOfStock, CancelBySystem, CancelByCarrier}
}

// CancelKindOf trả loại hủy từ kiểu hủy nhân viên chọn lúc hủy (cột cancel_kind: "customer", "out_of_stock", hay ""
// khi lệnh hủy không kèm kiểu và với đơn hủy trước migration 0801), lý do hủy (Q18) và cờ hủy qua hãng
// (cancelled_via_carrier, Task 593), theo thứ tự:
//
//   - hủy qua hãng → CancelByCarrier dù kiểu, lý do là gì;
//   - lý do draft_expired, payment_timeout, deleted (hệ thống đặt), hoặc duplicate không kèm kiểu (xử lý đơn trùng) → CancelBySystem;
//   - có kiểu → chính kiểu đó. "Lý do khác", "Đơn trùng", "Hết hàng" có ở nhiều kiểu nên không suy từ lý do;
//   - không kiểu (luật cũ): out_of_stock → CancelOutOfStock; còn lại, kể cả lý do rỗng hay lạ (dữ liệu cũ) →
//     CancelByCustomer, để mỗi đơn hủy thuộc đúng một loại.
//
// Kiểu lạ (CHECK orders_cancel_kind_check không cho lưu) ra CancelByCustomer, trừ khi lý do là out_of_stock. Điều kiện
// SQL khớp từng nhánh: queries.cancelKindCond.
func CancelKindOf(kind, reason string, viaCarrier bool) CancelKind {
	switch {
	case viaCarrier:
		return CancelByCarrier
	case reason == "draft_expired", reason == "payment_timeout", reason == "deleted", reason == "duplicate" && kind == "":
		return CancelBySystem
	case kind == string(CancelByCustomer):
		return CancelByCustomer
	case kind == string(CancelOutOfStock), reason == "out_of_stock":
		return CancelOutOfStock
	}
	return CancelByCustomer
}

// GroupKey là khóa của một trong 6 nhóm Nhanh.
type GroupKey string

// 6 nhóm theo thứ tự thanh danh sách đơn.
const (
	GroupConfirm GroupKey = "confirm" // Xác nhận
	GroupPack    GroupKey = "pack"    // Đóng gói
	GroupShip    GroupKey = "ship"    // Đang chuyển
	GroupDone    GroupKey = "done"    // Thành công
	GroupReturns GroupKey = "returns" // Chuyển hoàn
	GroupCancel  GroupKey = "cancel"  // Hủy
)

// Groups trả 6 nhóm theo thứ tự thanh; mỗi lần gọi một slice mới.
func Groups() []GroupKey {
	return []GroupKey{GroupConfirm, GroupPack, GroupShip, GroupDone, GroupReturns, GroupCancel}
}

// GroupLabels trả các nhãn của nhóm g theo thứ tự Labels() (nhóm lạ → nil); mỗi lần gọi một slice mới. Nhãn CRM thêm
// (Nháp, Chờ chuyển khoản, Chờ duyệt giảm giá, Đang gửi hãng, Đang yêu cầu hủy) nằm trong nhóm gần nhất của Nhanh, không tách nhóm.
// Chờ thu gom thuộc Đóng gói (chủ shop 14/12, Task 693, như "Chờ lấy hàng" của Shopee): đơn chỉ sang Đang chuyển khi
// hãng đã lấy hàng, nên in nhãn, đóng gói đều làm ở tab Đóng gói.
func GroupLabels(g GroupKey) []LabelKey {
	switch g {
	case GroupConfirm:
		return []LabelKey{
			LabelDraft, LabelNew, LabelAwaitingPayment, LabelAwaitingDiscountApproval, LabelAwaitingCustomer, LabelOutOfStock,
		}
	case GroupPack:
		return []LabelKey{LabelConfirmed, LabelPacking, LabelPacked, LabelSending, LabelAwaitingPickup}
	case GroupShip:
		return []LabelKey{LabelShipping, LabelDeliveryFailed}
	case GroupDone:
		return []LabelKey{LabelDelivered}
	case GroupReturns:
		return []LabelKey{LabelReturning, LabelReturned}
	case GroupCancel:
		return []LabelKey{LabelCancelRequested, LabelCancelled}
	}
	return nil
}

// GroupOf trả nhóm của nhãn l ("" khi nhãn lạ).
func GroupOf(l LabelKey) GroupKey {
	for _, g := range Groups() {
		if slices.Contains(GroupLabels(g), l) {
			return g
		}
	}
	return ""
}

// NeedsAttention cho biết nhãn l là việc cần người xử lý (tô đỏ trong nhóm của nó, không tách nhóm riêng): chờ duyệt
// giảm giá, chờ hàng, thất bại, đang yêu cầu hủy.
func NeedsAttention(l LabelKey) bool {
	return slices.Contains([]LabelKey{LabelAwaitingDiscountApproval, LabelOutOfStock, LabelDeliveryFailed, LabelCancelRequested}, l)
}

// StatusGroup là một cột của khối Đơn hàng ở Tổng quan (đối số với Nhanh, docs/plan/tong-quan.md việc 3). Khác GroupKey:
// GroupKey là tab của danh sách đơn.
type StatusGroup string

// 4 nhóm theo thứ tự cột.
const (
	StatusGroupNew               StatusGroup = "new"                // Đơn mới / Chờ xử lý
	StatusGroupPacking           StatusGroup = "packing"            // Đang đóng gói
	StatusGroupShipping          StatusGroup = "shipping"           // Đang chuyển
	StatusGroupCancelledReturned StatusGroup = "cancelled_returned" // Đơn hoàn hủy
)

// StatusGroups trả 4 nhóm theo thứ tự cột; mỗi lần gọi một slice mới.
func StatusGroups() []StatusGroup {
	return []StatusGroup{StatusGroupNew, StatusGroupPacking, StatusGroupShipping, StatusGroupCancelledReturned}
}

// StatusGroupLabels trả các nhãn của nhóm g (nhóm lạ → nil); mỗi lần gọi một slice mới. Đang yêu cầu hủy không nằm
// trong danh sách: đơn đó thuộc nhóm của nhãn trước đó (StatusGroupOf).
func StatusGroupLabels(g StatusGroup) []LabelKey {
	switch g {
	case StatusGroupNew:
		return []LabelKey{LabelNew, LabelAwaitingPayment, LabelAwaitingDiscountApproval}
	case StatusGroupPacking:
		return []LabelKey{LabelConfirmed, LabelPacking, LabelPacked, LabelSending}
	case StatusGroupShipping:
		return []LabelKey{LabelAwaitingPickup, LabelShipping}
	case StatusGroupCancelledReturned:
		return []LabelKey{LabelReturning, LabelCancelled, LabelReturned}
	}
	return nil
}

// StatusGroupOf trả nhóm của đơn có ba trục a; cancelKind là loại hủy (CancelKindOf) của đơn cancelled. "" khi không
// thuộc nhóm nào: nháp, chờ khách, chờ hàng, thất bại, thành công, hủy loại Hết hàng. Đơn đang yêu cầu hủy tính theo
// LabelBefore, vì trên Nhanh đơn đó còn ở trạng thái cũ. Điều kiện SQL khớp: queries.statusGroupCond.
func StatusGroupOf(a Axes, cancelKind string) StatusGroup {
	l := Label(a)
	if l == LabelCancelRequested {
		l = LabelBefore(a)
	}
	if l == LabelCancelled && cancelKind == string(CancelOutOfStock) {
		return ""
	}
	for _, g := range StatusGroups() {
		if slices.Contains(StatusGroupLabels(g), l) {
			return g
		}
	}
	return ""
}

// PackStep là ô con của nhóm Đóng gói (Task 693): việc còn phải làm với đơn, suy từ ba trục, không phải trạng thái mới.
type PackStep string

// Ba ô con theo thứ tự làm.
const (
	PackToSend   PackStep = "to_send"   // Chưa gửi hãng: chưa có vận đơn còn sống (cả đã gói trước, đang gửi)
	PackToPack   PackStep = "to_pack"   // Chờ đóng gói: hãng đã nhận vận đơn, chưa gói
	PackToPickup PackStep = "to_pickup" // Chờ hãng lấy: đã gói, chờ shipper
)

// PackSteps trả ba ô con theo thứ tự làm; mỗi lần gọi một slice mới.
func PackSteps() []PackStep {
	return []PackStep{PackToSend, PackToPack, PackToPickup}
}

// PackStepOf trả ô con của đơn có ba trục a; đơn ngoài nhóm Đóng gói → "".
func PackStepOf(a Axes) PackStep {
	switch l := Label(a); {
	case l == LabelAwaitingPickup && a.PackingStatus == "packed":
		return PackToPickup
	case l == LabelAwaitingPickup:
		return PackToPack
	case GroupOf(l) == GroupPack:
		return PackToSend
	}
	return ""
}
