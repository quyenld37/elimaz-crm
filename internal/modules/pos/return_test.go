package pos_test

import (
	"errors"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/inventory/invtest"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/modules/pos"
	"elimaz.com.vn/crm/internal/modules/reporting"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// returnedAt là lúc trả hàng trong test: một giờ sau khi bán.
var returnedAt = soldAt.Add(time.Hour) //nolint:gochecknoglobals // giá trị chỉ đọc

// back là phiếu trả qty cái ở dòng đầu của hóa đơn s, trả khách refund bằng tiền mặt, không phí.
func back(s pos.Sale, qty int32, refund int64) pos.ReturnInput {
	return pos.ReturnInput{
		SaleID: s.Order.ID, Lines: []pos.ReturnLine{{SaleLineID: s.Order.Items[0].ID, Qty: qty}}, RefundAmount: refund, Method: cash.MethodCash,
	}
}

func (e *sellEnv) returnAs(u identity.AuthUser, in pos.ReturnInput, now time.Time) (r pos.Return, err error) {
	err = e.as(u, func(tx pgx.Tx) (err error) {
		r, err = e.till.Return(e.t.Context(), tx, u, in, now)
		return err //nolint:wrapcheck // test
	})
	return r, err
}

func (e *sellEnv) giveBack(in pos.ReturnInput) (pos.Return, error) {
	return e.returnAs(e.u, in, returnedAt)
}

func (e *sellEnv) mustReturn(in pos.ReturnInput) pos.Return {
	e.t.Helper()
	r, err := e.giveBack(in)
	if err != nil {
		e.t.Fatalf("trả hàng: %v", err)
	}
	return r
}

// thirds bán ba cái một triệu (giá 400.000, giảm cả hóa đơn 200.000): tiền một cái lẻ đồng.
func (e *sellEnv) thirds() (pos.Sale, uuid.UUID) {
	e.t.Helper()
	v := e.variant(400_000, 5)
	in := bill(v, 3, 400_000)
	in.OrderDiscount, in.GrandTotal, in.Payment = 200_000, 1_000_000, pos.Payment{Cash: 1_000_000, Tendered: 1_000_000}
	return e.mustSell(in), v
}

// pair bán hai cái 409.000 trả tiền mặt, tổng 818.000.
func (e *sellEnv) pair() (pos.Sale, uuid.UUID) {
	e.t.Helper()
	v := e.variant(409_000, 5)
	return e.mustSell(bill(v, 2, 409_000)), v
}

// nothingReturned: lần trả bị từ chối không để lại phiếu, đơn trả, khoản hoàn hay tiền chi.
func (e *sellEnv) nothingReturned(name string) {
	e.t.Helper()
	for _, q := range []string{
		"SELECT count(*) FROM ord.returns", "SELECT count(*) FROM pos.returns", "SELECT count(*) FROM cash.refund_obligations",
		"SELECT count(*) FROM ord.orders WHERE order_type = 'customer_return'", "SELECT count(*) FROM cash.payments WHERE amount < 0",
	} {
		if n := e.count(q); n != 0 {
			e.t.Errorf("%s: %s = %d, muốn 0", name, q, n)
		}
	}
}

// Trả từng cái của dòng ba cái một triệu: 333.333, 333.333 rồi 333.334, cộng lại đúng tiền khách đã trả. Mỗi phiếu: đã nhập kho,
// gắn ca, khoản hoàn mở và đóng ngay, một phiếu chi. Phí trả hàng trừ vào tiền trả khách.
func TestPosReturn_Partial(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	s, _ := e.thirds()
	for i, want := range []int64{333_333, 333_333, 333_334} {
		in := back(s, 1, want)
		in.Note = " Rộng quá "
		r := e.mustReturn(in)
		if r.RefundAmount != want || r.ShiftID != e.shift.ID || r.Code == "" || r.SaleID != s.Order.ID {
			t.Errorf("lần %d: %+v, muốn trả %d", i+1, r, want)
		}
		if n := e.count(`SELECT count(*) FROM pos.returns p JOIN ord.returns r ON r.id = p.return_id
			WHERE p.return_id = $1 AND p.shift_id = $2 AND p.cashier_id = $3 AND p.returned_at = $4 AND p.method = 'cash' AND p.refund_amount = $5
			AND p.credit_used_by IS NULL AND r.kind = 'customer_return' AND r.status = 'restocked' AND r.refund_amount = $5 AND r.reason = 'Rộng quá'`,
			r.ID, e.shift.ID, e.u.UserID, returnedAt, want); n != 1 {
			t.Errorf("lần %d: dòng phiếu trả sai", i+1)
		}
		if n := e.count(`SELECT count(*) FROM cash.refund_obligations o JOIN cash.payments p ON p.refund_obligation_id = o.id
			WHERE o.return_id = $1 AND o.source = 'customer_return' AND o.status = 'paid' AND o.amount = $2 AND p.amount = -$2::bigint AND p.method = 'refund'`,
			r.ID, want); n != 1 {
			t.Errorf("lần %d: khoản hoàn chưa chi đủ một lần", i+1)
		}
	}
	two, _ := e.pair()
	in := back(two, 1, 389_000)
	in.Fee, in.Method = 20_000, cash.MethodBankTransfer
	r := e.mustReturn(in)
	if n := e.count(`SELECT count(*) FROM ord.returns r JOIN pos.returns p ON p.return_id = r.id WHERE r.id = $1 AND r.return_fee = 20000
		AND r.refund_amount = 389000 AND p.method = 'bank_transfer'`, r.ID); n != 1 {
		t.Error("phiếu có phí trả hàng sai")
	}
	if n := e.count(`SELECT count(*) FROM ord.orders WHERE status = 'delivered' AND id = ANY ($1)`, []uuid.UUID{s.Order.ID, two.Order.ID}); n != 2 {
		t.Error("hóa đơn gốc phải giữ trạng thái đã giao")
	}
}

// Trả quá số còn lại bị từ chối, kể cả khi đã trả một phần; dòng của hóa đơn khác bị từ chối.
func TestPosReturn_QtyExceeds(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	s, _ := e.pair()
	_, err := e.giveBack(back(s, 3, 818_000))
	wantErr(t, "trả ba cái", err, order.ErrReturnQtyExceeds)
	e.nothingReturned("trả ba cái")
	other, _ := e.thirds()
	mixed := back(s, 1, 409_000)
	mixed.Lines[0].SaleLineID = other.Order.Items[0].ID
	_, err = e.giveBack(mixed)
	wantErr(t, "dòng của hóa đơn khác", err, order.ErrInvalidInput)
	e.nothingReturned("dòng của hóa đơn khác")
	e.mustReturn(back(s, 1, 409_000))
	_, err = e.giveBack(back(s, 2, 409_000))
	wantErr(t, "còn một cái mà trả hai", err, order.ErrReturnQtyExceeds)
}

func TestPosReturn_FullyReturned(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	s, _ := e.pair()
	e.mustReturn(back(s, 2, 818_000))
	_, err := e.giveBack(back(s, 1, 409_000))
	wantErr(t, "đã trả hết", err, order.ErrStoreSaleReturned)
}

// Hai máy cùng trả cái cuối cùng: một phiếu, máy kia báo đã trả hết; chỉ chi một lần.
func TestPosReturn_LastUnitParallel(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	v := e.variant(100_000, 5)
	s := e.mustSell(bill(v, 1, 100_000))
	errs := make([]error, 2)
	var wg sync.WaitGroup
	for i := range errs {
		wg.Go(func() { _, errs[i] = e.giveBack(back(s, 1, 100_000)) })
	}
	wg.Wait()
	if (errs[0] == nil) == (errs[1] == nil) || !errors.Is(errors.Join(errs...), order.ErrStoreSaleReturned) {
		t.Fatalf("hai máy cùng trả: %v, %v", errs[0], errs[1])
	}
	if got := e.totals(); got.CashRefunds != 100_000 || e.stock(v).OnHand != 5 {
		t.Errorf("số của ca %+v, tồn %+v", got, e.stock(v))
	}
}

// Máy chủ tính lại: khác số màn hình gửi, phí lớn hơn tiền hàng trả, hình thức lạ, số tiền ngoài trần, chữ quá dài đều bị từ chối.
func TestPosReturn_RefundMismatch(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	s, v := e.pair()
	for name, c := range map[string]struct {
		change func(in *pos.ReturnInput)
		want   error
	}{
		"trả thừa một đồng":  {func(in *pos.ReturnInput) { in.RefundAmount++ }, pos.ErrRefundMismatch},
		"trả thiếu một đồng": {func(in *pos.ReturnInput) { in.RefundAmount-- }, pos.ErrRefundMismatch},
		"quên trừ phí":       {func(in *pos.ReturnInput) { in.Fee = 20_000 }, pos.ErrRefundMismatch},
		"phí quá tiền hàng":  {func(in *pos.ReturnInput) { in.Fee, in.RefundAmount = 500_000, 0 }, order.ErrReturnFeeExceeds},
		"phí âm":             {func(in *pos.ReturnInput) { in.Fee = -1 }, pos.ErrInvalidInput},
		"hình thức lạ":       {func(in *pos.ReturnInput) { in.Method = cash.MethodDeposit }, pos.ErrInvalidInput},
		"tiền quá trần":      {func(in *pos.ReturnInput) { in.RefundAmount = 1 << 60 }, pos.ErrInvalidInput},
		"ghi chú có NUL":     {func(in *pos.ReturnInput) { in.Note = "a\x00" }, pos.ErrInvalidInput},
		"không dòng nào":     {func(in *pos.ReturnInput) { in.Lines = nil }, pos.ErrInvalidInput},
	} {
		in := back(s, 1, 409_000)
		c.change(&in)
		_, err := e.giveBack(in)
		wantErr(t, name, err, c.want)
	}
	e.nothingReturned("tiền sai")
	if b := e.stock(v); b.OnHand != 3 {
		t.Errorf("tồn %+v, muốn 3", b)
	}
}

// refundsConsumer là consumer mở khoản phải hoàn của module tiền.
func (e *sellEnv) refundsConsumer() events.Consumer { //nolint:ireturn // consumer của module
	e.t.Helper()
	m := cash.New(cash.Deps{DB: e.staff.App, Queue: queue.NewQueue(), Events: events.NewRegistry()})
	i := slices.IndexFunc(m.Consumers(), func(c events.Consumer) bool { return c.Name() == cash.RefundsConsumerName })
	if i < 0 {
		e.t.Fatal("không có consumer khoản phải hoàn")
	}
	return m.Consumers()[i]
}

// orderEvents đọc các sự kiện của đơn id theo thứ tự.
func (e *sellEnv) orderEvents(id uuid.UUID) (out []events.StoredEvent) {
	e.t.Helper()
	if err := e.as(e.u, func(tx pgx.Tx) error {
		rows, err := tx.Query(e.t.Context(), `SELECT id, topic, seq, payload FROM platform.domain_events
			WHERE aggregate_type = 'order' AND aggregate_id = $1 ORDER BY seq`, id.String())
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		out, err = pgx.CollectRows(rows, func(r pgx.CollectableRow) (events.StoredEvent, error) {
			ev := events.StoredEvent{TenantID: e.u.TenantID, AggregateType: "order", AggregateID: id.String()}
			return ev, r.Scan(&ev.ID, &ev.Topic, &ev.Seq, &ev.Payload)
		})
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return out
}

// Consumer khoản phải hoàn chạy sau lệnh trả, kể cả giao lại: không mở thêm khoản nào, không khoản nào còn phải chi. Phiếu có phí
// bằng tiền hàng thì không có khoản nào.
func TestPosReturn_RefundOnce(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	s, _ := e.pair()
	withFee := back(s, 1, 389_000)
	withFee.Fee = 20_000
	e.mustReturn(withFee)
	free := back(s, 1, 0)
	free.Fee = 409_000
	e.mustReturn(free)
	c := e.refundsConsumer()
	evs := e.orderEvents(s.Order.ID)
	for range 2 {
		for _, ev := range evs {
			if err := e.as(e.u, func(tx pgx.Tx) error { return c.Handle(t.Context(), ev, tx) }); err != nil {
				t.Fatalf("giao %s: %v", ev.Topic, err)
			}
		}
	}
	topics := make([]string, len(evs))
	for i, ev := range evs {
		topics[i] = ev.Topic
	}
	if !slices.Contains(topics, order.TopicOrderPartiallyReturned) || !slices.Contains(topics, order.TopicOrderReturned) {
		t.Errorf("sự kiện %v, thiếu sự kiện trả hàng", topics)
	}
	if n := e.count("SELECT count(*) FROM cash.refund_obligations"); n != 1 {
		t.Errorf("%d khoản phải hoàn, muốn 1", n)
	}
	if n := e.count("SELECT count(*) FROM cash.refund_obligations WHERE status = 'paid' AND amount = 389000 AND paid_amount = 389000"); n != 1 {
		t.Error("khoản phải hoàn chưa đóng đúng số")
	}
	if n := e.count("SELECT count(*) FROM cash.payments WHERE method = 'refund'"); n != 1 {
		t.Errorf("%d phiếu chi hoàn, muốn 1", n)
	}
}

// Hàng trả vào kho bán được ngay, đúng số.
func TestPosReturn_Restock(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	s, v := e.thirds()
	if b := e.stock(v); b.OnHand != 2 {
		t.Fatalf("tồn sau bán: %+v", b)
	}
	e.mustReturn(back(s, 2, 666_666))
	if b := e.stock(v); b.OnHand != 4 || b.Available != 4 || b.Held != 0 || b.InTransit != 0 || b.Damaged != 0 {
		t.Errorf("tồn sau trả: %+v, muốn 4 bán được", b)
	}
	e.mustSell(bill(v, 4, 400_000))
}

// Tiền trả khách trừ vào ca đang mở theo đúng hình thức; kết ca chép đúng số đó.
func TestPosReturn_ShiftTotals(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	s, _ := e.pair()
	three, _ := e.thirds()
	fee := back(s, 1, 389_000)
	fee.Fee = 20_000
	e.mustReturn(fee)
	bank := back(three, 1, 333_333)
	bank.Method = cash.MethodBankTransfer
	e.mustReturn(bank)
	e.mustSpend(e.shift.ID, 35_000)
	want := pos.Totals{SaleCount: 2, Revenue: 1_818_000, CashSales: 1_818_000, CashRefunds: 389_000, BankRefunds: 333_333, Expenses: 35_000}
	if got := e.totals(); got != want {
		t.Errorf("số của ca %+v, muốn %+v", got, want)
	}
	const inTill = 500_000 + 1_818_000 - 389_000 - 35_000
	if c := e.mustClose(e.shift.ID, pos.CloseInput{CountedCash: inTill, ExpectedCash: inTill}, returnedAt); c.Totals != want {
		t.Errorf("số lúc kết ca %+v, muốn %+v", c.Totals, want)
	}
}

// Quầy chỉ nhận trả hóa đơn quầy: đơn online, kể cả đã giao, bị từ chối; đơn trả hàng sinh từ phiếu cũng vậy.
func TestPosReturn_OnlineOrderRefused(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	e.staff.SeedAdminUnits(t)
	v := e.variant(100_000, 5)
	online := e.onlineOrder(v)
	for _, status := range []string{order.StatusConfirmed, order.StatusDelivered} {
		e.staff.ExecSQL(t, e.u.TenantID, "UPDATE ord.orders SET status = $2 WHERE id = $1", online.ID, status)
		_, err := e.giveBack(back(pos.Sale{Order: online}, 1, 100_000))
		wantErr(t, "đơn online "+status, err, order.ErrReturnNotAllowed)
	}
	e.nothingReturned("đơn online")
	s, _ := e.pair()
	e.mustReturn(back(s, 1, 409_000))
	mirror := back(s, 1, 409_000)
	e.staff.Exec(t, e.u.TenantID, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), "SELECT id FROM ord.orders WHERE order_type = 'customer_return'").Scan(&mirror.SaleID) //nolint:wrapcheck // test
	})
	if _, err := e.giveBack(mirror); !errors.Is(err, order.ErrInvalidTransition) {
		t.Errorf("trả trên đơn trả hàng: %v", err)
	}
}

