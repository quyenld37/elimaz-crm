# Live: nội dung module (bước 1)

Soạn 23/12/2026. **CRM Nhanh không có màn Live.** Khảo sát 18/10: phần live nằm ở Vpage, một sản phẩm khác; ở shop không thấy dấu hiệu dùng, nhân viên nhắn tay từng khách sau ca live
để xin địa chỉ. Vì vậy nguồn của module này là: spec CRM đã chốt, API backend đang có, tài liệu API của Pancake, và tính năng live của một phần mềm cùng loại (Sapo).

## Shop đang live thế nào (theo spec)

- Hai khung giờ đông: 12–13 giờ và 20–21 giờ.
- Khách chốt bằng bình luận. Sau ca, nhân viên nhắn từng khách xin địa chỉ rồi mới lên đơn.
- Mất công nhất: tìm lại đúng bình luận, gõ lại sản phẩm, nhắn từng người, không biết ai còn thiếu địa chỉ.

## Luồng của CRM

Bình luận → chọn món, tạo **đơn nháp có giữ hàng** → tự nhắn riêng xin địa chỉ → khách gửi địa chỉ → điền vào đơn, xác nhận → đơn "Đã xác nhận", đi tiếp như mọi đơn khác.

## So từng mục với nguồn

"CRM cũ" là hai màn Live đã dựng trước khi làm lại giao diện.

| Mục | Nguồn | Trong plan |
|---|---|---|
| Tự nhận phiên live, chọn phiên | Spec, CRM cũ | Làm, việc 1 |
| Thêm phiên bằng link video, kết thúc theo dõi | CRM cũ | Làm, việc 1 |
| Số bình luận nhận được, đã live bao lâu, bình luận trong 2 phút qua | CRM cũ | Làm, việc 1 |
| Cuối phiên so số nhận được với số trên bài, báo nếu thiếu | Spec, CRM cũ | Làm, việc 1 |
| Bình luận chạy theo thời gian thực | Spec, CRM cũ, Sapo | Làm, việc 2 |
| Lọc có SĐT, lọc chưa xử lý | CRM cũ, Sapo | Làm, việc 2 |
| Tìm theo tên khách, chữ trong bình luận | API đã có, màn cũ chưa vẽ | Làm, việc 2 |
| Chốt một bình luận: chọn món, giữ hàng, xin địa chỉ | Spec, CRM cũ | Làm, việc 3 |
| Một bình luận chỉ một đơn; thấy ai đang lên đơn | Spec, CRM cũ | Làm, việc 3 |
| Khách đã có đơn nháp thì gợi ý thêm vào đơn đó | Spec, CRM cũ | Làm, việc 3 |
| Hàng "Vừa chốt" để chọn lại món một lần bấm | Đề xuất mới, chủ shop duyệt 23/12 | Làm, việc 3 |
| Danh sách đã chốt, thiếu địa chỉ; nhắc từng khách, nhắc tất cả | Spec, CRM cũ | Làm, việc 4 |
| Hoàn tất đơn ngay trên danh sách, gợi ý địa chỉ từ tin khách | Spec (trong hộp chat); làm tại chỗ là đề xuất mới, chủ shop duyệt 23/12 | Làm, việc 4 |
| Trả lời công khai, nhắn riêng ngay tại bình luận | Sapo; API đã có ở Hộp chat | Làm, việc 5 |
| Ẩn bình luận | Hộp chat có API; tài liệu Pancake chưa thấy lệnh ẩn | **Khóa** |
| Mẫu xin địa chỉ, nguồn đơn theo khung giờ live | API đã có | Làm, việc 6 |
| Dùng trên điện thoại | Sapo; quy ước CRM | Làm, việc 7 |
| Tự chốt đơn theo cú pháp (mã + size) | Spec xếp giai đoạn sau, Sapo | **Khóa** |
| Báo cáo phiên: số đơn, doanh thu dự kiến, khách bình luận nhiều | Sapo; CRM chưa có API | **Khóa** |
| In bình luận | Sapo; CRM chưa có | **Khóa** |
| Live TikTok | Pancake có kênh TikTok; CRM chưa thử | **Khóa** |
| Gắn nhãn hội thoại | Sapo; thuộc Hộp chat | Không vẽ ở đây, gắn trong Hộp chat |
| Xem video live ngay trong CRM | Không nguồn nào ở trên có | Không đưa vào |

## Lấy bình luận live từ đâu

Chủ shop đã chốt ngày 15/12: mọi kênh chat đi qua Pancake. Kiểm ngày 23/12:

- **Tài liệu Pancake có đủ:** loại hội thoại `LIVESTREAM`, bài viết loại `livestream`, nhắn riêng từ bình luận (`private_replies`, trong 7 ngày kể từ bình luận).
- **CRM chưa nối phần này:** adapter Pancake bỏ qua hội thoại loại `LIVESTREAM`, chưa có nhắn riêng, chưa tự nhận phiên. Phần live đang chạy được chỉ ở đường nối thẳng Facebook, là đường sẽ gỡ.
- **Chưa thử với phiên live thật.** Mới đọc tài liệu.

Nguồn: `https://developer.pancake.biz` (API), `https://www.sapo.vn/cap-nhat-tinh-nang/nghiep-vu-livestream-tren-chat-ommiai` (Sapo).
