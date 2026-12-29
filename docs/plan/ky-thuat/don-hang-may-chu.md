# Đơn hàng, phần máy chủ (việc 9): plan kỹ thuật

> **Cho phiên code:** mỗi mục "PR" dưới đây là một nhánh và một pull request. Làm lần lượt, bước nào xong đánh dấu `- [x]`.
> Dùng superpowers:executing-plans hoặc superpowers:subagent-driven-development.

**Mục tiêu:** máy chủ có đủ API để màn Đơn hàng bỏ được `console/src/screens/don/pendingApi.ts`.

**Cách làm:** mỗi PR đi đủ đường của repo: `openapi/openapi.yaml` → `make gen` → handler trong `internal/httpapi/` → hàm ở `internal/modules/order/` → `queries/ord/*.sql` hoặc `internal/queries/*_dynsql.go` → migration mới đánh số tiếp theo số lớn nhất trên `main`. Test viết trước.

**Công nghệ:** Go, pgx v5, sqlc, ogen, goose, PostgreSQL 18. Không thêm thư viện.

**Spec:** `docs/plan/don-hang.md` mục "Việc 9" và "Rà 24/12"; tên trường mà màn chờ: `docs/plan/ky-thuat/don-hang-man-hinh.md`, đoạn "Các kiểu và hàm thêm vào `pendingApi.ts`".

**Làn:** B (máy chủ). Không sửa `console/` ngoài `console/src/api/**` do `make gen` sinh.

## Luật chung của mọi PR

- Mọi PR ở đây chạm vùng rủi ro (`internal/modules/order`, `inventory`, `identity`, `migrations/`, `queries/`, `openapi/`): commit từng bước không chờ soát; trước khi mở pull request chạy agent `reviewer` một lần trên cả nhánh, ĐẠT mới mở, chép kết luận vào mô tả.
- Máy Mac chỉ chạy được `go build ./...`, `go vet <gói>`, `make gen`, và test thuần. Test cần database chạy trên GitHub khi mở pull request. "Chạy test thấy đỏ" ở đây nghĩa là: test biên dịch được (`go vet`) và kết quả đỏ, xanh đọc ở CI của pull request.
- Agent tự push, mở pull request, sửa tới khi CI xanh. Reviewer ĐẠT thì bật tự gộp; CI xanh là GitHub gộp (`CLAUDE.md`, 25/12).
- Trước khi code mỗi PR: đọc lại mục đó với `main` mới nhất. Tên hàm, số dòng trong plan lấy ngày 25/12; khác thì theo mã, đổi luật thì dừng và hỏi.
- Migration ghi `08xx` là chỗ trống: lấy số tiếp theo số lớn nhất trên `main`. Tiến độ ghi ở `tien-do-cac-module-con-lai.md`, chỉ phiên điều phối sửa.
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

Thêm cho PR 5 đến 13 (viết 25/12):

6. Đơn trả bị cộng vào doanh thu, COD, thống kê khách, hoa hồng. Test: `TestReturnOrder_NotCounted`, `TestOrderReadersHandleReturnOrders` (PR 6).
7. Hủy rồi mở lại nhiều lần làm sổ tồn lệch, hoặc hoàn tiền hai lần. Test: `TestReopen_TwiceCancelReopen`, `TestReopen_RefundPaid` (PR 9).
8. Cho bán âm mà lọt cả đơn website, live, flash sale. Test: `TestReserve_WebStillBlocked`, `TestLiveAndFlash_StillBlocked` (PR 10).
9. Gửi lại đơn sau khi mất mạng nhưng đã đổi giá: phải báo trùng, không trả đơn cũ sai giá. Test: `TestCreate_UnitPriceReplay` (PR 7).
10. Nhận hàng thiếu món mà vẫn hoàn đủ tiền. Test: `TestReturnOrder_MissingItem` (PR 6).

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
| 12 | Khối lượng từng món; danh sách phiếu trả thêm tên khách, sản phẩm, giá, tìm theo chữ, ngày, đơn | In, Trả hàng | PR 6 |
| 13 | Ô tìm có ảnh và tồn; tab Hết hàng; ghi lúc nhận đơn; bỏ người phụ trách | Form đơn, danh sách | KHO-1 |

PR 1 đến 4 đã gộp (pull request 13). Thứ tự còn lại: **5 → 7 → 8 → 10 → 9 → 6 → 12 → 13**, PR 11 chen vào khi đã gọi được API SPX thật. PR 9 đứng sau 10 vì mở lại đơn hết hàng cần bán âm. Chỉ hỏi chủ shop khi ADR làm đổi thứ chủ shop thấy trên màn hoặc cách tính tiền.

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

---

## PR 5. Phiếu trả ở mọi trạng thái đơn

**Model:** Opus. **Tệp:** sửa `internal/modules/order/returns.go`, `returns_test.go`; `internal/modules/cash/internal/refunds/consumer.go`, `internal/modules/cash/refunds_test.go`; `internal/httpapi/handlers_order_returns_test.go`.

- `lockForNewReturn`: bỏ kiểm `o.Status != StatusDelivered`. Đơn đã xóa → `ErrNotFound`, dùng `lockLiveOrder` như `confirm.go`.
- Giữ nguyên `ErrReturnQtyExceeds`: trả quá số đã mua vẫn chặn (chủ shop 24/12: "Giữ chặn").
- `Consumer.Handle`, nhánh `ReturnCustomer`: bỏ điều kiện `o.Status`, `o.PrepaidTotal`. Kho nhận hàng thì mở khoản phải hoàn bằng `RefundAmount`, không xét đơn gốc.
- `ReceiveReturn` không đổi trạng thái đơn gốc. Phiếu của hãng (`carrier_return`, `partial_delivery`) và phiếu đổi giữ luật cũ.

