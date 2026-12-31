package cash_test

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/platform/webhooks"
)

// transfer là giao dịch báo có amount đồng mang mã code, mã giao dịch id.
func (e *attemptEnv) transfer(id, code string, amount int64) cash.Incoming {
	return cash.Incoming{
		ProviderTxnID: id, Amount: amount, OccurredAt: e.now, Content: logging.Text("MBVCB 1 KHACH THU " + code + " CT DEN"), BankRef: "FT" + id,
	}
}

func (e *attemptEnv) ingest(accountID uuid.UUID, in cash.Incoming) (v cash.BankTxnView, err error) {
	err = e.app(func(tx pgx.Tx) (err error) {
		v, err = e.svc.Ingest(e.t.Context(), tx, e.tenant, accountID, in, cash.TxnWebhook)
		return err //nolint:wrapcheck // test
	})
	return v, err
}

func (e *attemptEnv) mustIngest(accountID uuid.UUID, in cash.Incoming) cash.BankTxnView {
	e.t.Helper()
	v, err := e.ingest(accountID, in)
	if err != nil {
		e.t.Fatalf("ghi giao dịch %s: %v", in.ProviderTxnID, err)
	}
	return v
}

// moneyIn giao payment.received của giao dịch v cho consumer cash_refunds, hai lần (sự kiện giao lại không đổi gì).
func (e *attemptEnv) moneyIn(v cash.BankTxnView) {
	e.t.Helper()
	ev := events.StoredEvent{TenantID: e.tenant, AggregateType: "payment", AggregateID: v.PaymentID.String(), Topic: cash.TopicPaymentReceived}
	e.must(func(ctx context.Context, tx pgx.Tx) error {
		return tx.QueryRow(ctx, `SELECT id, seq, payload FROM platform.domain_events
			WHERE topic = $1 AND aggregate_id = $2`, ev.Topic, ev.AggregateID).Scan(&ev.ID, &ev.Seq, &ev.Payload)
	})
	e.mustDeliver(ev)
	e.mustDeliver(ev)
}

// wantRefund đòi đơn id có đúng một khoản phải hoàn đang mở, nguồn source, số tiền amount.
func (e *attemptEnv) wantRefund(id uuid.UUID, source string, amount int64) {
	e.t.Helper()
	obs := e.obligations(id)
	if len(obs) != 1 || obs[0].Source != source || obs[0].Amount != amount || obs[0].Status != cash.RefundOpen {
		e.t.Errorf("khoản phải hoàn: %+v, muốn một khoản %s %d đang mở", obs, source, amount)
	}
}

func (e *attemptEnv) wantTxn(v cash.BankTxnView, o order.Order, state, reason string) {
	e.t.Helper()
	if v.State != state || v.ReviewReason != reason || v.OrderID == nil || *v.OrderID != o.ID || v.PaymentID == nil || v.AttemptID == nil {
		e.t.Errorf("giao dịch: %s/%s, muốn %s/%s có đơn, phiếu, lượt", v.State, v.ReviewReason, state, reason)
	}
}

// Đủ tiền: đơn hết chờ, không còn thu hộ, lượt đã trả; phiếu thu do hệ thống ghi, mang mã giao dịch; báo màn hình.
func TestIngest_PaidClearsHoldAndCOD(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, at := e.waiting()
	v := e.mustIngest(at.AccountID, e.transfer("1", at.TransferCode, 630000))
	e.wantTxn(v, o, cash.TxnMatched, "")
	got := e.get(o.ID)
	if got.PendingReason != "" || got.Status != order.StatusNew || got.CODAmount != 0 || got.PrepaidTotal != 630000 ||
		got.PaymentStatus != order.PaymentPaid || e.status(at.TransferCode) != cash.AttemptPaid {
		t.Errorf("đơn %s %q thu hộ %d, lượt %s", got.Status, got.PendingReason, got.CODAmount, e.status(at.TransferCode))
	}
	if n := e.count(`SELECT count(*) FROM cash.payments WHERE id = $1 AND method = 'bank_transfer' AND actor_type = 'system'
		AND actor_id IS NULL AND reference = 'sepay:1' AND received_at = $2`, *v.PaymentID, e.now); n != 1 {
		t.Error("phiếu thu không đúng người ghi, mã tham chiếu hay giờ nhận")
	}
	if e.signals(v.ID) != 1 || e.signals(o.ID) == 0 {
		t.Error("không báo màn hình")
	}
}

