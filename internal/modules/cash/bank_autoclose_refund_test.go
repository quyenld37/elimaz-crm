package cash_test

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/order"
)

// Dòng chuyển thiếu của đơn đã hủy, dòng "đơn đã hủy", dòng "đơn đã gửi hãng" tự đóng khi shop không còn phải hoàn đồng nào cho
// khách (chủ shop 02/01/2027: "Làm tự đóng đi").

// wantLeft đòi dòng id còn ở Cần xử lý và hiện đúng số còn phải hoàn khách.
func (e *attemptEnv) wantLeft(id uuid.UUID, left int64) {
	e.t.Helper()
	items, _ := e.listTxns("review", cash.BankTxnFilter{}, nil, 50)
	for _, it := range items {
		if it.ID == id {
			if it.RefundRemaining != left {
				e.t.Errorf("còn phải hoàn %d, muốn %d", it.RefundRemaining, left)
			}
			return
		}
	}
	e.t.Errorf("tab Cần xử lý không có dòng %s", id)
}

// lateShipped: đơn 630.000 gửi hãng với thu hộ đủ, rồi khách chuyển amount; khoản order_excess đã mở.
func (e *attemptEnv) lateShipped(id string, amount int64) (order.Order, cash.AttemptView, cash.BankTxnView) {
	e.t.Helper()
	o := e.orderD2()
	at := e.mustLink(o.ID).Attempt
	if _, err := e.shipD2(o.ID); err != nil {
		e.t.Fatal(err)
	}
	v := e.mustIngest(at.AccountID, e.transfer(id, at.TransferCode, amount))
	e.wantTxn(v, o, cash.TxnReview, cash.ReviewOrderShipped)
	e.moneyIn(v)
	e.wantRefund(o.ID, cash.RefundOrderExcess, amount)
	return o, at, v
}

// Chuyển thiếu hai lần rồi hủy đơn: trả một phần thì cả hai dòng ở lại, trả đủ thì cả hai tự đóng, không vào Đã thanh toán.
func TestAutoClose_UnderpaidCancelledRefunded(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, at, first := e.short("1", 100000)
	second := e.mustIngest(at.AccountID, e.transfer("2", at.TransferCode, 200000))
	e.cancel(o.ID)
	e.mustDeliver(e.orderEvent(o.ID, "order.cancelled"))
	e.wantStillOpen(first.ID, cash.ReviewUnderpaid)
	ob := e.oneObligation(o.ID).ID
	e.mustPay(ob, 120000)
	e.wantStillOpen(first.ID, cash.ReviewUnderpaid)
	e.wantStillOpen(second.ID, cash.ReviewUnderpaid)
	e.wantLeft(first.ID, 180000)
	e.mustPay(ob, 180000)
	e.wantAutoClosedAs(first, o, cash.ResolutionRefunded)
	e.wantAutoClosedAs(second, o, cash.ResolutionRefunded)
	if c := e.countTxns(cash.BankTxnFilter{}); c.Review != 0 || c.Paid != 0 {
		t.Errorf("số đếm: %+v; muốn 0, 0", c)
	}
}

// Tiền về sau khi đơn hủy: khoản hoàn của lần trước đã trả đủ mà tiền mới chưa được tính thì dòng mới ở lại; trả nốt mới đóng.
func TestAutoClose_CancelledOrderRefunded(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, first := e.paidAfterCancel(true)
	late := e.mustIngest(first.AccountID, e.transfer("2", first.TransferCode, 50000))
	ob := e.oneObligation(o.ID).ID
	e.mustPay(ob, 630000)
	e.wantStillOpen(first.ID, cash.ReviewOrderCancelled)
	e.wantStillOpen(late.ID, cash.ReviewOrderCancelled)
	e.moneyIn(late)
	e.wantLeft(late.ID, 50000)
	e.mustPay(ob, 50000)
	e.wantAutoClosedAs(first, o, cash.ResolutionRefunded)
	e.wantAutoClosedAs(late, o, cash.ResolutionRefunded)
}

