package order_test

import (
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/modules/order/internal/pricing"
	"elimaz.com.vn/crm/internal/modules/promotion"
)

// Chủ shop 23/12/2026 bỏ duyệt giảm giá: NeedsApproval không bao giờ bắt chờ, giảm bao nhiêu và ai giảm cũng vậy.
func TestNeedsApproval_NeverBlocks(t *testing.T) {
	t.Parallel()
	for _, bp := range []int64{0, 1000, 5000, 10000} {
		totals := pricing.Totals{Subtotal: 1_000_000, LineDiscountTotal: 1_000_000 * bp / 10000}
		for _, s := range []order.Settings{{}, {DiscountApprovalThresholdBP: 1000}} {
			if order.NeedsApproval(totals, s, false) {
				t.Fatalf("giảm %d bp, ngưỡng %d: vẫn bắt duyệt", bp, s.DiscountApprovalThresholdBP)
			}
		}
	}
}

// dh16 là đơn DH16 (tạm tính 1.000.000, một dòng) với ý định intent, giảm cấp đơn discount.
func (e *orderEnv) dh16(v uuid.UUID, intent string, discount int64) order.CreateInput {
	in := e.m2Input(0, ln(v, 1, 0))
	in.Intent, in.OrderDiscount = intent, discount
	return in
}

// createAs tạo đơn in với tác nhân a.
func (e *orderEnv) createAs(in order.CreateInput, a order.Actor) order.Order {
	e.t.Helper()
	var res order.CreateResult
	if err := e.app(func(tx pgx.Tx) error {
		var err error
		res, err = e.writer().Create(e.t.Context(), tx, in, a, e.now())
		return err //nolint:wrapcheck // test
	}); err != nil {
		e.t.Fatalf("Create: %v", err)
	}
	return res.Order
}

// Bỏ duyệt giảm giá (23/12/2026): nhân viên không có quyền order.discount.approve giảm tay 50% → đơn đi đúng ý định
// (confirmed, new, draft), không lý do chờ, lịch sử tạo không ghi chờ duyệt, vẫn giữ hàng; cột người duyệt ghi người
// tạo. Giảm trong ngưỡng không ghi người duyệt. Mã giảm 200.000, giảm tay 0 → confirmed.
func TestCreate_NoDiscountApproval(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	v := e.variant(1000000, 100)
	sale := e.actor
	sale.CanApproveDiscount = false

	if o := e.createAs(e.dh16(v, order.IntentConfirmed, 100000), sale); o.Status != order.StatusConfirmed ||
		o.PendingReason != "" || o.DiscountApprovedBy != nil {
		t.Errorf("giảm đúng ngưỡng: %+v", o)
	}

	o := e.createAs(e.dh16(v, order.IntentConfirmed, 500000), sale)
	if o.Status != order.StatusConfirmed || o.PendingReason != "" || o.ConfirmedAt == nil || o.GrandTotal != 500000 ||
		o.DiscountApprovedBy == nil || *o.DiscountApprovedBy != sale.UserID || o.DiscountApprovedAt == nil ||
		!o.DiscountApprovedAt.Equal(e.now()) {
		t.Errorf("giảm 50%%, ý định confirmed: %+v", o)
	}
	if n := e.count(`SELECT count(*) FROM ord.order_status_history WHERE order_id = $1
		AND (to_pending <> '' OR reason = 'manual_discount_over_threshold')`, o.ID); n != 0 {
		t.Errorf("lịch sử còn ghi chờ duyệt: %d dòng", n)
	}
	if b := e.balance(v); b.Held != 2 {
		t.Errorf("hai đơn phải giữ 2: %+v", b)
	}

	if n := e.createAs(e.dh16(v, order.IntentNew, 500000), sale); n.Status != order.StatusNew || n.PendingReason != "" {
		t.Errorf("giảm 50%%, ý định new: %+v", n)
	}
	if d := e.createAs(e.dh16(v, order.IntentDraft, 500000), sale); d.Status != order.StatusDraft ||
		d.PendingReason != "" || d.DraftExpiresAt == nil {
		t.Errorf("giảm 50%%, ý định draft: %+v", d)
	}
	if n := e.count(`SELECT count(*) FROM ord.orders WHERE pending_reason = 'discount_approval'`); n != 0 {
		t.Errorf("%d đơn kẹt ở discount_approval", n)
	}

	fixed := couponTerms{
		code: "GIAM200K", kind: promotion.KindFixed, value: 200000, from: sale10("", 0).from, to: sale10("", 0).to,
	}
	e.coupon(fixed)
	in := e.dh16(v, order.IntentConfirmed, 0)
	in.CouponCode = "GIAM200K"
	if c := e.createAs(in, sale); c.Status != order.StatusConfirmed || c.CouponDiscount != 200000 || c.GrandTotal != 800000 {
		t.Errorf("mã 200.000: %+v", c)
	}
}

// Ngưỡng trong cài đặt không còn chặn: đặt ngưỡng 0 (mọi giảm tay đều vượt), nhân viên giảm 1 đồng → vẫn confirmed.
func TestCreate_ThresholdSettingNoLongerBlocks(t *testing.T) {
	t.Parallel()
	e := newM2Env(t)
	v := e.variant(1000000, 10)
	if err := e.app(func(tx pgx.Tx) error {
		s, err := order.LoadSettings(t.Context(), tx)
		if err != nil {
			return err //nolint:wrapcheck // test
		}
		bp := 0
		_, err = order.Writer{}.UpdateSettings(t.Context(), tx, s.Version,
			order.SettingsPatch{DiscountApprovalThresholdBP: &bp}, e.actor)
		return err //nolint:wrapcheck // test
	}); err != nil {
		t.Fatal(err)
	}
	sale := e.actor
	sale.CanApproveDiscount = false
	if o := e.createAs(e.dh16(v, order.IntentConfirmed, 1), sale); o.Status != order.StatusConfirmed ||
		o.PendingReason != "" {
		t.Errorf("ngưỡng 0, giảm 1 đồng: %+v", o)
	}
}