// Chuyển thiếu: ghi số nhận, đơn vẫn chờ, lượt giữ nguyên; chuyển nốt theo đúng mã đó thì đủ.
func TestIngest_UnderpaidThenRest(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, at := e.waiting()
	e.wantTxn(e.mustIngest(at.AccountID, e.transfer("1", at.TransferCode, 600000)), o, cash.TxnReview, cash.ReviewUnderpaid)
	if got := e.get(o.ID); got.PendingReason != order.PendingAwaitingPayment || got.CODAmount != 30000 ||
		got.PaymentStatus != order.PaymentPartial || e.status(at.TransferCode) != cash.AttemptPending {
		t.Errorf("sau lần thiếu: %q thu hộ %d, lượt %s", got.PendingReason, got.CODAmount, e.status(at.TransferCode))
	}
	e.wantTxn(e.mustIngest(at.AccountID, e.transfer("2", at.TransferCode, 30000)), o, cash.TxnMatched, "")
	if got := e.get(o.ID); got.PendingReason != "" || got.CODAmount != 0 || e.status(at.TransferCode) != cash.AttemptPaid {
		t.Errorf("sau lần nốt: %q thu hộ %d, lượt %s", got.PendingReason, got.CODAmount, e.status(at.TransferCode))
	}
}

// Cùng mã giao dịch của cùng tài khoản: trả dòng cũ, không thêm tiền, kể cả khi nội dung lần sau khác.
func TestIngest_Duplicate(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, at := e.waiting()
	first := e.mustIngest(at.AccountID, e.transfer("1", at.TransferCode, 630000))
	version := e.get(o.ID).Version
	for _, in := range []cash.Incoming{e.transfer("1", at.TransferCode, 630000), e.transfer("1", "khac", 5)} {
		if again := e.mustIngest(at.AccountID, in); !again.Duplicate || again.ID != first.ID || again.Amount != 630000 {
			t.Errorf("gửi lại: %+v", again)
		}
	}
	if e.paymentsTotal(o.ID) != 630000 || e.get(o.ID).Version != version || e.count("SELECT count(*) FROM cash.bank_transactions") != 1 {
		t.Error("gửi lại mà tiền, đơn hay số giao dịch đổi")
	}
}

// Hai transaction cùng mã giao dịch (webhook và tự hỏi cùng lúc): bên sau chờ, đúng một dòng tiền. Hai giao dịch khác mã của
// cùng đơn cùng lúc: cả hai đều được ghi, không deadlock.
func TestIngest_Concurrent(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	run := func(in ...cash.Incoming) {
		t.Helper()
		account := e.latestAccount()
		done := make(chan error, len(in))
		for _, x := range in {
			go func() {
				_, err := e.ingest(account, x)
				done <- err
			}()
		}
		for range in {
			if err := <-done; err != nil {
				t.Errorf("ghi đồng thời: %v", err)
			}
		}
	}
	o, at := e.waiting()
	same := e.transfer("1", at.TransferCode, 630000)
	run(same, same, same, same)
	if e.paymentsTotal(o.ID) != 630000 || e.count("SELECT count(*) FROM cash.payments WHERE order_id = $1", o.ID) != 1 {
		t.Errorf("tổng phiếu %d", e.paymentsTotal(o.ID))
	}
	o, at = e.waiting()
	run(e.transfer("2", at.TransferCode, 630000), e.transfer("3", at.TransferCode, 630000))
	if e.paymentsTotal(o.ID) != 1260000 || e.count(`SELECT count(*) FROM cash.bank_transactions
		WHERE order_id = $1 AND state = 'review' AND review_reason = 'overpaid'`, o.ID) != 1 {
		t.Errorf("chuyển hai lần cùng lúc: tổng phiếu %d", e.paymentsTotal(o.ID))
	}
}

