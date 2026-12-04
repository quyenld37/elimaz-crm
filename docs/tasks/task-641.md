# Task 641 — UI ux-2911 UI-SPK: Sản phẩm + Kho S1–S22

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (task chỉ sửa console; không sửa Go, openapi, queries, migration).
- Gói phụ thuộc ngược (go list): không áp dụng (không đổi Go).
- Operation OpenAPI bị chạm, oasdiff: không đổi hợp đồng; chỉ dùng operation đã có (danh sách sản phẩm có đếm/lọc Task 576, tồn kho, phiếu kho, kiểm kho, nhập Excel, nhà cung cấp, hàng hoàn cũ). Mục ★ cần máy chủ thêm (S5 đường dẫn web, S9 tên người tạo phiếu) bỏ, ghi "Việc phát hiện thêm".
- Chỗ dùng trên màn hình: `console/src/screens/products/*` (ProductList, ProductEdit, VariantGrid, ImageManager, ArticleEditor), `screens/imports/*`, `screens/inventory/*` (Balances, DocumentList, DocumentEdit, Stocktake, Suppliers, opening/*, legacy/*). Màn khác không đổi.
- Câu sqlc, bảng, pha migration: không áp dụng.
- Test sẽ chạy: vitest các tệp test của ba thư mục trên (chạy riêng từng tệp đổi), `npx tsc --noEmit`, `npx eslint` tệp đổi; ci-task một lần. Không Playwright, không tests/e2e.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `console/src/ui/index.ts` (T0 đã có FilterBar, SaveBar, ActionMenu, Drawer, Segmented, Steps, DataTable, useConflict, useUnsavedGuard, confirm/ask, toast Hoàn tác, ImageUpload, FileDrop, Combobox, SearchField); `docs/danh-muc-dung-chung.md` chỉ liệt kê gói Go nên không áp dụng cho console.
- Dùng lại / viết mới vì: dùng lại thành phần ui/ và các `*Rules.ts` của từng màn; không thêm thành phần vào ui/ (chỉ T0 được sửa); thiếu gì thì ghi "Việc phát hiện thêm".

## Soát thiết kế

5.1–5.12 và 6.1–6.13: không áp dụng: task chỉ đổi giao diện console, không đụng database, tiền phía máy chủ, quyền phía máy chủ, hàng đợi, khóa. Phía màn hình giữ nguyên các luật đã có: quyền (catalog.manage, kho, ghi sổ) lấy từ cùng chỗ cũ; sửa (PATCH) chỉ gửi trường đổi; còn `nextCursor` thì chưa coi là hết; khóa thao tác khi đang lưu; 403/đang tải không vẽ như rỗng.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Sửa mẫu: ô Mã/Tên, bảng biến thể, SaveBar "N thay đổi chưa lưu", Bỏ thay đổi, hộp xung đột Ở lại/Tải lại, ngăn Bài viết, số đo | `ProductEdit.test.tsx` (27 ca) | `npx vitest run src/screens/products` | 11 tệp qua |
| Danh sách sản phẩm: nhãn lọc nhanh, URL `loc=`, lọc theo tồn cần kho | `ProductList.test.tsx`, `productRules.test.ts`, `editRules.test.ts` | như trên | qua |
| Nhập Excel: bước, lỗi, kết quả | `ImportPage.test.tsx` (mới) | `npx vitest run src/screens/imports` | qua |
| Kho: tồn, phiếu, kiểm kho (sắp theo mức nghiêm trọng, 4 ô tóm tắt), nhà cung cấp, mở sổ, hàng hoàn cũ (hộp xác nhận Nhập kho) | `Balances/DocumentList/Stocktake/Suppliers/OpeningStocktakePage/CountImport/LegacyReturn` `.test.tsx`, `stocktakeRules.test.ts`, `legacyRules.test.ts`, `m7.css.test.ts` | `npx vitest run src/screens/inventory` | cả ba thư mục: 33 tệp, 447 ca qua |
| Kiểu và lint | — | `npx tsc --noEmit`; `eslint` các tệp đổi | không lỗi |

## Test bị xóa hoặc tắt

- `m7.css.test.ts`: bỏ 3 test so CSS với mockup cũ (`it.each` "giống nguyên mockup" cho `.prog .qrow .lrow .cand .opts .cond .day…`, `.sku` overflow-wrap, cột co được của `.qrow .lrow .cand .prog`). Vì sao: các lớp đó bị xóa khi chuyển màn sang thành phần `ui/` và lớp `.m7-*` (mockup ux-2911); thay bằng test `.m7-*` mới.
- `CountImport.test.tsx`: hai assertion "Không nhận tệp X." đổi sang regex `/^X: /` vì FileDrop của ui/ sở hữu câu từ chối (định dạng "tên: lý do").
- `OpeningStocktakePage.test.tsx`: `getByRole(Hủy phiên)` đổi sang `getAllByRole` vì nút có hai chỗ (thanh trên desktop và dưới điện thoại, ẩn bằng CSS).
- `legacyRules.test.ts`: bỏ test `parseVnDate` (hàm bị xóa, ô ngày dùng ô ngày của ui/).

## Quyết định thay chủ shop

- QĐ-641-a: S5 (đường dẫn web của mẫu) và S9 (tên người tạo phiếu) là mục ★ cần máy chủ thêm trường; bỏ, ghi ở "Việc phát hiện thêm". Vì sao: task chỉ sửa console, không đổi hợp đồng API. Khác: thêm trường API (ngoài phạm vi).
- QĐ-641-b: test dùng data router (`createMemoryRouter`) trong `productsTestkit.renderAt` vì `useUnsavedGuard` (useBlocker) không chạy dưới MemoryRouter; test màn Sửa mẫu mount `DialogHost` cho hộp hỏi xung đột.
- QĐ-641-c: màn Kiểm kho không hiện nút "Về Kiểm kho" thứ hai khi 404 (đã có nút trong NotFoundState).

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- S5 (đường dẫn web của mẫu) và S9 (tên người tạo phiếu): cần máy chủ thêm trường trả về; chưa làm.
- `console/src/screens/inbox/ConversationList.tsx:38` (Task 621, đã có trên ui-2911): cảnh báo eslint `react-hooks/incompatible-library` (useVirtualizer) làm `console-check` đỏ với max-warnings 0; ngoài phạm vi 641, điều phối xử lý.
- `ProductEdit.tsx` dùng `Element.scrollIntoView` khi có ô sai: jsdom không có, test phải stub (đã stub trong test).

## E2E viết sẵn, chưa chạy

(không có; không Playwright theo lệnh chủ shop)

## Reviewer

Kết luận: ĐẠT (lượt 2). Lượt 1 CẦN SỬA: đóng khung nhập Excel giữa lúc đọc sẽ hủy việc đang chạy → đã thêm `onReadingChange` + `busy` cho Drawer + test; và ghi mục "Test bị xóa hoặc tắt". Lượt 2 không còn phát hiện.
Tệp reviewer đã đọc: ProductEdit, Stocktake, OpeningStocktakePage, ImportPage, LegacyReturnForm/Page/List, CountImport, ScanCounter, productsTestkit, stocktake.css, products.css (đọc diff: ProductList, ArticleEditor, các *Rules, Balances, DocumentList, Suppliers, m7Parts, imports.css, m7.css, inventory.css, các test).
