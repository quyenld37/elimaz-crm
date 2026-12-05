package order_test

import (
	"io/fs"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/modules/promotion"
	"elimaz.com.vn/crm/migrations"
)

// Task 681 (docs/yeu-cau/2026-12-05-sua-don-web-co-ma.md): sửa đơn web có mã không giảm thừa. Dữ liệu chung: áo A
// 500.000 thuộc chiến dịch sale 30 % cấm mã (còn 350.000), quần B 200.000 không sale, mã GIAM10 giảm 10 %. Khách đặt
// A×1, B×1: mã giảm 20.000, tiền hàng sau giảm 530.000 (chưa tính phí giao 30.000).

const webShip = 30000

type webCouponOrder struct {
	e      *webEnv
	id     uuid.UUID
	va, vb uuid.UUID
}

// newWebCouponOrder dựng dữ liệu chung; code "" là đơn đặt không mã; maxDiscount > 0 là trần giảm của mã.
func newWebCouponOrder(t *testing.T, code string, maxDiscount int64) webCouponOrder {
	t.Helper()
	e := newWebEnv(t)
	pa, va := e.product(5, 500000)
	_, vb := e.product(5, 200000)
	e.campaign(30, false, pa)
	// Hạn mã phủ cả giờ đặt (e.now) lẫn giờ sửa của mustEdit (đồng hồ cố định 19/11/2026 + 1 giờ).
	in := promotion.CouponInput{
		Code: "GIAM10", DiscountKind: promotion.KindPercent, Value: 1000,
		ValidFrom: time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC), ValidTo: e.now.Add(30 * 24 * time.Hour),
	}
	if maxDiscount > 0 {
		in.MaxDiscount = &maxDiscount
	}
	e.quoteCoupon(in)
	res := e.mustCreateWeb(e.webInput("0903000681", code, wl(va[0], 1, 500000), wl(vb[0], 1, 200000)))
	o := e.get(res.OrderID)
	want := int64(530000)
	if code == "" {
		want = 550000
	}
	if o.GrandTotal-o.ShippingFee != want {
		t.Fatalf("đơn lúc đặt: tổng %d, phí %d, mã %d", o.GrandTotal, o.ShippingFee, o.CouponDiscount)
	}
	return webCouponOrder{e: e, id: res.OrderID, va: va[0], vb: vb[0]}
}

func (w webCouponOrder) edit(t *testing.T, in order.EditInput) order.Order {
	t.Helper()
	in.Version = w.e.get(w.id).Version
	return w.e.mustEdit(w.id, in, w.e.actor)
}

// lines: dòng giữ nguyên A, B với số lượng qa, qb (0: bỏ dòng); giảm chiến dịch của A tính lại theo số lượng như
// nhân viên nhập (150.000 mỗi áo).
func (w webCouponOrder) lines(qa, qb int32, extra ...order.EditLine) *[]order.EditLine {
	o := w.e.get(w.id)
	var ls []order.EditLine
	if qa > 0 {
		ls = append(ls, editKeep(itemOf(w.e.t, o, w.va), qa, 150000*int64(qa)))
	}
	if qb > 0 {
		ls = append(ls, editKeep(itemOf(w.e.t, o, w.vb), qb, 0))
	}
	return editLines(append(ls, extra...)...)
}

// checkMoney: mã giảm coupon, tiền hàng sau giảm (không phí giao) goods, phần mã chia về A bằng 0.
func checkMoney(t *testing.T, o order.Order, va uuid.UUID, coupon, goods int64) {
	t.Helper()
	if o.CouponDiscount != coupon || o.GrandTotal-o.ShippingFee != goods || o.ShippingFee != webShip {
		t.Errorf("mã %d (mong %d), tiền hàng %d (mong %d)", o.CouponDiscount, coupon, o.GrandTotal-o.ShippingFee, goods)
	}
	var alloc int64
	for _, it := range o.Items {
		alloc += it.AllocatedOrderDiscount
		if it.NetAmount != int64(it.Qty)*it.UnitPrice-it.LineDiscount-it.AllocatedOrderDiscount {
			t.Errorf("dòng %s: net %d lệch", it.SKU, it.NetAmount)
		}
	}
	if a := itemOf(t, o, va); a.AllocatedOrderDiscount != 0 {
		t.Errorf("áo A (cấm mã) gánh %d của mã", a.AllocatedOrderDiscount)
	}
	if alloc != coupon {
		t.Errorf("tổng phần chia về dòng %d ≠ mã %d", alloc, coupon)
	}
}