func (e *attemptEnv) latestAccount() (id uuid.UUID) {
	e.t.Helper()
	e.must(func(ctx context.Context, tx pgx.Tx) error {
		return tx.QueryRow(ctx, "SELECT id FROM cash.payment_provider_accounts").Scan(&id)
	})
	return id
}

// Đơn đã hủy (hàng đã nhả): tiền vẫn ghi, đơn không đổi, khoản order_cancel tăng đúng số mỗi lần tiền về.
func TestIngest_Cancelled_OpensRefund(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, at := e.waiting()
	e.cancel(o.ID)
	e.mustDeliver(e.orderEvent(o.ID, "order.cancelled"))
	before := e.money(o.ID)
	v := e.mustIngest(at.AccountID, e.transfer("1", at.TransferCode, 630000))
	e.wantTxn(v, o, cash.TxnReview, cash.ReviewOrderCancelled)
	e.moneyIn(v)
	e.wantRefund(o.ID, cash.RefundOrderCancel, 630000)
	if got := e.money(o.ID); got != before {
		t.Errorf("đơn hủy bị đổi: %+v, trước %+v", got, before)
	}
	if _, err := e.pay(e.obligations(o.ID)[0].ID, 630000); err != nil {
		t.Fatal(err)
	}
	e.moneyIn(e.mustIngest(at.AccountID, e.transfer("2", at.TransferCode, 100000)))
	if obs := e.obligations(o.ID); len(obs) != 1 || obs[0].Amount != 730000 || obs[0].PaidAmount != 630000 || obs[0].Status != cash.RefundOpen {
		t.Errorf("tiền về lần hai sau khi đã hoàn: %+v", obs)
	}
}

// Chuyển thừa: khoản order_excess đúng phần thừa, đơn hết chờ, thu hộ 0.
func TestIngest_Overpaid_OpensExcess(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, at := e.waiting()
	v := e.mustIngest(at.AccountID, e.transfer("1", at.TransferCode, 700000))
	e.wantTxn(v, o, cash.TxnReview, cash.ReviewOverpaid)
	e.moneyIn(v)
	e.wantRefund(o.ID, cash.RefundOrderExcess, 70000)
	if got := e.get(o.ID); got.PendingReason != "" || got.CODAmount != 0 || e.status(at.TransferCode) != cash.AttemptPaid {
		t.Errorf("đơn chờ %q, thu hộ %d, lượt %s", got.PendingReason, got.CODAmount, e.status(at.TransferCode))
	}
}

// Đơn đã gửi hãng: thu hộ đã giao cho hãng nên giữ nguyên; hãng sẽ thu thêm một lần nữa, nên cả số vừa về phải hoàn.
func TestIngest_Shipped_KeepsCOD(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o := e.orderD2()
	at := e.mustLink(o.ID).Attempt
	if cod, err := e.shipD2(o.ID); err != nil || cod != 630000 {
		t.Fatalf("gửi hãng: %d %v", cod, err)
	}
	before := e.money(o.ID)
	v := e.mustIngest(at.AccountID, e.transfer("1", at.TransferCode, 630000))
	e.wantTxn(v, o, cash.TxnReview, cash.ReviewOrderShipped)
	e.moneyIn(v)
	if got := e.money(o.ID); got != before || got.cod != 630000 {
		t.Errorf("đơn đổi: %+v, trước %+v", got, before)
	}
	e.wantRefund(o.ID, cash.RefundOrderExcess, 630000)
	for _, amount := range []int64{300000, 330000} { // hoàn làm hai lần; thu hộ của hãng không đổi theo
		if _, err := e.pay(e.obligations(o.ID)[0].ID, amount); err != nil {
			t.Fatalf("hoàn tiền khách %d: %v", amount, err)
		}
		if got := e.money(o.ID); got.cod != 630000 {
			t.Errorf("hoàn %d mà thu hộ thành %d", amount, got.cod)
		}
	}
	e.moneyIn(v)
	if obs := e.obligations(o.ID); len(obs) != 1 || obs[0].Status != cash.RefundPaid {
		t.Errorf("sau khi hoàn: %+v", obs)
	}
}

