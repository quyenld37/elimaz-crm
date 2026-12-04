# Task 672 — Tách phần gọi HTTP chung của adapter kênh

Kế hoạch: giao việc `../../docs/giao-viec-zalo-oa-0412.md` (chủ shop OK 04/12: "Làm luôn"). Loại việc (quy trình mục 3):
D (dọn code, không đổi hành vi). Tiền đề của adapter Zalo (Task 671): ci-task của 671 báo jscpd 9 đoạn trùng mới với
adapter Facebook (gửi HTTP có theo dõi "đã ghi yêu cầu chưa", dựng yêu cầu JSON, che token, nhãn lỗi, đổi lớp lỗi sang
kết quả gửi, chính sách cho/không cho gửi). Theo luật "Dùng lại trước khi viết mới", phần cùng mục đích và cùng lý do
thay đổi được gộp ở đây; adapter Facebook chuyển sang dùng, hành vi giữ nguyên.

Đánh số lại so với lúc bắt đầu: OAuth OA thành Task 673, mockup màn hình thành Task 674.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): chỉ thêm. Gói mới `internal/platform/outcall` (`Exchange`,
  `JSONRequest`, `Redact`, `ErrorLabel`, `HTTPClient`, `Clock`, `Logger`, `SentFor`, `BuildError`, `TransportError`, `Reply`); trong channel thêm
  `Allow`, `Deny`, `OutcomeOf`. Hàm của adapter Facebook đổi thân, giữ chữ ký: `NewClient` (mặc định qua `Clock`, `HTTPClient`, `Logger`), `Client.do`, `Client.newRequest`,
  `transportError` (vẫn gọi `urlerr.Strip`: `openStream` trong `live_stream.go` gọi `hc.Do` thẳng, URL luồng có
  `appsecret_proof` — reviewer lần 1 bắt), `errorLabel`, `redactToken`, `allow`, `deny`,
  `outcome`.
- `internal/adapters/facebook/live_stream.go` (`openStream`): không sửa, nhưng dùng `transportError` nên phụ thuộc việc bóc URL ở đó (test mới `TestStreamComments_ConnectErrorHidesURL`).
- Gói phụ thuộc ngược (go list): `internal/adapters/facebook` (nhập bởi `cmd/crm`, test inbound, e2e); `internal/modules/channel`
  (chỉ thêm tệp mới, không đổi mã cũ).
- Operation OpenAPI bị chạm, oasdiff: không có.
- Chỗ dùng trên màn hình: không có.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: `internal/platform/outcall` (mới: `TestExchange_Reply`, `TestExchange_Errors`, `TestHelpers`);
  `internal/modules/channel` (`TestOutcomeOf` mới); toàn bộ test có sẵn của `internal/adapters/facebook` (giữ hành vi:
  contract, client, send, errors, ingest e2e) và gói phụ thuộc theo ci-task.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: chưa có gói gửi HTTP chung (`httptrace` chỉ ở adapter
  Facebook); `urlerr.Strip` dùng lại bên trong `outcall`; `observability.ScrubMessage` giữ ở adapter.
- Dùng lại / viết mới vì: gộp phần trùng giữa hai adapter kênh vì cùng mục đích (gọi API ngoài một lần, phân biệt chưa
  gửi/có thể đã gửi để quyết not_sent/in_doubt) và cùng lý do thay đổi (luật in_doubt của 04 mục 5.3). Phần riêng của
  mỗi bên (vỏ trả lời, bảng mã lỗi, cách gửi token, appsecret_proof, header mức dùng) ở lại adapter. Bảng lớp lỗi → kết
  quả gửi (`OutcomeOf`) đặt ở channel vì nó định nghĩa ý nghĩa của `ErrorClass` và `SendOutcome`.

## Soát thiết kế