// Ca 1: đổi B từ 1 lên 2 → mã 40.000 (không phải 75.000), tổng 710.000.
func TestEditWebCoupon_Ca1_MoreB(t *testing.T) {
	t.Parallel()
	w := newWebCouponOrder(t, "GIAM10", 0)
	o := w.edit(t, order.EditInput{Lines: w.lines(1, 2)})
	checkMoney(t, o, w.va, 40000, 710000)
}

// Ca 2: thêm món C 300.000 không sale → mã 50.000 (10 % của B + C), tổng 800.000.
func TestEditWebCoupon_Ca2_AddC(t *testing.T) {
	t.Parallel()
	w := newWebCouponOrder(t, "GIAM10", 0)
	_, vc := w.e.product(5, 300000)
	o := w.edit(t, order.EditInput{Lines: w.lines(1, 1, editAdd(vc[0], 1, 0))})
	checkMoney(t, o, w.va, 50000, 800000)
}

// Ca 3: A lên 2 → mã vẫn 20.000, tổng 880.000.
func TestEditWebCoupon_Ca3_MoreA(t *testing.T) {
	t.Parallel()
	w := newWebCouponOrder(t, "GIAM10", 0)
	o := w.edit(t, order.EditInput{Lines: w.lines(2, 1)})
	checkMoney(t, o, w.va, 20000, 880000)
}

// Ca 4: mã có trần 30.000; B lên 2 → mã 30.000 (chạm trần, không phải 40.000).
func TestEditWebCoupon_Ca4_Cap(t *testing.T) {
	t.Parallel()
	w := newWebCouponOrder(t, "GIAM10", 30000)
	o := w.edit(t, order.EditInput{Lines: w.lines(1, 2)})
	checkMoney(t, o, w.va, 30000, 720000)
}

// deliveredAfterCa1 là đơn sau lần sửa ở ca 1, đã xác nhận và giao xong.
func deliveredAfterCa1(t *testing.T) (webCouponOrder, order.Order) {
	t.Helper()
	w := newWebCouponOrder(t, "GIAM10", 0)
	o := w.edit(t, order.EditInput{Lines: w.lines(1, 2)})
	if _, err := w.e.confirm(w.id, o.Version, w.e.actor, time.Now()); err != nil {
		t.Fatalf("xác nhận: %v", err)
	}
	s := uuid.New()
	if err := w.e.attachBy(w.id, s); err != nil {
		t.Fatal(err)
	}
	w.e.mustOnEvent(w.id, s, order.StepDelivered, true)
	return w, w.e.get(w.id)
}

// Ca 5: sau ca 1, khách trả áo A → hoàn 350.000 (A không gánh phần nào của mã).
func TestEditWebCoupon_Ca5_ReturnA(t *testing.T) {
	t.Parallel()
	w, o := deliveredAfterCa1(t)
	r := w.e.mustReturn(w.id, custReturn(rl(itemOf(t, o, w.va).ID, 1)))
	if r.RefundAmount != 350000 {
		t.Errorf("hoàn trả A: %d, mong 350.000", r.RefundAmount)
	}
}

// Ca 6: sau ca 1, khách trả 1 quần B → hoàn 180.000 (200.000 − 20.000 phần mã của 1 quần).
func TestEditWebCoupon_Ca6_ReturnOneB(t *testing.T) {
	t.Parallel()
	w, o := deliveredAfterCa1(t)
	r := w.e.mustReturn(w.id, custReturn(rl(itemOf(t, o, w.vb).ID, 1)))
	if r.RefundAmount != 180000 {
		t.Errorf("hoàn trả 1 B: %d, mong 180.000", r.RefundAmount)
	}
}

// Ca 7: đơn đặt không mã; nhân viên áp GIAM10 lúc sửa → mã chỉ trên B: 20.000.
func TestEditWebCoupon_Ca7_AddCode(t *testing.T) {
	t.Parallel()
	w := newWebCouponOrder(t, "", 0)
	o := w.edit(t, order.EditInput{CouponCode: new("GIAM10")})
	checkMoney(t, o, w.va, 20000, 530000)
}

