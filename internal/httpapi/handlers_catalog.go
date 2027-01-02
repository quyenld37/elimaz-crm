package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/httpapi/web"
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/tenancy"
)

// CreateProduct (POST /api/v1/catalog/products, catalog.create) tạo mẫu của người bán mặc định → 201. Trạng thái khác
// draft cần thêm catalog.status (createProductAllowed, PQ-2); active → 422 not_ready_for_shelf (mẫu mới chưa có ảnh, SP-6).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CreateProduct(ctx context.Context, req *gen.CreateProductRequest, _ gen.CreateProductParams) (gen.CreateProductRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	if err := createProductAllowed(u, catalog.ProductStatus(req.Status.Value)); err != nil {
		return nil, err
	}
	if slices.ContainsFunc(req.Variants, func(v gen.VariantInput) bool { return v.CostPrice.Set }) {
		if err := requireCostRead(ctx); err != nil {
			return nil, err
		}
	}
	details, err := detailsIn(ctx, req)
	if err != nil {
		return nil, err
	}
	in := catalog.ProductInput{
		Details: details,
		Code:    string(req.Code), Name: req.Name, Description: req.Description.Value, Article: rawArticle(req.Article),
		Status: catalog.ProductStatus(req.Status.Value), CheckShelf: true,
	}
	if req.Unit.Set {
		in.Unit = &req.Unit.Value
	}
	if req.MeasureCm.Set {
		v := req.MeasureCm.Value
		m, err := measureIn(v.Length, v.Width, v.Height)
		if err != nil {
			return nil, err
		}
		in.Measure = m
	}
	for _, v := range req.Variants {
		in.Variants = append(in.Variants, catalog.VariantInput{
			SKU: string(v.Sku), Barcode: string(v.Barcode.Value), Color: string(v.Color), ColorHex: string(v.ColorHex.Value),
			Size: string(v.Size), Price: int64(v.Price), CostPrice: optMoney(v.CostPrice),
		})
	}
	out, err := h.catalogWriteAsDefaultSeller(ctx, http.StatusCreated, func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser, seller uuid.UUID) (any, error) {
		in.SellerID = seller
		p, err := w.CreateProduct(ctx, tx, in, u)
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của catalog
		}
		return h.productWithImages(ctx, tx, u, p.SellerID, p.ID) // gắn ảnh trong bài viết (Task M1-44b)
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.Product), nil //nolint:forcetypeassert // fn trên trả *gen.Product
}

// createProductAllowed kiểm phần quyền của lần tạo mẫu mà route không kiểm: trạng thái khác draft cần catalog.status (mẫu
// đang bán hiện ngay trên website). Thiếu → errForbiddenTarget (403).
func createProductAllowed(u identity.AuthUser, status catalog.ProductStatus) error {
	if status != "" && status != catalog.StatusDraft && !identity.Can(u, permCatalogStatus, nil) {
		return fmt.Errorf("tạo mẫu khác trạng thái Mới: %w", errForbiddenTarget)
	}
	return nil
}

// GetProduct (GET /api/v1/catalog/products/{id}, catalog.detail): mẫu của người bán mặc định, kèm articleHtml (bài viết
// đã gắn ảnh bằng catalog.ResolveArticleImages rồi dựng bằng catalog.RenderArticleHTML — đúng các bước của
// catalog.ArticleHTML, R7, Task M1-44b) và ảnh đang hiện (Task M1-44).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetProduct(ctx context.Context, params gen.GetProductParams) (gen.GetProductRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	var out *gen.Product
	err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, seller uuid.UUID) error {
		var err error
		out, err = h.productWithImages(ctx, tx, u, seller, params.ID)
		return err
	})
	if err != nil {
		return nil, fmt.Errorf("đọc mẫu: %w", err)
	}
	return out, nil
}

