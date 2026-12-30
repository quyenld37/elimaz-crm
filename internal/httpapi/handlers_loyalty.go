package httpapi

import (
	"context"
	"fmt"
	"net/http"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/promotion"
)

// Vùng loyalty (plan tich-diem-may-chu, TD-1): cài đặt tích điểm (platform.settings khóa "loyalty"). Đọc chỉ cần đăng
// nhập, sửa cần promotion.loyalty.manage (bảng route). Audit ghi ở đây, cùng tx, đủ số cũ và số mới (không có dữ liệu cá
// nhân).

// GetLoyaltySettings (GET /api/v1/settings/loyalty): chưa lưu → số mặc định, version 0.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetLoyaltySettings(ctx context.Context) (gen.GetLoyaltySettingsRes, error) {
	var s promotion.LoyaltySettings
	var version int64
	if err := h.catalogRead(ctx, func(tx pgx.Tx) (err error) {
		s, version, err = promotion.GetLoyaltySettings(ctx, tx)
		return err //nolint:wrapcheck // promotion đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đọc cài đặt tích điểm: %w", err)
	}
	return loyaltySettingsOut(s, version), nil
}

// PutLoyaltySettings (PUT /api/v1/settings/loyalty): ghi khi version khớp (0: chưa lưu lần nào; lệch → 409); ô ngoài
// khoảng → 422 setting_out_of_range kèm field.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) PutLoyaltySettings(ctx context.Context, req *gen.PutLoyaltySettingsRequest, _ gen.PutLoyaltySettingsParams) (gen.PutLoyaltySettingsRes, error) {
	next := promotion.LoyaltySettings{
		Enabled: req.Enabled, EarnUnit: req.EarnUnit, RedeemValue: req.RedeemValue, MinRedeem: req.MinRedeem,
		MaxRedeemPct: req.MaxRedeemPct, SkipDiscounted: req.SkipDiscounted, SkipRedeemed: req.SkipRedeemed,
	}
	out, err := h.refusableWrite(ctx, http.StatusOK, isPromotionRefusal, "ghi cài đặt tích điểm",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			before, _, err := promotion.GetLoyaltySettings(ctx, tx)
			if err != nil {
				return nil, err //nolint:wrapcheck // promotion đã bọc
			}
			if err := promotion.PutLoyaltySettings(ctx, tx, req.Version, next); err != nil {
				return nil, err //nolint:wrapcheck // sentinel của promotion
			}
			return loyaltySettingsOut(next, req.Version+1),
				h.audit(ctx, tx, u, "promotion.loyalty.update", "promotion.loyalty", u.TenantID,
					loyaltyAudit(before), loyaltyAudit(next))
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.LoyaltySettings), nil //nolint:forcetypeassert // fn trên trả *gen.LoyaltySettings
}

func loyaltyAudit(s promotion.LoyaltySettings) map[string]any {
	return map[string]any{
		"enabled": s.Enabled, "earnUnit": s.EarnUnit, "redeemValue": s.RedeemValue, "minRedeem": s.MinRedeem,
		"maxRedeemPct": s.MaxRedeemPct, "skipDiscounted": s.SkipDiscounted, "skipRedeemed": s.SkipRedeemed,
	}
}

func loyaltySettingsOut(s promotion.LoyaltySettings, version int64) *gen.LoyaltySettings {
	return &gen.LoyaltySettings{
		Enabled: s.Enabled, EarnUnit: s.EarnUnit, RedeemValue: s.RedeemValue, MinRedeem: s.MinRedeem,
		MaxRedeemPct: s.MaxRedeemPct, SkipDiscounted: s.SkipDiscounted, SkipRedeemed: s.SkipRedeemed, Version: version,
	}
}
