# Sản phẩm, phần máy chủ (việc 6): plan kỹ thuật

> **Cho phiên code:** mỗi mục "PR" là một nhánh và một pull request. Làm lần lượt, bước nào xong đánh dấu `- [x]`.
> Model làm và model soát của từng PR: `luat-chung-3-module.md`, mục "Điều phối và chia model".
> Đọc trước: `luat-chung-3-module.md` (luật của mọi PR, cách đánh ✅ Đã pass). Tiến độ ghi ở `tien-do-3-module.md`.

**Mục tiêu:** máy chủ có đủ API để màn Sản phẩm bỏ được `console/src/screens/products/pendingApi.ts`.

**Cách làm:** mở rộng API đang có (`listProducts`, `listCategories`, `listAttributes`), không viết đường mới song song. Trạng thái "Mới" của Nhanh dùng lại giá trị `draft` trong database; thêm một giá trị `out_of_stock`. Website giữ nguyên hành vi vì cột `sellable` giữ nghĩa cũ; nhân viên đọc cột riêng `staff_sellable`.

**Công nghệ:** Go, pgx v5, sqlc, ogen, goose, PostgreSQL 18. Không thêm thư viện.

**Spec:** `docs/plan/san-pham.md` việc 6, 8, 9 và "Rà 24/12". Tên trường màn chờ: `san-pham-man-hinh.md`, đoạn "Kiểu và hàm thêm vào `pendingApi.ts`".

**Làn:** B.

## Chỗ dễ sai, người soát xem kỹ

1. Sản phẩm Mới bán được ở CRM nhưng **tự hiện lên website**. Test: `TestWeb_DraftStaysHidden` (PR 1).
2. Người thiếu quyền xem giá vẫn moi được giá nhập qua đường khác: trả về sau khi tạo hay sửa, sắp xếp theo giá vốn. Test: `TestCatalogAPI_CostHidden`, `TestProducts_SortCostNeedsPermission` (PR 2, 3).
3. Người thiếu quyền sửa sản phẩm rồi làm **mất** giá nhập đang có. Test: `TestCatalogAPI_UpdateVariant_KeepsCostWithoutPermission` (PR 2).
4. Đổi tên màu mà quên ảnh đang gắn theo tên màu, hoặc đụng sản phẩm đã có sẵn màu tên mới. Test: `TestRenameValue_UpdatesVariantsAndImages`, `TestRenameValue_CollisionRollsBack` (PR 4).
5. Sang trang khi nhiều sản phẩm cùng giá, cùng tồn: lặp dòng hoặc mất dòng. Test: `TestProducts_SortTiesNoDupNoGap` (PR 3).

## Thứ tự và cổng chặn

| PR | Việc | Màn nào chờ | Cổng |
|---|---|---|---|
| SP-1 | Bốn trạng thái bán; Mới lên đơn được | Việc 1, 2 | Không |
| SP-2 | Quyền xem giá nhập, giá vốn; chỗ lưu Giá vốn | Việc 1, 2, 3 | Không |
| SP-3 | Danh sách kèm màu, size, tồn; sắp xếp; lọc | Việc 1 | SP-1, SP-2 |
| SP-4 | Sửa, xóa thuộc tính và giá trị | Việc 9 | Không |
| SP-5 | Số sản phẩm theo danh mục; chặn xóa đúng | Việc 8 | Không |

Tính Giá vốn bình quân nằm ở `kho-hang-may-chu.md`, PR KHO-2.

---

## PR SP-1. Bốn trạng thái bán

| Trên màn | Trong database và API | Lên đơn ở CRM | Hiện trên website |
|---|---|---|---|
| Mới (mặc định) | `draft` | Được | Không |
| Đang bán | `active` | Được | Được |
| Hết hàng | `out_of_stock` (mới) | Không, như Nhanh | Trang vẫn xem được, không mua được |
| Ngừng bán | `discontinued` | Không | Như hiện nay |

Giữ `draft` vì đổi tên giá trị là thay đổi phá vỡ hợp đồng, còn chữ nhân viên thấy do màn quyết định.

