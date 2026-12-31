package cash_test

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/commands"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/fieldcrypt"
	"elimaz.com.vn/crm/internal/platform/metrics"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/realtime/realtimetest"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// attemptEnv là payEnv có tài khoản nhận tiền dùng được, hai công tắc bật (hạn 30 phút) và đồng hồ now của module.
type attemptEnv struct {
	*payEnv
	mod *cash.Module
	bus *realtimetest.RecordingBus
	now time.Time
	// bank là nhà cung cấp giả (TT-6): tự hỏi lại, hỏi trước khi hủy đơn quá hạn, kiểm kết nối.
	bank    *fakeBank
	metrics *metrics.Registry
	alerts  *stubAlerter
	// audits nhận dòng audit của việc hệ thống tự làm (tự đóng dòng chuyển thiếu).
	audits *auditSink
}

func newAttemptEnv(t *testing.T) *attemptEnv {
	t.Helper()
	e := &attemptEnv{
		payEnv: &payEnv{codEnv: newCODEnv(t)}, bus: &realtimetest.RecordingBus{}, now: time.Now().UTC().Truncate(time.Second),
		bank: &fakeBank{seen: true}, metrics: metrics.NewRegistry(), alerts: &stubAlerter{}, audits: &auditSink{},
	}
	keys, err := fieldcrypt.ParseKeyring("k1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=")
	if err != nil {
		t.Fatal(err)
	}
	reg := events.NewRegistry()
	e.mod = cash.New(cash.Deps{
		DB: e.staff.App, Queue: queue.NewQueue(), Events: reg, Bus: e.bus, Keys: keys, Now: func() time.Time { return e.now },
		Providers: map[string]cash.Provider{cash.ProviderSePay: e.bank}, Metrics: e.metrics, Alerter: e.alerts,
		Audit: e.audits.record,
	})
	e.svc = e.mod.Service
	for _, c := range e.mod.Consumers() {
		if c.Name() == cash.RefundsConsumerName {
			e.refunds = c
		}
	}
	e.w = order.Writer{Events: reg, Queue: queue.NewQueue(), Realtime: e.bus}
	e.must(func(ctx context.Context, tx pgx.Tx) error { return e.addAccount(ctx, tx, e.tenant) })
	e.settings(cash.PaySettings{WebCheckoutEnabled: true, OrderLinkEnabled: true, ExpiresMinutes: 30})
	return e
}

// addAccount thêm tài khoản nhận tiền đủ hai khóa cho tenant trong tx.
func (e *attemptEnv) addAccount(ctx context.Context, tx pgx.Tx, tenant uuid.UUID) error {
	acc, err := e.svc.CreateProviderAccount(ctx, tx, tenant, payInput())
	if err != nil {
		return err //nolint:wrapcheck // test
	}
	_, err = e.svc.PutProviderKeys(ctx, tx, acc.ID, acc.Version, cash.ProviderKeys{API: payAPIKey, Webhook: payWebhookKey})
	return err //nolint:wrapcheck // test
}

func (e *attemptEnv) must(fn func(ctx context.Context, tx pgx.Tx) error) {
	e.t.Helper()
	if err := e.app(func(tx pgx.Tx) error { return fn(e.t.Context(), tx) }); err != nil {
		e.t.Fatal(err)
	}
}

func (e *attemptEnv) settings(s cash.PaySettings) {
	e.t.Helper()
	e.must(func(ctx context.Context, tx pgx.Tx) error {
		_, v, err := cash.GetPaySettings(ctx, tx)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err = cash.PutPaySettings(ctx, tx, v, s, uuid.Nil)
		return err //nolint:wrapcheck // test
	})
}

// newOrder là D2 (630.000đ, giữ 2 cái) đưa về new.
func (e *attemptEnv) newOrder() order.Order {
	e.t.Helper()
	o := e.orderD2()
	e.staff.Exec(e.t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(e.t.Context(), `UPDATE ord.orders SET status = 'new', confirmed_at = NULL, confirmed_by = NULL WHERE id = $1`, o.ID)
		return err //nolint:wrapcheck // test
	})
	return e.get(o.ID)
}

func (e *attemptEnv) get(id uuid.UUID) (o order.Order) {
	e.t.Helper()
	e.must(func(ctx context.Context, tx pgx.Tx) (err error) {
		o, err = order.Get(ctx, tx, e.seller, id)
		return err //nolint:wrapcheck // test
	})
	return o
}

