package catalog

import (
	"errors"

	"github.com/jackc/pgx/v5/pgconn"

	"elimaz.com.vn/crm/internal/modules/catalog/internal/article"
)

// Lỗi nghiệp vụ của catalog. Lớp HTTP đổi sang mã ở internal/httpapi/errors.go. Lỗi không mang tên hay nội dung mẫu.
var (
	// ErrNotFound: không có mẫu, biến thể hay người bán này (hoặc của người bán, tenant khác).
	ErrNotFound = errors.New("catalog: không có")
	// ErrSKUTaken: SKU đã có ở người bán này.
	ErrSKUTaken = errors.New("catalog: SKU đã được dùng")
	// ErrBarcodeTaken: barcode đã có ở người bán này.
	ErrBarcodeTaken = errors.New("catalog: barcode đã được dùng")
	// ErrDuplicateOption: mẫu đã có biến thể cùng màu và size.
	ErrDuplicateOption = errors.New("catalog: mẫu đã có biến thể cùng màu và size")
	// ErrCodeTaken: mã mẫu đã có ở người bán này.
	ErrCodeTaken = errors.New("catalog: mã mẫu đã được dùng")
	// ErrCodeDeleted: mã mẫu đang bị một mẫu đã xóa giữ chỗ (khôi phục mẫu đó hoặc đổi mã; ADR-49 mục 3).
	ErrCodeDeleted = errors.New("catalog: mã mẫu thuộc mẫu đã xóa")
	// ErrVersionConflict: version gửi lên khác version hiện tại (người khác vừa sửa).
	ErrVersionConflict = errors.New("catalog: vừa được người khác sửa")
	// ErrNotForSale: biến thể có nhưng không bán được (mẫu Hết hàng, mẫu hay biến thể ngừng bán, mẫu đã xóa;
	// với website cả mẫu Mới; KH12).
	ErrNotForSale = errors.New("catalog: biến thể không bán được")
	// ErrInvalidPrice: giá bán hay giá nhập ngoài [0, 9007199254740991].
	ErrInvalidPrice = errors.New("catalog: giá không hợp lệ")
	// ErrInvalidWeight: cân nặng của biến thể ngoài [MinWeightGrams, MaxWeightGrams] (QĐ30 của M5).
	ErrInvalidWeight = errors.New("catalog: cân nặng không hợp lệ")
	// ErrInvalidMeasure: một số đo của mẫu ngoài [MinMeasureMm, MaxMeasureMm], hay cm có hơn một chữ số thập phân (Task
	// 516, 517).
	ErrInvalidMeasure = errors.New("catalog: số đo không hợp lệ")
	// ErrVariantOrderMismatch: danh sách sắp thứ tự biến thể không đúng tập biến thể của mẫu (thiếu, thừa, trùng, mã lạ;
	// Task 513).
	ErrVariantOrderMismatch = errors.New("catalog: danh sách biến thể không khớp mẫu")
	// ErrInvalidInput: mã, tên, màu, size, SKU, barcode, màu hex hay trạng thái không hợp lệ.
	ErrInvalidInput = errors.New("catalog: dữ liệu mẫu không hợp lệ")
	// ErrProductChangeForbidden: phần sửa mẫu đổi trường mà người sửa không được đổi (ProductPatch.KeepStatus, KeepFields).
	ErrProductChangeForbidden = errors.New("catalog: không được sửa phần này của mẫu")
	// ErrCategoryCycle: cha mới của danh mục là chính nó hay nằm trong cây con của nó.
	ErrCategoryCycle = errors.New("catalog: danh mục thành con của chính nó")
	// ErrCategoryTooDeep: danh mục (hay cây con sau khi chuyển) quá MaxCategoryDepth cấp.
	ErrCategoryTooDeep = errors.New("catalog: danh mục quá số cấp cho phép")
	// ErrCategoryInUse: danh mục còn danh mục con active hay mẫu chưa xóa, chưa lưu trữ được (CategoryInUseError).
	ErrCategoryInUse = errors.New("catalog: danh mục đang được dùng")
	// ErrAlreadyExists: trùng slug hay tên cùng cha của danh mục, mã thuộc tính, giá trị trong một thuộc tính, mã nhãn.
	ErrAlreadyExists = errors.New("catalog: đã có mục cùng tên hoặc cùng mã")
	// ErrAttributeInUse: thuộc tính hay giá trị còn mẫu chưa xóa đang dùng (AttributeInUseError mang số mẫu).
	ErrAttributeInUse = errors.New("catalog: thuộc tính đang được dùng")
	// ErrBrandInUse: thương hiệu còn mẫu chưa xóa đang gắn (BrandInUseError mang số mẫu).
	ErrBrandInUse = errors.New("catalog: thương hiệu đang được dùng")
	// ErrAttributeProtected: thuộc tính màu, size (gắn với biến thể) và thuộc tính bắt buộc để lên kệ không xóa được.
	ErrAttributeProtected = errors.New("catalog: thuộc tính này không xóa được")
	// ErrNotReadyForShelf: mẫu Mới chưa đủ điều kiện để sang Đang bán (NotReadyForShelfError mang lý do; SP-6).
	ErrNotReadyForShelf = errors.New("catalog: mẫu chưa đủ điều kiện hiện lên website")
	// ErrFileNotReady: tệp gắn vào mẫu chưa xử lý xong, bị từ chối hay không phải ảnh sản phẩm (Task M1-44); tệp nhập
	// Excel không phải mục đích catalog_import hay chưa tải lên xong (Task M1-47).
	ErrFileNotReady = errors.New("catalog: tệp chưa sẵn sàng hoặc không phải ảnh sản phẩm")
	// ErrImportNotReady: bản nhập không ở trạng thái ready (còn kiểm, có lỗi, trùng, đang hay đã áp; Task M1-47b).
	ErrImportNotReady = errors.New("catalog: bản nhập chưa sẵn sàng để áp")
	// ErrRestoreExpired: ảnh hay mẫu đã xóa quá RestoreDays ngày (hay đã dọn), không khôi phục được (TP06, ADR-49).
	ErrRestoreExpired = errors.New("catalog: quá hạn khôi phục")
	// ErrInvalidArticle: bài viết sai lược đồ hay vượt giới hạn (cùng giá trị với lỗi của gói article).
	ErrInvalidArticle = article.ErrInvalid
)

