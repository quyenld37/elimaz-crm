# ADR-54 — Gửi ảnh, video thẳng qua Pancake, CRM không lưu tệp

Trạng thái: đã duyệt cùng plan `docs/plan/ky-thuat/hop-chat-may-chu.md`, PR HC-5. Thử thật 28/12/2026: ảnh gửi được,
video bị từ chối vì thiếu loại tệp, đã sửa, chờ thử lại sau deploy.
Ngày: 27/12/2026
Kiểm bằng: `TestOriginMediaUpload` (`internal/httpapi/middleware_test.go`), `internal/httpapi/handlers_media_test.go`, `internal/modules/conversation/internal/send/media_test.go`,
`internal/adapters/pancake/media_test.go`.

## Bối cảnh

Nhân viên cần gửi ảnh, video cho khách trong hộp chat. Chủ shop không muốn CRM lưu các tệp này. Pancake nhận tệp ở
`upload_contents`, trả `content_id`, rồi gửi tin bằng `content_ids`.

## Quyết định

1. **Hai bước.** `uploadConversationMedia` đưa tệp thẳng lên kênh và trả `mediaId`; `sendMessage` nhận `mediaId`. Đường gửi,
   trạng thái, chống gửi trùng giữ nguyên.
2. **Không lưu tệp.** Tệp chỉ đi qua bộ nhớ. Bảng `conversation.outgoing_media` có mã của kênh, loại, cỡ, người tải, hạn;
   không nội dung, tên tệp, link. Dòng quá 7 ngày bị lịch `conversation.media_cleanup` xóa. Tên gửi cho Pancake là tên
   trung tính (`anh.jpg`, `video.mp4`). Log chỉ có loại, cỡ, thời gian, kết quả.
3. **Giới hạn.** Ảnh JPEG, PNG, WebP tới 500.000 byte; video MP4, MOV tới 15.000.000 byte; nhận dạng theo nội dung. Tối đa
   4 tệp cùng lúc ở mỗi tiến trình, hết chỗ thì 503. Nhận thân tệp tối đa 2 phút.
4. **Từ chối trước khi đọc tệp.** Quyền, chế độ chỉ xem, cửa sổ gửi, kênh có nhận tệp không được kiểm trong một
   transaction ngắn, trước bước chống trùng. Gọi kênh ngoài transaction.
5. **Hạn gọi Pancake 55 giây**, không phải 60 như plan: khóa chống trùng giữ 60 giây, hạn bằng nhau thì lần gọi lại có thể
   tải tệp lần hai khi lần đầu còn chạy.
6. **Mã tệp dùng được 1 giờ** (tự đặt). Quá hạn: tin lỗi `media_expired`. Pancake báo tệp không dùng được: `media_rejected`.
   Không tự gửi lại. Nhân viên bấm gửi lại khi mã còn hạn thì dùng lại mã.
7. **Link xem lại** lấy từ bản sao tin mà hỏi bù đọc về, dù bản sao tới trước hay sau khi tin được ghi là đã gửi.
8. **Cờ `PANCAKE_MEDIA_ENABLED`, mặc định tắt.** Kênh chưa bật trả 422 `media_not_supported`; danh sách kênh có
   `features.mediaUpload` để màn hình ẩn nút.
9. **Ngoại lệ của luật chống gửi lệnh thay** (ADR-18, ADR-53; chủ shop duyệt 27/12/2026). Đường tải nhận đúng
   `application/octet-stream`, không nhận JSON; mọi đường ghi khác vẫn chỉ JSON. `Origin` vẫn phải khớp `CONSOLE_ORIGINS`.
   Trang khác không gửi được: kiểu này buộc trình duyệt hỏi trước (preflight) mà API không mở CORS.

## Kết quả thử thật (28/12/2026, một Page Facebook, hội thoại của chủ shop)

| Tệp | Kết quả |
|---|---|
| Ảnh JPEG 479 KB | Đã gửi; xem lại được khi hỏi bù đọc bản sao về, sau 6 đến 45 giây |
| Ảnh JPEG 614 KB | Màn hình thu còn 437 KB; đã gửi |
| Video MP4 H.264 9,3 MB, 30 và 24 hình/giây | Pancake nhận tệp, lúc gửi trả `invalid_upload_fb_attachments_result` |

Nguyên nhân: phần tệp mang `application/octet-stream`. Cũng video 30 hình/giây đó, trang web Pancake tải lên với `video/mp4`
thì bước đưa sang Facebook thành công. Từ nay phần tệp mang loại theo đuôi tên (`contentType`,
`internal/adapters/pancake/client.go`; `TestUploadMedia_ContentType`).

Tài liệu Pancake ghi video cho Facebook phải là H.264, dưới 30 hình/giây, dưới 15 MB. Chưa thử: video HEVC (iPhone mặc
định), 60 hình/giây, video trên 9,3 MB, `content_id` sống bao lâu, 500 KB là 500.000 hay 512.000 byte (CRM lấy số nhỏ).

## Hệ quả

- Tin vừa gửi chưa xem lại được tệp tới khi bản sao về; link của kênh có thể hết hạn.
- Gọi lại cùng `Idempotency-Key` sau khi cửa sổ gửi đã đóng nhận 409 thay vì câu cũ. Không tải lần hai.
- Ảnh trong kho (mẫu trả lời) cũng theo giới hạn mới: gửi biến thể JPEG lớn nhất còn trong 500.000 byte.
- Đường lui: đặt `PANCAKE_MEDIA_ENABLED=false` rồi khởi động lại; tin đã xếp hàng vẫn gửi bằng mã đã có.

## Phương án đã loại

- Nhét tệp vào `sendMessage`: lệnh gửi chạy nền nên phải giữ tệp ở đâu đó, tức là lưu.
- Lưu kho rồi xóa: trái yêu cầu không lưu.
- Gói tệp base64 trong JSON: khỏi cần ngoại lệ ở mục 9, nhưng tệp nặng thêm khoảng 33% và phải làm lại giới hạn cỡ.
- `multipart/form-data`: trình duyệt gửi chéo trang không cần hỏi trước, chỉ còn `Origin` chặn.
