# Task 631 — SPX ẩn hỏa tốc + docs trả lời SPX

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): thêm `spx.Config.InstantEnabled` (trường mới, 1 chỗ dựng: `carrier/registry.go`) và `config.SPXConfig.InstantEnabled` (đọc `SPX_INSTANT_ENABLED`); không đổi chữ ký hàm nào. Nội bộ gói spx: `shipment` thêm trường `instantOn`; 2 chỗ dựng `shipment` (create.go, quote.go).
- Gói phụ thuộc ngược (go list): `internal/adapters/carrier/spx` ← `internal/adapters/carrier` ← `cmd/crm`; `internal/platform/config` ← nhiều gói (chỉ thêm trường).
- Operation OpenAPI bị chạm, oasdiff: không đổi (không sửa openapi, không cần make gen). Mã lỗi hãng đi qua `ErrRejected` của adapter như `spx_instant_dropoff`, không thêm vào `x-error-codes` (khớp mẫu hiện có).
- Chỗ dùng trên màn hình: `SendForm.tsx` (chữ gợi ý nhắc hỏa tốc), `CarrierAccountDetail.tsx` (chữ gợi ý). Lựa chọn hỏa tốc chỉ hiện khi báo phí trả dòng `Express`; adapter không còn trả khi tắt → màn tự không hiện.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: gói `carrier/spx` (instant_partial_test, handover_test, thêm instant_disabled_test), `platform/config` (spx_test), `fulfillment` (tự gửi không chọn hỏa tốc), `httpapi` (tạo vận đơn service 2), vitest `SendForm`/`ShippingPanel`.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: danh mục không có mục "cờ tính năng hãng"; đã tìm cách config hãng hiện có (`SPXConfig` đọc biến môi trường `SPX_*`).
- Dùng lại / viết mới vì: dùng lại `rejected(...)`, `config.reader.optional`; chỉ thêm một cờ bool.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

5.x: không áp dụng — không database, không migration, không tiền mới, không quyền mới, không hàng đợi mới. Chặn nằm ở adapter, trước mạng (một chỗ, `newOrder`), nên mọi đường vào (gửi tay, tự gửi, HTTP, web quote) cùng bị chặn; không if theo tên hãng trong lõi. 6.x: không áp dụng — cờ chỉ đọc lúc khởi động, bất biến sau đó.

## Quyết định thay chủ shop

- QĐ-631-1: bật lại bằng biến môi trường `SPX_INSTANT_ENABLED=true` (cấu hình adapter, mặc định tắt). Vì: SPX là ứng dụng ELIMAZ dùng chung một cấu hình ở máy chủ (SPX_APP_ID…), chưa có cờ theo tài khoản hãng; thêm cột/bảng cờ là migration không cần. Phương án khác: cờ theo tài khoản (cần migration + màn hình), bị bỏ vì quá nặng cho việc đảo ngược được bằng một biến.
- QĐ-631-2: tắt thì Quote không chỉ định dịch vụ chỉ trả tiêu chuẩn (không hỏi hỏa tốc, tiết kiệm một lần gọi); Quote/Create chỉ định service "2" → `spx_instant_disabled`, trước mạng.
- QĐ-631-3: giữ nguyên mã hỏa tốc của Task 625/629, chỉ thêm cổng.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Tắt: báo phí không có dòng hỏa tốc, 1 lần 2.1 | `TestInstantDisabledQuoteHasNoInstantLine` | `go test -race ./internal/adapters/carrier/spx/` | ok (20 s) |
| Bật: có dòng hỏa tốc | `TestInstantEnabledQuoteHasInstantLine` + các test hỏa tốc cũ (newEnv bật sẵn) | như trên | ok |
| Tắt: service "2" ở báo phí/tạo → `spx_instant_disabled`, 0 lần gọi mạng, tiêu chuẩn vẫn tạo | `TestInstantDisabledRejectsServiceTwo` | như trên | ok |
| Mặc định false; đọc `SPX_INSTANT_ENABLED` (lạ → lỗi nêu tên biến) | `TestInstantDefaultOff`, `TestLoadSPXInstantEnabled` | `go test -race ./internal/platform/config/` | ok |
| Tự gửi không chọn hỏa tốc | `TestDispatchQuoteFrom_SkipsExpress` | `go test -race -run ... ./internal/modules/fulfillment/` | ok |
| Màn không hiện hỏa tốc | `ShippingPanel.test.tsx` "SPX hỏa tốc tắt (Task 631)" | `npx vitest run src/screens/shipping`, `tsc --noEmit`, `eslint` | 41 qua |
| Web quote bỏ hỏa tốc | `TestQuoteForWeb_SkipsExpress` (Task 625, không đổi) | — | không chạm |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Chặn service "2" khi tạo vận đơn nằm ở adapter (trước mạng), không ở handler HTTP: lõi không biết hãng nào bật hỏa tốc (cấm if theo tên hãng). Vận đơn tạo qua lệnh nền nhận `ErrRejected` như mọi từ chối hãng (đường có sẵn).
- Chữ gợi ý ở `SendForm.tsx`, `CarrierAccountDetail.tsx` bỏ câu nhắc Hỏa tốc.

## Việc phát hiện thêm

- API đối soát COD của SPX: chờ SPX có tài liệu rồi mở task riêng (ghi ở docs/carriers/spx.md).
- Bật hỏa tốc ở server thật = đặt SPX_INSTANT_ENABLED=true khi SPX báo áp dụng được cho đơn ngoài sàn (chờ server thử của hệ mới).

## Reviewer

Kết luận: ĐẠT (vòng 1, không phát hiện phải sửa). ci-task XANH (GitHub run 46682696153).
Đã đọc trọn: task-631.md, SendForm.tsx, CarrierAccountDetail.tsx, ShippingPanel.test.tsx (qua diff), toàn bộ diff Go/docs/test, order.go:200-270, auto_dispatch_run.go:470-520.
Ghi chú: DispatchQuoteFrom đổi hành vi khi service rỗng (bỏ dòng Express) — một nơi gọi (auto_dispatch_run.go); `spx_handover` kiểm trước `spx_instant_disabled`, không ảnh hưởng tính đúng.