// Ca 8: bỏ B, đơn chỉ còn A → gỡ mã, trả lượt dùng, đơn có ghi chú "đã gỡ mã vì không còn món được áp".
func TestEditWebCoupon_Ca8_OnlyA(t *testing.T) {
	t.Parallel()
	w := newWebCouponOrder(t, "GIAM10", 0)
	o := w.edit(t, order.EditInput{Lines: w.lines(1, 0)})
	checkMoney(t, o, w.va, 0, 350000)
	if n := w.e.count(`SELECT count(*) FROM promotion.coupon_redemptions WHERE order_id = $1 AND status = 'active'`, w.id); n != 0 {
		t.Errorf("còn %d lượt mã active", n)
	}
	if n := w.e.count(`SELECT used_count FROM promotion.coupons WHERE code = 'GIAM10'`); n != 0 {
		t.Errorf("lượt dùng mã chưa trả: %d", n)
	}
	if n := w.e.count(`SELECT count(*) FROM ord.order_notes WHERE order_id = $1 AND body LIKE '%gỡ mã%'`, w.id); n != 1 {
		t.Errorf("ghi chú gỡ mã: %d", n)
	}
}

// Ca 9: đơn web không có dòng cấm mã (chiến dịch cho áp mã) → tính như cũ: mã trên toàn bộ tạm tính sau giảm dòng.
// Đơn tạo tay giữ cách cũ: TestEdit_Coupon.
func TestEditWebCoupon_Ca9_NoBlockedLines(t *testing.T) {
	t.Parallel()
	e := newWebEnv(t)
	pa, va := e.product(5, 500000)
	_, vb := e.product(5, 200000)
	e.campaign(30, true, pa)
	e.quoteCoupon(promotion.CouponInput{Code: "GIAM10", DiscountKind: promotion.KindPercent, Value: 1000})
	res := e.mustCreateWeb(e.webInput("0903000682", "GIAM10", wl(va[0], 1, 500000), wl(vb[0], 1, 200000)))
	w := webCouponOrder{e: e, id: res.OrderID, va: va[0], vb: vb[0]}
	if o := e.get(w.id); o.CouponDiscount != 55000 {
		t.Fatalf("lúc đặt: mã %d", o.CouponDiscount)
	}
	o := w.edit(t, order.EditInput{Lines: w.lines(1, 2)})
	if o.CouponDiscount != 75000 || o.GrandTotal-o.ShippingFee != 675000 {
		t.Errorf("mã %d, tiền hàng %d; mong 75.000, 675.000", o.CouponDiscount, o.GrandTotal-o.ShippingFee)
	}
	if a := itemOf(t, o, w.va); a.AllocatedOrderDiscount == 0 {
		t.Error("chiến dịch cho áp mã: A phải nhận phần mã")
	}
}

// Quyết định 3 (đơn cũ): đoạn điền của migration 0753 đánh dấu dòng thuộc chiến dịch cấm mã theo cài đặt hiện tại,
// dòng khác giữ false; sau đó sửa đơn tính đúng như ca 1.
func TestEditWebCoupon_BackfillOldOrders(t *testing.T) {
	t.Parallel()
	w := newWebCouponOrder(t, "GIAM10", 0)
	w.e.staff.Exec(t, w.e.tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `UPDATE ord.order_items SET no_coupon = false WHERE order_id = $1`, w.id)
		return err //nolint:wrapcheck // test
	})
	if _, err := w.e.staff.Owner.Pool.Exec(t.Context(), noCouponBackfillSQL(t)); err != nil {
		t.Fatalf("chạy đoạn điền của 0753: %v", err)
	}
	if n := w.e.count(`SELECT count(*) FROM ord.order_items WHERE order_id = $1 AND no_coupon`, w.id); n != 1 {
		t.Fatalf("dòng cấm mã sau khi điền: %d, mong 1", n)
	}
	o := w.edit(t, order.EditInput{Lines: w.lines(1, 2)})
	checkMoney(t, o, w.va, 40000, 710000)
}

// noCouponBackfillSQL: khối DO điền cờ của migration 0753.
func noCouponBackfillSQL(t *testing.T) string {
	t.Helper()
	raw, err := fs.ReadFile(migrations.FS, "0753_order_items_no_coupon.sql")
	if err != nil {
		t.Fatal(err)
	}
	s := string(raw)
	const end = "$backfill$;"
	start, stop := strings.Index(s, "DO $backfill$"), strings.Index(s, end)
	if start < 0 || stop < start {
		t.Fatal("không thấy khối điền trong 0753")
	}
	return s[start : stop+len(end)]
}