**Tệp:**
- Tạo: `migrations/0806_catalog_product_status_out_of_stock.sql`.
- Sửa: `openapi/openapi.yaml` (`ProductStatus`, `maxItems` của lọc `status` từ 3 thành 4); `internal/modules/catalog/{catalog,products}.go`; `internal/modules/catalog/internal/importer/template.go`; `queries/catalog/variants.sql`; `queries/ord/fallback.sql`; `queries/webcatalog/{products,availability,flash_current,sold30}.sql`; `queries/inventory/opening.sql`; `internal/queries/{products,product_counts,balance_counts}_dynsql.go`; `internal/queries/webcatalog/webcatalog.go`; `internal/modules/order/{create_m2,webquote,flashbuy}.go`; `internal/modules/promotion/flash.go`; `internal/modules/reporting/products_export.go` (đang chỉ nhận ba trạng thái, còn nhãn "Đang nhập"); `docs/views.md`. Ngoại lệ của làn B: `console/src/screens/products/productRules.ts`, thêm `out_of_stock` vào `STATUS_CHIP`, vì đó là `Record<ProductStatus, …>` nên thiếu thì `tsc` đỏ sau `make gen`.
- Test: `internal/modules/catalog/products_test.go`, `internal/queries/webcatalog/*_test.go`, `internal/modules/order/create_m2_test.go`, `internal/queries/products_dynsql_test.go`.

**Giao diện mã:**

```go
const StatusOutOfStock ProductStatus = "out_of_stock"

type Audience int // kênh hỏi "bán được không"
const (
	ForStaff Audience = iota // staff_sellable: draft, active
	ForWeb                   // sellable: chỉ active
)
func VariantForSale(ctx context.Context, tx pgx.Tx, sellerID, variantID uuid.UUID, who Audience) (SaleVariant, error)
func VariantsForSale(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, ids []uuid.UUID, who Audience) (map[uuid.UUID]SaleVariant, error)
```

**Đã thử trên Nhanh 24/12** (`docs/luong-nhanh/san-pham.md`): sản phẩm "Hết hàng" không tìm được ở form thêm đơn và phiếu nhập kho, giống "Ngừng bán"; vẫn hiện ở danh sách sản phẩm mặc định.

**Migration:** thay CHECK `products_status_check` (thêm `out_of_stock`); `CREATE OR REPLACE VIEW catalog.variants_v`: `sellable` **giữ nguyên nghĩa cũ** (chỉ `active`), nối cuối cột `staff_sellable` = `p.status IN ('draft', 'active') AND v.status = 'active' AND p.deleted_at IS NULL`; `CREATE OR REPLACE FUNCTION catalog.search_variants` (thân 0129, chỉ phục vụ nhân viên) trả `sellable` theo biểu thức của `staff_sellable`; view `inventory.opening_status_v` thêm `out_of_stock` vào danh sách trạng thái.

**Hai quyết định sau khi soát (24/12/2026):**

1. **Không đổi nghĩa cột `sellable`.** Migrate chạy trước bản mới và lùi bản không lùi database, nên bản cũ vẫn đọc `sellable` cho website: đổi nghĩa thì bản cũ bán hàng Mới trên web.
2. **Mẫu Hết hàng vẫn có trang trên website.** Website bỏ biến thể `sellable=false` và bỏ luôn sản phẩm không còn biến thể. Vì vậy API web trả mẫu `out_of_stock` với trạng thái `active`, biến thể đang bán `sellable=true`, `available=false`, không có số sắp hết, dù kho còn hàng; `/web/availability` cũng trả hết hàng. Báo giá, đặt đơn, mua flash vẫn từ chối (`ForWeb`).

