# Task 604 — API lịch sử cuộc gọi, khung Cần gọi lại

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài: THÊM `fulfillment.CallbackCallsFilter`, `CallbackCall`, `CallbackCallsPage`, `(*Service).ListCallbackCalls`, handler `(*handler).ListCallbackTaskCalls`; không đổi ký hiệu có sẵn (0 chỗ tham chiếu cũ phải sửa).
- Gói phụ thuộc ngược: fulfillment ← httpapi (handler mới) ← cmd/crm; không gói nào khác nhập thêm.
- OpenAPI: THÊM `GET /api/v1/callback-tasks/{id}/calls` (listCallbackTaskCalls, x-permission fulfillment.callbacks.work) và schema CallbackCall, CallbackCallPage; chỉ thêm nên oasdiff không báo phá vỡ.
- Màn hình: khung gọi `console/src/screens/ops-lists/CallbackDrawer.tsx` (Cần gọi lại) thêm phần "Lịch sử" (tệp mới `CallbackHistory.tsx`); sửa `opsData.ts` (khóa truy vấn) nếu cần.
- sqlc: THÊM câu `ListCallbackCalls` trong `queries/fulfillment/callbacks.sql`; đọc `fulfillment.callback_task_logs` (index callback_task_logs_task), `callback_tasks`, `shipments` (index shipments_order_created). KHÔNG migration (bảng và log có từ 0300; số 06xx không dùng).
- Test: `-run` các test mới trong `internal/modules/fulfillment` (callbacks_calls_test.go) và `internal/httpapi` (test handler lịch sử); vitest `CallbacksPage.test.tsx`/`CallbackHistory.test.tsx`; tsc, eslint tệp sửa; ci-task một lần.

## Tái dùng

- Đã kiểm `docs/danh-muc-dung-chung.md` và tìm trong code: con trỏ keyset `lists.Cursor` (+ `parseListCursor`, `pageLimit`, `cursorAfter`), `sellerOwns`/`fulfillment.CheckSeller`, `actorNamesOf`/`staffNames`, `h.inventoryRead`, `catalog.DefaultSeller`, màn `Drawer`, `PageState`, `Button`, `StatusChip` của ui/.
- Dùng lại hết các thứ trên. Viết mới chỉ: câu SQL đọc nhật ký theo đơn (chưa có đường đọc log), hàm module và handler mỏng, thành phần `CallbackHistory` (phần của khung gọi, không có chỗ dùng chung).

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

5.x (khớp kiến trúc): đọc thuần trong `tenancy.WithTenant` qua `h.inventoryRead`; SQL tĩnh ở queries/ qua sqlc; người bán lọc ở câu (log → việc → vận đơn.seller_id = người bán mặc định, ADR-29) và kiểm `sellerOwns` cho việc gốc → việc của người bán khác 404 (không phân biệt với không có); quyền `fulfillment.callbacks.work` như ba API Cần gọi lại; không SĐT, địa chỉ (ghi chú đã che từ lúc ghi, không tin chỉ vào đó: không trả thêm trường nào khác); phân trang keyset (created_at, id) giảm dần, limit mặc định 50 tối đa 100; không đổi mã sinh tay; không gọi ra ngoài; lỗi: ErrCallbackNotFound→404 đã có, con trỏ hỏng→ErrInvalidPage đã có ánh xạ.
6.x (đồng thời): chỉ đọc, không khóa, không ghi nên không thứ tự khóa, không RetryTx lặp; log chỉ ghi thêm nên trang không đổi giữa hai lần đọc trừ dòng mới ở đầu (keyset không trùng/bỏ sót dòng cũ); đọc việc gốc và log trong một tx nhất quán. Các mục tiền, hàng đợi, idempotency, migration: không áp dụng: chỉ đọc, không migration.

## Quyết định thay chủ shop