// UpdateProduct (PATCH /api/v1/catalog/products/{id}, catalog.manage) sửa mẫu khi version còn khớp. Đổi trạng thái cần thêm
// catalog.status, đổi trường khác cần catalog.update (PQ-2): module so với mẫu đang lưu, lệch → 403. Mới sang Đang bán mà
// chưa đủ điều kiện lên kệ → 422 not_ready_for_shelf kèm reasons (SP-6).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) UpdateProduct(ctx context.Context, req *gen.UpdateProductRequest, params gen.UpdateProductParams) (gen.UpdateProductRes, error) {
	patch := catalog.ProductPatch{CheckShelf: true}
	if err := detailsPatch(ctx, req, &patch); err != nil {
		return nil, err
	}
	if req.Name.Set {
		patch.Name = &req.Name.Value
	}
	if req.Description.Set {
		patch.Description = &req.Description.Value
	}
	if req.Article != nil {
		a := rawArticle(req.Article)
		patch.Article = &a
	}
	if req.Status.Set {
		s := catalog.ProductStatus(req.Status.Value)
		patch.Status = &s
	}
	if req.Unit.Set {
		patch.Unit = &req.Unit.Value
	}
	if req.MeasureCm.Set {
		var m catalog.MeasureMm // null: bỏ cả ba số
		if !req.MeasureCm.Null {
			var err error
			v := req.MeasureCm.Value
			if m, err = measureIn(v.Length, v.Width, v.Height); err != nil {
				return nil, err
			}
		}
		patch.Measure = &m
	}
	out, err := h.catalogWriteAsDefaultSeller(ctx, http.StatusOK, func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser, seller uuid.UUID) (any, error) {
		patch.KeepStatus = !identity.Can(u, permCatalogStatus, nil)
		patch.KeepFields = !identity.Can(u, permCatalogUpdate, nil)
		p, err := w.UpdateProduct(ctx, tx, seller, params.ID, req.Version, patch, u)
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của catalog
		}
		return h.productWithImages(ctx, tx, u, p.SellerID, p.ID)
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.Product), nil //nolint:forcetypeassert // fn trên trả *gen.Product
}

// AddVariant (POST /api/v1/catalog/products/{id}/variants, catalog.update) thêm biến thể khi version mẫu còn khớp → 201.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) AddVariant(ctx context.Context, req *gen.AddVariantRequest, params gen.AddVariantParams) (gen.AddVariantRes, error) {
	if req.CostPrice.Set {
		if err := requireCostRead(ctx); err != nil {
			return nil, err
		}
	}
	in := catalog.VariantInput{
		SKU: string(req.Sku), Barcode: string(req.Barcode.Value), Color: string(req.Color),
		ColorHex: string(req.ColorHex.Value), Size: string(req.Size), Price: int64(req.Price), CostPrice: optMoney(req.CostPrice),
	}
	return h.variantWrite(ctx, http.StatusCreated, func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser, seller uuid.UUID) (catalog.Variant, error) {
		return w.AddVariant(ctx, tx, seller, params.ID, req.ProductVersion, in, u)
	})
}

// UpdateVariant (PATCH /api/v1/catalog/variants/{id}, catalog.update) sửa biến thể khi version còn khớp; costPrice
// null bỏ giá nhập, vắng mặt thì giữ nguyên; gửi costPrice (kể cả null) cần catalog.cost.read.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) UpdateVariant(ctx context.Context, req *gen.UpdateVariantRequest, params gen.UpdateVariantParams) (gen.UpdateVariantRes, error) {
	if req.CostPrice.Set {
		if err := requireCostRead(ctx); err != nil {
			return nil, err
		}
	}
	patch := catalog.VariantPatch{
		SKU: optString(req.Sku.Set, string(req.Sku.Value)), Barcode: optString(req.Barcode.Set, string(req.Barcode.Value)),
		Color: optString(req.Color.Set, string(req.Color.Value)), ColorHex: optString(req.ColorHex.Set, string(req.ColorHex.Value)),
		Size: optString(req.Size.Set, string(req.Size.Value)),
	}
	if req.Price.Set {
		p := int64(req.Price.Value)
		patch.Price = &p
	}
	switch {
	case req.CostPrice.Set && req.CostPrice.Null:
		patch.ClearCostPrice = true
	case req.CostPrice.Set:
		c := req.CostPrice.Value
		patch.CostPrice = &c
	}
	if req.Status.Set {
		s := string(req.Status.Value)
		patch.Status = &s
	}
	switch {
	case req.WeightGrams.Set && req.WeightGrams.Null:
		patch.ClearWeight = true
	case req.WeightGrams.Set:
		g := int(req.WeightGrams.Value)
		patch.WeightGrams = &g
	}
	return h.variantWrite(ctx, http.StatusOK, func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser, seller uuid.UUID) (catalog.Variant, error) {
		return w.UpdateVariant(ctx, tx, seller, params.ID, req.Version, patch, u)
	})
}

