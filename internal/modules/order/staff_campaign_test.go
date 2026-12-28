package order_test

import (
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/modules/promotion"
	"elimaz.com.vn/crm/internal/queries"
)

// KM-5: giá chiến dịch ở đơn nhân viên lên. Dữ liệu chung: áo A 200.000 giảm 20 % (40.000 mỗi cái), quần B 100.000 không
// giảm. Mọi lần gọi ở e.now (giờ thật, chiến dịch chạy từ 1 giờ trước tới 7 ngày sau).

type staffCampEnv struct {
	*webEnv
	pa   uuid.UUID
	a, b uuid.UUID
	c    promotion.WebCampaign
}

func newStaffCampEnv(t *testing.T, allowCoupon bool) staffCampEnv {
	t.Helper()
	e := newWebEnv(t)
	pa, va := e.product(20, 200000)
	_, vb := e.product(20, 100000)
	out := staffCampEnv{webEnv: e, pa: pa, a: va[0], b: vb[0]}
	out.c = out.staffCampaign(20, allowCoupon, pa)
	return out
}

// staffCampaign bật chiến dịch percent % áp mọi đơn cho các mẫu products.
func (e staffCampEnv) staffCampaign(percent int, allowCoupon bool, products ...uuid.UUID) promotion.WebCampaign {
	e.t.Helper()
	return e.enableCampaign(promotion.WebCampaignInput{
		Name: fmt.Sprintf("Mọi đơn %d%%", percent), Percent: percent, Scope: promotion.ScopeProducts, TargetIDs: products,
		AllowCoupon: allowCoupon, AppliesTo: promotion.AppliesAllOrders,
		StartsAt: e.now.Add(-time.Hour), EndsAt: e.now.Add(7 * 24 * time.Hour),
	})
}

func (e staffCampEnv) pause(c promotion.WebCampaign) {
	e.t.Helper()
	e.exec(`UPDATE promotion.web_campaigns SET state = 'paused' WHERE id = $1`, c.ID)
}

func claimOf(c promotion.WebCampaign, unit int64) *order.CampaignClaim {
	return &order.CampaignClaim{ID: c.ID, UnitDiscount: unit}
}

// la là dòng q áo A nêu chiến dịch e.c giảm unit mỗi cái.
func (e staffCampEnv) la(q int32, unit int64) order.LineInput {
	return order.LineInput{VariantID: e.a, Quantity: q, Campaign: claimOf(e.c, unit)}
}

func (e staffCampEnv) createNow(in order.CreateInput) (order.CreateResult, error) {
	var res order.CreateResult
	err := e.app(func(tx pgx.Tx) error {
		var err error
		res, err = e.writer().Create(e.t.Context(), tx, in, e.actor, e.now)
		return err //nolint:wrapcheck // test
	})
	return res, err
}

func (e staffCampEnv) mustCreateNow(in order.CreateInput) order.Order {
	e.t.Helper()
	res, err := e.createNow(in)
	if err != nil {
		e.t.Fatalf("tạo đơn: %v", err)
	}
	return e.read(res.Order.ID)
}

func (e staffCampEnv) read(id uuid.UUID) order.Order {
	e.t.Helper()
	d, err := e.detail(e.seller, id)
	if err != nil {
		e.t.Fatal(err)
	}
	return d.Order
}

// editAt sửa đơn id lúc at với version hiện tại.
func (e staffCampEnv) editAt(id uuid.UUID, in order.EditInput, at time.Time) (order.Order, error) {
	in.Version = e.get(id).Version
	if err := e.app(func(tx pgx.Tx) error {
		_, err := e.writer().Edit(e.t.Context(), tx, e.seller, id, in, e.actor, at)
		return err //nolint:wrapcheck // test
	}); err != nil {
		return order.Order{}, err
	}
	return e.read(id), nil
}

