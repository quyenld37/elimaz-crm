package httpapi

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/order"
)

// QuoteStaffCampaigns (POST /api/v1/orders/campaign-prices, order.create): giá chiến dịch lúc này của các biến thể cho đơn
// đang lên, chỉ đọc. Chỉ tính chiến dịch áp mọi đơn, của người bán mặc định.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) QuoteStaffCampaigns(ctx context.Context, req *gen.QuoteStaffCampaignsRequest) (gen.QuoteStaffCampaignsRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	var ps []order.CampaignPrice
	if err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, seller uuid.UUID) (err error) {
		ps, err = order.QuoteStaffCampaigns(ctx, tx, seller, req.VariantIds, h.now())
		return err //nolint:wrapcheck // sentinel của order
	}); err != nil {
		return nil, fmt.Errorf("hỏi giá chiến dịch: %w", err)
	}
	return &gen.CampaignPriceList{Items: campaignPricesOut(ps)}, nil
}

func campaignPricesOut(ps []order.CampaignPrice) []gen.CampaignPrice {
	out := make([]gen.CampaignPrice, 0, len(ps))
	for _, p := range ps {
		g := gen.CampaignPrice{VariantId: p.VariantID, ListPrice: gen.Money(p.ListPrice)}
		if p.Campaign != nil {
			g.Campaign = gen.NewOptLineCampaign(lineCampaignOut(*p.Campaign))
		}
		out = append(out, g)
	}
	return out
}

func lineCampaignOut(c order.ItemCampaign) gen.LineCampaign {
	return gen.LineCampaign{
		ID: c.ID, Name: c.Name, Percent: int32(c.Percent), UnitDiscount: gen.Money(c.UnitDiscount), //nolint:gosec // G115: 1–99
		AllowCoupon: !c.NoCoupon,
	}
}

func campaignClaimIn(c gen.OptLineCampaignRef) *order.CampaignClaim {
	v, ok := c.Get()
	if !ok {
		return nil
	}
	return &order.CampaignClaim{ID: v.ID, UnitDiscount: int64(v.UnitDiscount)}
}
