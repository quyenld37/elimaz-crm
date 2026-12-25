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
	"elimaz.com.vn/crm/internal/queries"
)

// Mặc định khi không gửi limit: mockup danh sách tải 50 mẫu một lần; ô tìm biến thể hiện 20 dòng.
const (
	defaultProductPage = 50
	defaultVariantHits = 20
)

// ListProducts (GET /api/v1/catalog/products, catalog.read): một trang mẫu của người bán mặc định. warehouseId cần
// thêm inventory.read ở kho đó (guard chỉ kiểm catalog.read).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListProducts(ctx context.Context, params gen.ListProductsParams) (gen.ListProductsRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	f, err := productFilter(u, params)
	if err != nil {
		return nil, err
	}
	var rows []queries.ProductRow
	var next *queries.Cursor
	var covers map[uuid.UUID]catalog.Image
	var sold map[uuid.UUID]int64
	var sizes map[uuid.UUID]queries.ProductSizeStock
	err = h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, seller uuid.UUID) error {
		f.SellerID = seller
		var err error
		rows, next, err = queries.ListProducts(ctx, tx, f)
		if err != nil {
			return err //nolint:wrapcheck // sentinel của queries
		}
		ids := make([]uuid.UUID, 0, len(rows))
		for _, r := range rows {
			ids = append(ids, r.ProductID)
		}
		if sold, err = queries.ProductSold30(ctx, tx, seller, ids, h.now()); err != nil {
			return err //nolint:wrapcheck // queries đã bọc
		}
		if f.WarehouseID != uuid.Nil {
			if sizes, err = queries.ProductSizes(ctx, tx, seller, f.WarehouseID, ids); err != nil {
				return err //nolint:wrapcheck // queries đã bọc
			}
		}
		covers, err = h.productCovers(ctx, tx, rows)
		return err
	})
	if err != nil {
		return nil, fmt.Errorf("đọc danh sách mẫu: %w", err)
	}
	page := productPageOut(rows, next, covers, sold)
	if f.WarehouseID != uuid.Nil {
		for i := range page.Items {
			setProductSizes(&page.Items[i], sizes[page.Items[i].ID])
		}
	}
	return page, nil
}

// setProductSizes điền còn bán theo size và số màu (Task 587) của một dòng danh sách mẫu có kho (mẫu không biến thể
// đang bán: mảng rỗng, 0 màu).
func setProductSizes(it *gen.ProductListItem, s queries.ProductSizeStock) {
	it.Sizes = make([]gen.ProductSizeStock, 0, len(s.Sizes))
	for _, z := range s.Sizes {
		it.Sizes = append(it.Sizes, gen.ProductSizeStock{Size: z.Size, Available: z.Available})
	}
	it.ColorCount = gen.NewOptInt32(int32n(s.Colors))
}

// productCovers lấy biến thể ảnh bìa của cả trang bằng một lời gọi catalog.ResolveImages (một câu PublicVariants), theo
// mã mẫu.
func (h *handler) productCovers(ctx context.Context, tx pgx.Tx, rows []queries.ProductRow) (map[uuid.UUID]catalog.Image, error) {
	var refs coverRefs
	for _, r := range rows {
		refs.add(r.ProductID, r.CoverImageID, r.CoverFileID)
	}
	return h.resolveCovers(ctx, tx, refs)
}

// coverRefs là ảnh bìa (ảnh, tệp) theo mã mẫu chủ của nó, gom để giải một lần.
type coverRefs struct {
	imgs   []catalog.Image
	owners []uuid.UUID
}

// add thêm ảnh bìa của mẫu owner (bỏ qua khi mẫu chưa có ảnh).
func (c *coverRefs) add(owner uuid.UUID, imageID, fileID *uuid.UUID) {
	if imageID != nil && fileID != nil {
		c.imgs = append(c.imgs, catalog.Image{ID: *imageID, FileID: *fileID})
		c.owners = append(c.owners, owner)
	}
}

// resolveCovers lấy biến thể của mọi ảnh bìa refs bằng một lời gọi catalog.ResolveImages, theo mã mẫu.
func (h *handler) resolveCovers(ctx context.Context, tx pgx.Tx, refs coverRefs) (map[uuid.UUID]catalog.Image, error) {
	imgs, owners := refs.imgs, refs.owners
	if err := catalog.ResolveImages(ctx, tx, imgs, h.imageView()); err != nil {
		return nil, err //nolint:wrapcheck // lỗi của catalog đã bọc
	}
	out := make(map[uuid.UUID]catalog.Image, len(imgs))
	for i, img := range imgs {
		out[owners[i]] = img
	}
	return out, nil
}