- 5.1–5.7, 5.9, 5.10: không áp dụng: không dữ liệu, bảng, transaction, đường API.
- 5.8: `net/http` ở `internal/platform/outcall` (nền tảng, như `urlerr`) và adapter; module channel không nhập `net/http`.
- 5.11: chỉ thư viện chuẩn.
- 5.12: theo mẫu gói nền tảng (doc gói có "Khi nào không dùng", dòng trong `docs/danh-muc-ghi-chu.yaml`).
- 6.6–6.8 Gọi ra ngoài: giữ nguyên ngữ nghĩa: lỗi trước khi ghi trọn yêu cầu → chưa gửi; lỗi sau (kể cả đọc thân) → có
  thể đã gửi; không tự gửi lại.
- 6.9: hạn mỗi lời gọi vẫn do adapter truyền (Facebook 10 s).
- 6.12: lỗi mạng đã bỏ URL (URL Graph không chứa token nhưng có thể có mã); token vẫn che ở adapter (`Redact`).
- 6.1–6.5, 6.10, 6.11, 6.13: không áp dụng: không database, tiền, quyền; không chạm vùng rủi ro cao.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Đọc trả lời (status, header, thân cắt ở trần) | `TestExchange_Reply` | `go test ./internal/platform/outcall/` | `ok elimaz.com.vn/crm/internal/platform/outcall 0.408s` |
| Dựng lỗi → BuildError; chưa gửi → Wrote false, không lộ URL; rớt sau khi gửi → Wrote true | `TestExchange_Errors` | như trên | như trên |
| JSONRequest, Redact, ErrorLabel, HTTPClient, Clock, Logger, SentFor | `TestHelpers` | như trên | `ok elimaz.com.vn/crm/internal/platform/outcall 0.420s` |
| Mở luồng comment live lỗi kết nối → lỗi không mang URL luồng có appsecret_proof | `TestStreamComments_ConnectErrorHidesURL` | `go test ./internal/adapters/facebook/ -run TestStreamComments_ConnectErrorHidesURL` | đỏ trước khi sửa (Message chứa `…/live_comments?appsecret_proof=…`), xanh sau khi trả `urlerr.Strip` vào `transportError` |
| Bảng lớp lỗi → kết quả gửi; Allow, Deny | `TestOutcomeOf` | `go test ./internal/modules/channel/ -run TestOutcomeOf` | `ok elimaz.com.vn/crm/internal/modules/channel 0.469s` |
| Adapter Facebook giữ hành vi (test có sẵn, không sửa) | mọi test của `internal/adapters/facebook` | `go test ./internal/adapters/facebook/` (máy: mọi test trừ `TestIngestE2E` cần database) | `TestIngestE2E` báo thiếu CRM_TEST_DATABASE_URL (chạy từ xa), các test khác qua |
| Cổng kiểm của task (gồm jscpd, lint, toàn bộ test của gói đổi và gói phụ thuộc trên PostgreSQL thật, kể cả `TestIngestE2E` của Facebook) | — | ci-task (từ xa) | lần trước sửa reviewer: XANH run 47360296786; sau sửa: `CI-TASK XANH (từ xa trên blacksmith, so với điểm tách nhánh 19a6b027…)`, run 47364310228 |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Task cấu trúc chen giữa: giao việc không có, nhưng cổng jscpd đòi gộp trước khi adapter Zalo vào được.

## Việc phát hiện thêm

(không có)

## Reviewer

Lần 1: CẦN SỬA — `transportError` bỏ `urlerr.Strip` làm lộ URL luồng live (`live_stream.go:95`, có `appsecret_proof`) vào Message/lỗi. Đã sửa (trả `urlerr.Strip`, thêm test), chờ review lại.

Lần 2: ## Kết luận: ĐẠT — phát hiện lần 1 đã hết: `transportError` (`client.go:127-130`) gọi lại `urlerr.Strip`, đường `openStream` được che URL; `TestStreamComments_ConnectErrorHidesURL` kiểm `err.Error()`, `Message`, `errors.Unwrap` không chứa `appsecret_proof`/`live_comments`. Không có hồi quy hành vi trong `Client.do`, `outcome()`, `allow`, `deny`, `redactToken`, `errorLabel`. Không có phát hiện phải sửa.