func (e *attemptEnv) open(id uuid.UUID, origin string) (v cash.AttemptView, err error) {
	err = e.app(func(tx pgx.Tx) (err error) {
		v, err = e.svc.OpenAttempt(e.t.Context(), tx, e.tenant, cash.OpenAttemptInput{OrderID: id, Origin: origin}, cash.Actor{Type: cash.ActorSystem})
		return err //nolint:wrapcheck // test
	})
	return v, err
}

func (e *attemptEnv) mustOpen(id uuid.UUID, origin string) cash.AttemptView {
	e.t.Helper()
	v, err := e.open(id, origin)
	if err != nil {
		e.t.Fatalf("mở lượt thanh toán: %v", err)
	}
	return v
}

// orderAttempt là một đơn cùng lượt thanh toán của nó.
type orderAttempt struct {
	o order.Order
	v cash.AttemptView
}

// waiting là đơn new chờ khách chuyển khoản với một lượt web_checkout.
func (e *attemptEnv) waiting() (order.Order, cash.AttemptView) {
	e.t.Helper()
	o := e.newOrder()
	e.must(func(ctx context.Context, tx pgx.Tx) (err error) {
		o, err = e.w.SetPending(ctx, tx, e.seller, o.ID, o.Version, order.PendingAwaitingPayment, e.orderActor(), e.now)
		return err //nolint:wrapcheck // test
	})
	return o, e.mustOpen(o.ID, cash.AttemptWebCheckout)
}

func (e *attemptEnv) latest(id uuid.UUID) *cash.AttemptView {
	e.t.Helper()
	var v *cash.AttemptView
	e.must(func(ctx context.Context, tx pgx.Tx) (err error) {
		v, err = e.svc.LatestAttempt(ctx, tx, id)
		return err //nolint:wrapcheck // test
	})
	return v
}

// status là tình trạng lượt mang mã chuyển khoản code.
func (e *attemptEnv) status(code string) (s string) {
	e.t.Helper()
	e.must(func(ctx context.Context, tx pgx.Tx) error {
		return tx.QueryRow(ctx, "SELECT status FROM cash.payment_attempts WHERE transfer_code = $1", code).Scan(&s)
	})
	return s
}

func (e *attemptEnv) held(o order.Order) int64 {
	e.t.Helper()
	return e.count("SELECT held FROM inventory.stock_balances WHERE variant_id = $1", o.Items[0].VariantID)
}

// shipping sửa phí ship của đơn như lệnh sửa đơn: Edit rồi SyncAttempt trong cùng giao dịch.
func (e *attemptEnv) shipping(o order.Order, fee int64) order.Order {
	e.t.Helper()
	e.must(func(ctx context.Context, tx pgx.Tx) error {
		res, err := e.w.Edit(ctx, tx, e.seller, o.ID, order.EditInput{Version: o.Version, ShippingFee: &fee}, e.orderActor(), e.now)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		return e.svc.SyncAttempt(ctx, tx, e.tenant, o.ID, res.RemainingBefore, e.actor())
	})
	return e.get(o.ID)
}

func (e *attemptEnv) expire() int {
	e.t.Helper()
	n, err := e.svc.ExpireAttempts(e.t.Context(), e.tenant)
	if err != nil {
		e.t.Fatalf("hết hạn lượt thanh toán: %v", err)
	}
	return n
}

func (e *attemptEnv) signals(id uuid.UUID) int {
	n := 0
	for _, s := range e.bus.Signals() {
		if s.Entity.ID == id.String() {
			n++
		}
	}
	return n
}

// Số tiền là tổng đơn trừ tiền đã trả, đọc từ đơn; chuỗi QR mang đúng số đó, đúng mã, đúng tài khoản nhận.
func TestOpenAttempt_AmountFromOrder(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o := e.newOrder()
	e.mustRecord(o.ID, cash.MethodDeposit, 200000)
	before := e.signals(o.ID)
	v := e.mustOpen(o.ID, cash.AttemptWebCheckout)
	if v.Amount != 430000 || v.OrderID != o.ID || v.Status != cash.AttemptPending || v.Origin != cash.AttemptWebCheckout ||
		!v.ExpiresAt.Equal(e.now.Add(30*time.Minute)) || v.PaidAt != nil {
		t.Errorf("lượt: %+v", v)
	}
	if code, ok := cash.ExtractTransferCode(v.TransferCode); !ok || code != v.TransferCode {
		t.Errorf("mã chuyển khoản %q sai dạng", v.TransferCode)
	}
	want, err := cash.BuildVietQR("970422", payAccountNo, 430000, v.TransferCode)
	if err != nil || string(v.QRPayload) != want || v.BankName != "MB" || v.BankBin != "970422" ||
		string(v.AccountNumber) != payAccountNo || v.AccountName != "HKD ELIMAZ" {
		t.Errorf("QR %q, tài khoản %s %s; mong %q (%v)", string(v.QRPayload), v.BankName, v.AccountName, want, err)
	}
	if e.signals(o.ID) != before+1 {
		t.Error("mở lượt không báo màn hình")
	}
}

