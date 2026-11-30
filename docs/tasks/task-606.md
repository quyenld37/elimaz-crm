# Task 606 — Router App dispose

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không có (chỉ console). `App` (props, kiểu xuất) giữ nguyên; chỗ dùng: `main.tsx`.
- Gói phụ thuộc ngược: không áp dụng (không đổi Go).
- Operation OpenAPI bị chạm: không có.
- Chỗ dùng trên màn hình: `console/src/shell/App.tsx` (gốc mọi màn; hành vi điều hướng không đổi), thêm `App.test.tsx`.
- Câu sqlc, bảng, migration: không có.
- Test sẽ chạy: vitest `src/shell/App.test.tsx`, tsc, eslint `src/shell`; ci-task.
- Miễn điều kiện M6-00 (M1–M5 đóng): chủ shop duyệt 27/11. Task 606 là việc sau của Task 568.

## Tái dùng

- Đã kiểm: danh mục dùng chung là của Go; console không có hook router dùng chung (grep createBrowserRouter: chỉ App.tsx).
- Viết mới hook `useBrowserRouter` trong App.tsx vì chỉ App cần.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

Mục 5, 6: không áp dụng (không database, tiền, quyền, hàng đợi, khóa; chỉ vòng đời router phía trình duyệt). Phương án: `useState(createBrowserRouter)` + dispose trong cleanup hỏng dưới StrictMode (router đã dispose bị dùng lại; bản dựng thừa của initializer không được dọn); setState trong effect bị lint cấm; nên dùng `useSyncExternalStore` (subscribe tạo router, unsubscribe dispose).

## Quyết định thay chủ shop

- QĐ-606-a: router tạo ở subscribe của useSyncExternalStore, khung đầu chưa có router (không vẽ gì một nhịp). Vì: đúng cả StrictMode, không bị lint chặn. Khác: useEffect+setState (lint cấm), useMemo (StrictMode dùng lại router đã dispose).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Unmount nhiều lần không rò popstate | `App.test.tsx` mount/unmount nhiều lần | `npx vitest run src/shell/App.test.tsx` | 2 passed (trước khi sửa: 2 failed, removed 0/added) |
| StrictMode không rò, vẫn dựng được | `App.test.tsx` StrictMode | như trên | passed |
| Kiểu, lint | tsc, eslint src/shell | `npx tsc --noEmit; npx eslint src/shell` | sạch |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT. Không phát hiện cần sửa. Ghi chú nhỏ: test StrictMode chưa điều hướng thật (task không đòi); `type DataRouter` xen giữa import (phong cách). CI-task xanh trên GitHub (run 46342226010).

Tệp màn hình reviewer đã đọc đủ tệp: console/src/shell/App.tsx, console/src/shell/App.test.tsx.
