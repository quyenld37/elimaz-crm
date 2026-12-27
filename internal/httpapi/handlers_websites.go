package httpapi

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/websites"
)

// Website của shop (WS-1), chỉ đọc. Route khai x-authenticated vì mở được khi có MỘT trong nhiều quyền: handler tự kiểm
// bằng canAny(websiteReaders).

// websiteReaders là các quyền của các khối trong màn Website; có một quyền là thấy danh sách website.
func websiteReaders() []identity.Permission {
	return []identity.Permission{
		"content.read", "website.manage", "order.web_intake.manage", "fulfillment.carrier_accounts.read",
		"identity.service_keys.manage",
	}
}

// canAny: u có ít nhất một trong perms.
func canAny(u identity.AuthUser, perms ...identity.Permission) bool {
	return slices.ContainsFunc(perms, func(p identity.Permission) bool { return identity.Can(u, p, nil) })
}

// ListWebsites (GET /api/v1/websites): mọi website của shop, website mặc định đứng đầu.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListWebsites(ctx context.Context) (gen.ListWebsitesRes, error) {
	out := &gen.WebsiteList{Items: []gen.Website{}}
	err := h.websitesRead(ctx, func(tx pgx.Tx) error {
		sites, err := websites.List(ctx, tx)
		if err != nil {
			return err //nolint:wrapcheck // websites đã bọc
		}
		out.Items, err = websitesOut(ctx, tx, sites)
		return err
	})
	if err != nil {
		return nil, fmt.Errorf("liệt kê website: %w", err)
	}
	return out, nil
}

// GetWebsite (GET /api/v1/websites/{id}): một website; của shop khác → 404.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetWebsite(ctx context.Context, params gen.GetWebsiteParams) (gen.GetWebsiteRes, error) {
	var out gen.Website
	err := h.websitesRead(ctx, func(tx pgx.Tx) error {
		site, err := websites.Get(ctx, tx, params.ID)
		if err != nil {
			return err //nolint:wrapcheck // websites đã bọc
		}
		one, err := websitesOut(ctx, tx, []websites.Website{site})
		if err != nil {
			return err
		}
		out = one[0]
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("đọc website: %w", err)
	}
	return &out, nil
}

// websitesRead chạy fn trong transaction đọc của shop khi người gọi có một trong websiteReaders; không có → 403.
func (h *handler) websitesRead(ctx context.Context, fn func(pgx.Tx) error) error {
	if u, ok := authUser(ctx); ok && !canAny(u, websiteReaders()...) {
		return errForbiddenTarget
	}
	return h.catalogRead(ctx, fn)
}

// websitesOut kèm lần cuối website gọi CRM và trạng thái nhận đơn của từng website.
func websitesOut(ctx context.Context, tx pgx.Tx, sites []websites.Website) ([]gen.Website, error) {
	seen, err := identity.WebsitesLastSeen(ctx, tx)
	if err != nil {
		return nil, err //nolint:wrapcheck // identity đã bọc
	}
	out := make([]gen.Website, 0, len(sites))
	for _, s := range sites { // mỗi shop chỉ có vài website: đọc từng dòng
		intake, err := order.GetWebIntake(ctx, tx, s.ID)
		if err != nil {
			return nil, err //nolint:wrapcheck // order đã bọc
		}
		w := gen.Website{
			ID: s.ID, Code: s.Code, Name: s.Name, Domain: s.Domain, IsDefault: s.IsDefault, Paused: intake.Paused,
			Blocks: make([]gen.WebsiteBlocksItem, 0, len(s.Blocks)),
		}
		for _, b := range s.Blocks {
			w.Blocks = append(w.Blocks, gen.WebsiteBlocksItem(b))
		}
		if at, ok := seen[s.ID]; ok {
			w.LastSeenAt = gen.NewOptDateTime(at)
		}
		out = append(out, w)
	}
	return out, nil
}

// siteOf trả mã website mà nhân viên chọn (tham số websiteId; trống: website mặc định của shop); không có, hay của shop
// khác → websites.ErrNotFound (404).
func siteOf(ctx context.Context, tx pgx.Tx, id gen.OptUUID) (uuid.UUID, error) {
	w, err := websites.Resolve(ctx, tx, id.Or(uuid.Nil))
	return w.ID, err //nolint:wrapcheck // websites đã bọc
}

// siteRead chạy fn trong transaction đọc của shop với website id đã tìm (siteOf).
func (h *handler) siteRead(ctx context.Context, id gen.OptUUID, fn func(tx pgx.Tx, site uuid.UUID) error) error {
	return h.catalogRead(ctx, func(tx pgx.Tx) error {
		site, err := siteOf(ctx, tx, id)
		if err != nil {
			return err
		}
		return fn(tx, site)
	})
}

// siteWrite là refusableWrite (200) cho cài đặt của một website: change nhận mã website đã tìm (siteOf); website không có
// cũng là câu trả lời, không lưu theo khóa chống trùng.
func (h *handler) siteWrite(ctx context.Context, id gen.OptUUID, refusal func(error) bool, what string,
	change func(tx pgx.Tx, u identity.AuthUser, site uuid.UUID) (any, error),
) (any, error) {
	refused := func(err error) bool { return refusal(err) || errors.Is(err, websites.ErrNotFound) }
	return h.refusableWrite(ctx, http.StatusOK, refused, what, func(tx pgx.Tx, u identity.AuthUser) (any, error) {
		site, err := siteOf(ctx, tx, id)
		if err != nil {
			return nil, err
		}
		return change(tx, u, site)
	})
}

// siteAudit thêm mã website vào giá trị audit của một cài đặt theo website.
func siteAudit(site uuid.UUID, fields map[string]any) map[string]any {
	fields["websiteId"] = site.String()
	return fields
}
