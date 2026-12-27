# Phân quyền, phần máy chủ (việc 7): plan kỹ thuật

> **Cho phiên code:** mỗi mục "PR" là một nhánh và một pull request. Làm lần lượt, bước nào xong đánh dấu `- [x]`.
> Đọc trước: `luat-chung-3-module.md`. Tiến độ ghi ở `tien-do-cac-module-con-lai.md`. Tên hàm lấy từ `main` ngày 25/12: trước khi code đọc lại, khác thì theo mã.

**Mục tiêu:** chủ shop tích ô nào thì máy chủ chặn đúng việc đó; mỗi người một nhóm; quyền riêng thay hẳn quyền nhóm; giới hạn xem đơn; che SĐT; đăng nhập bằng tên đăng nhập và mật khẩu.

**Cách làm:** tách khóa quyền trước, còn chạy trên 6 vai trò cũ để không ai mất quyền giữa chừng. Sau đó mới thay mô hình sang 14 nhóm, rồi làm API bảng tích, giới hạn xem, che SĐT, đăng nhập. **Công nghệ:** Go, pgx, sqlc, ogen, goose, `golang.org/x/crypto/argon2`. **Spec:** `docs/plan/phan-quyen.md` (việc 7 và mục Rà 24/12), `phan-quyen-bang-khop.md`, `docs/luong-nhanh/phan-quyen.md` mục 5, 7. **Làn:** B.

## Chỗ dễ sai, người soát xem kỹ

1. Đổi mô hình làm ai đó có thêm quyền mà không ai biết. `TestConvertAccess_NeverGains` (PQ-3).
2. Bỏ tích một ô nhưng API vẫn cho làm, vì API còn kiểm khóa cũ. `TestSplitKeys_RouteTable` (PQ-1, PQ-2).
3. Danh sách đơn đã lọc nhưng số đếm, chi tiết, lịch trình hoặc một lệnh ghi thì chưa. `TestOrderView_EveryOrderRoute` (PQ-5).
4. SĐT đã che được gửi ngược lên khi sửa đơn, đè mất số thật. `TestMaskedPhone_NotSaved` (PQ-6).
5. Người bị khóa vẫn dùng được phiên cũ. `TestLock_RevokesSessions` (PQ-8).

## Thứ tự và cổng chặn

| PR | Việc | Màn nào chờ | Cổng |
|---|---|---|---|
| PQ-1 | Tách khóa: Đơn hàng, Khách hàng, Báo cáo | Màn 8 | Không |
| PQ-2 | Tách khóa: Sản phẩm, Kho hàng, Cài đặt | Màn 8 | Không |
| PQ-3 | Mỗi người một nhóm, 14 nhóm mẫu | Màn 2 | PQ-1, PQ-2 |
| PQ-4 | API bảng tích, quyền riêng từng người | Màn 3, 4 | PQ-3 |
| PQ-5 | Giới hạn xem đơn | Màn 5 | PQ-3 |
| PQ-6 | Che SĐT | Màn 1 | PQ-3 |
| PQ-7 | Mật khẩu, phiên đăng nhập | Màn 6 | ADR được soát; làm song song PQ-4 đến PQ-6 được |
| PQ-8 | Tạo tài khoản, đổi mật khẩu, chuyển cách đăng nhập | Màn 2, 6 | PQ-3, PQ-7. Bật thật: cần OK deploy riêng của chủ shop |

PQ-1 và PQ-2 đụng cùng các tệp handler với PR còn lại của Đơn hàng, Kho hàng, Báo cáo. Điều phối không giao hai PR sửa cùng tệp trong một lúc.

## Khóa quyền mới (dùng cho PQ-1, PQ-2)

Khóa cũ giữ tên. Mỗi dòng của bảng tích có **một khóa chính** (ô tích đọc khóa này, không dòng nào trùng) và có thể có **khóa kèm** (tự có khi dòng được tích). "Kiểm trong handler" nghĩa là API dùng chung cho nhiều dòng: route giữ khóa kèm, handler kiểm khóa chính theo việc đang làm.

