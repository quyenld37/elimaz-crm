# Task 636 — UI ux-2911 SV-B: máy chủ số liệu

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: `reporting.DashboardParams` (thêm trường không xuất `now`; chỉ test `runDashboard` dùng literal vị trí → sửa 1 chỗ), `reporting.DashboardPrevious` (thêm `SameHourUntil`, chỉ thêm); `cash.Service.ListDiscrepancies` đổi chữ ký thêm bộ lọc (2 chỗ gọi: `handlers_cod_statements.go`, `statement/match_test.go`) và `ListOverdue` (thêm bộ lọc hãng + tổng; 2 chỗ gọi); `lists.Discrepancies`, `lists.OverdueList` (chỉ `cash` gọi); mới: `queries.CampaignDeliveredGoods`, `queries.FlashSaleDeliveredGoods` (chỉ thêm), `lists.DiscrepancySummary`, `lists.OverdueSummary`.
- Gói phụ thuộc ngược: `reporting` ← httpapi, cmd; `cash` ← httpapi, order, fulfillment (chỉ qua API cũ không đổi); `internal/queries` ← httpapi.
- Operation OpenAPI: `getSalesDashboard` (thêm `previous.sameHourUntil`, chỉ thêm); `listCodDiscrepancies` (thêm query `kind`, `carrierKey`; thêm `summary` ở trang đầu); `listCodOverdue` (thêm query `carrierKey`; thêm `summary`); `listWebCampaigns`, `getWebCampaign` (thêm `revenue`); `listFlashSales`, `getFlashSale` (thêm `revenue` ở FlashSaleSummary). Toàn bộ thêm trường tùy chọn, oasdiff không phá.
- Chỗ dùng trên màn hình: Tổng quan (UI-BC), Lệch đối soát + Chưa chuyển tiền (UI-BC), Chiến dịch web + Flash sale (UI-KM). SV-B không sửa console.
- Câu sqlc, bảng, pha migration: sửa `queries/cash/lists.sql` (ListDiscrepancies thêm lọc loại/hãng, ListOverdue thêm lọc hãng; thêm DiscrepancySummary, OverdueSummary); câu tay (`*_dynsql.go`) cho doanh số chiến dịch/flash. Không migration (các view `ord.order_campaign_lines_v`, `ord.order_flash_lines_v`, `promotion.flash_sale_items_v` đã có).
- Test sẽ chạy: `reporting` (TestDashboard_SameHour*), `queries` (TestCampaignDeliveredGoods, TestFlashSaleDeliveredGoods), `cash` lists (TestDiscrepancySummary…, lọc), `m3_plans_test`, httpapi test mới cho trường mới; ci-task chạy cả gói.

## Tái dùng

- Đã kiểm trong `docs/danh-muc-dung-chung.md` và grep `DeliveredGoods`, `couponRevenue`, `avgHalfUp`, `rateBp`: có sẵn `queries.DeliveredGoods` (tiền hàng sau giảm của đơn đã giao), `PreviousPeriod`, `orderSet`.
- Dùng lại: cùng định nghĩa "doanh số mang về" của mã (Task 576: subtotal − discount_total của đơn ĐÃ GIAO) cho chiến dịch và flash sale, cùng helper `idAmounts`; so cùng giờ dùng lại `dashboardCells` với kỳ trước bị cắt. Viết mới: câu tổng COD (chưa có).

## Soát thiết kế

Mọi đường đều chỉ đọc, trong `tenancy.WithTenant` của đường đọc có sẵn (5.x khớp kiến trúc: SQL tĩnh qua sqlc, SQL động ở `*_dynsql.go` có test PostgreSQL thật; module không gọi ngược order — doanh số chiến dịch/flash đọc qua `internal/queries` như Task 576). Tiền là int64 đồng, tập rỗng dùng `coalesce(…,0)`. 6.x đúng khi chạy đồng thời: không ghi, không khóa; tổng COD đọc cùng snapshot với trang (cùng tx). Phạm vi: lọc người bán `seller`, tenant RLS; so cùng giờ dùng đúng phạm vi Page của người xem như kỳ hiện tại. Không áp dụng: migration, khóa nhiều bảng (ADR-46), hàng đợi, idempotency (không ghi).

