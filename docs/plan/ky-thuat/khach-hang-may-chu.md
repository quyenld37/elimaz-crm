# Khách hàng, phần máy chủ (việc 7): plan kỹ thuật

> **Cho phiên code:** mỗi mục "PR" là một nhánh và một pull request. Làm lần lượt, bước nào xong đánh dấu `- [x]`.
> Model làm và model soát của từng PR: `luat-chung-3-module.md`, mục "Điều phối và chia model".
> Đọc trước: `luat-chung-3-module.md`. Tiến độ ghi ở `tien-do-3-module.md`.

**Mục tiêu:** máy chủ có đủ API để màn Khách hàng bỏ được `console/src/screens/khach/pendingApi.ts`; tab và lần mua tính đúng như Nhanh.

**Cách làm:** thêm ngày mua đầu, ngày mua cuối vào bộ chỉ số khách đang có (tính lại từ đơn, không cộng dồn); tab là bộ lọc theo số, không phải nhóm cố định; lịch sử mua là câu đọc ghép đơn Thành công với phiếu trả.

**Công nghệ:** Go, pgx v5, sqlc, ogen, goose, PostgreSQL 18. Không thêm thư viện.

**Spec:** `docs/plan/khach-hang.md` việc 1, 2, 7. **Làn:** B.

## Chỗ dễ sai, người soát xem kỹ

1. Khách cũ chưa tính lại nên tab trống sau khi triển khai. Test: `TestBackfillPurchaseDates` (KH-1).
2. Đơn mới tạo mà chưa giao bị tính là một lần mua. Test: `TestStats_PurchaseDates` (KH-1).
3. Số trên tab khác số dòng khi bấm vào tab. Test: `TestCustomerTabs_CountMatchesList` (KH-2).
4. SĐT, địa chỉ khách lọt vào log. Test: `TestCustomerListAPI_NoPersonalDataInLog` (KH-2, KH-3).
5. Khách đã gộp: lịch sử mua thiếu đơn của hồ sơ cũ. Test: `TestCustomerPurchases_MergedGroup` (KH-3).

## Định nghĩa dùng chung

- **Một lần mua** = một đơn Thành công chưa xóa. Số lần mua = `delivered_count`.
- **Ngày mua** = lúc đơn sang Thành công (Nhanh sinh hóa đơn lúc đó): `max(occurred_at)` của dòng `to_status = 'delivered'` trong `ord.order_status_history_v`; không có dòng nào thì lấy `created_at` của đơn.
- **Chu kỳ mua** (ngày) = (ngày mua cuối − ngày mua đầu) / (số lần mua − 1). Mua dưới 2 lần: không có chu kỳ, không lọt vào bộ lọc chu kỳ.
- **Số ngày chưa mua** = số ngày trọn từ ngày mua cuối tới hiện tại. Chưa mua lần nào: trống.
- So sánh dùng số thật, không làm tròn trước: chu kỳ 60,2 ngày thì **không** đạt "đến 60". Màn hiện số làm tròn.
- `last_order_at` giữ nguyên nghĩa cũ (quy tắc nhãn, xuất tệp đang dùng), không dùng cho tab.

## Thứ tự và cổng chặn

| PR | Việc | Màn nào chờ | Cổng |
|---|---|---|---|
| KH-1 | Ngày mua đầu, cuối, chu kỳ | Việc 1, 2 | Không |
| KH-2 | Tab lọc như Nhanh; danh sách thêm địa chỉ, ngày sinh | Việc 1 | KH-1 |
| KH-3 | Lịch sử mua theo từng món | Việc 2 | Không |

Điền địa chỉ mặc định vào đơn chưa có địa chỉ là việc của `don-hang-may-chu.md`, PR 8.

---

## PR KH-1. Ngày mua đầu, ngày mua cuối

**Tệp:** tạo `migrations/08xx_customer_purchase_dates.sql`; `queries/customer/{stats,customers_base,search,candidates,tagrules}.sql`; `internal/modules/customer/{stats,write,customer,search}.go`, `stats_test.go`; tạo `cmd/crm/recompute_all.go` và test; `openapi/openapi.yaml` (`CustomerStats`); `docs/views.md`; `docs/RUNBOOK.md`.

**Migration:** `customer.customers` thêm `first_purchase_at timestamptz NULL`, `last_purchase_at timestamptz NULL`; cấp quyền sửa hai cột; `customers_v` nối hai cột vào cuối. Không tính lại trong migration, vì module Khách không được đọc bảng đơn ở đó: dùng lệnh bên dưới.

