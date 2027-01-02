package cash_test

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/queries"
)

// Xử lý tay giao dịch ở Cần xử lý (TT-7).

func ref(v cash.BankTxnView) cash.BankTxnRef { return cash.BankTxnRef{ID: v.ID, Version: v.Version} }

// unmatched ghi một giao dịch không mang mã đơn nào.
func (e *attemptEnv) unmatched(id string, amount int64) cash.BankTxnView {
	e.t.Helper()
	in := e.transfer(id, "", amount)
	in.Content = "chuyen tien khong ma"
	v := e.mustIngest(e.latestAccount(), in)
	if v.ReviewReason != cash.ReviewUnmatched {
		e.t.Fatalf("giao dịch không mã: %s/%s", v.State, v.ReviewReason)
	}
	return v
}

func (e *attemptEnv) attach(v cash.BankTxnView, orderID uuid.UUID) (out cash.BankTxnView, err error) {
	err = e.app(func(tx pgx.Tx) (err error) {
		out, err = e.svc.AttachBankTxn(e.t.Context(), tx, e.tenant, ref(v), orderID, e.actor())
		return err //nolint:wrapcheck // test
	})
	return out, err
}

func (e *attemptEnv) resolve(v cash.BankTxnView, resolution, note string) (out cash.BankTxnView, err error) {
	err = e.app(func(tx pgx.Tx) (err error) {
		out, err = e.svc.ResolveBankTxn(e.t.Context(), tx, e.tenant, ref(v), resolution, note, e.actor())
		return err //nolint:wrapcheck // test
	})
	return out, err
}

func (e *attemptEnv) recordHeld(v cash.BankTxnView) (out cash.BankTxnView, err error) {
	err = e.app(func(tx pgx.Tx) (err error) {
		out, err = e.svc.RecordHeldBankTxn(e.t.Context(), tx, e.tenant, ref(v), e.actor())
		return err //nolint:wrapcheck // test
	})
	return out, err
}

func (e *attemptEnv) restore(v cash.BankTxnView) (out cash.BankTxnView, o order.Order, err error) {
	err = e.app(func(tx pgx.Tx) (err error) {
		out, o, err = e.svc.RestoreOrderFromBankTxn(e.t.Context(), tx, e.tenant, ref(v), e.actor())
		return err //nolint:wrapcheck // test
	})
	return out, o, err
}

// paidAfterCancel: đơn chờ chuyển khoản bị hủy (hàng đã nhả), rồi khách chuyển đủ 630.000. refund: giao luôn payment.received
// cho bộ tính khoản hoàn và đòi khoản order_cancel 630.000 đang mở.
func (e *attemptEnv) paidAfterCancel(refund bool) (order.Order, cash.BankTxnView) {
	e.t.Helper()
	o, at := e.waiting()
	e.cancel(o.ID)
	e.mustDeliver(e.orderEvent(o.ID, "order.cancelled"))
	v := e.mustIngest(at.AccountID, e.transfer("1", at.TransferCode, 630000))
	if refund {
		e.moneyIn(v)
		e.wantRefund(o.ID, cash.RefundOrderCancel, 630000)
	}
	return o, v
}

// underpaid: đơn chờ chuyển khoản 630.000, khách chuyển 600.000.
func (e *attemptEnv) underpaid() (order.Order, cash.BankTxnView) {
	e.t.Helper()
	o, at := e.waiting()
	return o, e.mustIngest(at.AccountID, e.transfer("1", at.TransferCode, 600000))
}

// mustRestore bổ sung địa chỉ cho đơn mẫu rồi khôi phục đơn từ giao dịch v; đòi giao dịch đóng với order_restored.
func (e *attemptEnv) mustRestore(o order.Order, v cash.BankTxnView) order.Order {
	e.t.Helper()
	e.fullAddress(o.ID)
	_, got, err := e.restore(v)
	if err != nil {
		e.t.Fatal(err)
	}
	e.wantClosed(v.ID, cash.ResolutionOrderRestored)
	return got
}

// wantClosed kiểm dòng id đã đóng với cách đóng resolution và tên người làm.
func (e *attemptEnv) wantClosed(id uuid.UUID, resolution string) {
	e.t.Helper()
	if n := e.count(`SELECT count(*) FROM cash.bank_transactions WHERE id = $1 AND state = 'resolved' AND resolution = $2
		AND resolved_by = $3 AND resolved_at IS NOT NULL`, id, resolution, e.user); n != 1 {
		e.t.Errorf("giao dịch chưa đóng với %s", resolution)
	}
}

// held dựng một dòng bị giữ vì nghi trùng: lần đầu 315.000 tới qua hỏi lại, lần hai cùng số, cùng mã tới qua webhook.
func (e *attemptEnv) heldTwin() (o order.Order, first, hook cash.Incoming, held cash.BankTxnView) {
	e.t.Helper()
	o, at := e.waiting()
	first = apiTxn(e.transfer(uuid.NewString(), at.TransferCode, 315000))
	e.bank.set(nil, first)
	if res := e.poll(); res.Added != 1 {
		e.t.Fatalf("lần đầu qua hỏi lại: %+v", res)
	}
	e.now = e.now.Add(10 * time.Minute)
	hook = e.transfer(uuid.NewString(), at.TransferCode, 315000)
	held = e.mustIngest(at.AccountID, hook)
	if held.ReviewReason != cash.ReviewPossibleDuplicate || held.PaymentID != nil {
		e.t.Fatalf("dòng nghi trùng: %s/%s", held.State, held.ReviewReason)
	}
	return o, first, hook, held
}