| Dòng của Nhanh | Khóa chính | Khóa kèm | API chuyển sang khóa chính |
|---|---|---|---|
| Danh sách đơn đặt hàng | `order.read` | `fulfillment.read` | giữ nguyên |
| Thêm đơn hàng | `order.create` | | giữ nguyên |
| Copy đơn hàng | `order.copy` **mới** | | `createOrder` khi thân có `copiedFromOrderId`: kiểm trong handler, cần cả `order.create` |
| Sửa đơn hàng | `order.update` | | `updateOrder` |
| Sửa ghi chú đơn hàng | `order.note` **mới** | | `addOrderNote` |
| Danh sách đơn hàng đã bị xóa | `order.deleted.read` **mới** | | `listDeletedOrders` |
| Xác nhận đơn hàng | `order.confirm` | | `confirmOrder` |
| Đổi trạng thái và ngày giao hàng | `order.cancel` | | `cancelOrder`; `setOrderPending` chuyển từ `order.confirm` sang |
| Hủy đơn hàng đã gửi HVC | `fulfillment.cancel` | | `cancelOrder`, `resolveOrderDuplicate` khi đơn đã gửi hãng: kiểm trong handler, đúng kho của đơn, cần cả khóa của route |
| Cho tự sửa chiết khấu | `order.discount` **mới** | | `createOrder`, `updateOrder`, `createReturn` (đơn thay thế) khi giảm tay khác 0 hoặc đổi: kiểm trong handler |
| Cho sửa giá khi tạo đơn | `order.price` **mới** | | như trên, khi `unitPrice` khác giá niêm yết (đơn mới, dòng mới) hoặc khác giá đang lưu (dòng đang có): handler đặt `KeepPrices`, module `order` so giá trong transaction |
| Danh sách hóa đơn trả hàng | `order.return.read` **mới** | | `listReturns`, `getReturn` |
| Danh sách khách hàng | `customer.read` | | giữ nguyên |
| Chi tiết khách hàng | `customer.detail` **mới** | `customer.read` | `getCustomer`, `getCustomerTimeline`, `listCustomerPurchases`, `getCustomerDeliveryStats` |
| Thêm khách hàng | `customer.create` **mới** | | `createCustomer` |
| Sửa thông tin khách hàng | `customer.write` | | các API sửa còn lại |
| Xóa khách hàng | `customer.delete` **mới** | | `deleteCustomer`, `restoreCustomer`, `listDeletedCustomers` |
| Báo cáo doanh thu | `report.revenue.read` **mới** | `report.sales.read` | `getSalesRevenue`, `getSalesOverview` và các API báo cáo bán hàng cũ |
| Trạng thái đơn hàng | `report.order_status.read` **mới** | `report.sales.read` | `getOrderStatusMatrix` |
| Theo nguồn | `report.source.read` **mới** | `report.sales.read` | `getOrderSourceFunnel`, phần nguồn: kiểm trong handler |
| Theo kênh bán | `report.channel.read` **mới** | `report.sales.read` | `getOrderSourceFunnel`, phần kênh: kiểm trong handler |
| Sản phẩm (Bán chạy) | `report.best_sellers.read` **mới** | `report.sales.read` | `listTopSellers`, `getSalesBestSellers` |
| Danh sách sản phẩm | `catalog.read` | | giữ nguyên |
| Chi tiết sản phẩm | `catalog.detail` **mới** | `catalog.read` | `getProduct`, `getProductClassification` |
| Thêm sản phẩm | `catalog.create` **mới** | | `createProduct` |
| Sửa sản phẩm | `catalog.update` **mới** | `catalog.manage` | `addVariant`, `updateVariant`, `reorderProductVariants`, `reorderProductImages`, `setProductImageColor`, `getOriginalImageURL`, `setProductClassification`, `createTag`; `updateProduct`: kiểm trong handler |
| Đổi trạng thái sản phẩm | `catalog.status` **mới** | `catalog.manage` | `updateProduct` khi trạng thái khác bản đang lưu, `createProduct` (khóa kèm `catalog.create`) khi trạng thái khác `draft`: kiểm trong handler |
| Xóa sản phẩm | `catalog.delete` **mới** | | `deleteProduct`, `restoreProduct`, `listDeletedProducts` |
| Upload ảnh sản phẩm | `catalog.image.upload` **mới** | `files.upload` | `attachProductImage` |
| Xóa ảnh sản phẩm | `catalog.image.delete` **mới** | | `deleteProductImage`, `restoreProductImage` |
| Xem giá nhập sản phẩm | `catalog.cost.read` | | đã có từ SP-2 |
| Danh sách thuộc tính | `catalog.attribute.manage` **mới** | | `createAttribute`, `updateAttribute`, `deleteAttribute` |
| Giá trị thuộc tính | `catalog.attribute_value.manage` **mới** | | `addAttributeValue`, `updateAttributeValue`, `deleteAttributeValue` |
| Quản lý danh mục sản phẩm | `catalog.category.manage` **mới** | | `createCategory`, `updateCategory`, `archiveCategory` |
| Sản phẩm tồn kho | `inventory.balance.read` **mới** | `inventory.read` | `listBalances`, `countBalances` |
| Danh sách phiếu XNK | `inventory.documents.read` **mới** | `inventory.read` | `listStockDocuments`, `listStockMoves` |
| Chi tiết hóa đơn XNK | `inventory.documents.detail` **mới** | `inventory.read` | `getStockDocument`, `getStockMove` |
| Thêm phiếu nhập NCC | `inventory.receipt.create` **mới** | `inventory.read`, `inventory.documents.create`, `inventory.documents.post` | theo loại phiếu: kiểm trong handler |
| Thêm phiếu trả NCC | `inventory.supplier_return.create` **mới** | như trên | theo loại phiếu: kiểm trong handler |
| Sửa hóa đơn XNK | `inventory.documents.update` **mới** | `inventory.read`, `inventory.documents.post` | `editPostedStockDocument`, phiếu không phải của nhà cung cấp: kiểm trong handler |
| Sửa nhập/xuất kho | `inventory.supplier_documents.update` **mới** | như trên | `editPostedStockDocument`, phiếu nhập, phiếu trả nhà cung cấp: kiểm trong handler; đổi đối tác giữa hai loại cần cả hai khóa sửa, đổi thành phiếu NCC cần thêm khóa thêm phiếu của loại đó |
| Sửa ghi chú hóa đơn / phiếu XNK | `inventory.documents.note` **mới** | như trên | `editPostedStockDocument` khi ghi chú đổi: kiểm trong handler, cùng khóa sửa phiếu |
| Xóa phiếu XNK | `inventory.documents.delete` **mới** | `inventory.read` | `deletePostedStockDocument` |
| Danh sách sản phẩm XNK | `inventory.move_lines.read` **mới** | `inventory.read` | `listStockMoveLines` |
| Sửa sản phẩm XNK | `inventory.move_lines.update` **mới** | `inventory.read`, `inventory.documents.post` | `editPostedStockDocument` khi đổi số lượng, giá, thêm dòng: kiểm trong handler, cùng khóa sửa phiếu |
| Xóa sản phẩm XNK | `inventory.move_lines.delete` **mới** | như trên | `editPostedStockDocument` khi bỏ dòng: kiểm trong handler, cùng khóa sửa phiếu |
| Danh sách phiếu kiểm kho | `inventory.stocktake.read` **mới** | `inventory.read` | `listStocktakes`, `getStocktake` |
| Quản lý nguồn đơn hàng | `order.source.manage` **mới** | | `createTrafficSource`, `updateTrafficSource` |
| Cài đặt chung | `shop.settings.manage` **mới** | | `getWarehousePickup`, `setWarehousePickup`, API thông tin shop (CD-1) |
| Cài đặt đơn hàng và vận chuyển | `fulfillment.settings.manage` | `order.settings.manage`, `fulfillment.carrier_accounts.read`, `fulfillment.carrier_accounts.manage` | giữ nguyên; API phí ship (CD-2) |
| Danh sách mẫu in | `print.templates.read` **mới** | | CD-3 |
| Cài đặt mẫu in | `print.templates.manage` **mới** | `print.templates.read` | CD-3 |
| Phân quyền xem dữ liệu | `identity.view_limits.manage` **mới** | | PQ-5 |
| Hiển thị SĐT khách hàng | `customer.phone.read` **mới** | | PQ-6, không gắn API |

