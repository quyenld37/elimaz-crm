package calc_test

import (
	"reflect"
	"testing"
	"time"

	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/modules/affiliate/internal/calc"
)

var deliveredAt = time.Date(2027, 1, 6, 3, 0, 0, 0, time.UTC) //nolint:gochecknoglobals // hằng của test

func estimated(qty int, net int64, rate int) calc.State {
	amount, _ := calc.Commission(net, rate)
	return calc.State{Quantity: qty, Eligible: net, RateBP: &rate, Amount: &amount, Status: calc.StatusEstimated}
}

func advance(t *testing.T, s calc.State, w calc.Want) (calc.State, []calc.Posting) {
	t.Helper()
	out, ps, err := calc.Advance(s, w)
	if err != nil {
		t.Fatal(err)
	}
	again, none, err := calc.Advance(out, w)
	if err != nil || len(none) != 0 || !reflect.DeepEqual(again, out) {
		t.Fatalf("gọi lại cùng điều kiện phải không đổi gì: %+v → %+v, %v, %v", out, again, none, err)
	}
	return out, ps
}

func one(t *testing.T, ps []calc.Posting, kind, from, to string, amount int64) {
	t.Helper()
	if len(ps) != 1 || ps[0].Kind != kind || ps[0].From != from || ps[0].To != to || ps[0].Amount != amount {
		t.Fatalf("muốn một bút toán %s %s→%s %d, có %+v", kind, from, to, amount, ps)
	}
}

func delivered(returned int) calc.Want {
	return calc.Want{Quantity: 2, Net: 480000, DeliveredAt: &deliveredAt, Returned: returned, WaitDays: 14}
}

func TestAdvance_DeliverReturnApprove(t *testing.T) {
	s, ps := advance(t, estimated(2, 480000, 400), delivered(0))
	one(t, ps, "accrual", "accrued", "pending", 19200)
	if s.Status != "pending" || !s.ApproveAfter.Equal(deliveredAt.AddDate(0, 0, 14)) {
		t.Fatalf("giao xong: %+v", s)
	}
	s, ps = advance(t, s, delivered(1))
	one(t, ps, "reversal", "pending", "accrued", 9600)
	s, ps = s.Approve(deliveredAt.AddDate(0, 0, 14))
	one(t, ps, "approve", "pending", "approved", 9600)
	s, ps = advance(t, s, delivered(2))
	one(t, ps, "reversal", "approved", "accrued", 9600)
	if s.Status != "cancelled" || s.CancelReason != calc.CancelAllReturned || s.Net() != 0 {
		t.Fatalf("trả hết: %+v", s)
	}
}

func TestAdvance_PaidThenReturned(t *testing.T) {
	s, _ := advance(t, estimated(2, 480000, 400), delivered(0))
	s, _ = s.Approve(deliveredAt)
	s.Status = calc.StatusPaid
	s, ps := advance(t, s, delivered(1))
	one(t, ps, "clawback", "approved", "accrued", 9600)
	if s.Status != "paid" || s.Reversed != 9600 {
		t.Fatalf("đã trả rồi khách mới hoàn: %+v", s)
	}
}

func TestAdvance_DeliveryReversedThenRedelivered(t *testing.T) {
	s, _ := advance(t, estimated(2, 480000, 400), delivered(0))
	w := calc.Want{Quantity: 2, Net: 480000, WaitDays: 14}
	s, ps := advance(t, s, w)
	one(t, ps, "reversal", "pending", "accrued", 19200)
	if s.Status != "estimated" || s.ApproveAfter != nil {
		t.Fatalf("hãng đảo giao: %+v", s)
	}
	s, ps = advance(t, s, delivered(0))
	one(t, ps, "accrual", "accrued", "pending", 19200)
	if ps[0].Key != "accrual:2" || s.Seq != 2 {
		t.Fatalf("giao lại phải có khóa mới: %+v %+v", s, ps)
	}
	s, ps = advance(t, s, calc.Want{Close: calc.CancelReturned})
	one(t, ps, "reversal", "pending", "accrued", 19200)
	if s.Status != "cancelled" {
		t.Fatalf("hoàn về: %+v", s)
	}
}

// Đơn hoàn về (Close) khi hoa hồng đã duyệt hay đã chi mà sự kiện đảo giao chưa chạy: đảo hoặc thu hồi đủ, một bút toán.
func TestAdvance_CarrierReturnAfterApproved(t *testing.T) {
	for status, kind := range map[string]string{calc.StatusApproved: "reversal", calc.StatusPaid: "clawback"} {
		s, _ := advance(t, estimated(2, 480000, 400), delivered(0))
		s, _ = s.Approve(deliveredAt)
		s.Status = status
		s, ps := advance(t, s, calc.Want{Close: calc.CancelReturned})
		one(t, ps, kind, "approved", "accrued", 19200)
		if s.Status != "cancelled" || s.CancelReason != calc.CancelReturned || s.ApprovedAt == nil {
			t.Fatalf("%s rồi hoàn về: %+v", status, s)
		}
	}
}

