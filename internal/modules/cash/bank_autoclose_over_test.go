package cash_test

import (
	"io/fs"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/migrations"
)

// Dòng chuyển thừa tự đóng khi phần thừa của đơn đã giải quyết xong (chủ shop 01/01/2027: "Làm theo cách này").

// over: đơn chờ chuyển khoản 630.000, khách chuyển 630.000 + extra; khoản order_excess đã mở.
func (e *attemptEnv) over(id string, extra int64) (order.Order, cash.AttemptView, cash.BankTxnView) {
	e.t.Helper()
	o, at := e.waiting()
	v := e.mustIngest(at.AccountID, e.transfer(id, at.TransferCode, 630000+extra))
	e.wantTxn(v, o, cash.TxnReview, cash.ReviewOverpaid)
	e.moneyIn(v)
	e.wantRefund(o.ID, cash.RefundOrderExcess, extra)
	return o, at, v
}

// wantOverClosed đòi dòng chuyển thừa v tự đóng với resolution: không có người đóng, đúng một dòng audit, có báo màn hình.
func (e *attemptEnv) wantOverClosed(v cash.BankTxnView, o order.Order, resolution string) {
	e.t.Helper()
	if n := e.count(`SELECT count(*) FROM cash.bank_transactions WHERE id = $1 AND state = 'resolved' AND resolution = $3
		AND review_reason = 'overpaid' AND resolved_by IS NULL AND resolved_at IS NOT NULL AND version = $2`, v.ID, v.Version+1, resolution); n != 1 {
		e.t.Errorf("dòng chuyển thừa chưa tự đóng với %s", resolution)
	}
	rows := e.audits.of(v.ID)
	if len(rows) != 1 || rows[0].Action != cash.AuditBankTxnAutoClose || rows[0].After["orderId"] != o.ID.String() ||
		rows[0].After["resolution"] != resolution || len(rows[0].After) != 3 {
		e.t.Errorf("audit của lần tự đóng: %+v", rows)
	}
	if e.signals(v.ID) < 2 {
		e.t.Error("tự đóng mà không báo màn hình")
	}
}

func (e *attemptEnv) mustPay(id uuid.UUID, amount int64) {
	e.t.Helper()
	if _, err := e.pay(id, amount); err != nil {
		e.t.Fatalf("hoàn %d: %v", amount, err)
	}
}

// Trả một phần: dòng ở lại, hiện số còn phải hoàn. Trả đủ: dòng đóng ngay trong lần trả, vào Đã thanh toán; sự kiện giao lại
// không đổi gì thêm.
func TestAutoClose_OverpaidRefundedInParts(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, _, v := e.over("1", 70000)
	ob := e.obligations(o.ID)[0].ID
	e.mustPay(ob, 30000)
	e.wantStillOpen(v.ID, cash.ReviewOverpaid)
	if items, _ := e.listTxns("review", cash.BankTxnFilter{}, nil, 10); len(items) != 1 || items[0].RefundRemaining != 40000 {
		t.Errorf("dòng sau khi trả một phần: %+v; muốn còn phải hoàn 40.000", items)
	}
	e.mustPay(ob, 40000)
	e.wantOverClosed(v, o, cash.ResolutionExcessRefunded)
	if c := e.countTxns(cash.BankTxnFilter{}); c.Review != 0 || c.Paid != 1 {
		t.Errorf("số đếm: %+v; muốn Cần xử lý 0, Đã thanh toán 1", c)
	}
	if items, _ := e.listTxns("paid", cash.BankTxnFilter{}, nil, 10); len(items) != 1 || items[0].ID != v.ID || items[0].RefundRemaining != 0 {
		t.Errorf("tab Đã thanh toán: %+v", items)
	}
	e.moneyIn(v)
	e.wantOverClosed(v, o, cash.ResolutionExcessRefunded)
	if got := e.get(o.ID); got.PrepaidTotal != 630000 {
		t.Errorf("đơn còn %d đã trả, muốn 630.000", got.PrepaidTotal)
	}
}

// Nhân viên chọn không hoàn: dòng đóng với excess_not_due, không ghi là đã trả khách.
func TestAutoClose_OverpaidWaived(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, _, v := e.over("1", 70000)
	if _, err := e.waive(e.obligations(o.ID)[0].ID, "khách cho shop"); err != nil {
		t.Fatal(err)
	}
	e.wantOverClosed(v, o, cash.ResolutionExcessNotDue)
	if c := e.countTxns(cash.BankTxnFilter{}); c.Review != 0 || c.Paid != 1 {
		t.Errorf("số đếm: %+v", c)
	}
}