- [ ] **Bước 1: test thất bại.**
  - `TestProductStatuses`: tạo không truyền trạng thái → `draft`; sửa sang `out_of_stock` được; `"abc"` → `ErrInvalidInput`.
  - `TestVariantForSale_ByAudience` (bảng): `draft` staff được, web `ErrNotForSale`; `active` cả hai được; `out_of_stock` cả hai `ErrNotForSale`; `discontinued` cả hai `ErrNotForSale`; biến thể ngừng bán cả hai `ErrNotForSale`; sản phẩm đã xóa cả hai `ErrNotForSale`.
  - `TestCreate_DraftProductSellable`: nhân viên lên đơn sản phẩm Mới còn 3 cái, mua 1 → đơn tạo được, có thể bán còn 2.
  - `TestWeb_DraftStaysHidden`: sản phẩm Mới còn hàng không có trong danh sách web, không có ở "còn hàng", báo giá web từ chối, không vào banner, bộ phối, chiến dịch.
  - `TestWebProduct_OutOfStockStatus`: kho còn hàng, API web trả trạng thái `active`, biến thể `sellable=true`, `available=false`; còn/hết theo mã và `InStock` cũng báo hết.
  - `TestFlashBuy_ProductNotOnSale`: mẫu Mới hay Hết hàng trong đợt flash sale thì khách không mua được.
  - `TestProducts`: thêm ca lọc `out_of_stock`; ca không truyền `status` thì không có sản phẩm Ngừng bán, vẫn có sản phẩm Hết hàng.
- [ ] **Bước 2:** `go vet ./internal/modules/catalog ./internal/modules/order ./internal/queries/...` sạch.
- [ ] **Bước 3: sửa mã.** Nơi truyền `ForWeb`: `webquote.go`, `flashbuy.go`, `flash.go`, và `create_m2.go` khi `p.web != nil` (thêm tham số `who Audience` vào `saleLines` và `missingVariant`); còn lại `ForStaff`. Câu SQL của website (`content`, `web_campaigns`, `InStockProducts`) giữ `sellable`. Câu của nhân viên đổi sang `staff_sellable`: `queries/ord/fallback.sql` (mẫu đơn dự phòng, phải có cả hàng Mới), `balance_counts_dynsql.go`, `LowStockVariants`. `flash_current.sql`, `sold30.sql` bỏ mẫu `draft`. `ProductCountsResult` thêm `OutOfStock int`. `missingImageCond` và điều kiện sắp hết, hết hàng: `status <> 'discontinued'`. Mẫu Excel: nhãn "Mới", "Hết hàng"; vẫn nhận nhãn cũ "Đang nhập".
- [ ] **Bước 4:** tìm nơi sót: `grep -rnE "sellable|['\"]draft['\"]|status = 'active'|StatusDraft|Đang nhập" queries internal --include="*.sql" --include="*.go"` (bỏ `store/`, `gen/`); mỗi dòng còn lại phải giải thích được trong mô tả pull request.
- [ ] **Bước 5:** `make gen` · `go build ./...` · reviewer ĐẠT · commit · pull request · CI xanh → báo điều phối đánh ✅ ở `tien-do-3-module.md`.

## PR SP-2. Quyền xem giá nhập, giá vốn

**Tệp:** `internal/modules/identity/{permissions,roles}.go` và test; `docs/quyen.md`; tạo `migrations/08xx_inventory_variant_costs.sql`; `docs/adr/0046-thu-tu-khoa.md`; `docs/views.md`; `openapi/openapi.yaml`; `internal/httpapi/handlers_catalog.go`, `handlers_catalog_test.go`.

**Quyền mới:** `catalog.cost.read`, `ScopeNone`, nhãn "Xem giá nhập, giá vốn". Nhanh cho NV thu mua, Thủ kho, Giám đốc. Khi 14 nhóm của `phan-quyen.md` chưa làm, vai trò mẫu nhận: `owner`, `manager` (thay Giám đốc), `warehouse` (thay Thủ kho). Không cho `sale`, `accountant`, `affiliate_manager`.

**Chỗ lưu Giá vốn** (KHO-2 mới ghi số vào): `catalog.variants.cost_price` từ nay chỉ là **Giá nhập** gõ tay. Giá vốn nằm ở bảng của `inventory`, vì nó đổi theo phiếu kho và phải khóa trong nhóm 11:

```sql
CREATE TABLE inventory.variant_costs (
    tenant_id  uuid NOT NULL REFERENCES platform.tenants (id),
    variant_id uuid NOT NULL,
    avg_cost   bigint NULL CHECK (avg_cost BETWEEN 0 AND 9007199254740991),  -- NULL: chưa nhập kho lần nào có giá
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, variant_id)
);
-- enable_tenant_rls; GRANT SELECT, INSERT, UPDATE cho crm_app; khóa ngoại tới catalog.variants theo mẫu stock_balances.
-- View inventory.variant_costs_v (variant_id, avg_cost), security_invoker.
```

ADR-46 nhóm 11: chèn `inventory.variant_costs` ngay **trước** `inventory.stock_balances`, cùng commit.

**API:** `Variant.costPrice` giữ tên, đổi mô tả thành "Giá nhập"; thêm `Variant.avgCost` ("Giá vốn"). Cả hai chỉ có khi người gọi có `catalog.cost.read`. Gửi `costPrice` khi thiếu quyền → 403 `forbidden`, không ghi gì. Nhập Excel (tải tệp, áp bản nhập) cũng cần quyền này (chủ shop 25/12/2026). Không gửi thì giữ nguyên số cũ.

- [ ] **Bước 1: test thất bại.**
  - `TestCatalogAPI_CostHidden` (bảng theo operation): `getProduct`, `createProduct`, `updateProduct`, `addVariant`, `updateVariant`, `reorderProductVariants`; người chỉ có `catalog.read`, `catalog.manage` nhận thân JSON **không chứa khóa** `costPrice`, `avgCost`; chủ shop nhận `costPrice: 100000`.
  - `TestCatalogAPI_UpdateVariant_KeepsCostWithoutPermission`: giá nhập đang 100.000; người thiếu quyền đổi giá bán → database vẫn 100.000; người đó gửi `costPrice` → 403.
  - `roles_test.go`: đúng ba vai trò mẫu có quyền mới; vai trò nào có `audit.read` thì cũng có `catalog.cost.read`, vì nhật ký sửa sản phẩm ghi cả giá nhập cũ và mới (giữ để tra ai đổi giá).
- [ ] **Bước 2:** `go vet ./internal/modules/identity ./internal/httpapi`.
- [ ] **Bước 3: sửa.** `variantOut(v catalog.Variant, c costView)` với `type costView struct { Allowed bool; Avg map[uuid.UUID]int64 }`: tham số bắt buộc để chỗ gọi nào quên thì không biên dịch được. `Avg` lấy một lần cho cả sản phẩm bằng `inventory.AverageCosts(ctx, tx, variantIDs) (map[uuid.UUID]int64, error)`, handler gọi rồi truyền vào; `catalog` không gọi `inventory`.
- [ ] **Bước 4:** `make gen` · `go build ./...` · reviewer ĐẠT · commit · pull request · CI xanh → báo điều phối đánh ✅.

## PR SP-3. Danh sách kèm từng màu, size và tồn

**Tệp:** `openapi/openapi.yaml` (`listProducts`, `ProductListItem`, `ProductPage`), `internal/queries/products_dynsql.go`, tạo `internal/queries/product_variants_dynsql.go`, test cùng tên, `explain_test.go`, `internal/httpapi/` handler của `listProducts`.

**Hợp đồng** (chỉ mở rộng):

| Tham số thêm | Ý nghĩa |
|---|---|
| `include=variants` | Mỗi sản phẩm kèm `variants[]` |
| `sort` = `updated` (mặc định), `code`, `name`, `cost`, `price`, `onHand`; `dir` = `asc`, `desc` | `cost` là Giá vốn. Dòng cha xếp theo số nhỏ nhất của các con với `cost`, `price`; theo tổng với `onHand`. Chưa có giá vốn luôn đứng cuối |
| `stock` thêm `in_stock`, `available` | Còn tồn: tổng tồn > 0. Còn có thể bán: tổng có thể bán > 0. Không gửi `warehouseId` thì tính trên mọi kho người gọi được xem |
| `code` | Khớp đúng mã cha, SKU hoặc mã vạch (ô ID của màn). Không gửi `status` thì ra cả sản phẩm Ngừng bán (chủ shop 25/12/2026) |