- Thêm lúc làm (chủ shop duyệt 25/12):
  - Đơn vừa hủy vừa có phiếu khách trả: mỗi đồng chỉ hoàn một lần, theo thứ tự nào cũng vậy; chi hết thì đơn về "đã hoàn tiền". Test: `TestRefundsConsumer_ReturnAndCancelOnce`, `TestRefundsConsumer_CancelAfterReturnPaid`.
  - Sửa đơn không được đổi giá sau giảm của món có phiếu khách trả chưa hủy; muốn sửa thì hủy phiếu trước. Test: `TestEdit_KeepsReturnedLines`.
- Còn để ngỏ: miễn khoản của phiếu trả trước khi hủy đơn thì khoản hủy vẫn hoàn cả phần đã miễn. Báo cáo nay tính cả phiếu trả của đơn chưa giao hoặc đã hủy, xem lại ở PR 6.

- [x] **Bước 1: test thất bại.**
  - `TestCreateReturn_AnyStatus`: bảng 6 trạng thái (`draft`, `new`, `confirmed`, `cancel_requested`, `cancelled`, `delivered`; `returned` bị chặn từ 29/12, xem `TestCustomerReturn_CarrierReturned`), đơn 2 món 200.000đ, trả 1 → phiếu `requested`, tiền hoàn 200.000đ, đơn gốc giữ trạng thái và `version` nội dung, tồn không đổi.
  - `TestCreateReturn_DeletedOrder` → `ErrNotFound`.
  - `TestReceiveReturn_UndeliveredUnpaid`: đơn `new` chưa thu tiền, nhận 1 món tốt → `on_hand` +1, `held` của đơn gốc giữ nguyên, có một khoản phải hoàn 200.000đ. Gửi lại sự kiện → vẫn một khoản.
  - `TestCreateReturn_LastUnitRace` giữ nguyên và phải xanh.
- [x] **Bước 2:** `go vet` → sửa → `go build ./...` → reviewer ĐẠT → commit "Đơn hàng: phiếu trả ở mọi trạng thái đơn" → pull request → CI xanh → báo điều phối đánh ✅.

## PR 6. Đơn trả là một đơn riêng, phí trả hàng

**Model:** Opus. **Cổng:** PR 5 đã gộp; ADR-52 viết ở bước 1.

**Hướng chọn cho ADR-52** (người viết ADR kiểm lại, đổi thì ghi lý do):

| Câu hỏi | Chọn | Vì sao |
|---|---|---|
| Đơn trả lưu ở đâu | Một dòng `ord.orders`, `order_type = 'customer_return'` (CHECK ở 0204 đã cho) | Có mã riêng, nằm trong danh sách đơn như Nhanh |
| Nối với phiếu | `ord.returns.return_order_id`, duy nhất. Đơn gốc suy ra từ `returns.order_id` | Không thêm cột thứ hai nói cùng một điều |
| "Đang chuyển" | Trạng thái `confirmed`; `orderview.Label` trả `shipping` khi loại đơn là `customer_return`. Không tạo vận đơn giả | Không thêm trạng thái, không chạm báo cáo hãng |
| "Thành công" | `confirmed → delivered`, chỉ xảy ra trong `ReceiveReturn` | Kho nhập và đơn trả đổi trạng thái cùng một transaction |
| Thu người nhận âm | Mọi cột tiền vẫn ≥ 0. API trả `collectAmount = −returns.refund_amount` cho đơn trả | CHECK tiền của `ord.orders` không cho số âm |
| Tránh cộng nhầm vào tiền thu hộ | Nới `orders_cod_prepaid_check`: đơn `customer_return` thì `cod_amount = 0` | Nếu giữ công thức cũ, đơn trả sẽ hiện như tiền phải thu |
| Phí trả hàng | Cột `ord.returns.return_fee` | Báo cáo Doanh thu có cột Phí trả hàng riêng |

**Tệp:** tạo `docs/adr/0052-don-tra-hang.md`, `migrations/08xx_ord_return_orders.sql`, `internal/modules/order/return_order.go`, `return_order_test.go`, `tests/arch/return_order_readers_test.go`; sửa `returns.go`, `returns_qty.go`, `confirm.go`, `edit.go`, `cancel.go`, `delete.go`; `queries/ord/{returns,returns_qty,create}.sql`; `internal/queries/orderview/label.go`, `internal/queries/{orders,order_counts}_dynsql.go`; `openapi/openapi.yaml`; `internal/httpapi/{handlers_order_returns,handlers_order_read}.go`; `docs/views.md`; mọi tệp mà test arch chỉ ra.

```go
// CreateReturnInput thêm:
ReturnFee    int64  // 0 ≤ phí ≤ tiền hàng trả
RefundAmount *int64 // nil: tiền hàng trả − phí; 0 ≤ số này ≤ tiền hàng trả
// Return thêm: ReturnFee int64; ReturnOrderID *uuid.UUID; ReturnOrderCode string
func (w Writer) createReturnOrder(ctx context.Context, tx pgx.Tx, src Order, r Return, lines []pricedLine, a Actor, now time.Time) (uuid.UUID, error)
// orderview.Axes thêm OrderType string; "" coi như "ship".
```

