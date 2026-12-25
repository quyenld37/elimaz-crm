# Kho hàng, phần máy chủ (việc 7): plan kỹ thuật

> **Cho phiên code:** mỗi mục "PR" là một nhánh và một pull request. Làm lần lượt, bước nào xong đánh dấu `- [x]`.
> Model làm và model soát của từng PR: `luat-chung-3-module.md`, mục "Điều phối và chia model".
> Đọc trước: `luat-chung-3-module.md`. Tiến độ ghi ở `tien-do-3-module.md`.

**Mục tiêu:** máy chủ có đủ API để màn Kho hàng bỏ được `console/src/screens/inventory/pendingApi.ts`, và Giá vốn tự tính đúng như Nhanh.

**Cách làm:** sổ `inventory.stock_ledger` vẫn chỉ ghi thêm; sửa, xóa phiếu là ghi bút toán bù. Danh sách "phiếu" gộp là câu đọc ghép từ phiếu tay, đơn, phiếu trả, kiểm kho; không lưu bảng thứ hai.

**Công nghệ:** Go, pgx v5, sqlc, ogen, goose, PostgreSQL 18. Không thêm thư viện.

**Spec:** `docs/plan/kho-hang.md` việc 7 và "Rà 24/12"; công thức Giá vốn ở `docs/plan/san-pham.md`; cách Nhanh sinh phiếu: `docs/luong-nhanh/kho-hang.md` mục "Cách Kho chạy trên Nhanh". **Làn:** B.

## Chỗ dễ sai, người soát xem kỹ

1. Sửa phiếu làm sổ và tồn lệch nhau. Test: `TestEditDocument_LedgerMatchesBalance` (KHO-5), chạy phép đối chiếu đêm sau mỗi ca.
2. Hai phiếu kiểm cùng đếm một mã, bù trừ cả hai thì trừ hai lần. Test: `TestStocktake_TwoOpenSameVariant` (KHO-6).
3. Hai phiếu nhập cùng một mã ghi sổ cùng lúc ở hai kho: Giá vốn mất một lần cộng. Test: `TestAverageCost_ConcurrentPosts` (KHO-2).
4. Sửa hay xóa phiếu nhập cũ: Giá vốn tính lại phải bằng đúng số như thể phiếu được lập đúng từ đầu. Test: `TestAverageCost_ReplayEqualsIncremental` (KHO-2, KHO-5).
5. Nhân viên chỉ có quyền một kho thấy phiếu, giá nhập, tên khách của kho khác. Test: `TestStockMovesAPI_Scope` (KHO-3, KHO-4).

## Thứ tự và cổng chặn

| PR | Việc | Màn nào chờ | Cổng |
|---|---|---|---|
| KHO-1 | Loại phiếu, dòng phiếu có tên và ảnh, quyền ghi sổ, ô tìm bỏ Ngừng bán, Hết hàng | Việc 2, 3, 4 | SP-1, SP-2 |
| KHO-2 | Giá vốn bình quân | Việc 2; cột Giá vốn của Sản phẩm; Lợi nhuận | SP-2, KHO-1 |
| KHO-3 | Danh sách gộp mọi phiếu, xem một phiếu | Việc 1, 4 | KHO-1 |
| KHO-4 | Từng lần nhập xuất của từng sản phẩm | Việc 9; tab XNK của Sản phẩm | KHO-3 |
| KHO-5 | Sửa, xóa phiếu đã ghi sổ | Việc 4b | KHO-2, KHO-3 |
| KHO-6 | Nhiều phiếu kiểm kho cùng mở | Việc 8 | Không |

---

## PR KHO-1. Loại phiếu, dòng phiếu, quyền, ô tìm

**Tệp:** tạo `migrations/08xx_inventory_document_party.sql`, `migrations/08xx_catalog_search_active_only.sql`; `queries/inventory/documents.sql`; `internal/modules/inventory/documents.go`, `documents_test.go`; `internal/modules/identity/roles.go`, `roles_test.go`, `docs/quyen.md`; `internal/queries/products_dynsql.go` (`SearchVariants`); `openapi/openapi.yaml`; `internal/httpapi/handlers_inventory.go`, `handlers_catalog.go` và test.

