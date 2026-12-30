# Báo cáo, phần máy chủ (việc 7): plan kỹ thuật

> **Cho phiên code:** mỗi mục "PR" là một nhánh và một pull request. Làm lần lượt, bước nào xong đánh dấu `- [x]`.
> Đọc trước: `luat-chung-3-module.md`. Tiến độ ghi ở `tien-do-cac-module-con-lai.md`. Tên hàm lấy từ `main` ngày 25/12: trước khi code đọc lại, khác thì theo mã.

**Mục tiêu:** máy chủ có đủ số cho 5 báo cáo, một công thức cho mỗi con số, và Lợi nhuận không đổi khi sửa giá vốn sau này.

**Cách làm:** ghi giá vốn vào dòng giữ hàng lúc giao xong. Một tệp `sales_lines_dynsql.go` dựng "dòng bán" (hàng giao xong là dương, hàng khách trả là âm); Doanh thu và Bán chạy cùng đọc nó. API mới, không đổi nghĩa API cũ.

**Công nghệ:** Go, pgx v5, sqlc, ogen, goose, PostgreSQL 18. Không thêm thư viện.

**Spec:** `docs/plan/bao-cao.md` việc 2 đến 7 và "Chưa rõ"; `docs/luong-nhanh/tong-quan-bao-cao.md`. **Làn:** B.

**Công thức** (chép của Nhanh, đã đối trên số thật 24/12):

| Số | Cách tính | Ngày tính |
|---|---|---|
| Đơn thành công, Doanh số | Giá bán × số lượng của hàng giao xong, trừ hàng khách trả, chưa trừ chiết khấu | Ngày giao xong; hàng trả: ngày kho nhận |
| Chiết khấu | Giảm giá dòng + phần giảm cả đơn chia cho dòng, trừ phần của hàng trả; không gồm tiêu điểm (TD-6) | Như trên |
| Tiêu điểm | Tiền giảm do khách tiêu điểm, chia theo tiền hàng khách nhận trên tiền hàng của đơn, trừ phần của hàng trả (TD-6) | Như trên |
| Doanh thu | Đơn thành công − Chiết khấu − Tiêu điểm | |
| Giá vốn | Giá vốn đã lưu lúc giao × số lượng, trừ hàng trả theo giá đã lưu của chính dòng đó | |
| Lợi nhuận | Doanh thu − Giá vốn + Phí trả hàng | |

## Chỗ dễ sai, người soát xem kỹ

1. Sửa giá vốn hôm nay làm lợi nhuận tháng trước đổi theo. Test: `TestIssueCost_NotChangedLater` (BC-1).
2. Hãng báo giao xong rồi đảo lại, giao lần nữa: giá vốn bị cộng hai lần. Test: `TestIssueCost_ReverseThenDeliver` (BC-1).
3. Đơn giao tháng 11, khách trả tháng 12: phần trừ phải nằm ở tháng 12. Test: `TestRevenue_ReturnInNextMonth` (BC-2).
4. Báo cáo Doanh thu và Bán chạy cùng kỳ ra hai số khác nhau. Test: `TestSellers_SumEqualsRevenue` (BC-3).
5. Người thiếu quyền giá vốn đọc được qua `profit`, sắp xếp theo lợi nhuận, hay kết quả chạy nền. Test: `TestReportsAPI_CostHidden` (BC-2, BC-3).

## Thứ tự và cổng chặn

| PR | Việc | Màn nào chờ | Cổng |
|---|---|---|---|
| BC-1 | Lưu giá vốn lúc giao xong | Lợi nhuận mọi báo cáo | SP-2, KHO-2 |
| BC-2 | Doanh thu theo ngày, tháng | Việc 2 | BC-1 |
| BC-3 | Bán chạy | Việc 4; khối Bán chạy của Tổng quan | BC-2 |
| BC-4 | Trạng thái; Kênh bán và nguồn | Việc 3 | TQ-1, TQ-2 |
| BC-5 | Tồn kho: tìm theo tên, giá trị | Việc 5 | TQ-3 |