- Migration: `returns.return_fee bigint NOT NULL DEFAULT 0 CHECK (return_fee >= 0)`, `returns.return_order_id uuid` (khóa ngoại, unique); nới `orders_cod_prepaid_check` (dòng `-- contract:`); `returns_v` nối cuối `return_fee, return_order_id`.
- Đơn trả: mã đơn mới; khách, người bán, kho, kênh, nguồn đơn chép từ đơn gốc; dòng chỉ gồm món trả, đơn giá như lúc mua, giảm giá chia theo số lượng trả bằng cách chia của `pricing.RefundFor` (đơn vị cuối nhận phần lẻ). Không giữ hàng, không dùng mã giảm giá, không phí ship, không phát `order.created`.
- Tiền trả khách khi kho nhận: thiếu món thì trả theo tỷ lệ, `floor(tiền trả đã chốt × tiền hàng nhận được ÷ tiền hàng trả)`. Đủ món → đúng số đã chốt. Tiền trả 0đ → không mở khoản phải hoàn.
- `Confirm`, `Edit`, `Cancel`, `Delete`, `reopen`, gửi hãng, gán vận đơn trên đơn trả → `ErrInvalidTransition`. Hủy phiếu (`CancelReturn`) thì hủy luôn đơn trả đang chuyển.
- Xóa đơn gốc: phiếu, đơn trả còn nguyên; `changeReturn` phải khóa được đơn gốc đã xóa để nhận hàng tiếp.
- API: `Order`, `OrderListItem` thêm `kind` (`customer_return`), `sourceOrderId`, `sourceOrderCode`, `collectAmount`, `returnOrders: [{id, code}]` (ở đơn gốc); `CreateReturnRequest` thêm `returnFee`, `refundAmount`; `Return` thêm `returnFee`, `returnOrderId`, `returnOrderCode`; `listOrders`, `countOrders` thêm lọc `orderType` (Tổng quan cũng dùng, TQ-3).
- **Mọi nơi đọc đơn phải chọn: chỉ `ship`, hoặc có ý tính cả đơn trả.** Báo cáo, thống kê khách, hoa hồng CTV, đơn trùng, "đã bán 30 ngày" của website, đối chiếu COD: mặc định loại `customer_return`. Test arch đọc danh sách cho phép, mỗi dòng kèm lý do, như `TestOrderReadersFilterDeleted`.

- [ ] **Bước 1:** viết ADR-52 theo bảng trên, commit riêng đầu nhánh. ADR đổi thứ chủ shop thấy hoặc cách tính tiền thì dừng, hỏi.
- [ ] **Bước 2: test thất bại.**
  - `TestReturnOrder_Created`: đơn gốc 3 món (2 × 300.000đ giảm dòng 50.000đ; 1 × 100.000đ), trả 1 món 300.000đ, phí 20.000đ → một đơn trả, một dòng, tiền hàng 275.000đ, `collectAmount = −255.000`, nhãn `shipping`, tồn không đổi, đơn gốc không đổi trạng thái.
  - `TestReturnOrder_ReceiveOnce`: nhận hàng → tồn +1, đơn trả `delivered`, một khoản phải hoàn 255.000đ; 50 lệnh nhận cùng lúc → đúng một lần.
  - `TestReturnOrder_MissingItem`: trả 2, về 1 → hoàn theo tỷ lệ, làm tròn xuống.
  - `TestCreateReturn_FeeBounds`: phí lớn hơn tiền hàng, tiền trả lớn hơn tiền hàng, số âm → `ErrInvalidInput`.
  - `TestReturnOrder_Refuses`: bảng các lệnh bị cấm ở trên.
  - `TestReturnOrder_SourceDeleted`: xóa đơn gốc rồi nhận hàng → vẫn được.
  - `TestReturnOrder_CancelReturn`.
  - `TestReturnOrder_NotCounted`: tạo và nhận đơn trả → tổng COD, thống kê khách, hoa hồng CTV, báo cáo đơn không tăng.
  - `TestOrderReadersHandleReturnOrders` (test arch, để CI chạy).
- [ ] **Bước 3:** `go vet` → sửa → `make gen` → `go build ./...` → reviewer ĐẠT (`model: opus`) → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR 7. Sửa giá bán từng dòng

**Model:** Opus. **Tệp:** `internal/modules/order/{create_m2,edit}.go` và test; `queries/ord/edit.sql`; `internal/modules/order/internal/pricing/testdata/vectors.json`; `openapi/openapi.yaml` (`unitPrice` ở dòng của `CreateOrderRequest`, `UpdateOrderRequest`); `internal/httpapi/handlers_order_edit.go`, handler tạo đơn và test.

```go
type LineInput struct{ VariantID uuid.UUID; Quantity int32; LineDiscount int64; UnitPrice *int64 } // nil: giá của biến thể
type EditLine  struct{ ItemID *uuid.UUID; VariantID uuid.UUID; Quantity int32; LineDiscount int64; UnitPrice *int64 } // nil: giữ giá đang lưu
```

- Giá gửi lên phải qua `money()`; giảm giá dòng ≤ giá × số lượng. Hai dòng cùng biến thể mà khác giá → `ErrInvalidInput`; cùng giá thì gộp như cũ.
- Chỉ đơn nhân viên lên (`manual`, `facebook`). Kênh `web`, đơn live, dòng flash sale: có `UnitPrice` → `ErrInvalidInput`.
- **Mã băm chống trùng.** Đơn đã lưu không biết giá là gõ tay hay lấy từ biến thể, nên không đưa giá vào `fingerprint`. Thay vào đó: `replay` tìm thấy đơn cùng khóa thì so thêm từng dòng có `UnitPrice`; khác `unit_price` đã lưu → `ErrDuplicateOrder`. Đơn cũ không gửi giá vẫn trùng khớp.
- `UpdateEditedItems` ghi thêm `unit_price`. Sửa giá → tính lại mã giảm giá, tổng, COD như khi đổi số lượng. Lịch trình có `unitPrice` trong trường đã sửa; audit ghi giá cũ, giá mới, SKU.

