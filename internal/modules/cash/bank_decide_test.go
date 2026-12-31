package cash_test

import (
	"strings"
	"testing"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/testkit"
)

// Bảng ca của Decide: tiền về lúc nào, thiếu thừa ra sao thì ghi bao nhiêu, đơn hết chờ chưa, giao dịch vào đâu.
func TestDecide(t *testing.T) {
	t.Parallel()
	const total = 500000
	open := cash.OrderSnap{Status: order.StatusNew, Awaiting: true, Remaining: total}
	with := func(status string, shipped bool, remaining int64) *cash.OrderSnap {
		return &cash.OrderSnap{Status: status, Shipped: shipped, Remaining: remaining}
	}
	review := func(amount int64, reason string) cash.Verdict {
		return cash.Verdict{Apply: amount, State: cash.TxnReview, Reason: reason}
	}
	full := cash.Verdict{Apply: total, State: cash.TxnMatched, MarkAttemptPaid: true, ClearHold: true}
	over := cash.Verdict{Apply: total + 1, State: cash.TxnReview, Reason: cash.ReviewOverpaid, MarkAttemptPaid: true, ClearHold: true}
	for _, c := range []struct {
		name    string
		order   *cash.OrderSnap
		attempt string
		amount  int64
		want    cash.Verdict
	}{
		{"đủ", &open, cash.AttemptPending, total, full},
		{"thiếu một đồng", &open, cash.AttemptPending, total - 1, review(total-1, cash.ReviewUnderpaid)},
		{"thừa một đồng", &open, cash.AttemptPending, total + 1, over},
		{
			"đủ, đơn không chờ (link)", with(order.StatusConfirmed, false, total), cash.AttemptPending, total,
			cash.Verdict{Apply: total, State: cash.TxnMatched, MarkAttemptPaid: true},
		},
		{"lượt đã trả", with(order.StatusNew, false, 0), cash.AttemptPaid, total, review(total, cash.ReviewOverpaid)},
		{"lượt đã trả, đơn vừa tăng tiền", with(order.StatusNew, false, total), cash.AttemptPaid, total, review(total, cash.ReviewOverpaid)},
		{"lượt hết hạn, đơn còn mới", &open, cash.AttemptExpired, total, full},
		{"lượt hết hạn, thiếu", &open, cash.AttemptExpired, total - 1, review(total-1, cash.ReviewUnderpaid)},
		{
			"mã cũ, đúng số còn thiếu", &open, cash.AttemptCancelled, total,
			cash.Verdict{Apply: total, State: cash.TxnReview, Reason: cash.ReviewOldCode, ClearHold: true},
		},
		{"mã cũ, thiếu", &open, cash.AttemptCancelled, total - 1, review(total-1, cash.ReviewUnderpaid)},
		{
			"mã cũ, thừa", &open, cash.AttemptCancelled, total + 1,
			cash.Verdict{Apply: total + 1, State: cash.TxnReview, Reason: cash.ReviewOverpaid, ClearHold: true},
		},
		{"đơn hủy", with(order.StatusCancelled, false, total), cash.AttemptPending, total, review(total, cash.ReviewOrderCancelled)},
		{"đơn hủy khi đã có vận đơn", with(order.StatusCancelled, true, total), cash.AttemptExpired, total, review(total, cash.ReviewOrderCancelled)},
		{"đã xác nhận, có vận đơn", with(order.StatusConfirmed, true, total), cash.AttemptPending, total, review(total, cash.ReviewOrderShipped)},
		{"chờ hãng hủy", with(order.StatusCancelRequested, false, total), cash.AttemptPending, total, review(total, cash.ReviewOrderShipped)},
		{"đã giao", with(order.StatusDelivered, false, total), cash.AttemptPending, total, review(total, cash.ReviewOrderShipped)},
		{"hãng hoàn", with(order.StatusReturned, false, total), cash.AttemptPending, total, review(total, cash.ReviewOrderShipped)},
		{"không có lượt", nil, "", total, review(0, cash.ReviewUnmatched)},
	} {
		var at *cash.AttemptState
		if c.attempt != "" {
			at = &cash.AttemptState{Status: c.attempt}
		}
		if got := cash.Decide(c.order, at, c.amount); got != c.want {
			t.Errorf("%s: %+v, muốn %+v", c.name, got, c.want)
		}
	}
}

// Ghi log cả giao dịch lẫn sự kiện vào thì nội dung chuyển khoản, người chuyển, mã của SePay đều bị che.
func TestBankTxn_LogValue(t *testing.T) {
	t.Parallel()
	in := cash.Incoming{
		ProviderTxnID: "69345", Amount: 1000, Content: "NGUYEN VAN A chuyen tien", PayerAccount: "9990001112223",
		PayerName: "NGUYEN VAN B", ProviderCode: "elz7k2m9pqr",
	}
	log, buf := testkit.CaptureLog(t)
	log.Info("thử", "in", in, "txn", cash.BankTxnView{Content: in.Content, PayerAccount: in.PayerAccount, PayerName: in.PayerName},
		"event", cash.BankTxnEvent{RouteKey: "TuyenBiMat", Txn: in}, "content", in.Content)
	if !strings.Contains(buf.String(), "69345") {
		t.Fatal("log không có mã giao dịch")
	}
	for _, private := range []string{"NGUYEN VAN", "9990001112223", "elz7k2m9pqr", "TuyenBiMat"} {
		if strings.Contains(buf.String(), private) {
			t.Errorf("log lộ %q", private)
		}
	}
}