// variantWrite chạy change trong catalogWriteAsDefaultSeller rồi trả biến thể sau khi ghi; giá nhập, giá vốn chỉ có khi
// người gọi được xem (costsOf).
func (h *handler) variantWrite(ctx context.Context, status int,
	change func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser, seller uuid.UUID) (catalog.Variant, error),
) (*gen.Variant, error) {
	out, err := h.catalogWriteAsDefaultSeller(ctx, status, func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser, seller uuid.UUID) (any, error) {
		v, err := change(tx, w, u, seller)
		if err != nil {
			return nil, err
		}
		costs, err := costsOf(ctx, tx, u, v)
		if err != nil {
			return nil, err
		}
		return variantOut(v, costs), nil
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.Variant), nil //nolint:forcetypeassert // fn trên trả *gen.Variant
}

// catalogWrite chạy change trong refusableWrite với một catalog.Writer của yêu cầu (sự kiện, báo hiệu, audit do catalog
// ghi trong cùng transaction). Lỗi nghiệp vụ của catalog là câu trả lời không đổi gì (không lưu vào khóa chống trùng).
func (h *handler) catalogWrite(ctx context.Context, status int,
	change func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser) (any, error),
) (any, error) {
	w := h.catalogWriter(ctx)
	return h.refusableWrite(ctx, status, isCatalogRefusal, "ghi catalog", func(tx pgx.Tx, u identity.AuthUser) (any, error) {
		return change(tx, w, u)
	})
}

// catalogWriter là catalog.Writer của yêu cầu.
func (h *handler) catalogWriter(ctx context.Context) catalog.Writer {
	return catalog.Writer{Events: h.d.Events, Queue: queue.NewQueue(), Realtime: h.d.Realtime, RequestID: RequestID(ctx)}
}

// catalogWriteAsDefaultSeller như catalogWrite, truyền thêm người bán mặc định của shop (API chỉ làm việc với người
// bán này, ADR-29): mẫu, biến thể của người bán khác → catalog.ErrNotFound (404).
func (h *handler) catalogWriteAsDefaultSeller(ctx context.Context, status int,
	change func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser, seller uuid.UUID) (any, error),
) (any, error) {
	return h.catalogWrite(ctx, status, func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser) (any, error) {
		seller, err := catalog.DefaultSeller(ctx, tx)
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của catalog
		}
		return change(tx, w, u, seller)
	})
}

func isCatalogRefusal(err error) bool {
	_, _, ok := catalogError(err)
	return ok
}

// rawArticle ghép các phần tử bài viết ogen đã đọc thành một mảng JSON (nil → rỗng: bài viết rỗng).
func rawArticle(items gen.ArticleInput) json.RawMessage {
	if items == nil {
		return nil
	}
	parts := make([][]byte, 0, len(items))
	for _, it := range items {
		parts = append(parts, []byte(it))
	}
	return json.RawMessage("[" + string(bytes.Join(parts, []byte(","))) + "]")
}

func optMoney(m gen.OptMoney) *int64 {
	if !m.Set {
		return nil
	}
	v := int64(m.Value)
	return &v
}

func optString(set bool, v string) *string {
	if !set {
		return nil
	}
	return &v
}