func (e staffCampEnv) mustEditAt(id uuid.UUID, at time.Time, lines ...order.EditLine) order.Order {
	e.t.Helper()
	o, err := e.editAt(id, order.EditInput{Lines: &lines}, at)
	if err != nil {
		e.t.Fatalf("sửa đơn: %v", err)
	}
	return o
}

// keepCamp giữ dòng it, số lượng q, nêu lại chiến dịch đang lưu.
func keepCamp(it order.Item, q int32) order.EditLine {
	l := editKeep(it, q, 0)
	l.Campaign = it.Campaign.Claim()
	return l
}

// wantLine: dòng của biến thể v có giảm dòng discount và chiến dịch camp giảm unit mỗi cái (camp rỗng: không có dấu).
func wantLine(t *testing.T, step string, o order.Order, v uuid.UUID, discount int64, camp uuid.UUID, unit int64) {
	t.Helper()
	it := itemOf(t, o, v)
	var got uuid.UUID
	var gotUnit int64
	if it.Campaign != nil {
		got, gotUnit = it.Campaign.ID, it.Campaign.UnitDiscount
	}
	if it.LineDiscount != discount || got != camp || gotUnit != unit {
		t.Fatalf("%s: giảm dòng %d, chiến dịch %s giảm %d; mong %d, %s, %d", step, it.LineDiscount, got, gotUnit, discount, camp, unit)
	}
}

func changedLines(t *testing.T, step string, err error) []order.CampaignPrice {
	t.Helper()
	ce, ok := errors.AsType[*order.CampaignChangedError](err)
	if !ok || !errors.Is(err, order.ErrCampaignChanged) {
		t.Fatalf("%s: lỗi %v, mong CampaignChangedError", step, err)
	}
	return ce.Lines
}