// Tiền về lúc đơn đang ở hãng, rồi vận đơn bị gỡ: đơn nhận đủ tiền đó, thu hộ về 0 để lần gửi sau không thu nữa, khoản phải
// hoàn đóng lại. Đã hoàn một phần thì chỉ tính phần còn lại.
func TestIngest_ShipmentDetached_AppliesMoney(t *testing.T) {
	t.Parallel()
	for _, refunded := range []int64{0, 230000} {
		e := newAttemptEnv(t)
		o := e.orderD2()
		at := e.mustLink(o.ID).Attempt
		if _, err := e.shipD2(o.ID); err != nil {
			t.Fatal(err)
		}
		e.moneyIn(e.mustIngest(at.AccountID, e.transfer("1", at.TransferCode, 630000)))
		if refunded > 0 {
			if _, err := e.pay(e.obligations(o.ID)[0].ID, refunded); err != nil {
				t.Fatal(err)
			}
		}
		e.must(func(ctx context.Context, tx pgx.Tx) error {
			snap, err := order.LockSnapshot(ctx, tx, e.seller, o.ID)
			if err != nil {
				return err //nolint:wrapcheck // test
			}
			_, err = e.w.DetachShipment(ctx, tx, e.seller, o.ID, *snap.CurrentShipmentID, e.orderActor(), e.now)
			return err //nolint:wrapcheck // test
		})
		e.mustDeliver(e.orderEvent(o.ID, order.TopicOrderUpdated))
		if got := e.get(o.ID); got.PrepaidTotal != 630000-refunded || got.CODAmount != refunded {
			t.Errorf("đã hoàn %d: đã trả %d, thu hộ %d", refunded, got.PrepaidTotal, got.CODAmount)
		}
		for _, ob := range e.obligations(o.ID) {
			if ob.Status == cash.RefundOpen {
				t.Errorf("đã hoàn %d mà khoản phải hoàn còn mở: %+v", refunded, ob)
			}
		}
	}
}

// Khoản trả thừa đã cũ: đơn sửa đắt lên rồi gửi hãng trước khi khoản đó được tính lại. Chi khoản cũ thì tiền còn lại cộng thu hộ
// không đủ tổng đơn mà thu hộ không sửa được nữa → từ chối, không ghi gì.
func TestPayRefund_StaleExcess_ShippedOrder_Refused(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o := e.newOrder()
	at := e.mustLink(o.ID).Attempt
	e.moneyIn(e.mustIngest(at.AccountID, e.transfer("1", at.TransferCode, 700000)))
	e.wantRefund(o.ID, cash.RefundOrderExcess, 70000)
	e.shipping(e.get(o.ID), 200000) // phí ship 30.000 → 200.000: tổng 800.000, thu hộ 100.000; order.updated chưa tới consumer
	e.must(func(ctx context.Context, tx pgx.Tx) error {
		cur, err := order.LockSnapshot(ctx, tx, e.seller, o.ID)
		if err != nil || cur.Status == order.StatusConfirmed {
			return err //nolint:wrapcheck // test
		}
		_, err = e.w.Confirm(ctx, tx, e.seller, o.ID, cur.Version, e.orderActor(), e.now)
		return err //nolint:wrapcheck // test
	})
	if cod, err := e.shipD2(o.ID); err != nil || cod != 100000 {
		t.Fatalf("gửi hãng: thu hộ %d, %v", cod, err)
	}
	if _, err := e.pay(e.obligations(o.ID)[0].ID, 70000); !errors.Is(err, cash.ErrCODLockedByShipment) {
		t.Errorf("chi khoản đã cũ: %v; muốn ErrCODLockedByShipment", err)
	}
	if e.paymentsTotal(o.ID) != 700000 || e.obligations(o.ID)[0].PaidAmount != 0 {
		t.Errorf("bị từ chối mà vẫn ghi: tổng phiếu %d", e.paymentsTotal(o.ID))
	}
}