// productFilter đổi tham số của listProducts thành bộ lọc (chưa có người bán). warehouseId cần inventory.read ở kho đó
// (thiếu → errForbiddenTarget); con trỏ hỏng → queries.ErrInvalidInput.
func productFilter(u identity.AuthUser, params gen.ListProductsParams) (queries.ProductFilter, error) {
	f := queries.ProductFilter{Q: params.Q.Value, Limit: int(params.Limit.Or(defaultProductPage))}
	for _, s := range params.Status {
		f.Status = append(f.Status, string(s))
	}
	if params.CategoryId.Set {
		f.CategoryID = &params.CategoryId.Value
	}
	if params.TagId.Set {
		f.TagID = &params.TagId.Value
	}
	if params.WarehouseId.Set {
		if err := canAt(u, params.WarehouseId.Value, permInvRead); err != nil {
			return f, err
		}
		f.WarehouseID = params.WarehouseId.Value
	}
	f.Stock, f.MissingImage = string(params.Stock.Or("")), params.MissingImage.Or(false)
	if params.Cursor.Set {
		c, err := queries.ParseCursor(params.Cursor.Value)
		if err != nil {
			return f, fmt.Errorf("đọc tham số cursor: %w", err)
		}
		f.Cursor = &c
	}
	return f, nil
}

func coverOut(c catalog.Image) gen.ProductCover {
	return gen.ProductCover{ImageId: c.ID, Status: gen.ProductCoverStatus(c.Status), Variants: imageVariantsOut(c.Variants)}
}

func productPageOut(rows []queries.ProductRow, next *queries.Cursor, covers map[uuid.UUID]catalog.Image,
	sold map[uuid.UUID]int64,
) *gen.ProductPage {
	page := &gen.ProductPage{Items: make([]gen.ProductListItem, 0, len(rows))}
	for _, r := range rows {
		it := gen.ProductListItem{
			ID: r.ProductID, Code: r.Code, Name: r.Name, Status: gen.ProductStatus(r.Status), CategoryPath: r.CategoryPath,
			VariantCount: int32(r.VariantCount), UpdatedAt: r.UpdatedAt, //nolint:gosec // số biến thể của một mẫu nhỏ
			Sold30d: gen.NewOptInt64(sold[r.ProductID]),
		}
		if it.CategoryPath == nil {
			it.CategoryPath = []string{}
		}
		if r.CategoryID != nil {
			it.CategoryId = gen.NewOptUUID(*r.CategoryID)
		}
		if r.VariantCount > 0 {
			it.MinPrice, it.MaxPrice = gen.NewOptMoney(gen.Money(r.MinPrice)), gen.NewOptMoney(gen.Money(r.MaxPrice))
		}
		if r.Available != nil {
			it.Available = gen.NewOptInt64(*r.Available)
		}
		if c, ok := covers[r.ProductID]; ok {
			it.Cover = gen.NewOptProductCover(coverOut(c))
		}
		page.Items = append(page.Items, it)
	}
	if next != nil {
		page.NextCursor = gen.NewOptString(next.String())
	}
	return page
}

// SearchVariants (GET /api/v1/catalog/variants/search, catalog.read): biến thể của người bán mặc định khớp q.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) SearchVariants(ctx context.Context, params gen.SearchVariantsParams) (gen.SearchVariantsRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	var hits []queries.VariantHit
	err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, seller uuid.UUID) error {
		var err error
		hits, err = queries.SearchVariants(ctx, tx, seller, params.Q, queries.SearchOpts{
			ActiveOnly: params.ActiveOnly.Or(false), Limit: int(params.Limit.Or(defaultVariantHits)),
		})
		return err //nolint:wrapcheck // sentinel của queries
	})
	if err != nil {
		return nil, fmt.Errorf("tìm biến thể: %w", err)
	}
	out := make(gen.SearchVariantsOKApplicationJSON, 0, len(hits))
	for _, v := range hits {
		out = append(out, gen.VariantSearchHit{
			VariantId: v.VariantID, ProductId: v.ProductID, Sku: v.SKU, Barcode: v.Barcode, ProductCode: v.ProductCode,
			ProductName: v.ProductName, Color: v.Color, Size: v.Size, Price: gen.Money(v.Price), Sellable: v.Sellable,
			SaleStatus: gen.ProductStatus(v.SaleStatus),
		})
	}
	return &out, nil
}