BC-4, BC-5 không chờ giá vốn lúc giao, làm trước được. BC-1 nên làm sớm: đơn giao trước ngày BC-1 chạy thì không có giá vốn, chỉ hiện "n dòng chưa có giá vốn".

---

## PR BC-1. Lưu giá vốn lúc giao xong

**Model:** Opus. **Tệp:** tạo `migrations/08xx_inventory_issue_cost.sql`, `internal/modules/inventory/issue_cost_test.go`; sửa `internal/modules/inventory/{reserve,transit_m3}.go`, `queries/inventory/{reservations,byitems}.sql`, `docs/views.md`.

- Cột `stock_reservations.unit_cost bigint NULL CHECK (unit_cost >= 0)`. Khi dòng giữ sang `consumed` (`Consume`, `ConsumeByItems`, `ConsumePartial`): ghi `variant_costs.avg_cost` lúc đó, trong cùng transaction; chưa có Giá vốn → NULL, không lấy Giá nhập thay.
- `ReverseConsumption`: xóa về NULL. Giao lại thì ghi giá lúc giao lại.
- Giao một phần: chỉ phần đã giao có giá vốn; phần quay về không tính.
- View `inventory.order_item_costs_v (order_item_id, variant_id, warehouse_id, quantity, unit_cost)`: chỉ dòng `consumed`, `security_invoker`.
- Không điền ngược đơn cũ: không biết giá lúc đó.
- Mã thật khác plan (25/12): giao một phần không tách dòng giữ hàng, dòng vẫn `in_transit` với số còn lại. Nên thêm cột `partial_unit_cost`, và view có thêm dòng cho phần đã giao đó (số cái lấy từ sổ `consume_partial`). Một dòng đơn có thể có hai dòng trong view: BC-2 cộng lại.
- `variant_costs` chỉ đọc, không khóa, sau khi đã khóa `stock_balances`; lý do ở ADR-46.
- Giao đủ lại đúng dòng giữ hàng đã đảo hiện không có đường (có từ trước): sau khi đảo, vận đơn sang `returning`; tin "đã giao" mới của hãng bị bỏ qua, vào danh sách "Cần xem", đơn không về "đã giao".

- [ ] **Bước 1: test thất bại.** `TestIssueCost_OnDeliver` (Giá vốn 150.000đ, giao 2 → dòng ghi 150.000đ). `TestIssueCost_NotChangedLater` (nhập thêm giá khác → dòng cũ vẫn 150.000đ). `TestIssueCost_Missing` → NULL. `TestIssueCost_Partial` (gửi 3, giao 2). `TestIssueCost_ReverseThenDeliver`. `TestIssueCost_ConcurrentReceipt`: giao và nhập kho cùng lúc, không deadlock, giá là một trong hai số hợp lệ.
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT (`model: opus`) → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR BC-2. Doanh thu theo thời gian

**Model:** Opus. **Tệp:** tạo `internal/modules/reporting/{sales_lines_dynsql,revenue,revenue_dynsql}.go` và test; `openapi/openapi.yaml`; tạo `internal/httpapi/handlers_reports_revenue.go` và test.

```go
type RevenueParams struct { Period Period; GroupBy string; WarehouseIDs []uuid.UUID } // GroupBy: "day", "month"
type RevenueRow struct { Key string; Placed, Delivered, ReturnFee, Discount, Revenue, Cost, Profit, MissingCost int64 }
type RevenueReport struct { Rows []RevenueRow; Total RevenueRow }
func SalesRevenue(ctx context.Context, tx pgx.Tx, s DataScope, p RevenueParams) (RevenueReport, error)
// sales_lines_dynsql.go: CTE sales_lines(day, order_id, order_item_id, variant_id, warehouse_id, qty, gross, discount, cost, missing_cost)
func salesLinesSQL(s DataScope, p Period, warehouses []uuid.UUID, b *sqlBuilder) string
```

