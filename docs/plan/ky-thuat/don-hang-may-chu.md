# Đơn hàng, phần máy chủ (việc 9): plan kỹ thuật

> **Cho phiên code:** mỗi mục "PR" dưới đây là một nhánh và một pull request. Làm lần lượt, bước nào xong đánh dấu `- [x]`.
> Dùng superpowers:executing-plans hoặc superpowers:subagent-driven-development.

**Mục tiêu:** máy chủ có đủ API để màn Đơn hàng bỏ được `console/src/screens/don/pendingApi.ts`.

**Cách làm:** mỗi PR đi đủ đường của repo: `openapi/openapi.yaml` → `make gen` → handler trong `internal/httpapi/` → hàm ở `internal/modules/order/` → `queries/ord/*.sql` hoặc `internal/queries/*_dynsql.go` → migration mới đánh số sau `0800_affiliate.sql`. Test viết trước.

**Công nghệ:** Go, pgx v5, sqlc, ogen, goose, PostgreSQL 18. Không thêm thư viện.

**Spec:** `docs/plan/don-hang.md` mục "Việc 9" và "Rà 24/12"; tên trường mà màn chờ: `docs/plan/ky-thuat/don-hang-man-hinh.md`, đoạn "Các kiểu và hàm thêm vào `pendingApi.ts`".

**Làn:** B (máy chủ). Không sửa `console/` ngoài `console/src/api/**` do `make gen` sinh.

## Luật chung của mọi PR

- Mọi PR ở đây chạm vùng rủi ro (`internal/modules/order`, `inventory`, `identity`, `migrations/`, `queries/`, `openapi/`): stage đúng tệp → agent `reviewer` kết luận ĐẠT → commit. Không tự ghi tệp dấu review. Stage thêm sau khi review thì review lại.
- Máy Mac chỉ chạy được `go build ./...`, `go vet <gói>`, `make gen`, và test thuần. Test cần database chạy trên GitHub khi mở pull request. "Chạy test thấy đỏ" ở đây nghĩa là: test biên dịch được (`go vet`) và kết quả đỏ, xanh đọc ở CI của pull request.
- Push và mở pull request: chỉ phiên điều phối làm, sau khi chủ shop OK riêng.
- Không sửa tay mã sinh. Không sửa migration đã commit. DROP, RENAME cần dòng `-- contract: …` ngay trên.
- Module không import `net/http`, `internal/httpapi`. Lỗi mới: sentinel ở `internal/modules/order/errors.go` → dòng trong `orderError` (`internal/httpapi/errors_order.go`) → enum `x-error-codes` của `openapi.yaml` → **cả hai** bảng trong `internal/httpapi/errors_snapshot_test.go` → hàm refusal của handler (ví dụ `isOrderRefusal`).
- Giữ thứ tự khóa ADR-46 (`docs/adr/0046-thu-tu-khoa.md`: đơn 7, vận đơn 8, mã giảm giá 10, tồn 11). Hàm trong `WriteTx` có thể chạy lại: đặt lại biến đầu ra ở đầu hàm.
- Tiền là `int64` đồng. Không ghi SĐT, địa chỉ, nội dung ghi chú vào log hay audit.
- Đổi hay bỏ một test cũ: dòng `Bỏ test: <tệp> — <lý do>` trong thông điệp commit.
- Đổi hợp đồng theo kiểu phá vỡ (bỏ giá trị enum, bỏ trường): thêm dòng vào `openapi/breaking-approved.yaml`. Plan này chỉ **mở rộng**; thu hẹp làm sau khi màn đã chuyển xong.

## Chỗ dễ sai, người soát xem kỹ

