# Task 602 — Tự gửi hãng: hiện trạng thái cầu dao trên màn

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài: chỉ THÊM `fulfillment.ResetAutoDispatchBreaker`, phương thức `BreakerState.Status` (+ hằng `BreakerClosed/Open/HalfOpen`), sentinel `ErrBreakerNotFound` (ánh xạ 404 `not_found` ở `errors_fulfillment.go`, có dòng ở `errors_snapshot_test.go`); `auto_dispatch_watch_test.go` tách helper `newTimeoutEnv` dùng chung (tránh mã lặp, không đổi assertion); `httpapi` thêm `GetAutoDispatchBreakers`, `ResetAutoDispatchBreaker` (gen.Handler). Không đổi ký hiệu cũ, nên không có chỗ tham chiếu phải sửa (`BreakerState`, `ReadAutoDispatchBreakers`, `BreakerAllows` giữ nguyên).
- Gói phụ thuộc ngược: `fulfillment` ← `httpapi` (thêm hàm gọi), không gói nào khác đổi.
- OpenAPI: THÊM `getAutoDispatchBreakers` (GET, `fulfillment.auto_dispatch.manage`) và `resetAutoDispatchBreaker` (POST, `IdempotencyKey`, `fulfillment.auto_dispatch.go_live` = chỉ Chủ); schema `AutoDispatchBreaker`, `AutoDispatchBreakerList`. Chỉ thêm → oasdiff không phá. Không thêm mã lỗi HTTP mới (404 `not_found` có sẵn).
- Chỗ dùng trên màn: `console/src/screens/auto-dispatch` (thẻ "Trạng thái từng hãng" mới ở `AutoDispatchPage.tsx`), mã sinh `console/src/api`.
- sqlc/bảng/migration: không. Dùng lại `ListAutoDispatchBreakers`, `LockAutoDispatchBreaker`, `UpdateAutoDispatchBreaker` (Task 584), bảng `fulfillment.auto_dispatch_breakers` có sẵn. Không migration.
- Test sẽ chạy: `-run` các test mới ở `fulfillment` (reset), `httpapi` (API), vitest màn auto-dispatch, tsc, eslint.

## Tái dùng

- Đã kiểm: `docs/danh-muc-dung-chung.md` + tìm "Breaker": có `ReadAutoDispatchBreakers`, `BreakerAllows`, `BreakerOnSuccess` (Task 584, ghi sẵn "để màn đọc"); khung ghi `WriteTx`/`h.audit`; màn có `useWriteAction`, `confirm`, `StatusChip`, `Notice`, `RefusalBox`.
- Dùng lại: tất cả ở trên. Viết mới chỉ: hàm mở lại (khóa dòng → `BreakerOnSuccess`, cùng đường ghi với `signal`) và phép suy ra trạng thái (đóng/mở/nửa mở) đặt ở `fulfillment` để một chỗ quyết định, `httpapi` và test dùng chung.

## Soát thiết kế

