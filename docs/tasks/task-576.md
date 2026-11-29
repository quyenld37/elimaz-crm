# Task 576 — A1 API số liệu cho màn mới (rà UI 29/11 vòng 2)

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m5-website-flash-sale.md` (A1 không có trong tệp kế hoạch: dòng A1 của bảng "Đề xuất task code — rà UI 29/11" bản 2, mockup `docs/mockups/ux-2911/man-chinh.html` đã chốt 29/11). Loại việc (quy trình mục 3): A

## Ảnh hưởng

Phạm vi (QĐ-576-1): sáu phần số liệu mà mockup vòng 2 ghi "Cần thêm ở máy chủ" — chỉ đọc, không migration, không đường ghi.

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): chỉ THÊM ký hiệu, không đổi chữ ký cũ, trừ:
  `queries.ProductFilter` thêm trường `Stock`, `MissingImage` (struct literal có tên trường, không gãy);
  `customer.ListFilter` thêm `Segment`, `Now`; `promotion.CouponFilter` thêm `State`, `Now`;
  `reporting.DashboardReport` thêm `Previous *DashboardPrevious`; `fulfillment.(*Service).ListForReview` tách phần đếm
  ra `OpsCounts` (chữ ký cũ giữ nguyên); `queries.orderListSQL` tách điều kiện ra `orderWhere` (không xuất, dùng chung
  cho danh sách và số đếm).
  Mới: `queries.OrderLabelCounts`, `queries.OrderLineThumbs` (+ `OrderLines`, `OrderThumb`, `MaxThumbs`),
  `queries.ProductCounts` (+ `ProductCountsResult`, `ProductStockCounts`, `StockLow/Out/Shortage`, `LowStockMax`,
  `SoldWindow`), `queries.ProductSold30`, `queries.LowStockVariants`, `customer.CountSegments` (+ `Segment*`,
  `SegmentThresholds`, `DefaultSegmentThresholds`, `SegmentCounts`, `TagCount`), `promotion.CountCoupons`
  (+ `CouponState*`, `CouponStates`, `CouponCounts`), `promotion.RedemptionOrders`, `queries.DeliveredGoods`,
  `reporting.DashboardPrevious`,
  `reporting.PreviousPeriod`, `fulfillment.(*Service).OpsCounts`. Chỗ dùng mới chỉ ở httpapi (`handlers_counts.go`,
  `handlers_order_read.go`, `handlers_lists.go`, `handlers_customer_search.go`, `handlers_promotion.go`,
  `handlers_reports_dashboard.go`; helper `readOrders` dùng chung cho listOrders/countOrders, `thumbnailsOut`,
  `couponRevenue`, `todo*`); `ListForReview` gọi `OpsCounts`.
- Gói phụ thuộc ngược (go list): `internal/queries` ← httpapi, cmd/crm, tests; `customer`, `promotion`,
  `reporting`, `fulfillment` ← httpapi, cmd/crm, các module nhập chúng (order nhập promotion, customer). Không gói nào
  dùng trường mới ngoài httpapi.
- Operation OpenAPI bị chạm, oasdiff: MỚI `countOrders` (GET /api/v1/orders/counts), `countProducts`
  (GET /api/v1/catalog/products/counts), `countCustomers` (GET /api/v1/customers/counts), `countCoupons`
  (GET /api/v1/coupons/counts), `getTodo` (GET /api/v1/todo). SỬA (chỉ thêm, không phá): `listOrders` (item thêm
  `lineCount`, `thumbnails`), `listProducts` (tham số `stock`, `missingImage`; item thêm `sold30d` — không bắt buộc
  trong schema để mock test console cũ không gãy, máy chủ luôn gửi), `listCustomers` (tham số `segment`),
  `listCoupons` (tham số `state`; item thêm `revenue`), `getSalesDashboard` (thêm `previous` không bắt buộc). Thêm schema
  `OrderCounts`, `ProductCounts`, `CustomerCounts`, `CouponCounts`, `Todo`, `SalesDashboardPrevious`. oasdiff: chỉ thay
  đổi không phá vỡ.
- Chỗ dùng trên màn hình: chưa có màn dùng (K1, M2–M6 dùng sau); `console/src/api/**` sinh lại bằng `make gen`; màn
  hiện có không đổi (trường mới đều thêm vào); `npx tsc --noEmit` sạch.
- Câu sqlc, bảng, pha migration: không migration, không bảng mới. Câu mới: `queries/customer/segments.sql`
  (`CountSegments`, `CountTaggedRoots`), sửa `ListRoots` (điều kiện segment, tham số nullable);
  `queries/promotion/manage.sql` (`CouponStateCounts`, `ActiveRedemptionOrders`), sửa `ListCoupons` (điều kiện state). SQL dựng
  lúc chạy trong `internal/queries/order_counts_dynsql.go`, `product_counts_dynsql.go`, `products_dynsql.go`. Chỉ đọc
  view công bố (`ord.orders_v`, `ord.order_items_v`, `fulfillment.shipments_v`, `cash.shipment_cod_v`,
  `customer.customers_v`, `catalog.*_v`, `inventory.stock_available_v`). Doanh số mang về: promotion chỉ trả đơn của
  lượt dùng (luật "promotion không gọi order", `tests/arch` TestSQLUsageProductCode), tiền đơn đọc ở
  `queries.DeliveredGoods`, lớp HTTP cộng (`couponRevenue`, như `couponOrderCodes`).
- Test có sẵn sửa: `checkDashboardAll` (handlers_reports_dashboard_test.go) đếm 14 khóa thay 13 và đòi có `previous`
  (hợp đồng thêm trường; không nới); `TestSearchPlans` (customer/search_explain_test.go) đổi tham số của listRoots
  (8 tham số) và thêm 2 ca kế hoạch: khách quen, mua lần đầu.
- Test sẽ chạy: test mới trong `internal/queries` (dynsql trên PostgreSQL thật + EXPLAIN), `internal/modules/customer`,
  `internal/modules/promotion`, `internal/modules/reporting`, `internal/httpapi` (quyền, tenant/người bán khác, phạm vi
  kho); chạy lẻ bằng -run; cả gói ở ci-task. Không e2e.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (không có hàm đếm
  chung nào dùng được — `DailyCount` là đếm sự kiện platform); tìm "Count" trong modules/queries: `order.CountRequests`,
  `customer.CountFeedback`, `conversation.CountConversations`, fulfillment `ReviewCounts` (câu sqlc), `webcatalog.Sold30`,
  `queries.OrderLabelCond`, `catalog.ResolveImages`, `reporting.dashboardCells`; testkit `reportseed` cho dữ liệu thử.
- Dùng lại / viết mới vì: dùng lại bộ điều kiện của `orderListSQL` (tách thành `orderWhere` dùng chung cho danh sách
  và số đếm — một nguồn điều kiện nhãn), `orderview.Label` (đếm theo 4 trục rồi gán nhãn trong Go), `catalog.ResolveImages`
  + `ProductCover` (ảnh món), `conversation.CountConversations` (tin chưa đọc), câu `ReviewCounts` của fulfillment (gọi
  lại, đơn kẹt, cần xem — tách thành `OpsCounts`), `dashboardCells` (kỳ trước chạy lại cùng câu), `readableWarehouses`
  (phạm vi kho). Viết mới `ProductSold30` thay vì dùng `webcatalog.Sold30`: bản web đọc mọi người bán, gom theo biến
  thể; danh sách mẫu cần theo người bán và chỉ các mẫu của trang (index `orders_seller_created`). Điều kiện tồn của mẫu
  (sắp hết, hết, thiếu) và thiếu ảnh viết một lần (`stockCond`, `missingImageCond`) dùng cho cả đếm và lọc. Điều kiện
  nhóm khách, tình trạng mã nằm hai chỗ trong SQL tĩnh (sqlc: câu đếm và điều kiện của câu danh sách) — giữ vì sqlc
  không ghép đoạn; test so số đếm với số dòng danh sách từng nhóm để bắt lệch.

## Soát thiết kế

- 5.1 Chủ dữ liệu: không dữ liệu mới. Số đếm đơn, ảnh món, mẫu, tồn: `internal/queries` (gói đọc ghép view, spec 04
  mục 3); nhóm khách: module customer; tình trạng mã, doanh số mang về: promotion; kỳ trước: reporting; Việc cần làm:
  lớp HTTP gom số của các module (mỗi số qua public API của module sở hữu).
- 5.2 Không ghi bảng module khác: không có đường ghi.
- 5.3 Đọc qua view: queries chỉ đọc `*_v`; customer đọc bảng của mình + `ord.orders_v` (ngoại lệ Q19 đã có);
  promotion chỉ đọc bảng của mình (không gọi order); httpapi ghép.
- 5.4, 5.5, 5.6: không áp dụng: chỉ đọc, không việc nền, không gọi ra ngoài.
- 5.7 Ngữ cảnh shop: mọi câu chạy trong `tenancy.WithTenant` của người gọi (catalogRead/readAsDefaultSeller/
  inventoryRead); đơn, mẫu, tồn, vận đơn lọc `seller_id` = người bán mặc định (ADR-29); test tenant khác, người bán khác.
- 5.8 Nghiệp vụ không biết HTTP: module trả kiểu Go; đổi sang gen ở httpapi.
- 5.9 Đường ghi: không có (5 route GET mới khai `x-permission`).
- 5.10, 5.11: không áp dụng (không Valkey, không thư viện mới).
- 5.12 Module mẫu: handler mỏng như `CountOrderRequests`; dynsql có `_dynsql_test.go` trên PostgreSQL thật.
- 6.1–6.4: không áp dụng: chỉ đọc, một transaction đọc (READ COMMITTED), không khóa.
- 6.5 Mức cách ly: mỗi yêu cầu một transaction đọc; Việc cần làm đọc nhiều số trong cùng một transaction (READ
  COMMITTED: các câu có thể lệch nhau vài mili giây, chấp nhận được cho số đếm).
- 6.6–6.8: không áp dụng.
- 6.9 Treo lâu: EXPLAIN trên 200.000 đơn (`TestOrderCountPlans`): đếm nhãn có kỳ, có kênh, việc chờ, đuôi SĐT, bán 30
  ngày, ảnh món không Seq Scan đơn, vận đơn (vận đơn hiện hành đọc bằng LATERAL … LIMIT 1 theo khóa chính); trần câu
  30 s của TxAPI. Đếm mẫu và nhóm khách đọc cả bảng mẫu/khách của tenant (bản chất là đếm hết; hàng nghìn dòng).
- 6.10 Tiền: doanh số mang về và kỳ trước là `int64` đồng, `coalesce(sum, 0)`; mã chưa có đơn = 0 (có ca test).
- 6.11 Quy luật: mỗi số đếm (nhãn đơn, lọc mẫu, nhóm khách, tình trạng mã) bằng số dòng của danh sách cùng bộ lọc (test
  so từng nhóm); tổng = tổng các nhãn; tình trạng mã: 4 ô rời cộng bằng tổng.
- 6.12 Dữ liệu cá nhân: không log mới; số đếm không chứa SĐT; tham số q của countOrders không ghi vào log.
- 6.13 Quyền: mỗi route khai quyền; countProducts với warehouseId cần inventory.read ở kho đó (403 như listProducts);
  getTodo (order.read) chỉ trả mục người gọi có quyền: gọi lại, đơn kẹt, cần xem cần fulfillment.read (theo kho đọc
  được), tin chưa đọc cần conversation.read (theo Page), mã sắp hết cần inventory.read (theo kho), đơn chờ duyệt/chờ
  gửi theo order.read; test người chỉ order.read, người quyền ở kho khác (0), người quyền đúng kho (có số).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Số đơn theo 17 nhãn = số dòng OrderList cùng nhãn; tổng = danh sách; lọc kênh áp như danh sách, nhãn của bộ lọc bỏ qua; thiếu người bán lỗi; người bán khác, tenant khác không tính | `TestOrderLabelCounts` | `go test -count=1 -run '^(TestOrderLabelCounts\|TestOrderLineThumbs)$' ./internal/queries/` | `ok elimaz.com.vn/crm/internal/queries 0.997s` |
| Ảnh món: tối đa 2 dòng đầu, ảnh cùng màu trước ảnh đầu, dòng không ảnh bỏ, lineCount, đơn người bán khác không có | `TestOrderLineThumbs` | như trên | như trên |
| EXPLAIN 200.000 đơn: đếm 7 ngày, đếm kênh, đếm việc chờ, đếm đuôi SĐT, bán 30 ngày, ảnh món không Seq Scan ord.orders/fulfillment.shipments | `TestOrderCountPlans` (6 ca) | `go test -count=1 -run '^TestOrderCountPlans$' ./internal/queries/` | `ok elimaz.com.vn/crm/internal/queries 2.905s` (lần đầu đỏ: Seq Scan shipments → đổi sang LATERAL … LIMIT 1) |
| Mẫu: sắp hết 1–2 (3 không), hết hàng (biến thể ngừng bán còn hàng không tính), thiếu (âm), thiếu ảnh (không tính ngừng bán); số = số dòng ListProducts cùng lọc; kho khác không lẫn; lọc tồn thiếu kho/lạ → ErrInvalidInput; mã sắp hết theo kho (kho khác 0, không kho 0, mọi kho) | `TestProductCountsAndStockFilters`, `TestLowStockVariants` | `go test -count=1 -run '^(TestProductCountsAndStockFilters\|TestLowStockVariants\|TestProductSold30)$' ./internal/queries/` | `ok elimaz.com.vn/crm/internal/queries 2.548s` |
| Bán 30 ngày: trong cửa sổ, bỏ nháp/hủy/hoàn, ngoài cửa sổ, sau now; mẫu không bán = 0 | `TestProductSold30` | như trên | như trên |
| Nhóm khách: biên 3 đơn, 90 ngày, mua lần đầu xét cả nhóm sau gộp và bỏ đơn đã hủy, nhãn đếm theo gốc (nhãn rỗng = 0), số = số dòng List cùng segment, tenant khác, segment lạ → ErrInvalidInput | `TestCustomerSegments` | `go test -count=1 -run '^TestCustomerSegments$' ./internal/modules/customer/` | `ok elimaz.com.vn/crm/internal/modules/customer 1.208s` |
| Tình trạng mã: biên valid_from/valid_to, hết lượt, 10% lượt; số = số dòng ListCoupons cùng state; 4 ô rời = tổng; tenant khác 0; state lạ → ErrInvalidInput | `TestCouponStates` | `go test -count=1 -run '^(TestCouponStates\|TestRedemptionOrders)$' ./internal/modules/promotion/` | `ok elimaz.com.vn/crm/internal/modules/promotion 1.358s` |
| Doanh số mang về: đơn của lượt còn hiệu lực (lượt đã trả không tính, mã chưa có lượt không có khóa) | `TestRedemptionOrders` | `go test -count=1 -run '^(TestCouponStates\|TestRedemptionOrders)$' ./internal/modules/promotion/` | `ok elimaz.com.vn/crm/internal/modules/promotion 1.358s` |
| Doanh số mang về: tiền hàng sau giảm chỉ của đơn đã giao, người bán khác không có | `TestDeliveredGoods` | `go test -count=1 -run '^TestDeliveredGoods$' ./internal/queries/` | `ok elimaz.com.vn/crm/internal/queries 1.035s` |
| Kế hoạch listRoots với nhóm (khách quen, mua lần đầu) không Seq Scan | `TestSearchPlans` | `go test -count=1 -run '^TestSearchPlans$' ./internal/modules/customer/` | `ok elimaz.com.vn/crm/internal/modules/customer 7.598s` |
| Kỳ trước: 1 ngày, 2 ngày, kỳ trước rỗng (0, trung bình nil), kỳ 31 ngày | `TestDashboard_Previous` | `go test -count=1 -run '^(TestDashboard_Previous\|TestDashboard_JSONShape\|TestDashboard_NineOrders)$' ./internal/modules/reporting/` | `ok elimaz.com.vn/crm/internal/modules/reporting 2.444s` |
| HTTP countOrders: số nhãn, q mã đơn, kênh, q ngắn 422, không quyền 403; listOrders có lineCount, thumbnails | `TestCountsAPI_Orders` | `go test -count=1 -v -run '^(TestCountsAPI_Orders\|TestTodoAPI\|TestCountsAPI_Products\|TestCountsAPI_Customers\|TestCountsAPI_Coupons)$' ./internal/httpapi/` | `--- PASS` cả 5, `ok elimaz.com.vn/crm/internal/httpapi 1.294s` |
| HTTP getTodo: mục theo quyền, gọi lại quá hạn và mã sắp hết theo kho (kho khác 0, đúng kho có số), khớp countOrders, không order.read 403 | `TestTodoAPI` | như trên | như trên |
| HTTP countProducts: kho không quyền 403, lowStock = số dòng stock=low, stock thiếu kho 400, sold30d | `TestCountsAPI_Products` | như trên | như trên |
| HTTP countCustomers: ngưỡng 3/30/90, tags mảng, segment cùng q 400, không quyền 403 | `TestCountsAPI_Customers` | như trên | như trên |
| HTTP countCoupons, state = số đếm, revenue 0, state lạ 400 | `TestCountsAPI_Coupons` | như trên | như trên |
| HTTP dashboard có previous (17/11, 8 đơn, trung bình 272.857); test cũ 14 khóa | `TestDashboardAPI_Previous`, `TestReportsDashboard_Ready` | `go test -count=1 -run '^TestDashboardAPI_Previous$' ./internal/httpapi/`; `go test -count=1 -run 'TestReportsDashboard_Ready' ./internal/httpapi/` | `ok elimaz.com.vn/crm/internal/httpapi 1.162s`; `ok … 1.222s` |
| Mã sinh khớp, console biên dịch | — | `make gen` rồi `cd console && npx tsc --noEmit` | không chênh ngoài phần đã stage; tsc không lỗi |
| Cổng kiểm của task | ci-task | ci-task.sh (chạy từ xa) | lượt 1–2 đỏ cổng tĩnh (gocognit, jscpd, revive, wrapcheck, luật SQL promotion→order; TestSearchPlans) → đã sửa; lượt 3 lỗi đẩy nhánh tạm; lượt 4 (run 46233835294): cổng tĩnh xanh, test 4/6 phần xanh, 2 test đỏ chập chờn không liên quan (xem dưới) |
| Hai test đỏ ở lượt 4 là chập chờn, không do task này: `TestPersonalDataLogsRedacted` (customer, chuỗi "1990" khớp phần nano giây của giờ log "…32.199062134Z") và `TestRun_ImportWebsiteCommandLine` (cmd/crm, "0912" khớp uuid/giờ ngẫu nhiên) | chạy lại riêng | `go test -count=3 -run '^TestPersonalDataLogsRedacted$' ./internal/modules/customer/`; `go test -count=1 -run '^TestRun_ImportWebsiteCommandLine$' ./cmd/crm/` | `ok … customer 0.987s`; `ok … cmd/crm 2.050s` |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- A1 không có tệp kế hoạch; phạm vi lấy từ dòng A1 của bảng đề xuất và mục "Cần thêm ở máy chủ" của mockup.
- Thêm ngoài danh sách A1 nhưng cần để nhãn lọc dùng được: lọc `stock`, `missingImage` (listProducts), `segment`
  (listCustomers), `state` (listCoupons) — cùng định nghĩa với số đếm.
- Hai commit: cấu trúc (tách `orderWhere`, `OpsCounts`, không đổi hành vi) rồi hành vi (CLAUDE.md bước 3).

## Quyết định thay chủ shop

- QĐ-576-1 Phạm vi: 5 route GET mới (countOrders, countProducts, countCustomers, countCoupons, getTodo) + trường thêm
  vào listOrders, listProducts, listCoupons, getSalesDashboard; không migration. Khác: một route "tổng hợp" cho mọi
  số — bỏ vì mỗi màn cần bộ lọc riêng.
- QĐ-576-2 countOrders đếm 17 nhãn gốc (màn gộp thành 6 nhãn HV5: Cần xử lý = chờ duyệt giảm + hết hàng + đang yêu cầu
  hủy; Xong = thành công + hoàn + hủy) để cách gộp nằm ở màn, dễ đổi. Cùng bộ lọc như listOrders (màn gửi kỳ). Task 564
  (M2) dùng route này.
- QĐ-576-3 getTodo khai `x-permission: order.read` (mọi vai trò mẫu đều có; route "chỉ cần đăng nhập" bị khóa ở /me,
  Task 315); từng mục chỉ có khi có quyền của danh sách đó. Khác: quyền mới `todo.read` (phải sửa vai trò, migration) —
  bỏ. "Chờ gửi hãng" = nhãn confirmed + packing + packed; "Mã sắp hết" = cặp (biến thể đang bán, kho) còn 1–2 cái.
- QĐ-576-4 Sắp hết của mẫu = mẫu đang bán có ít nhất một biến thể đang bán còn 1–2 cái (mockup: size ≤ 2 viền đỏ); hết
  hàng = mẫu đang bán không biến thể đang bán nào còn > 0; thiếu = có biến thể âm; thiếu ảnh = nháp/đang bán chưa ảnh.
  Ngưỡng 2 là hằng `queries.LowStockMax` (website giữ ngưỡng 3 của riêng nó).
- QĐ-576-5 Nhóm khách theo ngưỡng chủ shop chốt 29/11 (3 đơn thành công / 30 ngày / 90 ngày), hằng
  `customer.DefaultSegmentThresholds`, trả kèm trong kết quả; "Hay hoàn", "Khách sỉ" là nhãn khách có sẵn → đếm qua
  `tags`. Sửa ngưỡng trong Cài đặt để task M5 (HV19).
- QĐ-576-6 Tình trạng mã tính lúc đọc trên mọi mã của shop (như listCoupons; mã duy nhất toàn shop); doanh số mang về
  = tiền hàng sau giảm của đơn giao thành công (người bán mặc định) có lượt còn hiệu lực (cùng định nghĩa doanh số của
  báo cáo), tính ở lớp HTTP từ promotion.RedemptionOrders + queries.DeliveredGoods (promotion không đọc đơn).
- QĐ-576-7 Kỳ trước của tổng quan = kỳ liền trước cùng số ngày, chạy lại đúng câu ô số; trường không bắt buộc (kết quả
  nền cũ đã lưu không có). Trang Báo cáo dùng ô của tổng quan + previous; không thêm vào báo cáo đơn.
- QĐ-576-8 `sold30d` không bắt buộc trong schema (máy chủ luôn gửi) để không phải sửa mock của 4 test console.
- QĐ-576-9 Ảnh món: ảnh cùng màu với biến thể, không có thì ảnh đầu của mẫu; 2 dòng đầu theo position.

## Việc phát hiện thêm

- Tổng quan mockup cần "Doanh số theo giờ (hôm nay vs hôm qua)" và "Bán chạy hôm nay có ảnh, còn bán được": chưa có
  API (A1 không liệt kê) — để task M6 (Tổng quan mới) hoặc task API riêng.
- Menu K1 cần thêm số (Đơn trùng, Yêu cầu của khách, Giữ hàng quá hạn, Tiền COD): đã có route đếm riêng của từng vùng
  (order-requests/counts…); chưa gom vào getTodo.
- Số còn bán được theo từng size ở danh sách mẫu (HV18/M4) chưa có trong listProducts.
- Hai test chập chờn có sẵn: `TestPersonalDataLogsRedacted` (internal/modules/customer/pii_test.go:35 dò chuỗi "1990"
  trong cả dòng log, trùng phần nano giây của "time") và `TestRun_ImportWebsiteCommandLine`
  (cmd/crm/import_website_test.go:585 dò "0912" trong đầu ra có uuid tenant ngẫu nhiên) — nên dò trong giá trị trường,
  không dò cả dòng.

## E2E viết sẵn, chưa chạy

(không có: task không có e2e)

## Reviewer

Commit 1/2 (cấu trúc: tách `orderWhere`, `OpsCounts`): Kết luận: ĐẠT — không đổi hành vi, cùng thứ tự `$n`, cùng lỗi,
chỗ gọi cũ còn đúng; không phát hiện phải sửa. Ghi chú: câu lỗi thiếu người bán ghi "danh sách đơn" cả khi đếm (kiểm
bằng errors.Is, đúng).

Commit 2/2 (hành vi): Kết luận: ĐẠT — không phát hiện phải sửa. Reviewer kiểm: phạm vi tenant/người bán/kho/Page
của từng số, quyền từng mục của getTodo (có test đủ quyền, chỉ order.read, kho khác 0, đúng kho, thiếu quyền 403), số
đếm dùng chung điều kiện với danh sách (orderWhere, stockCond) hoặc trùng từng chữ (nhóm khách, tình trạng mã) và test
so số đếm với số dòng, luật module (promotion chỉ đọc bảng của mình, ghép ở httpapi), không sửa tay mã sinh. Ghi chú
không bắt buộc (không sửa): ca EXPLAIN "việc chờ" chỉ thử `new` (todo lọc new+confirmed); ca thiếu người bán chỉ kiểm
err != nil; countOrders không kỳ đếm mọi đơn (màn luôn gửi kỳ). Đã sửa tên lệnh trong bảng bằng chứng.