// CategoryInUseError là ErrCategoryInUse kèm số mẫu chưa xóa và số danh mục con active đang chặn.
type CategoryInUseError struct{ Products, Children int }

func (e *CategoryInUseError) Error() string { return ErrCategoryInUse.Error() }

// Is cho errors.Is(err, ErrCategoryInUse).
func (e *CategoryInUseError) Is(target error) bool { return target == ErrCategoryInUse }

// NotReadyForShelfError là ErrNotReadyForShelf kèm mã lý do (thứ tự và mã như ProductReadiness.Reasons).
type NotReadyForShelfError struct{ Reasons []string }

func (e *NotReadyForShelfError) Error() string { return ErrNotReadyForShelf.Error() }

// Is cho errors.Is(err, ErrNotReadyForShelf).
func (e *NotReadyForShelfError) Is(target error) bool { return target == ErrNotReadyForShelf }

// Tên ràng buộc unique trong migrations/0114_catalog.sql, 0120_catalog_classification.sql, 0925_catalog_brands.sql → sentinel.
const (
	codeUniqueViolation = "23505"
	codeFKViolation     = "23503"
)

// mapWriteError đổi lỗi unique và khóa ngoại của câu ghi sang sentinel theo tên ràng buộc; lỗi khác trả nguyên.
func mapWriteError(err error) error {
	pgErr, ok := errors.AsType[*pgconn.PgError](err)
	if !ok {
		return err
	}
	switch pgErr.Code {
	case codeUniqueViolation:
		switch pgErr.ConstraintName {
		case "variants_sku_key":
			return ErrSKUTaken
		case "variants_barcode_key", "products_barcode_key":
			return ErrBarcodeTaken
		case "variants_option_key":
			return ErrDuplicateOption
		case "products_code_key":
			return ErrCodeTaken
		case "categories_slug_key", "categories_name_key", "attributes_code_key", "attribute_values_value_key",
			"tags_code_key", "brands_name_key", "brands_code_key":
			return ErrAlreadyExists
		}
	case codeFKViolation:
		return ErrNotFound // người bán, thương hiệu, nhà cung cấp không có trong tenant
	}
	return err
}
