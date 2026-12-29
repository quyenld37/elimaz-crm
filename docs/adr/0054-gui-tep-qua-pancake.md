# ADR-54 — Gửi ảnh, video thẳng qua Pancake, CRM không lưu tệp

Trạng thái: đã duyệt cùng plan `docs/plan/ky-thuat/hop-chat-may-chu.md`, PR HC-5. Từ 29/12/2026 gửi được cả ảnh và video;
kết quả mới nhất ở mục cuối.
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

## Thử lại sau khi gắn loại tệp (29/12/2026, bản `d0878cac5`)

| Video | Tải lên Pancake | Gửi tới Facebook |
|---|---|---|
| MP4 24 hình/giây, 122 KB, 5 giây | nhận, 0,7 giây | **đã gửi** |
| MP4 30 hình/giây, 189 KB, 5 giây | từ chối sau 8,5 giây | |
| MP4 24 hình/giây, 4,3 MB | hết hạn 55 giây, lần hai từ chối sau 13 giây | |
| MP4 30 hình/giây, 4,6 MB | hết hạn 55 giây hai lần, lần ba nhận | quá 15 giây không trả lời, khách không nhận; gửi lại bị từ chối ngay |
| MP4 30 hình/giây, 9,3 MB (đã tải hôm trước) | nhận, 1,1 giây | từ chối |
| MOV HEVC (kiểu iPhone), 6,1 MB | hết hạn 55 giây, bốn lần | |

Gắn loại tệp là cần nhưng **chưa đủ**: chỉ một trong sáu video tới khách. Đường mạng không phải nguyên nhân: cùng máy chủ, gửi
4,6 MB không token tới `upload_contents` luôn trả lời dưới 2 giây, cả trên kết nối mới lẫn kết nối đã nghỉ 5 tới 75 giây.
Pancake chậm hoặc từ chối ở bước xử lý video; chưa biết mã lỗi vì log cũ không ghi, nay ghi (`TestAPIError_Label`).
Chủ shop chốt 29/12/2026: khóa gửi video trên màn (`fileProblem`), nhân viên dùng chữ và ảnh; máy chủ vẫn nhận video để thử.

Thử tiếp 11:06, bản `a3a93adcd`, tệp mới: chữ và ảnh tới khách (2 và 3 giây); video 24 hình/giây 265 KB tải lên 4,2 giây, 8,3 MB
18,4 giây, đều nhận; video 30 hình/giây 223 KB bị từ chối sau 0,3 giây. Gửi video 8,3 MB thì CRM ngắt sau 15 giây và khách
không nhận: Pancake có lẽ bỏ dở khi bị ngắt (chưa chứng minh). Từ nay tin có tệp được chờ 28 giây (`mediaSendTimeout`,
`TestSend_MediaWaitsLonger`), sát hạn 30 giây của một lệnh gửi. Log "tải tệp lên kênh" có thêm `code` là mã Pancake trả.

Thử lại 11:47, bản `2c845d08a` (chờ 28 giây): video 24 hình/giây 3,8 MB tải lên 1,8 giây, gửi thì hết 28 giây Pancake chưa trả
lời, khách không nhận (xem bên Pancake sau hơn một phút). Nâng thời gian chờ không giải quyết được. Tệp 30 hình/giây 189 KB bị
từ chối lúc sáng nay lại được nhận khi tải lên: nhận định "30 hình/giây bị từ chối" ở trên không chắc đúng, Pancake trả lời
không ổn định với cùng một tệp. Dừng thử, nút gửi video giữ khóa, chờ hỏi Pancake.

Pancake trả lời 29/12: gửi video có thể lâu hơn 28 giây (riêng một lượt tải lên Facebook chờ tới 120 giây), không có mức tối đa
xác nhận; ngắt kết nối không đồng nghĩa hủy, không tự gửi lại; không có mã tác vụ để hỏi kết quả; dưới 30 hình/giây là khuyến
nghị. Thực tế hai video CRM đã ngắt thì hơn hai giờ sau vẫn không tới khách. Bước 1 (chủ shop duyệt): lời gọi gửi tệp chạy
nốt ở nền tới 150 giây (`mediaSendLimit`, `TestSend_MediaFinishesInBackground`), kết quả ghi log "Pancake trả lời muộn tin có
tệp". Tin vẫn hiện "không rõ đã gửi chưa"; đổi trạng thái và mở khóa nút là bước 2, chỉ làm khi thử thật video tới.

Thử thật 14:40, bản `b30299caf` (có bước 1): video 24 hình/giây 3,4 MB tới khách, Pancake trả lời sau khoảng 15 giây, tin tự sang "đã
gửi". Vì xong trong 28 giây nên phần chạy nền tới 150 giây chưa được thử thật; cùng cỡ đó lúc 11:47 quá 28 giây, tức Pancake lúc
nhanh lúc chậm. Xem lại trong CRM báo "hết hạn" dù link còn hạn: Pancake trả link ở `scontent…fbcdn.net`, trình duyệt bị chuyển hướng
và báo lỗi; gọi thẳng `video.xx.fbcdn.net` thì phát được (`playableVideoUrl`).

Tin video Pancake trả về để ảnh bìa ở `url`, tệp xem được ở `video_data.url` (`TestVideoAttachment_PlayableURL`).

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

Bước 2, chủ shop duyệt 29/12/2026: mở lại nút Ảnh/Video và cho tin tự đổi trạng thái khi Pancake trả lời muộn.

- Adapter trả "không rõ" sau 28 giây kèm `SendOutcome.Late`; lời gọi nền xong thì gửi kết quả vào đó. `awaitLate` ghi vào tin: đã
  gửi thì đi đúng đường `OnDone` (gộp bản sao đã đọc về, một dòng tin), bị từ chối hay chưa tới thì tin thành lỗi kèm lý do
  (`TestLate_Sent`, `TestLate_Failed`). Không gọi kênh thêm lần nào.
- Tin có tệp ở trạng thái đang kiểm tra 135 giây thay vì 60 (`lateGrace`), nên nút Gửi lại chỉ hiện khi lời gọi nền đã hết hạn
  (`TestLate_NoResendWhileWaiting`).
- Giới hạn: CRM khởi động lại trong lúc chờ thì mất kết quả, tin thành "không rõ đã gửi", nhân viên tự quyết.

## Thử thật bước 2 (29/12/2026, bản `657b03781`, bấm trên màn, hội thoại của chủ shop)

| Video | Tới "đã gửi" kể từ lúc bấm | Khách nhận | Xem lại trong CRM |
|---|---|---|---|
| MP4 30 hình/giây, 4,6 MB | khoảng 30 giây | có | phát được |
| MP4 24 hình/giây, 8,3 MB | 40 giây | có | phát được |
| MOV HEVC (kiểu iPhone) 30 hình/giây, 6,1 MB | 24 giây | có | phát được trên Chrome máy Mac |
| MP4 30 hình/giây, 8,5 MB, tệp mới | 21 giây | có | phát được |
| MP4 9,3 MB, tệp đã tải lên 28/12 khi chưa gắn loại tệp | 12 giây | có, nhưng là tệp đính kèm, không phải video | chưa có |

- 30 hình/giây gửi được. Tệp 9,3 MB có lẽ do Pancake nhớ bản tải lên cũ theo nội dung (chưa chứng minh); video chưa từng tải lên thì
  không gặp.
- Cả năm lần Pancake đều trả lời trong 28 giây, nên đường nhận kết quả muộn (`awaitLate`) mới có test, chưa gặp thật.
- Chưa thử: 60 hình/giây, video trên 9,3 MB, xem lại HEVC trên máy Windows, Instagram.
