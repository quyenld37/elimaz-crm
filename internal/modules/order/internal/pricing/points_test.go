package pricing_test

import (
	"errors"
	"slices"
	"testing"

	"elimaz.com.vn/crm/internal/modules/order/internal/pricing"
)

// threeDiscounts: hai dòng (400.000 sau giảm dòng 100.000; 100.000), chiết khấu 30.000, mã 20.000, điểm points đồng.
func threeDiscounts(points int64) pricing.Input {
	return pricing.Input{
		Lines: []pricing.Line{
			{Key: 1, Qty: 2, UnitPrice: 250000, LineDiscount: 100000}, {Key: 2, Qty: 1, UnitPrice: 100000},
		},
		OrderDiscount: 30000, CouponDiscount: 20000, PointsDiscount: points, ShippingFee: 15000,
	}
}

// Tiêu điểm là khoản giảm thứ tư: vào tổng giảm và tổng đơn, không vào tỷ lệ giảm tay.
func TestCompute_Points(t *testing.T) {
	t.Parallel()
	without, got := mustCompute(t, threeDiscounts(0)), mustCompute(t, threeDiscounts(45000))
	if got.PointsDiscount != 45000 || got.DiscountTotal != 195000 || got.GrandTotal != without.GrandTotal-45000 ||
		got.GrandTotal != 420000 {
		t.Fatalf("tổng có điểm: %+v", got)
	}
	if a, b := pricing.ManualDiscountBP(got), pricing.ManualDiscountBP(without); a != b {
		t.Errorf("tỷ lệ giảm tay %d, mong %d như khi không tiêu điểm", a, b)
	}
	if _, err := pricing.Compute(threeDiscounts(450001)); !errors.Is(err, pricing.ErrOrderDiscountExceeds) {
		t.Errorf("điểm quá tiền hàng còn lại: %v", err)
	}
	if _, err := pricing.Compute(threeDiscounts(-1)); !errors.Is(err, pricing.ErrNegative) {
		t.Errorf("điểm âm: %v", err)
	}
}

// Ba khoản giảm cấp đơn chia chung về dòng theo tỷ lệ, đúng từng đồng (phần lẻ vào dòng lớn nhất).
func TestAllocate_ThreeDiscounts(t *testing.T) {
	t.Parallel()
	got := mustCompute(t, threeDiscounts(45001))
	var alloc, net []int64
	for _, l := range got.Lines {
		alloc, net = append(alloc, l.Allocated), append(net, l.Net)
	}
	if !slices.Equal(alloc, []int64{76001, 19000}) || !slices.Equal(net, []int64{323999, 81000}) {
		t.Fatalf("chia %v, còn %v", alloc, net)
	}
}
