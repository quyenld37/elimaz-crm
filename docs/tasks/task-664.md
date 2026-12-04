# Task 664 — Sửa e2e Playwright theo giao diện bản B trước khi gộp ui-2911 vào main

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A — sửa test e2e và 3 chỗ màn, không đổi API

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (chỉ console).
- Gói phụ thuộc ngược (go list): không áp dụng.
- Operation OpenAPI bị chạm, oasdiff: không; route giả cho operation có sẵn: `e2e/fixtures.ts` thêm `shipments/review`, `fulfillment-dispatch-reviews`, `follow-ups` (trong `api.live()`) và `products/counts`, `deleted-products` (trong `api.catalog()`); `deleted-customers` khai trong `e2e/khach.spec.ts:189`, `deleted-suppliers` trong `e2e/suppliers.spec.ts:63`.
- Chỗ dùng trên màn hình: `products/ProductList.tsx` (ô tìm dựng lại sau "Bỏ mọi bộ lọc"), `products/products.css` (thông báo Hoàn tác ảnh), `inbox/conversation/conversation.css` (dòng "ai đang xem" trên điện thoại).
- Câu sqlc, bảng, pha migration: không.
- Test sẽ chạy: 20 spec e2e bị bản B làm hỏng (`e2e/{staff,roles,health,shell,shell.phone,lost-files,imports,products,product-edit,product-article,product-images,suppliers,stocktake.phone,inbox,hoi-thoai,khach,len-don,order-requests,ma-giam-gia,web-looks}.spec.ts`); vitest `src/screens/products`, `src/screens/inbox`; tsc, eslint, prettier; rồi e2e đủ trên bản gộp main (`CRM_CI_E2E=1 scripts/ci/merge-test.sh`).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `e2e/fixtures.ts` (`api.live`, `api.catalog`) là chỗ khai route giả dùng chung; `src/ui/dateTestkit.ts`.
- Dùng lại / viết mới vì: số đếm menu khai một lần trong `api.live()` (mọi màn đều vẽ menu), route sản phẩm đã xóa/đếm trong `api.catalog()`; spec chỉ khai route riêng của nó.

## Soát thiết kế

Mục 5.1–5.12 và 6.1–6.13: không áp dụng — không đổi dữ liệu, quyền, tiền, hàng đợi, giao dịch hay API; chỉ test trình duyệt với API giả và CSS/trạng thái giao diện. Riêng ô tìm (`ProductList`): đặt state trong lúc vẽ theo mẫu "lưu thông tin từ lượt vẽ trước" của React, chỉ chạy một lần khi `clearing && q === ""`.

## Giao diện

- Loại: N — sửa lỗi vỡ do bản B (nút Hoàn tác bị thanh Lưu che; "đang xem" bị ẩn/cắt trên điện thoại, main cũ có hiện); không đổi bố cục.
- Việc chính: xóa ảnh mẫu rồi hoàn tác được; biết ai đang mở cùng hội thoại để không trả lời trùng.
- Bớt: không thêm chữ; thông báo Hoàn tác gọn về một hàng.
- Ảnh trước/sau: scratchpad `toast/` (trước) → `toast2/` (sau): toast-390, toast-1512, pres-360, pres-390, pres-1512.
- check-ui: chạy sau khi sửa (04/12, `CRM_QA_PORT=5177 npm run check-ui -- --route /san-pham --route /inbox --widths 1512,390,360 --profiles thuong,kho`): TỔNG: 12 lượt, 4 lượt có lỗi, 4 lỗi — cả 4 là mục "Khung cuộn ngang bên trong (soát)" của hàng tab "Lọc nhanh" ở /san-pham 390/360 (tab cuộn ngang trên điện thoại là cố ý, task này không chạm); /inbox 0 lỗi. Không có bản "trước" (sửa của task chỉ hiện sau thao tác: xóa ảnh, có người khác đang xem — chụp bằng chính spec e2e ở 360/390/1512).
- design-critic: Đạt, có lỗi nhỏ (lượt 2, 04/12: 0 Nặng; 1 Vừa critic tự ghi chấp nhận được — thông báo Hoàn tác tự tắt sau 10 giây, che một dải ngắn nội dung phía trên thanh Lưu ở 390; 1 Nhẹ — toast ở 1512 không thẳng mép trái vùng nội dung. Lượt 1 không qua: toast hai hàng che nội dung, "đang xem" bị cắt ở 360/390 — đã sửa. Nền mực đặc là kiểu `.ui-toast` chung, không tính.)

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| 20 spec hỏng do bản B qua lại | 20 spec ở mục Ảnh hưởng | `CRM_E2E_PORT=5165 npx playwright test e2e/{…20 spec…}.spec.ts --project=chromium` | `181 passed (1.3m)` |
| Bỏ mọi bộ lọc xóa cả chữ trong ô tìm | `products.spec.ts` (lọc rỗng → Bỏ mọi bộ lọc) | như trên | qua |
| Hoàn tác ảnh bấm được, không bị thanh Lưu che | `product-images.spec.ts` "xóa ảnh → thông báo Hoàn tác; bấm Hoàn tác → ảnh về đúng chỗ" (1512, 390) | `npx playwright test e2e/product-images.spec.ts --project=chromium` | qua |
| "Trần Minh An đang xem" hiện ở 360/390/1512 | `hoi-thoai.spec.ts` "tin nhắn đủ loại…" | `npx playwright test e2e/hoi-thoai.spec.ts --project=chromium` | 6 passed |
| Unit màn đổi, kiểu, lint | — | `npx vitest run src/screens/products src/screens/inbox`; `npx tsc --noEmit -p .`; `npx eslint e2e src/screens/products src/screens/inbox`; prettier --check | 33 tệp, 360 test qua; TSC-OK; eslint 0 lỗi (1 cảnh báo cũ); prettier sạch |

