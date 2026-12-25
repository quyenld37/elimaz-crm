# Tổng quan, phần máy chủ (việc 5): plan kỹ thuật

> **Cho phiên code:** mỗi mục "PR" là một nhánh và một pull request. Làm lần lượt, bước nào xong đánh dấu `- [x]`.
> Đọc trước: `luat-chung-3-module.md`. Tiến độ ghi ở `tien-do-cac-module-con-lai.md`. Tên hàm lấy từ `main` ngày 25/12: trước khi code đọc lại, khác thì theo mã.

**Mục tiêu:** máy chủ có đủ số để màn Tổng quan bỏ `pendingApi.ts`, và số bấm vào luôn bằng số đơn mở ra.

**Cách làm:** thêm API mới, giữ nguyên `getSalesDashboard` cho nơi đang dùng. Câu SQL theo khuôn `*_dynsql.go` của `internal/modules/reporting`. Bán chạy dùng chung API với Báo cáo (BC-3), không làm hai lần.

**Công nghệ:** Go, pgx v5, sqlc, ogen, goose, PostgreSQL 18. Không thêm thư viện.

**Spec:** `docs/plan/tong-quan.md` việc 5 và "Rà 24/12"; `docs/luong-nhanh/tong-quan-bao-cao.md`. **Làn:** B.

## Chỗ dễ sai, người soát xem kỹ

1. Đơn hủy, đơn hoàn bị trừ khỏi Doanh thu: Nhanh không trừ. Test: `TestOverview_CountsCancelled` (TQ-1).
2. Đơn trả, đơn đổi, đơn đã xóa bị cộng vào. Test: `TestOverview_OnlyShipOrders` (TQ-1).
3. Đơn tạo 23:30 giờ Việt Nam rơi sang ngày khác vì tính theo UTC. Test: `TestOverview_VietnamDay` (TQ-1).
4. Số trên ô và số đơn trong danh sách lệch nhau. Test: `TestStatusGroup_CountEqualsList` (TQ-2).
5. Người chỉ xem được một Page hay một kho thấy số của cả shop. Test: `TestOverview_Scope`, `TestStockTotals_Scope` (TQ-1, TQ-3).

## Thứ tự và cổng chặn

| PR | Việc | Khối nào chờ | Cổng |
|---|---|---|---|
| TQ-1 | Số theo kênh, theo ngày, so kỳ trước | Bảng Kênh bán, biểu đồ | Không |
| TQ-2 | Đếm và lọc đơn theo nhóm trạng thái | Khối Đơn hàng | Không. Đơn hàng PR 6 cũng thêm lọc `orderType`: ai làm trước thì người sau dùng lại |
| TQ-3 | Tổng tồn, giá trị tồn | Khối Tồn kho; dòng Tổng báo cáo Tồn kho | SP-2 (`variant_costs_v`, quyền giá) |
| BC-3 | Bán chạy | Khối Bán chạy | Ở `bao-cao-may-chu.md` |

**TQ-4 (thêm 25/12, chủ shop yêu cầu hiện Lợi nhuận, %DT).** Làm sau khi KHO-2 (giá vốn bình quân) gộp. `getSalesOverview`: mỗi bộ số `now`, `previous` thêm `profit` (Doanh thu trừ số lượng × giá vốn bình quân, trên cùng tập đơn với `revenue`, kể cả đơn chưa xuất kho) và `missingCost` (số dòng hàng chưa có giá vốn, không trừ vào `profit`). Chưa dòng nào có giá vốn: `profit` là null. Thiếu `catalog.cost.read`: không trả hai khóa này, như KHO-2. Test trước: số viết tay, thiếu giá vốn, thiếu quyền, tổng bằng cộng các kênh. Model Opus, `reviewer` ĐẠT mới mở pull request.

---

## PR TQ-1. Số theo kênh, theo ngày