- [x] **Bước 1: test thất bại.** `TestCreate_UnitPriceOverride` (giá gốc 500.000đ, gửi 450.000đ × 2 → tiền hàng 900.000đ). `TestCreate_UnitPriceReplay` (cùng khóa cùng giá → đơn cũ; khác giá → `ErrDuplicateOrder`; không gửi giá, đơn cũ → đơn cũ). `TestCreate_UnitPriceRejected` (web, flash, âm, hai dòng khác giá). `TestEdit_UnitPriceOverride` (đổi giá, có mã giảm 10%: tổng tính lại; không gửi giá: giữ giá cũ dù biến thể đã đổi giá). Thêm 3 véc-tơ giá sửa tay. `TestOrderAPI_UnitPrice`: 422 `idempotency_key_reused` khi cùng `Idempotency-Key` khác thân.
- [x] **Bước 2:** `go vet` → sửa → `make gen` → `go build ./...` → reviewer ĐẠT (`model: opus`) → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR 8. Điền địa chỉ mặc định của khách

**Model:** Sonnet. **Tệp:** `internal/modules/customer/address.go` và test; `queries/customer/addresses.sql`; tạo `internal/modules/order/address_default.go` và test; `internal/modules/order/confirm.go`; `internal/modules/order/internal/state/machine.go` và test; chỗ gửi hãng ở `internal/modules/order/shipping.go`; handler `getOrder`.

```go
// customer: địa chỉ mặc định của khách (của cả nhóm hồ sơ đã gộp); không có → nil, nil. Đọc không khóa.
func DefaultAddress(ctx context.Context, tx pgx.Tx, sellerID, customerID uuid.UUID) (*Address, error)
// order: đơn đã khóa, chưa đủ địa chỉ → chép địa chỉ mặc định vào o và ghi; đã đủ → không làm gì.
func (w Writer) fillDefaultAddress(ctx context.Context, tx pgx.Tx, o *Order, a Actor, now time.Time) error
```

- Gọi `fillDefaultAddress` ở đúng hai lệnh ghi: `Confirm`, gửi hãng. **Mở đơn (GET) không ghi:** `getOrder` trả thêm `suggestedAddress` khi đơn chưa có địa chỉ; màn điền sẵn vào form, bấm Lưu mới ghi.
- `state.Check`: `new → confirmed` và `draft → confirmed` đòi `AddressComplete`, thiếu → `ErrAddressIncomplete`. Đơn nhập từ kênh khác thiếu địa chỉ vẫn ở Mới, không mất.
- Địa chỉ không ghi vào log, audit; audit chỉ ghi `shipToFilled: true`.

- [x] **Bước 1: test thất bại.** `TestConfirm_FillsDefaultAddress`, `TestConfirm_KeepsOwnAddress`, `TestConfirm_NoAddress` (đơn không đổi), `TestShip_FillsDefaultAddress`, `TestDefaultAddress_MergedCustomer`, `TestOrderAPI_SuggestedAddress` (GET hai lần không đổi `version`), cập nhật `TestCheck_AllPairs`.
- [x] **Bước 2:** `go vet` → sửa → `make gen` → `go build ./...` → reviewer ĐẠT → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR 9. Mở lại đơn đã hủy

**Model:** Opus. **Cổng:** PR 10 đã gộp (hết hàng vẫn mở lại được); ADR-51 viết ở bước 1.

**Hướng chọn cho ADR-51:**

- **Giữ lại hàng:** thay `stock_reservations_item_key` bằng chỉ mục duy nhất cùng cột, `WHERE state <> 'released'`. Dòng giữ mới có `id` mới; `doc_id` của sổ là id dòng giữ nên `stock_ledger_step_key` không trùng. Mọi hàm đọc theo dòng đơn (`byItems`, `ReservationStatesByItems`, `ResizeHeld`, `ReverseConsumption`, `queries/inventory/reconcile.sql`) phải bỏ qua dòng `released`, có test từng hàm.
- **Khoản hoàn do hủy:** chưa chi → đóng (`waived`, lý do `order_reopened`), tiền khách đã trả tính lại vào đơn. Đã chi một phần hay hết → giữ nguyên, phần đã chi không còn tính là đã thu, COD tính lại. Hủy lại lần hai phải mở được khoản mới: khóa `refund_obligations_source_key` đang chặn, nên dòng cũ đổi về `open` với số mới thay vì chèn dòng thứ hai.

**Tệp:** tạo `docs/adr/0051-mo-lai-don.md`, `migrations/08xx_inventory_reservation_live_key.sql`, `internal/modules/order/reopen.go`, `reopen_test.go`, `reopen_race_test.go`; sửa `internal/modules/order/internal/state/machine.go`, `internal/modules/inventory/{reserve,byitems,transit_m3}.go`, `queries/inventory/{reservations,byitems,reconcile}.sql`, `queries/cash/refunds.sql`, `internal/modules/cash/refunds.go`, `openapi/openapi.yaml`, tạo `internal/httpapi/handlers_order_reopen.go` và test.

```go
func (w Writer) Reopen(ctx context.Context, tx pgx.Tx, sellerID, id uuid.UUID, version int64, dropCoupon bool, a Actor, now time.Time) (Order, error)
```