// Gắn giao dịch không khớp vào đơn: đi lại bảng Decide. Đủ → đóng, đơn hết thu hộ, phiếu thu của hệ thống. Thiếu, thừa → ở
// lại Cần xử lý với lý do mới, tiền vẫn ghi.
func TestAttach_AppliesDecide(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	for name, c := range map[string]struct {
		amount, cod int64
		reason      string
	}{
		"đủ":    {630000, 0, ""},
		"thiếu": {600000, 30000, cash.ReviewUnderpaid},
		"thừa":  {700000, 0, cash.ReviewOverpaid},
	} {
		o := e.orderD2()
		v := e.unmatched(uuid.NewString(), c.amount)
		got, err := e.attach(v, o.ID)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if got.OrderID == nil || *got.OrderID != o.ID || got.PaymentID == nil || got.Version != v.Version+1 {
			t.Errorf("%s: giao dịch sau khi gắn %+v", name, got)
		}
		if m := e.money(o.ID); e.paymentsTotal(o.ID) != c.amount || m.cod != c.cod {
			t.Errorf("%s: tổng phiếu %d thu hộ %d, muốn %d %d", name, e.paymentsTotal(o.ID), m.cod, c.amount, c.cod)
		}
		if n := e.count(`SELECT count(*) FROM cash.payments WHERE id = $1 AND method = 'bank_transfer' AND actor_type = 'system'`,
			*got.PaymentID); n != 1 {
			t.Errorf("%s: phiếu thu không phải của hệ thống", name)
		}
		if c.reason == "" {
			e.wantClosed(v.ID, cash.ResolutionAttached)
		} else if got.State != cash.TxnReview || got.ReviewReason != c.reason {
			t.Errorf("%s: %s/%s, muốn review/%s", name, got.State, got.ReviewReason, c.reason)
		}
	}
}

// Đơn đã trả đủ: từ chối, không ghi tiền. Đơn lạ: không có.
func TestAttach_AlreadyPaid(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o := e.orderD2()
	e.mustRecord(o.ID, cash.MethodCash, 630000)
	v := e.unmatched("1", 100000)
	if _, err := e.attach(v, o.ID); !errors.Is(err, cash.ErrOrderAlreadyPaid) {
		t.Errorf("đơn đã trả đủ: %v", err)
	}
	if _, err := e.attach(v, uuid.New()); !errors.Is(err, cash.ErrOrderNotFound) {
		t.Errorf("đơn lạ: %v", err)
	}
	if e.paymentsTotal(o.ID) != 630000 || e.count(`SELECT count(*) FROM cash.bank_transactions WHERE state = 'review' AND order_id IS NULL`) != 1 {
		t.Error("bị từ chối mà tiền hay giao dịch đổi")
	}
}

// Giao dịch đã khớp, version cũ, mã lạ: từ chối đúng lỗi, không ghi gì.
func TestAttach_WrongState(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	_, at := e.waiting()
	matched := e.mustIngest(at.AccountID, e.transfer("1", at.TransferCode, 630000))
	other := e.orderD2()
	if _, err := e.attach(matched, other.ID); !errors.Is(err, cash.ErrBankTxnState) {
		t.Errorf("giao dịch đã khớp: %v", err)
	}
	v := e.unmatched("2", 50000)
	stale := v
	stale.Version--
	if _, err := e.attach(stale, other.ID); !errors.Is(err, cash.ErrBankTxnChanged) {
		t.Errorf("version cũ: %v", err)
	}
	if _, err := e.attach(cash.BankTxnView{ID: uuid.New(), Version: 1}, other.ID); !errors.Is(err, cash.ErrBankTxnNotFound) {
		t.Errorf("giao dịch lạ: %v", err)
	}
	if e.paymentsTotal(other.ID) != 0 {
		t.Errorf("bị từ chối mà đơn có %d đồng", e.paymentsTotal(other.ID))
	}
}

// "Đã hoàn bằng tay", "Không phải tiền đơn": bắt buộc ghi chú 5 đến 300 ký tự; chỉ cho dòng không khớp. Ghi chú nằm ở resolve_note.
func TestResolve_NoteRequired(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	v := e.unmatched("1", 50000)
	for _, note := range []string{"", "  abc ", string(make([]rune, 301))} {
		if _, err := e.resolve(v, cash.ResolutionRefundedByHand, note); !errors.Is(err, cash.ErrReasonRequired) {
			t.Errorf("ghi chú %q: %v", note, err)
		}
	}
	if _, err := e.resolve(v, "la", "ghi chú đủ dài"); !errors.Is(err, cash.ErrInvalidInput) {
		t.Errorf("cách đóng lạ: %v", err)
	}
	if _, err := e.resolve(v, cash.ResolutionWaitingMore, ""); !errors.Is(err, cash.ErrBankTxnState) {
		t.Errorf("chờ chuyển thêm cho dòng không khớp: %v", err)
	}
	if _, err := e.resolve(v, cash.ResolutionNotOrderMoney, "tiền nhà chuyển nhầm"); err != nil {
		t.Fatal(err)
	}
	e.wantClosed(v.ID, cash.ResolutionNotOrderMoney)
	if n := e.count(`SELECT count(*) FROM cash.bank_transactions WHERE id = $1 AND resolve_note = 'tiền nhà chuyển nhầm'`, v.ID); n != 1 {
		t.Error("ghi chú không được lưu")
	}
	if _, err := e.resolve(v, cash.ResolutionNotOrderMoney, "tiền nhà chuyển nhầm"); !errors.Is(err, cash.ErrBankTxnChanged) {
		t.Errorf("đóng lần hai với version cũ: %v", err)
	}
}

