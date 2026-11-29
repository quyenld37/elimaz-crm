# Task 583 — Tự gửi hãng D: danh sách Cần duyệt trước khi gửi

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không đổi chữ ký nào đã có. Thêm mới ở `fulfillment` (`dispatch_reviews.go`): `RecordDispatchDecision` (ghi/xóa dòng "Cần duyệt" theo quyết định của bộ chấm; Task 582 sẽ gọi), `ListDispatchReviews`, `ReviewGroups`, kiểu `DispatchReviewFilter`, `DispatchReview`, `DispatchReviewCounts`, `DispatchReviewPage`, hằng `ReviewGroup*`.
- Gói phụ thuộc ngược (`go list`): `fulfillment` ← `cash`, `httpapi`, `cmd/crm`. Chỉ thêm ký hiệu nên không gói nào phải sửa; `httpapi` thêm handler `ListDispatchReviews` (`handlers_dispatch_reviews.go`).
- Operation OpenAPI: thêm `GET /api/v1/fulfillment-dispatch-reviews` (`listDispatchReviews`, `x-permission: fulfillment.read` theo kho); không đổi operation nào đã có (oasdiff chỉ thêm). Nút Gửi dùng `createShipment`, Hủy dùng `cancelOrder` (đã có).
- Chỗ dùng trên màn hình: màn mới (dùng `useNow` của `screens/live/LivePage.tsx` như ConversationView, FlashSale*; không viết bản riêng vì jscpd báo trùng) `console/src/screens/dispatch-review/` (đường `/ops/dispatch-review`, nhóm "Vận chuyển"); dùng `createShipment`, `listCarrierAccounts`, `cancelOrder` sẵn có. Mockup: `docs/mockups/tu-gui-hang/can-duyet.html`.
- Câu sqlc, bảng, pha migration: migration `0549_fulfillment_dispatch_reviews.sql` pha mở rộng (CREATE TABLE `fulfillment.dispatch_reviews` + RLS + GRANT; không đụng bảng cũ). Câu sqlc mới `queries/fulfillment/dispatch_reviews.sql`: `UpsertDispatchReview`, `DeleteDispatchReview`, `ListDispatchReviews`, `CountDispatchReviews`. Ngoại lệ đọc view `ord.orders_v` đã có cho fulfillment. 0548 để chừa cho Task 582.
- Test sẽ chạy: `fulfillment` (`TestDispatchReview*`), `httpapi` (`TestListDispatchReviews*`), vitest `DispatchReviewPage.test.tsx`, `dispatchReviewData`/rules; ci-task chạy cả gói fulfillment, httpapi và gói phụ thuộc, tests/arch.

## Tái dùng

- Đã kiểm `docs/danh-muc-dung-chung.md` và tìm theo tên/việc: `DispatchDecision`/`RuleResult` (Task 581, dùng), `lists.Cursor`, `parseListCursor`, `cursorAfter`, `pageLimit` (phân trang của vùng lists, dùng), `listScope` (phạm vi kho + người bán, dùng), `inventoryRead`/`refusableWrite` mẫu handler (dùng), `OpsTabs`/`ReviewPage` của ops-lists (mẫu màn, không dùng lại: bản cũ dùng `<table>`, `btn` viết tay), `useNow` của `live/LivePage.tsx`, `stubApi`/`page`/`emptyWrites` của `screenTestkit`, `DataTable`, `FilterBar`, `PageHeader`, `Notice`, `PageState`, `confirm`/`ask`, `FormDialog`, `Select` của `ui/`.
- Viết mới: bảng `dispatch_reviews` (trạng thái hiện hành của đơn bị chặn; chưa có chỗ nào lưu — Task 582 mới làm nhật ký toàn bộ quyết định, hai thứ khác nhau: nhật ký chỉ thêm, bảng này một dòng mỗi đơn) và API đọc.

## Soát thiết kế