// Chiến dịch chỉ website: hỏi giá không thấy, nêu ở đơn nhân viên → campaign_changed không kèm chiến dịch, không tạo đơn;
// website vẫn được giảm. Có cả hai thì đơn nhân viên lấy chiến dịch mọi đơn dù chiến dịch website giảm sâu hơn.
func TestStaffCampaign_WebOnlyIgnored(t *testing.T) {
	t.Parallel()
	e := newStaffCampEnv(t, true)
	pw, vw := e.product(5, 300000)
	web := e.campaign(30, true, pw, e.pa)
	ps := e.quoteStaff(vw[0], e.a, e.b)
	if len(ps) != 3 || ps[0].Campaign != nil || ps[2].Campaign != nil || ps[1].Campaign == nil ||
		ps[1].Campaign.ID != e.c.ID || ps[1].Campaign.UnitDiscount != 40000 || ps[1].ListPrice != 200000 {
		t.Fatalf("hỏi giá: %+v", ps)
	}
	_, err := e.createNow(e.m2Input(0, order.LineInput{VariantID: vw[0], Quantity: 1, Campaign: claimOf(web, 90000)}))
	if ls := changedLines(t, "nêu chiến dịch website", err); len(ls) != 1 || ls[0].VariantID != vw[0] || ls[0].Campaign != nil {
		t.Fatalf("dòng lệch: %+v", ls)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders`); n != 0 {
		t.Fatalf("bị từ chối mà có %d đơn", n)
	}
	q := e.mustQuote(order.WebQuoteInput{Lines: []order.WebLine{wl(vw[0], 1, 300000), wl(e.a, 1, 200000)}})
	if q.Lines[0].CampaignDiscount != 90000 || q.Lines[1].CampaignDiscount != 60000 {
		t.Fatalf("báo giá website: %+v", q.Lines)
	}
}

func (e staffCampEnv) quoteStaff(ids ...uuid.UUID) []order.CampaignPrice {
	e.t.Helper()
	var ps []order.CampaignPrice
	if err := e.app(func(tx pgx.Tx) error {
		var err error
		ps, err = order.QuoteStaffCampaigns(e.t.Context(), tx, e.seller, ids, e.now)
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatal(err)
	}
	return ps
}

// Nêu đúng: ghi giảm dòng, bốn cột chiến dịch; không ghi người duyệt giảm giá (giảm chiến dịch không phải giảm tay). Gửi lại
// cùng khóa trả đúng đơn đó, kể cả khi chiến dịch đã dừng. Không nêu: giá thường, không dính chiến dịch.
func TestStaffCampaign_Create(t *testing.T) {
	t.Parallel()
	e := newStaffCampEnv(t, true)
	big := e.staffCampaign(45, true, e.pa)
	in := e.m2Input(30000, order.LineInput{VariantID: e.a, Quantity: 3, Campaign: claimOf(big, 90000)}, ln(e.b, 1, 0))
	o := e.mustCreateNow(in)
	wantLine(t, "dòng chiến dịch", o, e.a, 270000, big.ID, 90000)
	wantLine(t, "dòng thường", o, e.b, 0, uuid.Nil, 0)
	if o.Subtotal != 700000 || o.LineDiscountTotal != 270000 || o.GrandTotal != 460000 || o.DiscountApprovedBy != nil {
		t.Fatalf("tiền đơn: %+v", o)
	}
	if n := e.count(`SELECT count(*) FROM ord.order_items WHERE order_id = $1 AND web_campaign_id = $2 AND web_campaign_revision = $3
		AND web_campaign_percent = 45 AND web_campaign_discount = 270000 AND NOT no_coupon`, o.ID, big.ID, big.Revision); n != 1 {
		t.Fatalf("cột chiến dịch: %d dòng", n)
	}
	e.pause(big)
	res, err := e.createNow(in)
	if err != nil || !res.Replayed || res.Order.ID != o.ID {
		t.Fatalf("gửi lại cùng khóa: %v %+v", err, res)
	}
	other := in
	other.Lines = []order.LineInput{{VariantID: e.a, Quantity: 3, LineDiscount: 270000}, ln(e.b, 1, 0)}
	if _, err := e.createNow(other); !errors.Is(err, order.ErrDuplicateOrder) {
		t.Fatalf("cùng khóa, giảm tay cùng số tiền: %v", err)
	}
	wantLine(t, "không nêu", e.mustCreateNow(e.m2Input(0, ln(e.a, 1, 0))), e.a, 0, uuid.Nil, 0)
}

// Số tiền giảm nhân viên thấy khác lúc lưu, chiến dịch đã dừng, chiến dịch khác thắng → campaign_changed kèm giá mới của
// đúng các dòng lệch, không tạo đơn, không giữ hàng.
func TestStaffCampaign_Changed(t *testing.T) {
	t.Parallel()
	e := newStaffCampEnv(t, true)
	_, err := e.createNow(e.m2Input(0, e.la(1, 50000), ln(e.b, 1, 0)))
	ls := changedLines(t, "giảm cũ", err)
	if len(ls) != 1 || ls[0].VariantID != e.a || ls[0].ListPrice != 200000 || ls[0].Campaign == nil ||
		ls[0].Campaign.UnitDiscount != 40000 || ls[0].Campaign.Name != e.c.Name {
		t.Fatalf("giá mới: %+v", ls)
	}
	better := e.staffCampaign(30, true, e.pa)
	_, err = e.createNow(e.m2Input(0, e.la(1, 40000)))
	if ls := changedLines(t, "chiến dịch khác thắng", err); ls[0].Campaign == nil || ls[0].Campaign.ID != better.ID {
		t.Fatalf("giá mới: %+v", ls)
	}
	e.pause(better)
	e.pause(e.c)
	_, err = e.createNow(e.m2Input(0, e.la(1, 40000)))
	if ls := changedLines(t, "đã dừng", err); ls[0].Campaign != nil {
		t.Fatalf("giá mới: %+v", ls)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders`); n != 0 || e.balance(e.a).Held != 0 {
		t.Fatalf("%d đơn, giữ %d", n, e.balance(e.a).Held)
	}
}