- Khóa mới của Kho hàng là loại theo đích kho, các khóa còn lại loại `none`; `order.source.manage`, `shop.settings.manage`, `print.templates.manage`, `identity.view_limits.manage` loại toàn shop.
- `listAdminUnits` và `listTrafficSources` chỉ cần đăng nhập (`x-authenticated`): form đơn, Cài đặt chung và phí ship đều cần mà không nên đòi quyền xem khách hay đơn. Hiện chỉ `getMe` khai như vậy và chú thích ở `guard.go` ghi "chỉ dữ liệu của chính người gọi": sửa chú thích đó, nêu rõ thêm dữ liệu danh mục không nhạy cảm.
- Khóa cho phiếu NCC chỉ kiểm hai loại phiếu đó. Phiếu loại khác giữ luật đang có.

---

## PR PQ-1. Tách khóa: Đơn hàng, Khách hàng, Báo cáo

**Model:** Opus. **Tệp:** tạo `migrations/08xx_split_permissions_sales.sql`, `internal/httpapi/split_keys_test.go`; sửa `internal/modules/identity/{permissions,roles}.go`, `docs/quyen.md`, `openapi/openapi.yaml`, `internal/httpapi/handlers_order*.go`, `handlers_reports*.go`.

- Migration: vai trò nào đang có khóa nguồn thì nhận khóa mới, một câu `INSERT … SELECT … ON CONFLICT DO NOTHING` theo bảng cặp. Cặp nguồn: `order.create`→`order.copy`; `order.create`, `order.update`→`order.discount`, `order.price` (riêng `order.price` ở migration `0827`, vì `0824` đã commit); `order.update`→`order.note`; `order.read`→`order.return.read`, `order.deleted.read`; `customer.read`→`customer.detail`; `customer.write`→`customer.create`, `customer.delete`; `report.sales.read`→năm khóa báo cáo. `DefaultRoles` sửa khớp. `setOrderPending` đổi sang `order.cancel` thì vai trò tự định nghĩa chỉ có `order.confirm` mất việc đặt chờ; không tự cấp `order.cancel` cho họ, vì như vậy là thêm quyền hủy đơn. Hủy đơn đã gửi hãng cần thêm `fulfillment.cancel`: vai trò tự định nghĩa chỉ có `order.cancel` cũng không được tự cấp.
- Thêm `copiedFromOrderId` (tùy chọn) vào thân `createOrder`: đơn gốc phải tồn tại, không thì 422 `source_order_not_found`. Không ghi vào đơn, chỉ ghi audit.
- `createOrder`, `updateOrder` không có `order.discount` mà giảm tay khác bản đang lưu → 403 `forbidden`; gửi đúng giá trị cũ thì cho qua. Mã giảm giá không tính là giảm tay.
- Không có `order.price` mà `unitPrice` khác giá niêm yết (đơn mới, đơn sao chép, dòng mới, đổi biến thể) hoặc khác giá đang lưu (dòng đang có) → 403 `forbidden`; gửi đúng giá đang lưu thì cho qua dù giá niêm yết đã đổi. Đơn thay thế của phiếu đổi đi cùng chỗ kiểm; hợp đồng `createReturn` chưa có ô giá.
- API báo cáo nào chưa có trên `main` lúc làm thì ghi khóa đúng ngay ở PR tạo ra nó; phiên này sửa dòng "quyền" trong `bao-cao-may-chu.md`.

- [x] **Bước 1: test thất bại** (chạy đỏ trên máy: `TestSplitKeys_Guard`; test cần database đọc kết quả ở CI). `TestSplitKeys_RouteTable`: bảng (khóa, operationId) đúng như trên; mỗi dòng gọi API bằng người chỉ thiếu khóa đó → 403, có khóa đó → không 403. `TestSplitKeys_MigrationKeepsAccess`: vai trò cũ có `customer.write` gọi được `deleteCustomer` sau migration. `TestCreateOrder_CopyNeedsKey`. `TestUpdateOrder_DiscountUnchanged` (giảm tay 20.000đ, sửa ghi chú, không có `order.discount` → 200) và `TestUpdateOrder_DiscountChanged` → 403. `TestCancelOrder_ShippedNeedsCarrierKey`, `TestResolveDuplicate_ShippedNeedsCarrierKey`, `TestCreateReturn_ExchangeDiscountNeedsKey`. Giá bán: `TestCreateOrder_PriceNeedsKey`, `TestUpdateOrder_PriceUnchanged`, `TestUpdateOrder_PriceChanged`, `TestCreateReturn_ExchangePriceNeedsKey`, `TestCreateReturn_ExchangeKeepPrices`.
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT (`model: opus`) → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR PQ-2. Tách khóa: Sản phẩm, Kho hàng, Cài đặt

**Model:** Opus. **Tệp:** tạo `migrations/08xx_split_permissions_stock.sql`; sửa `permissions.go`, `roles.go`, `docs/quyen.md`, `openapi/openapi.yaml`, `internal/httpapi/{handlers_catalog*,handlers_inventory*}.go`, `split_keys_test.go`.

- Cặp nguồn (migration `0832`): `catalog.read`→`catalog.detail`; `catalog.manage`→chín khóa `catalog.*` còn lại; `inventory.read`→năm khóa xem kho; `inventory.documents.create`→hai khóa phiếu NCC; `inventory.documents.post`→hai khóa phiếu NCC và sáu khóa sửa, xóa phiếu đã ghi sổ (người chỉ ghi sổ vẫn phải ghi sổ được phiếu NCC); `order.settings.manage`→`order.source.manage`. `fulfillment.settings.manage`→`shop.settings.manage` đã có ở `0817`. `listDeletedProducts` đổi từ `catalog.read` sang `catalog.delete`: vai trò chỉ có `catalog.read` mất việc này, không tự cấp.
- `updateProduct`: đổi trạng thái → cần `catalog.status`; đổi trường khác → cần `catalog.update`; đổi cả hai → cần cả hai. Module `catalog` so với mẫu đang lưu dưới khóa dòng; gửi lại giá trị cũ không tính là đổi.
- `createProduct`: trạng thái bỏ trống hay `draft` chỉ cần `catalog.create`; khác → cần thêm `catalog.status`, thiếu → 403, không tạo gì.
- `createStockDocument`, `replaceStockDocumentLines`, `cancelStockDocument`, `postStockDocument`: đọc loại phiếu rồi kiểm khóa của loại đó, đúng kho của phiếu. Phiếu NCC: phiếu nhập, xuất có đối tác `supplier` hay có `supplierId` (phiếu cũ).
- `editPostedStockDocument`: module `inventory` so phần sửa với phiếu vừa khóa. Người không xem được giá mà thiếu `inventory.move_lines.update` thì gửi giá nào cũng là đổi (không dò được giá). Thay dòng của phiếu nháp là một phần của "Thêm phiếu", không cần khóa sửa dòng.
- Màn nào đang gọi `getProduct` hay `listBalances` cho người không có hai khóa này thì đổi sang API danh sách hoặc ẩn khối; ghi danh sách chỗ gọi vào mô tả pull request cho làn A.