1. Đơn đã xóa còn lọt vào danh sách, số đếm, báo cáo, thống kê khách, hoa hồng CTV. Test: `TestDeleteOrder_HiddenEverywhere`, `TestOrderReadersFilterDeleted` (PR 3).
2. Hai người cùng xóa, hoặc một người xóa một người gửi hãng cùng lúc: hàng trả kho hai lần hoặc đơn đã có vận đơn bị xóa. Test: `TestDeleteOrder_ConcurrentOnce`, `TestDeleteOrder_RaceWithShip` (PR 3).
3. Lý do "Lý do khác", "Đơn trùng", "Hết hàng" có ở nhiều kiểu hủy: loại hủy phải lấy từ kiểu đã lưu, không suy từ lý do. Test: `TestCancelKindOf_Table`, `TestOrderCounts_CancelKinds` (PR 2).
4. Đơn cũ hủy trước migration (không có `cancel_kind`) vẫn ra đúng loại hủy như trước. Test: ca "legacy" trong `TestCancelKindOf_Table` (PR 2).
5. Sửa đơn Đã xác nhận có giảm quá 10% từng bị từ chối 403; sau PR 1 phải lưu được và không đơn nào kẹt ở `discount_approval`. Test: `TestEdit_NoDiscountApproval`, `TestCreate_NoDiscountApproval` (PR 1).

## Thứ tự và cổng chặn

| PR | Việc | Màn nào chờ | Cổng phải qua trước khi code |
|---|---|---|---|
| 1 | Bỏ duyệt giảm giá | Menu, nhãn (việc 2, 3 của plan màn hình) | Không |
| 2 | Kiểu hủy và lý do hủy của Nhanh | Hủy đơn (việc 5) | Không |
| 3 | Xóa đơn, Lịch sử sửa xóa, quyền `order.delete` | Việc 6 | Không |
| 4 | Danh sách: dòng sản phẩm, tổng giảm, địa chỉ, ghi chú, `labelBefore`; lọc theo mã vận đơn, sản phẩm; đếm theo hãng | Việc 2, 9 | Không |
| 5 | Phiếu trả ở mọi trạng thái | Việc 7 | Không. `tong.md` đã chốt: làm đúng như Nhanh, máy chủ không đối chiếu đơn gốc đã thu tiền, đã xuất hàng chưa |
| 6 | Đơn trả là một đơn riêng; phí trả hàng | Việc 7 | **ADR mới**: trạng thái "Đang chuyển" của đơn không có vận đơn lưu bằng gì; phí trả hàng trừ vào `refund_amount` hay cột riêng |
| 7 | Sửa giá bán từng dòng (`unitPrice`) | Form đơn | Không (sau PR 1 không còn ngưỡng duyệt để lách) |
| 8 | Điền địa chỉ mặc định của khách khi mở đơn, Xác nhận, Gửi hãng | Việc 2 của plan module | Không |
| 9 | Mở lại đơn đã hủy | Menu đơn hủy | **ADR mới**: giữ lại hàng khi dòng giữ cũ đã `released` (khóa duy nhất `stock_reservations_item_key`, `stock_ledger_step_key`); khoản hoàn do hủy đã mở hoặc đã chi |
| 10 | Cho bán âm ở đơn nhân viên lên | Form đơn | **Yêu cầu có ca** ở `docs/yeu-cau/` (hai người bán món cuối, kiểm kho khi âm, hàng về), phiên code tự viết. Giá vốn khi tồn âm đã chốt ở `san-pham.md`: lấy giá của phiếu nhập |
| 11 | SPX: bảng giá cho đơn chưa lưu, lưu dịch vụ và kích thước, mã chia, câu của từng chặng | Gửi hãng, in, hành trình | Gọi API SPX thật một lần trước khi thiết kế (luật "Dữ liệu và dịch vụ ngoài") |
| 12 | Khối lượng từng món; danh sách phiếu trả thêm tên khách, sản phẩm, giá, tìm theo chữ, ngày, đơn | In, Trả hàng | Không |

PR 1 đến 5 không chờ ai, làm ngay. Không PR nào chờ chủ shop: `tong.md` ghi không còn câu nào chờ quyết; các cổng còn lại là việc kỹ thuật của phiên code (ADR, yêu cầu có ca, gọi API thật). Chỉ hỏi chủ shop khi ADR làm đổi thứ chủ shop thấy trên màn hoặc cách tính tiền. PR 5 trở đi: bước chi tiết viết ngay trước khi làm, vào chính mục đó của tệp này.

---

## PR 1. Bỏ duyệt giảm giá

**Tệp:** `internal/modules/order/discountpolicy.go`, `discountpolicy_test.go`, `create_m2_test.go`, `edit_test.go`; `internal/httpapi/handlers_order_edit_test.go` nếu có ca 403 `discount_needs_approval`.