// Một dòng không vừa giảm chiến dịch vừa giảm tay: nêu chiến dịch kèm giá gõ hay giảm dòng → invalid_input. Gõ giá, giảm
// dòng mà không nêu: theo số nhân viên gõ. Sửa giá hay giảm dòng của dòng có chiến dịch thì mất dấu.
func TestStaffCampaign_ManualWins(t *testing.T) {
	t.Parallel()
	e := newStaffCampEnv(t, true)
	price := int64(150000)
	both, typed := e.la(1, 40000), e.la(1, 40000)
	both.LineDiscount, typed.UnitPrice = 1000, &price
	for name, l := range map[string]order.LineInput{"giảm dòng": both, "giá gõ": typed} {
		if _, err := e.createNow(e.m2Input(0, l)); !errors.Is(err, order.ErrInvalidInput) {
			t.Errorf("chiến dịch kèm %s: %v", name, err)
		}
	}
	wantLine(t, "giảm tay", e.mustCreateNow(e.m2Input(0, ln(e.a, 1, 15000))), e.a, 15000, uuid.Nil, 0)

	o := e.mustCreateNow(e.m2Input(0, e.la(2, 40000)))
	got := e.mustEditAt(o.ID, e.now, editKeep(o.Items[0], 2, 10000))
	wantLine(t, "đổi giảm dòng", got, e.a, 10000, uuid.Nil, 0)
	if n := e.count(`SELECT count(*) FROM ord.order_items WHERE order_id = $1 AND web_campaign_id IS NOT NULL`, o.ID); n != 0 {
		t.Fatalf("còn dấu chiến dịch")
	}
	o = e.mustCreateNow(e.m2Input(0, e.la(2, 40000)))
	l := editKeep(o.Items[0], 2, 0)
	l.UnitPrice = &price
	got = e.mustEditAt(o.ID, e.now, l)
	wantLine(t, "đổi giá", got, e.a, 0, uuid.Nil, 0)
	if got.GrandTotal != 300000 {
		t.Fatalf("tổng sau đổi giá %d", got.GrandTotal)
	}
}

// Dòng của chiến dịch cấm mã nằm ngoài nền mã, cả khi đơn có giảm cấp đơn: giảm đơn 26.000 chia 16.000 / 10.000, mã 10 %
// chỉ tính trên 90.000 còn lại của B. Đơn chỉ có dòng cấm mã → từ chối mã. Sửa đơn mất dấu thì mã tính lại trên cả đơn.
func TestStaffCampaign_NoCoupon(t *testing.T) {
	t.Parallel()
	e := newStaffCampEnv(t, false)
	e.quoteCoupon(promotion.CouponInput{Code: "GIAM10", DiscountKind: promotion.KindPercent, Value: 1000})
	in := e.m2Input(0, e.la(1, 40000), ln(e.b, 1, 0))
	in.CouponCode, in.OrderDiscount = "GIAM10", 26000
	o := e.mustCreateNow(in)
	a, b := itemOf(t, o, e.a), itemOf(t, o, e.b)
	if o.CouponDiscount != 9000 || a.AllocatedOrderDiscount != 16000 || b.AllocatedOrderDiscount != 19000 ||
		a.NetAmount+b.NetAmount != o.GrandTotal || o.GrandTotal != 225000 || a.Campaign == nil || !a.Campaign.NoCoupon {
		t.Fatalf("mã %d, chia %d / %d, tổng %d", o.CouponDiscount, a.AllocatedOrderDiscount, b.AllocatedOrderDiscount, o.GrandTotal)
	}
	only := e.m2Input(0, e.la(1, 40000))
	only.CouponCode = "GIAM10"
	if _, err := e.createNow(only); !errors.Is(err, promotion.ErrCouponRejected) {
		t.Fatalf("đơn chỉ có dòng cấm mã: %v", err)
	}
	fee := int64(15000)
	kept, err := e.editAt(o.ID, order.EditInput{ShippingFee: &fee}, e.now)
	if err != nil || kept.CouponDiscount != 9000 || kept.GrandTotal != 240000 {
		t.Fatalf("sửa phí giữ mã: %v %d %d", err, kept.CouponDiscount, kept.GrandTotal)
	}
	// Cùng số tiền giảm nhưng là giảm tay (đổi giá 200.000 → 160.000): nền mã là 260.000 − 26.000.
	price := int64(160000)
	la := editKeep(a, 1, 0)
	la.UnitPrice = &price
	if got := e.mustEditAt(o.ID, e.now, la, editKeep(b, 1, 0)); got.CouponDiscount != 23400 {
		t.Fatalf("mã sau khi bỏ chiến dịch %d, mong 23400", got.CouponDiscount)
	}
}