- `stock_documents.party text NOT NULL DEFAULT 'other' CHECK (party IN ('supplier','other'))`. API: `party` không bắt buộc khi tạo, luôn có khi đọc. "Nhà cung cấp" không bắt chọn `supplierId`, như Nhanh.
- `StockDocumentLine` khi đọc thêm `sku, barcode, productName, color, size, productId, image?`. `unitCost`, `totalValue` chỉ trả cho người có `catalog.cost.read`. Người thiếu quyền **được lưu** phiếu có `unitCost`, vì họ gõ số đó từ giấy của nhà cung cấp.
- Vai trò mẫu `warehouse` thêm `inventory.documents.post`: hiện chỉ có quyền soạn, nên bấm Lưu phiếu nhập sẽ bị 403. `phan-quyen-bang-khop.md` ghi thêm phiếu cần cả hai quyền.
- `searchVariants` thêm `activeOnly`: bỏ sản phẩm Ngừng bán, Hết hàng và biến thể Ngừng bán, **trừ khi** chữ tìm khớp đúng SKU hay mã vạch; `VariantHit` thêm `saleStatus` để màn báo câu "Sản phẩm đang Ngừng bán…" (Hết hàng: cùng câu, thay tên trạng thái). Hàm `catalog.search_variants` cắt LIMIT trong từng nhóm khớp và không trả trạng thái, nên phải lọc **trong** hàm: tạo hàm mới `catalog.search_variants_v2` (thêm tham số `active_only`, cột `product_status`), Go chuyển sang gọi hàm mới, hàm cũ để lại.

```go
const ( PartySupplier = "supplier"; PartyOther = "other" )
// DocumentInput, Document thêm: Party string  ("" khi tạo → PartyOther)
type SearchOpts struct{ ActiveOnly bool; Limit int }
func SearchVariants(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, q string, o SearchOpts) ([]VariantHit, error)
```

- [ ] **Bước 1: test thất bại.** `TestCreateDocument_Party` (mặc định, supplier không kèm nhà cung cấp được, giá trị lạ → `ErrInvalidInput`). `TestSearchVariants_ActiveOnly`: tìm theo tên không ra hàng Ngừng bán, Hết hàng, gõ đúng SKU thì ra kèm `saleStatus=discontinued`; 30 hàng Ngừng bán đứng trước không che mất hàng đang bán. `TestInventoryAPI_LineDetails`: có tên, màu, size, ảnh; thiếu `catalog.cost.read` thì không có khóa `unitCost`, `totalValue`. `TestDefaultRoles_WarehousePosts`.
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR KHO-2. Giá vốn bình quân

**Tệp:** tạo `internal/modules/inventory/avgcost.go`, `avgcost_test.go`, `avgcost_prop_test.go`; `queries/inventory/variant_costs.sql`; sửa `documents.go`; `internal/modules/catalog/variants.go` (`SetImportCosts`); `internal/modules/reporting/dashboard_dynsql.go` và test; `openapi/openapi.yaml` (`postStockDocument` nhận `updateImportPrice`, mặc định `false`); `internal/httpapi/handlers_inventory.go`; tạo `cmd/crm/recompute_costs.go`; `docs/RUNBOOK.md`.

**Công thức** (chốt ở `san-pham.md`): sau mỗi dòng nhập có giá, Giá vốn mới = (tồn trước × Giá vốn cũ + SL nhập × giá phiếu) / tồn sau. "Tồn" là `on_hand` cộng mọi kho, gồm cả hàng đang giao. Tồn trước ≤ 0, hoặc chưa có Giá vốn → lấy giá phiếu. Dòng không giá, phiếu xuất, đơn, hàng trả, kiểm kho → không đổi. Làm tròn tới đồng gần nhất, 0,5 thì lên. Nhân bằng `math/big` để không tràn.

```go
// NextCost là một bước của công thức; before là tồn mọi kho ngay trước dòng nhập, cost nil là chưa có Giá vốn.
func NextCost(before int64, cost *int64, qty int32, unit int64) int64

type CostEvent struct { Qty int32; UnitCost *int64 } // Qty: thay đổi on_hand (âm là giảm); UnitCost chỉ có ở dòng nhập có giá
func ReplayCost(events []CostEvent) *int64           // nil: chưa có dòng nhập nào có giá

func (w Writer) recomputeCosts(ctx context.Context, tx pgx.Tx, variantIDs []uuid.UUID) error // đọc sổ theo thứ tự, ReplayCost, ghi variant_costs
// catalog: đổi Giá nhập theo phiếu khi bật công tắc; khóa sản phẩm rồi biến thể, id tăng dần.
func (w Writer) SetImportCosts(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, costs map[uuid.UUID]int64, a identity.AuthUser) error
```

