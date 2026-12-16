# Yêu cầu chức năng — Ảnh, video nhân viên gửi qua Pancake không lưu trên server CRM

## Phần chủ shop điền

**Mục tiêu:** nhân viên gửi ảnh, video cho khách từ Hộp chat CRM mà server của shop không lưu tệp (chủ shop 16/12/2026:
"ảnh mà gửi thì phải dùng pancake chứ, ko dùng server của t … chỉ lưu link thôi"; OK hướng làm cùng ngày).

**Ai dùng, ở màn nào:** nhân viên bán hàng, Hộp chat → ô soạn tin (nút Ảnh/Video), hội thoại của page nối qua Pancake.

**Các ca** (agent soạn theo lời chủ shop, chủ shop sửa nếu sai):

| # | Loại | Tình huống | Kết quả mong muốn |
|---|---|---|---|
| 1 | Thường | Gửi 1 ảnh JPG 2 MB vào hội thoại Facebook qua Pancake | Khách nhận ảnh; CRM không có dòng mới trong `platform.files`, tin trong CRM hiện ảnh từ link `content.pancake.vn` |
| 2 | Thường | Gửi 1 video MP4 12 MB | Khách nhận video; không lưu tệp; tin hiện video từ link Pancake |
| 3 | Khó | Video 16 MB (quá giới hạn 15 MB của Pancake) | Màn hình báo "Video quá 15 MB" trước khi tải lên, không gọi Pancake |
| 4 | Khó | Gửi ảnh kèm chữ | Gửi 2 tin: ảnh rồi chữ (API Pancake không nhận cả hai trong một tin) |
| 5 | Lỗi | Pancake từ chối ảnh (`invalid_upload_fb_attachments_result`) | Tin báo "Facebook không nhận ảnh này, thử ảnh khác", không gửi lại tự động |
| 6 | Lỗi | Mất mạng giữa lúc tải lên Pancake | Tin "chưa gửi được", bấm Gửi lại được; không lưu tệp |
| 7 | Bị chặn | Page Facebook nối thẳng (không qua Pancake) | Giữ cách cũ (lưu kho CRM) cho tới khi gỡ kênh Facebook nối thẳng |

**Không làm:** gửi sticker, gửi nhiều ảnh một lần, nén lại video.

**Bấm thử trên crm-thu:** mở hội thoại "Quyền" (page Nàng Công Sở) → Ảnh/Video → chọn 1 ảnh → Gửi → Messenger của
anh nhận ảnh; hỏi agent đếm `platform.files` trước/sau không đổi.

## Phần agent điền, chủ shop duyệt trước khi code

**Câu hỏi cho chủ shop:**
1. Ảnh, video đang chờ gửi (chưa tới Pancake) nằm tạm trong bộ nhớ của server tối đa vài giây rồi bỏ — được chứ? (Không
   có cách gửi thẳng từ trình duyệt lên Pancake mà không lộ token page.)
2. Ca 7 (page Facebook nối thẳng): giữ cách cũ tới khi gỡ kênh đó, đúng ý anh?

**Kế hoạch** (2 phương án):
- A (đề xuất): đường mới `POST /api/v1/conversations/{id}/channel-media` (multipart, ≤ 15 MB) — server chuyển thẳng tệp
  lên `upload_contents` của Pancake, trả `contentId`; tin gửi mang `contentId` thay `fileId`; adapter gửi bằng
  `content_ids`. Chạm: openapi (vùng rủi ro), httpapi, module send (lệnh gửi mang contentId), adapter Pancake, Composer.
  Được: không lưu tệp, video gửi được. Mất: content_id của Pancake có hạn (phải gửi ngay sau khi tải lên; tải lên lại khi
  gửi lại). Tốn: ước 1 ngày, mỗi lần gửi tốn băng thông server bằng cỡ tệp.
- B: giữ đường tải lên kho CRM như cũ, gửi xong thì xóa tệp khỏi kho. Được: ít chạm hơn (chỉ send OnDone + dọn).
  Mất: tệp vẫn nằm trên kho vài phút, vẫn tốn dung lượng lúc gửi; video phải qua bộ xử lý ảnh của CRM (hiện chỉ nhận
  ảnh). Tốn: ước nửa ngày.

**Chủ shop duyệt:** chưa

## Quyết định

| Ngày | Quyết định | Được | Mất / rủi ro | Tốn | Cách khác |
|---|---|---|---|---|---|
| 16/12 | Chiều vào chỉ lưu link (đã làm) | Không tốn kho | Link Facebook có thể hết hạn (Pancake tự lưu lại nên link `content.pancake.vn` bền hơn) | đã làm | Tải về kho (chủ shop không muốn) |

## Kết quả

Chưa làm.