// Nhân viên chọn không hoàn: dòng đóng nhưng không ghi là đã trả khách.
func TestAutoClose_CancelledOrderWaived(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, v := e.paidAfterCancel(true)
	if _, err := e.waive(e.oneObligation(o.ID).ID, "khách cho shop"); err != nil {
		t.Fatal(err)
	}
	e.wantAutoClosedAs(v, o, cash.ResolutionExcessNotDue)
}

// Tiền về lúc đơn ở hãng: trả một phần thì ở lại, trả đủ thì đóng với refunded; thu hộ của hãng không đổi.
func TestAutoClose_ShippedOrderRefunded(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, _, v := e.lateShipped("1", 630000)
	ob := e.oneObligation(o.ID).ID
	e.mustPay(ob, 300000)
	e.wantStillOpen(v.ID, cash.ReviewOrderShipped)
	e.wantLeft(v.ID, 330000)
	e.mustPay(ob, 330000)
	e.wantAutoClosedAs(v, o, cash.ResolutionRefunded)
	if got := e.money(o.ID); got.cod != 630000 {
		t.Errorf("thu hộ thành %d", got.cod)
	}
	if c := e.countTxns(cash.BankTxnFilter{}); c.Review != 0 || c.Paid != 0 {
		t.Errorf("số đếm: %+v; muốn 0, 0", c)
	}
}

// Vận đơn bị gỡ: tiền về sau vào đơn, không còn phải hoàn thì dòng đóng và nằm ở Đã thanh toán, kể cả khi đã hoàn một phần.
func TestAutoClose_ShippedOrderDetached(t *testing.T) {
	t.Parallel()
	for refunded, resolution := range map[int64]string{0: cash.ResolutionExcessNotDue, 230000: cash.ResolutionExcessRefunded} {
		e := newAttemptEnv(t)
		o, _, v := e.lateShipped("1", 630000)
		if refunded > 0 {
			e.mustPay(e.oneObligation(o.ID).ID, refunded)
		}
		e.detachShipment(o.ID)
		e.mustDeliver(e.orderEvent(o.ID, order.TopicOrderUpdated))
		e.wantAutoClosedAs(v, o, resolution)
		if c := e.countTxns(cash.BankTxnFilter{}); c.Review != 0 || c.Paid != 1 {
			t.Errorf("đã hoàn %d: số đếm %+v; muốn 0, 1", refunded, c)
		}
	}
}

// latePartial: như lateShipped 630.000 với thu hộ 630.000, rồi hãng giao một trong hai món (khách phải trả 330.000) và thu
// collected: phần phải hoàn chuyển sang khoản partial_delivery. Trả về khoản đó.
func (e *attemptEnv) latePartial(id string, collected int64) (order.Order, cash.BankTxnView, cash.RefundObligation) {
	e.t.Helper()
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error { return order.EnsureDefaults(e.t.Context(), tx, e.tenant) })
	o, _, v := e.lateShipped(id, 630000)
	f := &feed{e: e.payEnv, seen: map[uuid.UUID]bool{}}
	f.partialDeliveryOf(o, *e.get(o.ID).CurrentShipmentID, collected)
	for _, ob := range e.obligations(o.ID) {
		if ob.Source == cash.RefundPartialDelivery {
			return o, v, ob
		}
	}
	e.t.Fatal("giao một phần mà không có khoản partial_delivery")
	return o, v, cash.RefundObligation{}
}

// Hãng giao một phần: khoản thừa khép nhưng shop còn nợ ở khoản giao một phần, nên dòng ở lại tới khi trả đủ khoản đó.
func TestAutoClose_ShippedPartialDelivery(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		collected, owed int64
		resolution      string
	}{
		{300000, 600000, cash.ResolutionExcessRefunded}, // đơn giữ 30.000 của lần chuyển khoản
		{330000, 630000, cash.ResolutionRefunded},
	} {
		e := newAttemptEnv(t)
		o, v, ob := e.latePartial("1", c.collected)
		if ob.Amount != c.owed {
			t.Fatalf("hãng thu %d: phải hoàn %d, muốn %d", c.collected, ob.Amount, c.owed)
		}
		e.wantStillOpen(v.ID, cash.ReviewOrderShipped)
		e.wantLeft(v.ID, c.owed)
		e.mustPay(ob.ID, 200000)
		e.wantStillOpen(v.ID, cash.ReviewOrderShipped)
		e.mustPay(ob.ID, c.owed-200000)
		e.wantAutoClosedAs(v, o, c.resolution)
	}
}

