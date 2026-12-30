package order

import (
	"context"
	"fmt"

	"elimaz.com.vn/crm/internal/modules/order/internal/pricing"
	"elimaz.com.vn/crm/internal/modules/promotion"
)

// Tiêu điểm trong đơn (TD-5, docs/plan/ky-thuat/tich-diem-may-chu.md): khoản giảm thứ tư, áp sau mã giảm giá vì trần tiêu
// điểm tính trên tiền hàng còn lại sau mã.

// goodsAfter là tiền hàng còn lại sau giảm dòng, giảm cấp đơn và coupon đồng của mã; chưa trừ điểm.
func goodsAfter(t pricing.Totals, coupon int64) int64 {
	return t.Subtotal - t.LineDiscountTotal - t.OrderDiscount - coupon
}

// priceWith tính tiền đơn với mã và điểm trong in; before là tiền của cùng đơn khi chưa có hai khoản đó. bases khác nil (đơn
// có dòng cấm mã, couponNet): mã chỉ chia về dòng được áp, rồi điểm chia theo tiền còn lại của mọi dòng.
func priceWith(in pricing.Input, before pricing.Totals, bases []int64) (pricing.Totals, error) {
	t, err := pricing.Compute(in)
	if err != nil {
		return pricing.Totals{}, pricingError(err)
	}
	if bases == nil {
		return t, nil
	}
	left := make([]int64, len(t.Lines))
	coupon := pricing.Allocate(bases, in.CouponDiscount)
	for i := range t.Lines {
		left[i] = before.Lines[i].Net - coupon[i]
	}
	for i, x := range pricing.Allocate(left, in.PointsDiscount) {
		lt := &t.Lines[i]
		lt.Net = left[i] - x
		lt.Allocated = lt.Base - lt.Net
	}
	return t, nil
}

// applyPoints đổi điểm đơn đang tiêu theo lần sửa (nhóm 10, sau mã) và trả tiền giảm sau sửa; goods là tiền hàng sau mã.
// Đổi số điểm, hay tiêu lại khi mở lại đơn (redeemAgain): theo cài đặt hiện hành. Số điểm giữ nguyên thì giữ tiền giảm đã
// chốt; chỉ khi tiền hàng giảm mới kiểm lại trần.
func (e *editRun) applyPoints(ctx context.Context, goods int64) (int64, error) {
	in := promotion.RedeemInput{
		OrderID: e.cur.ID, CustomerID: e.cur.CustomerID, Points: e.p.points, GoodsAfterDiscounts: goods,
	}
	if !e.p.has(EditFieldPoints) && !e.redeemAgain {
		was := e.cur.Subtotal - e.cur.LineDiscountTotal - e.cur.OrderDiscount - e.cur.CouponDiscount
		if e.p.points == 0 || goods >= was {
			return e.cur.PointsDiscount, nil
		}
		in.KeepDiscount = e.cur.PointsDiscount
	}
	d, err := promotion.SetOrderRedeem(ctx, e.tx, in)
	if err != nil {
		return 0, fmt.Errorf("tiêu điểm khi sửa đơn: %w", err)
	}
	return d, nil
}