- API `getSalesRevenue`: `GET /api/v1/reports/sales/revenue`, tham số `from, to, groupBy, warehouseIds`; quyền `report.revenue.read`, phạm vi Page theo `report.sales.read`. Thiếu `catalog.cost.read` → không có khóa `cost`, `profit`, `missingCost`.
- Dòng bán: đơn `ship` đã giao xong (giao một phần thì chỉ phần đã giao). Hàng trả: dòng phiếu trả kho đã nhận, theo số thực nhận, giá lúc mua. Đơn trả (`customer_return`) **không** đọc như một đơn, tránh trừ hai lần.
- Ngày của dòng bán là **lần giao cuối** của đơn, xét toàn bộ lịch sử (chủ shop chốt 25/12): giao tháng 11, bị đảo, giao lại tháng 12 thì chỉ ở tháng 12. Cùng luật với `anchorDelivered` (`orders_dynsql.go`). Test: `TestRevenue_Redelivered`.
- **Phí trả hàng** (mở 27/12, khi Đơn hàng PR 6 gộp): `returnFee` là phí của phiếu khách trả, tính một lần mỗi phiếu ở ngày kho nhận; kho nhận thiếu món thì tính theo tiền hàng đã về trên tiền hàng trả, như số trả khách (ADR-52). Lợi nhuận = Doanh thu − Giá vốn + Phí trả hàng. Bán chạy không có phí này. Test: `TestRevenue_Worked`, `TestRevenue_ReturnFee`.
- `Placed` (Đơn đặt), theo số thật của Nhanh (chủ shop 28/12): tiền hàng đã trừ chiết khấu của đơn `ship`, `exchange` tạo trong kỳ, trừ hàng trả theo ngày tạo phiếu (kể cả phiếu chưa nhận). Chỉ trừ phiếu của đơn mà cột đó đang tính: đơn khách trả rồi bị hãng đảo đã nằm ngoài Đơn đặt, trong Đơn hoàn hủy của Kênh bán, nên phiếu của nó không trừ thêm; đơn đang chuyển có phiếu thì vẫn trừ (`TestRevenue_Reversed`, `TestRevenue_ReturnWhileShipping`, `TestSourceFunnel_Returns`; Nhanh chưa thấy ca này để đối). Không lấy đơn thất bại, hủy, đang hoàn, đã hoàn. Test: `TestRevenue_Placed`, `TestRevenue_PlacedReturnDay`.
- Lợi nhuận khi có dòng thiếu giá vốn: tính trên các dòng có giá, bỏ cả doanh thu của dòng thiếu ra khỏi Lợi nhuận, đếm vào `missingCost`. Không coi giá vốn thiếu là 0đ.
- Kỳ quá giới hạn xem tại chỗ → chạy nền qua `createSalesReportRun` như các báo cáo khác; kết quả chạy nền cũng lọc theo quyền giá.

- [ ] **Bước 1: test thất bại.**
  - `TestRevenue_Worked`, số viết tay: đơn A giao 2 × 300.000đ, giảm 60.000đ, giá vốn 150.000đ; đơn B giao 1 × 200.000đ, giá vốn 80.000đ; trả 1 món của A, phí 20.000đ. Đơn thành công 500.000; Chiết khấu 30.000; Doanh thu 470.000; Giá vốn 230.000; Lợi nhuận 260.000.
  - `TestRevenue_ReturnInNextMonth`, `TestRevenue_PartialDelivery`, `TestRevenue_MissingCost`, `TestRevenue_MonthEqualsDays`, `TestRevenue_Empty`, `TestRevenue_Scope`, `TestRevenue_VietnamDay`.
  - `TestRevenue_Identity` (`rapid`): Doanh thu = Đơn thành công − Chiết khấu − Tiêu điểm ở mọi dòng và dòng Tổng.
  - `TestReportsAPI_CostHidden`: thân JSON không có `cost`, `profit`; cả ở kết quả chạy nền.
