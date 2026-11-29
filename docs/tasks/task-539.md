# Task 539 — Console gửi Content-Type JSON cho mọi lệnh ghi không thân (403 bad_origin)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không đổi mã Go; chỉ thêm test khóa hành vi `origin` (0 ký hiệu đổi).
- Gói phụ thuộc ngược (go list): không áp dụng (không sửa Go).
- Operation OpenAPI bị chạm, oasdiff: không đổi hợp đồng; ảnh hưởng mọi operation ghi (POST/PUT/PATCH/DELETE) không requestBody, ví dụ `startFacebookOauth`.
- Chỗ dùng trên màn hình: mọi nút gọi lệnh ghi không thân qua client sinh (`src/api`); không còn `fetch` trực tiếp tới /api/v1 ngoài `src/realtime` (GET) — grep đã kiểm; upload dùng XHR tới kho tệp, không phải API.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: vitest `src/app/apiClient.test.ts`; Go `TestOrigin_*` (internal/httpapi, đúng test lẻ); tsc, eslint.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: client sinh có sẵn `interceptors.request`; không có lớp bọc nào khác trong console.
- Dùng lại / viết mới vì: dùng interceptor của client sinh, đăng ký ở MỘT chỗ `src/app/apiClient.ts` (client sinh tự xóa Content-Type khi không thân, không sửa được mã sinh).

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

- 5/6 (database, khóa, đồng thời, quyền, hàng đợi): không áp dụng: chỉ đổi client console và test.
- CSRF: giữ nguyên `origin.go` (Content-Type application/json + Origin); không nới máy chủ. Thân `{}` chỉ để trình duyệt gửi đúng Content-Type (buộc preflight khi gọi chéo nguồn).
- Máy chủ nhận thân `{}` ở operation không requestBody: ogen không đọc thân khi hợp đồng không khai; qua NewServer, `TestOriginBodylessWriteNeedsJSONContentType` chứng minh JSON + {} qua lớp origin (tới 401 auth) còn thiếu Content-Type là 403; việc ogen không đọc thân là từ đọc mã sinh (`handleStartFacebookOAuthRequest`: Body nil, không decode), chưa có test đi hết tới handler.

## Quyết định thay chủ shop

- QĐ-539-1: sửa ở interceptor request của client sinh (một chỗ), không vá từng nút; phương án khác (nới máy chủ) bị điều phối loại.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| POST không thân qua client sinh có Content-Type JSON + {} | apiClient.test.ts "POST không thân qua client sinh" | `cd console && npx vitest run src/app/apiClient.test.ts` | 7 passed |
| POST/PUT/PATCH/DELETE không thân đều được bù; có thân, GET giữ nguyên | apiClient.test.ts (it.each, 2 ca) | như trên | 7 passed |
| Máy chủ vẫn chặn ghi thiếu Content-Type; JSON + {} qua origin | TestOriginBodylessWriteNeedsJSONContentType | `go test -race -count=1 -run '^(TestOriginBodylessWriteNeedsJSONContentType|TestOriginRejectsWrites)$' ./internal/httpapi/` | ok |
| tsc, eslint sạch | — | `npx tsc --noEmit; npx eslint <tệp sửa>` | không lỗi |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

Task không có trong kế hoạch (lỗi thật trên bản thử, điều phối giao). Không đăng ký interceptor trong test-setup để không đổi các test hiện có; chỉ `main.tsx` và test riêng.

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (lượt 2; lượt 1 CẦN SỬA vì thiếu test máy chủ nhận {} — đã thêm TestOriginBodylessWriteNeedsJSONContentType, assert Idempotency-Key, sửa lời trong tệp). Không còn phát hiện về tính đúng.