// Chưa mở ca, hay ca hôm trước chưa kết: không trả được.
func TestPosReturn_ShiftNotOpen(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	s, _ := e.pair()
	tomorrow := returnedAt.Add(24 * time.Hour)
	_, err := e.returnAs(e.u, back(s, 1, 409_000), tomorrow)
	wantErr(t, "ca hôm trước", err, pos.ErrShiftStale)
	e.mustClose(e.shift.ID, pos.CloseInput{CountedCash: 1_318_000, ExpectedCash: 1_318_000}, returnedAt)
	_, err = e.giveBack(back(s, 1, 409_000))
	wantErr(t, "chưa mở ca", err, pos.ErrShiftNotOpen)
	e.nothingReturned("không có ca")
	next := e.mustOpen(e.u, 500_000, tomorrow)
	if r, err := e.returnAs(e.u, back(s, 1, 409_000), tomorrow); err != nil || r.ShiftID != next.ID {
		t.Errorf("trả hóa đơn hôm trước ở ca mới: %+v, %v", r, err)
	}
}

// Cửa hàng khác không trả được hóa đơn này, và không trừ được tiền phiếu trả của cửa hàng này.
func TestPosReturn_OtherTenant(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	s, _ := e.pair()
	r := e.mustReturn(back(s, 1, 409_000))
	other := &sellEnv{posEnv: e.posEnv, till: e.till}
	other.staff.Exec(t, e.other.TenantID, func(tx pgx.Tx) error {
		other.shop = invtest.NewShop(t, tx, e.other.TenantID)
		return order.EnsureDefaults(t.Context(), tx, e.other.TenantID)
	})
	e.mustOpen(e.other, 0, openedAt)
	_, err := e.returnAs(e.other, back(s, 1, 409_000), returnedAt)
	wantErr(t, "hóa đơn của cửa hàng khác", err, order.ErrNotFound)
	var v uuid.UUID
	e.staff.Exec(t, e.other.TenantID, func(tx pgx.Tx) error {
		v = other.shop.Variant(t, tx, other.shop.Seller, 409_000, 5)
		return nil
	})
	_, err = e.sellAs(e.other, swap(v, 409_000, r, 409_000), returnedAt)
	wantErr(t, "phiếu trả của cửa hàng khác", err, pos.ErrReturnNotFound)
	if n := e.count("SELECT count(*) FROM pos.returns WHERE credit_used_by IS NULL"); n != 1 {
		t.Error("phiếu trả bị cửa hàng khác chạm vào")
	}
}