// Chiến dịch hết giờ (hay dừng) không đổi giá món đã chốt: sửa địa chỉ, thêm món, gửi lại dòng y nguyên đều giữ giảm cũ.
func TestEditOrder_KeepsCampaignPrice(t *testing.T) {
	t.Parallel()
	e := newStaffCampEnv(t, true)
	o := e.mustCreateNow(e.m2Input(0, e.la(2, 40000)))
	late := e.now.Add(8 * 24 * time.Hour)
	note := "giao giờ hành chính"
	got, err := e.editAt(o.ID, order.EditInput{CarrierNote: &note}, late)
	if err != nil {
		t.Fatal(err)
	}
	wantLine(t, "sửa ghi chú", got, e.a, 80000, e.c.ID, 40000)
	got = e.mustEditAt(o.ID, late, keepCamp(got.Items[0], 2), editAdd(e.b, 1, 0))
	wantLine(t, "thêm món, nêu lại", got, e.a, 80000, e.c.ID, 40000)
	got = e.mustEditAt(o.ID, late, editKeep(itemOf(t, got, e.a), 2, 80000), editKeep(itemOf(t, got, e.b), 2, 0))
	wantLine(t, "thêm món, dòng y nguyên", got, e.a, 80000, e.c.ID, 40000)
	if got.GrandTotal != 520000 {
		t.Fatalf("tổng %d", got.GrandTotal)
	}
	// Hủy rồi mở lại cũng giữ.
	if _, err := e.cancel(e.get(o.ID)); err != nil {
		t.Fatal(err)
	}
	if _, err := e.reopen(e.get(o.ID)); err != nil {
		t.Fatal(err)
	}
	wantLine(t, "mở lại", e.read(o.ID), e.a, 80000, e.c.ID, 40000)
}

// Đổi số lượng thì nhân lại phần giảm mỗi cái, cả ở cột chiến dịch; người không được đổi giảm tay vẫn làm được.
func TestEditOrder_CampaignQty(t *testing.T) {
	t.Parallel()
	e := newStaffCampEnv(t, true)
	o := e.mustCreateNow(e.m2Input(0, e.la(2, 40000)))
	lines := []order.EditLine{keepCamp(o.Items[0], 5)}
	got, err := e.editAt(o.ID, order.EditInput{Lines: &lines, KeepDiscounts: true, KeepPrices: true}, e.now.Add(8*24*time.Hour))
	if err != nil {
		t.Fatal(err)
	}
	wantLine(t, "5 cái", got, e.a, 200000, e.c.ID, 40000)
	if got.GrandTotal != 800000 || got.DiscountApprovedBy != nil || e.count(
		`SELECT count(*) FROM ord.order_items WHERE order_id = $1 AND web_campaign_discount = 200000`, o.ID) != 1 {
		t.Fatalf("sau khi đổi số lượng: %+v", got)
	}
	manual := []order.EditLine{editKeep(got.Items[0], 5, 100000)}
	if _, err := e.editAt(o.ID, order.EditInput{Lines: &manual, KeepDiscounts: true}, e.now); !errors.Is(err, order.ErrDiscountForbidden) {
		t.Fatalf("đổi thành giảm tay khi không có quyền: %v", err)
	}
}

