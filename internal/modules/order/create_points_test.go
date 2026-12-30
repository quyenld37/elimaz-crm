package order_test

import (
	"bytes"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/modules/order/internal/pricing"
	"elimaz.com.vn/crm/internal/modules/promotion"
	"elimaz.com.vn/crm/internal/platform/background"
	"elimaz.com.vn/crm/internal/platform/events"
)

// Tiêu điểm trong đơn (plan tich-diem-may-chu, TD-5). Dữ liệu chung: áo 250.000, 1 điểm = 100 đồng, tiêu ít nhất 100 điểm,
// tối đa 20% tiền hàng (500 điểm cho một áo).

type redeemEnv struct {
	*orderEnv

	cust, shirt uuid.UUID
}

// newRedeemEnv bật chương trình và cho khách cust sẵn have điểm.
func newRedeemEnv(t *testing.T, have int) redeemEnv {
	t.Helper()
	e := redeemEnv{orderEnv: newM2Env(t)}
	e.loyalty(func(*promotion.LoyaltySettings) {})
	e.cust, _ = e.twoCustomers()
	e.shirt = e.variant(250000, 100)
	e.give(e.cust, have)
	return e
}

// loyalty lưu cài đặt mẫu (đang bật) sau khi sửa bằng change.
func (e *orderEnv) loyalty(change func(*promotion.LoyaltySettings)) {
	e.t.Helper()
	s := promotion.LoyaltySettings{Enabled: true, EarnUnit: 10000, RedeemValue: 100, MinRedeem: 100, MaxRedeemPct: 20}
	change(&s)
	if err := e.app(func(tx pgx.Tx) error {
		_, version, err := promotion.GetLoyaltySettings(e.t.Context(), tx)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		return promotion.PutLoyaltySettings(e.t.Context(), tx, version, s)
	}); err != nil {
		e.t.Fatal(err)
	}
}

// adjust tặng (dương) hay trừ (âm) điểm tay của khách.
func (e *orderEnv) adjust(cust uuid.UUID, points int) error {
	return e.app(func(tx pgx.Tx) error {
		_, err := promotion.AdjustPoints(e.t.Context(), tx, promotion.AdjustInput{
			CustomerID: cust, Points: points, Reason: "thử tiêu điểm", ActorID: e.actor.UserID,
		})
		return err //nolint:wrapcheck // test
	})
}

func (e *orderEnv) give(cust uuid.UUID, points int) {
	e.t.Helper()
	if points == 0 {
		return
	}
	if err := e.adjust(cust, points); err != nil {
		e.t.Fatal(err)
	}
}

// ownPoints là số dư của riêng một hồ sơ (không cộng nhóm).
func (e *orderEnv) ownPoints(cust uuid.UUID) int {
	e.t.Helper()
	return e.count(`SELECT coalesce(sum(balance), 0)::int FROM promotion.point_accounts WHERE customer_id = $1`, cust)
}

func (e redeemEnv) wantPoints(what string, want int) {
	e.t.Helper()
	if got := e.ownPoints(e.cust); got != want {
		e.t.Fatalf("%s: khách còn %d điểm, mong %d", what, got, want)
	}
}

// input là đơn n áo của khách cust, tiêu points điểm.
func (e redeemEnv) input(n int32, points int) order.CreateInput {
	in := e.couponOrder(e.shirt, e.cust, "")
	in.Lines[0].Quantity, in.PointsRedeemed = n, points
	return in
}

func (e redeemEnv) order(n int32, points int) order.Order {
	e.t.Helper()
	return e.mustCreateM2(e.input(n, points)).Order
}

// setPoints sửa số điểm tiêu của đơn o.
func (e redeemEnv) setPoints(o order.Order, points int) (order.EditResult, error) {
	return e.editOrder(o.ID, order.EditInput{Version: o.Version, PointsRedeemed: &points}, e.actor)
}

// wantMoney đòi đơn o tiêu points điểm giảm discount đồng, tổng total; thu hộ và tổng dòng khớp tổng đơn (không phí ship).
func wantMoney(t *testing.T, what string, o order.Order, points int, discount, total int64) {
	t.Helper()
	var net int64
	for _, it := range o.Items {
		net += it.NetAmount
	}
	if o.PointsRedeemed != points || o.PointsDiscount != discount || o.GrandTotal != total || o.CODAmount != total || net != total {
		t.Fatalf("%s: %d điểm giảm %d, tổng %d, thu hộ %d, tổng dòng %d; mong %d, %d, %d", what, o.PointsRedeemed,
			o.PointsDiscount, o.GrandTotal, o.CODAmount, net, points, discount, total)
	}
}

func wantOverLimit(t *testing.T, what string, err error, limit int) {
	t.Helper()
	if over, ok := errors.AsType[*promotion.PointsOverLimitError](err); !ok || over.MaxPoints != limit {
		t.Fatalf("%s: %v, mong tối đa %d điểm", what, err, limit)
	}
}

