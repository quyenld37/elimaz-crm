// Package catalog là mẫu sản phẩm, biến thể màu/size, giá và người bán (kế hoạch M1, Task M1-27; spec 05 mục 2,
// ADR-29). Là module mẫu cho module có chiều người bán: mọi hàm đọc và mọi hàm sửa mẫu, biến thể nhận sellerID (câu SQL
// lọc seller_id, tests/arch/sellerfilter_test.go), sửa có version, module khác đọc qua view catalog.*_v.
//
// Phần công khai: hàm đọc (GetProduct, VariantForSale, VariantsForSale, DefaultSeller), dữ liệu khởi tạo của shop mới
// (EnsureDefaultSeller, EnsureOptionAttributes), bài viết (DecodeArticle, RenderArticleHTML — bộ dựng HTML duy nhất của CRM, R7) và Writer (mọi đường ghi: tự ghi sự kiện,
// báo hiệu, audit cùng transaction).
//
// Khi nào không dùng: module khác không đọc bảng catalog.* (đọc view catalog.*_v); không dựng HTML bài viết ở chỗ
// khác (dùng RenderArticleHTML); không ghi mẫu bằng SQL ngoài Writer (mất sự kiện product.updated và audit).
package catalog

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/catalog/internal/article"
	"elimaz.com.vn/crm/internal/modules/catalog/internal/barcode"
	"elimaz.com.vn/crm/internal/modules/catalog/internal/importer"
	"elimaz.com.vn/crm/internal/modules/catalog/internal/store"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/realtime"
)

// ProductStatus là trạng thái bán của mẫu, như Nhanh: draft (Mới: nhân viên bán được, ẩn với khách), active (Đang bán:
// cả hai bán được), out_of_stock (Hết hàng: không ai bán được, trang mẫu của website vẫn xem được), discontinued (Ngừng
// bán, KH12).
type ProductStatus string

// Trạng thái mẫu và biến thể.
const (
	StatusDraft        ProductStatus = "draft"
	StatusActive       ProductStatus = "active"
	StatusOutOfStock   ProductStatus = "out_of_stock"
	StatusDiscontinued ProductStatus = "discontinued"

	VariantActive       = "active"
	VariantDiscontinued = "discontinued"
)

// DefaultSellerCode là mã người bán của chính shop trong dữ liệu khởi tạo (ADR-29).
const DefaultSellerCode = "ELIMAZ"

// MaxMoney là giá lớn nhất (2^53 − 1 đồng, số nguyên lớn nhất JavaScript đọc đúng).
const MaxMoney int64 = 9007199254740991

// ArticleBlock là một khối bài viết (bí danh công khai: gói article là internal).
type ArticleBlock = article.Block

// ArticleImage là các biến thể ảnh của khối image (điền lúc dựng HTML, Task M1-44).
type ArticleImage = article.Image

// ArticleImageVariant là một biến thể ảnh: chiều rộng, định dạng (avif, webp, jpeg), đường dẫn https.
type ArticleImageVariant = article.ImageVariant

// VariantInput là một biến thể khi tạo. Barcode rỗng → CRM sinh EAN-13 tiền tố 2; ColorHex rỗng → không có;
// CostPrice nil → không có giá nhập. SKU chuẩn hóa viết hoa. ID rỗng → database sinh (uuidv7); khác rỗng → tạo đúng id
// đó (lệnh seed-web-fixture, Task 218: id UUID v5 mà website tính từ id fixture). Đường HTTP luôn để rỗng.
type VariantInput struct {
	ID                                  uuid.UUID
	SKU, Barcode, Color, ColorHex, Size string
	Price                               int64
	CostPrice                           *int64
}

// Audience là bên hỏi biến thể có bán được không (VariantForSale, VariantsForSale).
type Audience int

const (
	// ForStaff là nhân viên lên đơn (cột staff_sellable của catalog.variants_v): mẫu Mới và Đang bán.
	ForStaff Audience = iota
	// ForWeb là website bán (cột sellable): chỉ mẫu Đang bán. Mọi đường của khách trên website dùng giá trị này.
	ForWeb
)

// ProductInput là một mẫu khi tạo. Status rỗng → draft. Article rỗng → bài viết rỗng. ID: như VariantInput.ID.
// CreatedAt rỗng → giờ của transaction (mặc định cột); chỉ lệnh seed-web-fixture đặt (Task 511, ngày tạo theo thứ
// tự tệp cho sắp xếp «Mới nhất»); đường HTTP, importer không đặt.
type ProductInput struct {
	ID                      uuid.UUID
	CreatedAt               time.Time
	SellerID                uuid.UUID
	Code, Name, Description string
	Article                 json.RawMessage
	Status                  ProductStatus
	Measure                 MeasureMm
	// Unit: đơn vị tính in trên hóa đơn điện tử (HD-2); nil → DefaultUnit, "" là chưa có đơn vị tính.
	Unit     *string
	Details  ProductDetails
	Variants []VariantInput

	CheckShelf bool
}