`ProductPage` thêm `total` (số sản phẩm cha khớp bộ lọc). `variants[]`: `id, sku, barcode, color, size, price, costPrice?, avgCost?, status, stock?{onHand, inTransit, onShelf, held, damaged, available}`.

```go
type ProductSort string // "updated","code","name","cost","price","onHand"
// ProductFilter thêm: Sort ProductSort; Desc bool; Code string; AllWarehouses bool; WarehouseIDs []uuid.UUID; SeeCost bool
func ListProducts(ctx context.Context, tx pgx.Tx, f ProductFilter) (rows []ProductRow, next *Cursor, total int, err error)
type VariantStockRow struct { ID, ProductID uuid.UUID; SKU, Barcode, Color, Size, Status string; Price int64; CostPrice, AvgCost *int64
	OnHand, InTransit, OnShelf, Held, Damaged, Available int64 }
func ProductVariants(ctx context.Context, tx pgx.Tx, productIDs []uuid.UUID, f StockScope) (map[uuid.UUID][]VariantStockRow, error)
type StockScope struct{ AllWarehouses bool; WarehouseIDs []uuid.UUID; Hidden bool } // Hidden: người gọi không có quyền xem kho
```

`Cursor` mang thêm tên kiểu xếp và giá trị xếp; con trỏ của kiểu xếp khác → 400. Con trỏ cũ (xếp theo `updated`) vẫn đọc được.

- [ ] **Bước 1: test thất bại.**
  - `TestProducts_Sort` (bảng 6 kiểu × 2 chiều) và `TestProducts_SortTiesNoDupNoGap`: 7 sản phẩm cùng giá, `limit=2` → đi hết trang ra đúng 7 mã khác nhau.
  - `TestProducts_StockFilters`: tồn 5 đang giữ 5 → có ở `in_stock`, không có ở `available`; tồn âm → không có ở cả hai; hai kho 3 và 4 → `onHand` 7; người chỉ xem được kho 1 → 3.
  - `TestProducts_Total`: có lọc danh mục, `total` đếm đúng ở mọi trang.
  - `TestProducts_SortCostNeedsPermission`: `sort=cost` khi thiếu `catalog.cost.read` → 403.
  - `TestCatalogAPI_ListWithoutInventoryRead`: không có trường `stock`; gửi `stock=` hoặc `sort=onHand` → 403.
  - `TestProductVariants_Order`: con xếp theo `position, id`; có cả biến thể ngừng bán.
  - `TestPlansHaveNoSeqScan`: thêm các câu mới.
- [ ] **Bước 2:** `go vet ./internal/queries ./internal/httpapi`.
- [ ] **Bước 3: sửa.** Hai câu SQL cho một trang (cha, rồi con của đúng các cha đó), không gọi theo từng sản phẩm.
- [ ] **Bước 4: đo.** Test với 3.000 sản phẩm × 12 biến thể: một trang 50 dòng dưới 300 ms trên CI. Ghi số đo vào mô tả pull request. Chậm hơn thì thêm chỉ mục trước khi gộp.
- [ ] **Bước 5:** `make gen` · `go build ./...` · reviewer ĐẠT · commit · pull request · CI xanh → báo điều phối đánh ✅.

## PR SP-4. Sửa, xóa thuộc tính và giá trị

**Tệp:** tạo `migrations/08xx_catalog_attribute_edit.sql`; `queries/catalog/attributes.sql`; tạo `internal/modules/catalog/attribute_edit.go`, `attribute_edit_test.go`; `errors.go`; `openapi/openapi.yaml`; `internal/httpapi/handlers_catalog.go`, `errors_catalog.go`, `errors_snapshot_test.go`.

**Migration:** `attributes`, `attribute_values` thêm `version bigint NOT NULL DEFAULT 1`; `GRANT UPDATE (name, position, version)`, `UPDATE (value, position, version)`, `DELETE` cho `crm_app`.

