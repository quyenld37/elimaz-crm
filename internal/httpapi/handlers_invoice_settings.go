package httpapi

import (
	"context"
	"fmt"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/invoice"
)

// Cài đặt hóa đơn điện tử (docs/plan/ky-thuat/hoa-don-dien-tu-may-chu.md, PR HD-1). Đọc và ghi đều cần
// invoice.settings.manage. Audit chỉ ghi lựa chọn và số lượng, không ghi mẫu thông tin người mua.

// GetInvoiceSettings (GET /api/v1/invoice/settings): chưa lưu → mặc định, version 0.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetInvoiceSettings(ctx context.Context) (gen.GetInvoiceSettingsRes, error) {
	var out *gen.InvoiceSettings
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		s, version, err := invoice.GetSettings(ctx, tx)
		if err != nil {
			return err //nolint:wrapcheck // invoice đã bọc
		}
		out, err = invoiceSettingsOut(ctx, tx, s, version)
		return err
	}); err != nil {
		return nil, fmt.Errorf("đọc cài đặt hóa đơn điện tử: %w", err)
	}
	return out, nil
}

// PutInvoiceSettings (PUT /api/v1/invoice/settings): ghi khi version khớp (0: chưa lưu lần nào; lệch → 409); ô sai luật →
// 422 setting_out_of_range kèm field.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) PutInvoiceSettings(ctx context.Context, req *gen.PutInvoiceSettingsRequest, _ gen.PutInvoiceSettingsParams) (gen.PutInvoiceSettingsRes, error) {
	next := invoice.Settings{
		Orders: req.Orders, StartDay: req.StartDay, Apply: string(req.Apply),
		Block: invoice.BlockRules{
			NoName: req.Block.NoName, NoUnit: req.Block.NoUnit, BelowCost: req.Block.BelowCost,
			NegativeStock: req.Block.NegativeStock, ZeroTotal: req.Block.ZeroTotal,
		},
		ParentName: req.ParentName, ParentCode: req.ParentCode, SkipVariantIDs: req.SkipVariantIds,
		Zero: string(req.Zero), ZeroSuffix: req.ZeroSuffix, Ship: string(req.Ship), Pay: string(req.Pay),
		BuyerName: req.BuyerName, BuyerPhone: req.BuyerPhone, BuyerAddress: req.BuyerAddress,
	}
	out, err := h.refusableWrite(ctx, http.StatusOK, isInvoiceRefusal, "ghi cài đặt hóa đơn điện tử",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			before, _, err := invoice.GetSettings(ctx, tx)
			if err != nil {
				return nil, err //nolint:wrapcheck // invoice đã bọc
			}
			if err := invoice.PutSettings(ctx, tx, req.Version, next, u.UserID); err != nil {
				return nil, err //nolint:wrapcheck // sentinel của invoice
			}
			out, err := invoiceSettingsOut(ctx, tx, next, req.Version+1)
			if err != nil {
				return nil, err
			}
			return out, h.audit(ctx, tx, u, "invoice.settings.update", "invoice.settings", u.TenantID,
				invoiceSettingsAudit(before), invoiceSettingsAudit(next))
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.InvoiceSettings), nil //nolint:forcetypeassert // fn trên trả *gen.InvoiceSettings
}

func invoiceSettingsAudit(s invoice.Settings) map[string]any {
	return map[string]any{
		"orders": s.Orders, "startDay": s.StartDay, "apply": s.Apply,
		"blockNoName": s.Block.NoName, "blockNoUnit": s.Block.NoUnit, "blockBelowCost": s.Block.BelowCost,
		"blockNegativeStock": s.Block.NegativeStock, "blockZeroTotal": s.Block.ZeroTotal,
		"parentName": s.ParentName, "parentCode": s.ParentCode, "skipVariantCount": len(s.SkipVariantIDs),
		"zero": s.Zero, "ship": s.Ship, "pay": s.Pay,
	}
}

// invoiceSettingsOut dựng câu trả lời, kèm tên các sản phẩm "không tạo hóa đơn" của người bán mặc định (ADR-29). Danh
// sách rỗng thì không hỏi người bán.
func invoiceSettingsOut(ctx context.Context, tx pgx.Tx, s invoice.Settings, version int64) (*gen.InvoiceSettings, error) {
	skip := s.SkipVariantIDs
	if skip == nil {
		skip = []uuid.UUID{}
	}
	names := make([]gen.InvoiceSkipVariant, 0, len(skip))
	if len(skip) > 0 {
		seller, err := catalog.DefaultSeller(ctx, tx)
		if err != nil {
			return nil, fmt.Errorf("đọc người bán mặc định: %w", err)
		}
		variants, err := invoice.SkipVariants(ctx, tx, seller, skip)
		if err != nil {
			return nil, err //nolint:wrapcheck // invoice đã bọc
		}
		for _, v := range variants {
			names = append(names, gen.InvoiceSkipVariant{VariantId: v.VariantID, ProductName: v.ProductName, Color: v.Color, Size: v.Size})
		}
	}
	return &gen.InvoiceSettings{
		Orders: s.Orders, StartDay: s.StartDay, Apply: gen.InvoiceSettingsApply(s.Apply),
		Block: gen.InvoiceBlockRules{
			NoName: s.Block.NoName, NoUnit: s.Block.NoUnit, BelowCost: s.Block.BelowCost,
			NegativeStock: s.Block.NegativeStock, ZeroTotal: s.Block.ZeroTotal,
		},
		ParentName: s.ParentName, ParentCode: s.ParentCode, SkipVariantIds: skip, SkipVariants: names,
		Zero: gen.InvoiceSettingsZero(s.Zero), ZeroSuffix: s.ZeroSuffix, Ship: gen.InvoiceSettingsShip(s.Ship),
		Pay: gen.InvoiceSettingsPay(s.Pay), BuyerName: s.BuyerName, BuyerPhone: s.BuyerPhone, BuyerAddress: s.BuyerAddress,
		Version: version,
	}, nil
}