// Đơn sửa đắt lên, phần thừa thành tiền của đơn: hệ thống khép khoản hoàn và đóng dòng.
func TestAutoClose_OverpaidNoLongerDue(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, _, v := e.over("1", 70000)
	e.shipping(e.get(o.ID), 100000) // phí ship 30.000 → 100.000: tổng 700.000
	e.wantStillOpen(v.ID, cash.ReviewOverpaid)
	e.mustDeliver(e.orderEvent(o.ID, order.TopicOrderUpdated))
	e.wantOverClosed(v, o, cash.ResolutionExcessNotDue)
}

// Chuyển thừa hai lần: trả hết khoản của lần đầu trong lúc lần hai vừa về, hệ thống chưa kịp tính, thì chưa đóng dòng nào. Tính
// xong khoản hoàn mở lại đúng phần mới; trả nốt thì cả hai dòng đóng.
func TestAutoClose_OverpaidTwice_WaitsForNewMoney(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, at, first := e.over("1", 70000)
	second := e.mustIngest(at.AccountID, e.transfer("2", at.TransferCode, 50000))
	e.wantTxn(second, o, cash.TxnReview, cash.ReviewOverpaid)
	ob := e.obligations(o.ID)[0].ID
	e.mustPay(ob, 70000)
	e.wantStillOpen(first.ID, cash.ReviewOverpaid)
	e.wantStillOpen(second.ID, cash.ReviewOverpaid)
	e.moneyIn(second)
	e.wantStillOpen(first.ID, cash.ReviewOverpaid)
	e.wantStillOpen(second.ID, cash.ReviewOverpaid)
	e.mustPay(ob, 50000)
	e.wantOverClosed(first, o, cash.ResolutionExcessRefunded)
	e.wantOverClosed(second, o, cash.ResolutionExcessRefunded)
}

// Chuyển thừa rồi đơn hủy: trả riêng phần thừa thì chưa đóng (còn phải hoàn tiền đơn). Hoàn hết thì đóng với refunded, không vào
// Đã thanh toán vì đơn không giữ đồng nào.
func TestAutoClose_OverpaidThenCancelled(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, _, v := e.over("1", 70000)
	excess := e.obligations(o.ID)[0].ID
	e.cancel(o.ID)
	e.mustPay(excess, 70000)
	e.wantStillOpen(v.ID, cash.ReviewOverpaid) // order.cancelled chưa tới: khoản hoàn tiền đơn chưa mở
	e.mustDeliver(e.orderEvent(o.ID, "order.cancelled"))
	e.wantStillOpen(v.ID, cash.ReviewOverpaid)
	for _, ob := range e.obligations(o.ID) {
		if ob.Source == cash.RefundOrderCancel {
			e.mustPay(ob.ID, 630000)
		}
	}
	e.wantOverClosed(v, o, cash.ResolutionRefunded)
	if c := e.countTxns(cash.BankTxnFilter{}); c.Review != 0 || c.Paid != 0 {
		t.Errorf("số đếm: %+v; muốn 0, 0", c)
	}
}

// Đơn hủy, trả khách tiền đơn mà miễn phần thừa (hay ngược lại), theo thứ tự nào thì dòng cũng chỉ đóng khi cả hai khoản đã xong.
func TestAutoClose_OverpaidCancelled_PartWaived(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	for i, c := range []struct {
		name, waive, resolution string
		waiveFirst              bool
	}{
		{"trả tiền đơn rồi miễn phần thừa", cash.RefundOrderExcess, cash.ResolutionRefunded, false},
		{"miễn phần thừa rồi trả tiền đơn", cash.RefundOrderExcess, cash.ResolutionRefunded, true},
		{"trả phần thừa rồi miễn tiền đơn", cash.RefundOrderCancel, cash.ResolutionExcessRefunded, false},
	} {
		o, _, v := e.over(strconv.Itoa(i+1), 70000)
		e.cancel(o.ID)
		e.mustDeliver(e.orderEvent(o.ID, "order.cancelled"))
		steps := []func(){
			func() {
				for _, ob := range e.obligations(o.ID) {
					if ob.Source != c.waive {
						e.mustPay(ob.ID, ob.Amount)
					}
				}
			},
			func() {
				for _, ob := range e.obligations(o.ID) {
					if ob.Source != c.waive {
						continue
					}
					if _, err := e.waive(ob.ID, "khách cho shop"); err != nil {
						t.Fatalf("%s: %v", c.name, err)
					}
				}
			},
		}
		if c.waiveFirst {
			slices.Reverse(steps)
		}
		steps[0]()
		e.wantStillOpen(v.ID, cash.ReviewOverpaid)
		steps[1]()
		e.wantOverClosed(v, o, c.resolution)
	}
}

