# Task 591 — M6b biểu đồ doanh số theo giờ, bán chạy có ảnh, so kỳ trước, đổi nhãn COD

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không có (chỉ console; không đổi Go, SQL, migration).
- Gói phụ thuộc ngược (go list): không áp dụng (không đổi gói Go).
- Operation OpenAPI: chỉ ĐỌC `getSalesDashboard` (byHour, previous.byHour), `getSalesBestSellers` (cover, available, warehouseId), `listProducts` (sizes, warehouseId), `listWarehouses`, `getSalesOrdersReport` (gọi thêm cho kỳ trước). Không sửa hợp đồng.
- Chỗ dùng trên màn hình: `console/src/screens/reports/Dashboard.tsx` (thêm HourChart, TopSellers), `OrdersReport.tsx` (thêm OrdersSummary: ô tóm tắt, so kỳ trước, biểu đồ cột), `carriers/carrierRules.ts` + test (nhãn COD). `deltaText`/`Delta` chuyển sang `reports/Delta.tsx` (chỉ Dashboard dùng; không còn export từ Dashboard.tsx, không chỗ nào khác tham chiếu).
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy (vitest): `DashboardCharts.test.tsx` (biểu đồ giờ + Bán chạy), `OrdersSummary.test.tsx`; sửa `Dashboard.test.tsx`, `OrdersReport.test.tsx`, `FulfillmentSettingsPage.test.tsx`; tsc, eslint, prettier.

## Tái dùng

- Đã kiểm: `ui/` (DataTable, Notice, EmptyState, LoadingState, ErrorState, Count), `reports/format.ts` (vnd, count, dayLabel), `products/productRules.ts` (`coverPicture`, `warehouseOptions`), `Dashboard.deltaText`. Danh mục Go không liên quan.
- Dùng lại: DataTable, coverPicture, warehouseOptions, deltaText. Viết mới vì chưa có: biểu đồ SVG (ADR-44 không có thư viện biểu đồ; mockup yêu cầu SVG thuần), khối Bán chạy có ảnh.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

Màn hình, không đổi database, tiền chỉ định dạng số máy chủ trả. 5.x/6.x: không áp dụng (không ghi, không khóa, không hàng đợi); đường đọc dùng API sẵn có, quyền do máy chủ (kho: inventory.read; thiếu thì không gọi, không cột).

## Quyết định thay chủ shop

- QĐ-591-a Báo cáo đơn không có `previous` trong API: màn gọi lại `getSalesOrdersReport` cho kỳ liền trước cùng độ dài (cùng bộ lọc), chỉ sau khi kỳ này xong; lỗi/chạy nền ở kỳ trước thì ô không hiện ▲▼ (không chặn bảng). Khác: thêm trường `previous` vào API (ngoài phạm vi task màn hình).
- QĐ-591-b Bán chạy hôm nay: gọi `getSalesBestSellers(level=product, limit=5, warehouseId=kho đầu tiên đang hoạt động)`; size lấy từ `listProducts(warehouseId, limit 200)` ghép theo productId (API không có lọc theo mã). Mẫu không có trong 200 mẫu đầu thì chỉ hiện tổng còn bán, không size. Không có quyền đọc kho: bảng không có cột Còn bán được.
- QĐ-591-c Biểu đồ giờ chỉ khi kỳ một ngày (API chỉ trả byHour khi đó); kỳ dài giữ bảng Theo ngày. Bán chạy ở kỳ một ngày tiêu đề theo kỳ (Hôm nay/Hôm qua/ngày); kỳ dài: ẩn khối (mockup nói 7 ngày/tháng thì theo ngày).
- QĐ-591-d Biểu đồ cột Báo cáo đơn vẽ doanh số theo dòng của bảng khi có từ 2 tới 31 dòng.
- QĐ-591-e Nhãn COD: đổi `Quá hạn chưa có tiền sau khi giao` → `Chưa chuyển tiền / Chậm chuyển tiền sau khi giao` (nhãn ô cài đặt `codOverdueDays`); không đổi tên trường API.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Biểu đồ giờ hôm nay so hôm qua (15 và 24 điểm, nhãn, thiếu previous, ngày 0 đơn, 7 ngày không có) | DashboardCharts.test.tsx: Dashboard — biểu đồ doanh số theo giờ (5 ca) | `npx vitest run src/screens/reports src/screens/carriers src/app` | 29 tệp, 317 test qua |
| Bán chạy có ảnh, còn bán, size, đỏ khi ≤2/âm, không quyền kho, hôm qua/7 ngày, trống, lỗi + Thử lại, một lần gọi | DashboardCharts.test.tsx: Dashboard — Bán chạy hôm nay (7 ca) | như trên | qua |
| Ô tóm tắt so kỳ trước, đúng kỳ trước, cơ sở hoàn tất, lỗi/chạy nền ở kỳ trước | OrdersSummary.test.tsx (6 ca) | như trên | qua |
| Biểu đồ cột 2–31 dòng, dòng 0 đồng, 1 dòng, rỗng | OrdersSummary.test.tsx: biểu đồ cột (4 ca) | như trên | qua |
| Đổi nhãn COD | FulfillmentSettingsPage.test.tsx (đổi 5 chỗ nhãn) | như trên | qua |
| Kiểu, lint, định dạng | tsc, eslint, prettier | `npx tsc --noEmit`; `npx eslint src/screens/reports src/screens/carriers`; `npx prettier --check` | không lỗi |

## Test bị xóa hoặc tắt

(không có; OrdersReport.test.tsx: 2 chỗ `findByText("Facebook")` đổi thành chờ bảng, vì nhãn cột biểu đồ cũng có chữ Facebook)

## Khác kế hoạch

Task không có trong tệp PLAN; theo lời giao của điều phối 29/11. Mockup ux-2911 ghi "4 số chính", "thanh tỷ lệ theo kênh" cho Tổng quan: chưa làm (ngoài ba mục được giao).

## E2E viết sẵn, chưa chạy

(không có; chủ shop 28/11: không Playwright)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (vòng 3). Vòng 1 CẦN SỬA: khối Bán chạy và kỳ trước của Báo cáo đơn không tự tải lại; sửa: `refetchInterval` 60 s cho bán chạy và size, kỳ trước `staleTime: 0` + `refetchOnMount: "always"`, thêm test "bấm Tải lại". Vòng 2 chê test không phân biệt được `loadedAt`; bỏ `loadedAt`, dùng cách trên. Còn lại, ghi nhận: chưa có test hẹn giờ 60 s cho TopSellers (fake timers khó, chấp nhận).

Tệp màn hình reviewer đã đọc: reports/{Dashboard,HourChart,TopSellers,OrdersSummary,OrdersReport,Delta}.tsx, period.ts, reports.css, reportsTestkit.tsx, DashboardCharts.test.tsx, OrdersSummary.test.tsx, OrdersReport.test.tsx, useReport.ts, SalesReportPage.tsx; carriers/carrierRules.ts, FulfillmentSettingsPage.test.tsx.