// "Đã mở khoản hoàn": đơn chưa có khoản phải hoàn → từ chối (thử lại được); có khoản đang mở → đóng.
func TestResolve_RefundNeedsOpenObligation(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, v := e.paidAfterCancel(false)
	if _, err := e.resolve(v, cash.ResolutionRefundOpened, ""); !errors.Is(err, cash.ErrRefundNotOpen) {
		t.Fatalf("chưa có khoản hoàn: %v", err)
	}
	e.moneyIn(v)
	e.wantRefund(o.ID, cash.RefundOrderCancel, 630000)
	if _, err := e.resolve(v, cash.ResolutionRefundOpened, ""); err != nil {
		t.Fatal(err)
	}
	e.wantClosed(v.ID, cash.ResolutionRefundOpened)
}

// Dòng của bản cũ còn treo, khoản hoàn của đơn đã được ghi trả từ trước khi bấm: chỉ đóng giao dịch với "refunded", không mở khoản mới, không lỗi.
func TestResolveRefund_AlreadyPaid_ClosesTxn(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, v := e.paidAfterCancel(true)
	e.mustPay(e.oneObligation(o.ID).ID, 630000)
	got, err := e.resolve(e.stuck(v), cash.ResolutionRefundOpened, "")
	if err != nil || got.State != cash.TxnResolved {
		t.Fatalf("đã hoàn trước đó: %+v %v", got, err)
	}
	e.wantClosed(v.ID, cash.ResolutionRefunded)
	if obs := e.obligations(o.ID); len(obs) != 1 || obs[0].Status != cash.RefundPaid {
		t.Errorf("khoản hoàn sau khi đóng giao dịch: %+v", obs)
	}
}