// Migration 0924 sửa dòng 0923 đóng nhầm ở đơn giao một phần: còn phải hoàn → về Cần xử lý; đã trả đủ → đúng cách đóng.
func TestMigration0924_PartialDelivery(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	_, owed, _ := e.latePartial("1", 300000)
	_, paid, ob := e.latePartial("2", 300000)
	e.mustPay(ob.ID, 600000)
	paid = e.stuck(paid)
	e.runBackfill("0923_cash_bank_txn_refunded.sql")
	e.runBackfill("0924_cash_bank_txn_partial_owed.sql")
	e.wantStillOpen(owed.ID, cash.ReviewOrderShipped)
	e.wantLeft(owed.ID, 600000)
	if n := e.count(`SELECT count(*) FROM cash.bank_transactions WHERE id = $1 AND state = 'resolved' AND resolution = 'excess_refunded'`, paid.ID); n != 1 {
		t.Error("dòng đã trả đủ khoản giao một phần không đóng với excess_refunded")
	}
}

// Migration 0923 trên dòng của bản cũ: đơn hủy đã hoàn đủ, đơn đã gửi hãng đã hoàn đủ → refunded; đơn hủy được miễn →
// excess_not_due; còn phải hoàn, hay tiền về sau mà chưa tính → giữ nguyên.
func TestMigration0923_ClosesRefunded(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	cancelledShort := func(id string) (order.Order, cash.AttemptView, cash.BankTxnView) {
		o, at, v := e.short(id, 100000)
		e.cancel(o.ID)
		e.mustDeliver(e.orderEvent(o.ID, "order.cancelled"))
		return o, at, v
	}
	paidOrder, _, paid := cancelledShort("1")
	e.mustPay(e.oneObligation(paidOrder.ID).ID, 100000)
	paid = e.stuck(paid)
	waivedOrder, _, waived := cancelledShort("2")
	if _, err := e.waive(e.oneObligation(waivedOrder.ID).ID, "khách cho shop"); err != nil {
		t.Fatal(err)
	}
	waived = e.stuck(waived)
	_, _, owed := cancelledShort("3")
	lateOrder, lateAt, lateFirst := cancelledShort("4")
	e.mustPay(e.oneObligation(lateOrder.ID).ID, 100000)
	lateFirst = e.stuck(lateFirst)
	late := e.mustIngest(lateAt.AccountID, e.transfer("5", lateAt.TransferCode, 50000))
	shippedOrder, _, shipped := e.lateShipped("6", 70000)
	e.mustPay(e.oneObligation(shippedOrder.ID).ID, 70000)
	shipped = e.stuck(shipped)
	_, _, shippedOwed := e.lateShipped("7", 80000)

	e.runBackfill("0923_cash_bank_txn_refunded.sql")
	e.runBackfill("0924_cash_bank_txn_partial_owed.sql") // lên cùng bản: không đụng các ca này
	for name, c := range map[string]struct {
		id                uuid.UUID
		state, resolution string
	}{
		"đơn hủy đã hoàn đủ":        {paid.ID, "resolved", "refunded"},
		"đơn hủy được miễn":         {waived.ID, "resolved", "excess_not_due"},
		"đơn hủy còn phải hoàn":     {owed.ID, "review", ""},
		"đơn hủy có tiền về sau":    {lateFirst.ID, "review", ""},
		"tiền về sau chưa tính":     {late.ID, "review", ""},
		"đã gửi hãng, hoàn đủ":      {shipped.ID, "resolved", "refunded"},
		"đã gửi hãng, còn phải trả": {shippedOwed.ID, "review", ""},
	} {
		var state, resolution string
		e.must(func(ctx context.Context, tx pgx.Tx) error {
			return tx.QueryRow(ctx, `SELECT state, coalesce(resolution, '') FROM cash.bank_transactions WHERE id = $1`, c.id).Scan(&state, &resolution)
		})
		if state != c.state || resolution != c.resolution {
			t.Errorf("%s: %s/%q, muốn %s/%q", name, state, resolution, c.state, c.resolution)
		}
	}
}
