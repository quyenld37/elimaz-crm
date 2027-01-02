package catalog

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"elimaz.com.vn/crm/internal/modules/catalog/internal/article"
	"elimaz.com.vn/crm/internal/modules/catalog/internal/store"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/textnorm"
)

// Giới hạn dữ liệu vào (CHECK tương ứng ở migrations/0114_catalog.sql).
const (
	maxName        = 200
	maxDescription = 1000
	maxOption      = 50 // màu, size
	maxVariants    = 200
)

// codePattern: mã mẫu và SKU sau khi viết hoa (Q5).
var codePattern = regexp.MustCompile(`^[A-Z0-9][A-Z0-9._-]{0,63}$`)

// CreateProduct tạo mẫu (mặc định draft) kèm các biến thể trong tx (tenancy.WithTenant hay httpapi.WriteTx của
// actor.TenantID). Mã mẫu, SKU viết hoa; barcode rỗng → EAN-13 tự sinh. Khối image của bài viết phải trỏ tệp ảnh
// sản phẩm ready của tenant (ErrInvalidArticle). Ghi product.updated (Seq 1), báo hiệu, audit.
// Lỗi: ErrInvalidInput, ErrInvalidPrice, ErrInvalidArticle, ErrCodeTaken, ErrCodeDeleted (mã của mẫu đã xóa), ErrSKUTaken, ErrBarcodeTaken,
// ErrDuplicateOption, ErrNotFound (người bán không có), NotReadyForShelfError (in.CheckShelf: mẫu mới tạo chưa có ảnh nên
// Đang bán luôn thiếu). Lỗi trả về thì tx phải lùi.
func (w Writer) CreateProduct(ctx context.Context, tx pgx.Tx, in ProductInput, actor identity.AuthUser) (Product, error) {
	if err := w.check(); err != nil {
		return Product{}, err
	}
	p, stored, err := newProduct(in)
	if err != nil {
		return Product{}, err
	}
	if err := checkArticleFiles(ctx, tx, p.Article, nil); err != nil {
		return Product{}, err
	}
	if err := codeHeldByDeleted(ctx, tx, p.SellerID, p.Code); err != nil {
		return Product{}, err
	}
	q := store.New(tx)
	if err := shareLockBrand(ctx, q, p.Details.BrandID); err != nil {
		return Product{}, err
	}
	vs := make([]VariantInput, 0, len(in.Variants))
	for _, v := range in.Variants {
		nv, err := normalizeVariant(v)
		if err != nil {
			return Product{}, err
		}
		vs = append(vs, nv)
	}
	row, err := q.InsertProduct(ctx, store.InsertProductParams{
		ID: in.ID, TenantID: actor.TenantID, SellerID: p.SellerID, Code: p.Code, Name: p.Name, NameSearch: textnorm.Fold(p.Name),
		Description: p.Description, Article: stored, Status: string(p.Status),
		CreatedAt: pgtype.Timestamptz{Time: in.CreatedAt, Valid: !in.CreatedAt.IsZero()},
	})
	if err != nil {
		return Product{}, fmt.Errorf("ghi mẫu: %w", mapWriteError(err))
	}
	p.ID, p.Version, p.CreatedAt = row.ID, row.Version, row.CreatedAt
	if err := setMeasureAndUnit(ctx, q, p); err != nil {
		return Product{}, err
	}
	if err := setDetails(ctx, q, p); err != nil {
		return Product{}, err
	}
	p.Variants = make([]Variant, 0, len(vs))
	for _, v := range vs {
		created, err := w.insertVariant(ctx, tx, actor.TenantID, p.SellerID, p.ID, v)
		if err != nil {
			return Product{}, err
		}
		p.Variants = append(p.Variants, created)
	}
	if in.CheckShelf && p.Status == StatusActive {
		if err := requireShelfReady(ctx, q, p.SellerID, p.ID); err != nil {
			return Product{}, err
		}
	}
	if err := w.productChanged(ctx, tx, actor.TenantID, p.SellerID, p.ID, p.Version); err != nil {
		return Product{}, err
	}
	if err := w.audit(ctx, tx, actor, "catalog.product.create", "catalog.product", p.ID, nil, productAudit(p)); err != nil {
		return Product{}, err
	}
	return p, nil
}