**Giao diện mã:** giữ nguyên chữ ký `NeedsApproval(t pricing.Totals, s Settings, actorCanApprove bool) bool`; thân trả `false`. Giữ cột `discount_approval_threshold_bp`, giá trị enum `discount_approval` và `awaiting_discount_approval`, endpoint `approveOrderDiscount` (không còn ai gọi; thu hẹp sau).

- [x] **Bước 1: test thất bại.** Thêm vào `discountpolicy_test.go`:

```go
func TestNeedsApproval_NeverBlocks(t *testing.T) {
	t.Parallel()
	for _, bp := range []int64{0, 1000, 5000, 10000} {
		totals := pricing.Totals{Subtotal: 1_000_000, LineDiscountTotal: 1_000_000 * bp / 10000}
		if order.NeedsApproval(totals, order.Settings{DiscountApprovalThresholdBP: 1000}, false) {
			t.Fatalf("giảm %d bp: vẫn bắt duyệt", bp)
		}
	}
}
```

Tên trường của `pricing.Totals` và `order.Settings` lấy theo mã đang có. Thêm `TestCreate_NoDiscountApproval` (tạo đơn `intent: new` giảm 50%, người không có `order.discount.approve` → `PendingReason == ""`) và `TestEdit_NoDiscountApproval` (sửa đơn `confirmed` thành giảm 50% → không lỗi) theo mẫu `TestCreate_Intents`, `TestEdit_DiscountApproval`.

- [x] **Bước 2:** `go vet ./internal/modules/order/...` sạch.
- [x] **Bước 3:** sửa `NeedsApproval`. Xóa hoặc đổi các ca cũ đang đòi `discount_approval` hay `ErrDiscountNeedsApproval`.
- [x] **Bước 4:** `go build ./... && go vet ./internal/modules/order/... ./internal/httpapi/...` sạch.
- [x] **Bước 5:** stage → `reviewer` ĐẠT → commit "Đơn hàng: bỏ duyệt giảm giá", kèm dòng `Bỏ test: internal/modules/order/edit_test.go — chủ shop 23/12 bỏ duyệt giảm giá` cho từng tệp test bị đổi.

## PR 2. Kiểu hủy và lý do hủy của Nhanh

**Tệp:**
- Tạo `migrations/0801_order_cancel_kind.sql`, `migrations/0802_orders_v_cancel_kind.sql`
- Sửa `queries/ord/cancel.sql`, `internal/modules/order/cancel.go`, `cancel_test.go`
- Sửa `internal/queries/orderview/nhanh.go`, `nhanh_test.go`, `internal/queries/orders_dynsql.go` (`cancelKindCond`), `order_cancel_kind_dynsql_test.go`
- Sửa `openapi/openapi.yaml` (`CancelOrderRequest`, `CancelReason`), `internal/httpapi/handlers_order_cancel.go`, `handlers_order_cancel_test.go`, `handlers_order_read.go` (truyền kiểu đã lưu)
- Sửa `docs/views.md`

**Giao diện mã:**

```go
// cancel.go
const (
	CancelWrongProduct   = "wrong_product"
	CancelShippingFee    = "shipping_fee_high"
	CancelNoPrepay       = "no_prepay"
	CancelSlowDelivery   = "slow_delivery"
	CancelBoughtInStore  = "bought_in_store"
	CancelDeleted        = "deleted" // hệ thống đặt khi xóa đơn còn sống (PR 3)
	CancelKindCustomer   = "customer"
	CancelKindOutOfStock = "out_of_stock"
)
func (w Writer) Cancel(ctx context.Context, tx pgx.Tx, sellerID, id uuid.UUID, version int64, kind, reason, note string, a Actor, now time.Time) (Order, error)
func validCancelReason(kind, reason string) bool
// orderview/nhanh.go
func CancelKindOf(kind, reason string, viaCarrier bool) CancelKind
```

