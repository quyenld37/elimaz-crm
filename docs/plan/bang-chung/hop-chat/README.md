# Hộp chat: bằng chứng phần màn hình (27/12/2026)

Đi thử và chụp trên **màn giả**: mọi tên, SĐT, địa chỉ, đơn đều bịa. Trình duyệt tự động (Chromium) ở 1512, 768, 375.
Ảnh chụp khi không bật cờ thử, nên Ảnh/Video và Nhắn riêng đang khóa đúng như bản sẽ dùng.

**Tự mở:** `cd console && npm run dev:gia`, vào Hộp chat.

## Ảnh

| Số | Là gì |
|---|---|
| 01, 02, 03 | Danh sách hội thoại, bộ lọc |
| 04, 05, 06 | Khách mới nhắn: ba cột (1512), hai cột (768), một cột (375) |
| 07, 08 | Chọn mẫu trả lời |
| 09, 10, 11 | Tạo đơn 2 món ngay cạnh khung chat |
| 12 | Lưu đơn xong: dải xanh, gợi ý gắn nhãn "Đã lên đơn" |
| 13 | Đã chuyển Xong, khách nhắn lại thì tự mở |
| 14, 15 | Tab Thông tin: khách cũ, khách mới |
| 16 | Mở một đơn gần đây |
| 17, 18, 19 | Ghi chú nội bộ, giao cho người khác, ghi kết quả cuộc gọi |
| 20, 21 | Gửi lỗi; chưa rõ đã tới khách chưa thì hỏi trước khi gửi lại |
| 22, 23 | Ô soạn khóa: quá 24 giờ, trang chỉ xem |
| 24 | Đồng nghiệp đang trả lời |
| 25 | Mất mạng lúc gửi |
| 26, 27 | Trả lời công khai một bình luận |
| 28 | Nhân viên thiếu quyền trả lời |
| 29 | Hội thoại chưa có hồ sơ khách |
| 30, 31, 32 | Cài đặt: mẫu trả lời, thêm mẫu, nhãn |
| 33, 34 | Kênh kết nối; hỏi lại trước khi bật gửi thật |
| 35 | Lưu và in trên điện thoại |
| 36, 41 | Ô chọn nền tảng và trang: đóng, mở, đang xem một trang, điện thoại; logo các nền tảng |
| 37, 38, 39 | Khung chat bản chốt: máy tính, máy tính bảng, điện thoại |
| 40 | Nhắc việc với lịch shadcn |
| 42, 43, 44, 45 | Tab Tạo đơn bản gọn: vừa mở, 2 món, khách thiếu địa chỉ, điện thoại |

Ảnh 36 đến 45 là **bản chủ shop chốt 27/12**; tab Tạo đơn xem ảnh 42 đến 45, thay cho ảnh 09, 10, 11, 35. Ảnh 01 đến 35 chụp trước lần chỉnh cuối: luồng giữ nguyên, còn màu khung chat,
nút Nhãn, logo, ô chọn nền tảng, ô chọn ngày giờ thì theo ảnh 36 đến 41.

Ảnh 16: đơn mở ra mang tên khách khác vì kho đơn giả dùng chung, không phải lỗi màn.

## Bốn luồng

| Luồng | 1512 | 768 | 375 |
|---|---|---|---|
| Khách mới, nhận, trả lời bằng mẫu, đơn 2 món, gắn nhãn, Xong, khách nhắn lại | Đạt | Đạt | Đạt |
| Khách cũ, xem đơn, mở đơn, ghi chú, giao người khác | Đạt | Đạt | Đạt |
| Gửi lỗi, gửi lại, quá 24 giờ | Đạt | Đạt | Đạt |
| Bình luận, trả lời công khai | Đạt | Đạt | Đạt |

Thử thêm, đạt ở cả ba cỡ:

- Đổi khách lúc đang gửi: mỗi tin tới đúng một khách. Mất mạng rồi gửi lại: một tin.
- Tin tới liên tục lúc đọc tin cũ hoặc cuộn danh sách: chỗ đang xem đứng yên.
- Bỏ từng quyền (xem hội thoại, trả lời, xem khách, sửa khách, xem đơn, tạo đơn, quản lý kênh, bật gửi thật): ẩn gọn.
- Tạo đơn: shop chưa có nhãn "Đã lên đơn", thiếu quyền trả lời, Lưu và in, tên hàng rất dài.
- Đổi hội thoại đã tải: chậm nhất 105 ms (mục tiêu 200). Gõ khi có 200 tin: 18 ms một phím.

## Đối chiếu plan, việc 1 đến 7

| Việc | Kết quả | Ghi chú |
|---|---|---|
| 1. Danh sách | Đạt | 0 và 200 hội thoại, lọc, mặc định nền tảng, mất kết nối |
| 2. Đọc và trả lời | Đạt | Gửi ảnh, video khóa |
| 3. Tab Thông tin | Đạt | |
| 4. Tab Tạo đơn | Đạt | Thêm nút "Bỏ đơn" |
| 5. Bình luận | Đạt | Nhắn riêng, Ẩn khóa |
| 6. Mẫu và nhãn | Đạt | Ảnh trong mẫu khóa |
| 7. Kênh kết nối | Đạt | Thêm trang khóa |

## Đã sửa khi đi thử

- Lưu xong đơn, thông báo che hai tab (768) và tiêu đề hộp in (375) trong 10 giây. Giờ còn mở form thì chỉ có dải xanh.
- Bấm Lưu và in rồi sang khách khác: hộp in không mở mà không báo. Giờ báo "Chưa in, mở đơn để in."
- Màn 768: tab "Ghi chú nội bộ", ảnh trong tin và dòng ngày của bài viết bị cắt hoặc vỡ.
- Điện thoại: nhiều nút của Hộp chat thấp hơn 44px, đã nâng.

## Chỗ khóa

| Khóa | Vì sao |
|---|---|
| Ảnh/Video, Nhắn riêng | Chờ việc 9 nối API |
| Ẩn bình luận | Phần nối Pancake chưa có |
| Khách chưa trả lời | Việc 10, để sau |
| Thêm trang | Nối bằng lệnh ở máy chủ |
| Gộp khách, Xem hai hồ sơ trùng | Chờ việc 10 của Khách hàng |
| Ảnh trong mẫu | Để sau |

## Khác plan

- Bật gửi thật chỉ chủ shop và quản lý.
- Nút "Bỏ đơn" thêm ngoài plan.
- Hội thoại chưa có hồ sơ khách: đơn lưu được nhưng không gắn hội thoại; màn có ghi rõ.
- Ba cột từ 1360, không phải 1100.

## Cần chủ shop xem

- Ảnh 05: ở 768 khi menu trái mở, khung chat chỉ còn khoảng 190px, tên khách bị cắt. Có tự thu gọn menu ở cỡ này không?
- Điện thoại: tab "Trả lời / Ghi chú nội bộ" có vùng bấm 37px; các ô trong form đơn và hộp chung cũng dưới 44px. Đây là
  kiểu dùng chung cả CRM nên chưa sửa riêng ở đây.
- Mất mạng thì hiện hai dòng báo (của cả CRM và của danh sách), ảnh 25.

## Kiểm tự động

`npx tsc --noEmit -p .` và `npx eslint src qa`: không lỗi. `npx vitest run`: 1524 ca qua.

## Chưa kiểm gì

- API thật, tin thật qua Pancake, tốc độ mạng thật.
- Điện thoại thật, Safari, bàn phím ảo che ô soạn.
- Bộ gõ tiếng Việt (Telex, VNI) khi bấm Enter lúc đang bỏ dấu.
- In ra giấy; hai người thật cùng mở một hội thoại; trình đọc màn hình.