| Operation | Đường | Quyền |
|---|---|---|
| `updateAttribute` | `PATCH /api/v1/catalog/attributes/{id}` thân `{version, name?, position?}` | `catalog.manage` |
| `deleteAttribute` | `POST /api/v1/catalog/attributes/{id}/delete` thân `SoftDeleteRequest` | `catalog.manage` |
| `updateAttributeValue` | `PATCH /api/v1/catalog/attribute-values/{id}` thân `{version, value?, position?}` | `catalog.manage` |
| `deleteAttributeValue` | `POST /api/v1/catalog/attribute-values/{id}/delete` thân `SoftDeleteRequest` | `catalog.manage` |

`listAttributes` thêm `version` và `productCount` (số sản phẩm cha chưa xóa đang dùng) ở cả thuộc tính lẫn giá trị. Biến thể lưu màu, size bằng chữ, nên với `color`, `size` phải đếm cả `variants.color`, `variants.size` của biến thể chưa xóa, không chỉ bảng `product_attribute_values`; một sản phẩm khớp cả hai chỗ tính một lần. Xóa giá trị thì xóa trước dòng nối của các sản phẩm **đã xóa**, nếu không khóa ngoại sẽ chặn.

```go
func (w Writer) UpdateAttribute(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, p AttributePatch, a identity.AuthUser) (Attribute, error)
func (w Writer) DeleteAttribute(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, a identity.AuthUser) error
func (w Writer) UpdateAttributeValue(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, p AttributeValuePatch, a identity.AuthUser) (AttributeValue, error)
func (w Writer) DeleteAttributeValue(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, a identity.AuthUser) error
type AttributePatch struct { Name *string; Position *int }
type AttributeValuePatch struct { Value *string; Position *int }
type AttributeInUseError struct{ Products int } // Is ErrAttributeInUse → 409 attribute_in_use, thân kèm "products"
var ErrAttributeProtected = errors.New("thuộc tính màu, size không xóa được") // 409 attribute_protected
```

**Đổi tên một giá trị** của thuộc tính mã `color` hay `size`, trong một transaction, khóa theo ADR-46 nhóm 4: thuộc tính → giá trị → các sản phẩm bị ảnh hưởng (id tăng dần) → ảnh → biến thể. Đổi `variants.color` (hoặc `size`) đang bằng đúng tên cũ, đổi `product_images.color` bằng tên cũ, tăng version sản phẩm (`bumpProduct`), một dòng audit có số sản phẩm. SKU, mã vạch, tên trong đơn cũ không đổi.

- [ ] **Bước 1: test thất bại.**
  - `TestRenameValue_UpdatesVariantsAndImages`: "Đỏ đô" → "Đỏ mận": biến thể, ảnh gắn màu và danh sách giá trị đều đổi; version sản phẩm tăng 1; tên hàng trong đơn cũ giữ "Đỏ đô".
  - `TestRenameValue_CollisionRollsBack`: một sản phẩm có sẵn chữ "Đỏ mận" cùng size → `ErrDuplicateOption`, không dòng nào đổi.
  - `TestRenameValue_DuplicateFold`: đổi "Den" thành "đen" khi đã có "Đen" → `ErrAlreadyExists`; đổi "đen" thành "Đen" của chính nó thì được.
  - `TestDeleteValue_InUse`: 2 sản phẩm dùng → `AttributeInUseError{Products: 2}`; sản phẩm đã xóa không tính và không làm lỗi khóa ngoại; màu chỉ có ở biến thể (không có dòng nối) vẫn bị chặn; không ai dùng → xóa được.
  - `TestDeleteAttribute`: mã `color`, `size` → `ErrAttributeProtected`; thuộc tính chưa dùng thì xóa kèm các giá trị.
  - `TestAttributeEdit_VersionConflict`; `TestRenameValue_RaceWithUpdateVariant`: hai đường song song không deadlock.
  - `TestCatalogAPI_AttributeEdit`: 403 khi thiếu quyền; hai mã lỗi mới có trong `errors_snapshot_test.go`.