// revenue là dòng Tổng của báo cáo Doanh thu ngày 30/12.
func (e *sellEnv) revenue() reporting.RevenueRow {
	e.t.Helper()
	u := e.u
	u.Grants = grants("report.sales.read", "report.revenue.read", "catalog.cost.read")
	out, err := reporting.NewInteractive(e.staff.App, reporting.InteractiveOptions{}).Run(e.t.Context(), u, reporting.KeyRevenue,
		&reporting.RevenueReportParams{PeriodParams: reporting.PeriodParams{From: "2026-12-30", To: "2026-12-30"}, GroupBy: reporting.RowByDay})
	if err != nil {
		e.t.Fatal(err)
	}
	res, ok := out.(reporting.RevenueResult)
	if !ok {
		e.t.Fatalf("báo cáo trả %T", out)
	}
	return res.Total
}

// Doanh thu giảm đúng tiền hàng trả; đơn trả hàng chép kênh Cửa hàng, không phát sự kiện nên không sinh điểm, hoa hồng; chỉ số
// khách trừ tiền hàng trả mà không đếm thêm đơn.
func TestPosReturn_RevenueDrops(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	v := e.variant(409_000, 5)
	in := bill(v, 2, 409_000)
	in.Customer = pos.SaleCustomer{Phone: "0901234567", Name: "Chị Hồng"}
	s := e.mustSell(in)
	if got := e.revenue(); got.Revenue != 818_000 {
		t.Fatalf("doanh thu sau bán %d", got.Revenue)
	}
	fee := back(s, 1, 389_000)
	fee.Fee = 20_000
	e.mustReturn(fee)
	if got := e.revenue(); got.Revenue != 409_000 || got.ReturnFee != 20_000 {
		t.Errorf("doanh thu sau trả %+v, muốn 409.000 và phí 20.000", got)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders o WHERE o.order_type = 'customer_return' AND o.channel = 'store' AND o.status = 'delivered'
		AND o.grand_total = 409000 AND NOT EXISTS (SELECT 1 FROM platform.domain_events d WHERE d.aggregate_id = o.id::text)`); n != 1 {
		t.Error("đơn trả hàng sai kênh, trạng thái, tiền hay có phát sự kiện")
	}
	for _, table := range []string{"promotion.point_entries", "affiliate.affiliate_attributions", "affiliate.commissions"} {
		if n := e.count("SELECT count(*) FROM " + table); n != 0 {
			t.Errorf("%s có %d dòng", table, n)
		}
	}
	e.stats(s.Order)
	if err := e.as(e.u, func(tx pgx.Tx) error {
		st, err := customer.StatsFor(t.Context(), tx, s.Order.CustomerID)
		if st.OrderCount != 1 || st.TotalSpent != 409_000 {
			t.Errorf("chỉ số khách: %+v", st)
		}
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
}

// swap là hóa đơn một cái v giá price, trừ credit từ phiếu trả r, phần chênh trả tiền mặt.
func swap(v uuid.UUID, price int64, r pos.Return, credit int64) pos.SaleInput {
	in := bill(v, 1, price)
	in.Credit = &pos.ReturnCredit{ReturnID: r.ID, Amount: credit}
	in.Payment = pos.Payment{Cash: price - credit, Tendered: price - credit}
	return in
}

// Một phiếu trả chỉ trừ tiền vào một hóa đơn, kể cả hai máy bấm cùng lúc; hóa đơn thua không để lại gì. Gửi lại hóa đơn đã
// trừ thì trả hóa đơn cũ.
func TestExchange_CreditOnceParallel(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	s, _ := e.pair()
	r := e.mustReturn(back(s, 1, 409_000))
	v := e.variant(500_000, 5)
	ins := []pos.SaleInput{swap(v, 500_000, r, 409_000), swap(v, 500_000, r, 409_000)}
	out, errs := make([]pos.Sale, 2), make([]error, 2)
	var wg sync.WaitGroup
	for i := range ins {
		wg.Go(func() { out[i], errs[i] = e.sellAs(e.u, ins[i], returnedAt) })
	}
	wg.Wait()
	won := slices.Index(errs, nil)
	if won < 0 || !errors.Is(errs[1-won], pos.ErrCreditUsed) {
		t.Fatalf("hai máy cùng trừ: %v, %v", errs[0], errs[1])
	}
	id := out[won].Order.ID
	if n := e.count(`SELECT count(*) FROM pos.returns WHERE return_id = $1 AND credit_used_by = $2`, r.ID, id); n != 1 {
		t.Error("phiếu trả chưa ghi hóa đơn đã trừ")
	}
	if n := e.count(`SELECT count(*) FROM pos.sales WHERE order_id = $1 AND cash = 91000 AND bank_transfer = 0 AND return_credit = 409000`, id); n != 1 {
		t.Error("dòng pos.sales sai")
	}
	if n := e.count(`SELECT count(*) FROM cash.payments WHERE order_id = $1 AND (method, amount) IN (('cash', 91000), ('exchange_credit', 409000))`, id); n != 2 {
		t.Errorf("%d phiếu thu, muốn tiền mặt và tiền trừ từ phiếu trả", n)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders WHERE id = $1 AND payment_status = 'paid' AND status = 'delivered' AND cod_amount = 0`, id); n != 1 {
		t.Error("hóa đơn đổi hàng chưa trả đủ")
	}
	if b := e.stock(v); b.OnHand != 4 || b.Held != 0 {
		t.Errorf("tồn %+v, muốn 4", b)
	}
	if again, err := e.sellAs(e.u, ins[won], returnedAt); err != nil || !again.Replayed || again.Order.ID != id {
		t.Errorf("gửi lại: %+v, %v", again, err)
	}
}