- API `reopenOrder`: `POST /api/v1/orders/{id}/reopen`, thân `{version, dropCoupon?}`, trả `Order`, `x-permission: order.update`.
- Điều kiện: `status = cancelled`, chưa xóa, không còn vận đơn sống (vận đơn hãng đã hủy thì được), đủ địa chỉ (PR 8), không phải đơn trả hay đơn có dòng flash sale. Sai → `ErrInvalidTransition` hoặc `ErrAddressIncomplete`.
- Bước, theo thứ tự khóa 7 → 10 → 11: đơn → mã giảm giá (`promotion.Redeem`; bị từ chối → `coupon_rejected`, đơn không đổi; `dropCoupon` → bỏ mã, tính lại tiền) → giữ hàng (`AllowNegative` theo PR 10) → `cancelled → confirmed` → tiền (xem ADR). `cancelled_at`, lý do, kiểu hủy của lần hủy nằm lại ở lịch sử, cột trên đơn xóa về NULL.
- Nơi đã phản ứng với `order.cancelled` phải hiểu đơn sống lại: hoa hồng CTV, thống kê khách, cặp đơn trùng, website. Mỗi nơi một ca test.

- [ ] **Bước 1:** viết ADR-51, commit riêng đầu nhánh.
- [ ] **Bước 2: test thất bại.** `TestReopen_HoldsStockAgain`, `TestReopen_TwiceCancelReopen` (hủy, mở, hủy, mở: sổ khớp số dư, chạy phép đối chiếu), `TestReopen_OutOfStock` (có thể bán −1), `TestReopen_CouponExhausted` (từ chối, rồi `dropCoupon` được), `TestReopen_LiveShipment`, `TestReopen_RefundOpen`, `TestReopen_RefundPaid` (khách đã trả 200.000đ, shop đã hoàn đủ → COD bằng tổng đơn), `TestReopen_Concurrent50` (đúng một lệnh được), `TestReopen_AffiliateAndStats`, `TestOrderAPI_Reopen`.
- [ ] **Bước 3:** `go vet` → sửa → `make gen` → `go build ./...` → reviewer ĐẠT (`model: opus`) → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR 10. Cho bán âm ở đơn nhân viên lên

**Model:** Opus. **Cổng:** yêu cầu có ca, viết ở bước 1 vào `docs/yeu-cau/ban-am.md`.

**Luật:** chỉ đơn nhân viên lên (form đơn, hộp chat, khách hàng) được vượt tồn. Website, chốt live, flash sale, phiếu xuất tay vẫn chặn.

| Ca | Tồn, giữ, đang giao trước | Việc | Sau | Có thể bán |
|---|---|---|---|---|
| 1 | 0, 0, 0 | Lên đơn 1 | 0, 1, 0 | −1 |
| 2 | 0, 1, 0 | Hãng lấy | 0, 0, 1 | −1 |
| 3 | 0, 0, 1 | Giao xong | −1, 0, 0 | −1 |
| 4 | −1, 0, 0 | Nhập 5 | 4, 0, 0 | 4 |
| 5 | 1, 0, 0 | Hai nhân viên cùng lên đơn 1 | 1, 2, 0 | −1, cả hai được |
| 6 | 1, 0, 0 | Nhân viên và website cùng lúc | website được khi còn ≥ 1, không thì `out_of_stock` | tùy thứ tự |
| 7 | −1, 0, 0 | Kiểm kho đếm được 3 | 3, 0, 0; bù trừ +4 | 3 |
| 8 | 0, 1, 0 | Hủy đơn | 0, 0, 0 | 0 |
| 9 | −1, 0, 0 | Khách trả 1 món tốt | 0, 0, 0 | 0 |

**Tệp:** tạo `docs/yeu-cau/ban-am.md`, `migrations/08xx_inventory_allow_negative.sql`; sửa `internal/modules/inventory/{reserve,movement,byitems,transit_m3,reconcile}.go`, `queries/inventory/{balances,reservations,byitems}.sql`, `internal/modules/order/{create_m2,edit}.go`, test cùng gói; `docs/views.md`.

- `ReserveLine.AllowNegative bool`; lưu vào `stock_reservations.allow_negative` để hãng lấy, giao xong, giao một phần, đổi số lượng, mở lại đơn dùng đúng một luật.
- Migration: bỏ CHECK `on_hand >= 0` của `stock_balances` (đọc tên thật bằng `\d` trước; dòng `-- contract:`). `held`, `in_transit`, `damaged` vẫn ≥ 0. Dòng giữ không có `allow_negative` vẫn qua `condAvailable`, `condOnShelf`, `condOnHand`.
- Cờ bật ở `Create`, `Edit` khi kênh không phải `web` và dòng không phải live, flash.
- Nơi đọc số dư phải chịu được số âm: `webcatalog` coi ≤ 0 là hết; giá trị tồn của mã có thể bán ≤ 0 để trống như Nhanh, tổng tồn hiện số âm (chủ shop duyệt 25/12); đối chiếu đêm không báo lỗi khi `on_hand` âm do dòng `allow_negative`.
- Giá vốn khi tồn ≤ 0: KHO-2 lấy giá phiếu nhập.

- [x] **Bước 1:** viết `docs/yeu-cau/ban-am.md` với 9 ca trên; commit đầu nhánh.
- [x] **Bước 2: test thất bại.** `TestNegativeStock_Cases` (đủ 9 dòng), `TestReserve_WebStillBlocked`, `TestLiveAndFlash_StillBlocked`, `TestManualExport_StillBlocked`, `TestNegativeStock_LedgerMatchesBalance` (`rapid`: sổ luôn bằng số dư), `TestNegativeStock_LastUnitRace`. `TestCreateManual_NoOversell` đổi thành `TestCreateFromWeb_NoOversell`, commit ghi dòng `Bỏ test:`.
- [x] **Bước 3:** `go vet` → sửa → `make gen` → `go build ./...` → reviewer ĐẠT (`model: opus`) → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR 11. SPX: giá cho đơn chưa lưu, dịch vụ, kích thước, mã chia