- [ ] **Bước 1: test thất bại.** Thêm dòng vào `TestSplitKeys_RouteTable`. `TestUpdateProduct_StatusOnly` (chỉ `catalog.status`: đổi trạng thái 200, đổi tên 403). `TestStockDocument_KeyByKind` (chỉ có `inventory.receipt.create`: lập phiếu nhập 200, phiếu trả NCC 403, ghi sổ phiếu trả NCC 403). `TestStockDocument_KeyAtOtherWarehouse` → 403. Thêm: `TestSplitKeys_StockMigrationKeepsAccess`, `TestEditPosted_KeyByChange`, `TestStockReads_KeyAtOtherWarehouse`, `TestCreateProduct_StatusNeedsKey`, `TestEditPosted_ToSupplierNeedsCreateKey`; test thuần `TestEditDeny_CheckEdit`, `TestProductPatch_Forbidden`, `TestCreateProductAllowed`.
- [ ] **Bước 2:** như PQ-1.

## PR PQ-3. Mỗi người một nhóm, 14 nhóm mẫu

**Model:** Opus. **Tệp:** tạo ADR "Mô hình nhóm quyền" (số kế tiếp trong `docs/adr/`, hiện là 0050), `migrations/08xx_staff_access.sql`, `internal/modules/identity/{functions.go,functions.tsv,access_staff.go,convert.go}` và test; sửa `roles.go`, `users.go`, `staff.go`, `queries/identity/{roles,staff,users}.sql`, `internal/httpapi/handlers_identity.go`, `internal/testkit/staff.go`, ADR-46, `docs/quyen.md`, `docs/views.md`.

- [ ] **Bước 1: ADR, commit riêng đầu nhánh.** Nội dung phải có: bảng hướng chọn dưới đây; "chọn kho chỉ lọc dữ liệu, không làm mất quyền toàn shop"; "mọi quyền theo Page là mọi Page"; giữ luật không cấp quá quyền của mình.

| Hướng | Được | Mất |
|---|---|---|
| **Một dòng cho mỗi người (chọn)** | Database tự bảo đảm một người một nhóm; quyền riêng rỗng khác với không có quyền riêng | Phải viết lại các câu đọc quyền |
| Giữ `user_role_grants`, thêm bảng quyền riêng | Ít sửa hơn | Một người vẫn có thể có hai nhóm; hai nơi quyết định quyền |

```sql
CREATE TABLE identity.staff_access (
  tenant_id uuid NOT NULL, user_id uuid NOT NULL,
  role_id uuid NULL,                 -- NULL: chưa xếp nhóm
  warehouse_ids uuid[] NULL,         -- NULL: toàn shop; không nhận mảng rỗng
  own_permissions text[] NULL,       -- NULL: theo nhóm; '{}': không quyền nào
  version bigint NOT NULL DEFAULT 1, updated_by uuid, updated_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, user_id));
```

```go
type FunctionState string // "ready", "waiting", "locked"
type FunctionRow struct { ID, ParentID, Name string; Level int; State FunctionState; Key Permission; With []Permission; DefaultFor []string }
func Functions() []FunctionRow                                     // đọc functions.tsv nhúng trong tệp chạy
func PermissionsOf(ticked []string) []Permission                   // hợp khóa chính và khóa kèm, thêm "realtime.subscribe"
func TickedRows(perms []Permission) []string                       // dòng ready có khóa chính trong perms
type AccessInput struct { RoleKey string; WarehouseIDs []uuid.UUID } // nil: toàn shop
func SetAccess(ctx context.Context, tx pgx.Tx, actor AuthUser, userID uuid.UUID, version int64, in AccessInput) (StaffRow, error)
func (u AuthUser) InWarehouse(id uuid.UUID) bool
```

- `functions.tsv` sinh một lần từ `docs/luong-nhanh/phan-quyen.md` mục 7 (438 dòng × 14 nhóm) và `phan-quyen-bang-khop.md`, cộng các dòng CRM thêm ở cuối bảng khớp và bảng "Quyền của Hộp chat và CTV" trong `phan-quyen.md`. `ID` là chữ thường không dấu theo đường dẫn module/nhóm/chức năng, không đổi về sau.
- Khóa 14 nhóm, đúng thứ tự cột: `data_entry`, `controller`, `reconciler`, `accounting`, `store_manager`, `cashier`, `cs_lead`, `cs`, `purchaser`, `sales`, `stock_keeper`, `stock_staff`, `director`, `vendor`. Nhóm không có cột: `shipper`. Không dùng lại khóa của 6 vai trò cũ.
- `State`: khóa chính chưa có trong `Permissions` → `waiting`; bảng khớp ghi Khóa → `locked`. Riêng "Xem toàn bộ khách hàng" → `locked`, vì công tắc nó miễn trừ đang khóa.
- Mọi khóa trong `Permissions` phải thuộc ít nhất một dòng, hoặc nằm trong danh sách `ownerOnly` có ghi lý do. Danh sách `ownerOnly` ban đầu: `platform.*`, `audit.read`, `identity.service_keys.manage`, `reporting.launch.*`, `fulfillment.auto_dispatch.*`, `content.*`, `channel.golive`, `catalog.launch.publish`, `order.web_intake.manage`, `order.fallback.import`. Khóa còn lại gắn làm khóa kèm của dòng gần nghĩa nhất và liệt kê trong ADR.
- Quyền có hiệu lực: tài khoản chủ → mọi khóa; `own_permissions` khác NULL → đúng danh sách đó; còn lại → quyền của nhóm. Một view `identity.staff_permissions_v (user_id, permission)` (`security_invoker`) là chỗ duy nhất tính; `userGrants`, `StaffHas`, `StaffWithPermissionAt`, số người giữ nhóm và luật "chủ còn hoạt động cuối cùng" đều đọc nó.
- Phạm vi: khóa theo đích kho → theo `warehouse_ids`; mọi khóa khác → `all`. Tạo đơn vẫn chặn kho ngoài danh sách: `handlers_order.go` và phiếu đổi hàng đổi từ `GrantedAt` sang thêm `InWarehouse`.
- Không cấp quá quyền mình: người bị giới hạn kho không gán được toàn shop hay kho ngoài danh sách của mình.
- Đổi nhóm → `own_permissions` về NULL. Đổi kho mà giữ nhóm thì quyền riêng còn nguyên. Không tự sửa mình, không sửa tài khoản chủ; `owner` không gán được từ màn.
- **Chuyển người cũ** (`convert.go`, chạy sau migrate, chạy lại không đổi gì): người giữ `owner` toàn shop → nhóm `owner`. Người khác → `role_id` NULL, `own_permissions` là đúng các quyền đang có hiệu lực. Các gán khác phạm vi nhau → `own_permissions` rỗng, đếm vào log bằng mã người dùng để chủ shop xếp lại. Không tự đoán nhóm thay chủ shop.
- 6 vai trò cũ trừ `owner`, và mọi `custom_*`: chuyển `archived`. `createRole`, `archiveRole` ghi `deprecated` trong hợp đồng, trả 422 `roles_fixed`. `replaceStaffGrants` thay bằng `setStaffAccess` (`PUT /api/v1/identity/staff/{id}/access`).
- Nhóm "Nhân viên vận chuyển" có trong `listRoles`, cờ `hasColumn: false`, chỉ có `realtime.subscribe`.
- Khóa ADR-46 nhóm 2: `staff_access` đứng ngay sau `user_role_grants`.