- 5.1–5.3: bảng thuộc `fulfillment`, chỉ fulfillment ghi; đọc `ord.orders_v` (view công bố, đã có ngoại lệ). Không nhập module khác thêm.
- 5.4–5.6: không gọi ngoài, không việc nền (ghi do Task 582 gọi `RecordDispatchDecision` trong tx của nó). 5.7: RLS `enable_tenant_rls`, mọi câu trong tx tenant. 5.8: handler mỏng. 5.9: một đường ghi duy nhất (`RecordDispatchDecision`). 5.10–5.12: không áp dụng (không Valkey, không thư viện mới); theo mẫu module (sqlc, test PostgreSQL thật).
- 6.1: upsert một câu, điều kiện `order_version` không lùi (chấm cũ không đè chấm mới); không đọc ra Go rồi ghi lại. 6.2–6.9: không việc nền, không gọi ngoài; thao tác Gửi/Hủy của người dùng đi qua API sẵn có (khóa chống trùng, 409 khi đơn đã có vận đơn).
- 6.10 tiền: `int64` đồng, không số thực. 6.11: test rapid cho quy luật "chỉ đơn review có dòng; dispatch/excluded xóa dòng; chấm cũ không đè chấm mới".
- 6.12: lý do và giá trị đo đã không có SĐT/địa chỉ/nội dung ghi chú (Task 581); danh sách không trả tên, SĐT, địa chỉ khách. 6.13: GET chỉ đọc; đã giới hạn theo người bán và kho của người xem (đơn của kho khác không hiện, không đếm).

## Quyết định thay chủ shop

- **QĐ-583-1 Nguồn danh sách**: bảng riêng `fulfillment.dispatch_reviews` (một dòng mỗi đơn đang bị chặn: quyết định, version đơn lúc chấm), do `RecordDispatchDecision` ghi; Task 582 (việc nền) gọi hàm này mỗi lần chấm. Không chấm lại lúc mở danh sách vì báo phí và kiểm hàng giữ cần gọi hãng/khóa kho (QĐ-581-4) — chấm ở danh sách sẽ cho "Không đủ dữ liệu" hàng loạt. Phương án khác: dùng thẳng nhật ký quyết định của Task 582 (chưa có, và là sổ chỉ thêm nên truy "đang mở" chậm).
- **QĐ-583-2 "Đang mở"** = có dòng và đơn còn `new`/`confirmed`, chưa có vận đơn hiện hành (nối `ord.orders_v`). Gửi hãng, hủy đơn, gửi tay ở chi tiết đơn đều tự làm đơn rời danh sách, không cần ghi hai nơi.
- **QĐ-583-3 Gửi / đổi / hủy dùng API sẵn có**: Gửi = `createShipment` (quyền, khóa chống trùng, 409 `shipment_exists`, chặn đơn đổi chưa cấn trừ giữ nguyên); Đổi = mở chi tiết đơn để sửa; Hủy = `cancelOrder`. Không đường gửi riêng, không bỏ qua luật bằng cờ ẩn: nhân viên bấm Gửi là quyết định của người, ghi audit của `createShipment`. Không gửi hàng loạt (đơn rủi ro xem từng đơn).
- **QĐ-583-4 Nhãn "Đơn đã đổi, chờ chấm lại"** khi `order_version` của dòng ≠ version đơn hiện tại (sửa đơn sau khi chấm); lọc riêng. Chấm lại là việc của Task 582, không có nút chấm lại ở đây.
- **QĐ-583-5 Nhóm lọc** theo chữ cái mã luật CHẶN/thiếu dữ liệu: K → Khách, D → Đơn, A → Địa chỉ/hãng, H → Kho. Đơn có nhiều nhóm hiện ở mọi nhóm đó. Cảnh báo (không chặn) hiện kèm nhưng không tính nhóm.
- **QĐ-583-6 Quyền**: xem = `fulfillment.read` theo kho (như đơn kẹt, Cần xem). Nút Gửi cần `fulfillment.ship` (màn ẩn nút nếu thiếu), Hủy cần `order.cancel`.
- **QĐ-583-7 Không Playwright** (chủ shop 28/11): kiểm bằng vitest, tsc, eslint; mockup tĩnh không chụp ảnh.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Danh sách trên PostgreSQL thật: lý do chặn trước cảnh báo, nhóm, số đếm, đơn đã đổi, lọc nhóm/mã (`%` là chữ)/đã đổi, nhóm lạ và con trỏ hỏng → `ErrInvalidPage`, phạm vi kho, phân trang không trùng, đơn có vận đơn hay đã hủy rời danh sách | `TestDispatchReviewList`, `TestDispatchReviewFilters`, `TestDispatchReviewScopeAndPaging`, `TestDispatchReviewLeavesWhenClosed` | `go test -race -count=1 -run '^(TestDispatchReview.*)$' ./internal/modules/fulfillment/` | `ok … fulfillment 10.8s` (4 test qua) |
| Người bán khác không thấy đơn | `TestDispatchReviewSellerScope` | như trên | qua |
| `RecordDispatchDecision`: vào lô/loại xóa dòng, chấm cũ không đè và không xóa chấm mới, stale không đổi | `TestDispatchReviewRecordRules` | như trên | qua |
| Quy luật (rapid): dòng của đơn luôn khớp mô hình "mới nhất thắng" | `TestDispatchReviewProperty` | như trên | qua |
| API: danh sách + lý do + số đếm, lọc nhóm/mã/changed, nhóm lạ 400, kho khác rỗng, không quyền 403, đơn hủy rời danh sách | `TestListDispatchReviewsAPI` | `go test -race -count=1 -run '^TestListDispatchReviewsAPI$' ./internal/httpapi/` | `ok … httpapi 3.2s` |
| Màn: lý do, số đếm, đơn đã đổi, lọc đi lên máy chủ, rỗng/lỗi/tải thêm, quyền, H1 khóa Gửi, Gửi (tài khoản mặc định theo hãng, bỏ tài khoản tắt, createShipment + khóa), Gửi bị 409, Hủy (version), banner chạy bóng | `DispatchReviewPage.test.tsx` (13 test, kể cả `waitText`, `sendBlockedReason`) | `cd console && npx vitest run src/screens/dispatch-review src/app` | `Tests 105 passed (105)` |
| Kiểu và lint màn | — | `npx tsc --noEmit`; `npx eslint src/screens/dispatch-review src/app` | không lỗi |
| Quy ước route (order không trùng trong nhóm) | `src/app/screens.test.tsx` | như trên | qua (sau khi đổi order 43 → 44) |
| Gộp main một lần: mã sinh khớp, build, vet | — | `make gen; go build ./...; go vet ./internal/httpapi/ ./internal/modules/fulfillment/` | gen sạch, build/vet OK |
| Cổng kiểm của task | cả bộ | `ci-task.sh` (từ xa, run 46266390953) | `static: success`, `test (1)…(6): success`; `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh c38c5c31…)` (hai lượt trước đỏ vì gocognit, nolintlint, jscpd: đã sửa — tách test, dùng `useNow` của LivePage) |