- 5.1–5.7: đúng mẫu module (logic ở `fulfillment`, handler mỏng, SQL có sẵn). 5.8 quyền: GET theo `manage`, mở lại theo `go_live` (chỉ Chủ, đúng yêu cầu "nút mở lại chỉ Chủ"), kiểm ở middleware qua `x-permission`; audit `fulfillment.auto_dispatch.breaker_reset` cùng transaction. 5.9 khóa chống trùng: POST có `IdempotencyKey`. 5.10, 5.11: không Valkey, không thư viện mới. 5.12: test PostgreSQL thật.
- 6.1–6.4 đồng thời: mở lại khóa dòng (`LockAutoDispatchBreaker`, FOR UPDATE) như `signal` của việc nền; việc nền đọc lại dòng khi ghi (`signal` khóa rồi tính từ dòng đang khóa) nên không ghi đè bằng bản chụp cũ; lượt chấm đang chạy chỉ dùng bản chụp đầu lượt (tối đa một lượt nữa coi là mở, rồi lượt sau đi tiếp, vô hại). Mở lại hãng đã đóng: không đổi gì, vẫn 200 (idempotent). Hãng chưa có dòng: 404.
- 6.5–6.9: không hàng đợi mới, không gọi ngoài, không tiền. Không gửi cảnh báo Telegram "hoạt động lại" khi người bấm mở lại (người đó đã biết; tránh tin thừa) — QĐ-602-2. 6.10–6.13: không tiền; rapid không cần (hàm suy trạng thái thuần có bảng ca); API có test quyền, 404, idempotent.
- Màn: chỉ vẽ điều máy chủ làm: trạng thái tính ở máy chủ theo giờ máy chủ; nút "Mở lại" chỉ hiện khi đang mở/nửa mở và người dùng có `go_live`; đang tải/lỗi 403/lỗi có trạng thái riêng, không vẽ như rỗng.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Trạng thái đóng / mở / nửa mở tính theo giờ (6 ca: trống, 2 lỗi, còn hạn, hết hạn, đang thử, thử quá hạn) | `TestBreakerStatus` | `go test -race -count=1 -run '^(TestBreakerStatus\|TestResetAutoDispatchBreaker)$' ./internal/modules/fulfillment/` | ok fulfillment 2.2s |
| Mở lại: cầu dao mở → đóng, về 0 lỗi, xóa lúc mở/lượt thử/lỗi cuối; lần hai vẫn thành công; hãng chưa có dòng → `ErrBreakerNotFound`; việc nền gọi hãng ngay sau đó | `TestResetAutoDispatchBreaker` | như trên | ok |
| API: Kho 403; rỗng kèm ngưỡng 3 / 10 phút; open và half_open đúng; Quản lý mở lại 403 và không đổi gì; Chủ 200 closed; lần hai 200; hãng lạ 404 not_found; audit 2 dòng | `TestAutoDispatchBreakersAPI` | `go test -race -count=1 -run '^(TestAutoDispatchBreakersAPI\|TestErrorsSnapshot.*\|TestM3Routes_PendingList)$' ./internal/httpapi/` | ok httpapi 4.6s |
| Mã lỗi mới ánh xạ 404 (bảng chụp) | `errors_snapshot_test.go` dòng `ErrBreakerNotFound` | như trên | ok |
| Màn: hãng chưa có dòng = Đang chạy; mở = Đang dừng kèm lý do tiếng Việt và số lỗi; Quản lý không có nút + câu "Chỉ Chủ"; nửa mở = Đang thử lại; Chủ mở lại: hỏi xác nhận → POST đúng đường dẫn + khóa → Đang chạy; Quay lại không gửi; lỗi 404 hiện alert, hãng vẫn Đang dừng; hãng tắt tay = Tắt tay; GET lỗi 500 hiện trạng thái lỗi riêng, form vẫn dùng được | 8 test trong `BreakerCard.test.tsx` | `cd console && npx vitest run src/screens/auto-dispatch src/app/errors.test.ts` | 4 tệp, 36 test qua |
| Kiểu và lint màn | — | `npx tsc --noEmit`; `npx eslint src/screens/auto-dispatch` | sạch |

E2E viết sẵn, chưa chạy: không có (chủ shop 28/11: không Playwright cho CRM).

## Test bị xóa hoặc tắt

(không có)

## Quyết định thay chủ shop

- **QĐ-602-1 Thêm API.** Giao việc ghi "từ API Task 584" nhưng 584 chỉ có hàm Go `ReadAutoDispatchBreakers`, chưa có route nào. Chọn: thêm đúng hai route (GET `/fulfillment-auto-dispatch/breakers`, POST `.../breakers/{carrierKey}/reset`) không migration, không SQL mới. Vì sao: màn không thể đọc hàm Go; ít nhất đủ cho yêu cầu. Khác: nhét trạng thái vào `getAutoDispatchSettings` (trộn dữ liệu máy tính với cài đặt có version, dễ gây 409 giả).
- **QĐ-602-2 Mở lại không gửi Telegram "hoạt động lại".** Người bấm đã biết; tránh tin thừa; có audit `fulfillment.auto_dispatch.breaker_reset`. Khác: gửi tin giống khi hãng tự đóng lại (dễ thêm sau nếu chủ shop muốn).
- **QĐ-602-3 Quyền mở lại = `fulfillment.auto_dispatch.go_live`** (chỉ Chủ, đúng "chỉ Chủ có quyền"), dùng quyền có sẵn, không thêm quyền mới vào bảng quyền. Đọc cần `manage` như các màn khác của vùng. Khác: quyền mới `breaker.reset` (đổi bảng quyền, vai trò, docs/quyen.md).
- **QĐ-602-4 Thẻ đặt trên đầu form cài đặt** (người vào màn lúc có sự cố thấy ngay), tách tệp `BreakerCard.tsx`. Hãng tắt tay trong cài đặt hiện chip riêng "Tắt tay", không lẫn với cầu dao.

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (reviewer, ci-task XANH ở github run 46308235009). Không có phát hiện phải sửa. Đã kiểm: đồng thời mở lại tay ↔ việc nền (cùng khóa dòng như `signal`), quyền GET manage / POST go_live, idempotency (404 không lưu), màn chỉ vẽ điều máy chủ làm.
Tệp màn reviewer đã đọc hết: `console/src/screens/auto-dispatch/AutoDispatchPage.tsx`, `BreakerCard.tsx`, `BreakerCard.test.tsx`, `autoDispatchData.ts`, `autoDispatchTestkit.tsx`.
Ghi chú reviewer: mở lại khi đã đóng vẫn ghi audit (giữ, nhất quán với "lần hai vẫn 200"); audit dùng tenant làm id đối tượng, tên hãng nằm trong payload.