- [ ] **Bước 2:** `go vet ./internal/modules/catalog ./internal/httpapi`.
- [ ] **Bước 3: sửa mã.** So trùng bằng `textnorm.Fold`; `AddAttributeValue` dùng cùng phép so. Chủ shop 25/12: gõ có dấu mà khác dấu thì không trùng (có "Đỏ" vẫn thêm được "Đô"); gõ không dấu vẫn so bỏ dấu (`sameValueName`).
- [ ] **Bước 4:** `make gen` · `go build ./...` · reviewer ĐẠT · commit · pull request · CI xanh → báo điều phối đánh ✅.

## PR SP-5. Số sản phẩm theo danh mục

**Tệp:** `queries/catalog/categories.sql`, `internal/modules/catalog/classification.go`, `classification_test.go`, `openapi/openapi.yaml` (`Category.productCount`), `internal/httpapi/handlers_catalog.go`, `errors_catalog.go`.

- `listCategories` trả `productCount`: số sản phẩm cha chưa xóa gắn **trực tiếp** danh mục đó. Màn tự cộng cho dòng Tổng.
- `CategoryInUse` đang chỉ đếm mẫu `active`. Sản phẩm của shop gần như để Mới hết, nên đếm **mọi** sản phẩm chưa xóa; nếu không thì xóa nhầm được danh mục đang có hàng.

```go
type CategoryInUseError struct{ Products, Children int } // Is ErrCategoryInUse → 409 category_in_use, thân kèm "products", "children"
```

- [ ] **Bước 1: test thất bại.** `TestCategory_ProductCount`: cha 2, con 3, một sản phẩm đã xóa → 2 và 3. `TestCategory_Archive`: thêm ca còn 1 sản phẩm Mới → `CategoryInUseError{Products: 1}`; còn 2 danh mục con → `Children: 2`. `TestCatalogAPI_Classification`: thân 409 có hai số.
- [ ] **Bước 2:** vet, sửa, `make gen`, `go build ./...`, reviewer ĐẠT, commit, pull request, CI xanh → báo điều phối đánh ✅.

## SP-6. Điều kiện hiện lên website (mở khóa 28/12/2026)

**Model:** Opus. Spec: `san-pham.md` việc 13. **Tệp:** migration `08xx_product_readiness_no_tag.sql`, `internal/modules/catalog/products.go`, `launch.go`, test; `internal/httpapi/errors_catalog.go`, `openapi/openapi.yaml`.

- Migration: `CREATE OR REPLACE VIEW catalog.product_readiness_v`, bỏ `no_tag`. Giữ nguyên cột, thứ tự lý do. Sửa mô tả lý do ở `openapi.yaml`, hai test `launch_test.go`, `launch_property_test.go`.
- `UpdateProduct` đổi trạng thái **từ Mới sang Đang bán** thì đọc điều kiện sau khi ghi các trường khác trong cùng transaction; thiếu → lỗi mới `ErrNotReadyForShelf`, trả 422 `not_ready_for_shelf` kèm `reasons`, không ghi gì. Đang Đang bán sẵn, hoặc từ Hết hàng, Ngừng bán về Đang bán: không kiểm.
- Đổi qua `UpdateProduct` cũng đặt `published_at` như `Publish`.
- `createProduct` với trạng thái Đang bán: lúc tạo chưa có ảnh nên luôn thiếu → cũng trả `not_ready_for_shelf`. Màn tạo sản phẩm ở Mới, thêm ảnh xong mới đổi trạng thái.

**Chỗ dễ sai:** nhập sản phẩm từ Nhanh (`nhanh-import-products`) hoặc từ Excel có dòng Đang bán không được bị chặn oan: rà đường gọi trước khi sửa.

- [x] **Bước 1: test thất bại.** `TestUpdateProduct_ActivateNotReady` (thiếu ảnh → 422, tên sửa cùng lúc cũng không lưu), `TestUpdateProduct_ActivateReady`, `TestUpdateProduct_ActiveStays`, `TestReadiness_NoTagOK`, `TestProductImport_ActiveUnchanged`.
- [x] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → `reviewer` ĐẠT (`model: opus`) → commit → pull request → CI xanh → đánh ✅.