// productOut đổi mẫu sang kiểu API; khối ảnh của p.Article phải đã qua catalog.ResolveArticleImages (không thì bị bỏ
// khỏi articleHtml). costs: xem variantOut.
func productOut(p catalog.Product, imgs []catalog.Image, costs costView) (*gen.Product, error) {
	html, err := catalog.RenderArticleHTML(p.Article)
	if err != nil {
		return nil, fmt.Errorf("dựng HTML bài viết của mẫu %s: %w", p.ID, err)
	}
	blocks := make([]gen.ArticleBlock, 0, len(p.Article))
	for _, b := range p.Article {
		blocks = append(blocks, articleBlockOut(b))
	}
	variants := make([]gen.Variant, 0, len(p.Variants))
	for _, v := range p.Variants {
		variants = append(variants, *variantOut(v, costs))
	}
	return &gen.Product{
		ID: p.ID, Code: p.Code, Name: p.Name, Description: p.Description, Article: blocks, ArticleHtml: html,
		Status: gen.ProductStatus(p.Status), Version: p.Version, Variants: variants, Images: productImagesOut(imgs),
		MeasureCm: web.MeasureOut(p.Measure.Length, p.Measure.Width, p.Measure.Height), Unit: p.Unit,
	}, nil
}

// measureIn đổi số đo cm của yêu cầu sang mm của catalog (số vắng mặt → nil). Số có hơn một chữ số thập phân hay ngoài
// 0,1–1000 cm → catalog.ErrInvalidMeasure (422 invalid_input), không ghi gì.
func measureIn(length, width, height gen.OptFloat64) (catalog.MeasureMm, error) {
	bad := false
	opt := func(v gen.OptFloat64) *int {
		if !v.Set {
			return nil
		}
		mm, ok := catalog.MeasureMmFromCm(v.Value)
		bad = bad || !ok
		return &mm
	}
	out := catalog.MeasureMm{Length: opt(length), Width: opt(width), Height: opt(height)}
	if bad {
		return catalog.MeasureMm{}, catalog.ErrInvalidMeasure
	}
	return out, nil
}

func articleBlockOut(b catalog.ArticleBlock) gen.ArticleBlock {
	out := gen.ArticleBlock{Type: gen.ArticleBlockType(b.Type), Items: b.Items}
	if b.Text != "" {
		out.Text = gen.NewOptString(b.Text)
	}
	if b.Level != 0 {
		out.Level = gen.NewOptArticleBlockLevel(gen.ArticleBlockLevel(b.Level))
	}
	if b.FileID != nil {
		out.FileId = gen.NewOptUUID(*b.FileID)
	}
	if b.Caption != "" {
		out.Caption = gen.NewOptString(b.Caption)
	}
	return out
}

// permCostRead là quyền xem giá nhập, giá vốn; gửi giá nhập cũng cần quyền này (SP-2, docs/quyen.md).
const permCostRead = identity.Permission("catalog.cost.read")

// Khóa của updateProduct, createProduct (PQ-2), kiểm trong handler.
const (
	permCatalogUpdate = identity.Permission("catalog.update")
	permCatalogStatus = identity.Permission("catalog.status")
)

// costView là phần giá nhập, giá vốn người gọi được xem. Allowed sai (cả giá trị rỗng): câu trả lời không có costPrice,
// avgCost. Avg là Giá vốn theo biến thể; biến thể chưa có Giá vốn không có khóa. Dựng bằng costsOf.
type costView struct {
	Allowed bool
	Avg     map[uuid.UUID]int64
}

// costAccess: u có được xem giá không (không đọc Giá vốn; dùng cho giá nhập ghi trên phiếu kho).
func costAccess(u identity.AuthUser) costView {
	return costView{Allowed: identity.Can(u, permCostRead, nil)}
}

// costsOf dựng costView của người gọi u cho các biến thể vs; thiếu quyền thì không đọc Giá vốn.
func costsOf(ctx context.Context, tx pgx.Tx, u identity.AuthUser, vs ...catalog.Variant) (costView, error) {
	if !costAccess(u).Allowed {
		return costView{}, nil
	}
	ids := make([]uuid.UUID, 0, len(vs))
	for _, v := range vs {
		ids = append(ids, v.ID)
	}
	avg, err := inventory.AverageCosts(ctx, tx, ids)
	if err != nil {
		return costView{}, err //nolint:wrapcheck // inventory đã bọc
	}
	return costView{Allowed: true, Avg: avg}, nil
}