// ProductDetails là các trường thêm theo Nhanh (docs/plan/san-pham.md việc 15, migration 0925). BrandID, SupplierID,
// WholesalePrice nil là chưa có; Barcode là mã vạch của chính mẫu (không phải của biến thể), rỗng là chưa có.
type ProductDetails struct {
	BrandID, SupplierID *uuid.UUID
	Barcode             string
	WholesalePrice      *int64
}

// DefaultUnit là đơn vị tính của mẫu khi người tạo không nhập (mặc định của cột catalog.products.unit, migration 0901).
const DefaultUnit = "Chiếc"

// MaxUnit là số ký tự tối đa của đơn vị tính (CHECK ở migration 0901).
const MaxUnit = 50

// Giới hạn của mỗi số đo (mm = cm một chữ số thập phân: 0,1–1000,0 cm; CHECK ở
// migrations/0541_catalog_product_measure_mm.sql).
const (
	MinMeasureMm = 1
	MaxMeasureMm = 10000
)

// MeasureMm là số đo của mẫu (Task 516, 517): Dài, Rộng, Cao theo mm số nguyên MinMeasureMm–MaxMeasureMm (cm một chữ số
// thập phân, vd 72,5 cm = 725); nil là chưa nhập. Website hiện khối «Số đo» theo cm chỉ với các số đã nhập.
type MeasureMm struct {
	Length, Width, Height *int
}

// MeasureMmFromCm đổi một số đo cm (số thực của API, data.json) sang mm; ok false khi có hơn một chữ số thập phân hay
// ngoài 0,1–1000 cm (bên gọi trả ErrInvalidMeasure).
func MeasureMmFromCm(cm float64) (int, bool) { return importer.MeasureMmFromCm(cm) }

// MeasureCmOf đổi mm sang cm cho API (725 → 72.5).
func MeasureCmOf(mm int) float64 { return float64(mm) / 10 }

// ProductPatch là phần sửa của mẫu; trường nil giữ nguyên. Measure khác nil đặt đúng ba số trong đó (số nil là bỏ số
// đó; MeasureMm{} bỏ cả ba). KeepStatus: người sửa không được đổi trạng thái; KeepFields: không được đổi các trường còn lại.
// CheckShelf: Mới sang Đang bán phải đủ điều kiện lên kệ như Publish (NotReadyForShelfError); đường của nhân viên đặt true,
// nhập Excel và lệnh nạp dữ liệu thì không (SP-6).
// Gửi lại đúng giá trị đang lưu không phải là đổi; đổi → ErrProductChangeForbidden. Cấm cả hai thì không sửa được gì.
type ProductPatch struct {
	Name, Description *string
	Article           *json.RawMessage
	Status            *ProductStatus
	Measure           *MeasureMm
	// Unit: đơn vị tính (HD-2); "" bỏ đơn vị tính.
	Unit *string
	// Các trường của ProductDetails; uuid.Nil bỏ thương hiệu, nhà cung cấp; "" bỏ mã vạch; ClearWholesale bỏ giá sỉ (thắng
	// WholesalePrice).
	BrandID, SupplierID *uuid.UUID
	Barcode             *string
	WholesalePrice      *int64
	ClearWholesale      bool

	KeepStatus, KeepFields bool
	CheckShelf             bool
}

// details trả phần ProductDetails của mẫu sau khi áp bản sửa lên d.
func (p ProductPatch) details(d ProductDetails) ProductDetails {
	if p.BrandID != nil {
		d.BrandID = idOrNil(p.BrandID)
	}
	if p.SupplierID != nil {
		d.SupplierID = idOrNil(p.SupplierID)
	}
	if p.Barcode != nil {
		d.Barcode = *p.Barcode
	}
	if p.WholesalePrice != nil {
		d.WholesalePrice = p.WholesalePrice
	}
	if p.ClearWholesale {
		d.WholesalePrice = nil
	}
	return d
}

// idOrNil: con trỏ tới uuid.Nil (yêu cầu bỏ gắn) → nil.
func idOrNil(id *uuid.UUID) *uuid.UUID {
	if *id == uuid.Nil {
		return nil
	}
	return id
}

// forbidden: after (mẫu sau sửa, đã chuẩn hóa) khác before (mẫu đang lưu) ở phần người sửa phải giữ nguyên.
func (p ProductPatch) forbidden(before, after Product) bool {
	if p.KeepStatus && (p.KeepFields || after.Status != before.Status) {
		return true
	}
	sameArticle := len(before.Article)+len(after.Article) == 0 || reflect.DeepEqual(before.Article, after.Article)
	return p.KeepFields && (after.Name != before.Name || after.Description != before.Description || !sameArticle ||
		!reflect.DeepEqual(before.Measure, after.Measure) || after.Unit != before.Unit ||
		!reflect.DeepEqual(before.Details, after.Details))
}

