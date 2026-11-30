# Task 609 — chuyển màn còn lại sang ui/ phần 1 (kho, sản phẩm)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không có (chỉ console). Ký hiệu TS mới: `RowDrag` và prop `rowDrag` của `DataTable` (thêm, không đổi chỗ dùng cũ; 0 tham chiếu cũ bị ảnh hưởng).
- Gói phụ thuộc ngược (go list): không áp dụng (không đổi Go).
- Operation OpenAPI bị chạm, oasdiff: không có.
- Chỗ dùng trên màn hình: 13 tệp inventory/products (DocumentEdit, DocumentList, Stocktake, LegacyReturnForm/List, m7Parts, CountImport, OpeningStocktakePage, ScanCounter, ArticleEditor, ImageManager, ProductEdit, VariantGrid) gỡ khỏi `console/eslint-legacy-ui.json`; 5 bảng tay → `DataTable` (DocumentEdit, DocumentList, CountImport, OpeningStocktakePage, VariantGrid), 1 `<dialog>` → `Dialog`, ~65 nút `btn` → `Button`. `DataTable` dùng thêm ở 3 chỗ mới + VariantGrid.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: vitest `src/screens/inventory`, `src/screens/products`, `src/ui`; tsc; eslint toàn `src`.

## Tái dùng

- Đã kiểm: `console/src/ui/index.ts` (Button, DataTable, Dialog) và 575 (cùng kiểu chuyển).
- Dùng lại Button, DataTable, Dialog. Viết thêm duy nhất `rowDrag` cho DataTable vì VariantGrid cần dòng kéo thả (`draggable`, `data-key`) mà DataTable chưa có; có test.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

Không áp dụng cho Go/DB/tiền/quyền: chỉ đổi lớp trình bày console, không đổi hợp đồng API, quyền, hay thứ tự khóa. Hành vi đổi: (1) "Xem lần nhập cũ" ở LegacyReturnForm thành nút (không còn neo `#kien-`; danh sách vẫn tự cuộn nhờ `onJump`); (2) hộp xác nhận của Stocktake dùng `Dialog` của ui/ (Esc, nền, ✕ đóng); không hộp nào trong 13 tệp có ô nhập nên không cần hỏi 'bỏ thay đổi'.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| 13 tệp hết vi phạm luật `no-restricted-syntax` sau khi gỡ khỏi ngoại lệ | eslint | `npx eslint src/screens src/ui` | 0 lỗi |
| Hành vi màn không đổi | vitest 50 tệp trong inventory, products, ui | `npx vitest run src/screens/products src/ui src/screens/inventory` | 50 passed, 652 tests passed |
| Dòng kéo thả của DataTable | `DataTable.test.tsx` "rowDrag: dòng có data-key…" | `npx vitest run src/ui/DataTable` | 20 passed |
| Kiểu | tsc | `npx tsc --noEmit` | không lỗi |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Quyết định thay chủ shop

- QĐ-609-a: bảng biến thể (VariantGrid) kéo thả dùng `DataTable` + prop mới `rowDrag` thay vì làm component riêng. Vì vậy ít mã mới nhất, đảo ngược dễ. Khác: viết `EditableGrid` riêng trong ui/ (nặng hơn, chưa cần).
- QĐ-609-b: dưới 760px dòng biến thể/phiếu theo bố cục thẻ của DataTable chứ không còn thẻ `data-label` cũ; không có mockup ux-2911 riêng cho 13 màn này, giữ bố cục đúng cột.
- QĐ-609-c: bỏ luật CSS `.toast .btn`, `.m7 .toast .btn`, `.vtbl .c-*` đã chết; `.big-acts .btn` → `.big-acts .ui-btn`.

## E2E viết sẵn, chưa chạy

Không đổi selector e2e (không tệp e2e nào dùng lớp `btn`).

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (reviewer, 30/11). Không có phát hiện ảnh hưởng tính đúng. Ghi chú: số bảng là 5 (đã sửa ở mục Ảnh hưởng); `.block-gap` ở article.css còn nhưng không dùng (chỉ giao diện).
Tệp reviewer đã đọc: VariantGrid.tsx (nguyên tệp); diff đầy đủ + mã quanh chỗ đổi của DocumentEdit, DocumentList, Stocktake, m7Parts, LegacyReturnForm/List, CountImport, OpeningStocktakePage, ScanCounter, ArticleEditor, ImageManager, ProductEdit, ui/DataTable (+ Dialog, Button, các test và css đã sửa).
CI từ xa (github, run 46340643065): XANH.

### Review bổ sung đọc đủ tệp (30/11)
Hai reviewer song song, cả hai ĐẠT, không lỗi ảnh hưởng tính đúng.
Tệp đã đọc TOÀN TỆP (Read): nhóm 1 — DocumentEdit.tsx (1070 dòng), DocumentList.tsx, Stocktake.tsx, legacy/LegacyReturnForm.tsx, legacy/LegacyReturnList.tsx, m7Parts.tsx, ui/DataTable.tsx (+ Dialog.tsx, Button.tsx). Nhóm 2 — opening/CountImport.tsx, opening/OpeningStocktakePage.tsx, opening/ScanCounter.tsx, products/ArticleEditor.tsx, products/ImageManager.tsx, products/ProductEdit.tsx, ui/index.ts (+ DataTable.tsx). VariantGrid.tsx đã đọc toàn tệp ở lượt trước.
Soát: không mất chữ/nút/quyền; nút nguy hiểm (Hủy phiếu, Hủy phiên) còn `danger`; disabled khi đang lưu còn đủ; đang tải không vẽ như rỗng; bảng dưới 760px cuộn ngang qua `.ui-dt-scroll`.
Một điểm thật nhỏ đã sửa: `DataTable` không nhận luật `.tbl tr.is-err/.is-muted` nên dòng lỗi (CountImport, OpeningStocktake) và dòng phiếu hủy mất tô màu → thêm hai luật `.ui-dt tr.is-err td`, `.ui-dt tr.is-muted td` vào `ui/ui.css`. Không sửa: `Dialog` chưa có `busy` (bản cũ cũng đóng được bằng Esc, server chặn bằng version); mất lớp `grow` ở 2 nút ImageManager (chỉ giao diện).
