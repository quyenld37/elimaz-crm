# Task 181 — Thí nghiệm Meta và staging với Page thử (M4-41)

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m4-chat-facebook-live.md`, mục "Task 181 (M4-41)". Loại việc (quy trình mục 3): C (thí nghiệm ngoài máy, không viết mã; lỗi tìm thấy mở task loại B riêng).

**Trạng thái: đang làm — còn R7, E1, E4, metadata echo, ingest lỗi 10 phút.**

Tệp này ghi kết quả bài thử Meta thật chạy ngày 29/11/2026 (Task 579 đưa vào tệp). Repo công khai: không có token, mã bí mật, app secret, cookie, số điện thoại hay tên khách thật; tài khoản thử được mô tả, không nêu tên. ID Page, ID app, ID cấu hình đăng nhập không phải bí mật nên được ghi.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không có (task thí nghiệm). Hai lỗi tìm thấy được sửa ở Task 539 và Task 543 (xem dưới).
- Gói phụ thuộc ngược, operation OpenAPI, màn hình, sqlc, migration: không có.
- Test sẽ chạy: không có test mới. Việc còn lại thay `internal/adapters/facebook/testdata/*` bằng payload thật đã xóa thông tin cá nhân (Step 2 của kế hoạch) — chưa làm, ghi ở "Việc phát hiện thêm".

## Tái dùng

- Đã kiểm: không viết mã nên không áp dụng. Kết quả sẽ gộp vào `docs/meta/thi-nghiem.md` (tệp kế hoạch giao) khi task đóng.
- Dùng lại / viết mới vì: tệp này chỉ là nhật ký bài thử; tệp tổng hợp E1–E8 viết khi đủ kết quả.

## Soát thiết kế

Không áp dụng: task không đổi mã, hợp đồng, dữ liệu hay quyền. Quy tắc dữ liệu cá nhân (6.12) áp dụng cho chính tệp này: đã bỏ mọi giá trị bí mật và định danh khách.

## Môi trường thử

- Bản thử: máy 13.140.64.56, thư mục `/opt/elimaz-crm-thu`, hai tên miền sslip.io (CRM và webhook). Cổng vào là gateway node có basic auth và thẻ `devaccess`; gateway có một bản vá tạm gán `Content-Type` JSON cho POST không thân, bỏ được sau Task 539. Image lần thử E3 dựng từ `main` tại `fef3c14e` (đã có Task 543).
- Meta: app "ELIMAZ CRM Test" (ID 1626301872631379) ở chế độ phát triển (Development), gắn Business Manager thử; webhook Messenger khai 11 trường trỏ vào tên miền webhook của bản thử; cấu hình đăng nhập "CRM Inbox test" (ID 1604631478102966) có 7 quyền (thêm `business_management` ngày 29/11).
- Page thử: "Nàng Công Sở", ID 1487628587763358. Người thử: tài khoản của chủ shop, có vai trò admin của app.

## Kết quả

| Mã | Bước kế hoạch | Kết quả (29/11/2026) | Quyết định |
|---|---|---|---|
| Nối Page | Step 1 | Nối Page bằng đăng nhập Facebook: trạng thái `active`, `read_only`, `subscribedFields` đủ 11 trường. Lần đầu lỗi (xem Lỗi thật #2), sau Task 543 nối được. | Xong |
| E3 — tin nhắn | Step 2 | Gửi 2 tin Messenger (cách nhau 2 giây): webhook về CRM, CRM ghi vào `conversation.messages` sau khoảng 50 ms kể từ khi nhận. Độ trễ gửi→CRM 2,9 s và 2,2 s (trung bình 2,55 s, tối đa 2,9 s); gần hết là thời gian Meta chuyển. Hiện đúng trên Hộp chat, hội thoại mới có nhãn "Khách tiềm năng mới", Page ở chế độ chỉ xem. | Đạt; chưa đo p95 một giờ (Step 8) |
| E3 — comment | Step 2 | Comment vào bài của Page có về: webhook `feed` tới sau khoảng 30 s (29,7 s), được ghi vào `conversation.messages`. Lần kiểm đầu (sau 8 s) kết luận nhầm "không có" vì đọc quá sớm; đã sửa. | Ở Development mode, người có vai trò app vẫn nhận cả tin nhắn lẫn comment; E3 không cần chuyển app sang Live |
| E8 — gửi và echo | Step 3 (một phần) | Chủ shop cho phép tự thử. Bật gửi bằng `POST /channels/{id}/go-live` (không quy tắc tự động, tắt tự động của công cụ cũ); gửi một tin đánh dấu thử từ Hộp chat: tới Messenger, `send_status` = `sent`, có `delivered_at` và `read_at`. Echo về trước khi có kết quả gửi (~18 s) và không tạo dòng trùng (chỉ một dòng `out`). Sau đó chuyển về chỉ xem. | Gộp theo `mid` hoạt động (Q23) |
| E8 — `metadata` trong echo | Step 3 | CHƯA thử. | Còn lại |
| E8 — `ingest` lỗi 10 phút | Step 3 | CHƯA thử (cần cờ thử ở staging). | Còn lại |
| R7 | Step 7 | CHƯA chạy: cần cấu hình quy tắc tự trả lời, bật gửi thật với loại quy tắc, rồi tạo 50 comment công khai trong 10 phút. | Chờ chủ shop quyết |
| E1 | Step 4 | CHƯA thử: cần Business Verification xong và app sang Live ở Standard Access. | Chờ xác minh doanh nghiệp, App Review |
| E4 | Step 6 | CHƯA thử. Điều kiện của Meta: Page từ 100 người theo dõi (tài liệu Live Video API) và tài khoản từ 60 ngày (trang Creators). | Chờ đủ điều kiện |
| E6 | Step 5 | CHƯA thử đường system user trên Meta thật; Task 543 ghi nhu cầu chạy lại cả hai cách nối. | Còn lại |
| Step 8 | p95 tin trong 1 giờ | CHƯA đo; mới có 2 tin. | Còn lại |

## Lỗi thật tìm thấy (đã sửa)

1. **Task 539 — POST không thân bị chặn 403 `bad_origin`.** Lệnh ghi không thân (ví dụ nối Page, bật gửi) từ console không gửi `Content-Type` nên lớp chống giả mạo yêu cầu trả 403. Sửa: console luôn gửi `Content-Type` JSON và thân `{}` (commit `1efd638e`, đã gộp). Bản thử dùng bản vá tạm ở gateway cho tới khi dựng lại image.
2. **Task 543 — `tasks` hỏi trên node Page.** `facebook.PageToken` gọi `GET /{page-id}?fields=access_token,name,tasks`; Graph báo `(#100) Tried accessing nonexisting field (tasks)`, lỗi bị xếp "từ chối" và hiện ra thành 422 `page_not_accessible` dù người dùng là quản trị Page. `tasks` chỉ có trên cạnh `me/accounts` (đã kiểm ở Graph Explorer v27: Page thử có `MESSAGING`, `MODERATE`). Sửa: lấy quyền từ `me/accounts`, mã 100 là lỗi tích hợp của CRM trả 500 (commit `15ea014f`, đã gộp vào `main` tại `fef3c14e`). Task 543 còn chỉnh máy Graph giả cho đúng hợp đồng thật, nên các test cũ đã sai hợp đồng được thay.

Nguyên nhân phụ (không phải lỗi mã): Page thuộc Business Manager cần quyền `business_management` khi đăng nhập; ở bước đăng nhập chỉ chọn "My Page" một Page nên người thử phải tích đúng Page thử.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Nối Page thật, kiểm tra trạng thái và 11 trường | Thử tay trên bản thử (không có test máy) | Nối trong console; đọc kênh qua API của bản thử | `active`, `read_only`, 11/11 trường |
| E3: tin nhắn về CRM, độ trễ | Thử tay | Gửi 2 tin từ Messenger; so giờ gửi với giờ ghi | 2,9 s và 2,2 s |
| E3: comment về CRM | Thử tay | Comment vào bài; chờ hơn 30 s | có, 29,7 s |
| E8: gửi từ Hộp chat, echo không trùng | Thử tay | `POST /channels/{id}/go-live`, gửi một tin, đếm dòng của hội thoại | `sent`, 1 dòng `out`, có `delivered_at`, `read_at` |
| Lỗi #1, #2 đã sửa | Test của Task 539 và Task 543 | Xem tệp `task-543.md`, bảng bằng chứng | xanh trên CI (run 46224469805 cho 543) |

Số liệu độ trễ lấy từ nhật ký bản thử; chưa lưu thành tệp trong repo.

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Kế hoạch ghi Step 3 là E8 gồm cả `metadata` và lỗi 10 phút; mới làm phần gửi và echo.
- E3 ở Development mode đủ cho người có vai trò; không cần Live như dự đoán ban đầu (đã ghi sai trong nhật ký lúc 12:00, sửa lúc 12:20).

## Việc phát hiện thêm

- Còn làm: R7, E1, E4, E6, `metadata` trong echo, `ingest` lỗi 10 phút, Step 8 (p95 một giờ), thay `testdata` bằng payload thật đã xóa thông tin cá nhân, Step 9 (dọn bộ nhận thử), và `docs/meta/thi-nghiem.md`. Phần cần Meta thật chờ server thử của hệ mới hoặc điều kiện bên Meta; không chặn commit tài liệu này.
- Màn "Mở gửi Page" thuộc Task 274 chưa có nên bật gửi thật qua API `go-live`; `setChannelSendMode` trả `use_go_live`.
- Chạy lại cả hai cách nối Page (đăng nhập Facebook và mã system user) sau khi dựng lại image bản thử.

## Reviewer

Kết luận: không cần reviewer (chỉ đổi tài liệu). Task 181 vẫn đang làm.