// Trừ quá tiền trả của phiếu, trừ 0 đồng, phiếu không có, tổng thu khác tổng hóa đơn: từ chối, phiếu vẫn dùng được.
func TestExchange_CreditExceeds(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	s, _ := e.pair()
	fee := back(s, 1, 389_000)
	fee.Fee = 20_000
	r := e.mustReturn(fee)
	v := e.variant(500_000, 5)
	for name, c := range map[string]struct {
		in   pos.SaleInput
		want error
	}{
		"quá một đồng":       {swap(v, 500_000, r, 389_001), pos.ErrCreditExceeds},
		"không đồng nào":     {swap(v, 500_000, r, 0), pos.ErrInvalidInput},
		"số âm":              {swap(v, 500_000, r, -1), pos.ErrInvalidInput},
		"phiếu không có":     {swap(v, 500_000, pos.Return{ID: uuid.New()}, 100_000), pos.ErrReturnNotFound},
		"còn thiếu tiền":     {withCash(swap(v, 500_000, r, 389_000), 110_999), pos.ErrPaymentShort},
		"thu thừa phần trừ":  {withCash(swap(v, 500_000, r, 389_000), 500_000), pos.ErrInvalidInput},
		"đưa thiếu tiền mặt": {tendering(swap(v, 500_000, r, 389_000), 100_000), pos.ErrPaymentShort},
	} {
		_, err := e.sellAs(e.u, c.in, returnedAt)
		wantErr(t, name, err, c.want)
	}
	if n := e.count("SELECT count(*) FROM pos.sales WHERE return_credit > 0"); n != 0 || e.stock(v).OnHand != 5 {
		t.Errorf("%d hóa đơn trừ tiền sau các lần bị từ chối", n)
	}
	if _, err := e.sellAs(e.u, swap(v, 500_000, r, 389_000), returnedAt); err != nil {
		t.Errorf("trừ đúng số: %v", err)
	}
}