**Thứ tự khóa khi ghi sổ phiếu nhập:** (bật công tắc: đọc dòng phiếu không khóa để biết các mã → khóa sản phẩm, biến thể của `catalog`) → phiếu, kiểm version (version khớp thì các mã chưa đổi; lệch thì `ErrVersionConflict`) → dòng phiếu → `variant_costs` (variant_id tăng dần, tạo dòng nếu chưa có) → `stock_balances` **mọi kho** của các mã đó. Khóa `variant_costs` trước nên hai phiếu cùng mã phải chờ nhau.

**Dựng lại từ sổ** (`recomputeCosts`): lấy mọi dòng `on_hand` của mã, xếp theo `id` (uuidv7, sinh sau khi đã có khóa; `created_at` là lúc transaction bắt đầu nên có thể ngược thứ tự). Dòng của phiếu nhập, xuất thay bằng dòng phiếu hiện tại, đặt tại chỗ dòng `post` đầu tiên **của cả phiếu**, để mã thêm vào lúc sửa cũng có chỗ; bút toán bù của lần sửa bỏ qua; phiếu đã xóa bỏ cả. KHO-5 dùng hàm này.

- [ ] **Bước 1: test thất bại, theo số đã thử trên Nhanh.** `TestAverageCost_NhanhCase` chạy liền một mã:

| Bước | Tồn sau | Giá vốn |
|---|---|---|
| Gõ Giá nhập 100.000, chưa nhập kho | 0 | trống |
| Nhập 10 giá 100.000 | 10 | 100.000 |
| Nhập 10 giá 200.000 | 20 | 150.000 |
| Nhập 30 giá 300.000 | 50 | 240.000 |
| Xuất 10 | 40 | 240.000 |
| Nhập 10 giá 500.000 | 50 | 292.000 |
| Xuất 10 | 40 | 292.000 |

  Giá nhập của sản phẩm vẫn 100.000 suốt bảng.
- [ ] **Bước 2: test thất bại, các ca còn lại.**
  - `TestNextCost` (bảng): tồn trước 0, −3, chưa có giá vốn mà tồn 5 → lấy giá phiếu; 2 cái × 100 + 1 cái × 101 → 100; giá 0 đồng được tính; số lớn nhất không tràn.
  - `TestAverageCost_AllWarehouses`: kho 1 có 10 giá 100.000, kho 2 nhập 10 giá 200.000 → một Giá vốn 150.000.
  - `TestAverageCost_LineWithoutPrice`: Giá vốn giữ nguyên, tồn tăng.
  - `TestAverageCost_ConcurrentPosts`: hai phiếu cùng mã, hai kho, chạy song song → kết quả bằng một trong hai thứ tự tuần tự.
  - `TestReplay_OverlappingTransactions`: phiếu bắt đầu trước nhưng ghi sau → dựng lại vẫn ra đúng số đã lưu.
  - `TestAverageCost_ReplayEqualsIncremental` (rapid): chuỗi nhập, xuất ngẫu nhiên; số cộng dần bằng số dựng lại.
  - `TestPost_UpdateImportPrice`: tắt → Giá nhập giữ nguyên; bật → bằng giá phiếu; bật mà người gọi thiếu `catalog.cost.read` → 403.
  - `TestDashboardProfit_UsesAverageCost`: lợi nhuận tính bằng Giá vốn; mã chưa có Giá vốn vào số dòng thiếu, dù có Giá nhập.
  - `TestDashboardProfit_HiddenWithoutCostRead` (chủ shop 25/12/2026): thiếu `catalog.cost.read` thì Tổng quan không trả khóa `profit`, vì doanh thu trừ lợi nhuận ra giá vốn; màn ẩn cột Lợi nhuận, %DT.
  - `TestPost_UpdateImportPrice_NoDeadlock`: chạy song song với sửa sản phẩm.
