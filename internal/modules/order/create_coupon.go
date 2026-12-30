package order

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/order/internal/pricing"
	"elimaz.com.vn/crm/internal/modules/order/internal/store"
	"elimaz.com.vn/crm/internal/modules/promotion"
)

// errCouponTotalsMoved: câu ghi tổng tiền sau khi dùng mã không gặp đơn hoặc dòng vừa chèn (không xảy ra trong cùng
// transaction); lùi để tổng không lệch.
var errCouponTotalsMoved = errors.New("order: không ghi được tổng tiền sau khi dùng mã")

// applyDiscounts dùng mã giảm giá rồi tiêu điểm cho đơn orderID vừa chèn (Create bước 6; ADR-46 nhóm 10, sau đơn nhóm 7,
// trước tồn nhóm 11), tính lại tiền, ghi tổng đơn (cod_amount = grand_total) và phần chia về dòng itemIDs (thứ tự nhập).
// Chỉ sửa dòng của chính đơn vừa chèn. Đơn có dòng thuộc chiến dịch cấm mã (web hay nhân viên lên): nền và phần chia về dòng
// theo couponNet, như QuoteWeb và lúc sửa đơn.
func (w Writer) applyDiscounts(ctx context.Context, tx pgx.Tx, p prepared, d drafted, cust customer.OrderCustomer,
	orderID uuid.UUID, itemIDs []uuid.UUID, a Actor, now time.Time,
) error {
	bases, base := couponNet(d.totals, func(i int) bool {
		l := d.lines[i]
		return (p.web != nil && p.web.noCoupon[l.variant.ID]) || (l.campaign != nil && l.campaign.NoCoupon)
	})
	in := d.pricing
	var err error
	if p.coupon != "" {
		if in.CouponDiscount, err = w.applyCoupon(ctx, tx, p, d, cust, orderID, base, a, now); err != nil {
			return err
		}
	}
	if p.in.PointsRedeemed > 0 {
		if in.PointsDiscount, err = promotion.SetOrderRedeem(ctx, tx, promotion.RedeemInput{
			OrderID: orderID, CustomerID: cust.CustomerID, Points: p.in.PointsRedeemed,
			GoodsAfterDiscounts: goodsAfter(d.totals, in.CouponDiscount),
		}); err != nil {
			return fmt.Errorf("tiêu điểm: %w", err)
		}
	}
	t, err := priceWith(in, d.totals, bases)
	if err != nil {
		return err
	}
	return writeDiscounted(ctx, tx, p, t, orderID, itemIDs, now)
}

// applyCoupon dùng mã p.coupon cho đơn orderID vừa chèn trên nền base và trả phần giảm: promotion.Writer.Redeem với SĐT là SĐT
// nhập cho khách nếu có, không thì SĐT người nhận (mã gắn SĐT còn khớp khi SĐT đó là danh tính của nhóm khách — promotion
// kiểm, cùng luật với lúc sửa đơn); bị từ chối (kể cả phần giảm 0: zero_discount) → lỗi bọc *promotion.RejectError.
func (w Writer) applyCoupon(ctx context.Context, tx pgx.Tx, p prepared, d drafted, cust customer.OrderCustomer,
	orderID uuid.UUID, base int64, a Actor, now time.Time,
) (int64, error) {
	phone := cust.Phone
	if phone == "" && p.addr != nil {
		phone = p.addr.Phone
	}
	r, err := promotion.Writer{Events: w.Events, Queue: w.Queue}.Redeem(ctx, tx, p.coupon,
		promotion.OrderRef{TenantID: a.TenantID, ID: orderID, Version: d.version},
		promotion.EvalInput{
			Base: base, Channel: p.channel, CustomerID: cust.CustomerID,
			CustomerRootID: cust.RootID, Phone: phone, SellerID: p.seller, Now: now, WalkIn: cust.WalkIn,
		})
	if err != nil {
		return 0, fmt.Errorf("dùng mã giảm giá: %w", err)
	}
	return r.Discount, nil
}

// writeDiscounted ghi tổng t của đơn orderID vừa chèn và phần giảm chia về các dòng itemIDs (thứ tự của t.Lines).
func writeDiscounted(ctx context.Context, tx pgx.Tx, p prepared, t pricing.Totals, orderID uuid.UUID, itemIDs []uuid.UUID,
	now time.Time,
) error {
	q := store.New(tx)
	n, err := q.SetOrderCouponTotals(ctx, store.SetOrderCouponTotalsParams{
		CouponDiscount: t.CouponDiscount, PointsDiscount: t.PointsDiscount,
		PointsRedeemed: int32(p.in.PointsRedeemed), //nolint:gosec // validPoints: ≤ promotion.MaxRedeemPoints
		DiscountTotal:  t.DiscountTotal, GrandTotal: t.GrandTotal, SellerID: p.seller, ID: orderID,
	})
	if err != nil {
		return fmt.Errorf("ghi tổng tiền sau khi dùng mã, tiêu điểm: %w", err)
	}
	if n != 1 {
		return errCouponTotalsMoved
	}
	alloc := store.SetOrderItemAllocationParams{
		Now: now, SellerID: p.seller, OrderID: orderID, Ids: itemIDs, Allocated: make([]int64, len(t.Lines)), Net: make([]int64, len(t.Lines)),
	}
	for i, l := range t.Lines {
		alloc.Allocated[i], alloc.Net[i] = l.Allocated, l.Net
	}
	n, err = q.SetOrderItemAllocation(ctx, alloc)
	if err != nil {
		return fmt.Errorf("ghi phần giảm chia về dòng: %w", err)
	}
	if n != int64(len(itemIDs)) {
		return errCouponTotalsMoved
	}
	return nil
}