// Chuyển thiếu, thu phần còn lại khi giao: lượt đang chờ bị hủy, đơn hết chờ chuyển khoản, thu hộ là phần còn thiếu.
func TestConvertRemainderToCOD(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, at := e.waiting()
	v := e.mustIngest(at.AccountID, e.transfer("1", at.TransferCode, 600000))
	if err := e.app(func(tx pgx.Tx) error {
		_, err := e.svc.ConvertBankTxnToCOD(t.Context(), tx, e.tenant, ref(v), e.actor())
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	e.wantClosed(v.ID, cash.ResolutionToCOD)
	if got := e.get(o.ID); got.PendingReason != "" || got.CODAmount != 30000 || got.PrepaidTotal != 600000 ||
		e.status(at.TransferCode) != cash.AttemptCancelled {
		t.Errorf("đơn chờ %q thu hộ %d đã trả %d, lượt %s", got.PendingReason, got.CODAmount, got.PrepaidTotal, e.status(at.TransferCode))
	}
	// Tiền vẫn về theo mã đã hủy: không mất, vào Cần xử lý.
	late := e.mustIngest(at.AccountID, e.transfer("2", at.TransferCode, 30000))
	if late.PaymentID == nil || e.paymentsTotal(o.ID) != 630000 {
		t.Errorf("tiền về sau khi chuyển sang thu hộ: %+v, tổng phiếu %d", late, e.paymentsTotal(o.ID))
	}
}

// Khôi phục đơn đã hủy khi tiền về sau: đơn hết hủy, giữ lại hàng, khoản phải hoàn do hủy khép, tiền gắn vào đơn.
func TestRestore_ClosesRefund(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, v := e.paidAfterCancel(true)
	got := e.mustRestore(o, v)
	if got.Status == order.StatusCancelled || got.PrepaidTotal != 630000 || got.CODAmount != 0 || e.held(o) != 2 {
		t.Errorf("đơn sau khôi phục: %s đã trả %d thu hộ %d, giữ %d", got.Status, got.PrepaidTotal, got.CODAmount, e.held(o))
	}
	if obs := e.obligations(o.ID); len(obs) != 1 || obs[0].Status == cash.RefundOpen {
		t.Errorf("khoản phải hoàn sau khôi phục: %+v", obs)
	}
	if _, _, err := e.restore(v); !errors.Is(err, cash.ErrBankTxnChanged) {
		t.Errorf("khôi phục lần hai: %v", err)
	}
}

// Chuyển thiếu rồi đơn bị hủy: khôi phục thì phần còn thiếu thành thu hộ.
func TestRestore_Underpaid_RemainderBecomesCOD(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, v := e.underpaid()
	if _, _, err := e.restore(v); !errors.Is(err, cash.ErrBankTxnState) {
		t.Errorf("đơn chưa hủy mà khôi phục: %v", err)
	}
	e.cancel(o.ID)
	e.mustDeliver(e.orderEvent(o.ID, "order.cancelled"))
	got := e.mustRestore(o, v)
	if got.Status == order.StatusCancelled || got.PrepaidTotal != 600000 || got.CODAmount != 30000 {
		t.Errorf("đơn sau khôi phục: %s đã trả %d thu hộ %d", got.Status, got.PrepaidTotal, got.CODAmount)
	}
}

// Khôi phục khi hết hàng: từ chối với OutOfStockError, đơn vẫn hủy, giao dịch vẫn ở Cần xử lý.
func TestRestore_OutOfStock(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, v := e.paidAfterCancel(true)
	e.fullAddress(o.ID)
	// Đơn web không được bán âm (đơn nhân viên lên thì được): chỉ đơn web mới bị từ chối khi hết hàng.
	e.staff.ExecSQL(t, e.tenant, `UPDATE ord.orders SET channel = 'web' WHERE id = $1`, o.ID)
	e.staff.ExecSQL(t, e.tenant, `UPDATE inventory.stock_balances SET on_hand = 0 WHERE variant_id = $1`, o.Items[0].VariantID)
	_, _, err := e.restore(v)
	if _, ok := errors.AsType[*order.OutOfStockError](err); !ok {
		t.Fatalf("hết hàng: %v", err)
	}
	if n := e.count(`SELECT count(*) FROM cash.bank_transactions WHERE id = $1 AND state = 'review'`, v.ID); n != 1 || e.get(o.ID).Status != order.StatusCancelled {
		t.Error("bị từ chối mà giao dịch hay đơn đổi")
	}
	if n := e.count(`SELECT count(*) FROM cash.refund_obligations WHERE order_id = $1 AND status = 'open'`, o.ID); n != 1 {
		t.Errorf("bị từ chối mà khoản phải hoàn không còn mở: %d", n)
	}
}

// refundedBeforeReopen đọc cờ "tiền đã hoàn hết trước khi đơn mở lại" của dòng id ở tab Cần xử lý.
func (e *attemptEnv) refundedBeforeReopen(id uuid.UUID) bool {
	e.t.Helper()
	items, _ := e.listTxns("review", cash.BankTxnFilter{}, nil, 10)
	for _, it := range items {
		if it.ID == id {
			return it.RefundedBeforeReopen
		}
	}
	e.t.Fatalf("tab Cần xử lý không có dòng %s", id)
	return false
}

// Tiền 630.000 về lúc đơn đã hủy, shop chi hoàn đủ cho khách ở màn khoản phải hoàn, rồi đơn mới được mở lại ở màn đơn: đơn
// không nhận tiền này (đã trả 0, thu hộ 630.000), dòng mang cờ RefundedBeforeReopen và đóng với refunded (không vào Đã thanh
// toán) dù lệnh gửi lên là acknowledged. Trước khi mở lại, hay mở lại khi khoản hoàn chưa chi: không có cờ.
func TestResolve_AcknowledgeReopenedOrder_RefundedBefore(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, v := e.paidAfterCancel(true)
	e.mustPay(e.obligations(o.ID)[0].ID, 630000)
	v = e.stuck(v) // dòng của bản cũ: nay trả đủ là tự đóng
	if e.refundedBeforeReopen(v.ID) {
		t.Error("đơn còn hủy mà dòng đã mang cờ hoàn trước khi mở lại")
	}
	e.reopen(o.ID)
	if got := e.get(o.ID); got.PrepaidTotal != 0 || got.CODAmount != 630000 {
		t.Fatalf("đơn mở lại sau khi hoàn đủ: đã trả %d, thu hộ %d; muốn 0, 630000", got.PrepaidTotal, got.CODAmount)
	}
	if !e.refundedBeforeReopen(v.ID) {
		t.Error("tiền đã hoàn hết trước khi đơn mở lại mà dòng không mang cờ")
	}
	paid := e.paymentsTotal(o.ID)
	if _, err := e.resolve(v, cash.ResolutionAcknowledged, ""); err != nil {
		t.Fatal(err)
	}
	e.wantClosed(v.ID, cash.ResolutionRefunded)
	if c := e.countTxns(cash.BankTxnFilter{}); c.Paid != 0 || c.Review != 0 || e.paymentsTotal(o.ID) != paid {
		t.Errorf("sau khi đóng: %+v, phiếu %d → %d; muốn Đã thanh toán 0, Cần xử lý 0", c, paid, e.paymentsTotal(o.ID))
	}

	// Khoản hoàn chưa chi lúc mở lại: tiền nằm trong đơn, đóng với acknowledged như cũ.
	o2, at := e.waiting()
	e.cancel(o2.ID)
	e.mustDeliver(e.orderEvent(o2.ID, "order.cancelled"))
	v2 := e.mustIngest(at.AccountID, e.transfer("2", at.TransferCode, 630000))
	e.moneyIn(v2)
	e.reopen(o2.ID)
	if got := e.get(o2.ID); e.refundedBeforeReopen(v2.ID) || got.PrepaidTotal != 630000 {
		t.Errorf("khoản hoàn chưa chi: cờ %v, đã trả %d", e.refundedBeforeReopen(v2.ID), got.PrepaidTotal)
	}
	if _, err := e.resolve(v2, cash.ResolutionAcknowledged, ""); err != nil {
		t.Fatal(err)
	}
	e.wantClosed(v2.ID, cash.ResolutionAcknowledged)
}

// Khoản hoàn do hủy đã chi đủ 630.000, rồi khách chuyển thêm 100.000 và đơn được mở lại: tiền mới nằm trong đơn (đã trả
// 100.000), dòng của nó không mang cờ và đóng với acknowledged; dòng đầu (đã hoàn) vẫn mang cờ. Đúng cả khi bộ tính khoản hoàn
// đã chạy (khoản hoàn bị nâng lên 730.000, mở lại, rồi khép "không hoàn" lúc đơn mở lại) lẫn khi chưa kịp chạy.
func TestResolve_AcknowledgeReopenedOrder_MoneyAfterRefund(t *testing.T) {
	t.Parallel()
	for name, consumerRan := range map[string]bool{"bộ tính đã chạy": true, "bộ tính chưa chạy": false} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			moneyAfterRefund(t, consumerRan)
		})
	}
}