**Model:** Opus. **Cổng:** ⛔ tới khi gọi API SPX thật một lần. Hỏi giá không tạo gì ở hãng nên làm được khi có tài khoản; tạo vận đơn thật cần chủ shop OK riêng.

**Tệp:** `internal/adapters/carrier/spx/{quote,create,webhook_kinds}.go` và test; `internal/modules/fulfillment/quote*.go`, `create_shipment.go`; `queries/fulfillment/*.sql`; `migrations/08xx_fulfillment_sort_codes.sql`; `openapi/openapi.yaml`; handler.

- **Giá cho đơn chưa lưu:** `requestDraftShippingQuotes` `POST /api/v1/shipping-quotes` `{warehouseId, provinceCode, wardCode, weightGrams, lengthCm, widthCm, heightCm, codAmount, declaredValue}` → cùng dạng kết quả với `listShippingQuotes`. Chỉ nhận mã tỉnh, xã; không nhận tên, SĐT, số nhà. Báo giá của đơn đã lưu gửi kèm kích thước.
- **Nhớ lựa chọn ở đơn:** dịch vụ, khối lượng, ba kích thước, khai giá lưu ở bảng riêng của `fulfillment`, một dòng một đơn; `getOrder` trả `shippingDraft`.
- **Mã in trên phiếu:** `Shipment` thêm `sortCode`, `returnSortCode`, `zoneCode`. Lấy từ phản hồi tạo đơn (`r_first_sort_code`, `return_first_sort_code`…) và webhook; hãng không trả thì bỏ trống, không tự đặt. Trường nào là mã khu vực: chốt bằng phản hồi thật.
- **Câu từng chặng** ở lịch trình: theo câu SPX trả thật.

**Khác bản đầu (28/12/2026, theo API thật):**

- Mã chia bổ sung khi tra hành trình (1.3), không từ webhook: webhook 4.3 chỉ gửi mã chia cho đơn tạo bất đồng bộ, CRM không dùng cách đó.
- Câu từng chặng giữ theo trạng thái của CRM: `routes[].message` của SPX có thể chứa tên, SĐT nên không chép.
- `warehouseId` bỏ trống thì lấy kho chính; thân thêm `itemCount`, `options` để giá đúng tùy chọn đang chọn.
- Lựa chọn gửi hãng lưu bằng trường `shippingDraft` của tạo và sửa đơn, cùng transaction, không đổi version đơn.
- `TestQuote_SendsDimensions` và `TestDraftQuotes_CarrierDown` gộp vào `TestDraftQuotes_NoPersonalData` (kích thước tới hãng, hãng lỗi không ra phí 0).
- Sửa kèm: gõ phí khi từ chối 0đ bị báo giá cũ (`quote_stale`) khi tài khoản hãng có tùy chọn mặc định.

- [x] **Bước 1: gọi thật.** Hỏi giá một địa chỉ công khai không của khách; ghi hình dạng phản hồi (đã xóa mã, token) vào `docs/carriers/spx.md`. Khác tài liệu thì theo API thật và báo chủ shop. Rồi viết lại bước 2 của mục này cho đúng tên trường thật.
- [x] **Bước 2: test thất bại.** `TestDraftQuotes_NoPersonalData`, `TestQuote_SendsDimensions`, `TestShippingDraft_Remembered`, `TestShipment_SortCodes` (có từ phản hồi, bổ sung từ webhook, thiếu thì trống), `TestDraftQuotes_CarrierDown` (lỗi, không trả phí 0).
- [x] **Bước 3:** `go vet` → sửa → `make gen` → `go build ./...` → reviewer ĐẠT (`model: opus`) → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR 12. Danh sách phiếu trả đủ thông tin

**Model:** Sonnet. **Cổng:** PR 6. **Tệp:** `queries/ord/returns.sql` (`GetReturnRow`, `ListReturnRows`, `ListReturnItemsOf`), `internal/modules/order/returns.go`, `internal/httpapi/handlers_order_returns.go` và test, `openapi/openapi.yaml`.

- `Return` thêm `orderCode, customerName, customerPhone, createdBy`; dòng thêm `name, sku, unitPrice, discount, thumbnail`. SĐT che theo quyền như `listOrders`.
- `listReturns` thêm `q`, `createdFrom`, `orderId`. `q` khớp mã phiếu, mã đơn gốc, mã đơn trả, SĐT, tên khách. `q` không ghi log.
- `OrderItem.weightGrams` cho bảng sản phẩm ở tab In và đóng gói.

```go
type ReturnFilter struct { /* đang có */ Q string; CreatedFrom *time.Time; OrderID *uuid.UUID }
```

- [ ] **Bước 1: test thất bại.** `TestListReturns` thêm ca từng cách tìm, từng bộ lọc, 60 phiếu qua hai trang không lặp không mất. `TestReturnAPI_Flow` kiểm trường mới. `TestReturnAPI_PhoneMasked`. `TestOrderAPI_ItemWeight`.
- [ ] **Bước 2:** `go vet` → sửa → `make gen` → `go build ./...` → reviewer ĐẠT → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR 13. Bốn việc nhỏ của form và danh sách

**Model:** Sonnet. **Cổng:** KHO-1 đã gộp (cùng sửa `searchVariants`). Bốn việc này có trong `don-hang.md` việc 9 nhưng bảng cũ chưa xếp vào PR nào.