// setMeasureAndUnit ghi số đo và đơn vị tính của mẫu vừa tạo khi khác mặc định của cột (số đo rỗng, đơn vị "Chiếc").
func setMeasureAndUnit(ctx context.Context, q *store.Queries, p Product) error {
	if p.Measure != (MeasureMm{}) {
		if err := q.SetProductMeasure(ctx, store.SetProductMeasureParams{
			SellerID: p.SellerID, ID: p.ID, LengthMm: optInt4(p.Measure.Length), WidthMm: optInt4(p.Measure.Width),
			HeightMm: optInt4(p.Measure.Height),
		}); err != nil {
			return fmt.Errorf("ghi số đo của mẫu: %w", err)
		}
	}
	if p.Unit != DefaultUnit {
		if err := q.SetProductUnit(ctx, store.SetProductUnitParams{SellerID: p.SellerID, ID: p.ID, Unit: p.Unit}); err != nil {
			return fmt.Errorf("ghi đơn vị tính của mẫu: %w", err)
		}
	}
	return nil
}

// setDetails ghi thương hiệu, nhà cung cấp, mã vạch, giá sỉ của mẫu vừa tạo khi có nhập.
func setDetails(ctx context.Context, q *store.Queries, p Product) error {
	if p.Details == (ProductDetails{}) {
		return nil
	}
	if err := q.SetProductDetails(ctx, store.SetProductDetailsParams{
		SellerID: p.SellerID, ID: p.ID, BrandID: p.Details.BrandID, SupplierID: p.Details.SupplierID,
		Barcode: p.Details.Barcode, WholesalePrice: p.Details.WholesalePrice,
	}); err != nil {
		return fmt.Errorf("ghi thông tin thêm của mẫu: %w", mapWriteError(err))
	}
	return nil
}

// input là dữ liệu của mẫu before sau khi áp bản sửa.
func (p ProductPatch) input(before Product) (ProductInput, error) {
	in := ProductInput{
		SellerID: before.SellerID, Code: before.Code, Name: before.Name, Description: before.Description,
		Status: before.Status, Measure: before.Measure, Unit: &before.Unit, Details: before.Details,
	}
	article, err := json.Marshal(before.Article)
	if err != nil {
		return ProductInput{}, fmt.Errorf("mã hóa bài viết cũ: %w", err)
	}
	in.Article = article
	if p.Name != nil {
		in.Name = *p.Name
	}
	if p.Description != nil {
		in.Description = *p.Description
	}
	if p.Article != nil {
		in.Article = *p.Article
	}
	if p.Status != nil {
		in.Status = *p.Status
	}
	if p.Measure != nil {
		in.Measure = *p.Measure
	}
	if p.Unit != nil {
		in.Unit = p.Unit
	}
	in.Details = p.details(before.Details)
	return in, nil
}