- [ ] **Bước 2: test thất bại.** `TestFunctions_CountsMatchNhanh`: 438 dòng Nhanh; tổng ô mặc định Giám đốc 175, Thủ kho 103. `TestFunctions_KeysUnique`, `TestPermissions_AllReachable`. `TestConvertAccess_NeverGains`: với mỗi kiểu gán cũ (một vai trò, hai vai trò cùng phạm vi, hai vai trò khác kho, `custom_*`), quyền sau không có khóa nào ngoài quyền trước. `TestAccess_WarehouseKeepsShopRights`: Thủ kho gán kho A, nhóm được tích "Quản lý nguồn đơn hàng" → sửa được nguồn đơn; đọc tồn kho B → 403. `TestCreateOrder_OtherWarehouse` → 403. `TestSetAccess_ClearsOwn`, `TestSetAccess_CannotWidenWarehouse`, `TestSetAccess_OwnerLocked`. `TestStaffAccess_OtherTenant`.
- [ ] **Bước 3:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT (`model: opus`) → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR PQ-4. API bảng tích, quyền riêng từng người

**Model:** Opus. **Tệp:** tạo `internal/modules/identity/matrix.go` và test, `internal/httpapi/handlers_permission_matrix.go` và test; sửa `queries/identity/{roles,staff}.sql`, `openapi/openapi.yaml`.

```go
func SetRoleFunction(ctx context.Context, tx pgx.Tx, actor AuthUser, roleKey string, version int64, rowID string, on bool) (RoleRow, error)
func ResetRoles(ctx context.Context, tx pgx.Tx, actor AuthUser) error
func SetOwnPermissions(ctx context.Context, tx pgx.Tx, actor AuthUser, userID uuid.UUID, version int64, ticked []string) (StaffRow, error)
func ClearOwnPermissions(ctx context.Context, tx pgx.Tx, actor AuthUser, userID uuid.UUID, version int64) (StaffRow, error)
```

- API, đều quyền `identity.roles.manage`:
  - `getPermissionMatrix`: `GET /api/v1/identity/permission-matrix` → `rows[]` (id, parentId, level, name, state) và `roles[]` (key, name, version, ticked[]).
  - `setRoleFunction`: `PUT /api/v1/identity/roles/{key}/functions/{rowId}`, thân `{on, version}`.
  - `resetPermissionMatrix`: `POST /api/v1/identity/permission-matrix/reset`.
  - `getStaffPermissions`, `setStaffPermissions`, `clearStaffPermissions`: `GET`, `PUT`, `DELETE /api/v1/identity/staff/{id}/permissions` → `own` (null hoặc ticked[]), `role` ticked[], `version`.
- Bật, tắt một dòng: lấy các dòng đang tích, thêm hoặc bớt dòng đó, tính lại toàn bộ quyền bằng `PermissionsOf`. Nhờ vậy khóa kèm chỉ mất khi không còn dòng nào cần.
- Dòng `waiting`, `locked` → 422 `function_locked`. Lệch version → 409 kèm bản mới của nhóm. Người gọi thiếu quyền của dòng định bật → 403 `grant_exceeds_actor` (mã sẵn có của `ErrGrantExceedsActor`).
- Nhóm đã sửa tay (`customized`) không tự nhận ô mặc định của dòng mới về sau. Khởi tạo mặc định đưa 14 nhóm về `DefaultFor`, bỏ cờ này, không đụng quyền riêng từng người.
- Audit: ai, nhóm hoặc người nào, dòng nào bật hay tắt.

- [ ] **Bước 1: test thất bại.** `TestSetRoleFunction_KeepsSharedKey`: tích Sửa sản phẩm và Đổi trạng thái, bỏ Sửa → `catalog.manage` còn; bỏ nốt → mất. `TestSetRoleFunction_Conflict`. `TestOwnPermissions_ReplaceRole`: Thủ kho chỉ tích "In nhãn đơn hàng" → `listOrders` 403. `TestOwnPermissions_Empty`: danh sách rỗng → không quyền nào, khác với xóa quyền riêng. `TestClearOwn_BackToRole`. `TestReset_KeepsOwn`. `TestOwnPermissions_SelfAndOwner` → 403.
- [ ] **Bước 2:** như PQ-1.

## PR PQ-5. Giới hạn xem đơn

**Model:** Opus. **Tệp:** tạo `internal/modules/identity/viewlimits.go`, `internal/httpapi/order_view.go`, `handlers_view_limits.go` và test; sửa `internal/queries/{orders_dynsql,order_counts_dynsql}.go`, mọi handler có mã đơn, `handlers_counts.go`, `openapi/openapi.yaml`.

