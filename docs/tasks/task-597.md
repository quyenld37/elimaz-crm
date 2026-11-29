# Task 597 — Tồn kho: ô tóm tắt, lọc nhanh có số, ảnh mẫu (API + màn)

Kế hoạch: không có trong PLAN; phần còn thiếu của Task 572 (rà UI 29/11, mockup `docs/mockups/ux-2911/man-chinh.html` mục 6, HV18; "Việc phát hiện thêm" của `docs/tasks/task-572.md`). Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): `queries.BalanceFilter` thêm trường `Stock` (thêm, không đổi cũ; tham chiếu: handlers_lists.go, balances_dynsql_test.go, explain_test.go). `queries.BalanceRow` thêm trường `ProductID` (cột thứ 2 của SELECT, quét bằng `RowToStructByPos`; không có struct literal `BalanceRow{` nào ở nơi khác). Mới: `queries.BalanceCounts`/`BalanceCountsResult`, `queries.BalanceProducts`/`BalanceProductTotals`, hằng `BalanceStockLow`, `BalanceStockOut`. Handler mới `CountBalances` (gen.Handler, `handlers_counts.go`); `ListBalances` (`handlers_lists.go`) đọc thêm tổng theo mẫu và ảnh bìa; `productCovers` tách phần giải ảnh ra `coverRefs`/`resolveCovers`/`coverOut` dùng chung (1 nơi gọi: ListProducts).
- Gói phụ thuộc ngược (go list): `internal/queries` ← `internal/httpapi`, `cmd/crm`, `internal/httpapi/web`, `internal/modules/order`, `reporting`… (chỉ thêm ký hiệu, không đổi chữ ký cũ).
- Operation OpenAPI bị chạm, oasdiff: `listBalances` thêm tham số tùy chọn `stock` (low, out), `BalancePage` thêm trường tùy chọn `products` (tổng theo mẫu + ảnh bìa); operation mới `countBalances` GET `/api/v1/inventory/balances/counts` (inventory.read ở kho). Chỉ thêm → oasdiff không phá vỡ.
- Chỗ dùng trên màn hình: `console/src/screens/inventory/Balances.tsx` (+ test), `stockRules.ts` (+ test: `groupByProduct` thêm tham số tùy chọn `products`, `ProductGroup` thêm `variantCount`, `cover`; chỉ Balances dùng); thành phần mới `StatTile`, `StatTiles` ở `console/src/ui/Display.tsx` (+ `index.ts`, `ui.css`, `Display.test.tsx`, mục trong `screens/bo-component/ComponentGallery.tsx`); dùng lại `coverUrl` của `screens/products/productRules.ts`. Các màn khác dùng `listBalances` (DocumentEdit, Stocktake, VariantPicker, documentsTestkit, orderTestkit) chỉ đọc `items`, không đổi.
- Câu sqlc, bảng, pha migration: không sqlc, không migration; SQL động trong `internal/queries/balances_dynsql.go` (+ `_dynsql_test.go`), đọc view `inventory.stock_available_v`, `catalog.variants_v`, `catalog.product_images_v`.
- Test sẽ chạy: `go test -run 'TestProducts/Balances|TestPlansHaveNoSeqScan' ./internal/queries/`, test handler mới trong `internal/httpapi` (-run lẻ), `cd console && npx vitest run src/screens/inventory`, tsc, eslint; cả gói ở ci-task.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md`; `queries.ProductCounts`, `stockCond`, `LowStockMax`, `LowStockVariants` (Task 576, đếm theo mẫu/nhiều kho), `productCovers` + `catalog.ResolveImages` (ảnh bìa của listProducts), `productSizesSQL` (LATERAL theo mẫu), `canAt`, `readAsDefaultSeller`; console: `ui/` (StatGrid/Stat? kiểm ở Display, FilterBar, Choice chip lọc), `ProductThumb`.
- Dùng lại / viết mới vì: dùng lại `LowStockMax` (cùng ngưỡng "sắp hết" ≤ 2), `catalog.ResolveImages` qua `productCovers`-kiểu (tách hàm nhận danh sách ảnh để dùng chung cho hai danh sách), `canAt`, `readAsDefaultSeller`, `ProductThumb`, thành phần lọc/ô số của `ui/`. Viết mới điều kiện lọc theo **mã ở một kho** (`balanceStockCond`) vì `stockCond` là theo **mẫu** (EXISTS trên biến thể) — khác đơn vị đếm; một nguồn cho cả lọc `stock` của listBalances và số đếm countBalances.

## Soát thiết kế

- 5.1 chủ dữ liệu: không thêm dữ liệu; số dư thuộc inventory, mẫu/ảnh thuộc catalog. 5.2 không ghi gì. 5.3 chỉ đọc view `inventory.stock_available_v`, `catalog.variants_v`, `catalog.product_images_v` (gói đọc `internal/queries`, như listBalances). 5.4–5.6 không áp dụng: chỉ đọc. 5.7 mọi câu trong `tenancy.WithTenant` (readAsDefaultSeller), có `seller_id` + `warehouse_id`; test tenant khác, người bán khác, kho khác ra 0. 5.8 handler mỏng trong httpapi, SQL trong queries. 5.9 không có đường ghi; operation mới khai `x-permission: inventory.read`, handler kiểm thêm quyền đúng kho `canAt` (như listBalances). 5.10, 5.11 không áp dụng. 5.12 theo mẫu `*_dynsql.go` + test PostgreSQL thật + EXPLAIN trên fixture 50.000 biến thể.
- 6.1–6.4, 6.6–6.8, 6.10, 6.11 không áp dụng: chỉ đọc, không ghi, không tiền, không hàng đợi. 6.5 READ COMMITTED mặc định; các câu đọc trong cùng một transaction nên trang và tổng theo mẫu cùng một ảnh chụp mỗi câu (lệch nhỏ giữa câu chấp nhận: số liệu hiển thị, tự làm mới). 6.9 TxAPI (statement 5 s); câu đếm cả kho đi theo index `stock_balances_warehouse`, EXPLAIN không Seq Scan bảng lớn. 6.12 không có dữ liệu cá nhân (q không ghi log như cũ). 6.13 mặc định từ chối: thiếu inventory.read ở kho → 403 (test), kho người khác không thấy.

## Quyết định thay chủ shop

- QĐ-597-1 "Nhãn lọc nhanh có số" của màn Tồn kho: 4 thẻ `Tabs` (Tất cả, Sắp hết, Hết hàng, Thiếu so với phần giữ) như CouponList (Task 573); bỏ nút bật/tắt "Thiếu so với phần giữ" cũ (thay bằng thẻ, cùng onlyShort=true). Ô "Hết hàng" và ô "Thiếu" bấm vào là lọc (mockup: "bấm vào là lọc"), bấm lại ô đang lọc thì bỏ lọc. Nhãn lọc nhanh của màn Sản phẩm đã có API ở Task 576, không thuộc task này. Phương án khác: chỉ có ô, không có thẻ (ít số đếm hơn mockup chữ).
- QĐ-597-2 Định nghĩa (đơn vị là MÃ có dòng số dư ở kho, như listBalances): Có thể bán = tổng cái và số mã ĐANG BÁN (`sellable`) có thể bán > 0; Tạm giữ cho đơn = tổng held mọi mã; Sắp hết = mã đang bán còn 1–2 cái (cùng `LowStockMax` của Task 576); Hết hàng = mã đang bán có thể bán đúng 0 (âm tính riêng ở Thiếu, hai tập không chồng); Thiếu = mọi mã âm (như onlyShort). Mã ngừng bán không tính ở Có thể bán/Sắp hết/Hết hàng. Câu đếm cộng mọi mã của kho nên với kho chiếm gần hết bảng (fixture 50.000/50.000) PostgreSQL chọn đọc tuần tự — đó là kế hoạch đúng cho phép cộng cả kho (index không rẻ hơn); EXPLAIN kiểm ca kho nhỏ trong bảng lớn phải đi index, không đọc cả bảng. Phương án khác: bảng đếm sẵn cập nhật theo sổ (thêm migration, ghi trong đường tồn kho rủi ro cao) — không đáng ở cỡ shop (vài nghìn mã).
- QĐ-597-3 Số cộng theo mẫu tính trên toàn bộ: thêm `products` vào BalancePage (route sẵn có) — mỗi mẫu có mặt ở trang một dòng tổng của MỌI mã của mẫu ở kho (không theo lọc, không theo trang) kèm ảnh bìa; mở ▸ vẫn chỉ hiện các mã đã tải, dòng mẫu ghi "N mã · đã tải K" khi chưa đủ. Bỏ dòng nhắc "Số cộng theo mẫu chỉ tính các mã đã tải" của Task 572. Phương án khác: phân trang theo mẫu (route mới, đổi cách tải "Tải thêm").
- QĐ-597-4 Tham số mới `stock` (low, out) của listBalances; giữ `onlyShort` cho "Thiếu" (không phá hợp đồng, một cách cho mỗi lọc); gửi cả hai → 400 invalid_input.
- QĐ-597-5 Ô tóm tắt là thành phần mới `StatTile`/`StatTiles` trong `console/src/ui/` (luật "màn chỉ dùng ui/"), có test và mục trong trang Bộ component; theo khối `.stat` của mockup bộ component. Nhãn ô thứ hai "Tạm giữ cho đơn" (mockup ghi "Đang giữ cho đơn"; cột đã đổi tên "Tạm giữ" ở Task 572 N2).
- QĐ-597-6 "Transaction chỉ đọc": nền tảng chưa có chế độ READ ONLY cho TxOptions; dùng `readAsDefaultSeller` (một transaction TxAPI chỉ có câu SELECT), như listBalances.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Số ô tóm tắt + nhãn trên cả kho, ranh giới sắp hết/hết/thiếu, mã ngừng bán không tính, kho/người bán/tenant khác | `TestBalanceCountsAndStockFilters` (`checkBalanceCounts`, `checkBalanceFilters`) | `go test -count=1 -run '^(TestBalanceCountsAndStockFilters|TestBalanceProducts)$' ./internal/queries/` | `ok elimaz.com.vn/crm/internal/queries 4.655s` |
| Lọc stock=low/out/onlyShort đúng mã; lọc lạ, stock cùng onlyShort → ErrInvalidInput | `TestBalanceCountsAndStockFilters` | như trên | qua |
| Tổng theo mẫu cộng mọi mã của mẫu ở kho, số mã âm, ngừng bán, ảnh bìa đứng đầu, kho/tenant khác | `TestBalanceProducts` (`checkProductTotals`) | như trên | qua |
| EXPLAIN không Seq Scan: tồn sắp hết, tổng theo mẫu, đếm tồn kho nhỏ trong bảng 50.000 mã (QĐ-597-2) | `TestPlansHaveNoSeqScan/tồn_sắp_hết`, `/tồn_theo_mẫu`, `/đếm_tồn_kho_nhỏ` | `go test -count=1 -v -run '^TestPlansHaveNoSeqScan$' ./internal/queries/` | 18 ca PASS |
| HTTP: 403 thiếu quyền/kho khác, số đúng, stock=low, 400 stock+onlyShort và stock lạ, products trang 1 dòng cộng đủ 3 mã + cover, tenant B 0 | `TestCountsAPI_Balances` | `go test -count=1 -run '^(TestCountsAPI_Balances|TestListBalancesAPI|TestCountsAPI_Products|TestListsAPI)$' ./internal/httpapi/` | `--- PASS: TestCountsAPI_Balances`, ok |
| Màn: 4 ô, nhãn lọc có số, bấm ô lọc/bỏ lọc, lỗi số có Thử lại, đang tải không vẽ 0, dòng mẫu dùng tổng máy chủ + ảnh | `Balances.test.tsx` (16 test) | `cd console && npx vitest run src/screens/inventory/Balances.test.tsx` | `Tests 16 passed (16)` |
| groupByProduct dùng tổng máy chủ; StatTile | `stockRules.test.ts`, `Display.test.tsx` "StatTile" | `npx vitest run src/screens/inventory src/ui src/screens/bo-component` | 41 tệp qua |
| Kiểu, lint | tsc, eslint | `npx tsc --noEmit`; `npx eslint <tệp sửa>` | không lỗi |
| Cổng tĩnh + test gói bị ảnh hưởng | ci-task lần 2 | ci-task | `CI-TASK XANH`, run 46278266297 (lần 1 đỏ: gocognit, jscpd → đã tách hàm) |

## Test bị xóa hoặc tắt

- `Balances.test.tsx` › "còn trang sau: theo mẫu có dòng nhắc số cộng chỉ tính mã đã tải; theo mã thì không": xóa vì QĐ-597-3 bỏ dòng nhắc đó (số cộng theo mẫu nay là tổng của máy chủ trên mọi mã). Thay bằng assertion ngược trong test mới "dòng mẫu dùng tổng của máy chủ…" (`queryByText(/Số cộng theo mẫu chỉ tính/)` phải null).

## Khác kế hoạch

- Task không có trong PLAN (phần còn thiếu của Task 572, giao 29/11).
- Gom ảnh bìa: tách `coverRefs` + `resolveCovers` khỏi `productCovers` (handlers_lists.go) để listProducts và listBalances dùng chung một lời gọi `catalog.ResolveImages`; thay đổi cấu trúc nhỏ nằm chung commit với hành vi (hành vi listProducts không đổi, test TestListsAPI qua).

E2E viết sẵn, chưa chạy: không có (luật chủ shop 28/11: không Playwright).

## Việc phát hiện thêm

- Màn Tồn kho khi đang lọc Sắp hết/Hết hàng: dòng mẫu hiện "N mã · đã tải K" (N là mọi mã của mẫu, K là mã khớp lọc đã tải) dù đã tải hết mã khớp lọc; chữ "đã tải" dễ hiểu nhầm, nên đổi chữ khi đang lọc (reviewer Task 597, ghi chú không bắt buộc).
- `screens/reports/Dashboard.tsx` có ô KPI riêng (`Kpi`, class `kpi`); nên chuyển sang `StatTile` của ui/ khi chuyển màn Báo cáo.
- Nền tảng chưa có transaction READ ONLY (`db.TxOptions`); nếu muốn ép chỉ đọc ở mọi route GET thì cần task riêng.

## Reviewer

Kết luận: ĐẠT

- Lượt 1: CẦN SỬA, một phát hiện ở tệp task (test cũ "còn trang sau: theo mẫu có dòng nhắc…" của Balances.test.tsx bị xóa theo QĐ-597-3 nhưng mục "Test bị xóa hoặc tắt" ghi "(không có)"); ghi chú thêm: Ảnh hưởng thiếu `BalanceRow.ProductID`. Không có lỗi tính đúng trong mã. Đã sửa tệp task, mã không đổi.
- Lượt 2 (cùng reviewer, và một reviewer mới đọc lại): ĐẠT, không còn phát hiện.
- Tệp reviewer đã đọc hết: docs/tasks/task-597.md, console/src/screens/inventory/Balances.tsx, Balances.test.tsx (diff đầy đủ), stockRules.ts, console/src/ui/Display.tsx, internal/queries/balance_counts_dynsql.go, balance_counts_dynsql_test.go. Đọc đủ phần diff đã stage: internal/queries/balances_dynsql.go, explain_test.go, export_test.go, internal/httpapi/handlers_counts.go, handlers_counts_test.go, handlers_lists.go, openapi/openapi.yaml, stockRules.test.ts, ui/Display.test.tsx, ui/index.ts, ui/ui.css, screens/bo-component/ComponentGallery.tsx.