## Test bị xóa hoặc tắt

Không xóa, không tắt test nào (không `skip`, `fixme`, `.only`). Các kiểm bị thay hoặc nới vì không còn đúng với màn bản B:
- `products.spec.ts`: bỏ kiểm "chỉ dưới 60 dòng nằm trong DOM" (cuộn ảo) — màn không còn cuộn ảo từ Task 572 mà dùng "Tải thêm 50"; thay bằng kiểm 50 dòng → bấm Tải thêm đủ 200 → "Đã xem hết 200 mẫu", không còn nút Tải thêm.
- `stocktake.phone.spec.ts`: dòng mã khớp sổ bản B chỉ hiện "Tồn 10, đang giao 3" (không còn ba số "Trên kệ theo sổ / Đếm / Chênh" và chữ "Không chỉnh"); kiểm "cột hẹp ≤640px" của phiên kiểm thành "hai cột trên máy tính" (`.stk-grid > *`). Dòng lệch sổ vẫn kiểm đủ ba số.
- `suppliers.spec.ts:115-124`: bỏ `toHaveClass(/is-muted/)` và chữ "Đã lưu trữ" trên dòng đã lưu trữ; "nút Dùng lại trên dòng" thành "mục Dùng lại trong menu … của dòng". Bản B chia thẻ "Đang dùng / Đã lưu trữ" (có số) nên dòng không còn làm mờ hay gắn chữ riêng, nút phụ vào menu "…"; thay bằng kiểm số trên hai thẻ (3 và 1) và chuyển sang thẻ Đã lưu trữ.
- `imports.spec.ts:362-364`: câu lỗi `version_conflict` từ `toHaveText` (khớp nguyên) sang `toContainText`. Lỗi giờ hiện bằng `ui/Notice` (`ImportPage.tsx:531`), khung `role="alert"` có thêm biểu tượng tông (`ui-notice-ic`) nên chữ của khung không còn đúng nguyên câu; câu lỗi vẫn kiểm đủ.
- `khach.spec.ts:261`: thêm `.first()` cho "Quá 30 ngày, không hoàn tác được." (ô của `khach/MergeHistory.tsx:86`, nay dựng bằng `ui/DataTable`): lần chạy e2e của task này khớp hơn một phần tử nên chế độ chặt của Playwright báo lỗi; spec chỉ cần thấy câu có mặt, không đếm số lần.
- `products.spec.ts:245` (200 mẫu): "DAM0200" từ `toBeVisible` sang `toBeAttached`. Số dòng đã kiểm chặt hơn ngay trên (`toHaveCount` 50 → 100 → 150 → 200, con trỏ 50/100/150, "Đã xem hết 200 mẫu"); dòng cuối chỉ cần có trong bảng.
- `stocktake.phone.spec.ts:407-408`, `415-416`: mỗi câu báo tách thành hai `toContainText`. Bản B dựng khung báo bằng `ui/Notice` (tiêu đề đậm + phần thân), chữ hai phần nối khác bản cũ; test vẫn kiểm đủ hai nửa câu nhưng không còn kiểm chúng liền nhau.

## Khác kế hoạch

Không có trong kế hoạch mốc: lộ ra khi chạy e2e đủ trên bản gộp `ui-2911` vào main (04/12, run 47297150792: 205 hỏng; main gốc run 47300071064: 106 hỏng).

## Việc phát hiện thêm

- Main hiện tại hỏng sẵn khoảng 85–106 test e2e màn hình không liên quan bản B (run 47300071064), và một phần test Go (`test (2)`) đỏ ở lượt đó.

## Reviewer

Kết luận: ĐẠT (lượt 2, 04/12/2026).

- Lượt 1 (CẦN SỬA, không lỗi mã): mục "Test bị xóa hoặc tắt" thiếu 5 chỗ nới (suppliers 115-124, imports 362-364, khach 261, products 245, stocktake.phone 407-408/415-416); mục Ảnh hưởng ghi sai nơi khai route `deleted-customers`, `deleted-suppliers`. Đã bổ sung tệp task, mã không đổi.
- Reviewer xác nhận: route giả trong `e2e/fixtures.ts` đúng kiểu `types.gen.ts` (`ShipmentReviewPage`, `DispatchReviewPage`, `FollowUpList`, `ProductCounts`, `DeletedItem[]`), spec khai sau vẫn ghi đè được; `ProductList.tsx` đặt state lúc vẽ có điều kiện chặn (`clearing && q === ""` rồi `setClearing(false)`), không lặp vẽ; CSS toast và "đang xem" không ảnh hưởng bố cục khác; không có `skip`, `fixme`, `.only` mới.
- Lượt 2: ĐẠT, ghi chú nhỏ `.stk-wide` → `.stk-grid` trong mục Test bị xóa đã sửa.