// moneyAfterRefund là thân của TestResolve_AcknowledgeReopenedOrder_MoneyAfterRefund; consumerRan: bộ tính khoản hoàn đã nhận
// payment.received của lần chuyển sau trước khi đơn mở lại.
func moneyAfterRefund(t *testing.T, consumerRan bool) {
	t.Helper()
	e := newAttemptEnv(t)
	o, first := e.paidAfterCancel(true)
	e.mustPay(e.obligations(o.ID)[0].ID, 630000)
	first = e.stuck(first) // dòng của bản cũ: nay trả đủ là tự đóng
	late := e.mustIngest(first.AccountID, e.transfer("2", first.TransferCode, 100000))
	if late.ReviewReason != cash.ReviewOrderCancelled {
		t.Fatalf("tiền về sau khi hoàn: %s/%s", late.State, late.ReviewReason)
	}
	if consumerRan {
		e.moneyIn(late)
		e.wantRefund(o.ID, cash.RefundOrderCancel, 730000)
	}
	e.reopen(o.ID)
	if got := e.get(o.ID); got.PrepaidTotal != 100000 || got.CODAmount != 530000 {
		t.Fatalf("đơn mở lại: đã trả %d, thu hộ %d; muốn 100000, 530000", got.PrepaidTotal, got.CODAmount)
	}
	if !e.refundedBeforeReopen(first.ID) || e.refundedBeforeReopen(late.ID) {
		t.Errorf("cờ hoàn trước khi mở lại: dòng đã hoàn %v, dòng về sau %v; muốn true, false",
			e.refundedBeforeReopen(first.ID), e.refundedBeforeReopen(late.ID))
	}
	for _, c := range []struct {
		v    cash.BankTxnView
		want string
	}{{late, cash.ResolutionAcknowledged}, {first, cash.ResolutionRefunded}} {
		if _, err := e.resolve(c.v, cash.ResolutionAcknowledged, ""); err != nil {
			t.Fatal(err)
		}
		e.wantClosed(c.v.ID, c.want)
	}
}

// Đơn có cọc 200.000 bị hủy (khoản hoàn 200.000), khách chuyển 630.000, nhân viên chi khoản 200.000 trước khi bộ tính nâng
// khoản hoàn, rồi mở lại đơn: 630.000 vẫn nằm trong đơn, dòng không mang cờ dù khoản hoàn ở tình trạng đã chi đủ.
func TestResolve_AcknowledgeReopenedOrder_RefundOfEarlierMoney(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o := e.orderD2()
	at := e.mustLink(o.ID).Attempt
	e.mustRecord(o.ID, cash.MethodDeposit, 200000)
	e.cancel(o.ID)
	e.mustDeliver(e.orderEvent(o.ID, "order.cancelled"))
	e.wantRefund(o.ID, cash.RefundOrderCancel, 200000)
	v := e.mustIngest(at.AccountID, e.transfer("1", at.TransferCode, 630000))
	if v.ReviewReason != cash.ReviewOrderCancelled {
		t.Fatalf("tiền về lúc đơn hủy: %s/%s", v.State, v.ReviewReason)
	}
	if _, err := e.pay(e.obligations(o.ID)[0].ID, 200000); err != nil {
		t.Fatal(err)
	}
	e.reopen(o.ID)
	if got := e.get(o.ID); got.PrepaidTotal != 630000 || e.refundedBeforeReopen(v.ID) {
		t.Errorf("đã trả %d, cờ %v; muốn 630000, false", got.PrepaidTotal, e.refundedBeforeReopen(v.ID))
	}
	if _, err := e.resolve(v, cash.ResolutionAcknowledged, ""); err != nil {
		t.Fatal(err)
	}
	e.wantClosed(v.ID, cash.ResolutionAcknowledged)
}

// Tiền về lúc đơn đã hủy, rồi nhân viên mở lại đơn ở màn đơn: dòng không khôi phục, không hoàn được nữa nhưng vẫn đóng được
// bằng acknowledged (tiền đã nằm trong đơn). Đơn còn hủy thì không cho đóng kiểu này.
func TestResolve_AcknowledgeReopenedOrder(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, v := e.paidAfterCancel(false)
	if v.ReviewReason != cash.ReviewOrderCancelled {
		t.Fatalf("lý do %s", v.ReviewReason)
	}
	if _, err := e.resolve(v, cash.ResolutionAcknowledged, ""); !errors.Is(err, cash.ErrBankTxnState) {
		t.Fatalf("đóng dòng khi đơn còn hủy: %v", err)
	}
	e.reopen(o.ID)
	paid := e.paymentsTotal(o.ID)
	if _, err := e.resolve(v, cash.ResolutionAcknowledged, ""); err != nil {
		t.Fatal(err)
	}
	e.wantClosed(v.ID, cash.ResolutionAcknowledged)
	if e.paymentsTotal(o.ID) != paid {
		t.Errorf("đóng dòng mà tiền đổi: %d", e.paymentsTotal(o.ID))
	}
}

// seesOnly đòi người gọi của ctx chỉ thấy, chỉ đếm đúng một dòng only (đang ở Cần xử lý); all là số đếm của người thấy hết.
func (e *attemptEnv) seesOnly(ctx context.Context, tx pgx.Tx, only uuid.UUID, all cash.BankTxnCounts) error {
	items, _, err := e.svc.ListBankTxns(ctx, tx, cash.TxnTabAll, cash.BankTxnFilter{}, nil, 50)
	if err != nil {
		return err //nolint:wrapcheck // test
	}
	if len(items) != 1 || items[0].ID != only {
		e.t.Errorf("người bị giới hạn thấy %d dòng, muốn đúng dòng không dẫn tới đơn nào", len(items))
	}
	c, err := e.svc.CountBankTxns(ctx, tx, cash.BankTxnFilter{})
	if err != nil {
		return err //nolint:wrapcheck // test
	}
	if c.All != 1 || c.Review != 1 || all.All <= c.All {
		e.t.Errorf("số đếm của người bị giới hạn %+v, của người thấy hết %+v", c, all)
	}
	return nil
}

