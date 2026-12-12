# Task 682 — Lợi nhuận gộp ở Tổng quan

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): chỉ thêm, không đổi cái cũ: `reporting.Profit` (kiểu mới), trường `Profit` của `DashboardReport` và `DashboardPrevious`, `reportseed.Seed.SetCost` (helper test). Không ký hiệu cũ nào đổi chữ ký.
- Gói phụ thuộc ngược (go list): `internal/modules/reporting` được nhập bởi `internal/httpapi`, `cmd/crm`; `reportseed` chỉ test.
- Operation OpenAPI bị chạm, oasdiff: `getSalesDashboard` (GET /api/v1/reports/sales/dashboard): thêm trường tùy chọn `profit` vào `SalesDashboardReport` và `SalesDashboardPrevious` (schema mới `SalesDashboardProfit`). Không bắt buộc, không đổi trường cũ: không phá hợp đồng.
- Chỗ dùng trên màn hình: `console/src/screens/reports/Dashboard.tsx` (ô mới `ProfitKpi` cạnh Doanh số); `reportsTestkit.tsx` (dữ liệu giả có `profit`).
- Câu sqlc, bảng, pha migration: không sqlc, không migration. Một câu SQL dựng lúc chạy `profitSQL` trong `dashboard_dynsql.go` (có test PostgreSQL thật): đọc `ord.order_items`, `catalog.variants` (chỉ đọc).
- Test sẽ chạy: `go test ./internal/modules/reporting/ ./internal/httpapi/`; `cd console && npx vitest run`; `npm run check-ui -- --route /bao-cao/tong-quan`.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md`; tìm "profit", "cost" trong reporting và console: chưa có tính lợi nhuận.
- Dùng lại / viết mới vì: dùng lại `orderSetSelect` (cùng tập đơn Active), `dashboardQuery`, `fillProfit` theo mẫu `returnRate30`; ô giao diện dùng `Kpi` và `Delta` có sẵn. Chỉ viết mới câu SQL nối dòng đơn với giá vốn.

## Soát thiết kế

5.x (khớp kiến trúc): thêm vào module `reporting` có sẵn, không gói mới, không đổi ranh giới module; SQL động chỉ trong `*_dynsql.go` có test PostgreSQL thật; đọc bảng của module `order` và `catalog` qua cùng cơ chế mà các báo cáo bán hàng đã dùng (câu đọc chỉ-đọc trong transaction báo cáo). 6.x (đúng khi chạy đồng thời): chỉ đọc, không khóa, không ghi; chạy trong `tenancy.WithTenant` như các ô số khác nên RLS áp dụng; cùng phạm vi người xem (`DataScope`) với ô Doanh số. Tập rỗng: `coalesce(sum…, 0)` và có ca ngày rỗng. Tiền là `int64` đồng; lợi nhuận có thể âm nên trường API là `integer int64` không có `minimum: 0`.

Đánh đổi đã chọn (xem `docs/yeu-cau/2026-12-12-loi-nhuan-tong-quan.md`): giá vốn hiện tại của biến thể, vì đơn không lưu giá vốn lúc bán; sửa giá vốn thì lợi nhuận đơn cũ đổi theo.

## Giao diện

Chỉ khi task chạm `console/src` (ngoài test, mã sinh); không chạm thì ghi "không áp dụng". Quy trình:
`docs/quy-trinh-giao-dien.md`, skill `impeccable`.

- Loại: N: thêm một ô số cùng kiểu ô Doanh số (`Kpi`, `Delta`), chủ shop yêu cầu bằng lời 12/12/2026 ("có thêm cột lợi nhuận"); không đổi bố cục khối.
- Việc chính: ô "Lợi nhuận gộp" ở hàng số chính của Tổng quan, kèm so kỳ trước (▲ xanh, ▼ đỏ); "Chưa có giá vốn" khi không dòng nào có giá vốn; ghi số dòng chưa có giá vốn.
- Bớt: không (không thêm màn, không thêm cột bảng, không lợi nhuận theo kênh/ngày).
- Ảnh trước/sau: không chụp ảnh; kiểm bố cục bằng check-ui ở 390, 1280, 1512px (ô thứ năm). Chủ shop xem trên crm-thu.
- check-ui: `--route /bao-cao/tong-quan`: TỔNG 12 lượt, 0 lỗi (trước: 12 lượt, 0 lỗi, dữ liệu giả chưa có ô mới) → 12 lượt, 0 lỗi (dữ liệu giả có `profit`).
- impeccable: không chạy critique riêng (ô số dùng lại thành phần có sẵn của `ui/`; không thêm kiểu mới). Hook thiết kế không báo lỗi cho tệp đổi.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Ca 1, 2, 3, 6 (số, dòng thiếu giá vốn, đơn hủy, kỳ trước) | `TestDashboard_Profit` (reporting) | `go test -count=1 -run TestDashboard_Profit ./internal/modules/reporting/` | ok: GrossProfit 490.000, 3 dòng có giá vốn, 1 dòng thiếu; kỳ trước 120.000; sửa giá vốn thì đổi |
| Ca 4 (không giá vốn, ngày rỗng) | `TestDashboard_Profit` | như trên | ok: LinesWithCost 0; ngày rỗng Profit khác nil |
| Không quét toàn bảng trên 100.000 đơn | `TestDashboard_ExplainNoSeqScan` (có thêm câu lợi nhuận) | `go test -count=1 -run TestDashboard_ExplainNoSeqScan ./internal/modules/reporting/` | ok 30,9 s |
| API trả `profit` của kỳ và kỳ trước (bắt lỗi quên đổi trường ở tầng API, phát hiện khi kiểm trên crm-thu) | `TestReportsDashboard_Profit` (httpapi) | `go test -count=1 -run TestReportsDashboard ./internal/httpapi/` | ok: profit 240.000 / 1 / 1; kỳ trước 120.000 / 1 / 0; thân có 17 khóa |
| Gói báo cáo, hợp đồng API | toàn gói `reporting`, `httpapi` | `go test -count=1 ./internal/modules/reporting/ ./internal/httpapi/` | ok 82 s; ok 11 s |
| Ca 1, 2, 4, 6 trên màn hình | `Dashboard — Lợi nhuận gộp` (5 ca) | `npx vitest run src/screens/reports` | 18 file, 191 test qua |
| Toàn bộ console | vitest, tsc, eslint | `npx vitest run`; `npx tsc --noEmit`; `npx eslint src` | 3.068 test qua; tsc sạch; eslint 0 lỗi (1 cảnh báo cũ ở ConversationList) |
| Ca 5 (không quyền) | `TestReportsDashboard_RunInBackground` (httpapi): người chỉ có quyền tồn kho gọi tổng quan nhận 403; quyền `report.sales.read` không đổi | `go test -count=1 -run TestReportsDashboard_RunInBackground ./internal/httpapi/` | ok 2,6 s (PASS) |
| Bố cục | check-ui | `npm run check-ui -- --route /bao-cao/tong-quan` | 12 lượt, 0 lỗi |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: CHƯA REVIEW