```go
type RoleDays struct { On bool; Days int }
type ViewLimits struct { OwnOrders bool; OwnOrdersDays int; ByRole map[string]RoleDays; SalesAssignedOnly bool; OpenOtherOrders bool }
type OrderView struct { CreatedBy, CareBy *uuid.UUID; Since *time.Time; Warehouses []uuid.UUID; OpenOthers bool } // rỗng: thấy hết
func OrderViewOf(u AuthUser, l ViewLimits, now time.Time) OrderView
// internal/queries: OrderFilter thêm View OrderView; OrderInView(ctx, tx, sellerID, orderID uuid.UUID, v OrderView) (bool, error)
```

- Lưu ở `platform.settings`, khóa `identity.view_limits`. API `getViewLimits`, `putViewLimits`: `GET`, `PUT /api/v1/identity/view-limits`, quyền `identity.view_limits.manage`; số ngày 1 đến 3.650, sai → 422.
- "Chỉ thấy đơn do mình tạo": bật công tắc chính thì áp cho mọi nhóm; bật riêng một nhóm thì chỉ nhóm đó, không cần công tắc chính. Tài khoản chủ không bao giờ bị giới hạn. Nhóm Giám đốc: vẫn theo người tạo khi công tắc chính bật, nhưng không bị giới hạn ngày.
- Số ngày: chỉ thấy đơn **của mình** tạo trong n ngày gần nhất, tính cả hôm nay, giờ Việt Nam; trống là không giới hạn ngày. Đây là cách hiểu câu mô tả của Nhanh, chưa thử được trên Nhanh.
- Nhóm bật mà để trống ô số ngày thì lấy số ở ô "Mặc định ngày xem (trừ giám đốc)"; cả hai trống mới là không giới hạn ngày (điều phối chốt 25/12, chủ shop xem lại khi chốt giao diện).
- Chi tiết đơn trả thêm `readOnly`: đúng khi đơn ngoài phạm vi nhưng xem được nhờ công tắc "Chi tiết đơn hàng"; màn dựa vào đó để ẩn nút ghi, máy chủ vẫn trả 403 cho lệnh ghi.
- "Nhân viên bán hàng chỉ thấy đơn gắn cho mình": chỉ nhóm `sales`, lọc `care_by`. Cùng bật với công tắc trên thì phải thỏa cả hai.
- Đơn `created_by` trống: người bị giới hạn không thấy.
- Kho: người có `warehouse_ids` chỉ thấy đơn của các kho đó. Công tắc "Chi tiết đơn hàng" không nới giới hạn kho.
- Đơn trả hàng (đơn riêng trỏ về đơn gốc, ADR-52): người tạo, người phụ trách và số ngày thỏa khi chính đơn trả **hoặc** đơn gốc thỏa; kho luôn là kho của chính đơn trả. Thấy đơn trả không mở được đơn gốc: đơn gốc xét riêng, đơn trả chỉ kèm mã đơn gốc (điều phối chốt tạm 27/12).
- Sổ kho (nhập xuất kho) luôn đủ dòng và đủ số lượng để đối chiếu tồn: phiếu của đơn ngoài phạm vi vẫn hiện giờ, kho, loại, sản phẩm, số lượng; để trống mã đơn, mã phiếu trả, khách và tiền theo giá bán của đơn; tìm theo mã đơn, mã phiếu trả ngoài phạm vi không ra kết quả (điều phối chốt 27/12).
- Mọi danh sách, tệp xuất có mã đơn (đối soát, hoàn tiền, hoa hồng CTV, mã giảm giá, cuộc gọi, comment live) đều lọc dòng, hoặc để trống mã đơn ở dòng phải giữ cho khớp tổng. Comment live đã chốt vẫn hiện là đã chốt.
- Phần máy chủ quyết định thì xét đủ mọi đơn, chỉ phần trả ra mới lọc (27/12): khách đã có nháp trong phiên live do người khác chốt vẫn bị chặn 409 `open_draft_exists`, không kèm nháp đó; kiểm đơn trùng trả thêm `hiddenCount` là số đơn trùng ngoài phạm vi; mẫu tin có `{ma_don}` mà đơn mới nhất của khách ngoài phạm vi thì báo thiếu giá trị, không lấy đơn cũ hơn.
- Áp cho: danh sách, mọi số đếm (`OrderList`, `OrderCounts`, `OrderLabelCounts`, `getTodo`), đơn đã xóa, đơn trùng, danh sách phiếu trả, lịch sử mua của khách, và mọi API nhận mã đơn (đọc lẫn ghi). Ngoài phạm vi → 403 `forbidden`; `OpenOthers` bật thì đọc được chi tiết, lệnh ghi vẫn 403.
- Không áp cho Báo cáo, Tổng quan (đã thử trên Nhanh: vẫn là số cả shop). Không áp cho việc nền, đơn website, hãng.

- [ ] **Bước 1: test thất bại.** `TestOrderViewOf` (bảng ca: chủ, Giám đốc, Thủ kho, bán hàng × 3 công tắc × số ngày). `TestOrderView_ListAndCounts`: 5 đơn của mình, 7 đơn người khác, 2 đơn website → danh sách 5, tổng các tab 5. `TestOrderView_EveryOrderRoute`: duyệt mọi route có `{id}` là đơn trong hợp đồng, gọi với đơn ngoài phạm vi → 403; route mới quên kiểm thì test đỏ. `TestOrderView_OpenOthers` (GET 200, PATCH 403). `TestOrderView_Days` (n = 1, đơn hôm qua 23:59 giờ Việt Nam không thấy).
- [ ] **Bước 2:** như PQ-1. Báo cáo kèm `EXPLAIN` danh sách đơn lúc có giới hạn; chậm thì thêm index `(tenant_id, created_by, created_at)`.

## PR PQ-6. Che SĐT

**Model:** Opus. **Tệp:** tạo `internal/httpapi/phone_mask.go` và test, `migrations/08xx_phone_permission.sql`; sửa các handler trả SĐT khách, `permissions.go`, `openapi/openapi.yaml`.

```go
func maskPhone(u identity.AuthUser, p logging.Phone) string // có customer.phone.read → nguyên số; không → "******" + 4 số cuối; dưới 8 số → "******"
```