- [ ] **Bước 3:** vet → sửa mã. Lệnh `crm recompute-variant-costs` dựng lại cho mọi mã đã có phiếu nhập từ trước; chạy hai lần ra cùng kết quả; ghi cách chạy vào RUNBOOK, chạy thật một lần trên dữ liệu mẫu.
- [ ] **Bước 4:** `make gen` → `go build ./...` → reviewer ĐẠT → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR KHO-3. Danh sách gộp mọi phiếu, xem một phiếu

**Tệp:** tạo `migrations/08xx_inventory_move_views.sql`; tạo `internal/queries/stock_moves_dynsql.go`, `stock_moves_dynsql_test.go`; `explain_test.go`; `openapi/openapi.yaml`; tạo `internal/httpapi/handlers_stock_moves.go` và test; `docs/views.md`.

**View mới** (chỉ đọc, `security_invoker`): `inventory.stock_documents_v`, `stock_document_lines_v`, `stock_reservations_v` (`reservation_id, order_item_id, warehouse_id`), `stocktakes_v`.

**Nguồn của một phiếu**, theo mốc của Nhanh:

| Nguồn trong sổ | Hiện là | `key` |
|---|---|---|
| Phiếu nhập, xuất đã ghi sổ | Nhập hoặc Xuất, kiểu Nhà cung cấp hoặc Khác | `doc:<id>` |
| Đơn sang Thành công (`order`, bước `consume`, `consume_partial`; `doc_id` là id giữ hàng, ra đơn qua `stock_reservations_v` rồi `ord.order_items_v`) | Xuất, Giao hàng, link đơn | `out:<id đơn>:<micro giây>` |
| Hãng đảo Thành công (`adjust`, bước `reverse_consume`; `doc_id` là id sự kiện vận đơn, ra đơn qua `fulfillment.shipment_events_v` rồi `shipments_v`) | Nhập, Giao hàng, link đơn | `back:<doc_id>` |
| Phiếu trả nhập kho (`return_receive`) | Nhập, Giao hàng, ghi chú "Trả từ đơn: …" | `ret:<id phiếu trả>` |
| Bù trừ kiểm kho (`stocktake`) | Phần thừa: Nhập; phần thiếu: Xuất; kiểu Bù trừ kiểm kho | `st:<id>:in`, `st:<id>:out` |
| Hàng thất lạc (`adjust`, bước `loss`; `doc_id` là id phiếu trả), phiếu điều chỉnh cũ | Theo dấu, kiểu Khác | `adj:<loại>:<id>:in`, `:out` |
| Xuất hàng lỗi (`damage`, bước `post`, phần trừ `on_hand`) | Xuất, Khác | `doc:<id>` |

Mọi nguồn chỉ lấy dòng sổ có `bucket = 'on_hand'`. Gửi hãng chưa sinh phiếu: trên Nhanh phiếu chỉ có khi đơn Thành công, và cột Tồn cũng chỉ giảm lúc đó. Hoàn về mà chưa từng Thành công thì không có phiếu. Bút toán ở ngăn khác (hàng lỗi, giữ hàng, flash sale) không phải phiếu. Phiếu nháp không hiện. Hàng hoàn của đơn cũ hiện là Nhập, Khác.

| Operation | Đường | Quyền |
|---|---|---|
| `listStockMoves` | `GET /api/v1/inventory/moves` | `inventory.documents.read` (PQ-2) |
| `getStockMove` | `GET /api/v1/inventory/moves/{key}` | `inventory.documents.detail` (PQ-2) ở kho của phiếu |

Tham số: `warehouseId`, `code` (khớp đúng mã phiếu hoặc mã đơn), `direction` (`in`, `out`), `source` (`delivery`, `supplier`, `stocktake`, `other`), `from`, `to` (mặc định 30 ngày gần nhất, dài nhất 366 ngày; có `code` thì tìm mọi ngày), `cursor`, `limit`.

