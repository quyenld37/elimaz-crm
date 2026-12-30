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

// Tên xuất hóa đơn và ghép sản phẩm (docs/plan/ky-thuat/hoa-don-dien-tu-may-chu.md, PR HD-2). Mọi route cần
// invoice.product.manage. Sản phẩm là của người bán mặc định (ADR-29).

const (
	entityInvoiceName    = "invoice.name"
	entityInvoiceVariant = "invoice.variant_name"
)

// ListInvoiceNames (GET /api/v1/invoice/names): tên mới trước, kèm số sản phẩm đang ghép.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListInvoiceNames(ctx context.Context, params gen.ListInvoiceNamesParams) (gen.ListInvoiceNamesRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	f := invoice.NameFilter{Q: params.Q.Or(""), Limit: params.Limit.Or(0)}
	if params.Active.Set {
		f.Active = &params.Active.Value
	}
	if params.Matched.Set {
		f.Matched = &params.Matched.Value
	}
	if params.Cursor.Set {
		f.Cursor = &params.Cursor.Value
	}
	out := &gen.InvoiceNamePage{Items: []gen.InvoiceName{}}
	if err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, seller uuid.UUID) error {
		items, next, err := invoice.ListNames(ctx, tx, seller, f)
		if err != nil {
			return err //nolint:wrapcheck // invoice đã bọc
		}
		for _, n := range items {
			out.Items = append(out.Items, *invoiceNameOut(n))
		}
		if next != nil {
			out.NextCursor = gen.NewOptUUID(*next)
		}
		return nil
	}); err != nil {
		return nil, fmt.Errorf("đọc tên xuất hóa đơn: %w", err)
	}
	return out, nil
}

// CreateInvoiceName (POST /api/v1/invoice/names): thêm tên; trùng → 409 invoice_name_taken.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CreateInvoiceName(ctx context.Context, req *gen.CreateInvoiceNameRequest, _ gen.CreateInvoiceNameParams) (gen.CreateInvoiceNameRes, error) {
	out, err := h.refusableWrite(ctx, http.StatusCreated, isInvoiceRefusal, "thêm tên xuất hóa đơn",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			n, err := invoice.CreateName(ctx, tx, u.TenantID, req.Name, req.Active.Or(true))
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của invoice
			}
			return invoiceNameOut(n), h.audit(ctx, tx, u, "invoice.name.create", entityInvoiceName, n.ID, nil, n.AuditFields())
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.InvoiceName), nil //nolint:forcetypeassert // fn trên trả *gen.InvoiceName
}

// UpdateInvoiceName (PATCH /api/v1/invoice/names/{id}): sửa tên, bật tắt khi version khớp; tắt thì gỡ mọi ghép của tên
// và trả số đã gỡ.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) UpdateInvoiceName(ctx context.Context, req *gen.UpdateInvoiceNameRequest, params gen.UpdateInvoiceNameParams) (gen.UpdateInvoiceNameRes, error) {
	var patch invoice.NamePatch
	if req.Name.Set {
		patch.Name = &req.Name.Value
	}
	if req.Active.Set {
		patch.Active = &req.Active.Value
	}
	out, err := h.refusableWrite(ctx, http.StatusOK, isInvoiceRefusal, "sửa tên xuất hóa đơn",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			before, after, unmatched, err := invoice.UpdateName(ctx, tx, params.ID, req.Version, patch)
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của invoice
			}
			seller, err := catalog.DefaultSeller(ctx, tx)
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của catalog
			}
			n, err := invoice.GetName(ctx, tx, seller, params.ID)
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của invoice
			}
			fields := after.AuditFields()
			fields["unmatched"] = unmatched
			return &gen.InvoiceNameUpdated{Name: *invoiceNameOut(n), Unmatched: unmatched},
				h.audit(ctx, tx, u, "invoice.name.update", entityInvoiceName, params.ID, before.AuditFields(), fields)
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.InvoiceNameUpdated), nil //nolint:forcetypeassert // fn trên trả *gen.InvoiceNameUpdated
}