- QĐ-604-a (phạm vi lịch sử): lịch sử là mọi cuộc gọi đã ghi (callback_task_logs) của MỌI việc gọi lại thuộc cùng ĐƠN với việc đang mở (kể cả các lần giao thất bại trước), mới nhất trước. Lý do: khớp mockup "09:05 An gọi…"; theo đơn thì không lộ ghi chú của đơn khác của khách; theo khách là mở rộng dễ thêm sau. Phương án khác: theo khách (join đơn theo customer_id) — bỏ vì rộng hơn mà mockup không cần.
- QĐ-604-b (đường dẫn): `GET /api/v1/callback-tasks/{id}/calls` (gắn vào việc đang mở, cùng seller/quyền với ba API cũ), không tạo route theo khách. Không migration.
- QĐ-604-c (dòng "Hãng: khách hẹn giao lại" của mockup): chỉ lịch sử cuộc gọi của nhân viên; sự kiện hãng đã có ở màn vận đơn, không trộn (đúng "ai gọi, lúc nào, kết quả, ghi chú, hẹn gọi lại").

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Lịch sử của cả đơn (2 lần giao thất bại), mới nhất trước, từ việc nào cũng đủ; đơn khác không lẫn; trường đủ; cả hai người bán | `TestListCallbackCalls_Order` (2 subtest theo người bán) | `go test -race -count=1 -run '^(TestListCallbackCalls_Order\|TestListCallbackCalls_Paging\|TestListCallbackCalls_SellerIsolation)$' ./internal/modules/fulfillment/` | ok 6,2s |
| Phân trang keyset không trùng/sót, dòng chen vào đầu không làm lệch; con trỏ hỏng → ErrInvalidPage | `TestListCallbackCalls_Paging` | (cùng lệnh) | ok |
| Cách ly seller: người bán khác và mã lạ → ErrCallbackNotFound, mỗi người bán chỉ thấy 4 dòng của mình, việc chưa gọi → trang rỗng | `TestListCallbackCalls_SellerIsolation` | (cùng lệnh) | ok |
| HTTP: 200 kèm tên người gọi, ghi chú đã che SĐT, hẹn gọi lại; phân trang limit/cursor; 403 thiếu quyền; 404 việc lạ; 400 con trỏ hỏng | `TestCallbacksAPI_Calls` | `go test -race -count=1 -run '^(TestCallbacksAPI_Calls\|TestCallbacksAPI_List)$' ./internal/httpapi/` | ok 2,7s |
| Route mới trả 404 cho dữ liệu của người bán khác, không đổi gì | `TestShipmentRoutes_OtherSellerNotFound` (thêm dòng GET .../calls) | `go test -race -count=1 -run '^TestShipmentRoutes_OtherSellerNotFound$' ./internal/httpapi/` | ok 3,6s |
| Khung gọi có phần Lịch sử: thứ tự, người gọi, kết quả, ghi chú, hẹn gọi lại, lần cũ; rỗng; tải thêm 50→60; lỗi riêng có Thử lại mà khung vẫn dùng được; lưu xong đọc lịch sử việc kế | `CallbackHistory.test.tsx` (5 ca) | `cd console && npx vitest run src/screens/ops-lists src/app/errors.test.ts` | 6 tệp, 57 test qua |
| Kiểu, lint, định dạng màn | — | `npx tsc --noEmit`; `npx eslint <4 tệp>`; `npx prettier --check src/screens/ops-lists` | không lỗi |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

Task không có trong tệp PLAN (việc sau của Task 571, QĐ-571-b); không migration (bảng nhật ký có từ 0300). Điều kiện M1–M5 đóng của M6 đã được chủ shop miễn (27/11).

## E2E viết sẵn, chưa chạy

(không có: chủ shop 28/11 không Playwright; e2e Go do điều phối chạy sau gộp)

## Tệp màn hình reviewer phải đọc hết

`console/src/screens/ops-lists/CallbackHistory.tsx`, `CallbackHistory.test.tsx`, `CallbackDrawer.tsx`, `opsTestkit.tsx`, `ops.css` (phần thêm cuối).

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (reviewer, bản đã stage sau ci-task xanh run 46343418292). Không có phát hiện về tính đúng: cách ly seller hai lớp (CheckSeller + seller_id trong câu SQL, trong WithTenant), quyền fulfillment.callbacks.work, không lộ SĐT, keyset đúng, chỉ đọc.
Tệp màn reviewer đã đọc hết: CallbackHistory.tsx, CallbackHistory.test.tsx; đọc phần diff: CallbackDrawer.tsx, opsTestkit.tsx, ops.css (phần thêm cuối).
Ghi chú không bắt buộc: `trimPage` có thể thay 3 chỗ cắt trang viết tay trong area_lists.go ở task sau; ca 5 vitest vế "tải lại" dùng >= 1 (yếu, không ảnh hưởng mã).
