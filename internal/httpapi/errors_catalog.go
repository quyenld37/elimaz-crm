package httpapi

// Bảng đổi lỗi của vùng catalog sang mã HTTP (Task 441: mỗi vùng một tệp errors_<vùng>.go; thêm lỗi cho vùng chỉ sửa tệp
// này và x-error-codes của openapi.yaml khi có mã mới; thứ tự kiểm giữa các vùng ở domainErrorMappers, errors.go).

import (
	"errors"
	"math"
	"net/http"

	"elimaz.com.vn/crm/internal/httpapi/web"
	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/queries/webcatalog"
)

// Mã lỗi chỉ vùng catalog trả.
const (
	codeSKUTaken           = "sku_taken"
	codeBarcodeTaken       = "barcode_taken"
	codeDuplicateOption    = "duplicate_option"
	codeNotForSale         = "not_for_sale"
	codeInvalidPrice       = "invalid_price"
	codeInvalidArticle     = "invalid_article"
	codeCategoryCycle      = "category_cycle"
	codeCategoryTooDeep    = "category_too_deep"
	codeCategoryInUse      = "category_in_use"
	codeImportNotReady     = "import_not_ready"
	codeProductCodeDeleted = "product_code_deleted"
	codeAttributeInUse     = "attribute_in_use"
	codeBrandInUse         = "brand_in_use"
	codeAttributeProtected = "attribute_protected"
	codeNotReadyForShelf   = "not_ready_for_shelf"
)

// catalogDetail: category_in_use kèm số mẫu (products) và số danh mục con (children), attribute_in_use, brand_in_use kèm số mẫu,
// not_ready_for_shelf kèm mã lý do (reasons), để màn hình nói rõ còn gì.
func catalogDetail(err error) (errorBody, int, bool) {
	if e, ok := errors.AsType[*catalog.CategoryInUseError](err); ok {
		products := int32(min(e.Products, math.MaxInt32)) //nolint:gosec // đã chặn trên
		children := int32(min(e.Children, math.MaxInt32)) //nolint:gosec // đã chặn trên
		return errorBody{Error: codeCategoryInUse, Products: &products, Children: &children}, http.StatusConflict, true
	}
	if e, ok := errors.AsType[*catalog.AttributeInUseError](err); ok {
		products := int32(min(e.Products, math.MaxInt32)) //nolint:gosec // đã chặn trên
		return errorBody{Error: codeAttributeInUse, Products: &products}, http.StatusConflict, true
	}
	if e, ok := errors.AsType[*catalog.BrandInUseError](err); ok {
		products := int32(min(e.Products, math.MaxInt32)) //nolint:gosec // đã chặn trên
		return errorBody{Error: codeBrandInUse, Products: &products}, http.StatusConflict, true
	}
	if e, ok := errors.AsType[*catalog.NotReadyForShelfError](err); ok {
		return errorBody{Error: codeNotReadyForShelf, Reasons: e.Reasons}, http.StatusUnprocessableEntity, true
	}
	return errorBody{}, 0, false
}

// catalogError đổi lỗi nghiệp vụ của catalog sang mã HTTP. ErrNotFound: không có, của người bán hay tenant khác (không
// cho biết là có).
func catalogError(err error) (status int, code string, ok bool) {
	if s, c, ok := matchError(err, []errorMapping{
		{catalog.ErrNotFound, http.StatusNotFound, codeNotFound},
		{catalog.ErrSKUTaken, http.StatusConflict, codeSKUTaken},
		{catalog.ErrBarcodeTaken, http.StatusConflict, codeBarcodeTaken},
		{catalog.ErrDuplicateOption, http.StatusConflict, codeDuplicateOption},
		{catalog.ErrCodeTaken, http.StatusConflict, codeCodeTaken},
		{catalog.ErrCodeDeleted, http.StatusConflict, codeProductCodeDeleted},
		{catalog.ErrVersionConflict, http.StatusConflict, codeVersionConflict},
		{catalog.ErrProductChangeForbidden, http.StatusForbidden, codeForbidden},
		{catalog.ErrNotForSale, http.StatusConflict, codeNotForSale},
		{catalog.ErrInvalidPrice, http.StatusUnprocessableEntity, codeInvalidPrice},
		{catalog.ErrInvalidWeight, http.StatusUnprocessableEntity, codeInvalidInput},
		{catalog.ErrInvalidMeasure, http.StatusUnprocessableEntity, codeInvalidInput},
		{catalog.ErrVariantOrderMismatch, http.StatusUnprocessableEntity, codeInvalidInput},
		{catalog.ErrInvalidArticle, http.StatusUnprocessableEntity, codeInvalidArticle},
		{catalog.ErrAlreadyExists, http.StatusConflict, codeAlreadyExists},
		{catalog.ErrFileNotReady, http.StatusConflict, codeFileNotReady},
		{catalog.ErrImportNotReady, http.StatusConflict, codeImportNotReady},
		{catalog.ErrRestoreExpired, http.StatusGone, codeRestoreExpired},
		{catalog.ErrInvalidInput, http.StatusBadRequest, codeInvalidInput},
		// Danh mục cho website (Task 190): tham số đọc sai.
		{web.ErrBadQuery, http.StatusBadRequest, codeBadRequest},
		{webcatalog.ErrBadLimit, http.StatusBadRequest, codeBadRequest},
	}); ok {
		return s, c, true
	}
	return classificationError(err)
}

// classificationError đổi lỗi của danh mục, thuộc tính sang mã HTTP; catalogError gọi khi không khớp lỗi ở bảng trên.
func classificationError(err error) (status int, code string, ok bool) {
	return matchError(err, []errorMapping{
		{catalog.ErrCategoryCycle, http.StatusUnprocessableEntity, codeCategoryCycle},
		{catalog.ErrCategoryTooDeep, http.StatusUnprocessableEntity, codeCategoryTooDeep},
		{catalog.ErrCategoryInUse, http.StatusConflict, codeCategoryInUse},
		{catalog.ErrAttributeInUse, http.StatusConflict, codeAttributeInUse},
		{catalog.ErrBrandInUse, http.StatusConflict, codeBrandInUse},
		{catalog.ErrNotReadyForShelf, http.StatusUnprocessableEntity, codeNotReadyForShelf},
		{catalog.ErrAttributeProtected, http.StatusConflict, codeAttributeProtected},
	})
}