// queriesError đổi lỗi của gói queries (danh sách, tìm) sang mã HTTP.
func queriesError(err error) (status int, code string, ok bool) {
	if errors.Is(err, queries.ErrInvalidInput) {
		return http.StatusBadRequest, codeInvalidInput, true
	}
	if errors.Is(err, queries.ErrMoveNotFound) {
		return http.StatusNotFound, codeNotFound, true
	}
	return 0, "", false
}

// ListBalances (GET /api/v1/inventory/balances, inventory.read ở đúng kho warehouseId): một trang số dư của người
// bán mặc định ở kho đó, kèm tổng theo mẫu (mọi mã của mẫu ở kho, Task 597) và ảnh bìa của các mẫu có mặt ở trang.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListBalances(ctx context.Context, params gen.ListBalancesParams) (gen.ListBalancesRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	if err := canAt(u, params.WarehouseId, permInvRead); err != nil {
		return nil, err
	}
	f := queries.BalanceFilter{
		WarehouseID: params.WarehouseId, Q: params.Q.Value, OnlyShort: params.OnlyShort.Or(false),
		Stock: string(params.Stock.Or("")), Limit: int(params.Limit.Or(defaultProductPage)),
	}
	if params.Cursor.Set {
		c, err := queries.ParseBalanceCursor(params.Cursor.Value)
		if err != nil {
			return nil, fmt.Errorf("đọc tham số cursor: %w", err)
		}
		f.Cursor = &c
	}
	var rows []queries.BalanceRow
	var next *queries.BalanceCursor
	var totals map[uuid.UUID]queries.BalanceProductTotals
	var covers map[uuid.UUID]catalog.Image
	err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, seller uuid.UUID) error {
		f.SellerID = seller
		var err error
		if rows, next, err = queries.ListBalances(ctx, tx, f); err != nil {
			return err //nolint:wrapcheck // sentinel của queries
		}
		ids := make([]uuid.UUID, 0, len(rows))
		for _, r := range rows {
			ids = append(ids, r.ProductID)
		}
		if totals, err = queries.BalanceProducts(ctx, tx, seller, f.WarehouseID, ids); err != nil {
			return err //nolint:wrapcheck // queries đã bọc
		}
		var refs coverRefs
		for id, t := range totals {
			refs.add(id, t.CoverImageID, t.CoverFileID)
		}
		covers, err = h.resolveCovers(ctx, tx, refs)
		return err
	})
	if err != nil {
		return nil, fmt.Errorf("đọc danh sách tồn: %w", err)
	}
	return balancePageOut(rows, next, totals, covers), nil
}

// balancePageOut dựng trang tồn; products theo thứ tự mẫu xuất hiện đầu tiên ở items.
func balancePageOut(rows []queries.BalanceRow, next *queries.BalanceCursor, totals map[uuid.UUID]queries.BalanceProductTotals,
	covers map[uuid.UUID]catalog.Image,
) *gen.BalancePage {
	page := &gen.BalancePage{Items: make([]gen.Balance, 0, len(rows)), Products: []gen.BalanceProduct{}}
	seen := make(map[uuid.UUID]bool, len(totals))
	for _, r := range rows {
		page.Items = append(page.Items, gen.Balance{
			VariantId: r.VariantID, Sku: r.SKU, Barcode: r.Barcode, ProductCode: r.ProductCode, ProductName: r.ProductName,
			Color: r.Color, Size: r.Size, ProductStatus: gen.ProductStatus(r.ProductStatus),
			VariantStatus: gen.VariantStatus(r.VariantStatus), OnHand: r.OnHand, Held: r.Held, InTransit: r.InTransit,
			Damaged: r.Damaged, Available: r.Available,
		})
		t, ok := totals[r.ProductID]
		if !ok || seen[r.ProductID] {
			continue
		}
		seen[r.ProductID] = true
		p := gen.BalanceProduct{
			ProductId: r.ProductID, ProductCode: t.Code, VariantCount: int32n(t.VariantCount), OnHand: t.OnHand, Held: t.Held,
			InTransit: t.InTransit, Damaged: t.Damaged, Available: t.Available, ShortCount: int32n(t.ShortCount),
			Discontinued: t.Discontinued,
		}
		if c, ok := covers[r.ProductID]; ok {
			p.Cover = gen.NewOptProductCover(coverOut(c))
		}
		page.Products = append(page.Products, p)
	}
	if next != nil {
		page.NextCursor = gen.NewOptString(next.String())
	}
	return page
}