```go
// Stats thêm: FirstPurchaseAt, LastPurchaseAt *time.Time
func (s Stats) CycleDays() *float64              // nil khi DeliveredCount < 2 hoặc thiếu ngày
func (s Stats) IdleDays(now time.Time) *int      // nil khi chưa mua
// lệnh: crm recompute-all-customer-stats — mọi tenant, từng gốc một transaction, chạy lại được, in số khách đã xong.
```

`CustomerStats` của API thêm `firstPurchaseAt?`, `lastPurchaseAt?`, `cycleDays?` (số thực), `idleDays?`.

- [ ] **Bước 1: test thất bại.**
  - `TestStats_PurchaseDates` (bảng): 1 đơn đang chuyển → hai ngày trống; 1 đơn Thành công → hai ngày bằng nhau, không có chu kỳ; ba đơn Thành công ngày 1, 11, 31 → chu kỳ 15; đơn Thành công rồi bị hãng đảo → tính lại; xóa đơn cuối → ngày cuối lùi lại; đơn tạo tháng 1, Thành công tháng 2 → lấy tháng 2.
  - `TestStatsFromSource`: thêm hai ngày; gộp khách thì hồ sơ con về trống, hoàn tác thì đúng lại.
  - `TestBackfillPurchaseDates`: 3 khách có sẵn số cũ → chạy lệnh → đủ ngày; chạy lần hai không đổi gì, không tăng `version` khách.
- [ ] **Bước 2:** vet → sửa (`ComputeGroupStats`, `SetRootStats`, `ZeroMemberStats` cùng sửa) → `make gen` → `go build ./...`. Ghi lệnh vào RUNBOOK, chạy thật một lần trên dữ liệu mẫu.
- [ ] **Bước 3:** reviewer ĐẠT → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR KH-2. Tab lọc như Nhanh, danh sách đủ cột

**Tệp:** tạo `internal/queries/customers_dynsql.go`, `customers_dynsql_test.go`; `explain_test.go`; `internal/modules/customer/search.go`; `openapi/openapi.yaml` (`listCustomers`, `countCustomers`, `CustomerListItem`, `CustomerPage`, `CustomerCounts`); `internal/httpapi/handlers_customer_search.go` và test; nếu câu đo chậm: tạo `migrations/08xx_customer_tab_index.sql`.

| Tham số thêm ở `listCustomers` | Ý nghĩa |
|---|---|
| `purchasesFrom`, `purchasesTo` | Số lần mua |
| `cycleFrom`, `cycleTo` | Chu kỳ mua, ngày |
| `idleFrom`, `idleTo` | Số ngày chưa mua |
| `code` | Khớp đúng mã khách (ô ID) |
| `sort` thêm `last_purchase` | Mua gần nhất trước |

Các tham số mới đi cùng `q`, `sort`, `cursor` được. `segment` cũ giữ nguyên (vẫn 400 khi đi cùng `q`), màn mới không dùng. `CustomerPage` thêm `total`.

`CustomerListItem` thêm `birthday?`, `defaultAddress?` (kiểu địa chỉ như `getCustomer`; của gốc trước, không có thì của hồ sơ con; không có địa chỉ mặc định thì lấy địa chỉ thêm gần nhất). `CustomerCounts` thêm `tabs {buyMany, buyOften, buyLapsed}`; các trường cũ giữ, đổi mô tả thành "không còn dùng ở màn mới".

| Tab | Bộ lọc dựng sẵn |
|---|---|
| Mua nhiều | `purchasesFrom=4` |
| Mua thường xuyên | `purchasesFrom=4`, `cycleTo=60` |
| Lâu chưa mua | `purchasesFrom=4`, `cycleTo=60`, `idleFrom=60` |

```go
type CustomerFilter struct { Q, Code string; TagID *uuid.UUID; PurchasesFrom, PurchasesTo, CycleFrom, CycleTo, IdleFrom, IdleTo *int
	Now time.Time; Sort string; After *CustomerCursor; Limit int }
func Customers(ctx context.Context, tx pgx.Tx, f CustomerFilter) (rows []CustomerRow, next *CustomerCursor, total int, err error)
type CustomerTabCounts struct{ BuyMany, BuyOften, BuyLapsed int }
func CountCustomerTabs(ctx context.Context, tx pgx.Tx, now time.Time) (CustomerTabCounts, error) // cùng hàm dựng điều kiện với Customers
```