func wantShort(t *testing.T, what string, err error, balance int) {
	t.Helper()
	if short, ok := errors.AsType[*promotion.PointsInsufficientError](err); !ok || short.Balance != balance {
		t.Fatalf("%s: %v, mong khách chỉ có %d điểm", what, err, balance)
	}
}

// wantUntouched đòi đơn o và số điểm của khách còn nguyên sau lần sửa bị từ chối.
func (e redeemEnv) wantUntouched(o order.Order, points int) {
	e.t.Helper()
	if g := e.get(o.ID); g.Version != o.Version || g.GrandTotal != o.GrandTotal || g.PointsRedeemed != o.PointsRedeemed {
		e.t.Errorf("đơn bị đổi: version %d tổng %d điểm %d", g.Version, g.GrandTotal, g.PointsRedeemed)
	}
	e.wantPoints("lần sửa bị từ chối", points)
}

// Đơn có dòng cấm mã: mã chỉ vào dòng được áp, điểm chia theo tiền còn lại của mọi dòng; tổng chia đúng từng đồng, không dòng
// nào âm. Không có dòng cấm mã thì như pricing.Compute.
func TestPriceWith_BlockedLines(t *testing.T) {
	t.Parallel()
	rapid.Check(t, func(t *rapid.T) {
		n := rapid.IntRange(1, 5).Draw(t, "lines")
		in := pricing.Input{ShippingFee: rapid.Int64Range(0, 50000).Draw(t, "fee")}
		var goods int64
		for i := range n {
			l := pricing.Line{Key: i, Qty: rapid.Int64Range(1, 3).Draw(t, "qty"), UnitPrice: rapid.Int64Range(0, 9999).Draw(t, "price")}
			in.Lines = append(in.Lines, l)
			goods += l.Qty * l.UnitPrice
		}
		in.OrderDiscount = rapid.Int64Range(0, goods).Draw(t, "orderDiscount")
		before, err := pricing.Compute(in)
		if err != nil {
			t.Fatal(err)
		}
		bases, sum := make([]int64, n), int64(0)
		for i := range bases {
			if rapid.Bool().Draw(t, "allowed") {
				bases[i] = before.Lines[i].Net
				sum += bases[i]
			}
		}
		in.CouponDiscount = rapid.Int64Range(0, sum).Draw(t, "coupon")
		in.PointsDiscount = rapid.Int64Range(0, goods-in.OrderDiscount-in.CouponDiscount).Draw(t, "points")
		got, err := order.PriceWith(in, before, bases)
		if err != nil {
			t.Fatal(err)
		}
		var alloc, net int64
		for i, l := range got.Lines {
			if l.Net < 0 || l.Allocated < before.Lines[i].Allocated || l.Net != l.Base-l.Allocated {
				t.Fatalf("dòng %d: %+v, trước mã %+v", i, l, before.Lines[i])
			}
			alloc, net = alloc+l.Allocated, net+l.Net
		}
		if alloc != in.OrderDiscount+in.CouponDiscount+in.PointsDiscount || net != got.GrandTotal-got.ShippingFee {
			t.Fatalf("chia %d, còn %d, tổng %+v", alloc, net, got)
		}
	})
}

// Database nhận đơn có điểm; phần chia về dòng hay tổng giảm lệch 1 đồng, hoặc có điểm mà không có tiền giảm: từ chối.
func TestOrderTotals_WithPoints(t *testing.T) {
	t.Parallel()
	e := newRedeemEnv(t, 300)
	o := e.order(1, 100)
	wantMoney(t, "đơn có điểm", o, 100, 10000, 240000)
	for name, c := range map[string]struct{ sql, constraint string }{
		"chia thiếu 1 đồng": {`UPDATE ord.order_items SET allocated_order_discount = allocated_order_discount - 1,
			net_amount = net_amount + 1 WHERE order_id = $1`, "check_order_totals"},
		"tiền điểm lệch 1 đồng": {`UPDATE ord.orders SET points_discount = points_discount + 1 WHERE id = $1`, "orders_discount_sum_check"},
		"điểm không có tiền giảm": {
			`UPDATE ord.orders SET points_discount = 0, coupon_discount = 10000 WHERE id = $1`,
			"orders_points_pair_check",
		},
	} {
		err := e.app(func(tx pgx.Tx) error {
			_, err := tx.Exec(t.Context(), c.sql, o.ID)
			return err //nolint:wrapcheck // test
		})
		if pe, ok := errors.AsType[*pgconn.PgError](err); !ok || pe.Code != "23514" || pe.ConstraintName != c.constraint {
			t.Errorf("%s: %v, mong %s", name, err, c.constraint)
		}
	}
}

