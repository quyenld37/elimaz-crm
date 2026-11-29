# Task 569 — C4 DataTable, FilterBar, SaveBar… ui/ (rà UI 29/11 b2)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không có (task chỉ chạm `console/`, không có mã Go).
- Gói phụ thuộc ngược (go list): không áp dụng (không đổi Go).
- Operation OpenAPI bị chạm, oasdiff: không có.
- Chỗ dùng trên màn hình: thêm 8 thành phần mới vào `console/src/ui/` (DataTable, Pager, BulkBar, PageHeader, Tabs, FilterBar, SaveBar, Steps), chưa màn nào dùng (màn chuyển dần ở M1–M7). Sửa 3 chỗ có sẵn của C2/C3: `confirmDelete` (dialogHost.tsx: ô gõ chữ dùng TextField, biểu tượng thùng rác ở Dialog.tsx tone danger), `MoneyField` (Fields.tsx). Chỗ dùng của `confirmDelete`/`MoneyField` ngoài ui/: chưa có màn nào (grep). Thêm mục 4 và 8 vào trang Bộ component.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: vitest các tệp `src/ui/*.test.tsx` mới và sửa, `src/screens/bo-component/*.test.tsx`; `npx tsc --noEmit`; eslint các tệp sửa. Không Playwright.

## Tái dùng

- Đã kiểm: `docs/danh-muc-dung-chung.md` chỉ liệt kê Go, không có thành phần console. Đã đọc `console/src/ui/` (Button, Checkbox, ActionMenu, PageState/EmptyState/ErrorState, Notice, Dialog, TextField, useUnsavedGuard) và mockup bo-component mục 4, 8.
- Dùng lại: Checkbox (chọn dòng, chọn tất cả), ActionMenu (⋯ mỗi dòng), Button, SearchField (FilterBar), EmptyState/ErrorState (trạng thái bảng), `.ui-sk` (khung xương), token màu/cỡ của ui.css. Viết mới vì chưa có: bảng, phân trang số, thanh chọn hàng loạt, đầu trang, thẻ, thanh lọc, thanh lưu, các bước (mỗi cái một mục đích và một lý do đổi riêng).

## Soát thiết kế

Mục 5.x và 6.x về database, tiền, quyền, hàng đợi, khóa, transaction: không áp dụng (task chỉ có giao diện thuần, không gọi API, không đọc ghi dữ liệu).
Các câu liên quan giao diện: (1) bảng đang tải lại khi đã có dữ liệu thì khóa mọi thao tác (chọn, sắp xếp, ⋯, tải thêm) để không ghi chồng; (2) SaveBar khóa nút Lưu khi đang lưu và Ctrl/⌘S không chạy lại khi đang lưu hay không có thay đổi; (3) chọn dòng theo `rowKey`, dòng biến mất sau khi dữ liệu đổi thì bị bỏ khỏi số đã chọn; (4) màn hiển thị đủ trạng thái tải/trống/lỗi, không vẽ lỗi như bảng rỗng.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| DataTable: bảng có tên, cột số canh phải, tên dài cắt, chân bảng chỉ khi có `footer`, sắp xếp báo aria-sort | `DataTable.test.tsx` › "DataTable: dữ liệu" (3 ca) | `npx vitest run src/ui src/screens/bo-component` | 22 tệp, 223 test qua |
| Chọn nhiều: ô đầu bảng một phần/tất cả, giữ mục ở trang khác, mục không còn trong trang | `DataTable.test.tsx` › "chọn nhiều" (3 ca) | như trên | qua |
| ⋯ mỗi dòng có tên theo dòng | `DataTable.test.tsx` › "thao tác mỗi dòng" | như trên | qua |
| Tải lần đầu (khung xương đúng số cột), tải lại (giữ bảng, thanh chạy, khóa thao tác), trống thật, trống do lọc, lỗi | `DataTable.test.tsx` › "trạng thái" (5 ca) | như trên | qua |
| Tải thêm: tổng biết/không biết, `hasMore` chưa coi là hết, đang tải khóa nút | `DataTable.test.tsx` › "tải thêm" (3 ca) | như trên | qua |
| Pager (cửa sổ trang, aria-current, cỡ trang, khóa), BulkBar (ẩn khi 0, lý do khóa, busy), PageHeader, Tabs (phím), FilterBar (debounce, thẻ ×, Bỏ mọi bộ lọc, panel), SaveBar (Ctrl/⌘S, đang lưu, lý do khóa, gỡ listener), Steps | `Layout.test.tsx` (pageWindow, Pager, BulkBar, PageHeader, Tabs, FilterBar, SaveBar, Steps) | như trên | qua |
| Hộp xóa dùng thùng rác, ô gõ chữ là TextField | `dialogHost.test.tsx` › "hộp xóa dùng biểu tượng thùng rác…", "typeToConfirm…" | như trên | qua |
| MoneyField chặn kéo thả, tự điền kiểu lạ; Backspace/Delete nhảy qua dấu chấm nhóm | `Fields.test.tsx` › 2 ca mới "kéo thả…", "Backspace…" | như trên | qua |
| Trang Bộ component có mục 4 và 8 | `ComponentGallery.test.tsx` | như trên | qua |
| Kiểu và lint | tsc, eslint | `npx tsc --noEmit && npx eslint src/ui src/screens/bo-component` | không lỗi |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có kế hoạch riêng cho C4; làm theo mockup bo-component mục 4, 8 và dòng C4 trong bảng task rà UI.)

## Quyết định thay chủ shop

- QĐ-569-1: `DataTable` chỉ có "Tải thêm" (cursor) và `Pager` là thành phần riêng (báo cáo, nhật ký), không trộn. Vì mockup nói hai kiểu dùng khác nhau. Phương án khác: tích hợp Pager trong DataTable (bỏ vì ép màn chọn một kiểu).
- QĐ-569-2: sắp xếp do màn quyết định chiều (`onSort(key)`), bảng chỉ hiện mũi tên và `aria-sort`; vì sắp xếp thật có thể ở máy chủ.
- QĐ-569-3: Ctrl/⌘S luôn chặn hộp "Lưu trang" của trình duyệt khi SaveBar có mặt, nhưng chỉ lưu khi có thay đổi, không đang lưu, không bị khóa lý do.
- QĐ-569-4: thêm `disabled` cho `ActionMenu` (cần để khóa khi bảng tải lại); đổi `.ui-dlg-input` bằng TextField nên xóa CSS cũ của ô gõ chữ.
- QĐ-569-5: MoneyField: kéo thả kiểm như dán (`isPasteableMoney`); tự điền (`insertReplacementText`) chỉ nhận số liền hoặc có chấm nhóm; Backspace/Delete cạnh dấu chấm nhóm nhảy qua dấu chấm.

## E2E viết sẵn, chưa chạy

(không có: chủ shop 28/11 không dùng Playwright cho CRM.)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (reviewer, 29/11). Không có phát hiện ảnh hưởng tính đúng. Ghi chú: lần Backspace đầu cạnh dấu chấm chỉ dời con trỏ, chữ số xóa ở lần sau (chủ ý, QĐ-569-5). ci-task XANH trên github (run 46245102364).