Luật:
- `kind == "customer"`: nhận `wrong_product`, `shipping_fee_high`, `no_prepay`, `duplicate`, `unreachable`, `customer_changed_mind`, `slow_delivery`, `bought_in_store`, `other`.
- `kind == "out_of_stock"`: nhận `out_of_stock`, `other`.
- `kind == ""` (màn cũ): nhận đúng 5 lý do cũ như hiện nay, không lưu kiểu.
- Ghép sai → `ErrInvalidInput`.
- `CancelKindOf`: `viaCarrier` → `carrier`; `reason` là `draft_expired`, `deleted`, hoặc (`duplicate` và `kind == ""`) → `system`; `kind != ""` → chính nó; còn lại theo luật cũ.
- Migration 0801: thay `orders_cancel_reason_q18_check` bằng danh sách 7 giá trị cũ cộng 6 giá trị mới (dòng `-- contract: chỉ mở rộng danh sách`); thêm `cancel_kind text NULL CHECK (cancel_kind IN ('customer','out_of_stock'))`; `GRANT UPDATE (cancel_kind)` theo mẫu các cột hủy khác ở 0204.
- Migration 0802: `CREATE OR REPLACE VIEW ord.orders_v` chép định nghĩa mới nhất (cuối `migrations/0800_affiliate.sql`), thêm `cancel_kind` **ở cuối**. Cập nhật `docs/views.md` cho `TestM2Contract_ViewsDoc`.
- OpenAPI: `CancelOrderRequest` thêm `kind` (không bắt buộc, enum `[customer, out_of_stock]`); `reason` mở rộng thành 5 cũ + `wrong_product`, `shipping_fee_high`, `no_prepay`, `duplicate`, `slow_delivery`, `bought_in_store`. `CancelReason` (phản hồi) thêm 6 giá trị mới. Mở rộng enum phản hồi: thêm dòng vào `openapi/breaking-approved.yaml` nếu `oasdiff` báo.
- `cancelKindCond`: đọc `cancel_kind` trước, rỗng thì luật cũ; `deleted` vào nhóm `system`.

- [x] **Bước 1: test thất bại.**
  - `nhanh_test.go`, thêm dòng vào `TestCancelKindOf_Table`: `("out_of_stock","other",false) → out_of_stock`; `("customer","out_of_stock",false)` không xảy ra (bị chặn ở `validCancelReason`); `("customer","duplicate",false) → customer`; `("","duplicate",false) → system`; `("","other",false) → customer` (legacy); `("customer","other",true) → carrier`; `("","deleted",false) → system`.
  - `cancel_test.go`, `TestCancel_KindAndReason` (bảng): `customer`+`wrong_product` → lưu cả hai; `out_of_stock`+`other` → `cancel_kind = out_of_stock`; `customer`+`out_of_stock` → `ErrInvalidInput`, đơn không đổi; `""`+`wrong_info` → hủy được, `cancel_kind` NULL; `""`+`wrong_product` → `ErrInvalidInput`.
  - `order_cancel_kind_dynsql_test.go`, thêm vào `TestOrderCounts_CancelKinds`: một đơn hủy `out_of_stock`+`other` được đếm ở `out_of_stock`, không ở `customer`.
  - `handlers_order_cancel_test.go`, thêm ca vào `TestOrderAPI_Cancel`: gửi `kind: out_of_stock, reason: other` → 200, `cancelKind == "out_of_stock"`; gửi `kind: customer, reason: out_of_stock` → 400.
- [x] **Bước 2:** `go vet ./internal/...` (đỏ vì chữ ký chưa đổi là đúng).
- [x] **Bước 3:** migration, `openapi.yaml`, `make gen`, sửa `cancel.go`, `SetCancelReason` nhận thêm `cancel_kind`, `nhanh.go`, `cancelKindCond`, handler, mọi nơi gọi `Cancel` và `CancelKindOf` (`grep -rn "CancelKindOf(\|\.Cancel(ctx" internal cmd`).
- [x] **Bước 4:** `make gen` không còn khác biệt; `go build ./... && go vet ./...` sạch.
- [x] **Bước 5:** stage → `reviewer` ĐẠT → commit "Đơn hàng: hủy đơn theo kiểu hủy và lý do của Nhanh".

## PR 3. Xóa đơn, Lịch sử sửa xóa