func TestAdvance_EditAndNoRule(t *testing.T) {
	s, ps := advance(t, estimated(2, 480000, 400), calc.Want{Quantity: 1, Net: 230000})
	if len(ps) != 0 || *s.Amount != 9200 || s.Quantity != 1 {
		t.Fatalf("sửa đơn: %+v %v", s, ps)
	}
	none := calc.State{Quantity: 1, Eligible: 100000, Status: calc.StatusEstimated}
	s, ps = advance(t, none, calc.Want{Quantity: 1, Net: 100000, DeliveredAt: &deliveredAt, WaitDays: 14})
	if len(ps) != 0 || s.Status != "estimated" || s.Amount != nil {
		t.Fatalf("chưa có quy tắc thì không vào sổ: %+v %v", s, ps)
	}
	s, ps = advance(t, estimated(1, 100000, 0), calc.Want{Quantity: 1, Net: 100000, DeliveredAt: &deliveredAt, WaitDays: 14})
	if len(ps) != 0 || s.Status != "pending" {
		t.Fatalf("tỷ lệ 0: %+v %v", s, ps)
	}
}

// Chuỗi ngẫu nhiên giao, đảo giao, trả từng phần, hủy, đổi CTV, duyệt, chi: sổ luôn khớp trạng thái, không ngăn nào lệch
// 1 đồng, không khóa nào dùng hai lần [CT05–CT08, TD10].
func TestAdvance_Property(t *testing.T) { //nolint:gocognit // một chuỗi sự kiện ngẫu nhiên đọc liền mạch hơn tách hàm
	rapid.Check(t, func(rt *rapid.T) {
		qty := rapid.IntRange(1, 5).Draw(rt, "qty")
		net := rapid.Int64Range(0, 5_000_000).Draw(rt, "net")
		s := estimated(qty, net, rapid.IntRange(0, 3000).Draw(rt, "rate"))
		book, keys, returned := map[string]int64{}, map[string]bool{}, 0
		var paidOut int64
		post := func(ps []calc.Posting) {
			for _, p := range ps {
				if p.Amount <= 0 || keys[p.Key] {
					rt.Fatalf("bút toán sai hay trùng khóa: %+v", p)
				}
				keys[p.Key] = true
				book[p.From] -= p.Amount
				book[p.To] += p.Amount
			}
		}
		for range rapid.IntRange(1, 25).Draw(rt, "steps") {
			w := calc.Want{Quantity: qty, Net: net, WaitDays: 14}
			switch rapid.SampledFrom([]string{"deliver", "deliver", "return", "undeliver", "close", "approve", "pay"}).Draw(rt, "op") {
			case "return":
				returned = rapid.IntRange(returned, qty).Draw(rt, "returned")
				fallthrough
			case "deliver":
				w.DeliveredAt, w.Returned = &deliveredAt, returned
			case "close":
				w.Close = calc.CancelRejected
			case "approve":
				if s.Status == calc.StatusPending {
					var ps []calc.Posting
					s, ps = s.Approve(deliveredAt)
					post(ps)
				}
				continue
			case "pay":
				if s.Status == calc.StatusApproved && book["approved"] > 0 {
					paidOut += book["approved"]
					book["paid"] += book["approved"]
					book["approved"], s.Status = 0, calc.StatusPaid
				}
				continue
			}
			var ps []calc.Posting
			var err error
			if s, ps, err = calc.Advance(s, w); err != nil {
				rt.Fatal(err)
			}
			post(ps)
			if _, again, err := calc.Advance(s, w); err != nil || len(again) != 0 {
				rt.Fatalf("sự kiện lặp sinh bút toán: %v %v", again, err)
			}
			var pending, open int64
			switch s.Status {
			case calc.StatusPending:
				pending, open = s.Net(), s.Net()
			case calc.StatusApproved, calc.StatusPaid:
				open = s.Net()
			}
			if book["pending"] != pending || -book["accrued"] != open || book["paid"] != paidOut ||
				book["pending"]+book["approved"]+book["accrued"]+book["paid"] != 0 {
				rt.Fatalf("sổ lệch: %+v sổ %v", s, book)
			}
			if s.Reversed < 0 || (s.Amount != nil && s.Reversed > *s.Amount) {
				rt.Fatalf("đảo quá hoa hồng: %+v", s)
			}
		}
	})
}