// Tạo đơn tiêu điểm: tiền giảm vào tổng giảm, tổng đơn, thu hộ, dòng đơn; khách bị trừ đúng số; sổ có một dòng redeem.
func TestRedeem_Create(t *testing.T) {
	t.Parallel()
	e := newRedeemEnv(t, 600)
	o := e.order(1, 500)
	wantMoney(t, "đúng 20%", o, 500, 50000, 200000)
	if o.DiscountTotal != 50000 || o.CouponDiscount != 0 {
		t.Errorf("tổng giảm %d, mã %d", o.DiscountTotal, o.CouponDiscount)
	}
	e.wantPoints("sau khi tạo", 100)
	if n := e.count(`SELECT count(*) FROM promotion.point_entries WHERE order_id = $1 AND kind = 'redeem' AND points = -500
		AND customer_id = $2`, o.ID, e.cust); n != 1 {
		t.Errorf("%d dòng redeem, mong 1", n)
	}
}

func TestRedeem_BelowMin(t *testing.T) {
	t.Parallel()
	e := newRedeemEnv(t, 600)
	if _, err := e.createM2(e.input(1, 99)); !errors.Is(err, promotion.ErrPointsBelowMin) {
		t.Fatalf("99 điểm: %v", err)
	}
	e.wantPoints("bị từ chối", 600)
}

// Trần tính trên tiền hàng sau chiết khấu và mã giảm giá.
func TestRedeem_OverLimit(t *testing.T) {
	t.Parallel()
	e := newRedeemEnv(t, 1000)
	_, err := e.createM2(e.input(1, 501))
	wantOverLimit(t, "hơn 1 điểm", err, 500)
	cid := e.coupon(sale10("SALE10", 0))
	in := e.input(1, 451) // 250.000 - 25.000 chiết khấu - 22.500 mã = 202.500 → 405 điểm
	in.CouponCode, in.OrderDiscount = "SALE10", 25000
	_, err = e.createM2(in)
	wantOverLimit(t, "sau chiết khấu và mã", err, 405)
	if n := e.usedCount(cid); n != 0 {
		t.Errorf("đơn bị từ chối vẫn dùng %d lượt mã", n)
	}
	in.IdempotencyKey, in.PointsRedeemed = uuid.New(), 405
	wantMoney(t, "đúng trần sau mã", e.mustCreateM2(in).Order, 405, 40500, 162000)
	e.wantPoints("một đơn đạt", 595)
}

func TestRedeem_Insufficient(t *testing.T) {
	t.Parallel()
	e := newRedeemEnv(t, 150)
	_, err := e.createM2(e.input(1, 200))
	wantShort(t, "tiêu 200 khi có 150", err, 150)
	if n := e.count(`SELECT count(*) FROM ord.orders`); n != 0 {
		t.Errorf("đơn bị từ chối vẫn được tạo: %d", n)
	}
	e.wantPoints("bị từ chối", 150)
}

func TestRedeem_Disabled(t *testing.T) {
	t.Parallel()
	e := newRedeemEnv(t, 300)
	e.loyalty(func(s *promotion.LoyaltySettings) { s.Enabled = false })
	if _, err := e.createM2(e.input(1, 100)); !errors.Is(err, promotion.ErrPointsDisabled) {
		t.Fatalf("chương trình tắt: %v", err)
	}
}

// Khách mới tạo cùng đơn chưa có điểm: từ chối. Số điểm âm hay quá trần của hợp đồng: đầu vào sai.
func TestRedeem_NoCustomer(t *testing.T) {
	t.Parallel()
	e := newRedeemEnv(t, 0)
	in := e.m2Input(0, ln(e.shirt, 1, 0))
	in.PointsRedeemed = 100
	_, err := e.createM2(in)
	wantShort(t, "khách mới", err, 0)
	for _, n := range []int{-1, promotion.MaxRedeemPoints + 1} {
		if _, err := e.createM2(e.input(1, n)); !errors.Is(err, order.ErrInvalidInput) {
			t.Errorf("%d điểm: %v, mong ErrInvalidInput", n, err)
		}
	}
}

// Hai hồ sơ đã gộp dùng chung điểm: trừ hồ sơ của đơn trước rồi tới hồ sơ kia; hủy đơn thì điểm về đúng từng hồ sơ.
func TestRedeem_GroupBalance(t *testing.T) {
	t.Parallel()
	e := newRedeemEnv(t, 100)
	_, other := e.twoCustomers()
	e.give(other, 100)
	if err := e.mergeInto(other, e.cust); err != nil {
		t.Fatal(err)
	}
	o := e.order(1, 150)
	if a, b := e.ownPoints(e.cust), e.ownPoints(other); a != 0 || b != 50 {
		t.Fatalf("sau khi tiêu 150: %d và %d, mong 0 và 50", a, b)
	}
	e.mustCancel(o)
	if a, b := e.ownPoints(e.cust), e.ownPoints(other); a != 100 || b != 100 {
		t.Errorf("sau khi hủy: %d và %d, mong 100 và 100", a, b)
	}
}