## Quyết định thay chủ shop

- QĐ-636-1 So cùng giờ: chỉ khi kỳ đúng MỘT ngày và hôm nay (giờ VN) nằm trong kỳ; kỳ trước bị cắt tại `đầu hôm qua + (bây giờ − đầu hôm nay)`, trả `previous.sameHourUntil`; kỳ khác giữ so cả kỳ. Vì: mockup nêu đúng ca "Hôm nay"; không đổi nghĩa các kỳ khác. Khác: cắt tròn giờ (bỏ vì lệch số liệu hiện tại).
- QĐ-636-2 "So kỳ trước cho Báo cáo": không thêm máy chủ — mockup B2 ghi màn gọi thêm kỳ liền trước như mã đang làm; Tổng quan đã có `previous`. Ghi để UI-BC biết.
- QĐ-636-3 "Việc cần làm ngay" và "bán 30 ngày theo mẫu" (`sold30d`), doanh số mang về của MÃ giảm giá: đã có từ Task 576/587 (`GET /todo`, `ProductListItem.sold30d`, `Coupon.revenue`); SV-B chỉ kiểm lại, không viết lại.
- QĐ-636-4 Doanh số mang về của chiến dịch và flash sale = tiền hàng sau giảm (subtotal − discount_total) của các đơn ĐÃ GIAO có ít nhất một dòng thuộc chiến dịch/đợt đó (cả đơn, như mã giảm giá; mỗi đơn tính một lần cho mỗi chiến dịch/đợt). Khác: chỉ tính các dòng thuộc chiến dịch (bỏ: khác định nghĩa của mã, khó giải thích).
- QĐ-636-5 COD: bộ lọc `kind`, `carrierKey` đặt TRONG câu SQL từng nhánh (không lọc sau LIMIT, nếu không trang thiếu mục); tổng (`summary`) chỉ trả ở trang đầu (không có cursor), mỗi dòng theo (loại, hãng): số mục, tiền thiếu (hãng còn giữ > 0), tiền dư (< 0); tiền chỉ tính trên vận đơn còn mở, mỗi vận đơn một lần. Khác: endpoint riêng (bỏ: thêm route, quyền, tài liệu).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Hôm nay so CÙNG GIỜ hôm qua (kỳ một ngày chứa hôm nay): kỳ trước cắt tại cùng giờ phút, `sameHourUntil`; ngoài kỳ / kỳ nhiều ngày không cắt; 0:00 rỗng | `TestDashboard_SameHourPrevious` (+ `TestDashboard_Previous`, `_ByHour`, `_JSONShape` không đổi) | `go test -count=1 -run '^(TestDashboard_SameHourPrevious\|TestDashboard_Previous\|TestDashboard_ByHour\|TestDashboard_JSONShape)$' ./internal/modules/reporting/` | `ok elimaz.com.vn/crm/internal/modules/reporting 36.311s` |
| Doanh số mang về của chiến dịch / đợt flash: đơn đã giao, một lần dù nhiều dòng, loại đơn chưa giao + người bán khác | `TestCampaignDeliveredGoods`, `TestFlashSaleDeliveredGoods` | `go test -count=1 -run '^(TestCampaignDeliveredGoods\|TestFlashSaleDeliveredGoods)$' ./internal/queries/` | `ok elimaz.com.vn/crm/internal/queries 8.008s` |
| Tổng tiền lệch còn mở theo (loại, hãng); lọc loại/hãng trong SQL, trang 1 mục đi hết | `TestDiscrepancy_SummaryAndFilter` | `go test -count=1 -run '^(TestDiscrepancy_SummaryAndFilter\|TestOverdue_SummaryAndFilter\|TestListOverdue\|TestMatch_Classifies)$' ./internal/modules/cash/internal/statement/` | `ok …/cash/internal/statement 15.733s` |
| Tiền hãng đang giữ theo hãng (quá hạn) + lọc hãng | `TestOverdue_SummaryAndFilter` | như trên | như trên |
| Kế hoạch truy vấn "phần còn mở" không xấu đi sau khi thêm lọc | `TestListDiscrepancies_OpenRemainderReadsFlagged` | `go test -count=1 -run '^TestListDiscrepancies_OpenRemainderReadsFlagged$' ./internal/modules/cash/` | `ok elimaz.com.vn/crm/internal/modules/cash 43.955s` |
| HTTP: `summary` chỉ trang đầu, lọc `kind`/`carrierKey`, `kind` sai → 400; `revenue` của chiến dịch + flash ở danh sách và chi tiết | `TestCodStatementConfirmAPI` (checkCodLists), `TestFlashSaleAPI_Permissions`, `TestWebCampaignAPI_Lifecycle` | `go test -count=1 -run '^(TestCodStatementConfirmAPI\|TestCodStatementsAPI\|TestFlashSaleAPI_Permissions\|TestWebCampaignAPI_Lifecycle)$' ./internal/httpapi/` | `ok elimaz.com.vn/crm/internal/httpapi 1.829s` |
| Build, vet | — | `go vet ./internal/modules/reporting/ ./internal/modules/cash/... ./internal/queries/ ./internal/httpapi/` | không lỗi |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- SV-B mục "so kỳ trước cho Báo cáo", "Việc cần làm ngay", "bán 30 ngày theo mẫu", doanh số mang về của mã: đã có sẵn (QĐ-636-2, QĐ-636-3), không viết lại.
- `ui-2911` bằng đúng điểm tách nhánh (98fd577e) lúc làm: không có gì để merge trước reviewer.