// Lượt còn hạn thì trả lại đúng lượt đó; quá hạn thì đóng, mở lượt mới mã khác.
func TestOpenAttempt_ReusesPending(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o := e.newOrder()
	first := e.mustOpen(o.ID, cash.AttemptOrderLink)
	e.now = e.now.Add(29 * time.Minute)
	if again := e.mustOpen(o.ID, cash.AttemptOrderLink); again.ID != first.ID || again.TransferCode != first.TransferCode {
		t.Fatalf("lượt còn hạn mà mở lượt khác: %s, %s", first.ID, again.ID)
	}
	e.now = e.now.Add(time.Minute)
	next := e.mustOpen(o.ID, cash.AttemptOrderLink)
	if next.ID == first.ID || next.TransferCode == first.TransferCode || !next.ExpiresAt.Equal(e.now.Add(30*time.Minute)) {
		t.Fatalf("lượt quá hạn: %+v", next)
	}
	if s := e.status(first.TransferCode); s != cash.AttemptExpired {
		t.Errorf("lượt cũ %s", s)
	}
	if got := e.latest(o.ID); got == nil || got.ID != next.ID {
		t.Errorf("lượt mới nhất: %+v", got)
	}
}

// Công tắc tắt, tài khoản tạm dừng, đơn hết tiền phải thu, đơn đã hủy đều không mở được lượt.
func TestOpenAttempt_Refused(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o := e.newOrder()
	e.settings(cash.PaySettings{OrderLinkEnabled: true, ExpiresMinutes: 30})
	if _, err := e.open(o.ID, cash.AttemptWebCheckout); !errors.Is(err, cash.ErrPaymentMethodUnavailable) {
		t.Errorf("tắt công tắc web: %v", err)
	}
	e.settings(cash.PaySettings{WebCheckoutEnabled: true, ExpiresMinutes: 30})
	if _, err := e.open(o.ID, cash.AttemptOrderLink); !errors.Is(err, cash.ErrPaymentMethodUnavailable) {
		t.Errorf("tắt công tắc link: %v", err)
	}
	if _, err := e.open(o.ID, "khac"); !errors.Is(err, cash.ErrInvalidInput) {
		t.Errorf("nguồn lạ: %v", err)
	}
	if _, err := e.open(uuid.New(), cash.AttemptWebCheckout); !errors.Is(err, cash.ErrOrderNotFound) {
		t.Errorf("đơn không có: %v", err)
	}
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), "UPDATE cash.payment_provider_accounts SET status = 'paused'")
		return err //nolint:wrapcheck // test
	})
	if _, err := e.open(o.ID, cash.AttemptWebCheckout); !errors.Is(err, cash.ErrPaymentMethodUnavailable) {
		t.Errorf("tài khoản tạm dừng: %v", err)
	}
	e.mustRecord(o.ID, cash.MethodCash, 630000)
	if _, err := e.open(o.ID, cash.AttemptWebCheckout); !errors.Is(err, cash.ErrPaymentNotAllowed) {
		t.Errorf("hết tiền phải thu: %v", err)
	}
	if n := e.count("SELECT count(*) FROM cash.payment_attempts"); n != 0 {
		t.Errorf("bị từ chối mà vẫn có %d lượt", n)
	}
}

// Database chặn hai lượt chờ cùng lúc của một đơn.
func TestAttempts_OnePendingPerOrder(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o := e.newOrder()
	e.mustOpen(o.ID, cash.AttemptWebCheckout)
	err := e.execApp(`INSERT INTO cash.payment_attempts (tenant_id, order_id, account_id, origin, amount, transfer_code, status, expires_at, created_at)
		SELECT tenant_id, order_id, account_id, origin, amount, 'ELZ22222222', status, expires_at, created_at FROM cash.payment_attempts`)
	if pgCode(err) != "23505" {
		t.Errorf("chèn lượt chờ thứ hai: %v", err)
	}
}

