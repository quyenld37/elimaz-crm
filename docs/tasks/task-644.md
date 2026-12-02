# Task 644 — UI ux-2911 UI-BC: Báo cáo + Tiền B1–B11

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (chỉ sửa console/src/screens/{reports,cod,payments}).
- Gói phụ thuộc ngược (go list): không áp dụng (không đụng Go).
- Operation OpenAPI bị chạm, oasdiff: không có; chỉ dùng tham số sẵn của listCodStatements (status, carrierAccountId).
- Chỗ dùng trên màn hình: Tổng quan, Báo cáo (Đơn, Tồn), Đối soát COD, Bảng kê, Nghĩa vụ hoàn.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: vitest các tệp màn sửa (cod/*, reports/*, payments/*), tsc, eslint tệp sửa.

## Tái dùng

- Đã kiểm: console/src/ui (Segmented, ActionMenu, confirm, FilterBar, Select, StatusChip, Tabs).
- Dùng lại toàn bộ thành phần ui/; không thêm thành phần. Thiếu onRowClick của DataTable → bấm cả dòng (B8) làm bằng liên kết kéo giãn bằng CSS của màn.

## Soát thiết kế

Không áp dụng: chỉ đổi giao diện console, không đụng database, tiền (số do máy chủ trả, màn không cộng), quyền (giữ nguyên điều kiện quyền cũ), hàng đợi.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| B1/B4 Cách tính gập (CalcNote) và nút đầu trang luôn hiện | Dashboard.test.tsx (header-actions, CalcNote) | `cd console && npx vitest run src/screens/cod src/screens/reports src/screens/payments` | 29 tệp, 253 test qua |
| B3 gom bộ lọc nhiều chọn vào một nút Lọc + chip; B2 nhóm theo: 4 lựa chọn + "Khác" | OrdersReport.test.tsx | như trên | qua |
| B5 gộp xuất tồn thành một menu "Xuất Excel"; tab tồn dạng segmented | StockReport.test.tsx | như trên | qua |
| B7 lọc trạng thái + hãng ở danh sách bảng kê, trạng thái rỗng khi lọc; B8 bấm cả dòng | StatementsPage.test.tsx | như trên | qua |
| B9 chốt bảng kê hỏi bằng hộp có tóm tắt tiền | StatementDetailPage.test.tsx | như trên | qua |
| B7 lọc "Đang xử lý" còn trang sau: tự tải tiếp (reviewer vòng 2) | StatementsPage.test.tsx ("tự tải tiếp, không báo rỗng") | `npx vitest run src/screens/cod` | 41 test qua |
| B8 CSS chỉ áp bảng kê (class cod-statements), không phủ Lệch đối soát | — (CSS) | đọc cod.css | giới hạn selector |
| Kiểu và lint | — | `npx tsc --noEmit`; `npx eslint <tệp sửa>` | 0 lỗi |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Quyết định thay chủ shop

- QĐ-644-a: số liệu mới của SV-B (Task 636) chưa có trong ui-2911 → làm phần chưa cần số mới; mục ★ cần API mới để lại. Dễ đảo ngược.
- QĐ-644-b: bấm cả dòng (B8) làm bằng liên kết kéo giãn bằng CSS vì DataTable chưa có onRowClick (không sửa ui/). Ghi vào Việc phát hiện thêm.
- QĐ-644-c: lọc ép kiểu thay bằng tra mảng (find) để qua lint, không dùng `as`.

## Việc phát hiện thêm

- ui/DataTable thiếu `onRowClick` (cho T0/634).
- Số liệu ★ của SV-B (so cùng giờ, doanh số theo mã giảm giá…) chưa nối vào màn.

## E2E viết sẵn, chưa chạy

(không có; chủ shop 28/11 bỏ Playwright)

## Reviewer

Vòng 1: CẦN SỬA (CSS B8 phủ Lệch đối soát) → đã sửa. Vòng 2: CẦN SỬA (lọc Đang xử lý còn nextCursor báo rỗng) → đã sửa + test. Vòng 3: xem dưới.
Tệp reviewer đã đọc: reports/{CalcNote,MultiFilter,StockReport,StockExportMenu,InventoryFilters,ProductsExportButton,ReportsLayout,PagedReport}, cod/{ConfirmBar,Paged,StatementsPage}, diff phần còn lại.
Vòng 3: ĐẠT (đọc StatementsPage, StatementsPage.test, Paged, codTestkit, Dashboard, OrdersReport; xác nhận 2 sửa).
Kết luận: ĐẠT
