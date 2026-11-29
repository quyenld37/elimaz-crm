# Task 572 — M4 Sản phẩm + Kho sang ui/

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có — chỉ đổi console (TypeScript). Không đổi Go, openapi, migration.
- Gói phụ thuộc ngược (go list): không áp dụng (không chạm Go).
- Operation OpenAPI bị chạm, oasdiff: chỉ GỌI thêm (không sửa hợp đồng): listProducts (đã có sold30d, sizes), deleteProduct, restoreProduct, listDeletedProducts, deleteSupplier, restoreSupplier, listDeletedSuppliers (Task 570), listBalances (giữ nguyên).
- Chỗ dùng trên màn hình: `screens/products/ProductList.tsx` (+ lưới ảnh, productRules.ts), `screens/inventory/Balances.tsx` (+ gom theo mẫu, stockRules.ts), `screens/inventory/Suppliers.tsx`; bỏ 3 tệp khỏi `console/eslint-legacy-ui.json`. Export `PAGE_SIZE`, `SEARCH_DELAY_MS`, `useDebounced`, `signed`, `discontinued` của Balances.tsx còn được tệp khác nhập (grep trước khi xóa).
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: vitest ProductList.test, Balances.test, Suppliers.test, productRules.test, stockRules.test; tsc --noEmit; eslint tệp sửa. Không Playwright, không e2e (luật chủ shop 28/11).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `console/src/ui/index.ts` (PageHeader, Tabs, FilterBar, DataTable, Segmented, Select, Button, ActionMenu, StatusChip, ProductThumb, confirmDelete, toast, PageState); `app/idempotency` (useWriteAction).
- Dùng lại / viết mới vì: viết mới `app/softDelete.tsx` (luồng xóa mềm + bảng Đã xóa) vì Sản phẩm và Nhà cung cấp cùng mục đích, cùng lý do đổi, jscpd bắt trùng; Khách (M5) dùng lại sau. Dùng lại toàn bộ thành phần ui/ ở trên; viết mới chỉ hai hàm thuần của màn (gom số dư theo mẫu, Tồn trong kho) vì chưa có nơi khác, đặt cạnh màn.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

- 5.x Khớp kiến trúc: chỉ console; không SQL, không module Go; mọi ghi qua `useWriteAction` (Idempotency-Key, retry_later). Quyền: nút Xóa/Khôi phục chỉ hiện khi có `catalog.manage` / `inventory.suppliers.manage` (máy chủ vẫn kiểm).
- 6.x Đồng thời: xóa/khôi phục gửi `version` đang xem; 409 version_conflict → câu "đã thay đổi, tải lại"; bảng khóa thao tác khi đang tải lại; Hoàn tác sau xóa = gọi restore với version DeletedItem trả về.
- Tiền, tồn: màn chỉ đọc số máy chủ tính; "Tồn trong kho" = Tồn − Đang giao tính ở console (QĐ-572-2), không ghi.

## Quyết định thay chủ shop