- Che ở: đơn, đơn trùng, phiếu trả, khách, địa chỉ khách, sinh nhật, gọi lại, yêu cầu đổi địa chỉ, dữ liệu realtime. Không che SĐT của nhà cung cấp, kho, cộng tác viên, shop.
- Tệp xuất và nội dung tin nhắn: người thiếu quyền thì cột SĐT của tệp cũng che; nội dung khách tự gõ trong tin nhắn không che, ghi rõ trong mô tả pull request.
- Tìm theo SĐT vẫn dùng được khi gõ đủ số; tìm theo 4 số cuối vẫn như cũ.
- **In phiếu:** không có ngoại lệ (chủ shop chốt 25/12). Dữ liệu in lấy từ API đơn, nên người không có `customer.phone.read` in ra phiếu có SĐT che. Không thêm API trả số riêng cho việc in.
- Lệnh ghi nhận SĐT có dấu `*` → 422 `phone_masked`; màn chỉ gửi SĐT khi người dùng gõ lại.
- **Không gửi `phone` là giữ số cũ** (điều phối chốt 25/12, màn đã làm theo): `shipAddress.phone` thành tùy chọn ở `updateOrder` và ở API sửa địa chỉ, SĐT khách.
- **Lên đơn khi SĐT bị che:** `createOrder` không có `phone` thì máy chủ tự lấy, theo thứ tự: `copiedFromOrderId` (chưa đổi khách) → SĐT người nhận của đơn gốc; `phoneFromOrderId` (trường mới) → SĐT người nhận của đơn đó; còn lại → địa chỉ mặc định, địa chỉ mới nhất, SĐT khách. Đơn dẫn tới phải của đúng `customerId` và người gọi được xem, không thì 422 `source_order_not_found`. Không tìm ra số nào → 422 như thiếu SĐT. Trả lời vẫn che số. Test: `TestCreateOrder_PhoneFromOrder` (người nhận khác khách), `TestCreateOrder_PhoneFromOrderOtherCustomer`.
- Migration: người đang có quyền riêng (do PQ-3 chuyển sang) nhận thêm `customer.phone.read`, để không ai tự nhiên mất số. 14 nhóm: không nhóm nào có sẵn, đúng như Nhanh.

- [ ] **Bước 1: test thất bại.** `TestPhoneMask_EveryReadRoute`: gieo một SĐT duy nhất vào đơn, khách, địa chỉ, phiếu trả; gọi mọi route GET của nhân viên bằng người thiếu quyền → thân trả lời không chứa SĐT đó; danh sách loại trừ phải ghi lý do. `TestMaskedPhone_NotSaved`. `TestPhoneMask_PrintData` (chỉ có `fulfillment.print` → dữ liệu in chỉ có 4 số cuối; thêm `customer.phone.read` → đủ số).
- [ ] **Bước 2:** như PQ-1.

## PR PQ-7. Mật khẩu, phiên đăng nhập

**Model:** Opus. **Tệp:** tạo ADR "Đăng nhập bằng tên đăng nhập và mật khẩu" (số kế tiếp, thay ADR-35), `migrations/08xx_login.sql`, `internal/modules/identity/{password,login,sessions}.go` và test, `internal/httpapi/{handlers_login,session_auth}.go` và test; sửa `internal/httpapi/{auth,origin,ratelimit}.go`, `internal/platform/config`, `docs/phu-thuoc.md`, ADR-46.

- [ ] **Bước 1: ADR, commit riêng đầu nhánh.** Lấy lại thiết kế đã soát ở `docs/threat-model-m7.md` mục B2 đến B4; bỏ tên miền riêng, cửa sổ 24 giờ, TOTP, mã khôi phục. Phải ghi rủi ro đang nhận: chỉ có một lớp, ai lấy được mật khẩu là vào được; giảm bằng khóa tạm, giới hạn tần suất, cảnh báo, và làm 2 lớp ở đợt sau. Sửa threat model cho khớp.

| Điểm | Chọn | Vì sao |
|---|---|---|
| Băm | argon2id `m=19 MiB, t=2, p=1`, muối 16 byte; tối đa 4 lần băm cùng lúc | Đã soát ở threat model, ADR-44 đã chọn thư viện |
| Mật khẩu | 12 đến 128 ký tự, chặn loại dễ đoán bằng luật trong mã (sửa 27/12/2026, ADR-53), không chứa tên đăng nhập | Không còn lớp Cloudflare đứng trước |
| Khóa tạm | 5 lần sai trong 15 phút → khóa 15 phút; mỗi IP 20 lần sai trong 10 phút → 429 | Như threat model |
| Phiên | Cookie `__Host-crm_session`, `HttpOnly; Secure; SameSite=Strict`; database chỉ giữ `sha256` | Mã chạy trên trang không đọc được |
| Hạn phiên | Không dùng 12 giờ thì hết; tối đa 7 ngày; tối đa 5 phiên mỗi người | Đủ một ca làm, không phải đăng nhập lại giữa ca |
| Chống gửi lệnh thay | `SameSite=Strict` và lệnh ghi chỉ nhận `Origin` của CRM, thiếu thì 403 | `auth.go` trước đây cố ý không đọc cookie vì lý do này |

```go
func HashPassword(ctx context.Context, username, password string) (string, error)          // ErrPasswordPolicy
func Login(ctx context.Context, d *db.DB, in LoginInput, now time.Time) (Session, error)   // chỉ một lỗi ra ngoài: ErrLoginFailed
func LoadSession(ctx context.Context, d *db.DB, token string, now time.Time) (AuthUser, error)
func RevokeSessions(ctx context.Context, tx pgx.Tx, userID uuid.UUID, except *uuid.UUID, reason string) error
```

