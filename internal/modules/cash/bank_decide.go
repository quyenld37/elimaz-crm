package cash

import "elimaz.com.vn/crm/internal/modules/order"

// Tình trạng của giao dịch ngân hàng (CHECK state, migration 0908).
const (
	TxnMatched  = "matched"
	TxnReview   = "review"
	TxnResolved = "resolved"
)

// Lý do giao dịch vào Cần xử lý (CHECK review_reason, migration 0908, 0910).
const (
	ReviewOrderCancelled = "order_cancelled"
	ReviewOrderShipped   = "order_shipped"
	ReviewUnderpaid      = "underpaid"
	ReviewOverpaid       = "overpaid"
	ReviewUnmatched      = "unmatched"
	// ReviewOldCode: trả đúng số còn thiếu nhưng theo mã đã bị thay hay link đã hủy (chủ shop chốt 30/12/2026: tiền theo mã cũ
	// vào Cần xử lý). Tiền vẫn ghi vào đơn, người xem chỉ cần biết.
	ReviewOldCode = "old_code"
	// ReviewPossibleDuplicate (migration 0910): đường kia đã ghi một dòng cùng tài khoản, cùng số tiền, cùng mã chuyển khoản mà
	// không ghép chắc được. Không ghi tiền vào đơn: người xem đối chiếu sao kê rồi mới gắn.
	ReviewPossibleDuplicate = "possible_duplicate"
)

// OrderSnap là phần của đơn mà Decide xét. Shipped: đang có vận đơn. Awaiting: đơn chờ khách chuyển khoản. Remaining: tổng
// đơn trừ tiền khách đã trả, không âm.
type OrderSnap struct {
	Status            string
	Shipped, Awaiting bool
	Remaining         int64
}

// AttemptState là phần của lượt thanh toán mà Decide xét.
type AttemptState struct{ Status string }

// Verdict là việc phải làm với một giao dịch: ghi Apply đồng vào đơn (0: không ghi), giao dịch thành State vì Reason, lượt
// thành đã trả, đơn hết chờ chuyển khoản.
type Verdict struct {
	Apply                      int64
	State, Reason              string
	MarkAttemptPaid, ClearHold bool
}

// Decide quyết giao dịch amount đồng mang mã của lượt at thuộc đơn o; nil: mã không tra ra lượt nào. Tiền của một đơn có
// thật thì luôn được ghi, mọi ca lệch đều vào Cần xử lý.
func Decide(o *OrderSnap, at *AttemptState, amount int64) Verdict {
	if o == nil || at == nil {
		return Verdict{State: TxnReview, Reason: ReviewUnmatched}
	}
	v := Verdict{Apply: amount, State: TxnReview}
	switch {
	case o.Status == order.StatusCancelled:
		v.Reason = ReviewOrderCancelled
		return v
	case o.Shipped || o.Status == order.StatusCancelRequested || o.Status == order.StatusDelivered || o.Status == order.StatusReturned:
		v.Reason = ReviewOrderShipped
		return v
	case at.Status == AttemptPaid:
		v.Reason = ReviewOverpaid
		return v
	case amount < o.Remaining:
		v.Reason = ReviewUnderpaid
		return v
	case amount > o.Remaining:
		v.Reason = ReviewOverpaid
	case at.Status == AttemptCancelled:
		v.Reason = ReviewOldCode
	default:
		v.State = TxnMatched
	}
	v.ClearHold, v.MarkAttemptPaid = o.Awaiting, at.Status != AttemptCancelled
	return v
}