**Model:** Opus. **Tệp:** tạo `internal/modules/reporting/{overview,overview_dynsql}.go`, `overview_dynsql_test.go`; `openapi/openapi.yaml`; tạo `internal/httpapi/handlers_reports_overview.go` và test.

```go
type OverviewParams struct { Period Period; WarehouseIDs []uuid.UUID } // rỗng: mọi kho
type OverviewTrio struct { Revenue, Orders, Items int64 }
type OverviewChannel struct { Channel string; Now, Previous OverviewTrio }
type OverviewDay struct { Date, Channel string; Revenue, Orders int64 }
type Overview struct { Total OverviewChannel; Channels []OverviewChannel; Days []OverviewDay }
func SalesOverview(ctx context.Context, tx pgx.Tx, s DataScope, p OverviewParams) (Overview, error)
```

- API `getSalesOverview`: `GET /api/v1/reports/sales/overview`, tham số `from`, `to`, `warehouseIds`; quyền `report.sales.read`; ngày sai, `from` sau `to`, quá 366 ngày → lỗi sẵn có của `ParsePeriod`.
- Tập đơn: `order_type = 'ship'`, chưa xóa, **`created_at`** trong kỳ theo giờ `Asia/Ho_Chi_Minh`, **mọi trạng thái**. Không dùng `MetricPlacedActive`, không dùng mốc lịch sử `placed` của `anchorSQL`: đó là "đã lên, chưa hủy".
- Doanh thu = `subtotal − discount_total`, không gồm phí ship. Items = tổng số lượng dòng đơn.
- Kỳ trước: `PreviousPeriod`, cùng số ngày. Riêng Tháng này, Tháng trước, Tuần: màn gửi khoảng ngày, kỳ trước vẫn là số ngày bằng nhau liền trước.
- Kênh theo `channelOrder`; kênh không có đơn vẫn trả dòng 0, `unknown` chỉ trả khi có số. Ngày trống không trả, màn tự điền 0.

- [ ] **Bước 1: test thất bại.**
  - `TestOverview_CountsCancelled`: 5 đơn 100.000đ (Mới, Thành công, Đã hủy, Đã hoàn, Chờ xác nhận) → 5 đơn, 500.000đ.
  - `TestOverview_OnlyShipOrders`: thêm một đơn `exchange`, một `customer_return`, một đã xóa → vẫn 5 đơn.
  - `TestOverview_VietnamDay`: đơn 23:30 ngày 24 và 00:10 ngày 25 giờ Việt Nam → mỗi ngày một đơn.
  - `TestOverview_Previous`: kỳ 7 ngày; đơn đúng biên hai đầu nằm đúng kỳ; tập rỗng ra 0, không NULL.
  - `TestOverview_DaysSumToTotal` (`rapid`): tổng các ngày = tổng các kênh = Tổng.
  - `TestOverview_Scope`: một Page; không grant; một kho qua `warehouseIds`.
  - `TestOverview_ExplainNoSeqScan` theo khuôn `TestDashboard_ExplainNoSeqScan`; thiếu index thì thêm migration index.
  - `TestReportsAPI_Overview`: 200, 400, 403.
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT (`model: opus`) → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR TQ-2. Đếm và lọc đơn theo nhóm trạng thái

**Model:** Sonnet. **Tệp:** `internal/queries/orderview/nhanh.go` và test; `internal/queries/{orders,order_counts}_dynsql.go` và test; `openapi/openapi.yaml`; handler của `listOrders`, `countOrders` và test.

```go
type StatusGroup string // new, packing, shipping, cancelled_returned
func StatusGroupOf(a Axes, cancelKind string) StatusGroup // "" khi không thuộc nhóm nào
```

| Nhóm | Nhãn CRM |
|---|---|
| `new` | `new`, `awaiting_discount_approval` (đơn cũ) |
| `packing` | `confirmed`, `packing`, `packed`, `sending` |
| `shipping` | `awaiting_pickup`, `shipping` |
| `cancelled_returned` | `cancelled` trừ kiểu hủy `out_of_stock`; `returning`; `returned` |
| Không nhóm | `draft`, `awaiting_customer`, `out_of_stock`, `delivery_failed`, `delivered`, hủy kiểu `out_of_stock` |