// requireCostRead chặn yêu cầu có gửi giá nhập của người thiếu catalog.cost.read → errForbiddenTarget (403). Gọi trước
// transaction: không ghi trường nào, không lưu theo Idempotency-Key.
func requireCostRead(ctx context.Context) error {
	u, ok := authUser(ctx)
	switch {
	case !ok:
		return errNoAuthUser
	case !identity.Can(u, permCostRead, nil):
		return fmt.Errorf("gửi giá nhập: %w", errForbiddenTarget)
	}
	return nil
}

// variantOut đổi biến thể sang kiểu API. costs là tham số bắt buộc để chỗ gọi mới không quên quyền xem giá: chỉ
// costs.Allowed mới có costPrice, avgCost.
func variantOut(v catalog.Variant, costs costView) *gen.Variant {
	out := &gen.Variant{
		ID: v.ID, ProductId: v.ProductID, Sku: v.SKU, Barcode: v.Barcode, Color: v.Color, Size: v.Size,
		Price: gen.Money(v.Price), Status: gen.VariantStatus(v.Status), Version: v.Version,
	}
	if v.ColorHex != "" {
		out.ColorHex = gen.NewOptString(v.ColorHex)
	}
	if costs.Allowed {
		if v.CostPrice != nil {
			out.CostPrice = gen.NewOptMoney(gen.Money(*v.CostPrice))
		}
		if avg, ok := costs.Avg[v.ID]; ok {
			out.AvgCost = gen.NewOptMoney(gen.Money(avg))
		}
	}
	if v.WeightGrams != nil {
		out.WeightGrams = gen.NewOptInt32(int32(*v.WeightGrams)) //nolint:gosec // G115: ≤ 50.000 (CHECK)
	}
	return out
}

// ListCategories (GET /api/v1/catalog/categories, catalog.read): mọi danh mục của shop.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListCategories(ctx context.Context) (gen.ListCategoriesRes, error) {
	var cs []catalog.Category
	if err := h.catalogRead(ctx, func(tx pgx.Tx) (err error) {
		cs, err = catalog.ListCategories(ctx, tx)
		return err //nolint:wrapcheck // catalog đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đọc danh mục: %w", err)
	}
	out := make(gen.ListCategoriesOKApplicationJSON, 0, len(cs))
	for _, c := range cs {
		item := *categoryOut(c)
		item.ProductCount = gen.NewOptInt32(int32(min(c.ProductCount, math.MaxInt32))) //nolint:gosec // đã chặn trên
		out = append(out, item)
	}
	return &out, nil
}

// CreateCategory (POST /api/v1/catalog/categories, catalog.category.manage) → 201.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CreateCategory(ctx context.Context, req *gen.CreateCategoryRequest, _ gen.CreateCategoryParams) (gen.CreateCategoryRes, error) {
	in := catalog.CategoryInput{Name: string(req.Name), Slug: string(req.Slug.Value), Position: int32(req.Position.Value)}
	if req.ParentId.Set {
		in.ParentID = &req.ParentId.Value
	}
	out, err := h.catalogWrite(ctx, http.StatusCreated, func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser) (any, error) {
		c, err := w.CreateCategory(ctx, tx, in, u)
		return categoryOut(c), err
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.Category), nil //nolint:forcetypeassert // fn trên trả *gen.Category
}

// UpdateCategory (PATCH /api/v1/catalog/categories/{id}, catalog.category.manage): có trường parentId là đổi cha (null → gốc).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) UpdateCategory(ctx context.Context, req *gen.UpdateCategoryRequest, params gen.UpdateCategoryParams) (gen.UpdateCategoryRes, error) {
	patch := catalog.CategoryPatch{
		Name: optString(req.Name.Set, string(req.Name.Value)), Slug: optString(req.Slug.Set, string(req.Slug.Value)),
		Move: req.ParentId.Set,
	}
	if req.Position.Set {
		p := int32(req.Position.Value)
		patch.Position = &p
	}
	if req.ParentId.Set && !req.ParentId.Null {
		patch.ParentID = &req.ParentId.Value
	}
	out, err := h.catalogWrite(ctx, http.StatusOK, func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser) (any, error) {
		c, err := w.UpdateCategory(ctx, tx, params.ID, req.Version, patch, u)
		return categoryOut(c), err
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.Category), nil //nolint:forcetypeassert // fn trên trả *gen.Category
}