// Dòng của bản cũ còn treo sau khi đã trả đủ phần thừa: bấm Chuyển sang Cần hoàn khách thì đóng với excess_refunded, không mở
// khoản mới.
func TestResolveOverpaid_AlreadyRepaid(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, _, v := e.over("1", 70000)
	e.mustPay(e.obligations(o.ID)[0].ID, 70000)
	if _, err := e.resolve(e.stuck(v), cash.ResolutionRefundOpened, ""); err != nil {
		t.Fatal(err)
	}
	e.wantClosed(v.ID, cash.ResolutionExcessRefunded)
	if obs := e.obligations(o.ID); len(obs) != 1 || obs[0].Status != cash.RefundPaid || obs[0].PaidAmount != 70000 {
		t.Errorf("khoản hoàn sau khi đóng: %+v", obs)
	}
}

// Nhân viên tự bấm Chuyển sang Cần hoàn khách: dòng vẫn ở Đã thanh toán (đơn đã nhận đủ tiền), trả xong không đóng lại lần nữa.
func TestOverpaid_RefundOpenedByHand_StaysPaid(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, _, v := e.over("1", 70000)
	if _, err := e.resolve(v, cash.ResolutionRefundOpened, ""); err != nil {
		t.Fatal(err)
	}
	if c := e.countTxns(cash.BankTxnFilter{}); c.Review != 0 || c.Paid != 1 {
		t.Errorf("số đếm: %+v", c)
	}
	if items, _ := e.listTxns("paid", cash.BankTxnFilter{}, nil, 10); len(items) != 1 {
		t.Errorf("tab Đã thanh toán có %d dòng", len(items))
	}
	e.mustPay(e.obligations(o.ID)[0].ID, 70000)
	e.wantClosed(v.ID, cash.ResolutionRefundOpened)
}

// Migration 0921 trên dòng của bản cũ: đã hoàn đủ → excess_refunded; đã miễn → excess_not_due; còn phải hoàn, hay tiền về sau
// lần tính cuối của khoản hoàn → giữ nguyên; dòng đã đóng tay với refunded của đơn còn giữ tiền → excess_refunded.
func TestMigration0921_ClosesSettledOverpaid(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	paidOrder, _, paid := e.over("1", 70000)
	e.mustPay(e.obligations(paidOrder.ID)[0].ID, 70000)
	paid = e.stuck(paid)
	waivedOrder, _, waived := e.over("2", 50000)
	if _, err := e.waive(e.obligations(waivedOrder.ID)[0].ID, "khách cho shop"); err != nil {
		t.Fatal(err)
	}
	waived = e.stuck(waived)
	_, _, open := e.over("3", 40000)
	lateOrder, _, late := e.over("4", 30000)
	e.mustPay(e.obligations(lateOrder.ID)[0].ID, 30000)
	late = e.stuck(late)
	e.staff.ExecSQL(t, e.tenant, `UPDATE cash.refund_obligations SET updated_at = $2::timestamptz - interval '1 hour' WHERE order_id = $1`,
		lateOrder.ID, e.now)
	e.staff.ExecSQL(t, e.tenant, `UPDATE cash.bank_transactions SET created_at = $2 WHERE id = $1`, late.ID, e.now)
	handOrder, _, hand := e.over("5", 20000)
	e.mustPay(e.obligations(handOrder.ID)[0].ID, 20000)
	e.staff.ExecSQL(t, e.tenant, `UPDATE cash.bank_transactions SET resolution = 'refunded' WHERE id = $1`, hand.ID)

	sql, err := fs.ReadFile(migrations.FS, "0921_cash_bank_txn_excess.sql")
	if err != nil {
		t.Fatal(err)
	}
	_, block, ok := strings.Cut(string(sql), "-- +goose StatementBegin")
	block, _, ok2 := strings.Cut(block, "-- +goose StatementEnd")
	if !ok || !ok2 {
		t.Fatal("migration 0921 không có khối điền dữ liệu")
	}
	if _, err := e.staff.Owner.Pool.Exec(t.Context(), block); err != nil {
		t.Fatalf("chạy khối điền dữ liệu: %v", err)
	}
	for name, c := range map[string]struct {
		id                uuid.UUID
		state, resolution string
	}{
		"đã hoàn đủ":        {paid.ID, "resolved", "excess_refunded"},
		"đã miễn":           {waived.ID, "resolved", "excess_not_due"},
		"còn phải hoàn":     {open.ID, "review", ""},
		"tiền về sau":       {late.ID, "review", ""},
		"đóng tay refunded": {hand.ID, "resolved", "excess_refunded"},
	} {
		if n := e.count(`SELECT count(*) FROM cash.bank_transactions WHERE id = $1 AND state = $2 AND coalesce(resolution, '') = $3`,
			c.id, c.state, c.resolution); n != 1 {
			t.Errorf("%s: muốn %s/%q", name, c.state, c.resolution)
		}
	}
}
