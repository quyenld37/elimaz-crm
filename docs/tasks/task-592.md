# Task 592 — Số chưa đọc của Hộp chat trên menu (API đếm)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không có (không đổi Go ngoài một test mới). Console: thêm `useConversationCounts`, `ChatNavCount` (gói inbox); InboxPage đổi sang dùng hook chung (cùng khóa `conversation.changed/counts`).
- Gói phụ thuộc ngược (go list): không đổi mã Go; chỉ thêm test ở `conversation/internal/query`.
- Operation OpenAPI bị chạm, oasdiff: không đổi. `countConversations` (GET /api/v1/conversations/counts, Task 159) đã có, đã lọc theo Page người xem và tenant; dùng lại.
- Chỗ dùng trên màn hình: mục "Hộp chat" của menu (khung Layout, qua `badge` của route /inbox, NavCountSink); cột Page của InboxPage.
- Câu sqlc, bảng, pha migration: không đổi (CountConversationsByPage có sẵn).
- Test sẽ chạy: `TestUnreadBadgeCounts_Task592`, `TestPageScope_PQ04` (có sẵn), vitest gói inbox/app/shell, tsc, eslint.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `NavCount` (shared), mẫu `OpsNavCount`/`RequestNavCount`, API countConversations.
- Dùng lại / viết mới vì: dùng lại API và NavCount; viết mới `ChatNavCount` (chỉ 8 dòng, như các badge khác) và gom truy vấn đếm vào một hook để hai nơi cùng khóa.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

5.x không áp dụng trừ: quyền/Page — dùng API sẵn có, máy chủ lọc theo Page của người xem (`access.VisiblePages`), RLS theo tenant. 6.x: chỉ đọc, không khóa, không ghi; không retry tx. Số đếm = số HỘI THOẠI còn tin chưa đọc (không phải số tin). Realtime: cùng khóa `conversation.changed` nên báo hiệu sẵn có làm mới badge; không thêm kênh. Người không có conversation.read không có mục menu nên không gọi API; lỗi 403/đang tải → không vẽ.

## Quyết định thay chủ shop

- Không thêm API mới: `countConversations` đã đủ (theo Page, đúng tenant). Phương án khác (endpoint `unread` riêng) bị bỏ vì trùng lặp.
- Badge hiện số hội thoại chưa đọc, nền thường (không đỏ "quá hạn" như danh sách vận hành), vì không có hạn.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Đếm đúng theo Page, tenant khác không lọt, đã đọc không tính, không quyền → 0 | TestUnreadBadgeCounts_Task592 | go test -race -count=1 -run '^TestUnreadBadgeCounts_Task592$' ./internal/modules/conversation/internal/query/ | ok |
| Badge cộng các Page, 0/lỗi 403 không vẽ, tải lại theo báo hiệu | ChatNavCount.test.tsx (3 ca) | npx vitest run src/screens/inbox src/app src/shell | 33 file, 312 test qua |
| Route /inbox có badge, trang ẩn không | route.test.tsx | như trên | qua |
| tsc, eslint, prettier | - | npx tsc --noEmit; npx eslint src/screens/inbox | sạch |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (không có phát hiện phải sửa).
Tệp reviewer đã đọc: InboxPage.tsx, route.tsx (đọc hết); diff ChatNavCount.tsx, useConversationCounts.ts, ChatNavCount.test.tsx, route.test.tsx, card_test.go; shell/NavCount.tsx, shell/Layout.tsx (đoạn menu); docs/tasks/task-592.md.
ci-task: XANH từ xa trên github (run 46277690061).
