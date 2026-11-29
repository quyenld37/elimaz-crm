# Task 587 — A1b API còn thiếu: doanh số theo giờ, bán chạy hôm nay có ảnh, còn bán theo size

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m5-website-flash-sale.md` (A1b không có trong tệp kế hoạch: phần còn thiếu của Task 576, mục "Việc phát hiện thêm" của `docs/tasks/task-576.md`; rà UI 29/11 vòng 2, mockup `docs/mockups/ux-2911/man-chinh.html` mục Tổng quan và Sản phẩm HV18). Loại việc (quy trình mục 3): A

## Ảnh hưởng

Phạm vi (QĐ-587-1): ba phần số liệu chỉ đọc + sửa hai test chập chờn Task 576 ghi lại. Không migration, không đường ghi.

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): chỉ THÊM. `reporting.DashboardReport` thêm `ByHour []HourRow`,
  `reporting.DashboardPrevious` thêm `ByHour` (struct literal có tên trường; chỗ dựng chỉ trong dashboard.go), kiểu mới
  `reporting.HourRow`. Mới ở `internal/queries`: `ItemKey`, `ItemExtra`, `ItemExtras` (ảnh + có thể bán của dòng bán
  chạy), `SizeStock`, `ProductSizeStock`, `ProductSizes` (còn bán được theo size). Chỗ dùng mới chỉ ở httpapi
  (`handlers_reports_dashboard.go`, `handlers_reports_bestsellers.go`, `handlers_lists.go`).
- Gói phụ thuộc ngược (go list): `internal/queries` ← httpapi, reporting, conversation/internal/templates (không dùng ký
  hiệu mới); `reporting` ← httpapi, cmd/crm (cmd/crm chỉ nối module).
- Operation OpenAPI bị chạm, oasdiff (chỉ thêm, không phá): `getSalesDashboard` (schema `SalesDashboardReport`,
  `SalesDashboardPrevious` thêm `byHour` không bắt buộc, schema mới `SalesDashboardHourRow`), `getSalesBestSellers`
  (tham số `warehouseId` không bắt buộc; `SalesBestSellerRow` thêm `cover`, `available` không bắt buộc), `listProducts`
  (`ProductListItem` thêm `sizes`, `colorCount` không bắt buộc, chỉ có khi gửi warehouseId; schema mới `ProductSizeStock`).
- Chỗ dùng trên màn hình: chưa màn nào dùng (Tổng quan mới M6, Sản phẩm M4 dùng sau); `console/src/api/**` sinh lại
  bằng `make gen`; màn hiện có không đổi (trường thêm vào, không bắt buộc); `npx tsc --noEmit`.
- Câu sqlc, bảng, pha migration: không migration, không câu sqlc. SQL dựng lúc chạy: `reporting/dashboard_dynsql.go`
  (nhánh theo giờ dùng `orderSetSelect` như theo ngày), `internal/queries/item_extras_dynsql.go`
  (`ItemExtras` và `ProductSizes` cùng tệp; thêm `ItemExtrasSQL`, `ProductSizesSQL` vào export_test.go). Chỉ đọc view công bố (`catalog.variants_v`, `catalog.product_images_v`,
  `inventory.stock_available_v`; tập đơn của reporting như cũ).
- Test có sẵn sửa: `checkDashboardAll` (httpapi) đếm 15 khóa thay 14 và đòi `byHour` (kỳ 1 ngày; hợp đồng thêm trường,
  không nới); `TestPersonalDataLogsRedacted` (customer) dò trong dòng log đã bỏ trường `time`;
  `TestRun_ImportWebsiteCommandLine` (cmd/crm) dò "0912 000" thay "0912" (vẫn bắt SĐT thô, dạng chuẩn hóa do "912000111").
- Test sẽ chạy: test mới `TestDashboard_ByHour` (reporting), `TestItemExtras`, `TestProductSizes`, ca EXPLAIN mới
  (queries: 2 ca trong TestPlansHaveNoSeqScan; reporting: ca "theo giờ" trong TestDashboard_ExplainNoSeqScan), `TestReportsBestSellers_Extras`, `TestListProductsAPI_Sizes`, `TestReportsDashboard_Ready` (httpapi); hai test
  chập chờn chạy lại `-count`; chạy lẻ bằng -run; cả gói ở ci-task. Không e2e.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md`; `reporting.dashboardDays`
  / `dayBranch` / `fillDays` (theo ngày), `orderSetSelect` (tập đơn của ô), `queries.OrderLineThumbs` (ảnh cùng màu
  rồi ảnh đầu), `queries.ListProducts` (cột available của kho), `catalog.ResolveImages`, `thumbnailsOut`/`imageVariantsOut`
  (đổi ảnh sang gen), `canAt` (quyền kho), `webcatalog` (size của website).
- Dùng lại / viết mới vì: theo giờ dùng lại `orderSetSelect` + `dashboardQuery` (cùng tập Active của ô Doanh số, cùng
  phạm vi Page), viết `hourBranch` cạnh `dayBranch` (khác biểu thức nhóm); ảnh: cùng quy tắc chọn ảnh với
  `orderThumbsSQL` (QĐ-576-9) nhưng khóa là biến thể/mẫu thay vì dòng đơn — viết câu mới trong `ItemExtras`, có thể bán
  của mức mẫu cùng định nghĩa cột `available` của `ListProducts` (tổng mọi biến thể ở kho); đổi ảnh sang gen dùng lại
  `catalog.ResolveImages` + `imageVariantsOut`. Size: `webcatalog` đọc mọi người bán, theo ngưỡng của website — viết
  mới `ProductSizes` theo người bán, theo kho, thứ tự size theo `position` nhỏ nhất (như website hiện size).

## Soát thiết kế

- 5.1 Chủ dữ liệu: không dữ liệu mới. Theo giờ: reporting (cùng tập đơn của tổng quan); ảnh, có thể bán, size:
  `internal/queries` (gói đọc ghép view, spec 04 mục 3); lớp HTTP ghép vào kết quả bán chạy.
- 5.2 Không ghi bảng module khác: không có đường ghi.
- 5.3 Đọc qua view: chỉ `*_v`.
- 5.4, 5.5, 5.6: không áp dụng: chỉ đọc, không việc nền mới, không gọi ra ngoài. (Bán chạy chạy nền: phần ảnh/có thể
  bán chỉ ghép ở GET tại chỗ, kết quả nền giữ như cũ — QĐ-587-3.)
- 5.7 Ngữ cảnh shop: mọi câu trong `tenancy.WithTenant` (runReport, readAsDefaultSeller); lọc `seller_id` người bán
  mặc định; theo giờ dùng đúng DataScope (Page) của tổng quan; test tenant khác, người bán khác.
- 5.8 Nghiệp vụ không biết HTTP: reporting/queries trả kiểu Go; đổi sang gen ở httpapi.
- 5.9 Đường ghi: không có.
- 5.10, 5.11: không áp dụng (không Valkey, không thư viện mới).
- 5.12 Module mẫu: dynsql có `_dynsql_test.go` trên PostgreSQL thật; handler mỏng.
- 6.1–6.4: không áp dụng: chỉ đọc, không khóa.
- 6.5 Mức cách ly: bán chạy đọc ảnh/tồn trong transaction đọc thứ hai sau báo cáo (READ COMMITTED, lệch vài mili giây
  chấp nhận được với số hiển thị).
- 6.6–6.8: không áp dụng.
- 6.9 Treo lâu: EXPLAIN không Seq Scan bảng lớn (đơn) cho câu theo giờ (như ca theo ngày); `ItemExtras`/`ProductSizes`
  chỉ đọc theo khóa (≤ 500 dòng bán chạy, ≤ 100 mẫu một trang) qua index của biến thể theo mẫu, số dư theo biến thể.
- 6.10 Tiền: `int64` đồng, `coalesce(sum, 0)`; giờ không đơn = 0 (đủ 24 dòng).
- 6.11 Quy luật: tổng 24 giờ = ô Active của kỳ (cả kỳ trước); có thể bán mức mẫu = cột available của listProducts cùng
  kho; tổng size của mẫu ≤ available của mẫu (bằng khi mọi biến thể đang bán).
- 6.12 Dữ liệu cá nhân: không log mới; số liệu không có SĐT.
- 6.13 Quyền: bán chạy giữ `report.sales.read`; `warehouseId` thêm cần `inventory.read` ở kho đó (thiếu → 403 như
  listProducts); ảnh mẫu không cần quyền thêm (tên mẫu đã có trong báo cáo). Sizes theo đúng quyền kho của listProducts.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Theo giờ: kỳ 1 ngày đủ 24 giờ VN, tổng = Active (cả hôm qua trong previous), biên 8:59:59 → giờ 8, 23:59:59 → giờ 23, 0:00 ngày sau ngoài kỳ; phạm vi Page P1 chỉ đơn của P1; kỳ 2 ngày không có ByHour | `TestDashboard_ByHour` | `go test -count=1 -run '^(TestDashboard_ByHour\|TestDashboard_Previous\|TestDashboard_NineOrders\|TestDashboard_JSONShape)$' ./internal/modules/reporting/` | `ok elimaz.com.vn/crm/internal/modules/reporting 1.170s` |
| EXPLAIN câu theo giờ trên 100.000 đơn không Seq Scan | `TestDashboard_ExplainNoSeqScan` (thêm ca "theo giờ") | ci-task (run 46244718260) | test (1–6) success |
| Ảnh + có thể bán dòng bán chạy: ảnh cùng màu trước ảnh đầu, mức mẫu ảnh đầu, có thể bán đúng kho (kho khác không cộng, âm giữ, chưa số dư 0), mức mẫu = available của ListProducts, không kho → nil, người bán khác/tenant khác không có | `TestItemExtras` | `go test -count=1 -run '^(TestItemExtras\|TestProductSizes\|TestPlansHaveNoSeqScan)$' ./internal/queries/` | `ok elimaz.com.vn/crm/internal/queries 28.516s` |
| Size: cộng màu cùng size, thứ tự position, ngừng bán không có, số màu, kho khác, người bán khác/tenant khác không có | `TestProductSizes` | như trên | như trên |
| EXPLAIN ảnh/tồn bán chạy, size theo mẫu (50 mẫu / 10.000 mẫu) không Seq Scan | `TestPlansHaveNoSeqScan` (2 ca mới, `extraPlanCases`) | như trên; ci-task | ci lần 1 đỏ "còn bán theo size" (Seq Scan với `= ANY`) → đổi sang LATERAL theo mẫu; lần 2 xanh |
| HTTP bán chạy: cover khi không kho, không available; warehouseId có quyền → available sku/product; kho không quyền, chỉ report.sales.read → 403 | `TestReportsBestSellers_Extras` | `go test -count=1 -run '^(TestReportsBestSellers_Extras\|TestListProductsAPI_Sizes\|TestReportsDashboard_Ready)$' ./internal/httpapi/` | `--- PASS` cả 3, `ok elimaz.com.vn/crm/internal/httpapi 2.403s` |
| HTTP listProducts sizes/colorCount khi có kho (S1=2, S2=9, S3=0; ngừng bán không có), không kho không có | `TestListProductsAPI_Sizes` | như trên | như trên |
| HTTP dashboard có byHour 24 dòng và previous.byHour 24 (15 khóa) | `TestReportsDashboard_Ready` (checkDashboardAll) | như trên | như trên |
| Test chập chờn đã sửa | `TestPersonalDataLogsRedacted`, `TestRun_ImportWebsiteCommandLine` | `go test -count=5 -run '^TestPersonalDataLogsRedacted$' ./internal/modules/customer/`; cmd/crm ở ci-task | `ok … customer 0.699s`; ci-task xanh (cmd/crm -race) |
| Cổng kiểm của task (sau khi gộp main 74138341) | ci-task | ci-task.sh (từ xa, github) | lần 1 đỏ (funlen, gci, gofumpt, gocognit, nolintlint, jscpd 1 đoạn trùng đầu test với handlers_reports_stock_test, EXPLAIN size) → đã sửa; lần 2 `CI-TASK XANH` run 46244718260 |
| Mã sinh khớp, console biên dịch | — | `make gen`; `cd console && npx tsc --noEmit` | gen thoát 0, tsc thoát 0 |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- A1b không có tệp kế hoạch; phạm vi lấy từ "Việc phát hiện thêm" của Task 576 và mockup ux-2911 (Tổng quan, Sản
  phẩm HV18).
- Thêm `colorCount` cạnh `sizes` (mockup HV18 ghi "2 màu" dưới các ô size).

## Quyết định thay chủ shop

- QĐ-587-1 Phạm vi: không route mới; thêm trường vào ba route có sẵn (getSalesDashboard `byHour`, getSalesBestSellers
  `cover`/`available` + tham số `warehouseId`, listProducts `sizes`/`colorCount`). Khác: route "Tổng quan hôm nay" gom
  mọi số — bỏ, màn Tổng quan đã gọi dashboard + best-sellers.
- QĐ-587-2 Doanh số theo giờ = đơn lên chưa hủy theo giờ lên đơn (giờ VN), cùng tập với ô Doanh số (`active`) để tổng
  24 giờ bằng số to; chỉ khi kỳ một ngày, kèm hôm qua trong `previous.byHour` (mockup "hôm nay ┄ hôm qua"); kỳ nhiều
  ngày dùng `byDay` có sẵn (mockup: "7 ngày/tháng thì theo ngày"). Khác: theo giờ giao thành công — bỏ, không khớp số to.
- QĐ-587-3 "Còn bán được" của bán chạy = có thể bán ở MỘT kho do màn gửi (`warehouseId`, cần inventory.read ở kho đó;
  thiếu → 403 như listProducts); mức mẫu cùng định nghĩa cột `available` của listProducts (một con số giữa hai màn).
  Ảnh: cùng quy tắc ảnh món của đơn (QĐ-576-9). Hai trường chỉ có ở bản xem tại chỗ (GET); kết quả chạy nền giữ như cũ
  (báo cáo bán chạy nhiều ngày ít khi cần ảnh). Khác: cộng mọi kho người xem đọc được — bỏ: số không khớp màn Sản phẩm
  vốn theo một kho.
- QĐ-587-4 Size: chỉ biến thể đang bán (variant_status active), cộng mọi màu cùng size, thứ tự theo `position` nhỏ nhất
  (như website); size chưa có số dư ở kho = 0 (màn gạch ngang); chỉ khi gửi warehouseId. Viền đỏ ≤ 2 do màn so với
  `LowStockMax` (2).
- QĐ-587-5 Hai test chập chờn: dò sau khi bỏ trường `time` của dòng log (customer) và dò "0912 000" thay "0912"
  (cmd/crm) — giữ nguyên độ chặt với SĐT thật (dạng chuẩn hóa vẫn dò bằng "912000111"), không nới test.

## Việc phát hiện thêm

(không có)

## E2E viết sẵn, chưa chạy

(không có: task không có e2e)

## Reviewer

Kết luận: ĐẠT — không phát hiện phải sửa. Reviewer kiểm: mọi ký hiệu, tệp khớp mục Ảnh hưởng; theo giờ dùng lại orderSetSelect
cùng DataScope (phạm vi Page đúng), giờ VN như dayBranch; ItemExtras/ProductSizes chỉ đọc view, lọc seller_id; canAt
inventory.read trước runReport, kết quả chạy nền không ghép; biến trong hàm RetryTx gán lại mỗi lượt; checkDashboardAll chặt
hơn; hai test chập chờn không nới (SĐT thô và dạng chuẩn hóa vẫn bị dò). Ghi chú không bắt buộc (không sửa): bằng chứng
EXPLAIN reporting và cmd/crm dẫn ci-task run 46244718260 thay vì trích dòng PASS; ảnh bìa trả cho người chỉ có
report.sales.read là quyết định có ghi (6.13).