// Hai đơn cùng tiêu 300 khi khách có 400: đúng một đơn thành công, số dư không âm.
func TestRedeem_Parallel(t *testing.T) {
	t.Parallel()
	e := newRedeemEnv(t, 400)
	errs := make([]error, 2)
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i := range errs {
		in := e.input(1, 300)
		wg.Go(func() { <-start; _, errs[i] = e.createM2(in) })
	}
	close(start)
	wg.Wait()
	failed := errs[0]
	if failed == nil {
		failed = errs[1]
	} else if errs[1] != nil {
		t.Fatalf("cả hai đơn hỏng: %v; %v", errs[0], errs[1])
	}
	wantShort(t, "đơn đến sau", failed, 100)
	e.wantPoints("một đơn đạt", 100)
	if n := e.count(`SELECT count(*) FROM ord.orders`); n != 1 {
		t.Errorf("%d đơn, mong 1", n)
	}
}

// Sửa bớt điểm: trả phần chênh; bỏ hẳn (0) thì trả hết và tổng về như không tiêu.
func TestRedeem_EditLower(t *testing.T) {
	t.Parallel()
	e := newRedeemEnv(t, 400)
	o := e.order(1, 300)
	for _, c := range []struct {
		points, left    int
		discount, total int64
	}{{100, 300, 10000, 240000}, {0, 400, 0, 250000}} {
		res, err := e.setPoints(o, c.points)
		if err != nil {
			t.Fatal(err)
		}
		o = res.Order
		wantMoney(t, "sửa bớt", o, c.points, c.discount, c.total)
		if len(res.Fields) != 1 || res.Fields[0] != order.EditFieldPoints {
			t.Errorf("trường đổi: %v", res.Fields)
		}
		e.wantPoints("sửa bớt", c.left)
	}
}

// Sửa thêm điểm: trừ phần chênh; quá số đang có thì từ chối, đơn và điểm còn nguyên.
func TestRedeem_EditHigher(t *testing.T) {
	t.Parallel()
	e := newRedeemEnv(t, 350)
	res, err := e.setPoints(e.order(1, 100), 300)
	if err != nil {
		t.Fatal(err)
	}
	wantMoney(t, "sửa thêm", res.Order, 300, 30000, 220000)
	e.wantPoints("sửa thêm", 50)
	_, err = e.setPoints(res.Order, 400)
	wantShort(t, "quá số đang có", err, 50)
	e.wantUntouched(res.Order, 50)
}

// Bớt món làm số điểm quá trần: từ chối kèm số tối đa. Thêm món hay sửa chỗ khác: giữ đúng tiền giảm đã chốt dù cài đặt đã đổi.
func TestRedeem_EditItemsBreaksLimit(t *testing.T) {
	t.Parallel()
	e := newRedeemEnv(t, 800)
	o := e.order(2, 800)
	line := o.Items[0]
	_, err := e.editOrder(o.ID, order.EditInput{Version: o.Version, Lines: editLines(editKeep(line, 1, 0))}, e.actor)
	wantOverLimit(t, "bớt một áo", err, 500)
	e.wantUntouched(o, 0)
	e.loyalty(func(s *promotion.LoyaltySettings) { s.Enabled, s.RedeemValue = false, 500 })
	o = e.mustEdit(o.ID, order.EditInput{Version: o.Version, CarrierNote: editPtr("gọi trước khi giao")}, e.actor)
	wantMoney(t, "sửa ghi chú", o, 800, 80000, 420000)
	o = e.mustEdit(o.ID, order.EditInput{Version: o.Version, Lines: editLines(editKeep(line, 3, 0))}, e.actor)
	wantMoney(t, "thêm một áo", o, 800, 80000, 670000)
	e.wantPoints("số điểm không đổi", 0)
}

// Shop hạ trần 20% xuống 10%: đơn đang tiêu đúng 20% vẫn thêm món được, tiền giảm giữ nguyên; bớt món thì kiểm theo trần mới
// và báo số điểm gửi lại được nhận (400.000 × 10% ÷ 200 đồng = 200 điểm).
func TestRedeem_EditAfterLimitLowered(t *testing.T) {
	t.Parallel()
	e := newRedeemEnv(t, 1000)
	small := e.variant(150000, 10)
	o := e.order(2, 1000)
	e.loyalty(func(s *promotion.LoyaltySettings) { s.MaxRedeemPct, s.RedeemValue = 10, 200 })
	shirt := editKeep(o.Items[0], 2, 0)
	o = e.mustEdit(o.ID, order.EditInput{Version: o.Version, Lines: editLines(shirt, editAdd(small, 1, 0))}, e.actor)
	wantMoney(t, "thêm món", o, 1000, 100000, 550000)
	e.wantPoints("thêm món", 0)
	fewer := editLines(editKeep(o.Items[0], 1, 0), editKeep(itemOf(t, o, small), 1, 0))
	_, err := e.editOrder(o.ID, order.EditInput{Version: o.Version, Lines: fewer}, e.actor)
	wantOverLimit(t, "bớt món", err, 200)
	e.wantUntouched(o, 0)
	in := order.EditInput{Version: o.Version, Lines: fewer, PointsRedeemed: editPtr(200)}
	wantMoney(t, "gửi lại số được báo", e.mustEdit(o.ID, in, e.actor), 200, 40000, 360000)
	e.wantPoints("trả phần chênh", 800)
}

