package promotion_test

import (
	"math/big"
	"testing"

	"pgregory.net/rapid"

	"elimaz.com.vn/crm/internal/modules/promotion"
)

// Quy luật tiền của mã (Evaluate, mã đạt mọi luật không phụ thuộc tiền), trên tạm tính bất kỳ tới 10^12 đồng:
// (1) 0 ≤ phần giảm ≤ tạm tính, không bao giờ giảm quá đơn; (2) phần giảm > 0 đúng khi không có lý do từ chối;
// (3) phần trăm: bằng floor(base × value / 10000) (so bằng big.Int), chặn bởi trần nếu có; (4) cố định: min(value, base);
// (5) tạm tính dưới mức tối thiểu → min_subtotal, 0 đồng; (6) phần trăm không trần: tạm tính lớn hơn không bao giờ giảm ít hơn.
func TestEvaluate_MoneyInvariants(t *testing.T) {
	rapid.Check(t, func(t *rapid.T) {
		c := drawCoupon(t)
		base := rapid.Int64Range(0, 1_000_000_000_000).Draw(t, "base")
		d, reason := promotion.Evaluate(c, baseInput(base))

		if d < 0 || d > base {
			t.Fatalf("phần giảm %d ngoài [0, %d]", d, base)
		}
		if (d > 0) != (reason == "") {
			t.Fatalf("phần giảm %d với lý do %q", d, reason)
		}
		if base < c.MinSubtotal {
			if reason != promotion.ReasonMinSubtotal {
				t.Fatalf("dưới tối thiểu nhưng lý do %q", reason)
			}
			return
		}
		if want := wantDiscount(c, base); d != want {
			t.Fatalf("phần giảm %d, muốn %d", d, want)
		}
		if c.DiscountKind == promotion.KindPercent && c.MaxDiscount == nil {
			more := base + rapid.Int64Range(0, 1_000_000).Draw(t, "more")
			if d2, _ := promotion.Evaluate(c, baseInput(more)); d2 < d {
				t.Fatalf("tạm tính %d giảm %d < tạm tính %d giảm %d", more, d2, base, d)
			}
		}
	})
}

// drawCoupon: mã đạt mọi luật không phụ thuộc tiền, kiểu giảm, mức giảm, trần và mức tối thiểu ngẫu nhiên.
func drawCoupon(t *rapid.T) promotion.Coupon {
	c := baseCoupon()
	c.MaxUses = nil
	c.MaxDiscount = nil
	c.MinSubtotal = rapid.Int64Range(0, 2_000_000).Draw(t, "min")
	if rapid.Bool().Draw(t, "fixed") {
		c.DiscountKind, c.Value = promotion.KindFixed, rapid.Int64Range(1, 5_000_000).Draw(t, "value")
		return c
	}
	c.DiscountKind, c.Value = promotion.KindPercent, rapid.Int64Range(1, 10000).Draw(t, "bp")
	if rapid.Bool().Draw(t, "capped") {
		c.MaxDiscount = ptr(rapid.Int64Range(1, 5_000_000).Draw(t, "cap"))
	}
	return c
}

// wantDiscount: phần giảm đúng tính độc lập (phần trăm qua big.Int để không tràn int64).
func wantDiscount(c promotion.Coupon, base int64) int64 {
	if c.DiscountKind == promotion.KindFixed {
		return min(c.Value, base)
	}
	want := new(big.Int).Div(new(big.Int).Mul(big.NewInt(base), big.NewInt(c.Value)), big.NewInt(10000)).Int64()
	if c.MaxDiscount != nil {
		want = min(want, *c.MaxDiscount)
	}
	return want
}