// Không ca nào mất giao dịch: mã lạ, không mã đều có dòng chờ xử lý; đầu vào hỏng, tài khoản lạ thì báo lỗi chứ không im.
// Các ca có đơn của Decide đều có phiếu thu đúng số nhận.
func TestIngest_NeverDrops(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	account := e.latestAccount()
	for i, content := range []logging.Text{"chuyen tien an trua", "ELZ22222222 thanh toan", ""} {
		in := e.transfer([]string{"a", "b", "c"}[i], "", 5000)
		in.Content = content
		v := e.mustIngest(account, in)
		if v.State != cash.TxnReview || v.ReviewReason != cash.ReviewUnmatched || v.OrderID != nil || v.PaymentID != nil || v.Content != content {
			t.Errorf("nội dung %d: %+v", i, v)
		}
	}
	if n := e.count("SELECT count(*) FROM cash.payments"); n != 0 {
		t.Errorf("giao dịch không khớp mà có %d phiếu", n)
	}
	for name, c := range map[string]struct {
		prepare func(o order.Order)
		amount  int64
		reason  string
	}{
		"đủ":          {func(order.Order) {}, 630000, ""},
		"thiếu":       {func(order.Order) {}, 629999, cash.ReviewUnderpaid},
		"thừa":        {func(order.Order) {}, 630001, cash.ReviewOverpaid},
		"đã hủy":      {func(o order.Order) { e.cancel(o.ID) }, 630000, cash.ReviewOrderCancelled},
		"mã cũ, thừa": {func(o order.Order) { e.shipping(o, 0) }, 630000, cash.ReviewOverpaid},
	} {
		o, at := e.waiting()
		c.prepare(o)
		v := e.mustIngest(at.AccountID, e.transfer(uuid.NewString(), at.TransferCode, c.amount))
		if v.ReviewReason != c.reason || v.PaymentID == nil || e.paymentsTotal(o.ID) != c.amount {
			t.Errorf("%s: lý do %q, tổng phiếu %d", name, v.ReviewReason, e.paymentsTotal(o.ID))
		}
	}
	bad := e.transfer("", "", 5000)
	if _, err := e.ingest(account, bad); !errors.Is(err, cash.ErrInvalidInput) {
		t.Errorf("thiếu mã giao dịch: %v", err)
	}
	if _, err := e.ingest(account, e.transfer("z", "", 0)); !errors.Is(err, cash.ErrInvalidInput) {
		t.Errorf("số tiền 0: %v", err)
	}
	if _, err := e.ingest(uuid.New(), e.transfer("z", "", 1)); !errors.Is(err, cash.ErrProviderAccountNotFound) {
		t.Errorf("tài khoản lạ: %v", err)
	}
}

// Mã cũ sau khi cấp lại: thiếu so với tổng mới thì lượt đang chờ đổi sang số còn lại; đủ thì đơn hết chờ, lượt đang chờ đóng.
// Cả hai đều vào Cần xử lý.
func TestIngest_OldCode(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, first := e.waiting()
	o = e.shipping(o, 50000)
	e.wantTxn(e.mustIngest(first.AccountID, e.transfer("1", first.TransferCode, 630000)), o, cash.TxnReview, cash.ReviewUnderpaid)
	if next := e.latest(o.ID); next.Status != cash.AttemptPending || next.Amount != 20000 || !next.ExpiresAt.Equal(first.ExpiresAt) {
		t.Errorf("lượt sau khi trả thiếu theo mã cũ: %+v", next)
	}
	e.wantTxn(e.mustIngest(first.AccountID, e.transfer("2", first.TransferCode, 20000)), o, cash.TxnReview, cash.ReviewOldCode)
	if got, last := e.get(o.ID), e.latest(o.ID); got.PendingReason != "" || got.CODAmount != 0 || last.Status != cash.AttemptCancelled ||
		e.status(first.TransferCode) != cash.AttemptCancelled {
		t.Errorf("trả đủ theo mã cũ: đơn chờ %q thu hộ %d, lượt %s", got.PendingReason, got.CODAmount, last.Status)
	}
}