// ArchiveCategory (POST /api/v1/catalog/categories/{id}/archive, catalog.category.manage).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ArchiveCategory(ctx context.Context, req *gen.VersionRequest, params gen.ArchiveCategoryParams) (gen.ArchiveCategoryRes, error) {
	out, err := h.catalogWrite(ctx, http.StatusOK, func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser) (any, error) {
		c, err := w.ArchiveCategory(ctx, tx, params.ID, req.Version, u)
		return categoryOut(c), err
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.Category), nil //nolint:forcetypeassert // fn trên trả *gen.Category
}

// ListAttributes (GET /api/v1/catalog/attributes, catalog.read): thuộc tính kèm giá trị.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListAttributes(ctx context.Context) (gen.ListAttributesRes, error) {
	var as []catalog.Attribute
	if err := h.catalogRead(ctx, func(tx pgx.Tx) (err error) {
		as, err = catalog.ListAttributes(ctx, tx)
		return err //nolint:wrapcheck // catalog đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đọc thuộc tính: %w", err)
	}
	out := make(gen.ListAttributesOKApplicationJSON, 0, len(as))
	for _, a := range as {
		out = append(out, *attributeOut(a))
	}
	return &out, nil
}

// CreateAttribute (POST /api/v1/catalog/attributes, catalog.attribute.manage) → 201.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CreateAttribute(ctx context.Context, req *gen.CreateAttributeRequest, _ gen.CreateAttributeParams) (gen.CreateAttributeRes, error) {
	in := catalog.AttributeInput{Code: string(req.Code), Name: string(req.Name), Position: int32(req.Position.Value)}
	out, err := h.catalogWrite(ctx, http.StatusCreated, func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser) (any, error) {
		a, err := w.CreateAttribute(ctx, tx, in, u)
		return attributeOut(a), err
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.Attribute), nil //nolint:forcetypeassert // fn trên trả *gen.Attribute
}

// AddAttributeValue (POST /api/v1/catalog/attributes/{id}/values, catalog.attribute_value.manage) → 201.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) AddAttributeValue(ctx context.Context, req *gen.AddAttributeValueRequest, params gen.AddAttributeValueParams) (gen.AddAttributeValueRes, error) {
	in := catalog.AttributeValueInput{Value: string(req.Value), Position: int32(req.Position.Value)}
	out, err := h.catalogWrite(ctx, http.StatusCreated, func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser) (any, error) {
		v, err := w.AddAttributeValue(ctx, tx, params.ID, in, u)
		return attributeValueOut(v), err
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.AttributeValue), nil //nolint:forcetypeassert // fn trên trả *gen.AttributeValue
}

// UpdateAttribute (PATCH /api/v1/catalog/attributes/{id}, catalog.attribute.manage).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) UpdateAttribute(ctx context.Context, req *gen.UpdateAttributeRequest, params gen.UpdateAttributeParams) (gen.UpdateAttributeRes, error) {
	p := catalog.AttributePatch{Name: optClassName(req.Name), Position: optPosition(req.Position)}
	out, err := h.catalogWrite(ctx, http.StatusOK, func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser) (any, error) {
		a, err := w.UpdateAttribute(ctx, tx, params.ID, req.Version, p, u)
		return attributeOut(a), err
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.Attribute), nil //nolint:forcetypeassert // fn trên trả *gen.Attribute
}

// DeleteAttribute (POST /api/v1/catalog/attributes/{id}/delete, catalog.attribute.manage) → 204.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) DeleteAttribute(ctx context.Context, req *gen.SoftDeleteRequest, params gen.DeleteAttributeParams) (gen.DeleteAttributeRes, error) {
	if _, err := h.catalogWrite(ctx, http.StatusNoContent, func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser) (any, error) {
		return nil, w.DeleteAttribute(ctx, tx, params.ID, req.Version, u)
	}); err != nil {
		return nil, err
	}
	return &gen.DeleteAttributeNoContent{}, nil
}