Chép mẫu xóa mềm của sản phẩm (ADR-49: `migrations/0545_soft_delete_30d.sql`, `internal/modules/catalog/softdelete.go`, `internal/httpapi/handlers_softdelete.go`). Khác mẫu ở ba điểm: không có khôi phục, không dọn sau 30 ngày, và xóa đơn còn sống thì trả hàng, trả mã như Hủy đơn.

**Tệp:**
- Tạo `migrations/0803_order_soft_delete.sql`, `migrations/0804_orders_v_deleted.sql`
- Tạo `queries/ord/delete.sql`, `internal/modules/order/delete.go`, `delete_test.go`, `delete_race_test.go`
- Tạo `internal/httpapi/handlers_order_delete.go`, `handlers_order_delete_test.go`
- Tạo `tests/arch/order_deleted_test.go`
- Sửa `internal/modules/order/errors.go`, `internal/httpapi/errors_order.go`, `errors_snapshot_test.go`
- Sửa `internal/modules/identity/permissions.go`, `roles.go`, `permissions_test.go`, `roles_test.go`, `docs/quyen.md`
- Sửa `openapi/openapi.yaml`, `docs/views.md`, và mọi nơi đọc đơn (danh sách ở bước 4)

**Giao diện mã:**

```go
// errors.go
var ErrOrderNotDeletable = errors.New("order: not deletable")   // → 422 order_not_deletable
// delete.go
type DeletedOrder struct {
	ID        uuid.UUID
	Code      string
	DeletedAt time.Time
	DeletedBy uuid.UUID
	// Nhãn và loại hủy của đơn ngay trước khi xóa, để hiện ở Lịch sử sửa xóa.
	Label      string
	CancelKind string
}
func (w Writer) Delete(ctx context.Context, tx pgx.Tx, sellerID, id uuid.UUID, version int64, a Actor, now time.Time) (DeletedOrder, error)
func ListDeleted(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, after *DeletedCursor, limit int) ([]DeletedOrderRow, *DeletedCursor, error)
```

Luật của `Delete`:
- Xóa được: `status` là `draft`, `new`, hoặc `confirmed` **chưa có vận đơn**; hoặc `cancelled` và `current_shipment_id IS NULL`. Mọi trường hợp khác → `ErrOrderNotDeletable`.
- Đơn chưa hủy: chạy đúng đường hủy sẵn có (`prepareCancel` → `cancelAll`) với lý do `CancelDeleted`, để trả hàng (`ReleaseHeldByItems`), trả mã (`promotion.Release`), trả suất flash sale. Sau đó mới đánh dấu xóa.
- Lưu `deleted_at`, `deleted_by`, `deleted_label`, `deleted_cancel_kind` (nhãn và loại hủy **trước** bước hủy nội bộ).
- Đơn đã xóa: gọi lại → `ErrNotFound`. Sai `version` → `ErrVersionConflict`.
- Đơn trả sinh từ đơn này (PR 6) không bị đụng.

API:
- `deleteOrder`: `POST /api/v1/orders/{id}/delete`, `x-permission: order.delete`, thân `SoftDeleteRequest`, `IdempotencyKey`, trả `204`. Audit `order.delete` với `Order.AuditFields()`.
- `listDeletedOrders`: `GET /api/v1/deleted-orders`, `x-permission: order.read`, tham số `cursor`, `limit` (1–100, mặc định 50). Mỗi dòng: `orderId`, `orderCode`, `at`, `actor`, `action` (`delete`), `customerName`, `customerPhone`, `address`, `label`, `cancelKind`.
- Quyền `order.delete`: `ScopeNone`; trong `roles.go` chỉ Owner có (thêm vào `notManager`).

- [x] **Bước 1: test thất bại** `delete_test.go` (mẫu dựng dữ liệu: `newOrderEnv`, `e.mustCreate`, `e.balance` ở `env_test.go`):