- **Mã thật khác plan (25/12):**
  - Đơn giao xong rồi bị hãng đảo không phải dòng bán; chỉ phần khách đã nhận khi giao một phần còn tính (`TestRevenue_Reversed`).
  - Đổi hàng tính cả hai vế như Nhanh (chủ shop quyết 25/12, đối số ở `../../luong-nhanh/tong-quan-bao-cao.md`): đơn thay thế (`order_type = exchange`) là dòng bán, phiếu đổi đã nhận là dòng trả (`TestRevenue_Exchange`). Cột Đơn đặt cũng gồm đơn thay thế.
  - Chạy nền cần khóa `revenue` riêng trong `report_runs` (migration 0826) và `ReportKey`. Chưa xuất Excel: yêu cầu `xlsx` trả 400.
  - Cột `cost`, `missing_cost` của `sales_lines`: NULL và 0 khi người xem thiếu `catalog.cost.read`. Hợp đồng cột ghi ở chú thích `salesLinesSQL`; gọi `checkSalesLines` trước.
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT (`model: opus`) → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR BC-3. Bán chạy

**Model:** Opus. **Tệp:** tạo `internal/modules/reporting/{sellers,sellers_dynsql}.go` và test; `openapi/openapi.yaml`; `internal/httpapi/handlers_reports_bestsellers.go` và test.

```go
type SellersParams struct { Period Period; Level, Sort, Dir string; CategoryIDs, WarehouseIDs []uuid.UUID; Q string; Limit, Offset int }
type SellerRow struct { ProductID uuid.UUID; VariantID *uuid.UUID; SKU, Name, Color, Size, Thumbnail string; OnHand *int64
	Sold, Returned, SoldAmount, ReturnedAmount, Discount, Revenue, Profit, MissingCost int64 }
func TopSellers(ctx context.Context, tx pgx.Tx, s DataScope, p SellersParams) (rows []SellerRow, total SellerRow, count int64, err error)
```

- API mới `listTopSellers`: `GET /api/v1/reports/sales/top-sellers`; quyền `report.best_sellers.read`, phạm vi Page theo `report.sales.read`. `getSalesBestSellers` giữ nguyên tới khi không màn nào dùng.
- Đọc `salesLinesSQL` của BC-2: hàng giao xong và hàng khách trả. SL bán hiển thị ở báo cáo = bán − trả; Tổng quan dùng `sold` và `returned` riêng.
- `Sort`: `quantity` (mặc định), `discount`, `revenue`, `profit`; bằng nhau thì theo SKU. `sort=profit` khi thiếu `catalog.cost.read` → 403.
- `OnHand` chỉ trả khi có `report.inventory.read` ở kho đang lọc. Tổng quan gọi `Limit` 10, 30, 50.

- [ ] **Bước 1: test thất bại.** `TestSellers_SumEqualsRevenue` (`rapid`: tổng Doanh thu, Lợi nhuận bằng BC-2 cùng kỳ; Chiết khấu bằng Chiết khấu + Tiêu điểm của BC-2). `TestSellers_ProductLevel` (3 size gộp một dòng). `TestSellers_ReturnOnly` (kỳ chỉ có trả → số âm). `TestSellers_Filters`, `TestSellers_SortStable` (đi hết trang không lặp), `TestSellersAPI_CostHidden`, `TestSellersAPI_StockHidden`.
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT (`model: opus`) → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR BC-4. Trạng thái; Kênh bán và nguồn

**Model:** Opus. **Tệp:** tạo `internal/modules/reporting/{status_matrix,status_matrix_dynsql,source_funnel,source_funnel_dynsql}.go` và test; `openapi/openapi.yaml`; tạo `internal/httpapi/handlers_reports_status.go` và test.

