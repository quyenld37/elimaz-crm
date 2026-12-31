# ADR-55 — Pancake là đường chat duy nhất; làm Facebook trước

Trạng thái: đã duyệt cùng plan `docs/plan/ky-thuat/hop-chat-may-chu.md`, PR HC-1; chủ shop 27/12/2026 cho làm Facebook trước.
Ngày: 27/12/2026
Kiểm bằng: `internal/adapters/pancake/pancake_test.go`, `internal/modules/channel` (lịch và lượt gửi).

## Bối cảnh

Chủ shop 15/12 và 23/12: mọi kênh chat đi qua Pancake (pages.fm). Page Facebook đã nối và đọc thật từ 15/12/2026. Gói Pancake
hiện tại chưa kích hoạt được Zalo OA, nên chưa có token để đọc thật một page Zalo OA.

## Quyết định

1. **Facebook trước.** Nối API, thử thật và nghiệm thu Hộp chat với Facebook. Zalo OA không chặn việc nào của Facebook. Mở Zalo
   OA khi gói có, sau khi đọc thật một page.
2. **Nhận tin bằng hỏi định kỳ.** `channel.PancakePollSchedule` hỏi mỗi 15 giây, cửa sổ 2 phút; hỏi bù mỗi 10 phút. Webhook giữ
   tắt (`WebhookEnabled`): Pancake không ký gói, chỉ công bố địa chỉ nguồn; mỗi page bật webhook tốn thêm một chỗ của gói cước;
   Pancake tự ngưng gửi khi trong 30 phút có trên 80% và từ 300 gói lỗi.
3. **Xác thực bằng token của từng page** (`page_access_token`), lưu mã hóa ở `channel.channel_accounts`. Không dùng, không lưu
   token của cả tài khoản: nó mở được mọi page. Token page không hết hạn; **tạo lại là token cũ hỏng ngay**, nên khi nối page thì
   chép token đang có.
4. **Giới hạn 5 lần gọi mỗi giây mỗi page.** Gửi tin lấy lượt ở `channel.AcquireSendToken`; 429 thì chờ theo `Retry-After`, có mức
   chờ tối thiểu. Không tự gửi lại khi không rõ đã gửi chưa.
5. **Tệp:** khách gửi tới, ảnh bài viết thì chỉ lưu link; shop gửi đi thì đi qua bộ nhớ, không lưu (ADR-54).
6. **Cửa sổ trả lời 24 giờ** cho mọi nền tảng tới khi thử thật từng nền tảng. Zalo OA: 48 giờ (31/12/2026, mục "Mở Zalo OA").

## Đã thấy thật và chỉ theo tài liệu

| Điều | Nguồn |
|---|---|
| Page Facebook: mã là số thuần; đọc hội thoại, đọc tin, gửi chữ | Thật, 15/12/2026 |
| Page TikTok: `tt_` | Thật, 15/12/2026 |
| Page Zalo OA: mã `zl_<OA>`; hội thoại `zl_<OA>_<khách>`; người gửi `zl_<khách>`; tin `zl_<20 ký tự>`; loại `INBOX`; tệp `photo`, `sticker`, `reaction` | Thật, chỉ đọc, 30/12/2026 |
| `pzl_` Zalo cá nhân, `ttm_`, `tts_` TikTok, `igo_` Instagram, `spo_` Shopee | Tài liệu, 27/12/2026 |
| Nhắn riêng: `private_replies` cần `post_id`, `message_id`, `from_id`; trả `{success, id}`, `id` là mã tin trong hộp thư `<page>_<người bình luận>` | Thật, gửi một tin 27/12/2026 |
| Gửi xong, bình luận có `private_reply_conversation` nhưng `can_reply_privately` vẫn là `true`: chặn nhắn lần hai phải do CRM | Thật, 27/12/2026 |
| Bài viết: `GET /pages/{page}/posts?post_ids=`, nhận cả mã đủ `<page>_<bài>` và mã ngắn; ảnh ở `attachments.data[].url`, máy chủ `content.pancake.vn` (tài liệu không ghi trường này) | Thật, 27/12/2026 |
| Pancake chỉ biết bài từ lần đầu bài có bình luận sau khi nối page; bài khác thì trả 200 kèm danh sách rỗng | Thật, 27/12/2026 |
| Loại hội thoại: `INBOX`, `COMMENT`, `LIVESTREAM` | Tài liệu |
| Đánh dấu đã đọc là lệnh riêng (`POST …/read`); tài liệu không nói lệnh đọc tin có đổi trạng thái đã đọc | Tài liệu |
| Một lần gửi: Facebook tối đa 30 tệp, Instagram 10, nền tảng không nêu tên (có Zalo OA) 1 | Tài liệu |
| Video gửi Facebook phải là H.264, dưới 30 hình/giây, dưới 15 MB | Tài liệu |

Tài liệu: `https://developer.pancake.biz/openapi/openapi.yaml`, `webhook.yaml`.

## Hệ quả

- Tin tới chậm nhất khoảng 15 giây cộng thời gian gọi.
- Nhiều điện thoại quay video HEVC hoặc 30 hình/giây trở lên: Facebook có thể từ chối. Phải gọi thử và quyết cách báo cho nhân
  viên trước khi bật `PANCAKE_MEDIA_ENABLED`.
- Mã nối thẳng Zalo OA đã gỡ 01/01/2027 (việc 9b của `docs/plan/hop-chat.md`): muốn nối thẳng lại phải lấy từ lịch sử git.

## Mở Zalo OA (chủ shop chốt 30/12/2026)

- Gói Pancake đã có Zalo OA. Đọc thật 60 hội thoại và 15 tin của một hội thoại, chỉ ghi cấu trúc: dạng mã ở bảng trên.
- Người nhắn trong CRM là cả mã hội thoại, nên gửi tin không phải suy lại mã. Danh tính khách bỏ tiền tố
  (`channel.ZaloUser`): khách đã nhắn qua đường nối thẳng vẫn là một hồ sơ. Hội thoại cũ ở lại tài khoản cũ.
- Gửi thử thật 30/12/2026: nhận tin (chậm 19 giây), gửi chữ, gửi ảnh đạt. Video bị từ chối: Zalo chỉ cho OA gửi ảnh và tệp
  (docs.zaloplatforms.com/docs/OA/tin-nhan), nên ô soạn tin của trang Zalo OA chỉ cho chọn ảnh.
- Cửa sổ trả lời 48 giờ (chủ shop chốt 31/12/2026), bằng phần miễn phí của tin Tư vấn. Gửi thử thật trên trang Pancake 24 giờ
  10 phút sau tin cuối: tới máy khách. Zalo còn cho gửi tới 7 ngày, trừ hạn mức gói rồi tính phí: không mở.
- Thứ tự: nối page qua Pancake, thử gửi nhận đạt, rồi mới ngắt đường nối thẳng.

## Phương án đã loại

- Webhook ngay: nhanh hơn vài giây, nhưng phải mở đường vào cho gói không ký. Mở sau, kèm khóa bí mật trong đường dẫn.
- Chờ có Zalo OA rồi mới làm: chặn cả Facebook vì một nền tảng chưa có gói.
