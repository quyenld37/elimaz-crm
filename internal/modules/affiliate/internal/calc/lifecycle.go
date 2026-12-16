package calc

import (
	"strconv"
	"time"
)

// Trạng thái của một hoa hồng.
const (
	StatusEstimated = "estimated"
	StatusPending   = "pending"
	StatusApproved  = "approved"
	StatusPaid      = "paid"
	StatusCancelled = "cancelled"
)

// Lý do một hoa hồng bị hủy.
const (
	CancelOrder       = "order_cancelled"
	CancelReturned    = "returned_before_delivery"
	CancelAllReturned = "fully_returned"
	CancelRejected    = "attribution_rejected"
	CancelChanged     = "attribution_changed"
	CancelLineRemoved = "line_removed"
)

// Ngăn của sổ hoa hồng.
const (
	AccountAccrued  = "accrued"
	AccountPending  = "pending"
	AccountApproved = "approved"
	AccountPaid     = "paid"
	AccountTax      = "tax_withheld"
)

// Loại bút toán.
const (
	KindAccrual    = "accrual"
	KindApprove    = "approve"
	KindReversal   = "reversal"
	KindClawback   = "clawback"
	KindAdjustment = "adjustment"
	KindPayout     = "payout"
)

// State là hoa hồng của một dòng đơn. RateBP, Amount nil: chưa có quy tắc khớp. Reversed là phần đã đảo vì khách trả.
type State struct {
	Quantity, Returned, Seq                       int
	Eligible                                      int64
	RateBP                                        *int
	Amount                                        *int64
	Reversed                                      int64
	Status, CancelReason                          string
	DeliveredAt, ApproveAfter, ApprovedAt, PaidAt *time.Time
}

// Want là điều đơn hàng đang nói về dòng đó lúc này. Close khác rỗng: không còn hoa hồng, kèm lý do. DeliveredAt nil:
// đơn chưa giao xong. Returned là tổng số chiếc khách đã trả.
type Want struct {
	Close       string
	Quantity    int
	Net         int64
	DeliveredAt *time.Time
	Returned    int
	WaitDays    int
}

// Posting là một bút toán hai vế: chuyển Amount (> 0) từ ngăn From sang ngăn To. Key là phần đuôi khóa chống trùng.
type Posting struct {
	Kind, Key, From, To string
	Amount              int64
}

// Net là phần hoa hồng còn lại sau khi đảo.
func (s State) Net() int64 {
	if s.Amount == nil {
		return 0
	}
	return *s.Amount - s.Reversed
}

func (s State) booked() bool {
	return s.Status == StatusPending || s.Status == StatusApproved || s.Status == StatusPaid
}

// take là bút toán lấy lại amount đồng đang nằm trong sổ: đã chi thì thu hồi (số dư "được duyệt" âm, trừ kỳ sau).
func (s State) take(key string, amount int64) []Posting {
	if amount <= 0 {
		return nil
	}
	p := Posting{Kind: KindReversal, Key: key + ":" + strconv.Itoa(s.Seq), From: AccountApproved, To: AccountAccrued, Amount: amount}
	switch s.Status {
	case StatusPending:
		p.From = AccountPending
	case StatusPaid:
		p.Kind = KindClawback
	}
	return []Posting{p}
}

// Advance đưa hoa hồng s tới đúng điều w nói và trả các bút toán phải ghi. Kết quả chỉ phụ thuộc s và w, nên sự kiện
// đơn hàng tới lặp, tới trễ hay dồn cục đều ra cùng một sổ: gọi lại với cùng w thì không đổi gì, không bút toán nào.
func Advance(s State, w Want) (State, []Posting, error) {
	if w.Close != "" {
		if s.Status == StatusCancelled { // đã hủy: giữ lý do đầu
			return s, nil, nil
		}
		var ps []Posting
		if s.booked() {
			ps = s.take("undo", s.Net())
		}
		s.Status, s.CancelReason, s.ApproveAfter = StatusCancelled, w.Close, nil
		return s, ps, nil
	}
	if s.booked() && w.DeliveredAt != nil {
		return s.returns(w)
	}
	var ps []Posting
	if s.booked() { // hãng sửa "đã giao": trả về dự kiến, giao lại thì ghi nhận lại
		ps = s.take("undo", s.Net())
	}
	// Chưa vào sổ: theo đúng dòng đơn hiện tại, giữ tỷ lệ đã chụp.
	s.Status, s.CancelReason, s.DeliveredAt, s.ApproveAfter, s.ApprovedAt = StatusEstimated, "", nil, nil, nil
	s.Quantity, s.Eligible, s.Reversed, s.Returned = w.Quantity, w.Net, 0, 0
	if s.RateBP == nil {
		return s, ps, nil
	}
	amount, err := Commission(w.Net, *s.RateBP)
	if err != nil {
		return State{}, nil, err
	}
	s.Amount = &amount
	if w.DeliveredAt == nil {
		return s, ps, nil
	}
	s.Returned = min(w.Returned, s.Quantity)
	if s.Reversed, err = CumulativeReversal(amount, s.Returned, s.Quantity); err != nil {
		return State{}, nil, err
	}
	s.DeliveredAt = w.DeliveredAt
	if s.Returned == s.Quantity {
		s.Status, s.CancelReason = StatusCancelled, CancelAllReturned
		return s, ps, nil
	}
	s.Seq++
	s.Status, s.ApproveAfter = StatusPending, approveAfter(w)
	if s.Net() > 0 {
		ps = append(ps, Posting{
			Kind: KindAccrual, Key: KindAccrual + ":" + strconv.Itoa(s.Seq), From: AccountAccrued, To: AccountPending, Amount: s.Net(),
		})
	}
	return s, ps, nil
}

// returns đảo phần khách vừa trả thêm của hoa hồng đã vào sổ, tính lũy kế.
func (s State) returns(w Want) (State, []Posting, error) {
	k := max(s.Returned, min(w.Returned, s.Quantity))
	target, err := CumulativeReversal(*s.Amount, k, s.Quantity)
	if err != nil {
		return State{}, nil, err
	}
	ps := s.take("return:"+strconv.Itoa(k), target-s.Reversed)
	s.Reversed, s.Returned = target, k
	switch {
	case k == s.Quantity && s.Status != StatusPaid:
		s.Status, s.CancelReason, s.ApproveAfter = StatusCancelled, CancelAllReturned, nil
		s.ApprovedAt = nil
	case s.Status == StatusPending && !s.DeliveredAt.Equal(*w.DeliveredAt):
		s.DeliveredAt, s.ApproveAfter = w.DeliveredAt, approveAfter(w)
	}
	return s, ps, nil
}

func approveAfter(w Want) *time.Time {
	t := w.DeliveredAt.AddDate(0, 0, w.WaitDays)
	return &t
}

// Approve chuyển hoa hồng chờ duyệt sang được duyệt lúc now.
func (s State) Approve(now time.Time) (State, []Posting) {
	var ps []Posting
	if s.Net() > 0 {
		ps = []Posting{{
			Kind: KindApprove, Key: KindApprove + ":" + strconv.Itoa(s.Seq), From: AccountPending, To: AccountApproved, Amount: s.Net(),
		}}
	}
	s.Status, s.ApprovedAt = StatusApproved, &now
	return s, ps
}