```go
func TestDeleteOrder_ReleasesStock(t *testing.T)        // đơn new giữ 2 → xóa → held về 0, có thể bán tăng 2
func TestDeleteOrder_ReleasesCoupon(t *testing.T)       // đơn có mã → xóa → mã dùng lại được
func TestDeleteOrder_Cancelled(t *testing.T)            // đơn đã hủy, không vận đơn → xóa được, tồn không đổi lần hai
func TestDeleteOrder_Refuses(t *testing.T)              // bảng: confirmed có vận đơn, cancel_requested, delivered, returned,
                                                        // cancelled còn current_shipment_id → ErrOrderNotDeletable, đơn không đổi
func TestDeleteOrder_KeepsLabelBefore(t *testing.T)     // đơn awaiting_customer → dòng lịch sử có Label "awaiting_customer"
func TestDeleteOrder_HiddenEverywhere(t *testing.T)     // sau xóa: queries.OrderList, queries.OrderCounts, order.Timeline theo id,
                                                        // GetOrder → không thấy; ListDeleted thấy đúng một dòng
func TestDeleteOrder_Twice(t *testing.T)                // lần hai → ErrNotFound
```

`delete_race_test.go` (mẫu `cancel_race_test.go`): `TestDeleteOrder_ConcurrentOnce` (50 lệnh cùng `version` → đúng một lệnh được, hàng trả kho một lần); `TestDeleteOrder_RaceWithShip` (xóa song song với tạo vận đơn → hoặc đơn bị xóa và không có vận đơn, hoặc có vận đơn và không bị xóa).

`handlers_order_delete_test.go`: `TestOrderAPI_Delete` (204 rồi `GET /orders/{id}` → 404, `GET /deleted-orders` có dòng), `TestOrderAPI_DeleteSameKey50` (mẫu `TestOrderAPI_CancelSameKey50`), `TestOrderAPI_DeleteNeedsPermission` (vai trò Manager → 403), `TestOrderAPI_DeleteShipped` (422 `order_not_deletable`).

`tests/arch/order_deleted_test.go`, `TestOrderReadersFilterDeleted`: quét `queries/**/*.sql` và `internal/**/*_dynsql.go`; tệp nào có `ord.orders_v` hoặc `ord.orders` mà không có chuỗi `deleted_at` thì hỏng, trừ tệp nằm trong danh sách cho phép khai ngay trong test, mỗi dòng kèm lý do (ví dụ `queries/ord/delete.sql`: chính nó ghi cột này).

- [x] **Bước 2:** `go vet ./internal/modules/order/... ./tests/arch/...`.
- [x] **Bước 3:** migration 0803 (cột `deleted_at timestamptz`, `deleted_by uuid`, `deleted_label text`, `deleted_cancel_kind text`; chỉ mục riêng phần `WHERE deleted_at IS NOT NULL`; `GRANT UPDATE` bốn cột), 0804 (thêm `deleted_at` cuối `ord.orders_v`, sau `cancel_kind`), `docs/views.md`, `queries/ord/delete.sql` (`SoftDeleteOrder`, `ListDeletedOrders`), `delete.go`, lỗi mới theo đủ năm nơi ở "Luật chung", quyền mới theo đủ năm nơi (`permissions.go`, `roles.go`, `docs/quyen.md`, hai tệp test, `x-permission`), `openapi.yaml`, `make gen`, handler.
- [x] **Bước 4: lọc đơn đã xóa ở mọi nơi đọc.** Chạy `grep -rln "ord\.orders_v\|ord\.orders\b" queries internal cmd --include=*.sql --include=*_dynsql.go --include=recompute.go`. Với từng tệp: thêm `deleted_at IS NULL`, hoặc ghi vào danh sách cho phép của test kèm lý do. Nhóm chắc chắn phải lọc: `internal/queries/{orders,order_counts,picking,promo_revenue,shipment_of_order,aged,product_counts}_dynsql.go`, `internal/modules/reporting/{orders,carriers,bestsellers,discounts}_dynsql.go`, `queries/{reporting,customer,affiliate,ord}/`. Đọc theo khóa chính trong lệnh ghi của chính đơn đó (`FOR UPDATE`) cũng lọc, để đơn đã xóa không sửa, không xác nhận được.
- [x] **Bước 5:** `make gen` không còn khác biệt; `go build ./... && go vet ./...` sạch; `go test ./tests/arch/ -run TestOrderReadersFilterDeleted` (test thuần, chạy được trên Mac) → PASS.
- [x] **Bước 6:** stage → `reviewer` ĐẠT → commit "Đơn hàng: xóa đơn, lịch sử sửa xóa, quyền order.delete".

