# Task 650 — UI ux-2911 Kết nối Facebook: Page đã nối ở CRM khác

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không có. Chỉ thêm kiểm vào test `TestChannelConnect_ExchangeConnectedElsewhere` (internal/httpapi).
- Gói phụ thuộc ngược: không áp dụng (chỉ tệp test của `internal/httpapi`).
- Operation OpenAPI: không đổi. `exchangeFacebookOAuth` đã trả `FacebookPageOption.connectedElsewhere` (bắt buộc, bool) từ Task 561; oasdiff không chênh.
- Chỗ dùng trên màn hình: `console/src/screens/kenh/FacebookCallback.tsx` đã làm đủ HV2–HV4 và "Page đã nối ở CRM khác" (Task 561, 563, 642); không sửa.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: `go test -race -run '^TestChannelConnect_ExchangeConnectedElsewhere$' ./internal/httpapi/`; vitest `FacebookCallback.test.tsx`.

## Tái dùng

- Đã kiểm: `channel.PagesConnectedElsewhere` (trả `map[string]bool`, không mang tên/mã shop kia), `FacebookCallback.tsx` (`unusable`, xếp Page dùng được lên trên, chọn sẵn khi đúng 1 Page dùng được, hộp 0 Page).
- Dùng lại hết. Task này kiểm đối chiếu mockup và không viết mã mới ngoài một ca test chặn lộ shop khác.

## Soát thiết kế

5.x/6.x: không áp dụng: không đổi database, tiền, quyền, hàng đợi; chỉ thêm ca test đọc.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Máy chủ trả cờ `connectedElsewhere`, không lộ shop khác (không có mã tenant B, không trường ngoài hợp đồng) | `TestChannelConnect_ExchangeConnectedElsewhere` | `go test -race -count=1 -run '^TestChannelConnect_ExchangeConnectedElsewhere$' ./internal/httpapi/` | ok elimaz.com.vn/crm/internal/httpapi 2.634s |
| Page dùng được xếp trên, không dùng được xếp dưới kèm lý do "Đang nối với một CRM khác." và không chọn được | `FacebookCallback.test.tsx` "Page đã nối ở CRM khác báo ngay…" | `npx vitest run src/screens/kenh/FacebookCallback.test.tsx` | 1 tệp, 15 test qua |
| 1 Page dùng được → chọn sẵn; 0 Page → hộp giải thích + đăng nhập khác | cùng tệp "chỉ có một Page dùng được…", "0 Page…" | cùng lệnh | 1 tệp, 15 test qua |

## Quyết định thay chủ shop

- QĐ-650-a: toàn bộ HV1–HV4 và cờ "đã nối ở CRM khác" đã có sẵn từ Task 561/563/642 (máy chủ + màn + test); không viết lại. Chỉ thêm test chặn lộ shop khác. Phương án khác (làm lại) bỏ vì trùng việc.

## Kết quả ci-task

Run github 46913174580: static, test (1)(2)(3)(4)(6) xanh gồm gói `internal/httpapi`; test (5) đỏ duy nhất ở `TestLegacyImport_CreatesFullCustomerAndMap` (flake UUID trùng "0912", xem "Việc phát hiện thêm"), không thuộc phần task đổi.

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- Test không ổn định, ngoài phạm vi: `TestLegacyImport_CreatesFullCustomerAndMap` (internal/modules/customer/legacy_import_test.go:82) tìm chuỗi "0912" (đoạn số điện thoại) trong dòng audit, nhưng `tenant_id` là UUID ngẫu nhiên có thể chứa "0912" (lượt ci-task run 46913174580: `...b488-0912bfbc1a5d`). Sửa bằng cách tìm số điện thoại đầy đủ hoặc loại trường id. Gói customer không liên quan thay đổi của task này.

## Reviewer

Kết luận: ĐẠT (lượt 1, không có phát hiện phải sửa). Máy chủ chỉ trả cờ bool, hợp đồng 7 trường, không lộ shop khác; màn khớp mockup HV2/HV3 (xếp trên/dưới, chọn sẵn, 0 Page). Lưu ý: thứ tự xếp được test bằng Page thiếu quyền, cùng hàm `unusable()` với Page nối nơi khác; HV4 (hộp trượt) thuộc ui/Dialog, không ở task này. Tệp reviewer đã đọc: FacebookCallback.tsx (toàn tệp), handlers_channel_connect.go, handlers_channel_connect_test.go, channel/connect.go, openapi FacebookPageOption, FacebookCallback.test.tsx, mockup index.html.
