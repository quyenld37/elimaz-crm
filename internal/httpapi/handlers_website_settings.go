package httpapi

import (
	"context"
	"errors"
	"fmt"
	"net/http"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/websites"
)

// Cài đặt của từng website (WS-4): thông tin chân trang và trang chính sách.

// GetWebsiteSettings (GET /api/v1/websites/{id}/settings): chưa lưu lần nào → mọi ô trống, version 0.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetWebsiteSettings(ctx context.Context, params gen.GetWebsiteSettingsParams) (gen.GetWebsiteSettingsRes, error) {
	var out *gen.WebsiteSettings
	err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		site, err := websites.Get(ctx, tx, params.ID)
		if err != nil {
			return err //nolint:wrapcheck // websites đã bọc
		}
		s, err := websites.GetSettings(ctx, tx, site.ID)
		out = websiteSettingsOut(s)
		return err //nolint:wrapcheck // websites đã bọc
	})
	if err != nil {
		return nil, fmt.Errorf("đọc cài đặt website: %w", err)
	}
	return out, nil
}

// SaveWebsiteSettings (PUT /api/v1/websites/{id}/settings) lưu cả bộ ô; audit chỉ ghi tên ô đã đổi (ô có SĐT, địa chỉ).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) SaveWebsiteSettings(ctx context.Context, req *gen.WebsiteSettings, params gen.SaveWebsiteSettingsParams) (gen.SaveWebsiteSettingsRes, error) {
	save := func(tx pgx.Tx, u identity.AuthUser) (any, error) {
		before, after, err := websites.SaveSettings(ctx, tx, params.ID, websiteSettingsIn(req), u.TenantID, u.UserID, h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của websites
		}
		if _, _, err := h.d.Events.Emit(ctx, tx, queue.NewQueue(), events.Event{
			TenantID: u.TenantID, AggregateType: websites.AggregateSettings, AggregateID: params.ID.String(),
			Seq: int64(after.Version), Topic: websites.TopicSettingsChanged,
			Payload: websites.SettingsChanged{WebsiteID: params.ID, Version: after.Version},
		}); err != nil {
			return nil, fmt.Errorf("phát %s: %w", websites.TopicSettingsChanged, err)
		}
		return websiteSettingsOut(after), h.audit(ctx, tx, u, "website.settings.save", "platform.website_settings", params.ID,
			map[string]any{"version": before.Version},
			map[string]any{"version": after.Version, "changed": after.ChangedFields(before)})
	}
	out, err := h.refusableWrite(ctx, http.StatusOK, isSettingsRefusal, "lưu cài đặt website", save)
	if err != nil {
		return nil, err
	}
	return out.(*gen.WebsiteSettings), nil //nolint:forcetypeassert // save trả *gen.WebsiteSettings
}

// isSettingsRefusal: lỗi nghiệp vụ của SaveSettings — trả lời, không lưu theo khóa chống trùng.
func isSettingsRefusal(err error) bool {
	_, badField := errors.AsType[*websites.FieldError](err)
	return badField || errors.Is(err, websites.ErrVersionConflict) || errors.Is(err, websites.ErrNotFound)
}

func websiteSettingsOut(s websites.Settings) *gen.WebsiteSettings {
	return &gen.WebsiteSettings{
		Hotline: s.Hotline, Email: s.Email, SupportHours: s.SupportHours, ZaloUrl: s.ZaloURL, FacebookUrl: s.FacebookURL,
		InstagramUrl: s.InstagramURL, TiktokUrl: s.TiktokURL, Household: s.Household, BusinessName: s.BusinessName,
		TaxCode: s.TaxCode, RegisteredOn: s.RegisteredOn, RegisteredAt: s.RegisteredAt, Address: s.Address,
		Representative: s.Representative, MoitUrl: s.MoitURL, Version: s.Version,
	}
}

func websiteSettingsIn(r *gen.WebsiteSettings) websites.Settings {
	return websites.Settings{
		Hotline: r.Hotline, Email: r.Email, SupportHours: r.SupportHours, ZaloURL: r.ZaloUrl, FacebookURL: r.FacebookUrl,
		InstagramURL: r.InstagramUrl, TiktokURL: r.TiktokUrl, Household: r.Household, BusinessName: r.BusinessName,
		TaxCode: r.TaxCode, RegisteredOn: r.RegisteredOn, RegisteredAt: r.RegisteredAt, Address: r.Address,
		Representative: r.Representative, MoitURL: r.MoitUrl, Version: r.Version,
	}
}

// WebSite (GET /api/v1/web/site): cài đặt của website mang khóa.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) WebSite(ctx context.Context, params gen.WebSiteParams) (gen.WebSiteRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	return h.d.webCatalog.Site(ctx, u.TenantID, u.WebsiteID, params) //nolint:wrapcheck // lỗi đổi mã ở errors.go
}
