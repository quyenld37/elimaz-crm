# Task 660 — UI ux-2911 SỬA Báo cáo + Tiền + Khách (check-ui)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có; chỉ console (CSS và 2 chỗ TSX).
- Gói phụ thuộc ngược (go list): không áp dụng (không đổi Go).
- Operation OpenAPI bị chạm, oasdiff: không có.
- Chỗ dùng trên màn hình: `reports/reports.css` (`.rp.stack`, `.rp .ui-seg`), `reports/InventoryFilters.tsx` (placeholder ô Kho, dùng ở Tồn và Xuất nhập tồn), `cod/cod.css` (`.cod`, `.cod .stack`, `.cod .ui-seg`), `khach/khach.css` (`.k-page`, `.c-cus mark`), `.cod` còn dùng ở `shipping/CodBox.tsx` (nhận thêm chống tràn), `khach/CustomerProfile.tsx` và `khach/MergeView.tsx` (thêm class `k-page` cho thẻ gốc, không đổi hành vi).
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: vitest `src/screens/reports`, `cod`, `khach` (33 tệp, 332 test) + test mới trong `StockReport.test.tsx`; tsc, eslint, prettier; check-ui 17 route × 1512/1280/390 × thuong,kho (cổng 5170).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: task chỉ console; `Select`, `SELECT_SEARCH_OVER` của `console/src/ui` (đã export), lớp `.stack`, `.ui-seg` có sẵn.
- Dùng lại / viết mới vì: dùng lại `Select` + `SELECT_SEARCH_OVER`; không viết thành phần mới. CSS mới nằm trong CSS của chính màn, ghi đè bằng class của màn (`.rp`, `.cod`, `.k-page`), không sửa `ui/` (việc của Task 654).

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

- 5.x (khớp kiến trúc), 6.x (đồng thời): không áp dụng: chỉ đổi CSS và một thuộc tính placeholder trên màn hình, không chạm database, tiền, quyền, hàng đợi, API.
- Hành vi: ô Kho chỉ thêm chữ gợi ý khi thành ô có tìm (trên 7 kho); từ 7 kho trở xuống là ô chọn thường đã có dòng "Mọi kho" nên không thêm placeholder (tránh hai lựa chọn rỗng).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| 0 lỗi Cuộn ngang cả trang / Tràn mép phải / Chữ tràn khung / Ô thiếu chữ gợi ý / ngoài token trên 17 route | check-ui (bộ kiểm Task 634) | `cd console && CRM_QA_PORT=5170 npm run check-ui -- --route /bao-cao … --route /khach/gop-y --widths 1512,1280,390 --profiles thuong,kho` | Trước: 102 lượt, 63 lượt lỗi, 157 lỗi (Tràn mép phải 25, Cuộn ngang cả trang 11, Màu ngoài token 6, Ô thiếu chữ gợi ý 3 + 48 mục soát). Sau: 44 lượt còn mục, 44 mục, toàn bộ là "Khung cuộn ngang bên trong (soát)"; 0 lỗi chặn. |
| Ô Kho (trên 7 kho là ô có tìm) có chữ gợi ý | `StockReport — tồn hôm nay › trên 7 kho ô Kho thành ô có tìm và có chữ gợi ý` | `npx vitest run src/screens/reports/StockReport.test.tsx` | 12 passed |
| Không hỏng màn cũ | vitest reports, cod, khach | `npx vitest run src/screens/reports src/screens/cod src/screens/khach` | Test Files 33 passed, Tests 332 passed |
| Kiểu, lint, định dạng | tsc, eslint, prettier | `npx tsc --noEmit`; `npx eslint <tệp TSX đổi>`; `npx prettier --check src/screens/reports src/screens/cod/cod.css src/screens/khach` | không lỗi; "All matched files use Prettier code style!" |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Quyết định thay chủ shop

- QĐ-660-1: tên dài không dấu cách (hồ sơ kho 120 ký tự) xuống dòng bằng `overflow-wrap: anywhere` ở gốc màn (`.rp`, `.cod`, `.k-page`) và cột lưới `minmax(0, 1fr)`, thay vì cắt "…" cả tiêu đề (tiêu đề, nhãn, nút chọn khách cần đọc đủ). Phương án khác: cắt "…" kèm title; bỏ vì nút `Chọn <mã> · <tên>` mất thông tin chọn.
- QĐ-660-2: hàng nút chọn nhiều lựa chọn (`Segmented`) cuộn ngang trong khung ở màn của task (`.rp`, `.cod`), giống hàng thẻ, vì thành phần `ui/` không bẻ dòng. Sửa `ui/Segmented` là việc Task 654; khi 654 vào ui-2911, dòng CSS này bỏ được.
- QĐ-660-3: mục "Khung cuộn ngang bên trong (soát)" (bảng, hàng thẻ, mục lục Cài đặt) giữ nguyên theo đề bài; khung/menu/ui là Task 654. Chưa có commit Task 654 trong ui-2911 nên chưa chạy lại sau 654.
- QĐ-660-4: màu `<mark>` ở danh sách khách: lớp cũ `.tbl mark` không còn khớp từ khi danh sách là DataTable, thêm `.c-cus mark` cùng token (`--soft`, `--title`).

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (reviewer, một lượt, không phát hiện phải sửa).
Tệp reviewer đã đọc: InventoryFilters.tsx, ReportsLayout.tsx, ui/Fields.tsx (Select, NativeSelect), toàn bộ diff đã stage, tệp task; CustomerProfile.tsx dòng 480–646 và MergeView.tsx dòng 280–340 (chỉ đổi thẻ gốc thành k-page); CSS đối chiếu qua diff, grep nơi dùng class và token có thật (--soft, --title).
Ghi chú reviewer đã nhận: `.cod` còn dùng ở `shipping/CodBox.tsx:61` nên nhận thêm min-width:0 và overflow-wrap (chỉ chống tràn, không đổi hành vi); `.k-page .ui-btn/.chip` cho chữ xuống dòng trong hồ sơ và màn gộp.
