package cash_test

import (
	"context"
	"encoding/json"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// orderEvent đọc sự kiện topic mới nhất của đơn id từ sổ sự kiện (dạng consumer nhận).
func (e *payEnv) orderEvent(id uuid.UUID, topic string) events.StoredEvent {
	e.t.Helper()
	ev := events.StoredEvent{TenantID: e.tenant, AggregateType: "order", AggregateID: id.String(), Topic: topic}
	if err := e.app(func(tx pgx.Tx) error {
		return tx.QueryRow(e.t.Context(), `SELECT id, seq, payload FROM platform.domain_events
			WHERE aggregate_type = 'order' AND aggregate_id = $1 AND topic = $2 ORDER BY seq DESC LIMIT 1`,
			id.String(), topic).Scan(&ev.ID, &ev.Seq, &ev.Payload)
	}); err != nil {
		e.t.Fatalf("đọc sự kiện %s: %v", topic, err)
	}
	return ev
}

// deliver giao ev cho consumer cash_refunds trong một transaction crm_app.
func (e *payEnv) deliver(ev events.StoredEvent) error {
	return e.app(func(tx pgx.Tx) error { return e.refunds.Handle(e.t.Context(), ev, tx) })
}

func (e *payEnv) mustDeliver(ev events.StoredEvent) {
	e.t.Helper()
	if err := e.deliver(ev); err != nil {
		e.t.Fatalf("giao %s: %v", ev.Topic, err)
	}
}

// obligations đọc nghĩa vụ hoàn của đơn id (mọi trạng thái).
func (e *payEnv) obligations(id uuid.UUID) []cash.RefundObligation {
	e.t.Helper()
	var out []cash.RefundObligation
	if err := e.app(func(tx pgx.Tx) error {
		all, _, err := e.svc.ListRefundObligations(e.t.Context(), tx, e.seller, cash.RefundFilter{}, nil, 100)
		for _, r := range all {
			if r.OrderID == id {
				out = append(out, r)
			}
		}
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return out
}

func (e *payEnv) pay(id uuid.UUID, amount int64) (cash.RefundObligation, error) {
	var out cash.RefundObligation
	err := e.app(func(tx pgx.Tx) (err error) {
		out, err = e.svc.PayRefund(e.t.Context(), tx, e.tenant, id, amount, "CK-HOAN", e.actor())
		return err //nolint:wrapcheck // test
	})
	return out, err
}

func (e *payEnv) waive(id uuid.UUID, reason string) (cash.RefundObligation, error) {
	var out cash.RefundObligation
	err := e.app(func(tx pgx.Tx) (err error) {
		out, err = e.svc.WaiveRefund(e.t.Context(), tx, e.tenant, id, reason, e.actor())
		return err //nolint:wrapcheck // test
	})
	return out, err
}

// cancelledD2 là D2 có cọc 200.000, hủy trước khi gửi hãng, order.cancelled đã giao cho cash_refunds; trả đơn và
// nghĩa vụ duy nhất của nó.
func (e *payEnv) cancelledD2() (order.Order, cash.RefundObligation) {
	e.t.Helper()
	o := e.orderD2()
	e.mustRecord(o.ID, cash.MethodDeposit, 200000)
	e.cancel(o.ID)
	e.mustDeliver(e.orderEvent(o.ID, "order.cancelled"))
	obs := e.obligations(o.ID)
	if len(obs) != 1 {
		e.t.Fatalf("%d nghĩa vụ, muốn 1", len(obs))
	}
	return o, obs[0]
}

// heldReservations đếm giữ hàng còn held của đơn id (chủ bảng).
func (e *payEnv) heldReservations(id uuid.UUID) int64 {
	e.t.Helper()
	var n int64
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(e.t.Context(), `SELECT count(*) FROM inventory.stock_reservations r
			JOIN ord.order_items i ON i.id = r.order_item_id WHERE i.order_id = $1 AND r.state = 'held'`, id).Scan(&n)
	})
	return n
}

// TI09/AT17: D2 cọc 200.000, hủy trước khi gửi hãng → hàng nhả, một nghĩa vụ order_cancel 200.000 open (giao lại
// order.cancelled → vẫn một); danh sách nghĩa vụ mở có D2; chưa chi thì payment_status không phải refunded. Chi
// 150.000 → paid_amount 150.000, open; chi 60.000 → ErrRefundExceedsRemaining; chi 50.000 → paid, đơn refunded, tổng
// phiếu 0; chi thêm → ErrObligationClosed.
func TestRefund_CancelledDepositTI09(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	o, ob := e.cancelledD2()
	checkCancelOpened(t, e, o, ob)
	checkPaySequence(t, e, o, ob)
}

// checkCancelOpened: nghĩa vụ order_cancel 200.000 open, hàng đã nhả, giao lại vẫn một, danh sách mở có, chưa refunded.
func checkCancelOpened(t *testing.T, e *payEnv, o order.Order, ob cash.RefundObligation) {
	t.Helper()
	if ob.Source != cash.RefundOrderCancel || ob.Amount != 200000 || ob.PaidAmount != 0 || ob.Status != cash.RefundOpen ||
		ob.ReturnID != nil || ob.OrderCode != o.Code {
		t.Errorf("nghĩa vụ: %+v", ob)
	}
	if n := e.heldReservations(o.ID); n != 0 {
		t.Errorf("còn %d giữ hàng held sau khi hủy", n)
	}
	e.mustDeliver(e.orderEvent(o.ID, "order.cancelled"))
	if obs := e.obligations(o.ID); len(obs) != 1 {
		t.Errorf("giao lại order.cancelled: %d nghĩa vụ", len(obs))
	}
	var open []cash.RefundObligation
	if err := e.app(func(tx pgx.Tx) (err error) {
		open, _, err = e.svc.ListRefundObligations(t.Context(), tx, e.seller, cash.RefundFilter{Status: cash.RefundOpen}, nil, 100)
		return err //nolint:wrapcheck // test
	}); err != nil || len(open) != 1 || open[0].ID != ob.ID {
		t.Errorf("danh sách mở: %+v %v", open, err)
	}
	if m := e.money(o.ID); m.paymentStatus == order.PaymentRefunded || m.status != order.StatusCancelled {
		t.Errorf("chưa chi mà đơn %+v", m)
	}
}

// checkPaySequence: chi 150.000, 60.000 (vượt), 50.000 (đủ → refunded, tổng phiếu 0), chi thêm, số sai, nghĩa vụ lạ.
func checkPaySequence(t *testing.T, e *payEnv, o order.Order, ob cash.RefundObligation) {
	t.Helper()
	got, err := e.pay(ob.ID, 150000)
	if err != nil || got.PaidAmount != 150000 || got.Status != cash.RefundOpen || got.Version != ob.Version+1 {
		t.Fatalf("chi 150.000: %+v %v", got, err)
	}
	if m := e.money(o.ID); m.paymentStatus == order.PaymentRefunded || m.prepaid != 50000 {
		t.Errorf("sau chi 150.000: %+v", m)
	}
	if _, err := e.pay(ob.ID, 60000); !errors.Is(err, cash.ErrRefundExceedsRemaining) {
		t.Errorf("chi 60.000: %v; muốn ErrRefundExceedsRemaining", err)
	}
	got, err = e.pay(ob.ID, 50000)
	if err != nil || got.PaidAmount != 200000 || got.Status != cash.RefundPaid {
		t.Fatalf("chi 50.000: %+v %v", got, err)
	}
	if m := e.money(o.ID); m.paymentStatus != order.PaymentRefunded || m.prepaid != 0 {
		t.Errorf("chi đủ: %+v", m)
	}
	if n := e.paymentsTotal(o.ID); n != 0 {
		t.Errorf("tổng phiếu của D2 %d, muốn 0", n)
	}
	if n := e.count("SELECT count(*) FROM cash.payments WHERE refund_obligation_id = $1 AND method = 'refund' AND amount < 0",
		ob.ID); n != 2 {
		t.Errorf("%d phiếu chi, muốn 2", n)
	}
	if _, err := e.pay(ob.ID, 1); !errors.Is(err, cash.ErrObligationClosed) {
		t.Errorf("chi khi đã paid: %v; muốn ErrObligationClosed", err)
	}
	for _, bad := range []int64{0, -1} {
		if _, err := e.pay(ob.ID, bad); !errors.Is(err, cash.ErrInvalidInput) {
			t.Errorf("chi %d: %v; muốn ErrInvalidInput", bad, err)
		}
	}
	if _, err := e.pay(uuid.New(), 1); !errors.Is(err, cash.ErrObligationNotFound) {
		t.Errorf("nghĩa vụ lạ: %v; muốn ErrObligationNotFound", err)
	}
}

// Hai kế toán chi song song mỗi người 200.000 cho nghĩa vụ 200.000 → đúng một thành công, một phiếu chi.
func TestPayRefund_Concurrent(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	o, ob := e.cancelledD2()
	var (
		wg   sync.WaitGroup
		errs [2]error
	)
	for i := range errs {
		wg.Go(func() { _, errs[i] = e.pay(ob.ID, 200000) })
	}
	wg.Wait()
	ok := 0
	for _, err := range errs {
		switch {
		case err == nil:
			ok++
		case !errors.Is(err, cash.ErrObligationClosed) && !errors.Is(err, cash.ErrRefundExceedsRemaining):
			t.Errorf("lỗi lạ: %v", err)
		}
	}
	if ok != 1 {
		t.Errorf("%d lần chi thành công, muốn 1 (%v)", ok, errs)
	}
	if n := e.paymentsTotal(o.ID); n != 0 {
		t.Errorf("tổng phiếu %d, muốn 0", n)
	}
}

// WaiveRefund: lý do rỗng, chỉ khoảng trắng → ErrReasonRequired; có lý do → waived, lý do lưu, đơn giữ tiền đã cọc
// (khách đồng ý mất cọc); miễn lại, chi sau khi miễn → ErrObligationClosed.
func TestWaiveRefund(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	o, ob := e.cancelledD2()
	for _, bad := range []string{"", "   "} {
		if _, err := e.waive(ob.ID, bad); !errors.Is(err, cash.ErrReasonRequired) {
			t.Errorf("lý do %q: %v; muốn ErrReasonRequired", bad, err)
		}
	}
	got, err := e.waive(ob.ID, "Khách đồng ý mất cọc")
	if err != nil || got.Status != cash.RefundWaived || got.WaiveReason != "Khách đồng ý mất cọc" || got.PaidAmount != 0 {
		t.Fatalf("miễn: %+v %v", got, err)
	}
	if m := e.money(o.ID); m.paymentStatus == order.PaymentRefunded || m.prepaid != 200000 {
		t.Errorf("đơn sau miễn: %+v", m)
	}
	if _, err := e.waive(ob.ID, "lần hai"); !errors.Is(err, cash.ErrObligationClosed) {
		t.Errorf("miễn lại: %v; muốn ErrObligationClosed", err)
	}
	if _, err := e.pay(ob.ID, 1000); !errors.Is(err, cash.ErrObligationClosed) {
		t.Errorf("chi sau miễn: %v; muốn ErrObligationClosed", err)
	}
	if _, err := e.waive(uuid.New(), "x"); !errors.Is(err, cash.ErrObligationNotFound) {
		t.Errorf("nghĩa vụ lạ: %v; muốn ErrObligationNotFound", err)
	}
}

// Đơn hủy chưa thu đồng nào → không nghĩa vụ. Phiếu trả loại carrier_return và đơn tạo thường → không nghĩa vụ (phiếu
// exchange: exchange_credit_test.go, Task M3-25). Payload hỏng → queue.ErrPermanent.
func TestRefundsConsumer_NoObligation(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	o := e.orderD2()
	e.mustDeliver(e.orderEvent(o.ID, order.TopicOrderCreated))
	e.cancel(o.ID)
	e.mustDeliver(e.orderEvent(o.ID, "order.cancelled"))
	e.mustDeliver(e.returnEvent(o.ID, uuid.New(), order.ReturnCarrier))
	if obs := e.obligations(o.ID); len(obs) != 0 {
		t.Errorf("có nghĩa vụ: %+v", obs)
	}
	bad := events.StoredEvent{ID: uuid.New(), TenantID: e.tenant, Topic: "order.cancelled", Payload: []byte(`{"x":`)}
	if err := e.deliver(bad); !errors.Is(err, queue.ErrPermanent) {
		t.Errorf("payload hỏng: %v; muốn ErrPermanent", err)
	}
}

// Phiếu khách trả (createReturn của M2, nhận theo số lượng ở M3-24) nhận xong 1 tốt 1 thiếu của dòng vB ×2 net
// 354.098 → order.partially_returned refundAmount 177.049 → một nghĩa vụ customer_return 177.049 gắn phiếu (giao lại →
// vẫn một). Chi đủ → paid; đơn đã giao giữ nguyên tiền (không refunded, COD không đổi; Quyết định 1).
func TestRefundsConsumer_CustomerReturn(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	o, r := e.receivedReturn()
	ev := e.orderEvent(o.ID, order.TopicOrderPartiallyReturned)
	e.mustDeliver(ev)
	e.mustDeliver(ev)
	obs := e.obligations(o.ID)
	if len(obs) != 1 || obs[0].Source != cash.RefundCustomerReturn || obs[0].Amount != 177049 ||
		obs[0].ReturnID == nil || *obs[0].ReturnID != r || obs[0].Status != cash.RefundOpen {
		t.Fatalf("nghĩa vụ: %+v", obs)
	}
	before := e.money(o.ID)
	got, err := e.pay(obs[0].ID, 177049)
	if err != nil || got.Status != cash.RefundPaid {
		t.Fatalf("chi: %+v %v", got, err)
	}
	if m := e.money(o.ID); m.paymentStatus != before.paymentStatus || m.cod != before.cod || m.prepaid != before.prepaid {
		t.Errorf("đơn đổi sau khi chi hoàn phiếu trả: %+v (trước %+v)", m, before)
	}
}

// Đơn new chưa thu đồng nào, kho nhận 1 cái tốt của phiếu khách trả → on_hand +1, hàng đơn gốc đang giữ không đổi, đơn
// vẫn new; một nghĩa vụ customer_return 200.000 gắn phiếu (giao lại → vẫn một): không xét đơn gốc đã thu tiền hay đã
// giao chưa (chủ shop 24/12/2026, như Nhanh). Chi đủ → paid, tiền của đơn gốc giữ nguyên.
func TestReceiveReturn_UndeliveredUnpaid(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	v := e.variant(200000, 5)
	ctx, a, now := t.Context(), e.orderActor(), time.Now().UTC()
	onHand := func() int64 {
		return e.count("SELECT sum(on_hand)::bigint FROM inventory.stock_balances WHERE variant_id = $1", v)
	}
	heldQty := func(o uuid.UUID) int64 {
		return e.count(`SELECT coalesce(sum(r.quantity), 0)::bigint FROM inventory.stock_reservations r
			JOIN ord.order_items i ON i.id = r.order_item_id WHERE i.order_id = $1 AND r.state = 'held'`, o)
	}
	var o order.Order
	if err := e.app(func(tx pgx.Tx) error {
		res, err := e.w.Create(ctx, tx, order.CreateInput{
			IdempotencyKey: uuid.New(), SellerID: e.seller, Channel: order.ChannelManual, Intent: order.IntentNew,
			Customer:    customer.OrderCustomerInput{FullName: "Chị Lan"},
			ShipAddress: &order.ShipAddress{Name: "Chị Lan", Phone: logging.Phone("0901234567"), Line: "12 Lê Lợi"},
			Lines:       []order.LineInput{{VariantID: v, Quantity: 2}},
		}, a, now)
		o = res.Order
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatalf("tạo đơn new: %v", err)
	}
	stock, held, before := onHand(), heldQty(o.ID), e.money(o.ID)
	if before.status != order.StatusNew || before.prepaid != 0 {
		t.Fatalf("đơn gốc: %+v", before)
	}
	var r order.Return
	if err := e.app(func(tx pgx.Tx) (err error) {
		lines := []order.ReturnLineInput{{OrderItemID: o.Items[0].ID, Quantity: 1}}
		if r, err = e.w.CreateReturn(ctx, tx, e.seller, o.ID, order.CreateReturnInput{
			Kind: order.ReturnCustomer, Lines: lines,
		}, a, now); err != nil {
			return err //nolint:wrapcheck // test
		}
		r, err = e.w.ReceiveReturn(ctx, tx, e.seller, r.ID, r.Version,
			[]order.ReceiveLine{{OrderItemID: o.Items[0].ID, Condition: order.ConditionSellable}}, a, now)
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatalf("tạo rồi nhận phiếu: %v", err)
	}
	if onHand() != stock+1 || heldQty(o.ID) != held {
		t.Errorf("on_hand %d → %d, giữ %d → %d; mong +1, không đổi", stock, onHand(), held, heldQty(o.ID))
	}
	ev := e.orderEvent(o.ID, order.TopicOrderPartiallyReturned)
	e.mustDeliver(ev)
	e.mustDeliver(ev)
	obs := e.obligations(o.ID)
	if len(obs) != 1 || obs[0].Source != cash.RefundCustomerReturn || obs[0].Amount != 200000 ||
		obs[0].ReturnID == nil || *obs[0].ReturnID != r.ID || obs[0].Status != cash.RefundOpen {
		t.Fatalf("nghĩa vụ: %+v", obs)
	}
	if got, err := e.pay(obs[0].ID, 200000); err != nil || got.Status != cash.RefundPaid {
		t.Fatalf("chi: %+v %v", got, err)
	}
	if m := e.money(o.ID); m.status != order.StatusNew || m.prepaid != 0 || m.cod != before.cod ||
		m.paymentStatus != before.paymentStatus {
		t.Errorf("đơn gốc đổi: %+v (trước %+v)", m, before)
	}
	// Phiếu chi hoàn không trừ vào tiền khách trả cho đơn gốc: thu 100.000 rồi 300.000 là đủ, thêm 1 đồng là vượt.
	e.mustRecord(o.ID, cash.MethodDeposit, 100000)
	if m := e.money(o.ID); m.prepaid != 100000 || m.cod != 300000 {
		t.Errorf("thu 100.000 sau khi chi hoàn: %+v", m)
	}
	e.mustRecord(o.ID, cash.MethodDeposit, 300000)
	if m := e.money(o.ID); m.prepaid != 400000 || m.cod != 0 || m.paymentStatus != order.PaymentPaid {
		t.Errorf("thu đủ sau khi chi hoàn: %+v", m)
	}
	if _, err := e.record(o.ID, cash.MethodDeposit, 1); !errors.Is(err, cash.ErrPaymentExceedsTotal) {
		t.Errorf("thu vượt tổng đơn: %v; muốn ErrPaymentExceedsTotal", err)
	}
}

// Đơn trả hàng (ADR-52): phiếu trả 1 cái 300.000 phí 20.000 → một nghĩa vụ 280.000 của đơn gốc, đơn trả không có nghĩa vụ,
// không thu tiền được.
func TestReturnOrder_RefundAfterFee(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	o := e.orderD2()
	ctx, a, now := t.Context(), e.orderActor(), time.Now().UTC()
	var r order.Return
	if err := e.app(func(tx pgx.Tx) (err error) {
		r, err = e.w.CreateReturn(ctx, tx, e.seller, o.ID, order.CreateReturnInput{
			Kind: order.ReturnCustomer, Lines: []order.ReturnLineInput{{OrderItemID: o.Items[0].ID, Quantity: 1}}, ReturnFee: 20000,
		}, a, now)
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := e.record(*r.ReturnOrderID, cash.MethodCash, 1000); !errors.Is(err, cash.ErrPaymentNotAllowed) {
		t.Errorf("thu tiền đơn trả: %v", err)
	}
	if err := e.app(func(tx pgx.Tx) error {
		_, err := e.w.ReceiveReturn(ctx, tx, e.seller, r.ID, r.Version,
			[]order.ReceiveLine{{OrderItemID: o.Items[0].ID, Condition: order.ConditionSellable}}, a, now)
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	e.mustDeliver(e.orderEvent(o.ID, order.TopicOrderPartiallyReturned))
	if obs := e.obligations(o.ID); len(obs) != 1 || obs[0].Amount != 280000 {
		t.Errorf("nghĩa vụ đơn gốc: %+v", obs)
	}
	if obs := e.obligations(*r.ReturnOrderID); len(obs) != 0 {
		t.Errorf("nghĩa vụ đơn trả: %+v", obs)
	}
}

// returnOne tạo phiếu khách trả 1 cái của dòng đầu đơn o và kho nhận tốt; trả mã phiếu và sự kiện của lần nhận.
func (e *payEnv) returnOne(o order.Order, topic string) (uuid.UUID, events.StoredEvent) {
	e.t.Helper()
	ctx, a, now, item := e.t.Context(), e.orderActor(), time.Now().UTC(), o.Items[0].ID
	var id uuid.UUID
	if err := e.app(func(tx pgx.Tx) error {
		r, err := e.w.CreateReturn(ctx, tx, e.seller, o.ID, order.CreateReturnInput{
			Kind: order.ReturnCustomer, Lines: []order.ReturnLineInput{{OrderItemID: item, Quantity: 1}},
		}, a, now)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		id = r.ID
		_, err = e.w.ReceiveReturn(ctx, tx, e.seller, r.ID, r.Version,
			[]order.ReceiveLine{{OrderItemID: item, Condition: order.ConditionSellable}}, a, now)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatalf("tạo rồi nhận phiếu trả: %v", err)
	}
	return id, e.orderEvent(o.ID, topic)
}

// amounts là số tiền nghĩa vụ của đơn id theo nguồn.
func (e *payEnv) amounts(id uuid.UUID) map[string]int64 {
	e.t.Helper()
	m := map[string]int64{}
	for _, ob := range e.obligations(id) {
		m[ob.Source] += ob.Amount
	}
	return m
}

// payAllOpen chi hết mọi khoản hoàn còn mở của đơn đã hủy id (ca name) rồi kiểm đơn về refunded, không còn tiền đã thu.
func (e *payEnv) payAllOpen(name string, id uuid.UUID) {
	e.t.Helper()
	for _, ob := range e.obligations(id) {
		if ob.Status != cash.RefundOpen {
			continue
		}
		if _, err := e.pay(ob.ID, ob.Amount); err != nil {
			e.t.Fatalf("%s: chi %s: %v", name, ob.Source, err)
		}
	}
	if m := e.money(id); m.prepaid != 0 || m.paymentStatus != order.PaymentRefunded {
		e.t.Errorf("%s: chi hết mà đơn %+v", name, m)
	}
}

// Đơn vừa có phiếu khách trả vừa bị hủy: mỗi đồng chỉ hoàn một lần (chủ shop 25/12/2026). D2 (2 cái 300.000, ship 30.000)
// thu paid, trả 1 cái (300.000), hủy; giao sự kiện theo cả hai thứ tự, mỗi sự kiện hai lần.
func TestRefundsConsumer_ReturnAndCancelOnce(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	for _, c := range []struct {
		name                    string
		paid                    int64
		cancelFirst             bool
		wantCancel, wantReturns int64
	}{
		{"trả rồi hủy, đã thu đủ", 630000, false, 330000, 300000},
		{"trả rồi hủy, cọc ít hơn tiền hoàn", 200000, false, 0, 300000},
		{"hủy rồi trả, đã thu đủ", 630000, true, 630000, 0},
		{"hủy rồi trả, cọc ít hơn tiền hoàn", 200000, true, 200000, 100000},
	} {
		o := e.orderD2()
		e.mustRecord(o.ID, cash.MethodDeposit, c.paid)
		if c.cancelFirst {
			e.cancel(o.ID)
			e.mustDeliver(e.orderEvent(o.ID, "order.cancelled"))
		}
		_, ev := e.returnOne(o, order.TopicOrderPartiallyReturned)
		e.mustDeliver(ev)
		if !c.cancelFirst {
			e.cancel(o.ID)
			e.mustDeliver(e.orderEvent(o.ID, "order.cancelled"))
		}
		e.mustDeliver(ev)
		e.mustDeliver(e.orderEvent(o.ID, "order.cancelled"))
		if m := e.amounts(o.ID); m[cash.RefundOrderCancel] != c.wantCancel || m[cash.RefundCustomerReturn] != c.wantReturns {
			t.Errorf("%s: nghĩa vụ %v, mong hủy %d, trả %d", c.name, m, c.wantCancel, c.wantReturns)
		}
		e.payAllOpen(c.name, o.ID)
	}
}

// Chi hoàn phiếu trả (300.000) xong rồi mới hủy D2: khoản hủy là phần đã thu còn lại; đơn trừ ngay số đã chi, hết tiền
// thì refunded. Giao lại sự kiện hủy không đổi gì.
func TestRefundsConsumer_CancelAfterReturnPaid(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	for _, c := range []struct {
		name          string
		paid          int64
		wantCancel    int64
		wantPrepaid   int64
		paymentStatus string
	}{
		{"cọc bằng tiền hoàn", 300000, 0, 0, order.PaymentRefunded},
		{"cọc ít hơn tiền hoàn", 200000, 0, 0, order.PaymentRefunded},
		{"đã thu đủ", 630000, 330000, 330000, order.PaymentPartial},
	} {
		o := e.orderD2()
		e.mustRecord(o.ID, cash.MethodDeposit, c.paid)
		_, ev := e.returnOne(o, order.TopicOrderPartiallyReturned)
		e.mustDeliver(ev)
		if _, err := e.pay(e.obligations(o.ID)[0].ID, 300000); err != nil {
			t.Fatalf("%s: chi hoàn phiếu trả: %v", c.name, err)
		}
		e.cancel(o.ID)
		cancelled := e.orderEvent(o.ID, "order.cancelled")
		e.mustDeliver(cancelled)
		m := e.money(o.ID)
		if got := e.amounts(o.ID)[cash.RefundOrderCancel]; got != c.wantCancel || m.prepaid != c.wantPrepaid ||
			m.paymentStatus != c.paymentStatus {
			t.Errorf("%s: khoản hủy %d, đơn %+v", c.name, got, m)
		}
		e.mustDeliver(cancelled)
		if again := e.money(o.ID); again != m {
			t.Errorf("%s: giao lại sự kiện hủy đổi đơn: %+v → %+v", c.name, m, again)
		}
		e.payAllOpen(c.name, o.ID)
	}
}

// Hủy đơn và nhận phiếu trả giao song song cho consumer → tổng nghĩa vụ vẫn đúng số đã thu; phiếu thứ hai trên đơn đã
// hủy không mở thêm khi tiền hủy đã tính đủ.
func TestRefundsConsumer_ReturnAndCancelConcurrent(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	for i := range 10 {
		o := e.orderD2()
		e.mustRecord(o.ID, cash.MethodDeposit, 630000)
		_, ret := e.returnOne(o, order.TopicOrderPartiallyReturned)
		e.cancel(o.ID)
		evs := []events.StoredEvent{ret, e.orderEvent(o.ID, "order.cancelled")}
		errs := make([]error, len(evs))
		var wg sync.WaitGroup
		for j, ev := range evs {
			wg.Go(func() { errs[j] = e.deliver(ev) })
		}
		wg.Wait()
		if err := errors.Join(errs...); err != nil {
			t.Fatalf("lần %d: %v", i, err)
		}
		_, second := e.returnOne(o, order.TopicOrderReturned)
		e.mustDeliver(second)
		if m := e.amounts(o.ID); m[cash.RefundOrderCancel]+m[cash.RefundCustomerReturn] != 630000 {
			t.Fatalf("lần %d: nghĩa vụ %v, mong tổng 630.000", i, m)
		}
	}
}

// receivedReturn dựng đơn D1 (vA ×1 245.902, vB ×2 177.049) đã giao bằng vận đơn thật, phiếu khách trả 2 vB và kho
// nhận 1 tốt 1 thiếu; trả đơn và mã phiếu.
func (e *payEnv) receivedReturn() (order.Order, uuid.UUID) {
	e.t.Helper()
	var va, vb uuid.UUID
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		va, vb = e.shop.Variant(e.t, tx, e.seller, 245902, 5), e.shop.Variant(e.t, tx, e.seller, 177049, 5)
		return nil
	})
	ctx, a, now := e.t.Context(), e.orderActor(), time.Now().UTC()
	var (
		o   order.Order
		ret uuid.UUID
	)
	if err := e.app(func(tx pgx.Tx) error {
		var (
			ib  uuid.UUID
			err error
		)
		if o, ib, err = e.deliveredD1(ctx, tx, va, vb); err != nil {
			return err
		}
		r, err := e.w.CreateReturn(ctx, tx, e.seller, o.ID, order.CreateReturnInput{
			Kind: order.ReturnCustomer, Lines: []order.ReturnLineInput{{OrderItemID: ib, Quantity: 2}}, Reason: "Khách đổi ý",
		}, a, now)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		got, err := e.w.ReceiveReturnQty(ctx, tx, e.seller, r.ID, r.Version,
			[]order.ReceiveQtyLine{{OrderItemID: ib, Sellable: 1, Missing: 1}}, a, now)
		if err == nil && got.RefundAmount != 177049 {
			e.t.Errorf("phiếu nhận: tiền hoàn %d, muốn 177.049", got.RefundAmount)
		}
		ret = r.ID
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatalf("dựng phiếu trả đã nhận: %v", err)
	}
	return o, ret
}

// deliveredD1 tạo trong tx đơn D1 (va ×1, vb ×2, ship 0) và giao bằng vận đơn thật (lấy hàng → đã giao); trả đơn và
// dòng của vb.
func (e *payEnv) deliveredD1(ctx context.Context, tx pgx.Tx, va, vb uuid.UUID) (order.Order, uuid.UUID, error) {
	a, now := e.orderActor(), time.Now().UTC()
	o, err := e.shop.Order(ctx, tx, e.seller, e.user, 0, order.ItemInput{VariantID: va, Qty: 1},
		order.ItemInput{VariantID: vb, Qty: 2})
	if err != nil {
		return o, uuid.Nil, err //nolint:wrapcheck // test
	}
	s, err := e.shop.Shipment(ctx, tx, e.seller, o.ID, e.user)
	if err != nil {
		return o, uuid.Nil, err //nolint:wrapcheck // test
	}
	for _, step := range []order.ShipmentStep{order.StepPickedUp, order.StepDelivered} {
		if _, err := e.w.OnShipmentEvent(ctx, tx, e.seller, o.ID, s.ID, step, a, now); err != nil {
			return o, uuid.Nil, err //nolint:wrapcheck // test
		}
	}
	for _, it := range o.Items {
		if it.VariantID == vb {
			return o, it.ID, nil
		}
	}
	return o, uuid.Nil, nil
}

// returnEvent dựng order.partially_returned của đơn orderID cho phiếu returnID loại kind (tiền hoàn 100.000).
func (e *payEnv) returnEvent(orderID, returnID uuid.UUID, kind string) events.StoredEvent {
	e.t.Helper()
	p, err := json.Marshal(order.ReturnReceived{
		Changed:  order.Changed{OrderID: orderID, SellerID: e.seller, Version: 9, Status: order.StatusDelivered},
		ReturnID: returnID, Kind: kind, RefundAmount: 100000,
	})
	if err != nil {
		e.t.Fatal(err)
	}
	return events.StoredEvent{
		ID: uuid.New(), TenantID: e.tenant, AggregateType: "order", AggregateID: orderID.String(), Seq: 9,
		Topic: order.TopicOrderPartiallyReturned, Payload: p,
	}
}

// listObligations đọc nghĩa vụ của người bán e.seller theo bộ lọc f, trang limit sau before.
func (e *payEnv) listObligations(f cash.RefundFilter, before *uuid.UUID, limit int) ([]cash.RefundObligation, *uuid.UUID) {
	e.t.Helper()
	var out []cash.RefundObligation
	var next *uuid.UUID
	if err := e.app(func(tx pgx.Tx) (err error) {
		out, next, err = e.svc.ListRefundObligations(e.t.Context(), tx, e.seller, f, before, limit)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatalf("đọc nghĩa vụ: %v", err)
	}
	return out, next
}

// Task 524: lọc nghĩa vụ theo đơn — chỉ nghĩa vụ của đúng đơn (đơn khác có nghĩa vụ không lẫn vào); ghép với trạng
// thái; đơn không có nghĩa vụ → rỗng; trang theo con trỏ vẫn đúng khi lọc.
func TestRefund_FilterByOrder(t *testing.T) {
	t.Parallel()
	e := newPayEnv(t)
	a, obA := e.cancelledD2()
	b, obB := e.cancelledD2()
	got, next := e.listObligations(cash.RefundFilter{OrderID: &a.ID}, nil, 100)
	if len(got) != 1 || got[0].ID != obA.ID || next != nil {
		t.Errorf("lọc đơn A: %+v next %v; muốn chỉ %s", got, next, obA.ID)
	}
	got, _ = e.listObligations(cash.RefundFilter{OrderID: &b.ID, Status: cash.RefundOpen}, nil, 100)
	if len(got) != 1 || got[0].ID != obB.ID {
		t.Errorf("lọc đơn B mở: %+v", got)
	}
	got, _ = e.listObligations(cash.RefundFilter{OrderID: &b.ID, Status: cash.RefundPaid}, nil, 100)
	if len(got) != 0 {
		t.Errorf("lọc đơn B đã chi: %+v; muốn rỗng", got)
	}
	none := e.orderD2().ID
	if got, _ = e.listObligations(cash.RefundFilter{OrderID: &none}, nil, 100); len(got) != 0 {
		t.Errorf("đơn không có nghĩa vụ: %+v", got)
	}
	all, next := e.listObligations(cash.RefundFilter{}, nil, 1)
	if len(all) != 1 || next == nil {
		t.Fatalf("trang 1 không lọc: %+v next %v", all, next)
	}
	rest, _ := e.listObligations(cash.RefundFilter{OrderID: &a.ID}, next, 100)
	if (all[0].ID == obA.ID) != (len(rest) == 0) {
		t.Errorf("trang sau theo con trỏ lọc đơn A: %+v (trang 1 %s)", rest, all[0].ID)
	}
}
