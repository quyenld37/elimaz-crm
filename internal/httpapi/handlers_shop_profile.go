package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/logging"
)

// Vùng shop_profile (plan cai-dat-may-chu, CD-1): thông tin shop in lên phiếu (platform.settings khóa "shop.profile").
// Đọc chỉ cần đăng nhập, sửa cần shop.settings.manage (bảng route); thông tin hộ kinh doanh chỉ trả cho người có quyền
// đó. Audit ghi ở đây, cùng tx, chỉ tên ô đổi.

// GetShopProfile (GET /api/v1/settings/shop): chưa nhập → mọi ô rỗng, version 0. Thiếu shop.settings.manage → không có
// trường business.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetShopProfile(ctx context.Context) (gen.GetShopProfileRes, error) {
	var p fulfillment.ShopProfile
	var version int64
	var senders []fulfillment.ShopSender
	if err := h.catalogRead(ctx, func(tx pgx.Tx) (err error) {
		if p, version, err = fulfillment.GetShopProfile(ctx, tx); err != nil {
			return err //nolint:wrapcheck // fulfillment đã bọc
		}
		senders, err = fulfillment.ListShopSenders(ctx, tx)
		return err //nolint:wrapcheck // fulfillment đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đọc thông tin shop: %w", err)
	}
	out := shopProfileOut(p, version, senders)
	if u, ok := authUser(ctx); !ok || !identity.Can(u, "shop.settings.manage", nil) {
		out.Business = gen.OptShopBusinessProfile{}
	}
	return out, nil
}

// PutShopProfile (PUT /api/v1/settings/shop): ghi khi version khớp (0: chưa lưu lần nào; lệch → 409). SĐT chuẩn hóa về
// +84… (sai → 422 invalid_phone); sai luật khác → 422 setting_out_of_range. Vắng business thì giữ bản đang lưu.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) PutShopProfile(ctx context.Context, req *gen.PutShopProfileRequest, _ gen.PutShopProfileParams) (gen.PutShopProfileRes, error) {
	next := fulfillment.ShopProfile{
		Name: strings.TrimSpace(req.Name), Address: logging.Address(strings.TrimSpace(req.Address)),
	}
	if raw := strings.TrimSpace(req.Phone); raw != "" {
		phone, err := customer.NormalizePhone(raw)
		if err != nil {
			return nil, fmt.Errorf("SĐT shop: %w", err)
		}
		next.Phone = phone
	}
	out, err := h.refusableWrite(ctx, http.StatusOK, isShipmentRefusal, "ghi thông tin shop",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			before, _, err := fulfillment.GetShopProfile(ctx, tx)
			if err != nil {
				return nil, err //nolint:wrapcheck // fulfillment đã bọc
			}
			p := next // fn có thể chạy lại (ADR-46)
			p.Business = before.Business
			if b, ok := req.Business.Get(); ok {
				p.Business = fulfillment.BusinessProfile{
					Name: strings.TrimSpace(b.Name), Address: strings.TrimSpace(b.Address),
					TaxCode: strings.TrimSpace(b.TaxCode), Place: strings.TrimSpace(b.Place),
				}
			}
			actor := fulfillment.Actor{TenantID: u.TenantID, UserID: u.UserID}
			if err := fulfillment.PutShopProfile(ctx, tx, actor, req.Version, p); err != nil {
				return nil, err //nolint:wrapcheck // sentinel của fulfillment
			}
			b, a := map[string]any{}, map[string]any{}
			for _, field := range before.ChangedFields(p) {
				b[field], a[field] = "old", "new"
			}
			senders, err := fulfillment.ListShopSenders(ctx, tx)
			if err != nil {
				return nil, err //nolint:wrapcheck // fulfillment đã bọc
			}
			return shopProfileOut(p, req.Version+1, senders),
				h.audit(ctx, tx, u, "shop.profile.update", "shop.profile", u.TenantID, b, a)
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.ShopProfile), nil //nolint:forcetypeassert // fn trên trả *gen.ShopProfile
}

func shopProfileOut(p fulfillment.ShopProfile, version int64, senders []fulfillment.ShopSender) *gen.ShopProfile {
	from := make([]gen.ShopSender, 0, len(senders))
	for _, s := range senders {
		from = append(from, gen.ShopSender{WarehouseId: s.WarehouseID, Phone: string(s.Phone), Address: string(s.Address)})
	}
	return &gen.ShopProfile{
		Name: p.Name, Phone: string(p.Phone), Address: string(p.Address),
		Business: gen.NewOptShopBusinessProfile(gen.ShopBusinessProfile{
			Name: p.Business.Name, Address: p.Business.Address, TaxCode: p.Business.TaxCode, Place: p.Business.Place,
		}),
		Senders: from,
		Version: version,
	}
}