```go
type DateBasis string // created, handed_over, delivered
type MatrixParams struct { Period Period; Basis DateBasis; RowBy string; WarehouseIDs []uuid.UUID } // RowBy: day, month, warehouse, staff, channel
type StatusCell struct { Orders, Amount int64 }
type MatrixRow struct { Key, Label string; Cells map[string]StatusCell } // 17 khóa, đủ cả khóa 0
func StatusMatrix(ctx context.Context, tx pgx.Tx, s DataScope, p MatrixParams) (rows []MatrixRow, total MatrixRow, err error)
type FunnelRow struct { Channel string; SourceID *uuid.UUID; Label string; Created, Lost, Net, Delivered StatusCell }
func SourceFunnel(ctx context.Context, tx pgx.Tx, s DataScope, p FunnelParams) (rows []FunnelRow, total FunnelRow, err error)
type FunnelParams struct { Period Period; Basis DateBasis; WarehouseIDs, PageIDs, SourceIDs []uuid.UUID; Channels []string }
```

- Hàng khách trả (chủ shop 28/12): `getOrderSourceFunnel` trả thêm `createdReturns`, `deliveredReturns`; màn hình trừ vào cột Doanh thu (`groupRevenue`), các ô đơn giữ nguyên để khớp ma trận trạng thái. Test: `TestSourceFunnel_Returns`.
- API `getOrderStatusMatrix` (`GET /api/v1/reports/sales/status-matrix`), `getOrderSourceFunnel` (`GET /api/v1/reports/sales/source-funnel`); quyền `report.order_status.read` cho ma trận, `report.source.read` (phần nguồn) và `report.channel.read` (phần kênh) cho Kênh bán và nguồn, phạm vi Page theo `report.sales.read`.
- Chỉ đơn `ship`, chưa xóa. Tiền = `subtotal − discount_total`. Ngày: `created` theo `created_at`; `handed_over` theo lần đầu gửi hãng của vận đơn hiện hành; `delivered` theo lần giao xong cuối cùng (chủ shop chốt 25/12).
- Khóa cột trùng `StatusCol` ở `bao-cao-man-hinh.md`. Đơn đang gửi hãng tính ở nhãn trước đó; đơn đang yêu cầu hủy cũng vậy (`LabelBefore`). `transfer`, `return_confirm` luôn 0. Gộp cột rút gọn và tiền cột Tổng do màn làm.
- Kênh và nguồn: `Lost` = hủy + hoàn (cột Hủy và Chuyển hoàn của báo cáo Trạng thái); `Net` = `Created` − `Lost`.
- Mở danh sách từ một ô: thêm bộ lọc `reportColumn` và `dateBasis` cho `listOrders`, dùng chung điều kiện SQL với ma trận, như TQ-2.

- [ ] **Bước 1: test thất bại.** `TestStatusMatrix_AllColumns` (17 đơn mỗi cột một đơn). `TestStatusMatrix_Basis` (đơn tạo tháng 11, gửi và giao tháng 12). `TestStatusMatrix_TotalEqualsOverview` (`rapid`): basis `created`, tổng mọi cột bằng TQ-1, đúng điều đã đối trên Nhanh 24/12. `TestStatusMatrix_CellEqualsList`. `TestSourceFunnel_NetAndSources`. `TestStatusMatrix_Scope`. `TestStatusMatrix_ExplainNoSeqScan`.
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT (`model: opus`) → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR BC-5. Tồn kho: tìm theo tên, giá trị

**Model:** Sonnet. **Tệp:** `internal/modules/reporting/{stock,stock_dynsql}.go` và test; `openapi/openapi.yaml`; `internal/httpapi/handlers_reports_stock.go` và test.

- `getInventoryStock` thêm `search` (tên, SKU, mã vạch; không dấu vẫn ra), giữ `q` tiền tố SKU như cũ. Dòng thêm `saleValue`, `costValue` (chỉ khi có `catalog.cost.read`), cùng công thức với TQ-3. Dòng Tổng lấy từ `getInventoryStockTotals` với cùng bộ lọc.
- Bản chụp ngày cũ (`SourceSnapshot`) không có hai trường này, vì không biết giá ngày đó.

- [ ] **Bước 1: test thất bại.** `TestStock_SearchByName`, `TestStock_Values` (có một mã âm), `TestStock_SearchPagination`, `TestStockAPI_CostHidden`; `TestStockTotals_EqualsRows` thêm ca có `search`.
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT → commit → pull request → CI xanh → báo điều phối đánh ✅.
