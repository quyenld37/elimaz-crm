# Task 601 — Báo cáo + COD + Tồn kho: cột size, tỷ lệ hoàn 30 ngày, ui/, test COD

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: thêm kiểu `reporting.ReturnRate30` và trường `DashboardReport.ReturnRate30` (con trỏ, omitempty; kết quả cũ đã lưu không có trường này). `dashboardSQL` tách thân vòng lặp thành `cellsSQL(set, …)` (hàm không xuất). Chỗ tham chiếu: `DashboardReport` được dùng ở `internal/httpapi/handlers_reports_dashboard.go` (dashboardResponse, 1 chỗ dựng gen), `dashboard.go`, test; không có ký hiệu xuất nào bị đổi chữ ký.
- Gói phụ thuộc ngược: `internal/modules/reporting` ← `internal/httpapi` (và `cmd/crm` qua httpapi). ci-task tự test các gói này.
- Operation OpenAPI: chỉ `getSalesDashboard` (response `SalesDashboardReport` thêm trường `returnRate30` tùy chọn) — thêm trường không bắt buộc nên oasdiff không phá hợp đồng. `make gen` sinh lại `internal/httpapi/gen` và `console/src/api`.
- Chỗ dùng trên màn hình: Tổng quan (`Dashboard.tsx`: thêm ô "Tỷ lệ hoàn 30 ngày"), Bán chạy hôm nay (`TopSellers.tsx`: cột Size), `ReportBanners`, `RunNotice`, `DrilldownPanel`, `RunsPage`, `OrdersSummary`, `StockReport`, `MovementsReport`, `InventoryFilters` (thành phần `ui/`), `ui/Display.tsx` (StatTile thêm `to`/`current`), Tồn kho `Balances.tsx` (chữ "đã tải K"), COD (chỉ test).
- Câu sqlc, bảng, pha migration: không có sqlc, không bảng, không migration; SQL dựng lúc chạy trong `dashboard_dynsql.go` (đã có `dashboard_dynsql_test.go` trên PostgreSQL thật).
- Test sẽ chạy: `go test -race -run '^TestDashboard_ReturnRate30'` (gói reporting), `-run 'Dashboard'` ở httpapi; vitest các tệp reports, ui/Display, inventory/Balances, cod; tsc, eslint tệp sửa.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (không có mục tỷ lệ hoàn); tìm `returnRate`, `dashboardCells`, `orderSetSelect`, `fillCells`, `Delta`, `StatTile`, `LoadingState`, `Notice`.
- Dùng lại / viết mới vì: dùng lại `orderSetSelect` + `cellBranch` + `fillCells` (cùng phạm vi `DataScope`, cùng view của orderSet; không đọc bảng của module khác) cho hai ô Delivered, Returned của cửa sổ 30 ngày, và `PreviousPeriod`. Viết mới chỉ hàm `trailingPeriod` (cửa sổ N ngày kết thúc cuối kỳ) vì chưa có. Console: dùng lại `StatTile`, `LoadingState`, `Notice`; thêm `to`/`current` cho StatTile vì ô Tổng quan là liên kết (thiếu trong `ui/`, kèm test ở `Display.test.tsx`).

## Soát thiết kế

5.1 chủ dữ liệu: không bảng mới; reporting đọc. 5.2 không ghi bảng module khác. 5.3 đọc qua orderSet (view đã công bố). 5.4, 5.5, 5.6 không áp dụng: chỉ đọc. 5.7 chạy trong `tenancy.WithTenant` như `dashboard` hiện có (test tenant B không lọt vào). 5.8 module không nhập net/http. 5.9 không đường ghi. 5.10 không Valkey. 5.11 không thư viện mới. 5.12 theo mẫu dashboard_dynsql.
6.1–6.9, 6.11 không áp dụng: chỉ đọc một transaction, không khóa, không ghi. 6.10 tiền: không đổi tiền, chỉ đếm đơn (int64). 6.12 không dữ liệu cá nhân. 6.13 quyền: giữ `report.sales.read` và `DataScope` (phạm vi Page): test phạm vi P1 và không grant → 0.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| (2) Tỷ lệ hoàn 30 ngày: cửa sổ, mép 30 ngày, kỳ trước, phạm vi P1/không grant, người bán khác + tenant B không lọt, khớp bảng gốc | `TestDashboard_ReturnRate30` (reporting) | `go test -race -count=1 -run '^TestDashboard_' ./internal/modules/reporting/` | ok (33 s) |
| (2) Hợp đồng JSON có `returnRate30` | `TestReportsDashboard_Ready` (httpapi) | `go test -race -count=1 -run '^TestReportsDashboard_Ready$' ./internal/httpapi/` | ok |
| (2) Ô "Tỷ lệ hoàn 30 ngày" ▼▲ điểm, đỏ khi tăng, "—" khi chưa có đơn | `Dashboard — tỷ lệ hoàn 30 ngày (Task 601)` (2 ca) | `npx vitest run src/screens/reports/Dashboard.test.tsx` | 34 passed |
| (1) Cột Size còn bán được: chip, ≤2 đỏ, ≤0 gạch, mẫu thiếu → —, không quyền kho → không cột | `DashboardCharts.test.tsx` (Bán chạy hôm nay) | `npx vitest run src/screens/reports/DashboardCharts.test.tsx` | 12 passed |
| (3) PageState/Notice/StatTile thay khối tự dựng | `ReportBanners.test.tsx` (4 ca), `Display.test.tsx` (StatTile liên kết), `PageState.test.tsx` (ErrorState message), các test màn báo cáo | `npx vitest run src/screens src/ui` | 216 file, 2423 passed |
| (4) Chữ dòng mẫu Tồn kho | `Balances.test.tsx` "dòng mẫu dùng tổng…" | `npx vitest run src/screens/inventory/Balances.test.tsx` | 16 passed |
| (5) COD: lỗi đầu bảng kê, lỗi trang dòng, 403 khi chốt, bấm đúp Chốt, bấm đúp Nhập, parse_failed | `StatementDetailPage.test.tsx` (5 ca mới), `ImportDialog.test.tsx` (1 ca) | `npx vitest run src/screens/cod` | 37 passed |
| Cổng kiểm | — | ci-task trên bể github, run 46300728158 (lần 1 đỏ gocognit + jscpd, đã sửa) | CI-TASK XANH |
| Kiểu, lint, định dạng | — | `npx tsc --noEmit`; `npx eslint` các tệp sửa; `prettier --write` | sạch |