- [ ] **Bước 1: test thất bại.**
  - `TestCustomerTabs_CountMatchesList`: mỗi tab, số đếm bằng `total` và bằng số dòng đi hết trang.
  - `TestCustomers_Boundaries` (bảng): 3 và 4 lần mua; chu kỳ 60 và 60,2 ngày; chưa mua 59 và 60 ngày; khách 5 lần mua, chu kỳ 20, chưa mua 90 ngày có mặt ở **cả ba** tab.
  - `TestCustomers_QueryInsideTab`: gõ đuôi SĐT, tên không dấu ngay trong tab → chỉ khách thuộc tab; sửa số 4 thành 2 → thêm khách.
  - `TestCustomers_FromGreaterThanTo` → `ErrInvalidInput`; `TestCustomers_Paging`: 120 khách cùng ngày, không lặp, không mất.
  - `TestCustomers_Address`: có mặc định; không có mặc định; địa chỉ nằm ở hồ sơ đã gộp; không địa chỉ; địa chỉ đã xóa không hiện.
  - `TestCustomerListAPI_NoPersonalDataInLog`: gọi với `q` là SĐT, có địa chỉ trong kết quả, kể cả khi lỗi → log không có SĐT, tên, địa chỉ.
  - `TestPlansHaveNoSeqScan` thêm câu mới; 50.000 khách: một trang dưới 300 ms.
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR KH-3. Lịch sử mua theo từng món

**Tệp:** tạo `internal/queries/customer_purchases_dynsql.go`, `customer_purchases_dynsql_test.go`; `explain_test.go`; `openapi/openapi.yaml`; `internal/httpapi/` handler mới `handlers_customer_purchases.go` và test.

`listCustomerPurchases`: `GET /api/v1/customers/{id}/purchases`, quyền `customer.read`, và `order.read` vì trả dữ liệu đơn. Tham số `from`, `to`, `type` (`sale`, `return`), `cursor`, `limit`. Ô Kiểu của màn chỉ có "Giao hàng", nên không cần tham số.

Chỉ lấy phiếu trả loại `customer_return`, `exchange` (như `queries/customer/stats.sql`); `partial_delivery` và `carrier_return` không thành dòng riêng.

| Trường | Đơn Thành công | Phiếu trả đã nhập kho (`restocked`, `closed`) |
|---|---|---|
| `type`, `at` | `sale`, ngày mua | `return`, `received_at` |
| `code`, `orderId`, `orderCode` | Mã đơn | Mã phiếu trả, kèm đơn gốc |
| `quantity` | Số khách nhận; giao một phần thì trừ phần trong phiếu `partial_delivery` | Số trả |
| `unitPrice`, `discount` | Giá bán; mọi khoản giảm chia về dòng | Giá bán lúc mua; trống |
| `total` | `net_amount` theo số khách nhận | `refund_amount`, số âm |

```go
type PurchaseRow struct { Type string; At time.Time; Code string; OrderID uuid.UUID; OrderCode string; VariantID uuid.UUID
	SKU, ProductName, Color, Size string; Quantity int; UnitPrice, Discount, Total int64 }
func CustomerPurchases(ctx context.Context, tx pgx.Tx, customerID uuid.UUID, f PurchaseFilter) (rows []PurchaseRow, next *PurchaseCursor, total int, err error)
type PurchaseFilter struct { From, To *time.Time; Type string; Cursor *PurchaseCursor; Limit int }
```

- [ ] **Bước 1: test thất bại.** `TestCustomerPurchases` (bảng): đơn đang chuyển, đã hủy, hoàn về qua hãng, đã xóa → không có dòng; đơn Thành công 3 món → 3 dòng; trả 1 món → thêm 1 dòng trả, dòng mua giữ nguyên; giao một phần 1 trên 2 → SL 1, đúng nửa tiền, không có dòng trả 0 đồng. `TestCustomerPurchases_MergedGroup`: mở hồ sơ con hay gốc đều ra đủ. `TestCustomerPurchases_CountMatchesStats`: số đơn khác nhau loại `sale` bằng `delivered_count`. Khách của tenant khác → 404. Trang 50 trên 200 đơn. Thiếu một trong hai quyền → 403.
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT → commit → pull request → CI xanh → báo điều phối đánh ✅.