// ListInvoiceVariants (GET /api/v1/invoice/variants): sản phẩm (màu, size) kèm tên đang ghép; tab unmatched chỉ dòng
// chưa ghép.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListInvoiceVariants(ctx context.Context, params gen.ListInvoiceVariantsParams) (gen.ListInvoiceVariantsRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	f := invoice.VariantFilter{
		UnmatchedOnly: params.Tab.Or(gen.ListInvoiceVariantsTabAll) == gen.ListInvoiceVariantsTabUnmatched,
		Q:             params.Q.Or(""), Limit: params.Limit.Or(0),
	}
	if params.CategoryId.Set {
		f.CategoryID = &params.CategoryId.Value
	}
	if params.NameId.Set {
		f.NameID = &params.NameId.Value
	}
	if params.Cursor.Set {
		f.Cursor = &params.Cursor.Value
	}
	out := &gen.InvoiceVariantPage{Items: []gen.InvoiceVariant{}}
	if err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, seller uuid.UUID) error {
		items, next, err := invoice.ListVariants(ctx, tx, seller, f)
		if err != nil {
			return err //nolint:wrapcheck // invoice đã bọc
		}
		for _, v := range items {
			out.Items = append(out.Items, invoiceVariantOut(v))
		}
		if next != nil {
			out.NextCursor = gen.NewOptUUID(*next)
		}
		return nil
	}); err != nil {
		return nil, fmt.Errorf("đọc sản phẩm ghép tên xuất hóa đơn: %w", err)
	}
	return out, nil
}

// CountInvoiceVariants (GET /api/v1/invoice/variants/counts): số trên hai tab Ghép sản phẩm, Sản phẩm chưa ghép.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CountInvoiceVariants(ctx context.Context) (gen.CountInvoiceVariantsRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	out := &gen.InvoiceVariantCounts{}
	if err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, seller uuid.UUID) (err error) {
		out.All, out.Unmatched, err = invoice.CountVariants(ctx, tx, seller)
		return err //nolint:wrapcheck // invoice đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đếm sản phẩm ghép tên xuất hóa đơn: %w", err)
	}
	return out, nil
}

// PutInvoiceVariantName (PUT /api/v1/invoice/variants/{variantId}/name): ghép, hoặc đổi sang tên khác; tên đã tắt → 409
// invoice_name_inactive.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) PutInvoiceVariantName(ctx context.Context, req *gen.PutInvoiceVariantNameRequest, params gen.PutInvoiceVariantNameParams) (gen.PutInvoiceVariantNameRes, error) {
	out, err := h.refusableWrite(ctx, http.StatusOK, isInvoiceRefusal, "ghép sản phẩm với tên xuất hóa đơn",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			seller, err := catalog.DefaultSeller(ctx, tx)
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của catalog
			}
			if err := invoice.MatchVariant(ctx, tx, u.TenantID, seller, params.VariantId, req.NameId, u.UserID); err != nil {
				return nil, err //nolint:wrapcheck // sentinel của invoice
			}
			return &gen.InvoiceVariantMatch{VariantId: params.VariantId, NameId: req.NameId},
				h.audit(ctx, tx, u, "invoice.variant.match", entityInvoiceVariant, params.VariantId, nil,
					map[string]any{"nameId": req.NameId.String()})
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.InvoiceVariantMatch), nil //nolint:forcetypeassert // fn trên trả *gen.InvoiceVariantMatch
}

// UnmatchInvoiceVariants (POST /api/v1/invoice/variants/unmatch): hủy ghép các sản phẩm được chọn, trả số đã gỡ. Audit
// một dòng trên tenant, ghi số lượng.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) UnmatchInvoiceVariants(ctx context.Context, req *gen.UnmatchInvoiceVariantsRequest, _ gen.UnmatchInvoiceVariantsParams) (gen.UnmatchInvoiceVariantsRes, error) {
	out, err := h.refusableWrite(ctx, http.StatusOK, isInvoiceRefusal, "hủy ghép sản phẩm",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			n, err := invoice.UnmatchVariants(ctx, tx, req.VariantIds)
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của invoice
			}
			return &gen.InvoiceUnmatched{Unmatched: n},
				h.audit(ctx, tx, u, "invoice.variant.unmatch", entityInvoiceVariant, u.TenantID, nil,
					map[string]any{"requested": len(req.VariantIds), "unmatched": n})
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.InvoiceUnmatched), nil //nolint:forcetypeassert // fn trên trả *gen.InvoiceUnmatched
}

func invoiceNameOut(n invoice.Name) *gen.InvoiceName {
	return &gen.InvoiceName{ID: n.ID, Name: n.Name, Active: n.Active, MatchedCount: n.MatchedCount, Version: n.Version}
}

func invoiceVariantOut(v invoice.Variant) gen.InvoiceVariant {
	out := gen.InvoiceVariant{
		VariantId: v.VariantID, ProductId: v.ProductID, ProductCode: v.ProductCode, ProductName: v.ProductName,
		Color: v.Color, Size: v.Size, Sku: v.SKU, Price: v.Price, Unit: v.Unit, CategoryName: v.CategoryName,
	}
	if v.NameID != nil {
		out.InvoiceNameId, out.InvoiceName = gen.NewOptUUID(*v.NameID), gen.NewOptString(v.InvoiceName)
	}
	return out
}
