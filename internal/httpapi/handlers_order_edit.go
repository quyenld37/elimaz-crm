package httpapi

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/affiliate"
	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/modules/promotion"
)

// UpdateOrder (PATCH /api/v1/orders/{id}, order.update): sửa đơn của người bán mặc định khi version còn khớp (Task
// M2-20; order.Writer.Edit, một transaction cùng giữ hàng và mã giảm giá) → 200 thân đơn. Từ chối nghiệp vụ (version
// cũ, đã gửi hãng, hết hàng, mã bị từ chối, giảm giá cần duyệt…) không lưu theo khóa. Audit order.update ghi tên các
// trường đổi (không giá trị địa chỉ, SĐT), mốc là now đã đưa vào Writer.Edit; không trường nào đổi thì không ghi gì.
// Đổi giảm tay (dòng, đơn) cần thêm order.discount, thiếu → 403 (EditInput.KeepDiscounts, PQ-1);
// đổi giá bán cần thêm order.price (EditInput.KeepPrices). Không gửi shipAddress.phone là giữ số cũ (PQ-6).
// Đổi tiền trả trước (prepaid) cần thêm cash.payments.record; chạy cùng transaction, sau khi đơn tính lại tổng.
// Số còn phải thu đổi thì lượt thanh toán đang chờ được cấp lại hay hủy (syncAttempt, TT-4).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) UpdateOrder(ctx context.Context, req *gen.UpdateOrderRequest, params gen.UpdateOrderParams) (gen.UpdateOrderRes, error) {
	in := editOrderInput(req)
	out, err := h.orderWriteAsDefaultSeller(ctx, http.StatusOK, isOrderEditRefusal, "sửa đơn", func(tx pgx.Tx,
		w order.Writer, u identity.AuthUser, seller uuid.UUID, a order.Actor,
	) (any, error) {
		now := h.now().UTC()
		in.KeepDiscounts = !identity.Can(u, permOrderDiscount, nil)
		in.KeepPrices = !identity.Can(u, permOrderPrice, nil)
		owed, err := cash.ExchangeRefundOwed(ctx, tx, seller, params.ID)
		if err != nil {
			return nil, err //nolint:wrapcheck // cash đã bọc
		}
		res, err := w.Edit(ctx, tx, seller, params.ID, in, a, now)
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của order, promotion
		}
		if err := exchangeRefundAllowed(ctx, tx, u, seller, params.ID, owed); err != nil {
			return nil, err
		}
		if err := auditOrderUpdate(ctx, tx, u, res, now); err != nil {
			return nil, err
		}
		// Sau khi đơn đã tính lại tổng: đơn sửa rẻ hơn tiền khách đã trả thì lùi cả lần sửa.
		o, err := h.setOrderPrepaid(ctx, tx, u, res.Order, req.Prepaid, permPaymentRecord)
		if err == nil {
			o, err = h.syncAttempt(ctx, tx, u, o, res.RemainingBefore)
		}
		if err != nil {
			return nil, err
		}
		body := orderOut(o)
		if err := h.fillPaidAndPoints(ctx, tx, body); err != nil {
			return nil, err
		}
		return body, saveShippingDraft(ctx, tx, o.ID, req.ShippingDraft)
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.Order), nil //nolint:forcetypeassert // change trên trả *gen.Order
}

// auditOrderUpdate ghi audit order.update khi lần sửa có đổi trường.
func auditOrderUpdate(ctx context.Context, tx pgx.Tx, u identity.AuthUser, res order.EditResult, now time.Time) error {
	if len(res.Fields) == 0 {
		return nil
	}
	after := res.Order.AuditFields()
	after["fields"] = res.Fields
	if len(res.PriceChanges) > 0 {
		after["priceChanges"] = res.PriceChanges
	}
	after["pendingReason"] = res.Order.PendingReason
	// Mục sửa của lịch sử đơn: cùng đồng hồ với dòng lịch sử trạng thái (now của module), không now() của
	// database (Task 436).
	if err := identity.RecordAudit(ctx, tx, identity.AuditEntry{
		TenantID: u.TenantID, ActorType: "staff", ActorID: u.UserID.String(), Action: "order.update",
		EntityType: "order", EntityID: res.Order.ID.String(), After: after, RequestID: RequestID(ctx), At: now,
	}); err != nil {
		return fmt.Errorf("ghi audit order.update: %w", err)
	}
	return nil
}

// editOrderInput dịch thân updateOrder sang order.EditInput: trường không gửi là không sửa; lines có mặt là danh sách
// dòng mong muốn (hợp đồng đòi ít nhất một dòng).
func editOrderInput(req *gen.UpdateOrderRequest) order.EditInput {
	in := order.EditInput{
		Version: req.Version, CareBy: optNilUUID(req.CareBy), ClearCareBy: req.CareBy.Null, TrafficSourceID: optUUID(req.TrafficSourceId),
	}
	if req.Lines != nil {
		ls := make([]order.EditLine, 0, len(req.Lines))
		for _, l := range req.Lines {
			ls = append(ls, order.EditLine{
				ItemID: optUUID(l.ItemId), VariantID: l.VariantId, Quantity: l.Qty, LineDiscount: int64(l.LineDiscount.Or(0)),
				UnitPrice: optMoney(l.UnitPrice), Campaign: campaignClaimIn(l.Campaign),
			})
		}
		in.Lines = &ls
	}
	if v, ok := req.OrderDiscount.Get(); ok {
		d := int64(v)
		in.OrderDiscount = &d
	}
	if v, ok := req.ShippingFee.Get(); ok {
		f := int64(v)
		in.ShippingFee = &f
	}
	if v, ok := req.CouponCode.Get(); ok {
		in.CouponCode = &v
	}
	if v, ok := req.PointsRedeemed.Get(); ok {
		n := int(v)
		in.PointsRedeemed = &n
	}
	if v, ok := req.CarrierNote.Get(); ok {
		in.CarrierNote = &v
	}
	if a, ok := req.ShipAddress.Get(); ok {
		in.ShipAddress, in.KeepShipPhone = shipAddressOf(a), !a.Phone.Set
	}
	return in
}

// isOrderEditRefusal: lỗi nghiệp vụ của lần sửa đơn (trả cho client, không lưu theo khóa).
func isOrderEditRefusal(err error) bool {
	for _, e := range append(append(prepaidRefusals(), redeemRefusals()...), errForbiddenTarget,
		order.ErrNotFound, order.ErrVersionConflict, order.ErrInvalidTransition, order.ErrLockedByShipment,
		order.ErrAddressIncomplete, order.ErrDiscountNeedsApproval, order.ErrDiscountForbidden, order.ErrPriceForbidden,
		order.ErrCampaignChanged,
		order.ErrInvalidInput, order.ErrOutOfStock,
		order.ErrNotForSale, order.ErrMixedSellers, order.ErrVariantNotFound, order.ErrTotalOverflow,
		order.ErrLineDiscountExceeds, order.ErrOrderDiscountExceeds, order.ErrTrafficSourceInactive, order.ErrReturnNotAllowed,
		affiliate.ErrCommissionPaid, promotion.ErrCouponRejected, customer.ErrInvalidPhone, customer.ErrUnknownAdminUnit, customer.ErrWardNotInProvince,
	) {
		if errors.Is(err, e) {
			return true
		}
	}
	return false
}