// Phiếu trả của ca trước không trừ được vào hóa đơn ở ca mới (tiền phiếu đó đã chi ở ca trước); phiếu vẫn chưa bị đánh dấu đã dùng,
// không hóa đơn nào được lập.
func TestExchange_CreditOtherShiftRefused(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	s, _ := e.pair()
	r := e.mustReturn(back(s, 1, 409_000))
	const inTill = 500_000 + 818_000 - 409_000
	e.mustClose(e.shift.ID, pos.CloseInput{CountedCash: inTill, ExpectedCash: inTill}, returnedAt)
	next := returnedAt.Add(time.Hour)
	e.mustOpen(e.u, 500_000, next)
	v := e.variant(500_000, 5)
	_, err := e.sellAs(e.u, swap(v, 500_000, r, 409_000), next)
	wantErr(t, "phiếu trả của ca trước", err, pos.ErrCreditOtherShift)
	if n := e.count("SELECT count(*) FROM pos.returns WHERE return_id = $1 AND credit_used_by IS NULL", r.ID); n != 1 {
		t.Error("phiếu trả bị đánh dấu đã dùng")
	}
	if n := e.count("SELECT count(*) FROM pos.sales"); n != 1 || e.stock(v).OnHand != 5 {
		t.Errorf("%d hóa đơn, muốn chỉ có hóa đơn gốc", n)
	}
}