## Quyết định thay chủ shop

- QĐ-601-a: ô thứ tư của Tổng quan đổi thành "Tỷ lệ hoàn 30 ngày" đúng mockup man-chinh (6,2% ▼ 0,8 điểm); ô cũ "Tỷ lệ hoàn trong kỳ" (bấm mở danh sách đơn hoàn) chỉ còn khi kết quả cũ đã lưu không có `returnRate30`. Danh sách đơn hoàn vẫn xem ở Báo cáo đơn (có câu dẫn dưới ô). Phương án khác: thêm ô thứ năm (lệch mockup "4 số chính"). Dễ đảo: một nhánh trong `Overview`.
- QĐ-601-b: cửa sổ 30 ngày kết thúc cuối kỳ đang xem (không đổi theo độ dài kỳ), so với 30 ngày liền trước bằng điểm phần trăm; theo ngày hoàn tất, cùng tập Delivered/Returned và cùng phạm vi.
- QĐ-601-c: cột size là cột riêng "Size còn bán được" giữa Doanh số và Còn bán được (Còn bán được vẫn cột cuối), thay dòng chữ nhỏ dưới tên mẫu.
- QĐ-601-d: dòng mẫu Tồn kho: khi chưa hiện đủ mã ghi "đang hiện K/N mã (do bộ lọc hoặc chưa tải hết)" thay "đã tải K".
- QĐ-601-e: thêm `to`/`current`/`delta` vào StatTile và `message` vào ErrorState (ui/, có test) vì thiếu cho Tổng quan và báo cáo (thông báo lỗi đã là chuỗi). Nhãn "Đang tải…" của báo cáo giờ qua khung xương (hiện sau 0,3 s) nên test các màn không còn bắt chữ đó ngay; ReportBanners.test dùng giờ giả.
- Các tệp màn hình không còn trong `eslint-legacy-ui.json` từ trước (screens/reports, cod đã sạch); không có dòng nào để xóa thêm.

## Tệp màn reviewer cần đọc

console/src/screens/reports/{Dashboard,Delta,dashboardData,TopSellers,ReportBanners,RunNotice,DrilldownPanel,RunsPage,OrdersSummary,OrdersReport,StockReport,MovementsReport,InventoryFilters}.tsx|ts, reports.css, console/src/ui/{Display,PageState}.tsx, console/src/screens/inventory/Balances.tsx và các tệp test tương ứng.

## E2E viết sẵn, chưa chạy

Không có (chủ shop 28/11: không Playwright).

## Test bị xóa hoặc tắt

Không xóa hay tắt ca nào. Ba assertion `getByText("Đang tải số liệu…")` bị bỏ vì nhãn tải giờ qua khung xương của ui/ (hiện sau 0,3 s, báo cáo giả trả ngay nên không bắt được): `CarriersReport.test.tsx` (ca "lỗi tải…", thay bằng kiểm chưa có hộp lỗi), `OrdersReport.test.tsx` (ca "đổi Nhóm theo sang Kênh", thay bằng kiểm bảng cũ biến mất), `Dashboard.test.tsx` (ca "đang tải", vẫn kiểm số cũ không hiện và chọn kỳ khóa). Độ phủ nhãn tải chuyển sang `ReportBanners.test.tsx` (giờ giả, kiểm đúng ngưỡng 0,3 s).

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (lần 2). Lần 1 CẦN SỬA một chỗ duy nhất: mục "Test bị xóa hoặc tắt" ghi "(không có)" trong khi ba assertion nhãn tải bị thay; đã liệt kê ba ca kèm lý do và dời chú thích `returnRate`. Mã Go, OpenAPI, màn hình được reviewer xác nhận đúng (cửa sổ 30 ngày, điểm phần trăm, tương thích kết quả cũ, aria-current, phạm vi).
Tệp màn reviewer đã đọc: Dashboard, Delta, dashboardData, TopSellers, ReportBanners, RunNotice, DrilldownPanel, RunsPage, OrdersSummary, StockReport, MovementsReport, InventoryFilters, OrdersReport (.tsx/.ts), reports.css, ui/Display, ui/PageState, inventory/Balances và các tệp test tương ứng cùng bốn tệp COD.
Ghi chú không bắt buộc (không sửa, ngoài phạm vi): cột size hiện "—" khi listProducts đang tải/lỗi hoặc mẫu ngoài 200 mẫu đầu (hành vi từ Task 591).