// txnCommands là các lệnh xử lý một giao dịch có sẵn (không tính gắn vào đơn), chạy với ctx của người gọi.
func (e *attemptEnv) txnCommands(ctx context.Context) map[string]func(tx pgx.Tx, v cash.BankTxnView) error {
	return map[string]func(tx pgx.Tx, v cash.BankTxnView) error{
		"record": func(tx pgx.Tx, v cash.BankTxnView) error {
			_, err := e.svc.RecordHeldBankTxn(ctx, tx, e.tenant, ref(v), e.actor())
			return err //nolint:wrapcheck // test
		},
		"resolve": func(tx pgx.Tx, v cash.BankTxnView) error {
			_, err := e.svc.ResolveBankTxn(ctx, tx, e.tenant, ref(v), cash.ResolutionDuplicate, "", e.actor())
			return err //nolint:wrapcheck // test
		},
		"restore": func(tx pgx.Tx, v cash.BankTxnView) error {
			_, _, err := e.svc.RestoreOrderFromBankTxn(ctx, tx, e.tenant, ref(v), e.actor())
			return err //nolint:wrapcheck // test
		},
		"to_cod": func(tx pgx.Tx, v cash.BankTxnView) error {
			_, err := e.svc.ConvertBankTxnToCOD(ctx, tx, e.tenant, ref(v), e.actor())
			return err //nolint:wrapcheck // test
		},
	}
}

// Người bị giới hạn xem đơn (PQ-5): dòng của đơn ngoài phạm vi, kể cả dòng nghi trùng chưa có đơn nhưng mã chuyển khoản dẫn
// tới đơn đó, không hiện, không đếm, không xử lý được (như không có). Dòng thật sự không dẫn tới đơn nào thì vẫn thấy.
func TestBankTxn_OrderViewScope(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, _, _, held := e.heldTwin()
	loose := e.unmatched(uuid.NewString(), 111000)
	other := uuid.New() // phạm vi: chỉ đơn do người khác (không ai) tạo → đơn o nằm ngoài
	value, err := queries.OrderView{CreatedBy: &other}.SettingValue()
	if err != nil {
		t.Fatal(err)
	}
	ctx := tenancy.WithSetting(t.Context(), db.Setting{Name: queries.OrderViewSetting, Value: value})
	scoped := func(fn func(tx pgx.Tx) error) error {
		return tenancy.WithTenant(ctx, e.staff.App, e.tenant, fn)
	}
	all := e.countTxns(cash.BankTxnFilter{})
	if err := scoped(func(tx pgx.Tx) error { return e.seesOnly(ctx, tx, loose.ID, all) }); err != nil {
		t.Fatal(err)
	}
	matched := e.count(`SELECT count(*) FROM cash.bank_transactions WHERE order_id = $1`, o.ID)
	if matched == 0 {
		t.Fatal("thiếu dòng đã khớp của đơn để thử")
	}
	var first cash.BankTxnView
	e.must(func(ctx context.Context, tx pgx.Tx) error {
		return tx.QueryRow(ctx, `SELECT id, version FROM cash.bank_transactions WHERE order_id = $1 LIMIT 1`, o.ID).Scan(&first.ID, &first.Version)
	})
	paid := e.paymentsTotal(o.ID)
	cmds := e.txnCommands(ctx)
	for name, cmd := range cmds {
		for _, v := range []cash.BankTxnView{held, first} {
			if err := scoped(func(tx pgx.Tx) error { return cmd(tx, v) }); !errors.Is(err, cash.ErrBankTxnNotFound) {
				t.Errorf("%s dòng của đơn ngoài phạm vi: %v", name, err)
			}
		}
	}
	// Gắn dòng không dẫn tới đơn nào vào đơn ngoài phạm vi: như đơn không có.
	if err := scoped(func(tx pgx.Tx) error {
		_, err := e.svc.AttachBankTxn(ctx, tx, e.tenant, ref(loose), o.ID, e.actor())
		return err //nolint:wrapcheck // test
	}); !errors.Is(err, cash.ErrOrderNotFound) {
		t.Errorf("gắn vào đơn ngoài phạm vi: %v", err)
	}
	if e.paymentsTotal(o.ID) != paid {
		t.Errorf("lệnh bị từ chối mà tiền của đơn đổi: %d", e.paymentsTotal(o.ID))
	}
	if n := e.count(`SELECT count(*) FROM cash.bank_transactions WHERE id = $1 AND state = 'review' AND payment_id IS NULL`, held.ID); n != 1 {
		t.Error("lệnh bị từ chối mà dòng nghi trùng đổi")
	}
}

// Dòng nghi trùng, nhân viên chọn "là khoản trùng": đóng, không ghi tiền. Kỳ hỏi sau liệt kê cả hai cũng không ghi thêm.
func TestResolveDuplicate_NoMoney(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, first, hook, held := e.heldTwin()
	if _, err := e.resolve(held, cash.ResolutionDuplicate, ""); err != nil {
		t.Fatal(err)
	}
	e.wantClosed(held.ID, cash.ResolutionDuplicate)
	e.bank.set(nil, first, apiTxn(hook))
	e.poll()
	if e.paymentsTotal(o.ID) != 315000 {
		t.Errorf("đã bỏ qua khoản trùng mà đơn ghi %d đồng", e.paymentsTotal(o.ID))
	}
}