// Webhook: giao dịch vào đúng tài khoản của khóa tuyến, chạy lại không ghi thêm. Khóa tuyến lạ, thân hỏng: lỗi vĩnh viễn.
func TestIngest_FromWebhook(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, at := e.waiting()
	i := slices.IndexFunc(e.mod.InboundHandlers(), func(h webhooks.InboundHandler) bool { return h.Source() == cash.ProviderSePay })
	if i < 0 {
		t.Fatal("không có handler vào của sepay")
	}
	h := e.mod.InboundHandlers()[i]
	send := func(route string) error {
		data, err := json.Marshal(cash.BankTxnEvent{RouteKey: logging.Secret(route), Txn: e.transfer("1", at.TransferCode, 630000)})
		if err != nil {
			t.Fatal(err)
		}
		return e.app(func(tx pgx.Tx) error {
			return h.Handle(t.Context(), webhooks.Inbound{Type: cash.BankTxnEventType, TenantID: e.tenant, Data: data}, tx)
		})
	}
	for range 2 {
		if err := send(e.routeKey()); err != nil {
			t.Fatal(err)
		}
	}
	if e.paymentsTotal(o.ID) != 630000 || e.count("SELECT count(*) FROM cash.bank_transactions WHERE source = 'webhook'") != 1 {
		t.Errorf("tổng phiếu %d", e.paymentsTotal(o.ID))
	}
	if err := send("KhongCoTuyenNayKhongCoTuyenNay12"); !errors.Is(err, queue.ErrPermanent) {
		t.Errorf("khóa tuyến lạ: %v", err)
	}
	err := e.app(func(tx pgx.Tx) error {
		return h.Handle(t.Context(), webhooks.Inbound{Type: cash.BankTxnEventType, TenantID: e.tenant, Data: []byte(`{"x`)}, tx)
	})
	if !errors.Is(err, queue.ErrPermanent) {
		t.Errorf("thân hỏng: %v", err)
	}
}

func (e *attemptEnv) routeKey() (k string) {
	e.t.Helper()
	e.must(func(ctx context.Context, tx pgx.Tx) error {
		return tx.QueryRow(ctx, "SELECT route_key FROM cash.payment_provider_accounts").Scan(&k)
	})
	return k
}