```go
type MoveFilter struct { Scope StockScope; WarehouseID *uuid.UUID; Code, Direction, Source string; From, To time.Time; Cursor *MoveCursor; Limit int }
type Move struct { Key, Code, Direction, Source string; At time.Time; WarehouseID uuid.UUID; WarehouseName string; SKUs, Units int
	Total *int64; Note string; CreatedBy *uuid.UUID; CreatedByName, CustomerName, OrderCode string; DocumentID, StocktakeID *uuid.UUID; Version *int64; Editable bool } // Version: chỉ phiếu tay, để sửa, xóa
type MoveLineRow struct { VariantID, ProductID uuid.UUID; SKU, ProductName, Color, Size string; Quantity int; UnitPrice, Total *int64; ImageFileID *uuid.UUID } // handler đổi ra link ảnh
func StockMoves(ctx context.Context, tx pgx.Tx, f MoveFilter) (rows []Move, next *MoveCursor, total int, err error)
func StockMoveByKey(ctx context.Context, tx pgx.Tx, scope StockScope, key string) (Move, []MoveLineRow, error) // không có, không được xem → ErrMoveNotFound
```

Tiền: phiếu nhập, xuất tay lấy giá dòng (thiếu `catalog.cost.read` thì bỏ trống); phiếu Giao hàng lấy `net_amount` của dòng đơn, chia theo số cái thật rời kho; phiếu trả lấy `refund_amount`. Tên khách chỉ trả khi người gọi có `customer.read`; không trả SĐT, địa chỉ. `Editable`: phiếu nhập, xuất lập tay chưa xóa, không thuộc `legacy_returns`.

- [ ] **Bước 1: test thất bại.**
  - `TestStockMoves_Sources` (bảng, mỗi nguồn một ca): lên đơn → gửi hãng: chưa có phiếu; Thành công: một phiếu Xuất đủ số mã, số cái, đúng mã đơn; giao một phần: số cái đúng phần khách nhận; khách trả: thêm phiếu Nhập; kiểm kho thừa 2 thiếu 1: hai phiếu +2 và −1; hãng hoàn về: không thêm phiếu.
  - `TestStockMoves_MatchLedger`: tổng SL có dấu của mọi phiếu theo mã và kho bằng tổng `on_hand` trong sổ.
  - `TestStockMoves_Paging`: 120 phiếu trộn nguồn, nhiều phiếu cùng một thời điểm, `limit=50` → 3 trang, không lặp, không mất, `total=120`.
  - `TestStockMoves_Filters`; `TestStockMovesAPI_Scope`: người của kho 1 không thấy phiếu kho 2, mở thẳng `key` kho 2 → 404; thiếu quyền giá, thiếu `customer.read` thì hai trường tương ứng vắng.
  - `TestPlansHaveNoSeqScan` thêm câu mới; đo với 50.000 dòng sổ: một trang 30 ngày dưới 300 ms.
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR KHO-4. Từng lần nhập xuất của từng sản phẩm

**Tệp:** `internal/queries/stock_moves_dynsql.go` và test; `openapi/openapi.yaml`; `internal/httpapi/handlers_stock_moves.go` và test.

`listStockMoveLines`: `GET /api/v1/inventory/move-lines`, quyền `inventory.move_lines.read` (PQ-2). Tham số như `listStockMoves`, thêm `variantId`, `productId`. Mỗi dòng đủ trường của `MoveLine` (`san-pham-man-hinh.md`, việc 3); `id` = `<key>:<variantId>`, nên một mã xuất hiện hai lần trong một phiếu thì gộp một dòng. Dùng chung phần ghép nguồn với KHO-3, không chép câu SQL thứ hai.

```go
type MoveLineFilter struct { MoveFilter; VariantID, ProductID *uuid.UUID }
func StockMoveLines(ctx context.Context, tx pgx.Tx, f MoveLineFilter) (rows []MoveWithLine, next *MoveCursor, total int, err error)
type MoveWithLine struct { Move; Line MoveLineRow }
```

- [ ] **Bước 1: test thất bại.** `TestStockMoveLines_MatchMoves`: gom dòng theo `key` ra đúng số mã, số cái của `StockMoves`. `TestStockMoveLines_Product`: 200 lần của một mã, 4 trang, đúng thứ tự mới nhất trước. `TestStockMovesAPI_Scope` thêm đường này.
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR KHO-5. Sửa, xóa phiếu đã ghi sổ