// Sửa đơn làm đổi số còn phải thu: lượt cũ hủy, lượt mới số mới, mã mới, giữ hạn cũ, đơn vẫn chờ. Sửa không đổi tiền thì
// giữ nguyên lượt. Thu đủ bằng tay thì không còn lượt chờ, đơn hết chờ chuyển khoản.
func TestAttempt_ReissueOnTotalChange_KeepsExpiry(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, first := e.waiting()
	e.now = e.now.Add(10 * time.Minute)
	o = e.shipping(o, 30000)
	if got := e.latest(o.ID); got.ID != first.ID {
		t.Fatal("không đổi tiền mà cấp mã mới")
	}
	o = e.shipping(o, 50000)
	next := e.latest(o.ID)
	if next.ID == first.ID || next.TransferCode == first.TransferCode || next.Amount != 650000 ||
		next.Status != cash.AttemptPending || !next.ExpiresAt.Equal(first.ExpiresAt) || next.AccountID != first.AccountID {
		t.Fatalf("lượt cấp lại: %+v (cũ %+v)", next, first)
	}
	if o.PendingReason != order.PendingAwaitingPayment || e.status(first.TransferCode) != cash.AttemptCancelled {
		t.Errorf("đơn chờ %q, lượt cũ %s", o.PendingReason, e.status(first.TransferCode))
	}
	e.mustRecord(o.ID, cash.MethodCash, 150000)
	part := e.latest(o.ID)
	if part.Amount != 500000 || part.Status != cash.AttemptPending || !part.ExpiresAt.Equal(first.ExpiresAt) {
		t.Errorf("sau khi thu một phần: %+v", part)
	}
	e.mustRecord(o.ID, cash.MethodCash, 500000)
	if o = e.get(o.ID); o.PendingReason != "" || o.Status != order.StatusNew || o.CODAmount != 0 {
		t.Errorf("thu đủ: đơn %s chờ %q, còn thu %d", o.Status, o.PendingReason, o.CODAmount)
	}
	if last := e.latest(o.ID); last.ID != part.ID || last.Status != cash.AttemptCancelled {
		t.Errorf("thu đủ mà lượt còn %s", last.Status)
	}
}

// Đơn nhân viên lên (order_link) đổi tổng: lượt hủy, không tự cấp lượt mới, đơn không bị đụng.
func TestAttempt_OrderLinkCancelledOnTotalChange(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o := e.newOrder()
	v := e.mustOpen(o.ID, cash.AttemptOrderLink)
	e.shipping(o, 0)
	if got := e.latest(o.ID); got.ID != v.ID || got.Status != cash.AttemptCancelled {
		t.Errorf("lượt: %+v", got)
	}
}

// Mã cũ sau khi cấp lại tra ra lượt đã hủy, không phải lượt đang chờ: điều kiện để TT-5 đưa tiền theo mã cũ vào Cần xử lý
// (bảng giao dịch ngân hàng chưa có ở TT-4).
func TestAttempt_OldCodeAfterReissue_GoesToReview(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, first := e.waiting()
	e.shipping(o, 0)
	next := e.latest(o.ID)
	code, ok := cash.ExtractTransferCode("MBVCB " + first.TransferCode + " CT DEN")
	if !ok || code == next.TransferCode || e.status(code) != cash.AttemptCancelled || e.status(next.TransferCode) != cash.AttemptPending {
		t.Errorf("mã cũ %s: %s; mã mới %s: %s", code, e.status(code), next.TransferCode, e.status(next.TransferCode))
	}
	v := e.mustIngest(first.AccountID, e.transfer("1", first.TransferCode, 630000))
	if v.State != cash.TxnReview || v.AttemptID == nil || *v.AttemptID != first.ID || e.paymentsTotal(o.ID) != 630000 {
		t.Errorf("tiền theo mã cũ: %s/%s, đã ghi %d", v.State, v.ReviewReason, e.paymentsTotal(o.ID))
	}
}

