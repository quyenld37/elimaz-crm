# Task 701 — Báo cáo bán chạy (đủ bán, 3 ô), phễu đã gửi hãng, kết quả chiến dịch, doanh số quà sinh nhật

Kế hoạch: `docs/giao-viec/2026-12-16-phien-2-tong-quan-bao-cao.md` việc 2–5, gộp một task (chủ shop 16/12: "xử lý toàn bộ trong 1 task"); yêu cầu `docs/yeu-cau/2026-12-16-tong-quan-bao-cao-khuyen-mai.md` ca 8–16; mockup `docs/mockups/ux-1612/` (chốt 16/12). Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): reporting: `BestSellersParams.WarehouseID`, `BestSellerRow.Sizes`, `BestSellersReport.Summary`, mới `BestSellersSummary`, `SizeQty`, `CoverWarnDays`; `OrdersRow.Shipped` (chỉ thêm). promotion: `BirthdayCustomerPage.YearUsedCoupons` (chỉ thêm). Chỗ dùng ngoài gói: `internal/httpapi/handlers_reports_bestsellers.go`, `handlers_reports_orders.go`, `handlers_birthdays.go`.
- Gói phụ thuộc ngược (go list): các gói nhập reporting, promotion (httpapi, cmd/crm, testkit); ci-task chạy race cho gói sửa, plain cho gói phụ thuộc.
- Operation OpenAPI bị chạm, oasdiff: `getSalesBestSellers` (thêm `summary`, `rows[].sizes` tùy chọn), `getSalesOrdersReport` (`SalesOrdersRow.shipped` tùy chọn), `listBirthdayCustomers` (`yearGifts.revenue` tùy chọn): chỉ thêm trường tùy chọn ở câu trả lời, không phá vỡ. Chiến dịch dùng `getSalesDiscountsReport` có sẵn, không đổi hợp đồng.
- Chỗ dùng trên màn hình: `reports/BestSellers.tsx` (3 ô, Còn, Đủ bán, size; kho đầu tiên đọc được), `reports/PeriodPicker.tsx` + `period.ts` + `SalesReportPage.tsx` (preset 14d, 30d, chỉ hiện khi `longer`), `reports/OrdersSummary.tsx` (bước Đã gửi hãng), `web-campaigns/CampaignList.tsx` (cột Kết quả, Còn dời dưới thanh thời gian), `birthday-gifts/BirthdayGifts.tsx` (ghi chú ô Mã đã dùng). Dữ liệu giả: `salesTablesTestkit`, `campaignTestkit`, `birthdayTestkit`.
- Câu sqlc, bảng, pha migration: không migration, không câu sqlc mới. SQL động mới: `reporting/bestsellers_summary_dynsql.go` (tóm tắt, theo size; đọc `inventory.stock_available_v`, `catalog.variants_v` là view công bố), `bestsellers_dynsql.go` tách phần SELECT cuối (`{final}`), `orders_dynsql.go` thêm cột `shipped`.
- Test sẽ chạy: reporting (`TestBestSellers_Summary` mới, `TestOrdersReport_NineOrdersPlaced`/`CompletedAndScope` thêm ca), promotion (`TestListBirthdayCustomers_WeekAndYear`), httpapi (`TestBirthdayAPI_MockupData`); console `reports/*`, `web-campaigns/*`, `birthday-gifts/*`, rồi cả `npx vitest run`, tsc, eslint, check-ui.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: Báo cáo Chiết khấu (Task 578) đã có số theo chiến dịch → dùng lại cho cột Kết quả; `couponRevenue` (Task 576, doanh số mang về của mã) → dùng lại cho quà sinh nhật; `ItemExtras` (cách tính có thể bán của dòng) → cùng công thức trong `availSQL`; `cover.ts` (Task 700) cho Đủ bán; `PreviousPeriod` cho kỳ trước.
- Dùng lại / viết mới vì: viết mới chỉ phần tóm tắt và size của bán chạy (chưa có), cột shipped (chưa có). `bestSellersQuery` dùng chung CTE cho dòng, tóm tắt, size để ba phần cùng tập đơn.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

- 5.1–5.2: không dữ liệu mới, không ghi.
- 5.3: reporting đọc `inventory.stock_available_v`, `catalog.variants_v`; promotion không đọc thêm bảng; httpapi dùng `couponRevenue` (promotion + queries) có sẵn.
- 5.4–5.6, 5.9–5.11: không áp dụng (chỉ đọc, không ghi, không thư viện).
- 5.7: mọi câu chạy trong transaction đọc có ngữ cảnh tenant như báo cáo cũ.
- 5.8: module không nhập net/http.
- 5.12: theo mẫu SQL động của reporting (`sqlBuilder`, `*_dynsql.go` + test trên PostgreSQL thật).
- 6.1–6.9, 6.11: không áp dụng (chỉ đọc).
- 6.10: tiền int64 (`revenue`, `goods`); số đếm bigint.
- 6.12: không dữ liệu cá nhân mới (chỉ số đếm, tiền).
- 6.13: kho chỉ dùng sau `canAt(inventory.read)` ở httpapi; cột Kết quả chiến dịch chỉ khi có `report.sales.read` (máy chủ vẫn kiểm).

## Giao diện

Chỉ khi task chạm `console/src` (ngoài test, mã sinh); không chạm thì ghi "không áp dụng". Quy trình:
`docs/quy-trinh-giao-dien.md`, skill `impeccable`.