// UpdateAttributeValue (PATCH /api/v1/catalog/attribute-values/{id}, catalog.attribute_value.manage).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) UpdateAttributeValue(ctx context.Context, req *gen.UpdateAttributeValueRequest, params gen.UpdateAttributeValueParams) (gen.UpdateAttributeValueRes, error) {
	p := catalog.AttributeValuePatch{Value: optClassName(req.Value), Position: optPosition(req.Position)}
	out, err := h.catalogWrite(ctx, http.StatusOK, func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser) (any, error) {
		v, err := w.UpdateAttributeValue(ctx, tx, params.ID, req.Version, p, u)
		return attributeValueOut(v), err
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.AttributeValue), nil //nolint:forcetypeassert // fn trên trả *gen.AttributeValue
}

// DeleteAttributeValue (POST /api/v1/catalog/attribute-values/{id}/delete, catalog.attribute_value.manage) → 204.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) DeleteAttributeValue(ctx context.Context, req *gen.SoftDeleteRequest, params gen.DeleteAttributeValueParams) (gen.DeleteAttributeValueRes, error) {
	if _, err := h.catalogWrite(ctx, http.StatusNoContent, func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser) (any, error) {
		return nil, w.DeleteAttributeValue(ctx, tx, params.ID, req.Version, u)
	}); err != nil {
		return nil, err
	}
	return &gen.DeleteAttributeValueNoContent{}, nil
}

func optClassName(o gen.OptClassName) *string {
	v, ok := o.Get()
	if !ok {
		return nil
	}
	s := string(v)
	return &s
}

func optPosition(o gen.OptPosition) *int {
	v, ok := o.Get()
	if !ok {
		return nil
	}
	n := int(v)
	return &n
}

// ListTags (GET /api/v1/catalog/tags, catalog.read).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListTags(ctx context.Context) (gen.ListTagsRes, error) {
	var ts []catalog.Tag
	if err := h.catalogRead(ctx, func(tx pgx.Tx) (err error) {
		ts, err = catalog.ListTags(ctx, tx)
		return err //nolint:wrapcheck // catalog đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đọc nhãn: %w", err)
	}
	out := make(gen.ListTagsOKApplicationJSON, 0, len(ts))
	for _, t := range ts {
		out = append(out, gen.Tag{ID: t.ID, Code: t.Code, Name: t.Name})
	}
	return &out, nil
}

// CreateTag (POST /api/v1/catalog/tags, catalog.update) → 201.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CreateTag(ctx context.Context, req *gen.CreateTagRequest, _ gen.CreateTagParams) (gen.CreateTagRes, error) {
	in := catalog.TagInput{Code: string(req.Code), Name: string(req.Name)}
	out, err := h.catalogWrite(ctx, http.StatusCreated, func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser) (any, error) {
		t, err := w.CreateTag(ctx, tx, in, u)
		return &gen.Tag{ID: t.ID, Code: t.Code, Name: t.Name}, err //nolint:wrapcheck // sentinel của catalog
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.Tag), nil //nolint:forcetypeassert // fn trên trả *gen.Tag
}

// GetProductClassification (GET /api/v1/catalog/products/{id}/classification, catalog.detail) trả danh mục, giá trị thuộc
// tính, nhãn đang gán và version hiện tại của mẫu (của người bán mặc định).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetProductClassification(ctx context.Context, params gen.GetProductClassificationParams) (gen.GetProductClassificationRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	var pc catalog.ProductClassification
	err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, seller uuid.UUID) error {
		var err error
		pc, err = catalog.GetClassification(ctx, tx, seller, params.ID)
		return err //nolint:wrapcheck // sentinel của catalog
	})
	if err != nil {
		return nil, fmt.Errorf("đọc phân loại của mẫu: %w", err)
	}
	return classificationOut(pc), nil
}