// Quá hạn: lượt expired, đơn web hủy vì quá hạn thanh toán (không kiểu hủy, hệ thống hủy), hàng giữ được nhả. Đơn chuyển
// thiếu cũng hủy, tiền đã nhận thành khoản phải hoàn. Chưa tới hạn thì không đụng.
func TestExpire_WebOrderCancelled_StockReleased(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, v := e.waiting()
	partial, pv := e.waiting()
	e.now = e.now.Add(5 * time.Minute)
	later, lv := e.waiting()
	e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error { // tiền hệ thống ghi khi khách chuyển thiếu (TT-5)
		if _, err := tx.Exec(t.Context(), `INSERT INTO cash.payments (tenant_id, order_id, method, amount, received_at, actor_type)
			VALUES ($1, $2, 'bank_transfer', 100000, now(), 'system')`, e.tenant, partial.ID); err != nil {
			return err //nolint:wrapcheck // test
		}
		return e.w.ApplyPaymentTotals(t.Context(), tx, e.seller, partial.ID, 100000, e.orderActor(), e.now)
	})
	if n := e.expire(); n != 0 {
		t.Fatalf("chưa tới hạn mà đóng %d lượt", n)
	}
	e.now = e.now.Add(25 * time.Minute)
	if n := e.expire(); n != 2 {
		t.Fatalf("đóng %d lượt, muốn 2", n)
	}
	for _, c := range []orderAttempt{{o, v}, {partial, pv}} {
		got := e.get(c.o.ID)
		if got.Status != order.StatusCancelled || got.CancelReason == nil || *got.CancelReason != order.CancelPaymentTimeout ||
			e.status(c.v.TransferCode) != cash.AttemptExpired || e.held(c.o) != 0 {
			t.Errorf("đơn %s %v, lượt %s, còn giữ %d", got.Status, got.CancelReason, e.status(c.v.TransferCode), e.held(c.o))
		}
	}
	if n := e.count(`SELECT count(*) FROM ord.orders_v o JOIN ord.order_status_history h ON h.order_id = o.id
		WHERE h.to_status = 'cancelled' AND h.actor_type = 'system' AND h.reason = 'payment_timeout'`); n != 2 {
		t.Errorf("%d dòng lịch sử hệ thống hủy, muốn 2", n)
	}
	if e.get(later.ID).Status != order.StatusNew || e.status(lv.TransferCode) != cash.AttemptPending || e.held(later) != 2 {
		t.Error("đơn chưa tới hạn bị đụng")
	}
	e.mustDeliver(e.orderEvent(partial.ID, "order.cancelled"))
	if n := e.count(`SELECT coalesce(sum(amount), 0)::bigint FROM cash.refund_obligations WHERE order_id = $1`, partial.ID); n != 100000 {
		t.Errorf("khoản phải hoàn %d, muốn 100000", n)
	}
}

// Lượt của link trên đơn: chỉ lượt hết hạn, đơn và hàng giữ nguyên. Đơn web không còn chờ chuyển khoản cũng vậy.
func TestExpire_OrderLinkKeepsOrder(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o := e.newOrder()
	v := e.mustOpen(o.ID, cash.AttemptOrderLink)
	web := e.newOrder()
	wv := e.mustOpen(web.ID, cash.AttemptWebCheckout)
	before := e.signals(o.ID)
	e.now = e.now.Add(time.Hour)
	if n := e.expire(); n != 2 {
		t.Fatalf("đóng %d lượt, muốn 2", n)
	}
	for _, c := range []orderAttempt{{o, v}, {web, wv}} {
		got := e.get(c.o.ID)
		if got.Status != order.StatusNew || got.Version != c.o.Version || e.held(c.o) != 2 || e.status(c.v.TransferCode) != cash.AttemptExpired {
			t.Errorf("đơn %s version %d, giữ %d, lượt %s", got.Status, got.Version, e.held(c.o), e.status(c.v.TransferCode))
		}
	}
	if e.signals(o.ID) != before+1 {
		t.Error("lượt hết hạn không báo màn hình")
	}
}