**Tệp:** `internal/queries/{products,orders,order_counts}_dynsql.go`, `internal/modules/order/{notes,edit}.go`, `openapi/openapi.yaml`, handler và test cùng chỗ.

- `VariantSearchHit` thêm `thumbnail`, `available` (theo kho gửi lên; được âm sau PR 10).
- `listOrders`, `countOrders`: gửi `cancelKind` cùng `label` thì lấy **hợp**, đơn hủy đúng kiểu cộng đơn có nhãn đó. Tab "Hết hàng" gồm đơn đang chờ hàng và đơn đã hủy vì hết hàng.
- Nhân viên mở tab Xác nhận của đơn thì lịch trình ghi "nhận đơn", mỗi người mỗi đơn một lần: `claimOrder` `POST /api/v1/orders/{id}/claim`.
- Bỏ được người phụ trách: `updateOrder` nhận `careBy: null`.

- [ ] **Bước 1: test thất bại.** `TestSearchVariants_ThumbAndAvailable`, `TestList_CancelKindWithLabel` (số đếm bằng số dòng), `TestClaimOrder_OncePerUser`, `TestEdit_ClearCareBy` (không gửi: giữ nguyên; `null`: bỏ).
- [ ] **Bước 2:** `go vet` → sửa → `make gen` → `go build ./...` → reviewer ĐẠT → commit → pull request → CI xanh → báo điều phối đánh ✅.

Nhớ cột đã chọn theo tài khoản: chưa làm, màn đang nhớ trên từng máy. Làm chung một lần cho mọi module khi chủ shop cần.

## Nối API thật

**Làn A, model Sonnet.** Hai đợt, mỗi đợt một nhánh, một pull request.

**Tệp:** `console/src/screens/don/pendingApi.ts` và các nơi nhập nó: `BulkBar`, `CancelOrder`, `DeleteLog`, `DeleteOrder`, `OrderForm`, `OrderList`, `OrderTable`, `PackTab`, `PrintDialog`, `ReceiveReturn`, `ReopenOrder`, `ReturnForm`, `ReturnList`, `ShipDialog`, `labels.ts`, `listRules.ts`, `printData.ts`, `returnRules.ts`; `console/qa/fakeDon.ts`.

### Đợt 1, làm ngay (PR 1 đến 4 đã gộp)

- [ ] **Bước 1:** thay `cancelOrderV2`, `deleteOrder`, `listOrderDeleteLog` và kiểu `ListLine`, `DeletedOrder` bằng client sinh. Tên trường khác nhau giữa tạm và hợp đồng thì theo hợp đồng (`listDeletedOrders` trả `orderId`, `at`, `actor`, `address`), sửa màn và `fakeDon.ts`.
- [ ] **Bước 2:** `OrderRow` bỏ `lines`, `discountTotal`, `shipAddress`, `carrierNote`, `labelBefore`. Câu lỗi `order_not_deletable` chuyển từ `DeleteOrder.tsx` về bảng câu lỗi chung.
- [ ] **Bước 3:** `npx tsc --noEmit -p .` · `npx eslint <tệp>` · `npx vitest run src/screens/don src/app qa` sạch → commit → pull request → CI xanh.

### Đợt 2, sau PR 5 đến 10, 12, 13

- [x] **Bước 1:** thay `reopenOrder`, `ReturnRow`, `NewReturn`, `VariantHit`, `PackItem`, phần còn lại của `OrderRow`.
- [x] **Bước 2:** xóa phần Đơn hàng ở `pendingApi.ts` (còn lại là của Phân quyền, chờ PQ-5, PQ-6). Riêng `LabelShipment` chờ PR 11: chưa có thì chuyển kiểu này sang `printData.ts`, phiếu in để trống mã chia.
- [ ] **Bước 3: chạy thử trọn luồng với máy chủ thật**, đi lại ba đường của việc 8 trong `don-hang.md`, thêm hai ca chưa thử được trên màn giả: hành trình của đơn gửi lại hãng lần hai; ngắt mạng đúng lúc bấm Xóa rồi bấm lại (đơn xóa một lần, không báo lỗi sai).
- [ ] **Bước 4:** báo kết quả từng đường, ảnh ở 1512 và 375, điều phối đánh ✅.

**Trước khi lên production:** website phải hiểu trạng thái `deleted` của đơn. Việc này nằm ở mã website, không thuộc plan này.

---

# Đợt mở khóa 28/12/2026 (Đơn hàng và Giao hàng)

Spec: `don-hang.md` việc 15, 17; `giao-hang.md` việc 2, 3. Tên hàm lấy từ `main` ngày 28/12: đọc lại trước khi code, khác thì theo mã.

| PR | Việc | Màn nào chờ | Cổng |
|---|---|---|---|
| PR 14 | Quyền cho các màn vừa mở khóa, cả 3 module | Nghiệm thu mọi màn của đợt này | Không |
| PR 15 | Đặt cọc, chuyển khoản lưu cùng đơn | Màn 8 | PR 14 |

**Chỗ dễ sai, người soát xem kỹ:**
1. Bấm Lưu hai lần ghi tiền đôi. `TestCreateOrder_PrepaidReplay`.
2. Đơn lưu được mà tiền không, hoặc ngược lại. `TestCreateOrder_PrepaidRollback`.
3. Hãng nhận đơn đúng lúc nhân viên sửa tiền cọc. `TestSetPrepaid_RaceWithShip`.
4. Hủy đơn sau khi đã giảm tiền cọc: khoản hoàn phải theo số cuối. `TestCancel_AfterPrepaidLowered`.
5. Nhân viên cũ tự có quyền mới hay mất quyền cũ. `TestFunctions_KeysUnique`, `TestFunctions_CountsMatchNhanh`.