// UpdateProduct sửa tên, mô tả, bài viết, trạng thái, số đo, đơn vị tính, các trường ProductDetails của mẫu id của người bán sellerID khi version còn khớp; version tăng 1. Khóa dòng mẫu
// trước khi so version (hai người cùng version: đúng một người thành công). Lỗi: ErrNotFound, ErrVersionConflict,
// ErrInvalidInput, ErrInvalidMeasure, ErrInvalidArticle (gồm khối image mới trỏ tệp không phải ảnh sản phẩm ready của
// tenant), ErrProductChangeForbidden (patch.KeepStatus, KeepFields), NotReadyForShelfError (patch.CheckShelf). published_at
// đặt lúc Mới sang Đang bán, bỏ khi về Mới, như Publish và Unpublish.
func (w Writer) UpdateProduct(ctx context.Context, tx pgx.Tx, sellerID, id uuid.UUID, version int64, patch ProductPatch,
	actor identity.AuthUser,
) (Product, error) {
	if err := w.check(); err != nil {
		return Product{}, err
	}
	if err := shareLockBrand(ctx, store.New(tx), patch.details(ProductDetails{}).BrandID); err != nil {
		return Product{}, err
	}
	before, err := lockProduct(ctx, tx, sellerID, id, version)
	if err != nil {
		return Product{}, err
	}
	in, err := patch.input(before)
	if err != nil {
		return Product{}, err
	}
	after, stored, err := newProduct(in)
	if err != nil {
		return Product{}, err
	}
	if patch.forbidden(before, after) {
		return Product{}, ErrProductChangeForbidden
	}
	if patch.Article != nil {
		if err := checkArticleFiles(ctx, tx, after.Article, before.Article); err != nil {
			return Product{}, err
		}
	}
	q := store.New(tx)
	after.ID, after.CreatedAt = id, before.CreatedAt
	after.Version, err = q.UpdateProduct(ctx, store.UpdateProductParams{
		SellerID: sellerID, ID: id, Version: version, Name: after.Name, NameSearch: textnorm.Fold(after.Name), Description: after.Description,
		Article: stored, Status: string(after.Status),
		LengthMm: optInt4(after.Measure.Length), WidthMm: optInt4(after.Measure.Width), HeightMm: optInt4(after.Measure.Height),
		Unit: after.Unit, BrandID: after.Details.BrandID, SupplierID: after.Details.SupplierID,
		Barcode: after.Details.Barcode, WholesalePrice: after.Details.WholesalePrice,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return Product{}, ErrVersionConflict // không xảy ra khi đã giữ khóa dòng; giữ để an toàn
	}
	if err != nil {
		return Product{}, fmt.Errorf("sửa mẫu: %w", mapWriteError(err))
	}
	if err := patch.checkShelf(ctx, q, before, after); err != nil {
		return Product{}, err
	}
	if after.Variants, err = listVariants(ctx, q, after.SellerID, id); err != nil {
		return Product{}, err
	}
	before.Variants = after.Variants
	if err := w.productChanged(ctx, tx, actor.TenantID, after.SellerID, id, after.Version); err != nil {
		return Product{}, err
	}
	if err := w.audit(ctx, tx, actor, "catalog.product.update", "catalog.product", id, productAudit(before), productAudit(after)); err != nil {
		return Product{}, err
	}
	return after, nil
}

// GetProduct trả mẫu id của người bán sellerID kèm biến thể (cả mẫu nháp và ngừng bán); không có, đã xóa, của người
// bán hay tenant khác → ErrNotFound.
func GetProduct(ctx context.Context, tx pgx.Tx, sellerID, id uuid.UUID) (Product, error) {
	q := store.New(tx)
	row, err := q.GetProduct(ctx, store.GetProductParams{SellerID: sellerID, ID: id})
	if errors.Is(err, pgx.ErrNoRows) {
		return Product{}, ErrNotFound
	}
	if err != nil {
		return Product{}, fmt.Errorf("đọc mẫu: %w", err)
	}
	p, err := productFromRow(store.LockProductRow(row))
	if err != nil {
		return Product{}, err
	}
	if p.Variants, err = listVariants(ctx, q, sellerID, id); err != nil {
		return Product{}, err
	}
	return p, nil
}

// lockProduct khóa dòng mẫu id của người bán sellerID (ADR-46 nhóm 4: mẫu trước biến thể) và so version; mẫu của
// người bán khác → ErrNotFound (ADR-29).
func lockProduct(ctx context.Context, tx pgx.Tx, sellerID, id uuid.UUID, version int64) (Product, error) {
	p, err := lockProductAnyVersion(ctx, tx, sellerID, id)
	if err == nil && p.Version != version {
		return Product{}, ErrVersionConflict
	}
	return p, err
}

// lockProductAnyVersion khóa dòng mẫu id của người bán sellerID mà không so version (sửa biến thể chỉ so version
// của biến thể).
func lockProductAnyVersion(ctx context.Context, tx pgx.Tx, sellerID, id uuid.UUID) (Product, error) {
	row, err := store.New(tx).LockProduct(ctx, store.LockProductParams{SellerID: sellerID, ID: id})
	if errors.Is(err, pgx.ErrNoRows) {
		return Product{}, ErrNotFound
	}
	if err != nil {
		return Product{}, fmt.Errorf("khóa mẫu: %w", err)
	}
	return productFromRow(row)
}

func productFromRow(row store.LockProductRow) (Product, error) {
	blocks, err := DecodeArticle(row.Article)
	if err != nil {
		return Product{}, fmt.Errorf("đọc bài viết của mẫu %s: %w", row.ID, err)
	}
	return Product{
		ID: row.ID, SellerID: row.SellerID, Code: row.Code, Name: row.Name, Description: row.Description,
		Article: blocks, Status: ProductStatus(row.Status), Version: row.Version,
		Measure: MeasureMm{Length: optIntOf(row.LengthMm), Width: optIntOf(row.WidthMm), Height: optIntOf(row.HeightMm)},
		Unit:    row.Unit, CreatedAt: row.CreatedAt,
		Details: ProductDetails{
			BrandID: row.BrandID, SupplierID: row.SupplierID, Barcode: row.Barcode, WholesalePrice: row.WholesalePrice,
		},
	}, nil
}

// newProduct kiểm và chuẩn hóa phần mẫu của in (không kể biến thể); trả kèm bài viết dạng lưu chuẩn.
func newProduct(in ProductInput) (Product, []byte, error) {
	if in.SellerID == uuid.Nil || len(in.Variants) > maxVariants {
		return Product{}, nil, ErrInvalidInput
	}
	code, ok := normalizeCode(in.Code)
	name := strings.TrimSpace(in.Name)
	status := in.Status
	if status == "" {
		status = StatusDraft
	}
	unit := DefaultUnit
	if in.Unit != nil {
		unit = strings.TrimSpace(*in.Unit)
	}
	details := in.Details
	details.Barcode = strings.TrimSpace(details.Barcode)
	switch {
	case details.Barcode != "" && !barcodePattern.MatchString(details.Barcode):
		return Product{}, nil, ErrInvalidInput
	case details.WholesalePrice != nil && (*details.WholesalePrice < 0 || *details.WholesalePrice > MaxMoney):
		return Product{}, nil, ErrInvalidPrice
	case !ok, !validLine(name, maxName), !validDescription(in.Description), unit != "" && !validLine(unit, MaxUnit),
		status != StatusDraft && status != StatusActive && status != StatusOutOfStock && status != StatusDiscontinued:
		return Product{}, nil, ErrInvalidInput
	case !in.Measure.valid():
		return Product{}, nil, ErrInvalidMeasure
	}
	blocks, err := article.Validate(in.Article)
	if err != nil {
		return Product{}, nil, err //nolint:wrapcheck // ErrInvalidArticle
	}
	stored, err := json.Marshal(blocks)
	if err != nil {
		return Product{}, nil, fmt.Errorf("mã hóa bài viết: %w", err)
	}
	return Product{
		SellerID: in.SellerID, Code: code, Name: name, Description: in.Description, Article: blocks,
		Status: status, Measure: in.Measure.clone(), Unit: unit, Details: details,
	}, stored, nil
}

// valid: mọi số đo đã nhập nằm trong [MinMeasureMm, MaxMeasureMm].
func (m MeasureMm) valid() bool {
	for _, v := range []*int{m.Length, m.Width, m.Height} {
		if v != nil && (*v < MinMeasureMm || *v > MaxMeasureMm) {
			return false
		}
	}
	return true
}

// clone chép ba số (Product không dùng chung con trỏ với dữ liệu vào của bên gọi).
func (m MeasureMm) clone() MeasureMm {
	cp := func(v *int) *int {
		if v == nil {
			return nil
		}
		x := *v
		return &x
	}
	return MeasureMm{Length: cp(m.Length), Width: cp(m.Width), Height: cp(m.Height)}
}

// normalizeCode viết hoa, bỏ khoảng trắng đầu cuối và kiểm mẫu của mã mẫu, SKU.
func normalizeCode(s string) (string, bool) {
	c := strings.ToUpper(strings.TrimSpace(s))
	return c, codePattern.MatchString(c)
}

// validLine: một dòng chữ 1..limit ký tự, không ký tự điều khiển.
func validLine(s string, limit int) bool {
	return s != "" && utf8.ValidString(s) && utf8.RuneCountInString(s) <= limit && !strings.ContainsFunc(s, isControl)
}

// validDescription: mô tả ngắn chữ thường tối đa maxDescription ký tự; được xuống dòng, không ký tự điều khiển khác.
func validDescription(s string) bool {
	return utf8.ValidString(s) && utf8.RuneCountInString(s) <= maxDescription &&
		!strings.ContainsFunc(s, func(r rune) bool { return r != '\n' && isControl(r) })
}

func isControl(r rune) bool { return r < 0x20 || (r >= 0x7f && r <= 0x9f) }