## E2E viết sẵn, chưa chạy

(không có — e2e Go là Task 586; chủ shop 28/11: không Playwright)

## Reviewer đã đọc (luật review màn)

Đã đọc đủ (lượt 1 và 2): `console/src/screens/dispatch-review/{DispatchReviewPage.tsx, ReviewDialogs.tsx, dispatchReviewData.ts, route.tsx, dispatchReview.css, DispatchReviewPage.test.tsx, dispatchReviewTestkit.tsx}`.

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Đề xuất ghi "gửi/đổi/hủy" như ba nút riêng: làm Gửi… (chọn tài khoản hãng), Mở đơn (đổi), Hủy đơn; không có nút "Chấm lại" (Task 582, QĐ-583-4). Nút Gửi không bỏ qua luật bằng cờ riêng mà đi thẳng `createShipment` (QĐ-583-3).
- Migration 0549 (chừa 0548 cho Task 582).

## Việc phát hiện thêm

- Task 582 phải gọi `fulfillment.RecordDispatchDecision(ctx, tx, sellerID, facts, decision)` sau MỖI lần chấm (cả khi ra "vào lô" hay "loại", để xóa dòng cũ); chưa có đường nào ghi vào `dispatch_reviews` ngoài hàm này nên danh sách sẽ rỗng cho tới khi 582 gộp.
- Chưa có số đếm "Cần duyệt" trên menu (như `OpsNavCount` của Cần xem): làm khi 582 đã ghi dữ liệu thật.

## Reviewer

Kết luận: ĐẠT (lượt 2).

- Lượt 1: CẦN SỬA — `DeleteDispatchReview` chỉ so `order_version`, không so `settings_version` như upsert: chấm cũ (cùng version đơn, cài đặt cũ hơn) có thể xóa dòng của chấm mới. Đã sửa: câu DELETE so cặp `(order_version, settings_version)`, `RecordDispatchDecision` truyền `SettingsVersion`, thêm ca vào `TestDispatchReviewRecordRules`, rapid vẽ cả `settings_version`. Sửa đường route trong mục Ảnh hưởng (`/ops/dispatch-review`), thêm nhãn kênh ở ô Đơn theo mockup.
- Lượt 2: ĐẠT, không còn phát hiện.
- Ghi chú không bắt buộc: mockup có chip "Chạy bóng" ở đầu trang (màn dùng Banner), nút Hủy dạng nguy hiểm (FormDialog chỉ có nút chính); sau 409 của Gửi danh sách chưa tự tải lại tới khi đóng hộp.
