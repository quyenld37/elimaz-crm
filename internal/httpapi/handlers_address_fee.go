package httpapi

import (
	"context"
	"fmt"
	"net/http"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/identity"
)

// Xem trước phí đổi địa chỉ (Task 624, SPX 2.3): POST ghi một lần ước tính + lệnh nền (lời gọi hãng không chạy trong
// handler), GET đọc kết quả. Xem trước chỉ đọc ở hãng, không đổi vận đơn nên không ghi audit (như so phí).

// RequestAddressFeeEstimate (POST /api/v1/shipments/{id}/address-fee-estimates, fulfillment.ship theo kho của tài
// khoản hãng) → 201 {id, status: pending}. Hãng không ước tính, vận đơn không đổi được địa chỉ → 409
// address_fee_not_available; tỉnh/phường chưa khớp hãng → 422 address_unmapped; vận đơn lạ → 404.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) RequestAddressFeeEstimate(ctx context.Context, req *gen.AddressFeeEstimateRequest,
	params gen.RequestAddressFeeEstimateParams,
) (gen.RequestAddressFeeEstimateRes, error) {
	svc, err := h.fulfillmentService()
	if err != nil {
		return nil, err
	}
	out, err := h.sellerShipmentWrite(ctx, http.StatusCreated, isShipmentRefusal, "xem trước phí đổi địa chỉ", params.ID,
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			e, err := svc.RequestAddressFee(ctx, tx, params.ID, fulfillment.AddressFeeInput{
				ProvinceCode: req.ProvinceCode, WardCode: req.WardCode, Authorize: shipAuthorize(u, permShip, nil),
			}, orderActor(u))
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của fulfillment
			}
			return addressFeeOut(e), nil
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.AddressFeeEstimate), nil //nolint:forcetypeassert // fn trên trả *gen.AddressFeeEstimate
}

// GetAddressFeeEstimate (GET /api/v1/shipments/{id}/address-fee-estimates/{estimateId}, fulfillment.read theo kho) →
// 200. Thiếu phạm vi, vận đơn lạ, lần ước tính của vận đơn khác → 404.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetAddressFeeEstimate(ctx context.Context, params gen.GetAddressFeeEstimateParams,
) (gen.GetAddressFeeEstimateRes, error) {
	var e fulfillment.AddressFeeEstimate
	if err := h.inventoryRead(ctx, func(tx pgx.Tx, u identity.AuthUser) error {
		s, err := readableShipment(ctx, tx, u, params.ID)
		if err != nil {
			return err
		}
		e, err = fulfillment.AddressFeeEstimateOf(ctx, tx, s.ID, params.EstimateId)
		return err //nolint:wrapcheck // sentinel của fulfillment
	}); err != nil {
		return nil, fmt.Errorf("đọc xem trước phí đổi địa chỉ: %w", err)
	}
	return addressFeeOut(e), nil
}

func addressFeeOut(e fulfillment.AddressFeeEstimate) *gen.AddressFeeEstimate {
	out := &gen.AddressFeeEstimate{ID: e.ID, Status: gen.AddressFeeEstimateStatus(e.Status)}
	if e.ShippingFee != nil {
		out.ShippingFee = gen.NewOptMoney(gen.Money(*e.ShippingFee))
	}
	if e.AdjustmentFee != nil {
		out.AdjustmentFee = gen.NewOptMoney(gen.Money(*e.AdjustmentFee))
	}
	if e.ErrorCode != "" {
		out.ErrorCode = gen.NewOptString(e.ErrorCode)
	}
	return out
}