## PR 14. Quyền cho các màn vừa mở khóa

**Model:** Opus. **Tệp:** `internal/modules/identity/functions.tsv`, `functions_test.go`, `docs/quyen.md`, `docs/plan/phan-quyen-bang-khop.md`; migration cấp khóa cho nhóm đang có, nếu cách của `0850_phone_permission.sql` cần.

Khóa kèm (`With`): tích dòng chính thì có luôn, không thêm ô mới cho chủ shop phải tích.

| Dòng chính | Khóa kèm thêm |
|---|---|
| Danh sách đơn đặt hàng (`order.read`) | `order.requests.read` |
| Sửa đơn hàng (`order.update`) | `order.requests.manage`, `fulfillment.callbacks.work`, `cash.payments.record` |
| Sửa sản phẩm (`catalog.update`) | `catalog.launch.publish` |
| Cài đặt Coupon (`promotion.manage`) | `promotion.flash.read`, `promotion.flash.manage`, `promotion.birthday.manage` |

- Người có `order.create` mà không có `order.update` vẫn nhập cọc được lúc tạo đơn: PR 15 kiểm ở máy chủ theo quyền tạo đơn, không đòi `cash.payments.record`.
- `cash.payments.record` ở đây chỉ mở phần ghi tiền trên đơn. Không khóa `cash.*` nào khác đi kèm.

- [ ] **Bước 1: test thất bại.** `TestFunctions_UnlockedScreens`: nhóm CSKH mặc định xử lý được yêu cầu, gọi lại; không có `promotion.flash.manage`; Trưởng nhóm CSKH có. Nhóm tự tạo đang có `order.update` → có khóa mới sau khi nâng cấp. Bỏ tích Sửa đơn → mất cả khóa kèm.
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → `reviewer` ĐẠT (`model: opus`) → commit → pull request → CI xanh → đánh ✅.

## PR 15. Đặt cọc, chuyển khoản lưu cùng đơn

**Model:** Opus. **Tệp:** tạo migration `08xx_payment_corrections.sql`, `internal/modules/cash/prepaid.go` và test; sửa `queries/cash/payments.sql`, `internal/httpapi/handlers_order.go` cùng handler `updateOrder`, `internal/queries/order_timeline_dynsql.go`, `openapi/openapi.yaml`.

- **Hợp đồng:** `CreateOrderRequest` và thân `updateOrder` thêm `prepaid: { deposit, bankTransfer }`, mỗi số từ 0đ. Đây là **tổng mong muốn**, không phải số cộng thêm. Không gửi `prepaid` → không đụng tới tiền. `Order` trả thêm `prepaid` cùng dạng.
- **Sổ chỉ ghi thêm, giữ nguyên:** `cash.payments` cấm sửa, xóa (trigger ở `0303`). Tăng tiền → thêm phiếu dương. Giảm tiền → thêm phiếu **âm cùng phương thức**, cột mới `is_correction = true`. Ràng buộc `payments_refund_sign` đổi thành: số âm khi và chỉ khi là `refund` hoặc `is_correction`. `OrderTotals`, `PaidBeforeCancel` cộng có dấu nên không phải đổi; có test khẳng định.
- **Cùng một transaction:** handler gọi `order.Writer` rồi `SetPrepaid` trong một `WriteTx`. Module order không nhập cash.

```go
type Prepaid struct { Deposit, BankTransfer int64 }
// SetPrepaid đưa tổng cọc, tổng chuyển khoản của đơn về đúng want; trả phần đã đổi, rỗng khi không đổi gì (không ghi, version giữ nguyên).
func (s *Service) SetPrepaid(ctx context.Context, tx pgx.Tx, tenantID, orderID uuid.UUID, want Prepaid, a Actor) (PrepaidChange, error)
```

- Luật như `RecordPayment`: có vận đơn hiện hành → `cod_locked_by_shipment`; trạng thái ngoài nháp, Mới, Đã xác nhận → từ chối; vượt tổng đơn → từ chối. Số gửi lên đúng bằng số đang có thì qua, kể cả khi đơn đã gửi hãng.
- Sửa đơn làm tổng mới nhỏ hơn tiền đã trả → 422, lùi cả lần sửa. Kiểm **sau** khi đơn đã tính lại tổng.
- Tạo lại bằng cùng `Idempotency-Key` → không ghi phiếu lần hai.
- Phiếu đã có của phương thức `cash`, `exchange_credit` giữ nguyên, vẫn tính vào tổng đã trả.
- Lịch trình đơn: một dòng "Tiền chuyển khoản: 200.000đ → 150.000đ", không hiện phiếu âm. Sự kiện `payment.received` chỉ phát cho phiếu dương.

- [ ] **Bước 1: test thất bại.** Bốn test đầu ở "Chỗ dễ sai", thêm: `TestSetPrepaid` (bảng ca: 0 → 200.000; 200.000 → 150.000; → 0; chuyển từ cọc sang chuyển khoản; không đổi), `TestSetPrepaid_Exceeds`, `TestUpdateOrder_TotalBelowPrepaid`, `TestSetPrepaid_ShippedUnchangedOK`, `TestSetPrepaid_FullyPaid` (thu hộ 0đ), `TestSetPrepaid_OtherTenant`.
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → `reviewer` ĐẠT (`model: opus`) → commit → pull request → CI xanh → đánh ✅.

**Đường lui:** màn hình không gửi `prepaid` thì máy chủ chạy như cũ.