## Việc phát hiện thêm

- ci-task (GitHub, run 46844204114): cổng tĩnh xanh, 5/6 phần test xanh (gồm `httpapi`, `cash`, `reporting`, `queries`). Phần 3 đỏ ở `TestMutationM4_QuietStreamStaysOnSSE` (gói conversation/internal/live, thử thời gian của luồng SSE; task này không chạm gói conversation) — nghi chập chờn như Task 440; chủ shop/điều phối xem lại nếu lặp lại ở main. Hai lượt ci-task trước đỏ vì lỗi của chính task (gocognit/gofumpt ở test, `TestFlashSaleAPI_Counts` do tenant không có người bán mặc định, `TestM3ListPlans_Large` thiếu hai tham số mới), đã sửa.
- Màn hình (UI-BC/UI-KM) dùng: `previous.sameHourUntil`; `revenue` của chiến dịch/flash; `summary` + lọc `kind`/`carrierKey` của `/cod/discrepancies`; `summary` + lọc `carrierKey` của `/cod/overdue`. Console chưa đổi.

## Reviewer

Kết luận: ĐẠT (reviewer, lượt 1, đọc `git diff --cached` đầy đủ; không có phát hiện phải sửa).

- Đã kiểm: `sameHourWindow` và biên 0:00 / kỳ ngoài hôm nay / nhiều ngày; `promo_revenue_dynsql.go` (người bán, đã giao, DISTINCT một lần mỗi đơn, flash lọc qua `orders_v` vì view không có seller_id); `lists.sql` (lọc narg trong từng nhánh trước LIMIT, NULL không đổi nghĩa; DiscrepancySummary cùng tập mục với list, mỗi vận đơn tính tiền một lần, dấu thiếu/dư; OverdueSummary cùng điều kiện ListOverdue); handler (summary chỉ trang đầu, flashRevenue khi không có đợt); mọi chỗ gọi ListDiscrepancies/ListOverdue đã đổi chữ ký; mã sinh khớp nguồn.
- Ghi chú: test HTTP của `revenue` chỉ có ca 0, số khác 0 được test ở mức `queries` bảo vệ. Test conversation/live chập chờn nằm ngoài diff.
- Tệp reviewer đã đọc: toàn bộ tệp Go và SQL của diff (dashboard.go, promo_revenue_dynsql.go, lists.sql, handlers_cod_statements.go, handlers_flash_sales.go, handlers_web_campaigns.go, cash/area_statements_match.go, lists/*.go) và các test tương ứng; không có tệp màn hình (console chỉ đổi mã sinh `console/src/api`).