- QĐ-572-1 Phạm vi: chuyển 3 màn dùng hằng ngày và bị HV17/HV18/S1/N2 chạm — Danh sách sản phẩm, Tồn kho, Nhà cung cấp. Các tệp lớn còn lại của Sản phẩm/Kho (ProductEdit, VariantGrid, ImageManager, ArticleEditor, DocumentEdit, DocumentList, Stocktake, opening/*, legacy/*, m7Parts; ~9.000 dòng) giữ trong `eslint-legacy-ui.json`, chuyển ở task sau. Phương án khác: chuyển hết (loại: rủi ro hỏng màn sửa mẫu, kiểm kho đang dùng, không kiểm được kỹ).
- QĐ-572-2 "Tồn trong kho" = Tồn − Đang giao (đúng ghi chú Nhanh `docs/nhanh-survey/stock-state-model.md`: 2 − 8; trên kệ còn bao nhiêu). "Đang giữ" đổi chữ thành "Tạm giữ" ở màn Tồn kho. Phương án khác: thêm trường API (loại: đổi hợp đồng ngoài phạm vi).
- QĐ-572-3 Bỏ cuộn ảo (TanStack Virtual) ở danh sách sản phẩm: DataTable có "Tải thêm 50", trang 50 dòng không cần ảo hóa.
- QĐ-572-4 4 ô tóm tắt tồn kho và nhãn lọc nhanh có số (Sắp hết, Thiếu ảnh…) cần API đếm chưa có → không làm, ghi "Việc phát hiện thêm". Giữ lọc "Thiếu so với phần giữ" (onlyShort).
- QĐ-572-5 Gom theo mẫu của Tồn kho làm ở console trên các trang listBalances đã tải (nhóm theo mã mẫu); Balance không có ảnh mẫu nên dòng mẫu chưa có ảnh. "Theo mã" giữ nguyên để quét barcode.
- QĐ-572-6 Xóa mẫu / nhà cung cấp là xóa mềm 30 ngày khôi phục được nên KHÔNG bắt gõ chữ xác nhận (HV22: chỉ việc không hoàn tác mới gõ); dùng confirmDelete nêu "khôi phục được 30 ngày", rồi toast có nút Hoàn tác.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| HV17 nút Bảng / Lưới ảnh, lưới dùng ảnh to, lưu trên URL | ProductList.test "Lưới ảnh: nút chuyển…", "mở bằng ?xem=luoi"; productRules.test coverUrl, view/tab URL | `cd console && npx vitest run src/screens/products` | 11 tệp, 182+ test qua |
| Cột Size còn bán được (hết gạch, ≤2 đỏ), Bán 30 ngày | ProductList.test "cột Bán 30 ngày luôn có…"; productRules.test sizeChips | như trên | qua |
| HV18 tồn kho gom theo mẫu, Theo mã quay về kiểu cũ | Balances.test "mặc định gom theo mẫu…", "dòng mẫu có mã thiếu…"; stockRules.test groupByProduct | `npx vitest run src/screens/inventory` | qua |
| N2 "Tạm giữ" + cột "Tồn trong kho" = Tồn − Đang giao | Balances.test (tiêu đề cột và số 22/19/1/3/3/15); stockRules.test inShelf (2 − 8 = −6) | như trên | qua |
| S1 xóa mẫu: version đọc lúc xóa, khóa chống trùng, Hoàn tác | ProductList.test "xóa: hộp nêu khôi phục 30 ngày…", "Không xóa…", "không có catalog.manage…" | vitest ProductList | qua |
| S1 thẻ Đã xóa mẫu + Khôi phục (version của mục) | ProductList.test "thẻ Đã xóa…", "mở bằng ?tab=da-xoa…" | vitest ProductList | qua |
| S1 nhà cung cấp: xóa, chặn supplier_in_use, Đã xóa, Khôi phục, quyền xem | Suppliers.test "xóa: hộp xác nhận…", "xóa bị chặn…", "thẻ Đã xóa…", "chỉ có quyền xem…" | vitest Suppliers | 11 test qua |
| Ảnh mất khác chưa có ảnh (ui) | Display.test "ProductThumb ảnh mất" | `npx vitest run src/ui` | qua |
| Xóa mẫu: gửi lại cùng khóa mang cùng version, đọc mẫu một lần (reviewer lần 1); 409 báo câu Việt; đọc mẫu lỗi thì không xóa | ProductList.test "lỗi tạm (retry_later) → gửi lại CÙNG khóa…", "người khác vừa sửa mẫu (409…", "không đọc được mẫu (404)…" | vitest ProductList | qua |
| Tồn kho gom theo mẫu: nhắc số cộng chỉ tính mã đã tải khi còn trang sau | Balances.test "còn trang sau: theo mẫu có dòng nhắc…" | vitest Balances | qua |
| Xóa mềm dùng chung (useSoftDelete, DeletedItemsTable) | các test xóa / Đã xóa của ProductList.test và Suppliers.test (jscpd đỏ lần 1 vì hai màn chép nhau → gom vào `app/softDelete.tsx`) | như trên | qua |
| Cổng tĩnh + kiểm từ xa | ci-task | chạy ci-task một lượt, run 46262207013 trên github | CI-TASK XANH, static success (jscpd, console-check, lint, gitleaks) |
| Kiểu, lint, 3 tệp bỏ khỏi danh sách legacy | tsc, eslint | `npx tsc --noEmit`; `npx eslint src/screens/products src/screens/inventory src/ui` | không lỗi |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Tệp task này không có trong PLAN; theo bảng task UI 29/11 (dòng M4, HV17, HV18, N2, S1). Phạm vi thu hẹp theo QĐ-572-1.
- QĐ-572-7 Danh sách mẫu (ProductListItem) không mang `version` mà deleteProduct đòi version: lúc xóa đọc `getProduct` lấy version rồi xóa; máy chủ vẫn so version nên mẫu vừa bị sửa giữa hai lệnh thì 409. Phương án khác: thêm `version` vào ProductListItem (loại: đổi hợp đồng ngoài phạm vi).
- QĐ-572-8 Tiêu đề trống khi lọc đổi từ `Không có mẫu khớp "…"` thành câu chung của DataTable "Không có kết quả nào khớp" kèm dòng "Đang lọc: …" (theo thành phần chuẩn).
- Hàng đã bỏ: dòng tồn kho thiếu không còn nền đỏ cả dòng, chỉ chữ đỏ + câu "Thiếu N so với phần giữ" (DataTable không có kiểu dòng).
- Thêm vào ui/: prop `lost` của ProductThumb (ảnh bìa mất khác chưa có ảnh).

E2E viết sẵn, chưa chạy: không có (luật chủ shop 28/11: không Playwright).

## Việc phát hiện thêm

- 4 ô tóm tắt Tồn kho (Có thể bán, Tạm giữ, Hết hàng, Thiếu so với phần giữ) và nhãn lọc nhanh có số ở Sản phẩm (Sắp hết, Hết hàng, Thiếu so với phần giữ, Ngừng bán, Thiếu ảnh) cần API đếm theo kho chưa có: giao task A1 mở rộng.
- Ảnh mẫu ở dòng mẫu của Tồn kho: Balance chưa có `cover`; cần thêm trường ở API listBalances.
- Còn ở danh sách legacy lint (chưa chuyển): ProductEdit, VariantGrid, ImageManager, ArticleEditor, DocumentEdit, DocumentList, Stocktake, opening/*, legacy/*, m7Parts, WarehouseSelect, SupplierPicker.
- Màn Khách chưa có nút Xóa/Đã xóa của S1 (thuộc M5).

## Reviewer

Kết luận: ĐẠT (lần 2).

Lần 1: CẦN SỬA — `getProduct` nằm trong hàm ghi của useWriteAction nên gửi lại cùng khóa có thể mang version khác. Đã sửa: `useSoftDelete` có bước `prepare` đọc version MỘT LẦN sau khi xác nhận, trước khi ghi; thêm 3 test (retry_later cùng khóa và cùng version, 409 version_conflict, getProduct 404 không xóa), dòng nhắc số cộng theo mẫu chỉ tính mã đã tải, clearToasts ở afterEach.

Lần 2: ĐẠT, không còn phát hiện về tính đúng. Ghi chú không bắt buộc của reviewer: test retry chứng minh "đọc một lần" (getProduct luôn trả version 4), đủ cho yêu cầu.
