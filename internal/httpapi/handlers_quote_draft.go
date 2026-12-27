package httpapi

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/inventory"
)

// RequestDraftShippingQuotes (POST /api/v1/shipping-quotes, fulfillment.quote ở kho gửi) → 200: phí các hãng cho đơn chưa
// lưu. Đọc tài khoản trong transaction ngắn, gọi hãng sau khi đóng transaction; không ghi gì.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) RequestDraftShippingQuotes(ctx context.Context, req *gen.DraftShippingQuotesRequest) (gen.RequestDraftShippingQuotesRes, error) {
	s, err := h.fulfillmentService()
	if err != nil {
		return nil, err
	}
	in := fulfillment.DraftQuoteInput{
		ProvinceCode: req.ProvinceCode, WardCode: req.WardCode, ItemCount: int(req.ItemCount.Or(0)),
		WeightGrams: int(req.WeightGrams.Or(0)), LengthCm: int(req.LengthCm.Or(0)), WidthCm: int(req.WidthCm.Or(0)),
		HeightCm: int(req.HeightCm.Or(0)), COD: int64(req.CodAmount), DeclaredValue: int64(req.DeclaredValue.Or(0)),
	}
	if o, ok := req.Options.Get(); ok {
		opts := carrierOptionsIn(o)
		in.Options = &opts
	}
	var quotes *fulfillment.DraftQuotes
	if err := h.inventoryRead(ctx, func(tx pgx.Tx, u identity.AuthUser) (err error) {
		run := in
		if run.WarehouseID = req.WarehouseId.Or(uuid.Nil); run.WarehouseID == uuid.Nil {
			if run.WarehouseID, err = inventory.DefaultWarehouse(ctx, tx); err != nil {
				return fmt.Errorf("đọc kho chính: %w", err)
			}
		}
		if err := canAt(u, run.WarehouseID, permQuote); err != nil {
			return err
		}
		if run.SellerID, err = catalog.DefaultSeller(ctx, tx); err != nil {
			return err //nolint:wrapcheck // sentinel của catalog
		}
		quotes, err = s.PrepareDraftQuotes(ctx, tx, run)
		return err //nolint:wrapcheck // lỗi đọc của fulfillment
	}); err != nil {
		return nil, fmt.Errorf("báo phí cho đơn chưa lưu: %w", err)
	}
	rows := quotes.Run(ctx, 0)
	out := &gen.ShippingQuoteList{Items: make([]gen.ShippingQuote, 0, len(rows))}
	for _, r := range rows {
		q := shippingQuoteOut(r)
		q.QuoteId.Reset() // không có dòng nào được lưu
		out.Items = append(out.Items, q)
	}
	return out, nil
}

// saveShippingDraft ghi lựa chọn gửi hãng v của đơn trong transaction tạo, sửa đơn; không gửi thì giữ nguyên.
func saveShippingDraft(ctx context.Context, tx pgx.Tx, orderID uuid.UUID, v gen.OptOrderShippingDraft) error {
	d, ok := v.Get()
	if !ok {
		return nil
	}
	return fulfillment.SaveShippingDraft(ctx, tx, orderID, fulfillment.ShippingDraft{ //nolint:wrapcheck // fulfillment đã bọc
		CarrierAccountID: optUUID(d.CarrierAccountId), Service: d.Service.Or(""), WeightGrams: int(d.WeightGrams.Or(0)),
		LengthCm: int(d.LengthCm.Or(0)), WidthCm: int(d.WidthCm.Or(0)), HeightCm: int(d.HeightCm.Or(0)),
		DeclaredValue: optMoney(d.DeclaredValue), FeeOnRefuse: optMoney(d.FeeOnRefuse), PartialDelivery: d.PartialDelivery,
	})
}

func shippingDraftOut(d *fulfillment.ShippingDraft) gen.OptOrderShippingDraft {
	if d == nil {
		return gen.OptOrderShippingDraft{}
	}
	out := gen.OrderShippingDraft{Service: nonEmpty(d.Service), PartialDelivery: d.PartialDelivery}
	if d.CarrierAccountID != nil {
		out.CarrierAccountId = gen.NewOptUUID(*d.CarrierAccountID)
	}
	for dst, v := range map[*gen.OptInt32]int{
		&out.WeightGrams: d.WeightGrams, &out.LengthCm: d.LengthCm, &out.WidthCm: d.WidthCm, &out.HeightCm: d.HeightCm,
	} {
		if v > 0 {
			*dst = gen.NewOptInt32(int32(v)) //nolint:gosec // CHECK của database ≤ 1.000.000
		}
	}
	setMoney(&out.DeclaredValue, d.DeclaredValue)
	setMoney(&out.FeeOnRefuse, d.FeeOnRefuse)
	return gen.NewOptOrderShippingDraft(out)
}