**Tệp:** tạo `migrations/08xx_inventory_document_edit.sql`; tạo `internal/modules/inventory/document_edit.go`, `document_edit_test.go`; `errors.go`, `queries/inventory/documents.sql`; `internal/queries/stock_moves_dynsql.go`; `openapi/openapi.yaml`; `internal/httpapi/handlers_inventory.go`, `errors_inventory.go`, `errors_snapshot_test.go`; `docs/adr/0046-thu-tu-khoa.md`.

**Migration:**
- `stock_documents` thêm `revision int NOT NULL DEFAULT 0`, `deleted_at`, `deleted_by`; CHECK: đã xóa thì phải là `posted`; cấp quyền sửa `revision`, `deleted_at`, `deleted_by`, `note`, `party` (hai cột cuối trước nay chưa được sửa).
- Bảng `inventory.stock_document_revisions(tenant_id, document_id, revision, action CHECK ('edit','delete'), actor_id, created_at, before jsonb, after jsonb)`: chỉ thêm. Đây là log "ai sửa, sửa gì". ADR-46 nhóm 11: ngay sau `stock_document_lines`.
- Trigger `stock_document_lines_draft_only`: vẫn chặn đổi dòng phiếu đã ghi sổ, trừ khi biến của transaction `app.stock_document_edit` bằng đúng id phiếu đó.

| Operation | Đường | Quyền |
|---|---|---|
| `editPostedStockDocument` | `PUT /api/v1/inventory/documents/{id}/posted` thân `{version, party, note, lines[]}` | `inventory.documents.post` ở kho của phiếu |
| `deletePostedStockDocument` | `POST /api/v1/inventory/documents/{id}/delete` thân `{version}` | như trên |

```go
type DocumentEdit struct { Party, Note string; Lines []DocumentLine }
func (w Writer) EditPosted(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, in DocumentEdit, a Actor) (Document, error)
func (w Writer) DeletePosted(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64, a Actor) error
var ErrDocumentNotEditable = errors.New("phiếu này không sửa, xóa được") // 409 document_not_editable: nháp, đã xóa, loại khác nhập xuất, hàng hoàn đơn cũ
```

**Cách ghi:** chênh từng mã = tổng mới − tổng cũ; mã nào chênh 0 thì không ghi sổ. Bút toán bù dùng `doc_type`, `doc_id` của phiếu, bước `edit_<revision>` hoặc `delete`. Phần làm giảm tồn dùng `condAvailable`; thiếu thì `*InsufficientError`, cả phiếu không ghi. Phiếu nhập: gọi `recomputeCosts` cho mọi mã có trong phiếu cũ hoặc mới. Phiếu xuất cũng gọi, vì số tồn trước các lần nhập sau đó đổi theo. Không đổi kho, không đổi Nhập thành Xuất. Không ghi nội dung ghi chú vào audit.

Người thiếu `catalog.cost.read` sửa phiếu: màn không có giá để gửi lại. Dòng không gửi `unitCost` thì giữ giá cũ của mã đó; muốn bỏ giá phải gửi `unitCost: null`.

- [ ] **Bước 1: test thất bại.**
  - `TestEditDocument_LedgerMatchesBalance` (bảng): nhập 10 → 12, 10 → 7, thêm mã, bỏ mã, đổi giá không đổi SL; xuất 5 → 3, 5 → 8. Sau mỗi ca, phép đối chiếu sổ không báo lệch và tồn đúng số.
  - `TestEditDocument_WouldGoNegative`: nhập 10, đã bán 8, sửa còn 5 → `InsufficientError` đúng mã, thiếu 3; không dòng nào đổi. Xóa phiếu đó cũng bị chặn.
  - `TestEditDocument_RecomputesCost`: nhập 10@100.000, nhập 10@200.000 (150.000); sửa phiếu đầu thành 10@300.000 → 250.000; xóa phiếu hai → 300.000; xóa nốt → trống.
  - `TestEditExport_ShiftsLaterCost`: nhập 10@100.000, xuất 5, nhập 5@200.000 (150.000); xóa phiếu xuất → 133.333.
  - `TestAverageCost_ReplayEqualsIncremental`: thêm bước sửa, xóa ngẫu nhiên.
  - `TestEditDocument_Twice`: hai lần sửa có hai bước sổ khác nhau, hai dòng log đúng trước và sau.
  - `TestEditDocument_NotEditable` (bảng): phiếu nháp, phiếu đã xóa, phiếu hàng lỗi, hàng hoàn đơn cũ; phiếu Tồn đầu từ form sản phẩm thì **sửa được**.
  - `TestEditDocument_Concurrent`: hai người cùng version → một người được, người kia `ErrVersionConflict`; sửa song song với đơn giữ hàng: không deadlock, không âm.
  - `TestEditDocument_KeepsHiddenCost`; `TestStockMoves_HidesDeleted`; `TestDraftOnlyTrigger_StillBlocks` (đổi dòng thẳng bằng SQL vẫn bị chặn).
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR KHO-6. Nhiều phiếu kiểm kho cùng mở