// Shop khác không thấy giao dịch, không ghi được vào tài khoản của shop này; mã chuyển khoản của shop này nằm trong giao dịch của
// shop khác thì không khớp đơn nào.
func TestBankTxn_OtherTenant(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, at := e.waiting()
	b := e.staff.Tenant(t, "B")
	asB := func(fn func(tx pgx.Tx) error) error { return tenancy.WithTenant(t.Context(), e.staff.App, b, fn) }
	err := asB(func(tx pgx.Tx) error {
		_, err := e.svc.Ingest(t.Context(), tx, b, at.AccountID, e.transfer("1", at.TransferCode, 630000), cash.TxnWebhook)
		return err //nolint:wrapcheck // test
	})
	if !errors.Is(err, cash.ErrProviderAccountNotFound) {
		t.Errorf("shop khác ghi vào tài khoản này: %v", err)
	}
	if err := asB(func(tx pgx.Tx) error {
		acc, err := e.svc.CreateProviderAccount(t.Context(), tx, b, payInput())
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		v, err := e.svc.Ingest(t.Context(), tx, b, acc.ID, e.transfer("1", at.TransferCode, 630000), cash.TxnWebhook)
		if err == nil && v.ReviewReason != cash.ReviewUnmatched {
			t.Errorf("mã của shop khác mà khớp: %+v", v)
		}
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	if e.paymentsTotal(o.ID) != 0 || e.count("SELECT count(*) FROM cash.bank_transactions") != 0 {
		t.Error("giao dịch của shop khác lọt sang shop này")
	}
	e.mustIngest(at.AccountID, e.transfer("1", at.TransferCode, 630000)) // cùng mã giao dịch, khác tài khoản: không trùng
}

// Kiểm webhook theo khóa tuyến: đúng tài khoản mới nhận được khóa của nó; đúng chữ ký thì ghi lúc nhận mà không đổi version;
// tuyến lạ, chưa có khóa → không đúng; thiếu khóa mã hóa → lỗi. Tài khoản tạm dừng vẫn nhận.
func TestVerifyProviderWebhook(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	route := e.routeKey()
	verify := func(s *cash.Service, route string, answer bool) (bool, logging.Secret, error) {
		var seen logging.Secret
		ok, err := s.VerifyProviderWebhook(t.Context(), cash.ProviderSePay, route, func(k logging.Secret) bool { seen = k; return answer })
		return ok, seen, err
	}
	seenAt := func() int64 {
		return e.count("SELECT count(*) FROM cash.payment_provider_accounts WHERE last_webhook_at = $1 AND version = 2", e.now)
	}
	if ok, key, err := verify(e.svc, route, false); ok || err != nil || key != payWebhookKey || seenAt() != 0 {
		t.Errorf("chữ ký sai: %v %v", ok, err)
	}
	if ok, _, err := verify(e.svc, route, true); !ok || err != nil || seenAt() != 1 {
		t.Errorf("chữ ký đúng: %v %v", ok, err)
	}
	if ok, key, err := verify(e.svc, "KhongCoTuyenNayKhongCoTuyenNay12", true); ok || err != nil || key != "" {
		t.Errorf("tuyến lạ: %v %v", ok, err)
	}
	if ok, _, err := verify(cash.New(cash.Deps{DB: e.staff.App}).Service, route, true); ok || !errors.Is(err, cash.ErrKeysMissing) {
		t.Errorf("thiếu khóa mã hóa: %v %v", ok, err)
	}
	e.staff.ExecSQL(t, e.tenant, "UPDATE cash.payment_provider_accounts SET status = 'paused'")
	if ok, _, err := verify(e.svc, route, true); !ok || err != nil {
		t.Errorf("tài khoản tạm dừng: %v %v", ok, err)
	}
	e.staff.ExecSQL(t, e.tenant, "UPDATE cash.payment_provider_accounts SET webhook_key_enc = NULL, webhook_key_kid = NULL")
	if ok, _, err := verify(e.svc, route, true); ok || err != nil {
		t.Errorf("chưa có khóa: %v %v", ok, err)
	}
}

// Form đơn cũ lưu lại không xóa được tiền ngân hàng đã báo; phần nhân viên tự ghi thì sửa được. Tiền đã hoàn không giữ nữa.
func TestSetPrepaid_KeepsBankReceipts(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, at := e.waiting()
	e.mustIngest(at.AccountID, e.transfer("1", at.TransferCode, 400000))
	e.mustSetPrepaid(o.ID, 0, 500000)
	for _, bank := range []int64{0, 399999} {
		if _, err := e.setPrepaid(o.ID, 0, bank); !errors.Is(err, cash.ErrPrepaidBelowBankReceipts) {
			t.Errorf("đặt chuyển khoản %d: %v", bank, err)
		}
	}
	if e.paymentsTotal(o.ID) != 500000 {
		t.Errorf("tổng phiếu %d sau khi bị từ chối", e.paymentsTotal(o.ID))
	}
	e.mustSetPrepaid(o.ID, 100000, 400000)
	if e.count("SELECT count(*) FROM cash.payments WHERE order_id = $1 AND actor_type = 'system' AND amount = 400000", o.ID) != 1 {
		t.Error("phiếu hệ thống ghi bị đụng tới")
	}

	o, at = e.waiting()
	v := e.mustIngest(at.AccountID, e.transfer("2", at.TransferCode, 700000))
	e.moneyIn(v)
	if _, err := e.pay(e.obligations(o.ID)[0].ID, 70000); err != nil {
		t.Fatal(err)
	}
	e.mustSetPrepaid(o.ID, 0, 630000) // số đang còn sau khi hoàn phần thừa
	if _, err := e.setPrepaid(o.ID, 0, 629999); !errors.Is(err, cash.ErrPrepaidBelowBankReceipts) {
		t.Errorf("bớt tiền ngân hàng đã báo: %v", err)
	}
}

// Link hết hạn mà đơn còn nhận tiền: đủ tiền thì lượt thành đã trả.
func TestIngest_ExpiredLinkStillCounts(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o := e.newOrder()
	at := e.mustLink(o.ID).Attempt
	e.now = e.now.Add(time.Hour)
	if n := e.expire(); n != 1 {
		t.Fatalf("đóng %d lượt", n)
	}
	e.wantTxn(e.mustIngest(at.AccountID, e.transfer("1", at.TransferCode, 630000)), o, cash.TxnMatched, "")
	if e.get(o.ID).CODAmount != 0 || e.status(at.TransferCode) != cash.AttemptPaid {
		t.Errorf("thu hộ %d, lượt %s", e.get(o.ID).CODAmount, e.status(at.TransferCode))
	}
}
