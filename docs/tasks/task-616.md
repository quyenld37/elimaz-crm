# Task 616 — gộp Dashboard/MovementsReport sang thành phần chung

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không có (chỉ console). TS: `SalesReportPage` thêm 2 prop tùy chọn `salesScope`, `withActions` (mặc định như cũ) và `tab` thành tùy chọn; chỗ dùng cũ (OrdersReport, CarriersReport, BestSellers, DiscountsReport) không đổi.
- Gói phụ thuộc ngược (go list): không áp dụng, không đổi Go.
- Operation OpenAPI bị chạm, oasdiff: không có.
- Chỗ dùng trên màn hình: `/bao-cao/tong-quan` (Dashboard.tsx), `/bao-cao/ton-kho?tab=xuat-nhap-ton` (MovementsReport.tsx); khung SalesReportPage.tsx. Không đổi số liệu, HTML hay hành vi.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: vitest `src/screens/reports` (18 tệp), tsc, eslint; ci-task ở bể.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: danh mục Go không liên quan; trong `console/src/screens/reports` đã có SalesReportPage, ReportPeriodPicker, useReportPeriod, CellNumber (Task 240, 519).
- Dùng lại / viết mới vì: dùng lại cả bốn; Dashboard bỏ CellButton riêng (NumCell bọc CellNumber, lấy ô đang mở từ context), bỏ tự đọc kỳ/ghi kỳ, bỏ khung trang và nút Tải lại/Xuất tự dựng; MovementsReport bỏ khung và đọc kỳ tự dựng. Không viết thành phần mới.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

Không áp dụng 5.x/6.x: chỉ đổi cấu trúc mã màn hình console, không database, tiền, quyền, hàng đợi, API. Quyền xem doanh số của Tổng quan giữ nguyên (`withActions={canSales}`, ẩn Tải lại/Xuất khi không có quyền).

## Quyết định thay chủ shop

- QĐ-616-a: không đổi tên `SalesReportPage` dù Xuất nhập tồn là báo cáo kho; thêm prop `salesScope` (tắt cho kho). Lý do: kế hoạch ghi đúng tên này, đổi tên lan nhiều tệp. Khác: tách khung `ReportPage`, rủi ro lớn hơn.
- QĐ-616-b: MovementsReport không dùng CellNumber vì không có ô số bấm được.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Số liệu/HTML hai màn không đổi | bản chụp `document.body.innerHTML` Tổng quan (trước và sau bấm một ô số) và Xuất nhập tồn, test tạm đã xóa | vitest chạy bản chụp trước/sau khi sửa, `diff -q` | `IDENTICAL` cả hai tệp |
| Hành vi cũ giữ | Dashboard.test, MovementsReport.test và 16 tệp khác của reports | `npx vitest run src/screens/reports` | 18 tệp, 178 test qua (trước thêm test mới) |
| Đổi kỳ bỏ ô đang mở (trước đó chưa có test) | `Dashboard.test.tsx` "đổi kỳ khi ngăn chi tiết đang mở…" (đã thử bỏ beforeWrite: test đỏ) | `npx vitest run src/screens/reports/Dashboard.test.tsx` | 35 test qua |
| Kiểu, lint | — | `npx tsc --noEmit`; `npx eslint` ba tệp màn + test | sạch |

Tệp màn reviewer cần đọc toàn tệp: `console/src/screens/reports/Dashboard.tsx`, `MovementsReport.tsx`, `SalesReportPage.tsx` (và `useReportPeriod.ts`, `CellNumber.tsx` không đổi).

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (reviewer, 30/11). Không có phát hiện phải sửa. Tệp đã đọc toàn bộ: Dashboard.tsx (phần đổi + toàn diff), MovementsReport.tsx, SalesReportPage.tsx, useReportPeriod.ts, CellNumber.tsx, ReportBanners.tsx, ReportsLayout.tsx, Dashboard.test.tsx (diff). Ghi chú không bắt buộc: test mới dùng `not.toContain("o=")` (hiện qua vì kỳ 7d chỉ ghi `ky=7d`).
CI: ci-task XANH từ xa trên github (run 46339816344).