`cancel_requested` tính theo `LabelBefore`, vì trên Nhanh đơn đó còn ở trạng thái cũ.

- Hàm này **khác** `GroupLabels` (nhóm tab của danh sách, chủ shop chốt 14/12); không sửa `GroupLabels`.
- `listOrders`, `countOrders` thêm `statusGroup`, `orderType`. `countOrders` trả thêm `statusGroups` khi có `createdFrom`. Một điều kiện SQL dùng cho cả hai API.

- [ ] **Bước 1: test thất bại.** `TestStatusGroupOf_Table` (đủ 17 nhãn, 4 kiểu hủy, `cancel_requested` từ hai chỗ). `TestStatusGroup_CountEqualsList`: 40 đơn đủ nhãn, từng nhóm: số đếm = số dòng đi hết các trang. `TestStatusGroup_SQLMatchesGo` (`rapid`): điều kiện SQL và `StatusGroupOf` cho cùng kết quả. `TestOrderAPI_StatusGroup`: giá trị lạ → 400.
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT → commit → pull request → CI xanh → báo điều phối đánh ✅.

## PR TQ-3. Tổng tồn và giá trị tồn

**Model:** Opus. **Cổng:** SP-2 đã gộp. **Tệp:** tạo `internal/modules/reporting/{stock_totals,stock_totals_dynsql}.go` và test; `openapi/openapi.yaml`; `internal/httpapi/handlers_reports_stock.go` và test.

```go
type StockTotals struct { Quantity, Held, InTransit, Available, SaleValue int64; CostValue *int64; MissingCost int64 }
func InventoryTotals(ctx context.Context, tx pgx.Tx, s DataScope, f StockTotalsFilter, seeCost bool) (StockTotals, error)
type StockTotalsFilter struct { WarehouseIDs []uuid.UUID; Q string; ProductID *uuid.UUID }
```

- API `getInventoryStockTotals`: `GET /api/v1/reports/inventory/stock/totals`, quyền `report.inventory.read`. Thiếu `catalog.cost.read` thì không có khóa `costValue`, `missingCost`.
- Giá trị = **Có thể bán** × giá, đúng cách báo cáo Tồn kho của Nhanh ghi. Khối Tổng quan của Nhanh nhân với Tồn hay Có thể bán thì chưa đối: đối lúc nối API, lệch thì báo chủ shop trước khi đổi. Số đo 25/12 trên Nhanh: báo cáo "Tồn có thể bán" thành tiền 7.507.419.000, "Tổng tồn" thành tiền 8.558.117.000; khối Tồn kho ở Tổng quan theo giá bán 8.126.383.000, tức Tổng quan của Nhanh dùng cách khác báo cáo, cách nào thì chưa rõ, đối lúc nối API.
- Biến thể chưa có giá vốn: không cộng, đếm vào `missingCost`. Có thể bán ≤ 0: không tính thành tiền, không đếm thiếu giá vốn (đổi 25/12 ở PR BC-5: chủ shop chọn theo Nhanh, trang Nhanh ghi "Nếu số có thể bán <= 0 thì không tính giá trị thành tiền").

- [ ] **Bước 1: test thất bại.** `TestStockTotals_Values` (hai kho, một mã âm, một mã thiếu giá vốn; số viết tay). `TestStockTotals_Scope`. `TestStockTotals_Empty` → 0. `TestStockTotals_NoCostPermission`: phản hồi không chứa chuỗi `costValue`. `TestStockTotals_EqualsRows` (`rapid`): bằng tổng mọi dòng của `getInventoryStock`.
- [ ] **Bước 2:** vet → sửa → `make gen` → `go build ./...` → reviewer ĐẠT (`model: opus`) → commit → pull request → CI xanh → báo điều phối đánh ✅.
