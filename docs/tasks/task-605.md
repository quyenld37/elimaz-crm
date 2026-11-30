# Task 605 — tự làm mới ảnh Page Facebook

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: `channel.Health` thêm trường `PictureURL` (thêm trường, mọi chỗ dựng dùng tên trường: grep `channel.Health{` 4 chỗ, không gãy); `channeltest.ConnectorAdapter` thêm `SetHealthPicture`. Không đổi tên, chữ ký.
- Gói phụ thuộc ngược (go list): `modules/channel` được 19 gói nhập (chỉ thêm trường); `adapters/facebook` chỉ do `cmd/crm`, test nhập.
- Operation OpenAPI: không đổi (`pictureUrl` của ChannelAccount có từ Task 561). oasdiff không chênh.
- Chỗ dùng trên màn hình: không đổi; màn vẫn vẽ ảnh dự phòng khi ảnh lỗi.
- Câu sqlc, bảng, migration: thêm câu `SetAccountPicture` (UPDATE `channel.channel_accounts.picture_url`, không tăng version) trong `queries/channel/accounts.sql`; cột và GRANT UPDATE đã có từ migration 0544 (Task 561), KHÔNG migration mới.
- Test sẽ chạy: `internal/adapters/facebook` TestHealthCheck_PictureRefresh (mới), TestHealthCheck (giữ); `internal/modules/channel` TestHealth_PictureRefresh (mới), TestHealth_FieldsAndRecovery (giữ); mã đổi: `adapters/facebook/health.go`, `modules/channel/{types,health}.go`, `channeltest/connector.go`.

## Tái dùng

- Đã kiểm `docs/danh-muc-dung-chung.md`, grep "picture", "checkURL", "oe=": dùng lại `Channel.pictureURL` (kiểm host fbcdn/fbsbx/facebook qua `downloader.checkURL`, ≤ 2048, không access_token), `pictureField`, `downloader.download` (probe tải ảnh, có chặn địa chỉ nội bộ), `enqueueKeyed`/`healthCommand.OnDone` sẵn có.
- Viết mới: hàm đọc hạn `oe` của URL CDN Meta (không có sẵn); câu sqlc `SetAccountPicture` (UpsertAccount ghi cả tên, trạng thái nên không dùng được).

## Soát thiết kế

- 5.1 Chủ dữ liệu: ảnh Page thuộc module channel, ghi qua OnDone của lệnh sức khỏe của chính module. 5.2 chỉ ghi bảng của channel. 5.3 không đọc module khác. 5.4 ảnh ghi cùng tx với mốc kiểm token (OnDone). 5.5 không thêm sự kiện/lệnh. 5.6 Gọi ngoài: HealthCheck (ngoài tx, lệnh chỉ đọc) thêm field `picture` vào lời gọi `{page-id}` sẵn có và tối đa một lần tải ảnh ≤ 256 KiB để thử URL cũ; không gọi ra ngoài trong tx. 5.7 trong tx tenant của OnDone. 5.8 module không nhập net/http; kiểm URL ở adapter, module chỉ chặn độ dài. 5.9 không thêm đường ghi HTTP. 5.10 không áp dụng: không dùng Valkey. 5.11 không thư viện mới. 5.12 theo mẫu SetTokenChecked.
- 6.1–6.2 Hai lệnh kiểm cùng lúc: OnDone khóa tài khoản (LockAccount) rồi ghi; ghi cùng giá trị vô hại; lệnh chạy lại (not_sent) chỉ đọc nên vô hại. 6.3 thứ tự khóa không đổi (nhóm 3 một bảng). 6.4–6.5 OnDone có thể chạy lại: đọc kết quả từ JSON, không cộng dồn. 6.6 Lỗi tải ảnh/Graph không chặn kết quả sức khỏe: ảnh lỗi chỉ bỏ làm mới. 6.7–6.8 không việc nền mới (dùng lịch channel.health mỗi giờ). 6.9 một UPDATE theo khóa chính. 6.10 tiền: không áp dụng. 6.11 không vùng tiền/tồn; channel không thuộc vùng rủi ro cao. 6.12 URL ảnh Page công khai, không token, không log. 6.13 quyền: không đổi (lịch hệ thống).

## Quyết định thay chủ shop

- **QĐ-605-1 — Khi nào làm mới.** Mỗi lần kiểm (mỗi giờ) adapter đọc `picture` cùng lời gọi `{page-id}` sẵn có (không thêm lời gọi Graph). Làm mới (trả `Health.PictureURL` mới) khi: chưa có ảnh lưu; hoặc URL lưu có `oe` (hạn, hex giây Unix) đã qua hay còn dưới 3 ngày; hoặc URL lưu không có `oe` đọc được và tải thử lỗi; hoặc tải thử URL lưu lỗi (mọi mã/lỗi mạng). Vì sao: URL CDN chết trước `oe` vẫn xảy ra; tải thử một ảnh 128 px mỗi giờ mỗi Page rẻ. Phương án khác: chỉ theo `oe` (bỏ sót URL chết sớm) hoặc luôn ghi URL mới mỗi giờ (ghi DB thừa, đổi URL liên tục làm trình duyệt mất cache).
- **QĐ-605-2 — Chỉ ghi khi URL mới qua `pictureURL` (checkURL) và khác URL cũ**; không ảnh hợp lệ → giữ URL cũ (màn vẽ ảnh dự phòng). Ghi không tăng version, không báo hiệu (ảnh không đổi trạng thái).
- **QĐ-605-3 — Không migration mới**: dùng cột và quyền của 0544.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Adapter trả ảnh mới chỉ khi: chưa có ảnh, URL lưu hết hạn/dưới 3 ngày (oe), tải thử lỗi (có oe, không oe, URL hỏng); không trả khi còn hạn và tải được, trùng URL, máy lạ, http, Page hết ảnh, token hỏng | `TestHealthCheck_PictureRefresh` (12 ca), `TestHealthCheck` giữ nguyên | `go test -race -count=1 -run '^(TestHealthCheck\|TestHealthCheck_PictureRefresh)$' ./internal/adapters/facebook/` | `ok … facebook 1.596s` |
| Lịch sức khỏe ghi ảnh mới vào `channel_accounts.picture_url`, không tăng version, mốc kiểm vẫn ghi; ảnh trùng/rỗng giữ; quá 2048 bỏ; Page đã ngắt không đổi | `TestHealth_PictureRefresh` | `go test -race -count=1 -run '^(TestHealth_PictureRefresh\|TestHealth_FieldsAndRecovery\|TestHealth_TokenRevoked)$' ./internal/modules/channel/` | `ok … channel 2.240s` |
| Mã sinh sqlc khớp nguồn | `sqlc generate` | `sqlc generate && git status` | chỉ `accounts.sql.go` đổi |

## Test bị xóa hoặc tắt

(không có)

## E2E viết sẵn, chưa chạy

(không có: đủ ca ở test gói adapter và channel)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (agent reviewer, lần 1, trên phần đã stage; main không có gì mới để gộp, CI-task xanh run 46344319741).

- Phát hiện phải sửa: không có.
- Đã kiểm: 12 ca adapter đúng với bảng; `OnDone` chạy lại được; không log URL ảnh; lỗi tải qua `urlerr.Strip`; mã sinh sqlc khớp; không migration mới; không test bị tắt.
- Ghi chú không bắt buộc: hằng `maxPictureURL` có ở hai gói (adapter, module) vì module không nhập adapter — giữ. Task không đổi màn hình nên không có tệp màn để đọc.