// VariantPatch là phần sửa của biến thể; trường nil giữ nguyên. ColorHex "" bỏ màu hex; ClearCostPrice bỏ giá nhập
// (thắng CostPrice). WeightGrams: cân nặng (gam, 1–50.000; QĐ30 của M5); ClearWeight bỏ cân nặng (thắng WeightGrams).
type VariantPatch struct {
	SKU, Barcode, Color, ColorHex, Size *string
	Price, CostPrice                    *int64
	ClearCostPrice                      bool
	Status                              *string
	WeightGrams                         *int
	ClearWeight                         bool
}

// Product là một mẫu kèm biến thể (theo thứ tự tạo).
type Product struct {
	ID, SellerID            uuid.UUID
	Code, Name, Description string
	Article                 []ArticleBlock
	Status                  ProductStatus
	Measure                 MeasureMm
	// Unit: đơn vị tính in trên hóa đơn điện tử; "" là chưa có.
	Unit      string
	Details   ProductDetails
	CreatedAt time.Time
	Version   int64
	Variants  []Variant
}

// Variant là một biến thể. ColorHex rỗng là không có.
type Variant struct {
	ID, SellerID, ProductID             uuid.UUID
	SKU, Barcode, Color, ColorHex, Size string
	Price                               int64
	CostPrice                           *int64
	Status                              string
	Version                             int64
	// WeightGrams: cân nặng (gam) cho báo phí ship của website; nil là chưa nhập.
	WeightGrams *int
}

// SaleVariant là biến thể bán được cho dòng đơn: Name = "<tên mẫu> - <màu> / <size>".
type SaleVariant struct {
	ID, SellerID, ProductID uuid.UUID
	SKU, Name               string
	Price                   int64
}

// Writer là đường ghi của catalog: mỗi lần ghi (trong tx của bên gọi, tenancy.WithTenant hay httpapi.WriteTx) ghi
// kèm sự kiện (Events.Emit qua Queue), báo hiệu realtime (Realtime nil → bỏ qua: báo hiệu được phép mất) và dòng audit
// (RequestID của yêu cầu, rỗng khi không có). Dựng mới cho mỗi yêu cầu; không giữ trạng thái giữa các lần chạy lại.
type Writer struct {
	Events    *events.Registry
	Queue     queue.JobQueue
	Realtime  realtime.Bus
	RequestID string
	// barcodes: dải số barcode đã cấp sẵn cho một lần áp bản nhập (nil: mỗi biến thể barcode trống tăng bộ đếm trong tx).
	barcodes *barcode.Range
}

var errWriterNotWired = errors.New("catalog: Writer thiếu Events hoặc Queue")

func (w Writer) check() error {
	if w.Events == nil || w.Queue == nil {
		return errWriterNotWired
	}
	return nil
}

// DefaultSeller trả người bán của chính shop (kind own, active, tạo sớm nhất: id uuidv7
// nhỏ nhất, không phải mã người bán) trong ngữ cảnh của tx; không có →
// ErrNotFound.
func DefaultSeller(ctx context.Context, tx pgx.Tx) (uuid.UUID, error) {
	id, err := store.New(tx).GetDefaultSeller(ctx)
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, ErrNotFound
	}
	if err != nil {
		return uuid.Nil, fmt.Errorf("đọc người bán mặc định: %w", err)
	}
	return id, nil
}

// EnsureDefaultSeller tạo người bán ELIMAZ (kind own) của tenantID nếu chưa có và trả mã của nó. Chạy bằng chủ bảng
// (seed-dev; crm_app không ghi được sellers), trong tenancy.WithTenant của tenantID. Chạy lại được.
func EnsureDefaultSeller(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID) (uuid.UUID, error) {
	q := store.New(tx)
	if err := q.InsertSellerIfMissing(ctx, store.InsertSellerIfMissingParams{
		TenantID: tenantID, Code: DefaultSellerCode, Name: DefaultSellerCode, Kind: "own",
	}); err != nil {
		return uuid.Nil, fmt.Errorf("ghi người bán mặc định: %w", err)
	}
	id, err := q.GetSellerByCode(ctx, store.GetSellerByCodeParams{TenantID: tenantID, Code: DefaultSellerCode})
	if err != nil {
		return uuid.Nil, fmt.Errorf("đọc người bán mặc định: %w", err)
	}
	return id, nil
}

// EnsureOptionAttributes tạo hai thuộc tính Màu sắc (color), Kích thước (size) của tenantID nếu chưa có: form sản phẩm
// chọn màu, size từ đây. Shop đã chạy trước 0838 được migration đó tạo. Chạy trong tenancy.WithTenant của tenantID; chạy
// lại được.
func EnsureOptionAttributes(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID) error {
	q := store.New(tx)
	for _, a := range []struct{ code, name string }{{codeColor, "Màu sắc"}, {codeSize, "Kích thước"}} {
		if err := q.InsertAttributeIfMissing(ctx, store.InsertAttributeIfMissingParams{
			TenantID: tenantID, Code: a.code, Name: a.name,
		}); err != nil {
			return fmt.Errorf("ghi thuộc tính %s: %w", a.code, err)
		}
	}
	return nil
}
