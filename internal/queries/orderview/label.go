package orderview

// Axes là ba trục của một đơn. Status là một trong 7 trạng thái đơn; PendingReason (”, awaiting_customer,
// out_of_stock, discount_approval, awaiting_payment) chỉ có nghĩa ở draft, new; PackingStatus là none, picking, packed; ShipmentStatus là
// trạng thái của vận đơn hiện hành, "" khi đơn chưa có vận đơn hiện hành. OrderType là loại đơn (ship, exchange,
// customer_return; rỗng như ship): chỉ đơn trả hàng đổi nhãn (ADR-52).
type Axes struct {
	Status, PendingReason, PackingStatus, ShipmentStatus string
	OrderType                                            string
}

// orderTypeReturn là loại đơn trả hàng (order.OrderTypeCustomerReturn).
const orderTypeReturn = "customer_return"

// IsReturnOrder báo đơn trả hàng (ADR-52): hàng đang từ khách về shop, không vận đơn, không đóng gói.
func (a Axes) IsReturnOrder() bool { return a.OrderType == orderTypeReturn }

// LabelKey là khóa của nhãn gộp (18 giá trị, Labels: 16 của M2 cộng sending của M3, awaiting_payment của TT-2).
type LabelKey string

// 18 nhãn gộp; chú thích là chữ hiển thị trên màn hình.
const (
	LabelDraft                    LabelKey = "draft"                      // Nháp
	LabelNew                      LabelKey = "new"                        // Mới
	LabelAwaitingPayment          LabelKey = "awaiting_payment"           // Chờ khách chuyển khoản (TT-2)
	LabelAwaitingDiscountApproval LabelKey = "awaiting_discount_approval" // Chờ duyệt giảm giá
	LabelAwaitingCustomer         LabelKey = "awaiting_customer"          // Chờ khách xác nhận
	LabelOutOfStock               LabelKey = "out_of_stock"               // Chờ hàng (trước gọi Hết hàng; Task 564)
	LabelConfirmed                LabelKey = "confirmed"                  // Đã xác nhận
	LabelPacking                  LabelKey = "packing"                    // Đang đóng gói
	LabelPacked                   LabelKey = "packed"                     // Đã đóng gói
	LabelSending                  LabelKey = "sending"                    // Đang gửi hãng (M3, Task M3-28)
	LabelAwaitingPickup           LabelKey = "awaiting_pickup"            // Chờ thu gom
	LabelShipping                 LabelKey = "shipping"                   // Đang chuyển
	LabelDeliveryFailed           LabelKey = "delivery_failed"            // Thất bại
	LabelReturning                LabelKey = "returning"                  // Đang hoàn
	LabelCancelRequested          LabelKey = "cancel_requested"           // Đang yêu cầu hủy
	LabelCancelled                LabelKey = "cancelled"                  // Đã hủy
	LabelDelivered                LabelKey = "delivered"                  // Thành công
	LabelReturned                 LabelKey = "returned"                   // Đã hoàn
)

// Labels trả đủ 18 nhãn theo thứ tự thanh nhãn của màn danh sách đơn; mỗi lần gọi một slice mới.
func Labels() []LabelKey {
	return []LabelKey{
		LabelDraft, LabelNew, LabelAwaitingPayment, LabelAwaitingDiscountApproval, LabelAwaitingCustomer, LabelOutOfStock,
		LabelConfirmed, LabelPacking, LabelPacked, LabelSending, LabelAwaitingPickup, LabelShipping, LabelDeliveryFailed, LabelReturning,
		LabelCancelRequested, LabelCancelled, LabelDelivered, LabelReturned,
	}
}

// Label trả nhãn gộp của đơn theo bảng của kế hoạch M2, Task M2-08, cộng một dòng của M3 (Task M3-28): confirmed có
// vận đơn creating → sending. Tổ hợp ngoài bảng: new với lý do lạ → new; confirmed có vận đơn ở trạng thái ngoài bảng
// (cancelled…) → theo trục đóng gói (picking → packing, còn lại confirmed; packed chỉ khi chưa có vận đơn); cancel_requested, cancelled, delivered, returned → theo trạng thái đơn, bỏ qua hai
// trục kia. Trạng thái đơn lạ → "" (không thuộc Labels(); dữ liệu sai).
func Label(a Axes) LabelKey {
	switch a.Status {
	case "draft":
		return LabelDraft
	case "new":
		return newLabel(a.PendingReason)
	case "confirmed":
		if a.IsReturnOrder() { // hàng đang từ khách về, chưa tới kho
			return LabelShipping
		}
		return confirmedLabel(a.PackingStatus, a.ShipmentStatus)
	case "cancel_requested":
		return LabelCancelRequested
	case "cancelled":
		return LabelCancelled
	case "delivered":
		return LabelDelivered
	case "returned":
		return LabelReturned
	}
	return ""
}

func newLabel(pendingReason string) LabelKey {
	switch pendingReason {
	case "awaiting_payment":
		return LabelAwaitingPayment
	case "discount_approval":
		return LabelAwaitingDiscountApproval
	case "awaiting_customer":
		return LabelAwaitingCustomer
	case "out_of_stock":
		return LabelOutOfStock
	}
	return LabelNew
}

func confirmedLabel(packing, shipment string) LabelKey {
	switch shipment {
	case "creating":
		return LabelSending
	case "awaiting_pickup":
		return LabelAwaitingPickup
	case "shipping":
		return LabelShipping
	case "delivery_failed":
		return LabelDeliveryFailed
	case "returning", "returned":
		return LabelReturning
	}
	switch {
	case packing == "picking":
		return LabelPacking
	case packing == "packed" && shipment == "":
		return LabelPacked
	}
	return LabelConfirmed
}

// CustomerLabel là nhãn gộp cho khách (website, Task 196): Label, trừ năm nhãn chỉ nội bộ (nháp, chờ chuyển khoản, chờ
// duyệt giảm, chờ khách, hết hàng) gộp về new để khách không thấy quy trình nội bộ.
func CustomerLabel(a Axes) LabelKey {
	switch l := Label(a); l {
	case LabelDraft, LabelAwaitingPayment, LabelAwaitingDiscountApproval, LabelAwaitingCustomer, LabelOutOfStock:
		return LabelNew
	default:
		return l
	}
}

// LabelBefore trả nhãn của đơn trước bước đang chờ hãng, để màn hình còn hiện đơn "đang ở đâu": đơn Đang gửi hãng
// (sending) → nhãn tính bỏ trục vận đơn (đã xác nhận, đang đóng gói, đã đóng gói); đơn Đang yêu cầu hủy
// (cancel_requested) → nhãn của đơn đã xác nhận với vận đơn hiện hành (chờ thu gom, đang chuyển…); vận đơn đã sang
// cancel_requested (đã báo hãng hủy) chỉ đi từ chờ thu gom (fulfillment requestCarrierCancel) nên tính là chờ thu gom.
// Nhãn khác → rỗng.
func LabelBefore(a Axes) LabelKey {
	l := Label(a)
	if l == LabelSending {
		a.ShipmentStatus = ""
		return Label(a)
	}
	if l != LabelCancelRequested {
		return ""
	}
	a.Status = "confirmed"
	if a.ShipmentStatus == "cancel_requested" {
		a.ShipmentStatus = "awaiting_pickup"
	}
	return Label(a)
}
