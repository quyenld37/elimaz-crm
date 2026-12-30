package affiliate_test

import (
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/affiliate"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/modules/promotion"
)

// Hoa hồng tính trên tiền khách trả sau mọi khoản giảm, kể cả tiêu điểm (TD-6): đơn 500.000 dùng mã 50.000 và 300 điểm
// (30.000) còn 420.000, hoa hồng 10% là 42.000; khách trả một trong hai món thì còn 21.000.
func TestAffiliate_BaseAfterPoints(t *testing.T) {
	t.Parallel()
	e, f := oneCTV(t)
	e.tenPercent(f)
	v := e.variant(250_000)
	buyer := e.webOrder(nil, otherPhone, t0) // đơn đầu tạo hồ sơ khách để tặng điểm
	e.app(func(tx pgx.Tx) error {
		ctx := t.Context()
		if err := promotion.PutLoyaltySettings(ctx, tx, 0, promotion.LoyaltySettings{
			Enabled: true, EarnUnit: 10_000, RedeemValue: 100, MinRedeem: 100, MaxRedeemPct: 20,
		}); err != nil {
			return err //nolint:wrapcheck // test
		}
		if _, err := promotion.AdjustPoints(ctx, tx, promotion.AdjustInput{
			CustomerID: buyer.CustomerID, Points: 300, Reason: "thử hoa hồng", ActorID: e.oa.UserID,
		}); err != nil {
			return err //nolint:wrapcheck // test
		}
		_, err := promotion.Writer{}.CreateCoupon(ctx, tx, promotion.Actor{TenantID: e.tenant, UserID: e.oa.UserID}, promotion.CouponInput{
			Code: "GIAM50", Name: "Giảm 50.000", DiscountKind: promotion.KindFixed, Value: 50_000,
			ValidFrom: t0.Add(-time.Hour), ValidTo: t0.AddDate(0, 1, 0),
		})
		return err //nolint:wrapcheck // test
	})

	in := e.webInput(map[string]string{"typedCode": f.Code.String}, otherPhone)
	in.Lines = []order.LineInput{{VariantID: v, Quantity: 2}}
	in.Customer.CustomerID = &buyer.CustomerID // đơn web không tự nhận khách theo SĐT: chọn đúng hồ sơ có điểm
	in.CouponCode, in.PointsRedeemed = "GIAM50", 300
	o := e.place(in, t0.Add(time.Hour))
	if o.CouponDiscount != 50_000 || o.PointsDiscount != 30_000 {
		t.Fatalf("mã giảm %d, điểm giảm %d; mong 50000 và 30000", o.CouponDiscount, o.PointsDiscount)
	}
	cs := e.commissions(o.ID)
	if len(cs) != 1 || cs[0].AffiliateCommission.EligibleAmount != 420_000 || cs[0].AffiliateCommission.Amount.Int64 != 42_000 {
		t.Fatalf("hoa hồng %+v, mong một dòng 42000 trên 420000", cs)
	}
	delivered := t0.Add(2 * time.Hour)
	e.deliver(o, delivered)
	e.wantBalances("giao xong", f.ID, affiliate.Balances{Pending: 42_000})
	e.ret(o, 0, 1, delivered.Add(time.Hour))
	e.wantBalances("trả một món", f.ID, affiliate.Balances{Pending: 21_000})
}
