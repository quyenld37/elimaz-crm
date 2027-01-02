package httpapi

import (
	"context"
	"errors"
	"fmt"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/queries"
)

// Việc 15 của docs/plan/san-pham.md: thương hiệu, các trường thêm của mẫu, lịch sử sửa, khuyến mại của mẫu.

// permWholesaleRead là quyền xem giá sỉ; gửi giá sỉ cũng cần quyền này (docs/quyen.md).
const permWholesaleRead = identity.Permission("catalog.wholesale.read")

// requireDetailRead chặn yêu cầu có gửi nhà cung cấp của người thiếu inventory.read (khóa của listSuppliers), gửi giá sỉ
// của người thiếu catalog.wholesale.read → errForbiddenTarget (403). Gọi trước transaction, như requireCostRead.
func requireDetailRead(ctx context.Context, supplier, wholesale bool) error {
	u, ok := authUser(ctx)
	switch {
	case !ok:
		return errNoAuthUser
	case supplier && !identity.Can(u, permInvRead, nil):
		return fmt.Errorf("gửi nhà cung cấp: %w", errForbiddenTarget)
	case wholesale && !identity.Can(u, permWholesaleRead, nil):
		return fmt.Errorf("gửi giá sỉ: %w", errForbiddenTarget)
	}
	return nil
}

// detailsIn đọc các trường thêm của yêu cầu tạo mẫu; quyền theo requireDetailRead.
func detailsIn(ctx context.Context, req *gen.CreateProductRequest) (catalog.ProductDetails, error) {
	d := catalog.ProductDetails{Barcode: string(req.Barcode.Value), WholesalePrice: optMoney(req.WholesalePrice)}
	if req.BrandId.Set {
		d.BrandID = &req.BrandId.Value
	}
	if req.SupplierId.Set {
		d.SupplierID = &req.SupplierId.Value
	}
	return d, requireDetailRead(ctx, d.SupplierID != nil, d.WholesalePrice != nil)
}

// detailsPatch chép các trường thêm của yêu cầu sửa vào patch: null bỏ giá trị, vắng mặt giữ nguyên; quyền theo
// requireDetailRead, kể cả khi gửi null.
func detailsPatch(ctx context.Context, req *gen.UpdateProductRequest, patch *catalog.ProductPatch) error {
	patch.Barcode = optString(req.Barcode.Set, req.Barcode.Value)
	patch.BrandID, patch.SupplierID = nilOrID(req.BrandId), nilOrID(req.SupplierId)
	switch {
	case req.WholesalePrice.Null:
		patch.ClearWholesale = true
	case req.WholesalePrice.Set:
		patch.WholesalePrice = &req.WholesalePrice.Value
	}
	return requireDetailRead(ctx, req.SupplierId.Set, req.WholesalePrice.Set)
}

// nilOrID: vắng mặt → nil; null → uuid.Nil (bỏ).
func nilOrID(v gen.OptNilUUID) *uuid.UUID {
	if !v.Set {
		return nil
	}
	id := v.Value
	if v.Null {
		id = uuid.Nil
	}
	return &id
}

// fillDetails điền các trường thêm của mẫu p vào out: người tạo đọc trong tx; nhà cung cấp, giá sỉ chỉ có
// khi u được xem (requireDetailRead).
func fillDetails(ctx context.Context, tx pgx.Tx, u identity.AuthUser, p catalog.Product, out *gen.Product) error {
	d := p.Details
	out.Barcode, out.CreatedAt = d.Barcode, p.CreatedAt
	if d.BrandID != nil {
		out.BrandId = gen.NewOptUUID(*d.BrandID)
	}
	if d.SupplierID != nil && identity.Can(u, permInvRead, nil) {
		out.SupplierId = gen.NewOptUUID(*d.SupplierID)
		name, err := inventory.SupplierName(ctx, tx, *d.SupplierID)
		if err != nil && !errors.Is(err, inventory.ErrNotFound) {
			return err //nolint:wrapcheck // inventory đã bọc
		}
		out.SupplierName = nonEmpty(name)
	}
	if d.WholesalePrice != nil && identity.Can(u, permWholesaleRead, nil) {
		out.WholesalePrice = gen.NewOptMoney(gen.Money(*d.WholesalePrice))
	}
	by, err := identity.AuditActorOfAction(ctx, tx, "catalog.product", p.ID.String(), "catalog.product.create")
	if err != nil {
		return err //nolint:wrapcheck // identity đã bọc
	}
	out.CreatedByName = nonEmpty(by)
	return nil
}

// ListBrands (GET /api/v1/catalog/brands, catalog.read): mọi thương hiệu của shop.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListBrands(ctx context.Context) (gen.ListBrandsRes, error) {
	out := gen.ListBrandsOKApplicationJSON{}
	err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		bs, err := catalog.ListBrands(ctx, tx)
		if err != nil {
			return err //nolint:wrapcheck // catalog đã bọc
		}
		out = make(gen.ListBrandsOKApplicationJSON, 0, len(bs))
		for _, b := range bs {
			out = append(out, *brandOut(b))
		}
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("đọc thương hiệu: %w", err)
	}
	return &out, nil
}

