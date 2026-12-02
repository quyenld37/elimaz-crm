# Task 658 — UI ux-2911 SỬA Sản phẩm + Kho (check-ui)

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m6-bao-cao.md` (đợt chống vỡ ux-2911, sau Task 634). Loại việc (quy trình mục 3): A (chỉ console, không Go, không API).

Phạm vi: route `/san-pham`, `/san-pham/:id`, `/kho/ton`, `/kho/phieu`, `/kho/phieu/:id`, `/kho/kiem-kho`, `/kho/kiem-kho/:id`, `/kho/mo-so`, `/kho/mo-so/:id`, `/kho/nha-cung-cap`. Cổng bộ kiểm 5168.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (không chạm Go). Ký hiệu TS mới: `warehouseSearchHint` và `WarehouseField` (`screens/inventory/WarehouseSelect.tsx`); `warehouseSearchHint` dùng ở Balances, DocumentList, ProductList và trong `WarehouseField`; `WarehouseField` thay hai khối `Select` Kho giống nhau ở Stocktake và OpeningStocktakePage (jscpd báo trùng lượt ci đầu).
- Gói phụ thuộc ngược (go list): không áp dụng, không chạm Go.
- Operation OpenAPI bị chạm, oasdiff: không (không đổi `openapi.yaml`, không đổi `console/src/api`).
- Chỗ dùng trên màn hình: 10 route trên; `WarehouseSelect` còn được `screens/warehouse/ShipmentsToPackPage` nhập (chỉ thêm một hàm xuất, không đổi `WarehouseSelect`). Đổi chữ: Tồn kho "Đang xem N mã hàng ở kho này" (trước: kèm tên kho); nút "Bắt đầu kiểm/đếm <kho>" giữ nguyên chữ, thêm `title`.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: vitest `src/screens/products`, `src/screens/inventory` (31 tệp, 429 test), `tsc --noEmit`, eslint + prettier hai thư mục, check-ui 10 route × 1512/1280/390 × thuong,kho (cổng 5168). Không Playwright, không e2e.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: console chỉ dùng `console/src/ui/` (Select tự thành ô gõ khi > `SELECT_SEARCH_OVER` lựa chọn, Combobox, Button có `title`); `docs/danh-muc-dung-chung.md` chỉ gồm Go nên không liên quan.
- Dùng lại / viết mới vì: dùng lại `SELECT_SEARCH_OVER` của ui (không chép số 7); thêm `warehouseSearchHint` và `WarehouseField` (gộp hai khối Select Kho trùng của Kiểm kho và Mở sổ) thay vì chép chữ gợi ý nhiều lần. CSS dùng lại lớp `wrap-any`, token có sẵn; không thêm màu, cỡ chữ, bo góc mới (đổi 15px → 16px là cỡ trong thang). Lỗi do `console/src/ui/` (PageHeader đường dẫn + tiêu đề dài) để Task 654.

## Soát thiết kế

5.1–5.12: không áp dụng: đổi chỉ ở lớp trình bày console (CSS, placeholder, `title`, một hàm thuần), không dữ liệu mới, không module, không API, không đường ghi, không thư viện mới.
6.1–6.13: không áp dụng: không chạm database, hàng đợi, tiền, tồn, quyền, không gọi ra ngoài; chỉ thay chữ gợi ý và bố cục.

## Quyết định thay chủ shop

- Q1: "Đang xem N mã hàng ở <tên kho>" (Tồn kho) đổi thành "… ở kho này". Vì sao: tên kho 120 ký tự không dấu cách làm thanh "tải thêm" rộng 600 px; tên kho đã nằm ngay ô chọn Kho phía trên. Phương án khác: cắt tên kho bằng "…" trong chuỗi (cần hàm cắt riêng, không có trong ui).
- Q2: ô chọn kho nhiều kho (ô gõ tìm) có chữ gợi ý "Tìm kho theo tên…" chỉ khi nhiều hơn `SELECT_SEARCH_OVER` kho; ít kho vẫn là ô chọn thường (không thêm dòng trống). Phương án khác: luôn thêm placeholder (sẽ thêm lựa chọn rỗng "Tìm kho…" vào ô chọn thường, sai).
- Q3: nút "Bắt đầu kiểm <kho>" và "Bắt đầu đếm <kho>" cắt bằng "…" bằng CSS (`.stk-panel .ui-btn-label`) kèm `title` đủ chữ, tên đọc màn hình giữ nguyên (test hiện có kiểm tên đó).
- Q4: số lỗi còn lại do `PageHeader` (đường dẫn, tiêu đề dài) là của Task 654, theo đề bài không sửa `ui/`; Task 654 chưa vào ui-2911 (`git log ui-2911` không có "Task 654") nên không merge lại được. Xác nhận tạm: thêm 3 quy tắc tạm vào `ui.css` (đã hoàn tác, không commit) thì cả 10 route hết lỗi chặn ở cả hai hồ sơ; vậy sau 654 vào, các lỗi còn lại sẽ hết (chờ chạy lại check-ui sau khi gộp 654).

## Bằng chứng

Bộ kiểm: `cd console && CRM_QA_PORT=5168 node qa/check-ui.ts --route … (10 route) --widths 1512,1280,390 --profiles thuong,kho` (60 lượt). Bảng lỗi theo loại × route (không tính "soát"):

| Loại | Trước | Sau (mã đã commit, chưa có 654) | Sau + 3 quy tắc tạm của ui (đã bỏ) |
|---|---|---|---|
| Ô thiếu chữ gợi ý | 66 (san-pham 3, san-pham/:id 36, kho/ton 3, kho/phieu 3, kho/phieu/:id 6, kho/kiem-kho 3, kho/kiem-kho/:id 9, kho/mo-so 3) | 0 | 0 |
| Cuộn ngang cả trang | 16 (san-pham/:id 3, kho/phieu/:id 3, kiem-kho/:id 3, kiem-kho 2, mo-so 2, mo-so/:id 3) | 9 (san-pham/:id 3, kiem-kho/:id 3, mo-so/:id 3: đều do `ui-crumb` + `ui-ph-row` của PageHeader) | 0 |
| Tràn mép phải | 41 | 18 (cùng 3 route, cùng PageHeader) | 0 |
| Cỡ chữ ngoài thang | 4 (kho/phieu 15px) | 0 | 0 |
| Chữ tràn khung | 0 | 0 | 0 |
| Khung cuộn ngang bên trong (soát) | 21 | 21 (bảng, tab lọc cuộn trong khung ở 390: được phép) | 21 |
| Tổng | 148 lỗi / 42 lượt | 30 chặn + 21 soát | 0 chặn + 21 soát |

Số liệu thô: `before.txt`, `after.txt` (thư mục scratchpad, 148 lỗi trước).

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Ô SKU/Barcode/Giá bán có placeholder; tag màu dài có title | `VariantGrid › mọi ô SKU, Barcode, Giá bán có chữ gợi ý…` | `npx vitest run src/screens/products/VariantGrid.test.tsx` | 11 passed |
| Chữ gợi ý ô chọn kho đúng ngưỡng | `WarehouseSelect.test.ts` (2 ca) | `npx vitest run src/screens/inventory/WarehouseSelect.test.ts` | passed |
| Không hỏng test cũ của hai màn | toàn bộ `products`, `inventory` | `npx vitest run src/screens/products src/screens/inventory` | 31 tệp, 429 test passed |
| Kiểu, lint, định dạng | tsc, eslint, prettier | `npx tsc --noEmit`; `npx eslint src/screens/products src/screens/inventory`; `npx prettier --check src/screens` | không lỗi |

E2E viết sẵn, chưa chạy: không có (chủ shop 28/11: không Playwright).

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

Không sửa `console/src/ui/` (của Task 654). Không đổi bộ kiểm.

## Việc phát hiện thêm

- Task 654 (ui/): `PageHeader` cần `min-width:0` + `overflow-wrap:anywhere` cho `.ui-crumb li` và `.ui-ph-row h1` (đường dẫn, tiêu đề dài không dấu cách đẩy trang rộng 1233px ở 390); `.ui-fld` nên có `grid-template-columns: minmax(0, 1fr)` (nhãn/ô chọn có tên dài làm cột lưới tràn).
- Bảng "Màu" ở `/san-pham/:id` dùng `key={v}` nên trùng khóa khi hai tên màu/size chỉ khác hoa thường ở dữ liệu giả (cảnh báo React ở check-ui); dữ liệu thật không trùng, không sửa.
- Chạy lại check-ui cả 10 route sau khi Task 654 vào ui-2911 (điều phối).

## Tệp reviewer phải đọc (luật review màn)

Reviewer đọc toàn bộ `git diff --cached` của 13 tệp: inventory/{Balances,DocumentEdit,DocumentList,Stocktake,WarehouseSelect}.tsx, WarehouseSelect.test.ts, opening/OpeningStocktakePage.tsx, inventory.css, stocktake.css, products/{ProductList,VariantGrid}.tsx, VariantGrid.test.tsx, products.css; đọc thêm toàn tệp ui/Fields.tsx, ui/Button.tsx, styles.css. Reviewer nói rõ KHÔNG đọc hết từng tệp màn ngoài phần diff (diff đã gồm mọi dòng đổi).

## Reviewer

Kết luận: ĐẠT. Không có phát hiện phải sửa (reviewer, lượt 1). Ghi chú: số liệu check-ui và vitest do reviewer không chạy lại được; ci-task xanh (run 46965070751).