## PR 4. Danh sách đơn: thêm trường và bộ lọc

**Tệp:** `openapi/openapi.yaml` (`OrderListItem`, tham số của `listOrders`, `countOrders`), `internal/queries/orders_dynsql.go`, `orders_dynsql_test.go`, `order_counts_dynsql.go`, `internal/httpapi/handlers_order_read.go`, `handlers_order_read_test.go`, `handlers_counts.go`, `internal/modules/order/list_test.go`, `internal/queries/explain_test.go`.

**Giao diện mã** (tên trường đúng như màn đang chờ ở `pendingApi.ts`):

```yaml
OrderListItem:            # thêm, đều không bắt buộc
  lines: [{name, sku, qty, unitPrice, lineDiscount, thumbnail}]   # tối đa 20 dòng một đơn
  discountTotal: Money
  shipAddress: Address
  carrierNote: string
  labelBefore: OrderLabel   # chỉ có khi label là sending hoặc cancel_requested
listOrders:  trackingCode (string ≤ 64), variantId (uuid)
countOrders: carrierKey, trackingCode, variantId
```

```go
// orders_dynsql.go
type OrderFilter struct { /* đang có */ TrackingCode string; VariantID *uuid.UUID }
func OrderLines(ctx context.Context, tx pgx.Tx, orderIDs []uuid.UUID, perOrder int) (map[uuid.UUID][]OrderLineRow, error)
```

- Lọc mã vận đơn: dùng lại `queries.NormalizeTrackingCode` và `queries.ShipmentIDsByTrackingCode`.
- Lọc sản phẩm: `EXISTS` trên `ord.order_items_v` theo chỉ mục `order_items_variant (tenant_id, variant_id)`.
- `labelBefore`: `sending` → nhãn tính từ `Axes` bỏ `ShipmentStatus`; `cancel_requested` → nhãn tính từ trạng thái vận đơn (`awaiting_pickup`, `shipping`), dùng `orderview.Label`.
- `OrderLines` đọc một lượt cho cả trang (không đọc từng đơn), theo mẫu `OrderLineThumbs`.

- [x] **Bước 1: test thất bại.** `list_test.go`: `TestList_FilterTrackingCode` (hai đơn có vận đơn, lọc ra đúng một), `TestList_FilterVariant` (đơn có và không có món đó), `TestList_LabelBefore` (đơn `sending` từng `packed` → `packed`). `orders_dynsql_test.go`: thêm hai bộ lọc mới vào `TestOrderListPlans` và `TestOrderCountPlans`; `explain_test.go` `TestPlansHaveNoSeqScan` phải qua với hai bộ lọc. `handlers_order_read_test.go`: `TestOrderAPI_ListLines` (đơn 3 món: `lines` đủ 3, đúng `unitPrice`, `lineDiscount`; `discountTotal` bằng tổng giảm; có `shipAddress`, `carrierNote`); `TestOrderAPI_ListLinesCap` (đơn 25 món → 20 dòng, `lineCount == 25`).
- [x] **Bước 2:** `go vet`. **Bước 3:** `openapi.yaml`, `make gen`, sửa truy vấn và handler.
- [ ] **Bước 4:** `go build ./... && go vet ./...` sạch. Trên pull request: đọc kết quả `TestPlansHaveNoSeqScan` và thời gian `TestOrderListPlans`; chậm hơn bản trước rõ rệt thì dừng, báo điều phối (plan module yêu cầu đo lại tốc độ danh sách).
- [x] **Bước 5:** stage → `reviewer` ĐẠT → commit "Đơn hàng: danh sách có dòng sản phẩm, địa chỉ, ghi chú; lọc theo mã vận đơn và sản phẩm".

## PR 5 đến 12

Phạm vi, tệp chính và cổng của từng PR; bước chi tiết viết vào đây khi cổng đã qua.

