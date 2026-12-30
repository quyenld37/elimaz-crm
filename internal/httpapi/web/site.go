package web

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/cash"
	"elimaz.com.vn/crm/internal/platform/cache"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/platform/websites"
)

// siteTTL là hạn sống của cài đặt website trong bộ đệm (WS-4); platform.website_settings.changed làm mới sớm hơn (webcache).
const siteTTL = 60 * time.Second

// Site trả cài đặt của website site (khóa SpaceSite: mã website), ô trống không có trong câu trả lời; kèm khối
// payment của shop (TT-3; đổi cài đặt thanh toán không làm mới bộ đệm, website thấy sau tối đa siteTTL); có ETag,
// If-None-Match khớp → 304.
//
//nolint:ireturn // kiểu trả của operation do ogen sinh (gen.Handler)
func (c *Catalog) Site(ctx context.Context, tenant, site uuid.UUID, p gen.WebSiteParams) (gen.WebSiteRes, error) {
	raw, _, err := c.rc.GetOrLoad(ctx, tenant, cache.SpaceSite, site.String(), siteTTL, func(ctx context.Context) ([]byte, error) {
		var out gen.WebSiteInfo
		err := tenancy.WithTenant(ctx, c.db, tenant, func(tx pgx.Tx) error {
			s, err := websites.GetSettings(ctx, tx, site)
			if err != nil {
				return err //nolint:wrapcheck // websites đã bọc
			}
			out = siteInfo(s)
			pay, err := cash.GetWebPayment(ctx, tx)
			out.Payment = gen.NewOptWebSitePayment(gen.WebSitePayment{BankQrEnabled: pay.BankQREnabled, ExpiresMinutes: pay.ExpiresMinutes})
			return err //nolint:wrapcheck // cash đã bọc
		}, db.TxAPI)
		if err != nil {
			return nil, fmt.Errorf("đọc cài đặt cho website: %w", err)
		}
		return out.MarshalJSON()
	})
	if err != nil {
		return nil, err //nolint:wrapcheck // ReadCache đã bọc; ErrBusy giữ nguyên để đổi 503
	}
	tag := etag(raw)
	if matches(p.IfNoneMatch, tag) {
		return &gen.WebSiteNotModified{}, nil
	}
	var out gen.WebSiteInfo
	if err := out.UnmarshalJSON(raw); err != nil {
		return nil, fmt.Errorf("đọc cài đặt website trong bộ đệm: %w", err)
	}
	return &gen.WebSiteInfoHeaders{ETag: gen.NewOptString(tag), Response: out}, nil
}

func siteInfo(s websites.Settings) gen.WebSiteInfo {
	filled := func(v string) gen.OptString { return gen.OptString{Value: v, Set: v != ""} }
	return gen.WebSiteInfo{
		Hotline: filled(s.Hotline), Email: filled(s.Email), SupportHours: filled(s.SupportHours),
		ZaloUrl: filled(s.ZaloURL), FacebookUrl: filled(s.FacebookURL), InstagramUrl: filled(s.InstagramURL),
		TiktokUrl: filled(s.TiktokURL), Household: s.Household, BusinessName: filled(s.BusinessName),
		TaxCode: filled(s.TaxCode), RegisteredOn: filled(s.RegisteredOn), RegisteredAt: filled(s.RegisteredAt),
		Address: filled(s.Address), Representative: filled(s.Representative), MoitUrl: filled(s.MoitURL),
	}
}