// Thêm mã làm trần thấp xuống: từ chối, mã không mất lượt; bớt điểm cùng lần sửa thì được.
func TestRedeem_EditCouponBreaksLimit(t *testing.T) {
	t.Parallel()
	e := newRedeemEnv(t, 500)
	cid := e.coupon(sale10("SALE10", 0))
	o := e.order(1, 500)
	in := order.EditInput{Version: o.Version, CouponCode: editPtr("SALE10")}
	_, err := e.editOrder(o.ID, in, e.actor)
	wantOverLimit(t, "thêm mã", err, 450)
	e.wantUntouched(o, 0)
	if n := e.usedCount(cid); n != 0 {
		t.Errorf("mã bị dùng %d lượt", n)
	}
	in.PointsRedeemed = editPtr(450)
	wantMoney(t, "thêm mã, bớt điểm", e.mustEdit(o.ID, in, e.actor), 450, 45000, 180000)
	e.wantPoints("bớt 50 điểm", 50)
}

// Đơn đã gửi hãng: không đổi được điểm tiêu.
func TestRedeem_EditLockedAfterShipment(t *testing.T) {
	t.Parallel()
	e := newRedeemEnv(t, 400)
	o := e.order(1, 300)
	if err := e.attachBy(o.ID, uuid.New()); err != nil {
		t.Fatal(err)
	}
	o = e.get(o.ID)
	if _, err := e.setPoints(o, 100); !errors.Is(err, order.ErrLockedByShipment) {
		t.Fatalf("sửa điểm khi có vận đơn: %v", err)
	}
	e.wantUntouched(o, 100)
}

// Hủy đơn, đơn nháp hết hạn (cả lô): trả hết điểm một lần, kể cả khi chương trình đã tắt; tiền giảm trên đơn giữ nguyên.
func TestRedeem_Cancel(t *testing.T) {
	t.Parallel()
	e := newRedeemEnv(t, 700)
	o := e.order(1, 300)
	for range 2 {
		in := e.input(1, 200)
		in.Intent = order.IntentDraft
		e.mustCreateM2(in)
	}
	e.wantPoints("ba đơn", 0)
	e.loyalty(func(s *promotion.LoyaltySettings) { s.Enabled = false })
	wantMoney(t, "đơn hủy", e.mustCancel(o), 300, 30000, 220000)
	e.wantPoints("sau khi hủy", 300)
	if n, err := e.expire(e.now().Add(25*time.Hour), 200); err != nil || n != 2 {
		t.Fatalf("nháp hết hạn: %d %v", n, err)
	}
	e.wantPoints("nháp hết hạn", 700)
	if n := e.count(`SELECT count(*) FROM promotion.point_entries WHERE kind = 'redeem_release' AND cause = 'cancelled'`); n != 3 {
		t.Errorf("%d dòng trả điểm vì hủy, mong 3", n)
	}
}

// Kho nhận kiện hãng hoàn: điểm về đúng hồ sơ đã tiêu.
func TestRedeem_CarrierReturn(t *testing.T) {
	t.Parallel()
	e := newRedeemEnv(t, 300)
	id, shipment := e.order(1, 300).ID, uuid.New()
	if err := e.attachBy(id, shipment); err != nil {
		t.Fatal(err)
	}
	e.mustOnEvent(id, shipment, order.StepPickedUp, true)
	back := e.openCarrierReturn(id, shipment)
	e.wantPoints("hàng đang hoàn", 0)
	e.mustReceiveQty(back, fullBack(e.get(id))...)
	e.wantPoints("kho đã nhận", 300)
	if n := e.count(`SELECT count(*) FROM promotion.point_entries WHERE kind = 'redeem_release' AND cause = 'carrier_return'`); n != 1 {
		t.Errorf("%d dòng trả điểm vì hãng hoàn, mong 1", n)
	}
}

// Khách trả hàng sau khi nhận: tiền hoàn theo số đã trả sau điểm, không trả lại điểm đã tiêu.
func TestRedeem_CustomerReturnKeeps(t *testing.T) {
	t.Parallel()
	e := newRedeemEnv(t, 300)
	o := e.markDelivered(e.order(1, 300).ID)
	r := e.mustReturn(o.ID, custReturn(rl(o.Items[0].ID, 1)))
	if r.RefundAmount != 220000 {
		t.Errorf("tiền hoàn %d, mong 220000", r.RefundAmount)
	}
	e.mustReceive(r, receiveAll(r, order.ConditionSellable)...)
	e.wantPoints("khách trả hàng", 0)
}