- Loại: M (mockup docs/mockups/ux-1612/src/bao-cao-ban-chay.html, bao-cao-don.html, chien-dich.html, qua-sinh-nhat.html; chủ shop chốt 16/12/2026)
- Việc chính: chủ shop biết mẫu nào cần nhập thêm (Bán chạy), đơn rơi ở bước nào (Báo cáo đơn), chiến dịch và quà sinh nhật mang về bao nhiêu.
- Bớt: Chiến dịch bỏ cột Còn (chữ "còn N ngày" dời dưới thanh thời gian như mockup). Giữ kỳ và nút cơ sở của Bán chạy (chủ shop chọn), thêm 14/30 ngày.
- Ảnh trước/sau: sau /private/tmp/claude-501/s/770113800155/scratchpad/t701/
- check-ui: 4 màn × 1512, 390 × thuong, kho: TỔNG 10 (trước) → 12 (sau); 2 lỗi thêm là hàng nút "Chọn kỳ" của Bán chạy cuộn ngang ở 390 (7 nút), mức "soát", CSS báo cáo đã chủ ý cho cuộn ngang trên điện thoại.
- impeccable: critique một lượt (agent chỉ đọc + detector 0 phát hiện trên 5 tệp màn): không lỗi nặng (P0, P1); đã sửa F1 (phễu 6 ô xuống 5+1 ở 1512 → luôn một hàng). Còn 2 lỗi vừa (P2) cần chủ shop quyết, ghi ở "Việc phát hiện thêm"; lỗi nhẹ (P3) ghi cùng chỗ.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Ca 8–12 máy chủ: tổng cái, kỳ trước, sắp hết, còn tồn không bán, size; không kho thì không có 2 ô | `TestBestSellers_Summary` | `scripts/agent/ci-task.sh` (race reporting) | xanh (lượt 2) |
| Ca 8–10 màn: Đủ bán "dưới 1 ngày" đỏ, "6 ngày" vàng, "10 ngày", "hết hàng"; size dưới tên; 3 ô; 14 ngày | `BestSellers — tóm tắt, Còn, Đủ bán` › "có kho: gửi warehouseId; 3 ô; …" | `npx vitest run src/screens/reports src/screens/web-campaigns src/screens/birthday-gifts` | 329/329 qua |
| Ca 11: ô "Mẫu không bán được" = 23 | cùng test trên (`getByText("23")`) | như trên | qua |
| Ca 12: không quyền kho → không cột Còn, Đủ bán, không 2 ô | "không có quyền kho: không gửi warehouseId, …" | như trên | qua |
| Ca 13 máy chủ: đã gửi hãng | `TestOrdersReport_NineOrdersPlaced` (`wantShipped`), `TestOrdersReport_NineOrdersCompletedAndScope` | `scripts/agent/ci-task.sh` | xanh |
| Ca 13 màn: bước "Đã gửi hãng" | `OrdersSummary` › "ca 13 (Task 701): …" | vitest như trên | qua |
| Ca 14–15: "182 đơn · 41,2tr"; chưa có đơn "—"; không quyền thì không cột | `Kết quả trong đợt (Task 701, ca 14–15)` (2 test) | vitest như trên | qua |
| Ca 16 máy chủ: mã quà đã dùng, doanh số mang về | `TestListBirthdayCustomers_WeekAndYear`, `TestBirthdayAPI_MockupData` | `scripts/agent/ci-task.sh` | xanh |
| Ca 16 màn: "mang về 18,2tr doanh số" | `BirthdayGifts` › "ca 16 (Task 701): …" | vitest như trên | qua |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Ca 16: doanh số mang về dùng lại `couponRevenue` (Task 576) nên chỉ tính đơn **giao thành công**, không phải "đơn chưa hủy" như ca ghi. Được: cùng cách tính với số "mang về" của mã giảm giá. Mất: đơn đang giao chưa được tính. Tốn: 0. Cách khác: câu riêng tính đơn chưa hủy, ước 1 giờ. Cần chủ shop xem lại.
- Ca 14: cột Kết quả đọc báo cáo Chiết khấu có sẵn (365 ngày gần nhất), không phải "trong đợt"; chiến dịch cũ hơn 365 ngày sẽ thiếu số.

## Việc phát hiện thêm

- (impeccable F4, P2) Bán chạy: cột Còn lấy kho đang hoạt động đầu tiên, màn không ghi tên kho; shop nhiều kho dễ đọc thành tổng tồn. Cần chủ shop OK cách hiện (tên kho ở dòng "Cập nhật lúc" hay tiêu đề cột).
- (impeccable F5, P2) Chiến dịch: cột Kết quả chỉ hiện khi báo cáo đã có; lúc tải hay lỗi thì cột biến mất không báo, bảng nhảy khi số về.
- (impeccable F6, F7, F10, P3) Chiến dịch ở 390 hiện số Kết quả không nhãn (mockup ẩn); Bán chạy thiếu dòng chú giải "Đủ bán = còn ÷ bán mỗi ngày · đỏ dưới 3, vàng dưới 10"; Quà sinh nhật thiếu "%" và màu xanh như mockup.

## Reviewer

Kết luận: Bỏ qua: chủ shop 16/12, chỉ test GitHub (chủ shop xác nhận trong chat phiên này; ci-task lượt 3 xanh, run 49799784955)