**Tệp:** tạo `migrations/08xx_inventory_stocktakes_many_open.sql`; `queries/inventory/stocktakes.sql`; `internal/modules/inventory/{stocktake,opening,opening_count}.go` và test; `internal/httpapi/handlers_stocktake.go` và test; `openapi/openapi.yaml` (câu mô tả).

**Migration:** bỏ chỉ mục duy nhất `stocktakes_one_open`, thay bằng chỉ mục thường; giữ `stocktakes_one_opening`. `stocktake_lines` thêm `applied_before bigint NULL`, kèm `GRANT UPDATE (applied_before)`.

**Chống trừ hai lần:** lúc đếm, chụp thêm `applied_before` = tổng bù trừ của mọi phiếu kiểm đã ghi vào sổ cho mã đó ở kho đó, trong **cùng một câu đọc** với tồn. Lúc bù trừ: chênh = đếm − (tồn lúc đếm + tổng bù trừ hiện nay − `applied_before`). Cột trống (dòng đếm trước khi có migration) → tính như cũ. Phiếu **đang mở** hiện Lệch bằng đúng phép tính này. Phiếu **đã bù trừ** đọc Lệch từ sổ (`doc_type = 'stocktake'`, `doc_id` là phiếu), vì tổng bù trừ khi đó đã gồm chính nó. Danh sách phiếu (`ListStocktakes`: `units_delta`, `lines_diff`) theo cùng luật.

**Quét cộng 1 cho phiếu thường:** `incrementStocktakeLine` và nhập tệp đếm hiện chỉ nhận phiên mở sổ (`shareOpening` trả `ErrInvalidInput`). Mở cho phiếu thường, mỗi lần cộng thì chụp lại tồn và `applied_before`. Hai người quét cùng mã phải cộng đủ, không báo xung đột.

Phiên mở sổ (`opening`): vẫn không mở được khi kho đang có phiếu kiểm mở, và ngược lại; nay `StartStocktake` cũng khóa dòng kho `FOR NO KEY UPDATE` như `CreateOpening` rồi mới kiểm, vì không còn chỉ mục giữ hộ; bỏ nhánh bắt lỗi 23505 của chỉ mục cũ.

- [ ] **Bước 1: test thất bại.**
  - `TestStocktake_ManyOpenPerWarehouse` thay `TestStocktake_OneOpenPerWarehouse` (ghi `Bỏ test:`).
  - `TestStocktake_TwoOpenSameVariant`: tồn 10, hai phiếu cùng đếm 8; bù trừ cả hai → tồn 8. Phiếu hai đếm 7 → tồn 7. Giữa hai lần có đơn xuất 1 → vẫn đúng.
  - `TestStocktake_DiffAfterApply`: tồn 10, đếm 8, bù trừ → mở lại phiếu và danh sách vẫn Lệch −2, kể cả sau khi phiếu khác bù trừ.
  - `TestIncrementLine_RegularConcurrent`: hai người mỗi người quét 20 lần cùng mã → 40.
  - `TestStocktake_ConcurrentApplies`: hai phiếu cùng mã bù trừ song song → như chạy lần lượt.
  - `TestOpening_BlockedByOpenStocktake`, `TestStocktake_BlockedByOpening`, `TestOpening_RaceWithStart`.
- [ ] **Bước 2:** vet → sửa. Khóa số dư của mã **trước** khi đọc tổng bù trừ. `make gen` → `go build ./...` → reviewer ĐẠT → commit → pull request → CI xanh → báo điều phối đánh ✅.
