# Task 598 — Tự gửi hãng D2: Cần duyệt — ẩn đơn đã gửi tay/hủy, 409 tải lại, khớp mockup, số đếm menu

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không có (task chỉ đổi màn hình `console/`; không đổi Go, OpenAPI, SQL, migration).
- Gói phụ thuộc ngược (go list): không áp dụng (không đổi gói Go). Màn `dispatch-review` chỉ được nạp qua `route.tsx` tự đăng ký.
- Operation OpenAPI: chỉ dùng lại `listDispatchReviews`, `createShipment`, `cancelOrder` có sẵn; oasdiff không đổi.
- Chỗ dùng trên màn hình: `DispatchReviewPage` (chip Chạy bóng ở đầu trang), `ReviewDialogs` (tải lại khi 409, nút nguy hiểm, "Quay lại"), `ReviewNavCount` mới + `badge` trong `route.tsx`, `ui/FormDialog` thêm prop `submitVariant` (mặc định "primary", mọi chỗ dùng cũ không đổi).
- Câu sqlc, bảng, migration: không. Việc ẩn đơn đã gửi tay/đã hủy do Task 582/583 làm ở máy chủ (`ListDispatchReviews`, `CountDispatchReviews` lọc `status IN ('new','confirmed') AND current_shipment_id IS NULL`; test `TestDispatchReviewLeavesWhenClosed`); task này làm phía màn: đọc lại sau 409.
- Test sẽ chạy: vitest `src/screens/dispatch-review`, `src/ui`, `src/app`; tsc; eslint; prettier.

## Tái dùng

- Đã kiểm: `RequestNavCount`/`OpsNavCount` (mẫu số đếm menu), `NavCount` trong `shared`, `StatusChip`, `PageHeader.actions`, `FormDialog`, `Button` variant `danger`.
- Dùng lại mẫu RequestNavCount cho ReviewNavCount; số đếm lấy từ `counts.total` của chính API danh sách (limit=1), không thêm endpoint. FormDialog thêm prop thay vì tự dựng hộp (luật "màn chỉ dùng ui/").

## Soát thiết kế

Không áp dụng 5.x/6.x về database, tiền, quyền, hàng đợi: không đổi máy chủ. Quyền: badge chỉ vẽ khi màn hiện trên menu (fulfillment.read); chip Chạy bóng chỉ khi có quyền cài đặt tự gửi (API cài đặt cần quyền đó). Đồng thời: 409 → invalidate cùng tiền tố khóa nên danh sách và số đếm menu đọc lại cùng lúc; lỗi khác 409 không tải lại.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Đơn đã gửi tay/hủy biến mất khỏi danh sách | `TestDispatchReviewLeavesWhenClosed` (Task 583, máy chủ) + "Gửi gặp 409 vì nhân viên khác đã gửi tay…" | vitest dispatch-review | qua |
| Sau 409 khi Gửi/Hủy tự tải lại; lỗi khác không tải | "Gửi gặp 409…", "Hủy gặp 409…", "lỗi không phải 409 thì không tải lại danh sách" | `npx vitest run src/screens/dispatch-review src/ui src/app` | 331 qua |
| Khớp mockup: chip Chạy bóng, Hủy đơn nguy hiểm, Quay lại | "khớp mockup: chip Chạy bóng…", `FormDialog submitVariant danger` | như trên | qua |
| Số đếm menu | "số đếm trên menu: hiện tổng… 0 thì không vẽ" | như trên | qua |
| Menu không trùng order | `src/app/screens.test.tsx` (order 44 trùng ops-lists sau merge main → đổi sang 45) | vitest + ci-task xanh (run 46285363865, github) | qua |
| Kiểu, lint | tsc, eslint, prettier | `npx tsc --noEmit; npx eslint …; npx prettier --check` | sạch |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Đổi `order` của màn từ 44 sang 45 (main thêm ops-lists order 44 cùng nhóm "Vận chuyển"); gộp đoạn lặp của test bằng hàm phụ để qua jscpd.

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (hai lượt). Lượt 1: đọc hết DispatchReviewPage.tsx, ReviewNavCount.tsx, dispatchReviewData.ts, DispatchReviewPage.test.tsx, shell/NavCount.tsx. Lượt 2: đọc hết ReviewDialogs.tsx, route.tsx, ui/FormDialog.tsx, FormDialog.test.tsx, app/screens.test.tsx; không chỗ dùng FormDialog nào khác truyền submitVariant. Không có phát hiện phải sửa. Ghi chú: mockup vẽ nút Hủy trong hộp viền đỏ, code dùng variant danger (chênh style, không chặn).

## Gộp vào main

Phiên gộp tuần tự 30/11. `git merge --no-ff --no-commit task-598` vào main (6f26e3ca).

- Xung đột:
  - `console/src/screens/dispatch-review/route.tsx`: main không có dòng `badge`, nhánh thêm `badge: <ReviewNavCount />` → giữ dòng của nhánh (import `ReviewNavCount` đã gộp tự động), `order: 45` hai bên giống nhau.
  - Mã sinh `console/src/api/index.ts`, `console/src/api/sdk.gen.ts`, `internal/httpapi/gen/oas_router_gen.go`: task 598 không đổi `openapi.yaml` (xung đột do lần gộp main vào nhánh trước đó) → lấy bản main rồi `make gen`; kết quả trùng khớp HEAD (`git diff HEAD -- console/src/api internal/httpapi/gen` rỗng).
- Phần gộp so với main chỉ đổi `console/src/screens/dispatch-review/*`, `console/src/ui/FormDialog*.tsx`, tệp task; không đổi Go, OpenAPI, SQL, migration.
- Bằng chứng: merge-test từ xa (cổng tĩnh gồm `console-check`, gen-check, jscpd; test `./tests/arch`, `./internal/httpapi`) — `MERGE-TEST XANH (github)`, run 46302949841 (static 13 phút, test 2 phần xanh), tree d16582d9. Không có test chập chờn.
- Reviewer gộp: ĐẠT, không phát hiện phải sửa (route.tsx giữ badge + import; mã sinh khớp HEAD; không mất phần nào của main/nhánh; order 45 không trùng trong nhóm "Vận chuyển").
