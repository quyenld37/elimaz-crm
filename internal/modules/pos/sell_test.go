package pos_test

import (
	"encoding/json"
	"errors"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/inventory/invtest"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/modules/pos"
	"elimaz.com.vn/crm/internal/modules/promotion"
	"elimaz.com.vn/crm/internal/modules/reporting"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/realtime/realtimetest"
)

// soldAt là lúc bán trong test: một giờ sau khi mở ca.
var soldAt = openedAt.Add(time.Hour) //nolint:gochecknoglobals // giá trị chỉ đọc

// sellEnv: posEnv có kho hàng, thu ngân e.u đủ quyền giảm giá và gõ giá, ca đang mở với 500.000đ.
type sellEnv struct {
	*posEnv
	shop  *invtest.Shop
	till  pos.Till
	shift pos.Shift
}

func grants(ps ...identity.Permission) (out []identity.Grant) {
	for _, p := range ps {
		out = append(out, identity.Grant{Permission: p, Scope: identity.Scope{Type: identity.ScopeAll}})
	}
	return out
}

func newSellEnv(t *testing.T) *sellEnv {
	t.Helper()
	e := &sellEnv{posEnv: newPosEnv(t)}
	e.u.Grants = grants("pos.sell", "pos.shift", "order.discount", "order.price")
	e.staff.Exec(t, e.u.TenantID, func(tx pgx.Tx) error {
		e.shop = invtest.NewShop(t, tx, e.u.TenantID)
		return order.EnsureDefaults(t.Context(), tx, e.u.TenantID)
	})
	reg, q := events.NewRegistry(), queue.NewQueue()
	e.till = pos.Till{
		Orders:    order.Writer{Events: reg, Queue: q, Realtime: &realtimetest.RecordingBus{}},
		Customers: customer.Writer{Events: reg, Queue: q},
		Cash:      cash.New(cash.Deps{DB: e.staff.App, Queue: q, Events: reg}).Service,
	}
	e.shift = e.mustOpen(e.u, 500_000, openedAt)
	return e
}

func (e *sellEnv) variant(price int64, onHand int32) (id uuid.UUID) {
	e.t.Helper()
	e.staff.Exec(e.t, e.u.TenantID, func(tx pgx.Tx) error {
		id = e.shop.Variant(e.t, tx, e.shop.Seller, price, onHand)
		return nil
	})
	return id
}

// bill là hóa đơn khách lẻ một dòng, trả đủ bằng tiền mặt.
func bill(v uuid.UUID, qty int32, price int64) pos.SaleInput {
	total := int64(qty) * price
	return pos.SaleInput{
		IdempotencyKey: uuid.New(), Lines: []pos.SaleLine{{VariantID: v, Qty: qty, UnitPrice: price}}, GrandTotal: total,
		Payment: pos.Payment{Cash: total, Tendered: total},
	}
}

func (e *sellEnv) sellAs(u identity.AuthUser, in pos.SaleInput, now time.Time) (s pos.Sale, err error) {
	err = e.as(u, func(tx pgx.Tx) (err error) {
		s, err = e.till.Sell(e.t.Context(), tx, u, in, now)
		return err //nolint:wrapcheck // test
	})
	return s, err
}

func (e *sellEnv) sell(in pos.SaleInput) (pos.Sale, error) { return e.sellAs(e.u, in, soldAt) }

func (e *sellEnv) mustSell(in pos.SaleInput) pos.Sale {
	e.t.Helper()
	s, err := e.sell(in)
	if err != nil {
		e.t.Fatalf("bán hàng: %v", err)
	}
	return s
}

func (e *sellEnv) count(q string, args ...any) int {
	e.t.Helper()
	return e.staff.CountIn(e.t, e.u.TenantID, q, args...)
}