// brandInput đọc phần nhập chung của hai thân yêu cầu tạo và sửa.
func brandInput(r interface {
	GetName() gen.ClassName
	GetCode() gen.OptString
	GetNote() gen.OptString
	GetPosition() gen.OptPosition
	GetStatus() gen.OptBrandStatus
},
) catalog.BrandInput {
	return catalog.BrandInput{
		Name: string(r.GetName()), Code: r.GetCode().Value, Note: r.GetNote().Value, Position: int32(r.GetPosition().Value),
		Status: string(r.GetStatus().Value),
	}
}

// CreateBrand (POST /api/v1/catalog/brands, catalog.brand.manage) → 201.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CreateBrand(ctx context.Context, req *gen.BrandInput, _ gen.CreateBrandParams) (gen.CreateBrandRes, error) {
	in := brandInput(req)
	return h.brandWrite(ctx, http.StatusCreated, func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser) (catalog.Brand, error) {
		return w.CreateBrand(ctx, tx, in, u)
	})
}

// UpdateBrand (PUT /api/v1/catalog/brands/{id}, catalog.brand.manage) thay phần nhập khi version còn khớp.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) UpdateBrand(ctx context.Context, req *gen.UpdateBrandRequest, params gen.UpdateBrandParams) (gen.UpdateBrandRes, error) {
	in := brandInput(req)
	return h.brandWrite(ctx, http.StatusOK, func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser) (catalog.Brand, error) {
		return w.UpdateBrand(ctx, tx, params.ID, req.Version, in, u)
	})
}

// DeleteBrand (POST /api/v1/catalog/brands/{id}/delete, catalog.brand.manage) → 204; còn mẫu gắn → 409 brand_in_use kèm số
// mẫu.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) DeleteBrand(ctx context.Context, req *gen.SoftDeleteRequest, params gen.DeleteBrandParams) (gen.DeleteBrandRes, error) {
	if _, err := h.catalogWrite(ctx, http.StatusNoContent, func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser) (any, error) {
		return nil, w.DeleteBrand(ctx, tx, params.ID, req.Version, u)
	}); err != nil {
		return nil, err
	}
	return &gen.DeleteBrandNoContent{}, nil
}

func (h *handler) brandWrite(ctx context.Context, status int,
	change func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser) (catalog.Brand, error),
) (*gen.Brand, error) {
	out, err := h.catalogWrite(ctx, status, func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser) (any, error) {
		b, err := change(tx, w, u)
		return brandOut(b), err
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.Brand), nil //nolint:forcetypeassert // fn trên trả *gen.Brand
}

func brandOut(b catalog.Brand) *gen.Brand {
	return &gen.Brand{
		ID: b.ID, Name: b.Name, Code: b.Code, Note: b.Note, Position: gen.Position(b.Position),
		Status: gen.BrandStatus(b.Status), Version: b.Version,
		ProductCount: int32(b.ProductCount), //nolint:gosec // số mẫu của một shop
	}
}

// ListProductHistory (GET /api/v1/catalog/products/{id}/history, catalog.log.read): các lần sửa của mẫu và biến thể, chỉ tên
// trường, không có giá trị.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListProductHistory(ctx context.Context, params gen.ListProductHistoryParams) (gen.ListProductHistoryRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	out := gen.ListProductHistoryOKApplicationJSON{}
	err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, seller uuid.UUID) error {
		p, err := catalog.GetProduct(ctx, tx, seller, params.ID)
		if err != nil {
			return err //nolint:wrapcheck // sentinel của catalog
		}
		ids := []string{p.ID.String()}
		for _, v := range p.Variants {
			ids = append(ids, v.ID.String())
		}
		rows, err := identity.ListEntitiesAudit(ctx, tx, []string{"catalog.product", "catalog.variant"}, ids)
		if err != nil {
			return err //nolint:wrapcheck // identity đã bọc
		}
		out = auditLogsOut(rows)
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("lịch sử sửa của mẫu: %w", err)
	}
	return &out, nil
}

// ListProductPromotions (GET /api/v1/catalog/products/{id}/promotions, promotion.read): chiến dịch, đợt flash sale có mẫu.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListProductPromotions(ctx context.Context, params gen.ListProductPromotionsParams) (gen.ListProductPromotionsRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	out := gen.ListProductPromotionsOKApplicationJSON{}
	err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, seller uuid.UUID) error {
		if _, err := catalog.GetProduct(ctx, tx, seller, params.ID); err != nil {
			return err //nolint:wrapcheck // sentinel của catalog
		}
		rows, err := queries.ProductPromotions(ctx, tx, seller, params.ID)
		if err != nil {
			return err //nolint:wrapcheck // queries đã bọc
		}
		out = make(gen.ListProductPromotionsOKApplicationJSON, 0, len(rows))
		for _, r := range rows {
			item := gen.ProductPromotion{
				Kind: gen.ProductPromotionKind(r.Kind), ID: r.ID, Name: r.Name, Status: gen.ProductPromotionStatus(r.Status),
				StartsAt: r.StartsAt, EndsAt: r.EndsAt,
			}
			if r.Percent != nil {
				item.Percent = gen.NewOptInt32(*r.Percent)
			}
			if r.SalePrice != nil {
				item.SalePrice = gen.NewOptMoney(gen.Money(*r.SalePrice))
			}
			out = append(out, item)
		}
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("khuyến mại của mẫu: %w", err)
	}
	return &out, nil
}