- Bảng `identity.user_credentials` (hash, failed_count, first_failed_at, locked_until, must_change), `identity.user_devices` (máy quen, ADR-53 quyết định 5), `identity.user_sessions`, `identity.login_attempts` (chỉ ghi thêm). `identity.users` thêm `username citext`; `email` cho phép NULL.
- Tên đăng nhập: 3 đến 50 ký tự `a-z 0-9 . _ -`, không phân biệt hoa thường, không trùng trong cả hệ thống, vì lúc đăng nhập chưa biết shop nào. Tìm shop qua `tenancy` với loại định tuyến mới `staff_username`.
- API: `login` (`POST /api/v1/auth/login`, công khai, `x-idempotency: exempt`), `logout`, `listMySessions`, `revokeMySession`. Mọi kiểu sai (sai mật khẩu, tên lạ, đang khóa) trả cùng mã 401 `login_failed`, cùng thời gian: tên lạ vẫn băm một lần.
- Cấu hình `STAFF_AUTH=access|password`, mặc định `access`. Chế độ nào thì chỉ nhận đúng loại đó; không nhận cả hai.
- **Màn hình đã dựng theo hợp đồng này (Màn 6), giữ đúng tên:** chưa có phiên hoặc hết phiên thì mọi route trả 401 `login_required`, và lúc đó máy chủ chưa làm gì (màn sẽ gửi lại đúng lệnh cũ, cùng khóa chống trùng). `getMe` có `authMode: "password"` ở chế độ mật khẩu; chế độ `access` không trả hai dấu này nên màn chạy như cũ. `login` đúng trả 204 kèm cookie, quá nhiều lần trả 429; `POST /api/v1/auth/logout`. Trả lời API có dữ liệu khách kèm `Cache-Control: no-store`.
- Không ghi tên đăng nhập, mật khẩu, mã phiên vào log. Phiên đang mở (realtime) kiểm lại mỗi 10 giây.
- Việc nền dọn phiên hết hạn quá 30 ngày.

- [ ] **Bước 2: test thất bại.** `TestPassword_Policy` (11, 12, 128, 129 ký tự; mật khẩu phổ biến; chứa tên). `TestLogin_LockAfterFive` (lần 6 đúng vẫn 401; sau 16 phút 200; 20 lần sai cùng lúc đếm đủ). `TestLogin_SameAnswer` (tên lạ, sai mật khẩu, bị khóa: cùng thân, đều băm một lần). `TestLogin_IPLimit`. `TestSession_Idle` (12 giờ 1 phút → 401) và `TestSession_Max` (7 ngày 1 phút → 401). `TestSession_OriginRequired` (thiếu `Origin`, `Origin` lạ → 403). `TestSession_TokenHashed`. `TestAuthMode_OnlyOne` (chế độ `password` gửi thẻ Access → 401 và ngược lại). `TestLogs_NoCredentials`.
- [ ] **Bước 3:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT (`model: opus`) → chạy skill `security-review` trên nhánh → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR PQ-8. Tạo tài khoản, đổi mật khẩu, chuyển cách đăng nhập

**Model:** Opus. **Tệp:** sửa `internal/modules/identity/staff.go`, `internal/httpapi/{handlers_identity,handlers_me}.go`, `openapi/openapi.yaml`; tạo `cmd/crm/identity_password.go` và test; `docs/RUNBOOK.md`.

- `createStaff` nhận `username, password, displayName, roleKey, warehouseIds` trong một transaction; thiếu nhóm → 422. Thân cũ theo email còn nhận tới khi bỏ chế độ `access`. `checkStaffUsername` thay `checkStaffEmail`. Trùng tên → 409 `username_taken`.
- `resetStaffPassword` (`PUT /api/v1/identity/staff/{id}/password`, quyền `identity.users.manage`): đặt mật khẩu mới, đóng mọi phiên và xóa mọi máy quen của người đó. Không đặt được cho tài khoản chủ và người có quyền cao hơn mình.
- `updateMyAccount` (tên đầy đủ, email, SĐT), `changeMyPassword` (cần mật khẩu cũ; đóng các phiên khác, xóa các máy quen khác, giữ phiên và máy đang dùng).
- Đường dẫn màn đang gọi: `GET`, `PUT /api/v1/me/account` (`username` chỉ đọc, `displayName`, `email`, `phone`); `PUT /api/v1/me/password` thân `{current, next}`, lỗi 422 `wrong_password` hoặc `password_policy`, không dùng 401. Đoán mật khẩu cũ ở `changeMyPassword` cũng tính vào giới hạn sai.
- `lockStaff` đóng mọi phiên, xóa mọi máy quen trong cùng transaction. Mọi chỗ đổi mật khẩu, khóa tài khoản khóa dòng `users` trước (ADR-46).
- `must_change`: không dùng ở đợt này (điều phối chốt 27/12/2026, vì màn chủ shop đã duyệt không có bước bắt đổi mật khẩu). Cột giữ nguyên, mặc định `false`, không mã nào đọc.
- `getMe` thêm `username, displayName, roleKey, roleName, hasOwnPermissions, warehouseIds, isOwner`.
- Lệnh `crm identity set-password --username …`: đọc mật khẩu từ bàn phím, không qua tham số; dùng đặt mật khẩu đầu tiên cho tài khoản chủ và khi quên.
- `docs/RUNBOOK.md`: thứ tự chuyển (sửa 27/12/2026 theo ADR-53: ở chế độ `access` thì `login` là 404 nên không đăng nhập thử trước khi đổi được):
  1. Đặt `SESSION_KEYS`; đặt mật khẩu cho chủ và mọi nhân viên bằng lệnh trên máy chủ.
  2. Chặn `/api/v1/web/*` ở `crm.`; `web-api.` chỉ cho đi `/api/v1/web/*`. Thử từ ngoài bằng `curl` có `Origin` đúng, từ máy lạ và máy website.
  3. Đo tải băm trên máy chủ: 4 lần băm liên tục, ghi bộ nhớ của `api`, thời gian các route khác, p99 một lần đăng nhập sai (phải dưới 500 ms). Không đạt thì dừng.
  4. Đổi `STAFF_AUTH=password`, Access vẫn đứng trước. Chủ shop đăng nhập thử thật.
  5. Gỡ Access khỏi `crm.`, chỉ `crm.`.

  Đường lui: dựng lại Access ở `crm.` trước, rồi đổi lại `access`. Chạy thử cả hai chiều trên bản dev, trích kết quả. **Không đổi trên máy chủ khi chủ shop chưa OK deploy.**

- [ ] **Bước 1: test thất bại.** `TestCreateStaff_LoginWorks`, `TestCreateStaff_UsernameTaken` (khác hoa thường), `TestCreateStaff_Atomic` (nhóm sai → không có người dùng nào được tạo), `TestLock_RevokesSessions`, `TestResetPassword_HigherRole` → 403, `TestChangePassword_KeepsCurrent`, `TestIdentitySetPassword_NotInArgs`.
- [ ] **Bước 2:** như PQ-7 bước 3.