// Hủy rồi mở lại hai vòng: tiêu lại đúng số cũ, tiền không đổi, không ghi là nhân viên sửa tay.
func TestReopen_Points(t *testing.T) {
	t.Parallel()
	e := newRedeemEnv(t, 300)
	o := e.order(1, 300)
	for range 2 {
		c := e.mustCancel(o)
		e.wantPoints("đã hủy", 300)
		o = e.mustReopen(c)
		wantMoney(t, "mở lại", o, 300, 30000, 220000)
		e.wantPoints("mở lại", 0)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders WHERE id = $1 AND edited_fields = '{}'`, o.ID); n != 1 {
		t.Error("mở lại đúng số điểm cũ mà đơn bị ghi là đã sửa tay")
	}
}

// Khách đã dùng hết điểm: từ chối, đơn còn nguyên; bỏ tiêu điểm thì mở được, tổng tăng đúng phần giảm. Hủy, mở lại lần nữa
// không tiêu lại.
func TestReopen_PointsGone(t *testing.T) {
	t.Parallel()
	e := newRedeemEnv(t, 300)
	c := e.mustCancel(e.order(1, 300))
	e.give(e.cust, -250)
	_, err := e.reopen(c)
	wantShort(t, "điểm đã hết", err, 50)
	e.wantStillCancelled(c)
	o, err := e.reopenAt(c.ID, order.ReopenInput{Version: c.Version, DropPoints: true})
	if err != nil {
		t.Fatalf("bỏ điểm: %v", err)
	}
	wantMoney(t, "bỏ điểm", o, 0, 0, 250000)
	wantMoney(t, "mở lại lần nữa", e.mustReopen(e.mustCancel(o)), 0, 0, 250000)
	e.wantPoints("bỏ điểm", 50)
}

// Gửi lại cùng khóa: trả đơn cũ, không trừ lần hai; cùng khóa mà khác số điểm thì từ chối.
func TestRedeem_Idempotent(t *testing.T) {
	t.Parallel()
	e := newRedeemEnv(t, 700)
	in := e.input(1, 300)
	first := e.mustCreateM2(in).Order
	if again := e.mustCreateM2(in).Order; again.ID != first.ID {
		t.Fatalf("gửi lại tạo đơn khác: %s, %s", first.ID, again.ID)
	}
	e.wantPoints("gửi lại", 400)
	in.PointsRedeemed = 200
	if _, err := e.createM2(in); !errors.Is(err, order.ErrDuplicateOrder) {
		t.Errorf("khác số điểm: %v", err)
	}
}

// Thân transaction chạy lại sau khi lùi, hay đặt cùng số điểm nhiều lần trong một transaction: chỉ trừ một lần.
func TestRedeem_RetryTx(t *testing.T) {
	t.Parallel()
	e := newRedeemEnv(t, 400)
	in, stop := e.input(1, 300), errors.New("lùi")
	if err := e.app(func(tx pgx.Tx) error {
		if _, err := e.writer().Create(t.Context(), tx, in, e.actor, e.now()); err != nil {
			return err //nolint:wrapcheck // test
		}
		return stop
	}); !errors.Is(err, stop) {
		t.Fatal(err)
	}
	e.wantPoints("lần lùi", 400)
	o := e.mustCreateM2(in).Order
	if err := e.app(func(tx pgx.Tx) error {
		for range 2 {
			if d, err := promotion.SetOrderRedeem(t.Context(), tx, promotion.RedeemInput{
				OrderID: o.ID, CustomerID: e.cust, Points: 300, GoodsAfterDiscounts: 250000,
			}); err != nil || d != 30000 {
				return errors.Join(errors.New("đặt lại số điểm"), err)
			}
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	e.wantPoints("đặt lại cùng số", 100)
}

// wantNoDeadlock trả hàm gọi sau khi chạy xong các việc song song: database thử (riêng của test này) có thêm deadlock thì
// test đỏ. Phải đếm ở pg_stat_database vì db.RetryTx tự chạy lại khi gặp 40P01, các việc vẫn xong không lỗi. Pool của
// crm_app được đóng hết kết nối trước khi đọc: backend thoát là đẩy số liệu còn giữ, không sót deadlock ở vòng cuối.
func (e *orderEnv) wantNoDeadlock() (check func()) {
	e.t.Helper()
	const q = `SELECT deadlocks::int FROM pg_stat_database WHERE datname = current_database()`
	before := e.staff.Count(e.t, q)
	return func() {
		e.t.Helper()
		e.staff.App.Pool.Reset()
		time.Sleep(1500 * time.Millisecond) // chờ các backend thoát hẳn
		if after := e.staff.Count(e.t, q); after != before {
			e.t.Fatalf("pg_stat_database.deadlocks %d → %d", before, after)
		}
	}
}

// together chạy các việc do cùng lúc, đòi mọi việc xong không lỗi. Deadlock được chạy lại nên không hiện ở đây: xem
// wantNoDeadlock.
func together(t *testing.T, what string, do ...func() error) {
	t.Helper()
	errs := make([]error, len(do))
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i, fn := range do {
		wg.Go(func() { <-start; errs[i] = fn() })
	}
	close(start)
	wg.Wait()
	if err := errors.Join(errs...); err != nil {
		t.Fatalf("%s: %v", what, err)
	}
}

// Không deadlock: tạo đơn tiêu điểm, sửa điểm của đơn khác, hủy đơn khác và tặng, trừ tay của cùng khách chạy song song.
// Sửa, hủy giữ số dư điểm rồi mới chạm dòng khách (khóa ngoại của sổ điểm), tạo đơn thì ngược lại: khóa khách của đường tạo
// mà là FOR UPDATE thì hai bên chờ nhau.
func TestRedeem_LockOrder(t *testing.T) {
	t.Parallel()
	e := newRedeemEnv(t, 100000)
	edited, last := e.order(1, 100), e.order(1, 100)
	check := e.wantNoDeadlock()
	for i := range 100 {
		in, points := e.input(1, 100), 100+100*(1+i%2)
		var created order.CreateResult
		var res order.EditResult
		together(t, "tạo, sửa, hủy, tặng, trừ",
			func() (err error) { created, err = e.createM2(in); return err },
			func() (err error) { res, err = e.setPoints(edited, points); return err },
			func() error { _, err := e.cancel(last); return err },
			func() error { return e.adjust(e.cust, 50) },
			func() error { return e.adjust(e.cust, -50) })
		edited, last = res.Order, created.Order
	}
	check()
	e.wantPoints("đơn sửa và đơn cuối còn giữ điểm", 100000-edited.PointsRedeemed-last.PointsRedeemed)
}

// Không deadlock với khách đã gộp: sửa đơn trừ điểm hồ sơ của đơn (mã lớn) rồi hồ sơ kia (mã nhỏ), song song với việc tính
// lại chỉ số khóa cả nhóm theo mã tăng dần.
func TestRedeem_LockOrderGroup(t *testing.T) {
	t.Parallel()
	e := newRedeemEnv(t, 0)
	low, high := e.twoCustomers()
	if bytes.Compare(low[:], high[:]) > 0 {
		low, high = high, low
	}
	e.cust = high
	e.give(low, 100)
	e.give(high, 100)
	if err := e.mergeInto(low, high); err != nil {
		t.Fatal(err)
	}
	stats := func() error {
		return e.app(func(tx pgx.Tx) error { return customerWriter().RecomputeStats(t.Context(), tx, high, e.now()) })
	}
	o := e.order(1, 0)
	check := e.wantNoDeadlock()
	for i := range 100 {
		points := 200 * (1 - i%2)
		together(t, "sửa điểm, tính chỉ số", stats, stats, func() error {
			res, err := e.setPoints(o, points)
			o = res.Order
			return err
		})
	}
	check()
	if a, b := e.ownPoints(low), e.ownPoints(high); a != 100 || b != 100 {
		t.Errorf("trả hết điểm: %d và %d, mong 100 và 100", a, b)
	}
}

// earned ghi sẵn 1 điểm đã cộng nhờ đơn id, để lần consumer điểm chạy sau đó phải trừ lại (đơn chưa giao thành công).
func (e redeemEnv) earned(id uuid.UUID) {
	e.t.Helper()
	if err := e.app(func(tx pgx.Tx) error {
		for _, q := range []string{
			`UPDATE promotion.point_accounts SET balance = balance + 1 WHERE customer_id = $2 AND $1::uuid IS NOT NULL`,
			`INSERT INTO promotion.point_entries (tenant_id, customer_id, order_id, kind, points, earn_unit, multiplier_pct)
				SELECT tenant_id, $2::uuid, id, 'earn', 1, 10000, 100 FROM ord.orders WHERE id = $1`,
		} {
			if _, err := tx.Exec(e.t.Context(), q, id, e.cust); err != nil {
				return err //nolint:wrapcheck // test
			}
		}
		return nil
	}); err != nil {
		e.t.Fatal(err)
	}
}

// settle chạy consumer điểm thật (như cmd/crm đăng ký) cho đơn id.
func (e redeemEnv) settle(id uuid.UUID) error {
	c := promotion.Background(background.Deps{Now: e.now}, order.Hold).Consumers[0]
	return e.app(func(tx pgx.Tx) error {
		return c.Handle(e.t.Context(), events.StoredEvent{Topic: "order.updated", AggregateID: id.String()}, tx)
	})
}

// Không deadlock trên cùng một đơn: sửa điểm, hủy, mở lại, kho nhận hàng hoàn chạy song song với consumer điểm đang
// trừ lại điểm của đơn đó. Bỏ order.Hold trong consumer thì số deadlock của database tăng.
func TestRedeem_LockOrderSameOrder(t *testing.T) {
	t.Parallel()
	e := newRedeemEnv(t, 1000)
	const rounds = 50
	check := e.wantNoDeadlock()
	for range rounds {
		o := e.order(1, 100)
		id := o.ID // consumer chạy song song với việc gán lại o
		race := func(what string, do func() error) {
			t.Helper()
			e.earned(id)
			together(t, what, func() error { return e.settle(id) }, do)
		}
		race("sửa điểm", func() error {
			res, err := e.setPoints(o, 200)
			o = res.Order
			return err
		})
		race("hủy", func() (err error) { o, err = e.cancel(o); return err })
		race("mở lại", func() (err error) { o, err = e.reopen(o); return err })
		shipment := uuid.New()
		if err := e.attachBy(o.ID, shipment); err != nil {
			t.Fatal(err)
		}
		e.mustOnEvent(o.ID, shipment, order.StepPickedUp, true)
		back, lines := e.openCarrierReturn(o.ID, shipment), fullBack(o)
		race("kho nhận hàng hoàn", func() error { _, err := e.receiveQty(back, lines...); return err })
	}
	check()
	e.wantPoints("trả hết điểm tiêu, trừ lại hết điểm đã cộng", 1000)
	if n := e.count(`SELECT count(*) FROM promotion.point_entries WHERE kind = 'earn_reversal' AND points = -1`); n != 4*rounds {
		t.Errorf("consumer trừ lại %d lần, mong %d", n, 4*rounds)
	}
}

// Không deadlock trên cùng một đơn: tạo phiếu đổi hàng (đơn thay thế khóa khách) song song với consumer điểm của đơn gốc
// (khách → đơn). Đơn 50 áo đã giao, mỗi vòng đổi một áo.
func TestCreateReturn_ExchangeLockOrderWithPoints(t *testing.T) {
	t.Parallel()
	e := newRedeemEnv(t, 1000)
	const rounds = 50
	o := e.markDelivered(e.order(rounds, 0).ID)
	e.earned(o.ID)
	check := e.wantNoDeadlock()
	for range rounds {
		repl := e.input(1, 0)
		in := order.CreateReturnInput{
			Kind: order.ReturnExchange, Lines: []order.ReturnLineInput{rl(o.Items[0].ID, 1)}, Replacement: &repl,
		}
		together(t, "tạo phiếu đổi",
			func() error { return e.settle(o.ID) },
			func() error { _, err := e.createReturn(o.ID, in); return err })
	}
	check()
	e.wantPoints("1000 điểm sẵn có, 1250 điểm của đơn 12.500.000", 2250)
	if n := e.count(`SELECT count(*) FROM ord.returns r JOIN ord.orders n ON n.id = r.replacement_order_id
		WHERE r.order_id = $1 AND n.order_type = 'exchange' AND n.customer_id = $2`, o.ID, e.cust); n != rounds {
		t.Errorf("%d phiếu đổi có đơn thay thế, mong %d", n, rounds)
	}
}

// Dòng chiến dịch cấm mã vẫn nhận phần điểm: áo 160.000 sau chiến dịch, quần 100.000 trừ mã 10.000; 100 điểm (10.000 đồng)
// chia 6.400 và 3.600.
func TestRedeem_BlockedCouponLine(t *testing.T) {
	t.Parallel()
	e := newStaffCampEnv(t, false)
	e.loyalty(func(*promotion.LoyaltySettings) {})
	cust, _ := e.twoCustomers()
	e.give(cust, 200)
	e.quoteCoupon(promotion.CouponInput{Code: "GIAM10", DiscountKind: promotion.KindPercent, Value: 1000})
	in := e.m2Input(0, e.la(1, 40000), ln(e.b, 1, 0))
	in.Customer.FullName, in.Customer.CustomerID = "", &cust
	in.CouponCode, in.PointsRedeemed = "GIAM10", 100
	o := e.mustCreateNow(in)
	check := func(what string, o order.Order, a, b int64) {
		t.Helper()
		if x, y := itemOf(t, o, e.a).NetAmount, itemOf(t, o, e.b).NetAmount; x != a || y != b || o.GrandTotal != a+b {
			t.Fatalf("%s: %d và %d, tổng %d; mong %d và %d", what, x, y, o.GrandTotal, a, b)
		}
	}
	check("tạo", o, 153600, 86400)
	points := 200
	res, err := e.editOrder(o.ID, order.EditInput{Version: o.Version, PointsRedeemed: &points}, e.actor)
	if err != nil {
		t.Fatal(err)
	}
	check("sửa lên 200 điểm", res.Order, 147200, 82800)
}

// Báo giá của website không có điểm: bật chương trình không đổi số nào.
func TestWebQuote_Unchanged(t *testing.T) {
	t.Parallel()
	e := newQuoteEnv(t)
	_, vs := e.product(3, 125000)
	cart := order.WebQuoteInput{ShippingFee: 25000, Lines: []order.WebLine{wl(vs[0], 3, 125000)}}
	before := e.mustQuote(cart)
	e.loyalty(func(s *promotion.LoyaltySettings) { s.MinRedeem = 1 })
	after := e.mustQuote(cart)
	if before.GrandTotal != 400000 || after.GrandTotal != 400000 || before.Fingerprint != after.Fingerprint {
		t.Errorf("báo giá đổi: %+v → %+v", before, after)
	}
}