| PR | Tệp chính | Hàm, trường sẽ có | Test phải có |
|---|---|---|---|
| 5 | `internal/modules/order/returns.go` (bỏ kiểm `o.Status != StatusDelivered` ở `lockForNewReturn`), `internal/modules/cash/internal/refunds/consumer.go` | Giữ `ErrReturnQtyExceeds`; đơn đã xóa → `ErrNotFound` | `TestCreateReturn_AnyStatus` (bảng 7 trạng thái), `TestCreateReturn_LastUnitRace` giữ nguyên, ca đơn chưa thu tiền: tạo phiếu được, khoản phải hoàn sinh như đơn Thành công (đúng như Nhanh, không đối chiếu đơn gốc) |
| 6 | migration (cột `kind`, `source_order_id` ở `ord.orders`; `return_fee` ở `ord.returns`), `returns.go`, `openapi.yaml` (`OrderListItem.kind`, `sourceOrderCode`, `returnOrderCodes`; `CreateReturnRequest.returnFee`, `returnOrderStatus`), báo cáo theo nguồn đơn | Theo ADR | Đơn trả có tiền thu âm; kho chỉ nhập khi đơn trả Thành công; báo cáo trừ đơn trả |
| 7 | `openapi.yaml` (`unitPrice` ở dòng của `CreateOrderRequest`, `UpdateOrderRequest`), `create_m2.go` (`LineInput.UnitPrice *int64`, đưa vào `fingerprint()`), `edit.go` (`EditLine.UnitPrice *int64`, `pricingInput`, `planLines`, `writeLines`), `queries/ord/edit.sql` (`UpdateEditedItems` ghi `unit_price`) | Lịch trình ghi `unitPrice` vào trường đã sửa; audit ghi giá cũ, giá mới | `TestCreate_UnitPriceOverride`, `TestEdit_UnitPriceOverride`, ca cùng khóa chống trùng khác giá → 409, thêm véc-tơ vào `pricing/testdata/vectors.json` |
| 8 | `internal/modules/order/confirm.go`, `internal/modules/order/internal/state/machine.go` (new→confirmed cũng đòi `AddressComplete`), đọc địa chỉ mặc định qua module customer | `Confirm` điền địa chỉ mặc định khi đơn chưa có; không có → `ErrAddressIncomplete` | `TestConfirm_FillsDefaultAddress`, `TestConfirm_NoAddress`, `TestCheck_AllPairs` cập nhật |
| 9 | `state/machine.go` (cạnh `cancelled→confirmed`), `internal/modules/inventory` (hàm giữ lại theo ADR), `promotion.Redeem`, `queries/ord/transition.sql` | `reopenOrder` `POST /api/v1/orders/{id}/reopen` `{version, dropCoupon}` như màn đang gọi | Hai người bấm cùng lúc; hết hàng; mã hết lượt (`coupon_rejected`); đơn còn vận đơn sống bị chặn |
| 10 | `queries/inventory/balances.sql` (`ApplyDelta`), `inventory/reserve.go`, migration bỏ CHECK `>= 0` (xem tên thật bằng `\d inventory.stock_balances` trước) | `ReserveLine.AllowNegative bool`, chỉ bật khi `CreateInput.Channel` là đơn nhân viên lên | Theo ca của yêu cầu; `TestCreateManual_NoOversell` đổi tên và phạm vi, ghi `Bỏ test:` |
| 11 | `internal/modules/fulfillment`, `internal/adapters/` của SPX | Theo kết quả gọi API thật | Theo thiết kế |
| 12 | `queries/ord/returns.sql`, `handlers_order_returns.go`, `openapi.yaml` (`Return` thêm `orderCode`, `customerName`, `customerPhone`, `createdBy`; dòng thêm `name`, `sku`, `unitPrice`, `discount`, `thumbnail`; `listReturns` thêm `q`, `createdFrom`, `orderId`; `OrderItem.weightGrams`) | | `TestListReturns` thêm bộ lọc; `TestReturnAPI_Flow` thêm trường |

## Sau khi PR 1 đến 5 gộp

Làn A nối API: thay các hàm của `pendingApi.ts` bằng client sinh, bỏ các kiểu tạm đã có trong hợp đồng, chạy lại ba đường của việc 8 trong `don-hang.md` với máy chủ thật. `pendingApi.ts` chỉ xóa hẳn khi PR 12 đã gộp.