// SetProductClassification (PUT /api/v1/catalog/products/{id}/classification, catalog.update) thay toàn bộ phân loại
// của mẫu khi version còn khớp.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) SetProductClassification(ctx context.Context, req *gen.SetClassificationRequest, params gen.SetProductClassificationParams) (gen.SetProductClassificationRes, error) {
	c := catalog.Classification{AttributeValueIDs: req.AttributeValueIds, TagIDs: req.TagIds}
	if req.CategoryId.Set && !req.CategoryId.Null {
		c.CategoryID = &req.CategoryId.Value
	}
	out, err := h.catalogWriteAsDefaultSeller(ctx, http.StatusOK, func(tx pgx.Tx, w catalog.Writer, u identity.AuthUser, seller uuid.UUID) (any, error) {
		pc, err := w.SetClassification(ctx, tx, seller, params.ID, req.Version, c, u)
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel của catalog
		}
		return classificationOut(pc), nil
	})
	if err != nil {
		return nil, err
	}
	return out.(*gen.ProductClassification), nil //nolint:forcetypeassert // fn trên trả *gen.ProductClassification
}

// classificationOut đổi phân loại của mẫu sang kiểu của hợp đồng.
func classificationOut(pc catalog.ProductClassification) *gen.ProductClassification {
	res := &gen.ProductClassification{
		ProductId: pc.ProductID, Version: pc.Version, AttributeValueIds: pc.AttributeValueIDs, TagIds: pc.TagIDs,
	}
	if pc.CategoryID != nil {
		res.CategoryId = gen.NewOptUUID(*pc.CategoryID)
	}
	return res
}

// catalogRead chạy fn trong tenancy.WithTenant của người gọi: đọc dữ liệu dùng chung cả cửa hàng, không theo người bán
// hay kho (phân loại; cài đặt đơn, nguồn đơn — Task M2-15). Transaction chỉ đọc (db.TxAPIRead, Task 608): câu ghi bị
// PostgreSQL từ chối (25006); đường ghi dùng WriteTx/refusableWrite.
func (h *handler) catalogRead(ctx context.Context, fn func(tx pgx.Tx) error) error {
	u, ok := authUser(ctx)
	if !ok {
		return errNoAuthUser
	}
	return tenancy.WithTenant(ctx, h.d.DB, u.TenantID, fn, db.TxAPIRead) //nolint:wrapcheck // bên gọi bọc
}

func categoryOut(c catalog.Category) *gen.Category {
	out := &gen.Category{
		ID: c.ID, Name: c.Name, Slug: c.Slug, Depth: c.Depth, Position: gen.Position(c.Position),
		Status: gen.CategoryStatus(c.Status), Version: c.Version,
	}
	if c.ParentID != nil {
		out.ParentId = gen.NewOptUUID(*c.ParentID)
	}
	return out
}

func attributeOut(a catalog.Attribute) *gen.Attribute {
	values := make([]gen.AttributeValue, 0, len(a.Values))
	for _, v := range a.Values {
		values = append(values, *attributeValueOut(v))
	}
	return &gen.Attribute{
		ID: a.ID, Code: a.Code, Name: a.Name, Position: gen.Position(a.Position), Version: a.Version,
		ProductCount: int32(min(a.ProductCount, math.MaxInt32)), Values: values, //nolint:gosec // đã chặn trên
	}
}

func attributeValueOut(v catalog.AttributeValue) *gen.AttributeValue {
	return &gen.AttributeValue{
		ID: v.ID, AttributeId: v.AttributeID, Value: v.Value, Position: gen.Position(v.Position), Version: v.Version,
		ProductCount: int32(min(v.ProductCount, math.MaxInt32)), //nolint:gosec // đã chặn trên
	}
}

// readAsDefaultSeller chạy fn trong một transaction đọc của tenant người gọi với người bán mặc định của shop (đường đọc
// của màn hình: giao diện không hiện khái niệm người bán, ADR-29). Transaction chỉ đọc (db.TxAPIRead, Task 608).
func (h *handler) readAsDefaultSeller(ctx context.Context, u identity.AuthUser, fn func(tx pgx.Tx, seller uuid.UUID) error) error {
	return tenancy.WithTenant(ctx, h.d.DB, u.TenantID, func(tx pgx.Tx) error { //nolint:wrapcheck // lỗi của fn trả nguyên
		seller, err := catalog.DefaultSeller(ctx, tx)
		if err != nil {
			return err //nolint:wrapcheck // sentinel của catalog
		}
		return fn(tx, seller)
	}, db.TxAPIRead)
}