// Dòng mới của đơn cũ theo luật tạo đơn: nêu đúng thì áp, lệch → campaign_changed và đơn giữ nguyên. Bỏ món rồi thêm lại
// chính món đó kèm chiến dịch: tính lại như dòng mới. Đơn web nêu chiến dịch → invalid_input.
func TestEditOrder_NewLineCampaign(t *testing.T) {
	t.Parallel()
	e := newStaffCampEnv(t, true)
	o := e.mustCreateNow(e.m2Input(0, ln(e.b, 1, 0)))
	add := func(unit int64) order.EditLine {
		l := editAdd(e.a, 1, 0)
		l.Campaign = claimOf(e.c, unit)
		return l
	}
	bad := []order.EditLine{editKeep(o.Items[0], 1, 0), add(1000)}
	_, err := e.editAt(o.ID, order.EditInput{Lines: &bad}, e.now)
	if ls := changedLines(t, "dòng mới lệch", err); ls[0].Campaign == nil || ls[0].Campaign.UnitDiscount != 40000 {
		t.Fatalf("giá mới: %+v", ls)
	}
	if now := e.get(o.ID); now.Version != o.Version || len(now.Items) != 1 {
		t.Fatalf("đơn đã đổi: %+v", now)
	}
	got := e.mustEditAt(o.ID, e.now, editKeep(o.Items[0], 1, 0), add(40000))
	wantLine(t, "dòng mới", got, e.a, 40000, e.c.ID, 40000)

	plain := e.mustCreateNow(e.m2Input(0, ln(e.a, 1, 0)))
	wantLine(t, "thêm lại món đang có", e.mustEditAt(plain.ID, e.now, add(40000)), e.a, 40000, e.c.ID, 40000)
	_, err = e.editAt(plain.ID, order.EditInput{Lines: &[]order.EditLine{add(1000)}}, e.now)
	changedLines(t, "món đang có, nêu lệch", err)

	web := e.mustCreateWeb(e.webInput("0903000755", "", wl(e.b, 1, 100000)))
	lines := []order.EditLine{editKeep(e.get(web.OrderID).Items[0], 1, 0), add(40000)}
	if _, err := e.editAt(web.OrderID, order.EditInput{Lines: &lines}, e.now); !errors.Is(err, order.ErrInvalidInput) {
		t.Fatalf("đơn web nêu chiến dịch: %v", err)
	}
}

// Khách trả món đã giảm chiến dịch: tiền hoàn là giá sau giảm.
func TestReturn_CampaignRefund(t *testing.T) {
	t.Parallel()
	e := newStaffCampEnv(t, true)
	o := e.mustCreateNow(e.m2Input(30000, e.la(2, 40000), ln(e.b, 1, 0)))
	e.markDelivered(o.ID)
	if r := e.mustReturn(o.ID, custReturn(rl(itemOf(t, o, e.a).ID, 1))); r.RefundAmount != 160000 {
		t.Fatalf("tiền hoàn %d, mong 160000", r.RefundAmount)
	}
}

// Doanh số của chiến dịch gồm cả đơn nhân viên đã giao; đơn không dính chiến dịch thì không tính.
func TestCampaignRevenue_StaffOrders(t *testing.T) {
	t.Parallel()
	e := newStaffCampEnv(t, true)
	e.markDelivered(e.mustCreateNow(e.m2Input(30000, e.la(2, 40000), ln(e.b, 1, 0))).ID)
	e.markDelivered(e.mustCreateNow(e.m2Input(30000, ln(e.a, 1, 0))).ID)
	var got map[uuid.UUID]int64
	if err := e.app(func(tx pgx.Tx) error {
		var err error
		got, err = queries.CampaignDeliveredGoods(e.t.Context(), tx, e.seller, []uuid.UUID{e.c.ID})
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	if got[e.c.ID] != 420000 {
		t.Fatalf("doanh số %d, mong 420000", got[e.c.ID])
	}
}