func withCash(in pos.SaleInput, amount int64) pos.SaleInput {
	in.Payment = pos.Payment{Cash: amount, Tendered: amount}
	return in
}

func tendering(in pos.SaleInput, amount int64) pos.SaleInput {
	in.Payment.Tendered = amount
	return in
}

// Đổi hàng: tiền trong ca chỉ đổi đúng phần chênh, theo hình thức của phiếu trả. Hàng mới đắt hơn thì khách bù, rẻ hơn thì trả lại
// phần thừa.
func TestExchange_ShiftCashOnlyDelta(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	s, _ := e.pair()
	three, _ := e.thirds()
	dear, cheap := e.variant(500_000, 5), e.variant(300_000, 5)
	inTill := func() int64 { return e.totals().ClosingCash(500_000) }
	before := inTill()
	if _, err := e.sellAs(e.u, swap(dear, 500_000, e.mustReturn(back(s, 1, 409_000)), 409_000), returnedAt); err != nil {
		t.Fatal(err)
	}
	if got := inTill(); got != before+91_000 {
		t.Errorf("đổi món đắt hơn: tiền trong ca đổi %d, muốn 91.000", got-before)
	}
	if _, err := e.sellAs(e.u, swap(cheap, 300_000, e.mustReturn(back(s, 1, 409_000)), 300_000), returnedAt); err != nil {
		t.Fatal(err)
	}
	if got := inTill(); got != before+91_000-109_000 {
		t.Errorf("đổi món rẻ hơn: tiền trong ca %d, muốn bớt 109.000", got-before-91_000)
	}
	before = inTill()
	byBank := back(three, 1, 333_333)
	byBank.Method = cash.MethodBankTransfer
	if _, err := e.sellAs(e.u, swap(cheap, 300_000, e.mustReturn(byBank), 300_000), returnedAt); err != nil {
		t.Fatal(err)
	}
	want := pos.Totals{
		SaleCount: 5, Revenue: 818_000 + 1_000_000 + 1_100_000, CashSales: 818_000 + 1_000_000 + 800_000, BankSales: 300_000,
		CashRefunds: 818_000, BankRefunds: 333_333,
	}
	if got := e.totals(); got != want || inTill() != before {
		t.Errorf("số của ca %+v, muốn %+v; tiền mặt đổi %d", got, want, inTill()-before)
	}
}