// Dòng nghi trùng, nhân viên chọn "là khoản riêng": ghi tiền một lần theo mã chuyển khoản. Kỳ hỏi sau liệt kê cả hai không ghi
// thêm. Hệ thống đã tự ghi trước (version đổi) → từ chối, không ghi lần hai.
func TestRecordHeld_NoDoubleMoney(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, first, hook, held := e.heldTwin()
	got, err := e.recordHeld(held)
	if err != nil {
		t.Fatal(err)
	}
	if got.PaymentID == nil || got.OrderID == nil || *got.OrderID != o.ID || e.paymentsTotal(o.ID) != 630000 {
		t.Fatalf("ghi khoản riêng: %+v, tổng phiếu %d", got, e.paymentsTotal(o.ID))
	}
	e.wantClosed(held.ID, cash.ResolutionAttached)
	e.bank.set(nil, first, apiTxn(hook))
	for range 2 {
		e.poll()
	}
	if _, err := e.recordHeld(held); !errors.Is(err, cash.ErrBankTxnChanged) {
		t.Errorf("ghi lần hai: %v", err)
	}
	if e.paymentsTotal(o.ID) != 630000 || e.count(`SELECT count(*) FROM cash.payments WHERE order_id = $1`, o.ID) != 2 {
		t.Errorf("tiền bị ghi hai lần: %d đồng", e.paymentsTotal(o.ID))
	}

	// Hệ thống tự ghi trước khi nhân viên bấm.
	o, first, hook, held = e.heldTwin()
	e.bank.set(nil, first, apiTxn(hook))
	e.poll()
	if e.paymentsTotal(o.ID) != 630000 {
		t.Fatalf("hệ thống chưa tự ghi: %d", e.paymentsTotal(o.ID))
	}
	if _, err := e.recordHeld(held); !errors.Is(err, cash.ErrBankTxnChanged) {
		t.Errorf("hệ thống đã ghi mà nhân viên ghi nữa: %v", err)
	}
	if _, err := e.resolve(held, cash.ResolutionDuplicate, ""); !errors.Is(err, cash.ErrBankTxnChanged) {
		t.Errorf("hệ thống đã ghi mà nhân viên bỏ qua: %v", err)
	}
	if e.paymentsTotal(o.ID) != 630000 {
		t.Errorf("tiền bị ghi hai lần: %d đồng", e.paymentsTotal(o.ID))
	}
}

// Nhân viên bấm "là khoản riêng" đúng lúc kỳ hỏi lại tự ghi dòng đó: hai đường đi lần lượt nhờ khóa theo (tài khoản, số tiền),
// tiền vào đơn đúng một lần, không deadlock.
func TestRecordHeld_RaceWithPoll(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	for range 5 {
		o, first, hook, held := e.heldTwin()
		e.bank.set(nil, first, apiTxn(hook))
		var wg sync.WaitGroup
		var manual, auto error
		wg.Go(func() { _, manual = e.recordHeld(held) })
		wg.Go(func() { _, auto = e.svc.PollBank(context.WithoutCancel(t.Context()), e.tenant) })
		wg.Wait()
		if auto != nil || (manual != nil && !errors.Is(manual, cash.ErrBankTxnChanged)) {
			t.Fatalf("ghi tay %v, tự ghi %v", manual, auto)
		}
		if e.paymentsTotal(o.ID) != 630000 || e.count(`SELECT count(*) FROM cash.payments WHERE order_id = $1`, o.ID) != 2 {
			t.Fatalf("ghi cùng lúc: đơn có %d đồng", e.paymentsTotal(o.ID))
		}
	}
}

// Trả theo mã cũ: tiền đã nằm trong đơn, nhân viên chỉ đóng dòng.
func TestResolve_AcknowledgeOldCode(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, first := e.waiting()
	o = e.shipping(o, 50000)
	e.mustIngest(first.AccountID, e.transfer("1", first.TransferCode, 630000))
	old := e.mustIngest(first.AccountID, e.transfer("2", first.TransferCode, 20000))
	if old.ReviewReason != cash.ReviewOldCode {
		t.Fatalf("lý do %s", old.ReviewReason)
	}
	if _, err := e.resolve(old, cash.ResolutionDuplicate, ""); !errors.Is(err, cash.ErrBankTxnState) {
		t.Errorf("bỏ qua như khoản trùng cho dòng mã cũ: %v", err)
	}
	if _, err := e.resolve(old, cash.ResolutionAcknowledged, ""); err != nil {
		t.Fatal(err)
	}
	e.wantClosed(old.ID, cash.ResolutionAcknowledged)
	if e.paymentsTotal(o.ID) != 650000 {
		t.Errorf("đóng dòng mà tiền đổi: %d", e.paymentsTotal(o.ID))
	}
}

func (e *attemptEnv) listTxns(tab string, f cash.BankTxnFilter, before *cash.BankTxnCursor, limit int) (items []cash.BankTxnItem, next *cash.BankTxnCursor) {
	e.t.Helper()
	e.must(func(ctx context.Context, tx pgx.Tx) (err error) {
		items, next, err = e.svc.ListBankTxns(ctx, tx, tab, f, before, limit)
		return err //nolint:wrapcheck // test
	})
	return items, next
}

func (e *attemptEnv) countTxns(f cash.BankTxnFilter) (c cash.BankTxnCounts) {
	e.t.Helper()
	e.must(func(ctx context.Context, tx pgx.Tx) (err error) {
		c, err = e.svc.CountBankTxns(ctx, tx, f)
		return err //nolint:wrapcheck // test
	})
	return c
}