// Chạy lại không làm gì thêm; đơn đang bị khóa thì để kỳ sau. Chạy qua đúng lệnh của lịch.
func TestExpire_Rerun(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, v := e.waiting()
	e.now = e.now.Add(time.Hour)
	var cmd commands.Handler
	for _, h := range e.mod.CommandHandlers() {
		if h.Kind().Name == cash.ExpireAttemptsSchedule {
			cmd = h
		}
	}
	scheduled := false
	for _, s := range e.mod.Schedules() {
		scheduled = scheduled || s.Name == cash.ExpireAttemptsSchedule && s.PerTenant && s.Every == 30*time.Second
	}
	if cmd == nil || !scheduled {
		t.Fatal("module chưa có lịch, lệnh hết hạn lượt thanh toán")
	}
	run := func() (out struct{ Expired int }) {
		res, err := cmd.Execute(t.Context(), queue.Job{ID: uuid.New(), TenantID: &e.tenant, Payload: []byte(`{}`)})
		if err != nil || res.Status != commands.StatusDone || json.Unmarshal(res.Result, &out) != nil {
			t.Fatalf("chạy lệnh: %+v %v", res, err)
		}
		return out
	}
	e.must(func(ctx context.Context, tx pgx.Tx) error {
		if _, err := order.LockSnapshot(ctx, tx, e.seller, o.ID); err != nil {
			return err //nolint:wrapcheck // test
		}
		if n := run().Expired; n != 0 {
			t.Errorf("đơn đang khóa mà vẫn đóng %d lượt", n)
		}
		return nil
	})
	if n := run().Expired; n != 1 || e.status(v.TransferCode) != cash.AttemptExpired {
		t.Fatalf("đóng %d lượt, lượt %s", n, e.status(v.TransferCode))
	}
	version := e.get(o.ID).Version
	if n := run().Expired; n != 0 || e.get(o.ID).Version != version {
		t.Errorf("chạy lại đóng thêm %d lượt, version %d → %d", n, version, e.get(o.ID).Version)
	}
}

// Đơn bị hủy trước hạn (khách hay nhân viên): lượt đang chờ đóng theo, tới hạn không làm gì nữa.
func TestAttempt_ClosedWhenOrderCancelled(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, v := e.waiting()
	e.must(func(ctx context.Context, tx pgx.Tx) error {
		_, err := e.w.Cancel(ctx, tx, e.seller, o.ID, o.Version, order.CancelKindCustomer, order.CancelOther, "", e.orderActor(), e.now)
		return err //nolint:wrapcheck // test
	})
	ev := e.orderEvent(o.ID, "order.cancelled")
	e.mustDeliver(ev)
	e.mustDeliver(ev)
	if s := e.status(v.TransferCode); s != cash.AttemptCancelled {
		t.Errorf("lượt của đơn đã hủy: %s", s)
	}
	e.now = e.now.Add(time.Hour)
	if n := e.expire(); n != 0 {
		t.Errorf("đóng thêm %d lượt", n)
	}
}

// Shop khác không thấy lượt, không mở được lượt cho đơn của shop này, lịch của nó không đụng tới.
func TestAttempts_OtherTenant(t *testing.T) {
	t.Parallel()
	e := newAttemptEnv(t)
	o, v := e.waiting()
	b := e.staff.Tenant(t, "B")
	err := tenancy.WithTenant(t.Context(), e.staff.App, b, func(tx pgx.Tx) error {
		got, err := e.svc.LatestAttempt(t.Context(), tx, o.ID)
		if err != nil || got != nil {
			t.Errorf("shop khác đọc lượt: %+v %v", got, err)
		}
		at, err := e.svc.PaymentDeadlines(t.Context(), tx, []uuid.UUID{o.ID})
		if err != nil || len(at) != 0 {
			t.Errorf("shop khác đọc hạn: %v %v", at, err)
		}
		_, err = e.svc.OpenAttempt(t.Context(), tx, b, cash.OpenAttemptInput{OrderID: o.ID, Origin: cash.AttemptWebCheckout}, cash.Actor{Type: cash.ActorSystem})
		return err //nolint:wrapcheck // test
	})
	if !errors.Is(err, cash.ErrOrderNotFound) {
		t.Errorf("shop khác mở lượt: %v", err)
	}
	e.now = e.now.Add(time.Hour)
	if n, err := e.svc.ExpireAttempts(t.Context(), b); err != nil || n != 0 {
		t.Errorf("lịch của shop khác đóng %d lượt, %v", n, err)
	}
	if e.status(v.TransferCode) != cash.AttemptPending {
		t.Error("lượt bị shop khác đụng")
	}
	e.must(func(ctx context.Context, tx pgx.Tx) error {
		at, err := e.svc.PaymentDeadlines(ctx, tx, []uuid.UUID{o.ID, uuid.New()})
		if got, ok := at[o.ID]; !ok || !got.Equal(v.ExpiresAt) || len(at) != 1 {
			t.Errorf("hạn của đơn: %v", at)
		}
		return err //nolint:wrapcheck // test
	})
}