func (e *sellEnv) stock(v uuid.UUID) inventory.Balance {
	e.t.Helper()
	var out inventory.Balance
	if err := e.as(e.u, func(tx pgx.Tx) error {
		rows, err := inventory.Availability(e.t.Context(), tx, e.shop.Warehouse, []uuid.UUID{v})
		if err == nil {
			out = rows[0]
		}
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return out
}

// nothingSold: lần bán bị từ chối không để lại đơn, tiền, hóa đơn, khách hay hàng bị giữ.
func (e *sellEnv) nothingSold(name string, v uuid.UUID, onHand int32) {
	e.t.Helper()
	for _, table := range []string{"ord.orders", "cash.payments", "pos.sales", "customer.customers", "promotion.coupon_redemptions"} {
		if n := e.count("SELECT count(*) FROM " + table); n != 0 {
			e.t.Errorf("%s: %s còn %d dòng", name, table, n)
		}
	}
	if b := e.stock(v); b.OnHand != onHand || b.Held != 0 {
		e.t.Errorf("%s: tồn %+v, muốn còn %d, không giữ", name, b, onHand)
	}
}

func (e *sellEnv) totals() pos.Totals {
	e.t.Helper()
	s, err := e.summary(e.u, e.shift.ID)
	if err != nil {
		e.t.Fatalf("số của ca: %v", err)
	}
	return s.Totals
}

// Một hóa đơn trả tiền mặt và chuyển khoản: đơn kênh store đã giao, trả đủ, không COD, không vận đơn; hai phiếu thu; tồn
// trừ thật; tiền thừa đúng; đủ sự kiện; số của ca có hóa đơn đó và kết được với đúng số ấy.
func TestSell_SplitPayment(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	a, b := e.variant(100_000, 5), e.variant(50_000, 5)
	in := bill(a, 2, 100_000)
	in.Lines = append(in.Lines, pos.SaleLine{VariantID: b, Qty: 1, UnitPrice: 50_000})
	in.GrandTotal, in.Payment, in.Note = 250_000, pos.Payment{Cash: 100_000, BankTransfer: 150_000, Tendered: 200_000}, " Gói quà "
	s := e.mustSell(in)
	if s.Change != 100_000 || s.ShiftID != e.shift.ID || s.Order.GrandTotal != 250_000 || s.Replayed {
		t.Errorf("hóa đơn: %+v", s)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders WHERE id = $1 AND channel = 'store' AND status = 'delivered' AND order_type = 'ship'
		AND payment_status = 'paid' AND prepaid_total = 250000 AND cod_amount = 0 AND current_shipment_id IS NULL
		AND created_by = $2 AND care_by = $2 AND created_at = $3`, s.Order.ID, e.u.UserID, soldAt); n != 1 {
		t.Errorf("đơn của hóa đơn sai trạng thái: %+v", s.Order)
	}
	if n := e.count(`SELECT count(*) FROM cash.payments WHERE order_id = $1 AND (method, amount) IN (('cash', 100000), ('bank_transfer', 150000))`,
		s.Order.ID); n != 2 {
		t.Errorf("%d phiếu thu, muốn 2", n)
	}
	if n := e.count(`SELECT count(*) FROM pos.sales WHERE order_id = $1 AND shift_id = $2 AND cashier_id = $3 AND sold_at = $4 AND cash = 100000
		AND bank_transfer = 150000 AND return_credit = 0 AND tendered = 200000 AND change = 100000`, s.Order.ID, e.shift.ID, e.u.UserID, soldAt); n != 1 {
		t.Error("dòng pos.sales sai")
	}
	if n := e.count(`SELECT count(*) FROM ord.order_notes WHERE order_id = $1 AND body = 'Gói quà' AND created_at = $2`, s.Order.ID, soldAt); n != 1 {
		t.Error("ghi chú hóa đơn không nằm ở ghi chú đơn")
	}
	if x, y := e.stock(a), e.stock(b); x.OnHand != 3 || x.Held != 0 || x.InTransit != 0 || y.OnHand != 4 || y.InTransit != 0 {
		t.Errorf("tồn sau bán: %+v, %+v", x, y)
	}
	for _, topic := range []string{"order.created", "order.confirmed", "order.delivered"} {
		if n := e.count(`SELECT count(*) FROM platform.domain_events WHERE aggregate_type = 'order' AND aggregate_id = $1 AND topic = $2`,
			s.Order.ID.String(), topic); n != 1 {
			t.Errorf("%d sự kiện %s, muốn 1", n, topic)
		}
	}
	e.mustSpend(e.shift.ID, 20_000)
	want := pos.Totals{SaleCount: 1, Revenue: 250_000, CashSales: 100_000, BankSales: 150_000, Expenses: 20_000}
	if got := e.totals(); got != want {
		t.Errorf("số của ca %+v, muốn %+v", got, want)
	}
	c := e.mustClose(e.shift.ID, pos.CloseInput{CountedCash: 580_000, ExpectedCash: 580_000}, soldAt.Add(time.Hour))
	if c.Totals != want {
		t.Errorf("số lúc kết ca %+v, muốn %+v", c.Totals, want)
	}
}

// Hai máy bán cái cuối cùng một lúc: một hóa đơn, máy kia hết hàng.
func TestSell_LastUnitParallel(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	v := e.variant(100_000, 1)
	errs := make([]error, 2)
	var wg sync.WaitGroup
	for i := range errs {
		wg.Go(func() { _, errs[i] = e.sell(bill(v, 1, 100_000)) })
	}
	wg.Wait()
	slices.SortFunc(errs, func(a, _ error) int {
		if a == nil {
			return -1
		}
		return 1
	})
	if errs[0] != nil || !errors.Is(errs[1], order.ErrOutOfStock) {
		t.Fatalf("hai máy bán cái cuối: %v, %v", errs[0], errs[1])
	}
	if b := e.stock(v); b.OnHand != 0 || b.Held != 0 {
		t.Errorf("tồn %+v, muốn 0", b)
	}
	if got := e.totals(); got.SaleCount != 1 || got.CashSales != 100_000 {
		t.Errorf("số của ca %+v, muốn một hóa đơn", got)
	}
}

// Gửi lại cùng khóa: trả hóa đơn cũ, không thu tiền, trừ tồn lần hai; cùng khóa mà khác nội dung thì từ chối.
func TestSell_Replay(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	v := e.variant(100_000, 5)
	in := bill(v, 1, 100_000)
	first := e.mustSell(in)
	again := e.mustSell(in)
	if !again.Replayed || again.Order.ID != first.Order.ID {
		t.Errorf("gửi lại: %+v", again)
	}
	other := bill(v, 2, 100_000)
	other.IdempotencyKey = in.IdempotencyKey
	_, err := e.sell(other)
	wantErr(t, "cùng khóa khác nội dung", err, order.ErrDuplicateOrder)
	if n := e.count("SELECT count(*) FROM cash.payments"); n != 1 {
		t.Errorf("%d phiếu thu, muốn 1", n)
	}
	if b := e.stock(v); b.OnHand != 4 {
		t.Errorf("tồn %d, muốn 4", b.OnHand)
	}
	if got := e.totals(); got.SaleCount != 1 {
		t.Errorf("%d hóa đơn trong ca, muốn 1", got.SaleCount)
	}
}

// Hàm bán chạy lại giữa chừng (transaction đầu bị PostgreSQL hủy sau khi bán xong), rồi hai yêu cầu cùng khóa gửi song song: mỗi
// khóa đúng một hóa đơn, một phiếu thu, trừ tồn một lần.
func TestSell_ReplayRetryAndParallel(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	v := e.variant(100_000, 5)
	in := bill(v, 1, 100_000)
	runs := 0
	var s pos.Sale
	if err := e.as(e.u, func(tx pgx.Tx) (err error) {
		runs++
		if s, err = e.till.Sell(t.Context(), tx, e.u, in, soldAt); err == nil && runs == 1 {
			return &pgconn.PgError{Code: "40001"}
		}
		return err //nolint:wrapcheck // test
	}); err != nil || runs != 2 || s.Replayed {
		t.Fatalf("chạy lại: %d lần, %+v, %v", runs, s, err)
	}
	same := bill(v, 1, 100_000)
	out, errs := make([]pos.Sale, 2), make([]error, 2)
	var wg sync.WaitGroup
	for i := range out {
		wg.Go(func() { out[i], errs[i] = e.sell(same) })
	}
	wg.Wait()
	if err := errors.Join(errs...); err != nil || out[0].Order.ID != out[1].Order.ID || out[0].Replayed == out[1].Replayed {
		t.Fatalf("hai yêu cầu cùng khóa: %+v, %+v, %v", out[0], out[1], err)
	}
	if n := e.count("SELECT count(*) FROM cash.payments"); n != 2 {
		t.Errorf("%d phiếu thu, muốn 2", n)
	}
	if got := e.totals(); got.SaleCount != 2 || got.CashSales != 200_000 || e.stock(v).OnHand != 3 {
		t.Errorf("số của ca %+v, tồn %+v", got, e.stock(v))
	}
}

// Quầy không bán âm, kể cả thu ngân có quyền bán âm ở đơn online và hàng chưa từng có tồn.
func TestSell_NoOversell(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	v, never := e.variant(100_000, 2), e.variant(100_000, 0)
	_, err := e.sell(bill(v, 3, 100_000))
	wantErr(t, "bán quá tồn", err, order.ErrOutOfStock)
	_, err = e.sell(bill(never, 1, 100_000))
	wantErr(t, "hàng chưa có tồn", err, order.ErrOutOfStock)
	e.nothingSold("bán quá tồn", v, 2)
}

func TestSell_ShiftNotOpen(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	v := e.variant(100_000, 5)
	e.mustClose(e.shift.ID, pos.CloseInput{CountedCash: 500_000, ExpectedCash: 500_000}, soldAt)
	_, err := e.sell(bill(v, 1, 100_000))
	wantErr(t, "ca đã kết", err, pos.ErrShiftNotOpen)
	e.nothingSold("ca đã kết", v, 5)
}

// Ca mở hôm trước (giờ Việt Nam) thì không bán được; kết ca cũ, mở ca mới thì bán được.
func TestSell_ShiftStale(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	v := e.variant(100_000, 5)
	midnight := time.Date(2026, 12, 30, 17, 0, 0, 0, time.UTC) // 00:00 31/12 giờ Việt Nam
	_, err := e.sellAs(e.u, bill(v, 1, 100_000), midnight)
	wantErr(t, "ca hôm trước", err, pos.ErrShiftStale)
	e.nothingSold("ca hôm trước", v, 5)
	e.mustClose(e.shift.ID, pos.CloseInput{CountedCash: 500_000, ExpectedCash: 500_000}, midnight)
	e.mustOpen(e.u, 0, midnight)
	if _, err := e.sellAs(e.u, bill(v, 1, 100_000), midnight.Add(time.Minute)); err != nil {
		t.Errorf("bán ở ca mới: %v", err)
	}
}

// Thu thiếu, khách đưa ít hơn phần tiền mặt, thu thừa, tổng tiền màn hình sai: từ chối, không ghi gì.
func TestSell_PaymentShort(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	v := e.variant(100_000, 5)
	for name, c := range map[string]struct {
		change func(in *pos.SaleInput)
		want   error
	}{
		"thu thiếu":        {func(in *pos.SaleInput) { in.Payment.Cash = 90_000 }, pos.ErrPaymentShort},
		"đưa ít hơn":       {func(in *pos.SaleInput) { in.Payment.Tendered = 90_000 }, pos.ErrPaymentShort},
		"thu thừa":         {func(in *pos.SaleInput) { in.Payment.BankTransfer = 1 }, pos.ErrInvalidInput},
		"tổng sai":         {func(in *pos.SaleInput) { in.GrandTotal = 90_000 }, pos.ErrTotalsChanged},
		"giảm mã không có": {func(in *pos.SaleInput) { in.CouponDiscount = 5_000 }, pos.ErrTotalsChanged},
	} {
		in := bill(v, 1, 100_000)
		c.change(&in)
		_, err := e.sell(in)
		wantErr(t, name, err, c.want)
	}
	e.nothingSold("tiền sai", v, 5)
}

func (e *sellEnv) coupon(in promotion.CouponInput) {
	e.t.Helper()
	in.Name, in.DiscountKind, in.Value = "Mã quầy", promotion.KindPercent, 1000
	in.ValidFrom, in.ValidTo = openedAt.AddDate(0, 0, -1), openedAt.AddDate(0, 0, 1)
	if err := e.as(e.u, func(tx pgx.Tx) error {
		_, err := promotion.Writer{}.CreateCoupon(e.t.Context(), tx, promotion.Actor{TenantID: e.u.TenantID, UserID: e.u.UserID}, in)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatalf("tạo mã: %v", err)
	}
}

// Mã giảm giá tính sau giảm tay, ghi một lượt dùng; mã không giới hạn theo khách thì khách lẻ dùng bình thường; khách có hồ sơ
// dùng quá lượt thì bị chặn; mã sai bị từ chối có lý do.
func TestSell_Coupon(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	v := e.variant(100_000, 9)
	e.coupon(promotion.CouponInput{Code: "QUAY10"})
	e.coupon(promotion.CouponInput{Code: "MOTLAN", PerCustomerLimit: new(int32(1))})
	in := func(c pos.SaleCustomer) pos.SaleInput {
		x := couponBill(v, "QUAY10")
		x.Customer = c
		return x
	}
	if s := e.mustSell(in(pos.SaleCustomer{})); s.Order.CouponDiscount != 8_000 || s.Order.GrandTotal != 72_000 {
		t.Errorf("hóa đơn có mã: %+v", s.Order)
	}
	e.mustSell(in(pos.SaleCustomer{}))
	hong := pos.SaleCustomer{Phone: "0901234567", Name: "Chị Hồng"}
	once := couponBill(v, "MOTLAN")
	once.Customer = hong
	e.mustSell(once)
	once.IdempotencyKey = uuid.New()
	_, err := e.sell(once)
	wantErr(t, "khách dùng quá lượt", err, promotion.ErrCouponRejected)
	bad := in(pos.SaleCustomer{})
	bad.CouponCode = "KHONGCO"
	_, err = e.sell(bad)
	wantErr(t, "mã không có", err, promotion.ErrCouponRejected)
	if n := e.count("SELECT count(*) FROM promotion.coupon_redemptions"); n != 3 {
		t.Errorf("%d lượt dùng mã, muốn 3", n)
	}
}

// couponBill là hóa đơn khách lẻ một cái 100.000đ, giảm tay 20.000đ rồi mã 10 % (8.000đ), trả chuyển khoản.
func couponBill(v uuid.UUID, code string) pos.SaleInput {
	x := bill(v, 1, 100_000)
	x.OrderDiscount, x.CouponCode, x.CouponDiscount, x.GrandTotal = 20_000, code, 8_000, 72_000
	x.Payment = pos.Payment{BankTransfer: 72_000}
	return x
}

// Mã giới hạn lượt mỗi khách: khách lẻ chung một hồ sơ, không đếm được, nên bị từ chối ngay lần đầu (customer_limit); ghi
// khách thì dùng được.
func TestSell_Coupon_WalkInPerCustomerLimitRefused(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	v := e.variant(100_000, 5)
	e.coupon(promotion.CouponInput{Code: "MOTLAN", PerCustomerLimit: new(int32(1))})
	in := couponBill(v, "MOTLAN")
	_, err := e.sell(in)
	if r, ok := errors.AsType[*promotion.RejectError](err); !ok || r.Reason != promotion.ReasonCustomerLimit {
		t.Fatalf("khách lẻ dùng mã giới hạn mỗi khách: %v", err)
	}
	e.nothingSold("khách lẻ dùng mã giới hạn mỗi khách", v, 5)
	in.Customer = pos.SaleCustomer{Phone: "0901234567", Name: "Chị Hồng"}
	e.mustSell(in)
}

// Mọi ô khách của màn bán được lưu khi tạo khách mới: tên, giới tính, ngày sinh ở hồ sơ, địa chỉ gõ tay và ghi chú ở ghi chú
// khách, nguồn ở đơn. Khách cũ thì địa chỉ vẫn thêm ghi chú, giới tính đã lưu không bị ghi đè; giới tính lạ bị từ chối.
func TestSell_NewCustomerProfileFields(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	v := e.variant(100_000, 5)
	var source uuid.UUID
	e.staff.Exec(t, e.u.TenantID, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), "SELECT id FROM ord.traffic_sources WHERE active ORDER BY position, id LIMIT 1").Scan(&source)
	})
	in := bill(v, 1, 100_000)
	in.Customer = pos.SaleCustomer{
		Phone: "0901234567", Name: "Chị Hồng", Gender: "female", Birthday: new(time.Date(1995, 3, 8, 0, 0, 0, 0, time.UTC)),
		Address: " 12 Lê Lợi, Bến Nghé ", SourceID: &source, Note: "Thích màu đỏ",
	}
	s := e.mustSell(in)
	id := s.Order.CustomerID
	if n := e.count(`SELECT count(*) FROM customer.customers WHERE id = $1 AND full_name = 'Chị Hồng' AND gender = 'female'
		AND birthday = '1995-03-08'`, id); n != 1 {
		t.Error("hồ sơ khách mới thiếu tên, giới tính hay ngày sinh")
	}
	notes := func(body string) int {
		return e.count("SELECT count(*) FROM customer.customer_notes WHERE customer_id = $1 AND body = $2", id, body)
	}
	if notes("Địa chỉ: 12 Lê Lợi, Bến Nghé") != 1 || notes("Thích màu đỏ") != 1 {
		t.Error("ghi chú khách thiếu địa chỉ hay ghi chú")
	}
	if n := e.count("SELECT count(*) FROM ord.orders WHERE id = $1 AND traffic_source_id = $2", s.Order.ID, source); n != 1 {
		t.Error("đơn thiếu nguồn")
	}
	again := bill(v, 1, 100_000)
	again.Customer = pos.SaleCustomer{Phone: "0901234567", Gender: "male", Address: "5 Trần Phú"}
	e.mustSell(again)
	if notes("Địa chỉ: 5 Trần Phú") != 1 || e.count("SELECT count(*) FROM customer.customers WHERE gender = 'female'") != 1 {
		t.Error("khách cũ: thiếu địa chỉ mới hay giới tính bị ghi đè")
	}
	bad := bill(v, 1, 100_000)
	bad.Customer = pos.SaleCustomer{Name: "Anh Nam", Gender: "nam"}
	_, err := e.sell(bad)
	wantErr(t, "giới tính lạ", err, customer.ErrInvalidInput)
}

// campaign bật chiến dịch giảm 20 % mọi đơn cho mẫu của shop, đang chạy ở giờ thật now.
func (e *sellEnv) campaign(now time.Time) promotion.WebCampaign {
	e.t.Helper()
	w := promotion.Writer{Events: events.NewRegistry(), Queue: queue.NewQueue()}
	a := promotion.Actor{TenantID: e.u.TenantID, UserID: e.u.UserID}
	var c promotion.WebCampaign
	if err := e.as(e.u, func(tx pgx.Tx) (err error) {
		ctx := e.t.Context()
		if c, err = w.CreateCampaign(ctx, tx, a, e.shop.Seller, promotion.WebCampaignInput{
			Name: "Giảm 20%", Percent: 20, Scope: promotion.ScopeProducts, TargetIDs: []uuid.UUID{e.shop.Product(e.shop.Seller)},
			AllowCoupon: true, AppliesTo: promotion.AppliesAllOrders, StartsAt: now.Add(-time.Hour), EndsAt: now.AddDate(0, 0, 7),
		}); err != nil {
			return err //nolint:wrapcheck // test
		}
		p, err := w.PreviewCampaign(ctx, tx, e.shop.Seller, c.ID, c.Revision)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err = w.SetCampaignState(ctx, tx, a, e.shop.Seller, c.ID, c.Revision, promotion.StateEnabled, "thử quầy", p.PreviewCounts)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatalf("bật chiến dịch: %v", err)
	}
	return c
}

// newCampaignSale: quầy có ca mở lúc now (giờ thật) và chiến dịch của campaign đang chạy.
func newCampaignSale(t *testing.T) (*sellEnv, time.Time) {
	t.Helper()
	e := newSellEnv(t)
	e.mustClose(e.shift.ID, pos.CloseInput{CountedCash: 500_000, ExpectedCash: 500_000}, openedAt)
	now := time.Now().UTC().Truncate(time.Microsecond)
	e.shift = e.mustOpen(e.u, 0, now)
	e.variant(200_000, 1) // tạo mẫu cho chiến dịch nhắm tới; biến thể thêm sau thuộc cùng mẫu
	e.campaign(now)
	return e, now
}

// Chiến dịch bật giữa lúc màn hình còn giá cũ: báo giá mới, không ghi gì. Bán theo giá mới được, kèm giảm cả hóa đơn. Gõ
// giá riêng cần quyền order.price. Chiến dịch chỉ bật được quanh giờ thật nên test dùng giờ thật.
func TestSell_CampaignChanged(t *testing.T) {
	t.Parallel()
	e, now := newCampaignSale(t)
	v := e.variant(200_000, 5)
	_, err := e.sellAs(e.u, bill(v, 1, 200_000), now)
	ce, ok := errors.AsType[*order.CampaignChangedError](err)
	if !ok || len(ce.Lines) != 1 || ce.Lines[0].VariantID != v || ce.Lines[0].Campaign == nil || ce.Lines[0].Campaign.UnitDiscount != 40_000 {
		t.Fatalf("giá cũ: %v", err)
	}
	e.nothingSold("giá cũ", v, 5)

	in := bill(v, 2, 160_000)
	in.OrderDiscount, in.GrandTotal, in.Payment = 10_000, 310_000, pos.Payment{Cash: 310_000, Tendered: 310_000}
	s, err := e.sellAs(e.u, in, now)
	if err != nil {
		t.Fatalf("bán theo giá chiến dịch, giảm cả hóa đơn: %v", err)
	}
	if n := e.count(`SELECT count(*) FROM ord.order_items WHERE order_id = $1 AND unit_price = 200000 AND line_discount = 80000
		AND web_campaign_discount = 80000 AND net_amount = 310000`, s.Order.ID); n != 1 {
		t.Error("dòng bán theo chiến dịch sai tiền")
	}

	typed := bill(v, 1, 150_000)
	typed.Lines[0].PriceTyped = true
	noPrice := e.u
	noPrice.Grants = grants("pos.sell")
	_, err = e.sellAs(noPrice, typed, now)
	wantErr(t, "gõ giá thiếu quyền", err, order.ErrPriceForbidden)
	if s, err = e.sellAs(e.u, typed, now); err != nil || len(s.PriceChanges) != 1 || s.Order.GrandTotal != 150_000 {
		t.Errorf("gõ giá có quyền: %+v, %v", s, err)
	}
}

// Dòng đang ăn giá chiến dịch không giảm tay thêm được, kể cả thu ngân có quyền: cùng luật và mã lỗi với đơn nhân viên lên.
func TestSell_ManualDiscountOnCampaignLineRefused(t *testing.T) {
	t.Parallel()
	e, now := newCampaignSale(t)
	v := e.variant(200_000, 5)
	in := bill(v, 1, 160_000)
	in.Lines[0].LineDiscount, in.GrandTotal, in.Payment = 10_000, 150_000, pos.Payment{Cash: 150_000, Tendered: 150_000}
	_, err := e.sellAs(e.u, in, now)
	wantErr(t, "giảm tay chồng chiến dịch", err, order.ErrInvalidInput)
	e.nothingSold("giảm tay chồng chiến dịch", v, 5)
}

// Thiếu order.discount thì không giảm tay được, ở dòng lẫn ở hóa đơn; mã giảm giá thì được.
func TestSell_DiscountForbidden(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	v := e.variant(100_000, 5)
	u := e.u
	u.Grants = grants("pos.sell")
	for name, change := range map[string]func(in *pos.SaleInput){
		"giảm dòng":    func(in *pos.SaleInput) { in.Lines[0].LineDiscount = 1_000 },
		"giảm hóa đơn": func(in *pos.SaleInput) { in.OrderDiscount = 1_000 },
	} {
		in := bill(v, 1, 100_000)
		change(&in)
		_, err := e.sellAs(u, in, soldAt)
		wantErr(t, name, err, order.ErrDiscountForbidden)
	}
	e.nothingSold("giảm tay thiếu quyền", v, 5)
	e.coupon(promotion.CouponInput{Code: "QUAY10"})
	in := bill(v, 1, 100_000)
	in.CouponCode, in.CouponDiscount, in.GrandTotal, in.Payment = "QUAY10", 10_000, 90_000, pos.Payment{Cash: 90_000, Tendered: 90_000}
	if _, err := e.sellAs(u, in, soldAt); err != nil {
		t.Errorf("mã giảm giá không cần quyền giảm tay: %v", err)
	}
}

// Kết ca đúng lúc bán: hoặc hóa đơn vào trước và kết ca bị từ chối vì số đã đổi, hoặc ca kết trước và không bán được. Không
// có hóa đơn nào thuộc ca đã kết mà thiếu trong số kết ca.
func TestClose_RaceWithSale(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	v := e.variant(100_000, 100)
	s := e.shift
	for i := range 10 {
		var sellErr, closeErr error
		var wg sync.WaitGroup
		wg.Go(func() { _, sellErr = e.sell(bill(v, 1, 100_000)) })
		wg.Go(func() {
			_, closeErr = e.close(e.u, s.ID, pos.CloseInput{CountedCash: 500_000, ExpectedCash: 500_000}, soldAt)
		})
		wg.Wait()
		switch {
		case sellErr == nil && errors.Is(closeErr, pos.ErrShiftChanged):
			e.mustClose(s.ID, pos.CloseInput{CountedCash: 600_000, ExpectedCash: 600_000}, soldAt)
		case closeErr == nil && errors.Is(sellErr, pos.ErrShiftNotOpen):
		default:
			t.Fatalf("lần %d: bán %v, kết ca %v", i, sellErr, closeErr)
		}
		s = e.mustOpen(e.u, 500_000, openedAt)
	}
	if n := e.count(`SELECT count(*) FROM pos.shifts s WHERE s.closed_at IS NOT NULL AND (
		s.sale_count IS DISTINCT FROM (SELECT count(*) FROM pos.sales x WHERE x.shift_id = s.id)
		OR s.cash_sales IS DISTINCT FROM (SELECT coalesce(sum(x.cash), 0) FROM pos.sales x WHERE x.shift_id = s.id))`); n != 0 {
		t.Errorf("%d ca có số lúc kết khác các hóa đơn", n)
	}
}

// onlineOrder tạo đơn online đã xác nhận, mỗi biến thể một cái.
func (e *sellEnv) onlineOrder(variants ...uuid.UUID) (o order.Order) {
	e.t.Helper()
	lines := make([]order.LineInput, len(variants))
	for i, v := range variants {
		lines[i] = order.LineInput{VariantID: v, Quantity: 1}
	}
	if err := e.as(e.u, func(tx pgx.Tx) error {
		res, err := e.till.Orders.Create(e.t.Context(), tx, order.CreateInput{
			IdempotencyKey: uuid.New(), Channel: order.ChannelManual, Intent: order.IntentConfirmed,
			Customer:    customer.OrderCustomerInput{FullName: "Chị Lan"},
			ShipAddress: &order.ShipAddress{Name: "Chị Lan", Phone: "0901234567", Line: "12 Lê Lợi", ProvinceCode: "T01", WardCode: "T01001"},
			Lines:       lines,
		}, order.Actor{TenantID: e.u.TenantID, UserID: e.u.UserID}, soldAt)
		o = res.Order
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatalf("đơn online: %v", err)
	}
	return o
}

// Bán ở quầy song song với sửa đơn online có cùng hai biến thể theo thứ tự ngược: không deadlock, tồn đúng. WithTenant tự chạy
// lại khi deadlock nên phải đếm ở pg_stat_database, không chỉ nhìn lỗi.
func TestSell_NoDeadlockWithOrderEdit(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	e.staff.SeedAdminUnits(t)
	a, b := e.variant(100_000, 1000), e.variant(100_000, 1000)
	actor := order.Actor{TenantID: e.u.TenantID, UserID: e.u.UserID}
	o := e.onlineOrder(b, a)
	deadlocks := func() int {
		return e.staff.Count(t, `SELECT deadlocks::int FROM pg_stat_database WHERE datname = current_database()`)
	}
	before := deadlocks()
	const rounds = 200
	for i := range rounds {
		qty := int32(i%2) + 2
		var sellErr, editErr error
		var wg sync.WaitGroup
		wg.Go(func() {
			in := bill(b, 1, 100_000)
			in.Lines = append(in.Lines, pos.SaleLine{VariantID: a, Qty: 1, UnitPrice: 100_000})
			in.GrandTotal, in.Payment = 200_000, pos.Payment{Cash: 200_000, Tendered: 200_000}
			_, sellErr = e.sell(in)
		})
		wg.Go(func() {
			editErr = e.as(e.u, func(tx pgx.Tx) error {
				res, err := e.till.Orders.Edit(t.Context(), tx, e.shop.Seller, o.ID, order.EditInput{
					Version: o.Version, Lines: &[]order.EditLine{{VariantID: a, Quantity: qty}, {VariantID: b, Quantity: qty}},
				}, actor, soldAt)
				if err == nil {
					o = res.Order
				}
				return err //nolint:wrapcheck // test
			})
		})
		wg.Wait()
		if err := errors.Join(sellErr, editErr); err != nil { // deadlock là SQLSTATE 40P01 trong lỗi
			t.Fatalf("lần %d: %v", i, err)
		}
	}
	for _, v := range []uuid.UUID{a, b} {
		if got := e.stock(v); got.OnHand != 1000-rounds || got.Held != 3 {
			t.Errorf("tồn %+v, muốn còn %d, giữ 3", got, 1000-rounds)
		}
	}
	time.Sleep(1500 * time.Millisecond) // số liệu thống kê của backend đẩy lên tối đa mỗi giây
	if after := deadlocks(); after != before {
		t.Errorf("pg_stat_database.deadlocks %d → %d", before, after)
	}
}

// Hóa đơn "Khách lẻ" dùng chung một hồ sơ hệ thống: không hiện ở danh sách, tìm kiếm khách, không có chỉ số; SĐT và tên
// thì tạo khách thật; chỉ có tên cũng tạo khách.
func TestSell_WalkIn_NoProfileListed(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	v := e.variant(100_000, 9)
	first, second := e.mustSell(bill(v, 1, 100_000)), e.mustSell(bill(v, 1, 100_000))
	if first.Order.CustomerID != second.Order.CustomerID {
		t.Error("hai hóa đơn khách lẻ dùng hai hồ sơ")
	}
	e.stats(first.Order)
	if n := e.count(`SELECT count(*) FROM customer.customers WHERE is_walk_in AND deleted_at IS NOT NULL AND order_count = 0 AND total_spent = 0`); n != 1 {
		t.Errorf("%d hồ sơ khách lẻ ẩn, muốn 1", n)
	}
	named := bill(v, 1, 100_000)
	named.Customer = pos.SaleCustomer{Name: "Chị Hồng", Note: "Thích màu đỏ", Birthday: new(time.Date(1995, 3, 8, 0, 0, 0, 0, time.UTC))}
	hong := e.mustSell(named)
	if err := e.as(e.u, func(tx pgx.Tx) error {
		all, _, err := customer.List(t.Context(), tx, customer.ListFilter{Limit: 50})
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		if len(all) != 1 || all[0].RootID != hong.Order.CustomerID {
			t.Errorf("danh sách khách: %d dòng, muốn chỉ Chị Hồng", len(all))
		}
		found, err := customer.Search(t.Context(), tx, "Khách lẻ", 10)
		if err == nil && len(found) != 0 {
			t.Errorf("tìm thấy hồ sơ khách lẻ: %d", len(found))
		}
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	if n := e.count(`SELECT count(*) FROM customer.customers c JOIN customer.customer_notes n ON n.customer_id = c.id
		WHERE c.id = $1 AND c.birthday = '1995-03-08' AND n.body = 'Thích màu đỏ'`, hong.Order.CustomerID); n != 1 {
		t.Error("khách mới thiếu ngày sinh hay ghi chú")
	}
}

// stats giao order.delivered của đơn o cho consumer chỉ số khách.
func (e *sellEnv) stats(o order.Order) {
	e.t.Helper()
	p, err := json.Marshal(map[string]any{"customerId": o.CustomerID})
	if err != nil {
		e.t.Fatal(err)
	}
	if err := e.as(e.u, func(tx pgx.Tx) error {
		return customer.StatsConsumer{W: e.till.Customers, Now: func() time.Time { return soldAt }}.Handle(e.t.Context(), events.StoredEvent{
			ID: uuid.New(), TenantID: e.u.TenantID, AggregateType: "order", AggregateID: o.ID.String(), Seq: 3, Topic: "order.delivered", Payload: p,
		}, tx)
	}); err != nil {
		e.t.Fatalf("chỉ số khách: %v", err)
	}
}

// Hai hóa đơn cùng SĐT vào một khách; hóa đơn quầy tính vào chỉ số khách như đơn đã giao.
func TestSell_CustomerStats(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	v := e.variant(100_000, 9)
	in := func(c pos.SaleCustomer) pos.SaleInput {
		x := bill(v, 1, 100_000)
		x.Customer = c
		return x
	}
	first := e.mustSell(in(pos.SaleCustomer{Phone: "0901234567", Name: "Chị Hồng"}))
	id := first.Order.CustomerID
	if s := e.mustSell(in(pos.SaleCustomer{Phone: logging.Phone("+84 901 234 567")})); s.Order.CustomerID != id {
		t.Error("cùng SĐT mà thành hai khách")
	}
	last := e.mustSell(in(pos.SaleCustomer{CustomerID: &id}))
	e.stats(last.Order)
	if err := e.as(e.u, func(tx pgx.Tx) error {
		s, err := customer.StatsFor(t.Context(), tx, id)
		if s.OrderCount != 3 || s.DeliveredCount != 3 || s.TotalSpent != 300_000 {
			t.Errorf("chỉ số khách: %+v", s)
		}
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	unknown := uuid.New()
	_, err := e.sell(in(pos.SaleCustomer{CustomerID: &unknown}))
	wantErr(t, "khách không có", err, customer.ErrNotFound)
}

// Doanh thu và giá vốn của hóa đơn vào kênh Cửa hàng, đúng ngày bán giờ Việt Nam.
func TestSell_RevenueAndCost(t *testing.T) {
	t.Parallel()
	e := newSellEnv(t)
	v := e.variant(100_000, 9)
	e.staff.ExecSQL(t, e.u.TenantID, `INSERT INTO inventory.variant_costs (tenant_id, variant_id, avg_cost) VALUES ($1, $2, 60000)
		ON CONFLICT (tenant_id, variant_id) DO UPDATE SET avg_cost = excluded.avg_cost`, e.u.TenantID, v)
	in := bill(v, 2, 100_000)
	in.OrderDiscount, in.GrandTotal, in.Payment = 20_000, 180_000, pos.Payment{Cash: 180_000, Tendered: 200_000}
	e.mustSell(in)
	u := e.u
	u.Grants = grants("report.sales.read", "catalog.cost.read")
	r := reporting.NewInteractive(e.staff.App, reporting.InteractiveOptions{})
	for day, want := range map[string]reporting.OverviewTrio{"2026-12-30": {Revenue: 180_000, Orders: 1, Items: 2}, "2026-12-31": {}} {
		_, got, err := r.Overview(t.Context(), u, reporting.PeriodParams{From: day, To: day}, nil, true)
		if err != nil {
			t.Fatal(err)
		}
		i := slices.IndexFunc(got.Channels, func(c reporting.OverviewChannel) bool { return c.Channel == order.ChannelStore })
		if i < 0 || got.Channels[i].Now != want || got.Total.Now != want || got.Channels[i].NowCost.Total != want.Items*60_000 {
			t.Errorf("ngày %s: %+v, muốn %+v", day, got, want)
		}
	}
}