// Bốn tab và số đếm: lượt đang chờ, giao dịch đã khớp, giao dịch cần xử lý. Trang theo con trỏ không sót, không lặp.
func TestListBankTxn_TabsAndCounts(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	if c := e.countTxns(cash.BankTxnFilter{}); c != (cash.BankTxnCounts{}) {
		t.Fatalf("shop chưa có gì: %+v", c)
	}
	waitingOrder, waitingAt := e.waiting()
	paidOrder, at := e.waiting()
	e.now = e.now.Add(time.Minute)
	matched := e.mustIngest(at.AccountID, e.transfer("KHOP1", at.TransferCode, 630000))
	e.now = e.now.Add(time.Minute)
	review := e.unmatched("LECH2", 50000)
	if c := e.countTxns(cash.BankTxnFilter{}); c != (cash.BankTxnCounts{All: 3, Waiting: 1, Paid: 1, Review: 1}) {
		t.Errorf("số đếm: %+v", c)
	}
	for tab, want := range map[string]uuid.UUID{cash.TxnTabWaiting: waitingAt.ID, cash.TxnTabPaid: matched.ID, cash.TxnTabReview: review.ID} {
		if items, _ := e.listTxns(tab, cash.BankTxnFilter{}, nil, 50); len(items) != 1 || items[0].ID != want {
			t.Errorf("tab %s: %+v", tab, items)
		}
	}
	items, _ := e.listTxns(cash.TxnTabWaiting, cash.BankTxnFilter{}, nil, 50)
	if w := items[0]; !w.Waiting || w.State != cash.TxnWaiting || w.ExpiresAt == nil || w.Amount != 630000 || w.OrderID == nil ||
		*w.OrderID != waitingOrder.ID || w.OrderCode != waitingOrder.Code {
		t.Errorf("dòng lượt đang chờ: %+v", w)
	}
	items, _ = e.listTxns(cash.TxnTabPaid, cash.BankTxnFilter{}, nil, 50)
	if m := items[0]; m.Waiting || m.Expected != 630000 || m.OrderCode != paidOrder.Code || m.ProviderTxnID != "KHOP1" || m.Content == "" {
		t.Errorf("dòng đã khớp: %+v", m)
	}
	var seen []uuid.UUID
	var before *cash.BankTxnCursor
	for range 4 {
		page, next := e.listTxns(cash.TxnTabAll, cash.BankTxnFilter{}, before, 1)
		for _, it := range page {
			seen = append(seen, it.ID)
		}
		if before = next; next == nil {
			break
		}
	}
	if len(seen) != 3 || seen[0] != review.ID || seen[1] != matched.ID {
		t.Errorf("lật trang: %v", seen)
	}
	if err := e.app(func(tx pgx.Tx) error {
		_, _, err := e.svc.ListBankTxns(t.Context(), tx, "la", cash.BankTxnFilter{}, nil, 10)
		return err //nolint:wrapcheck // test
	}); !errors.Is(err, cash.ErrInvalidInput) {
		t.Errorf("tab lạ: %v", err)
	}
}

// Bộ lọc: mã giao dịch, nội dung, mã đơn, số tiền, khoảng giờ; số đếm theo cùng bộ lọc; tệp xuất khớp danh sách.
func TestListBankTxn_Filters(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, at := e.waiting()
	matched := e.mustIngest(at.AccountID, e.transfer("KHOP1", at.TransferCode, 630000))
	e.now = e.now.Add(2 * time.Hour)
	review := e.unmatched("LECH2", 50000)
	lo, hi := int64(600000), int64(700000)
	mid := matched.OccurredAt.Add(time.Hour)
	for name, c := range map[string]struct {
		f    cash.BankTxnFilter
		want uuid.UUID
	}{
		"mã giao dịch": {cash.BankTxnFilter{Q: "khop"}, matched.ID},
		"nội dung":     {cash.BankTxnFilter{Q: "KHONG MA"}, review.ID},
		"mã chuyển":    {cash.BankTxnFilter{Q: at.TransferCode}, matched.ID},
		"mã đơn":       {cash.BankTxnFilter{OrderCode: o.Code}, matched.ID},
		"số tiền":      {cash.BankTxnFilter{AmountFrom: &lo, AmountTo: &hi}, matched.ID},
		"từ giờ":       {cash.BankTxnFilter{From: &mid}, review.ID},
		"đến giờ":      {cash.BankTxnFilter{To: &mid}, matched.ID},
	} {
		items, _ := e.listTxns(cash.TxnTabAll, c.f, nil, 50)
		if len(items) != 1 || items[0].ID != c.want {
			t.Errorf("lọc %s: %+v", name, items)
		}
		if n := e.countTxns(c.f); n.All != 1 {
			t.Errorf("đếm %s: %+v", name, n)
		}
		var out []cash.BankTxnItem
		e.must(func(ctx context.Context, tx pgx.Tx) (err error) {
			out, err = e.svc.ExportBankTxns(ctx, tx, cash.TxnTabAll, c.f)
			return err //nolint:wrapcheck // test
		})
		if len(out) != 1 || out[0].ID != c.want {
			t.Errorf("xuất %s: %+v", name, out)
		}
	}
	if items, _ := e.listTxns(cash.TxnTabAll, cash.BankTxnFilter{Account: logging.Text("999999")}, nil, 50); len(items) != 0 {
		t.Errorf("lọc tài khoản lạ: %+v", items)
	}
}

// Tình trạng nối: chưa kiểm lần nào thì không báo mất; lần kiểm gần nhất lỗi thì báo mất kèm giờ; kiểm lại đạt thì hết.
func TestPaymentConnection(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	status := func() (s cash.ConnectionStatus) {
		e.must(func(ctx context.Context, tx pgx.Tx) (err error) {
			s, err = e.svc.PaymentConnection(ctx, tx)
			return err //nolint:wrapcheck // test
		})
		return s
	}
	set := func(result string) {
		e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
			_, err := tx.Exec(t.Context(), `UPDATE cash.payment_provider_accounts SET last_check_result = $1, last_check_at = now(),
				lost_since = CASE WHEN $1 = 'ok' THEN NULL ELSE now() END`, result)
			return err //nolint:wrapcheck // test
		})
	}
	if s := status(); !s.Connected || s.Since != nil || s.LastTransactionAt != nil {
		t.Errorf("chưa kiểm lần nào: %+v", s)
	}
	set("sepay_credentials")
	e.unmatched("1", 1000)
	if s := status(); s.Connected || s.Since == nil || s.LastTransactionAt == nil || s.Cause != cash.CauseCredentials {
		t.Errorf("lần kiểm lỗi: %+v", s)
	}
	set("ok")
	if s := status(); !s.Connected || s.Since != nil || s.Cause != "" {
		t.Errorf("kiểm lại đạt: %+v", s)
	}
}
