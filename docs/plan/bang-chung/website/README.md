# Website: bằng chứng phần màn hình (27/12/2026)

Bấm thử và chụp trên **màn giả**, dữ liệu bịa. Ảnh có ba bề rộng: `-1512`, `-768`, `-375`. **Chủ shop chưa chốt.**

## Kết quả kiểm

- `npx tsc --noEmit -p .`, `npx eslint src/screens/website src/shared qa`: không lỗi.
- `npx vitest run`: 1565 ca qua, 0 hỏng (177 tệp).
- Trình duyệt tự bấm 12 bước ở mỗi bề rộng: đạt hết, không có lỗi trong console.

## Sau khi nối API (28/12/2026)

- Mọi lời gọi gửi mã website đang mở (`siteParam.test.tsx`); máy chủ từ chối ô nào thì báo đỏ dưới ô đó (`SettingsBlock.test.tsx`).
- `npx vitest run src/screens/website qa`: 149 ca qua. tsc, eslint: không lỗi.
- Tự bấm lại 12 bước × 3 bề rộng: đạt hết. Chrome của chủ shop (1512): mở 6 mục, lưu cài đặt, tạm dừng nhận đơn, tạo khóa; không có lỗi trong console.

## Trang thật crm.elimaz.com.vn (28/12/2026, bản `e9a151fab`)

- Chrome của chủ shop (1512), chỉ xem, không lưu: danh sách website và cả 6 mục mở được, API đều trả 200, không có lỗi
  trong console. Gõ rồi chuyển mục thì bị hỏi "Bỏ các thay đổi chưa lưu?".
- Banner, Bộ phối, Cài đặt đang trống. Hãng giao, Nhận đơn, Khóa kết nối có dữ liệu.
- Khóa của website thử vẫn gọi được API sau khi đổi bản.
- Lỗi thấy: Khóa kết nối thiếu 3 quyền của máy chủ (`web.catalog.preview`, `web.affiliate.track`, `web.affiliate.portal`).
  Đã sửa, có `serviceKeyRules.test.ts` đối chiếu với danh sách của máy chủ; chờ lượt deploy sau.

## Thử lưu trên trang thật (28/12/2026, 12:43 đến 12:46, bản `e9a151fab`)

- Banner: thêm một banner "THỬ nghiệm thu" đang tắt, lưu, tải lại còn đúng; xóa, lưu, danh sách về trống.
- Bộ phối: chọn một sản phẩm thật, chọn ảnh, đặt chấm, lưu, tải lại còn đúng; xóa, lưu, thư viện về trống.
- Cài đặt: link Facebook thiếu https:// thì báo đỏ và khóa nút Lưu; lưu ô Giờ hỗ trợ, tải lại còn đúng; trả về trống.
- Màn CTV (danh sách, sổ hoa hồng, kỳ chi, cài đặt): mở đúng, chỉ xem, API trả 200.

## Đã đi thử (cả 1512, 768, 375)

1. Banner: thêm ảnh, xem trước, đổi thứ tự, lưu, mở lại còn đúng. Đặt giờ kết thúc đã qua thì banner tự ẩn, ghi "Đã hết thời gian hiện".
2. Bộ phối: 3 món, đặt 3 chấm đúng chỗ bấm, chọn màu, danh mục. Trang chủ đủ 6 bộ thì không bật thêm được; bỏ một bộ thì bật được. Xóa bộ.
   Hai người sửa cùng một bộ: hiện hai bản để chọn.
3. Tạm dừng nhận đơn: thẻ website ở danh sách đổi theo, mở lại thì về như cũ.
4. Đổi hotline khi người khác vừa sửa: không mất chữ của ai, ô cả hai cùng sửa có dòng nhắc.
5. Hãng giao: chọn hãng ưu tiên, phí dự phòng 0đ, ẩn hãng đang ưu tiên.
6. Khóa kết nối: tạo, sao chép, đóng, thu hồi. Đóng xong khóa không còn trên trang, đường link hay bộ nhớ trình duyệt.
7. Rời trang khi chưa lưu thì bị hỏi, chữ còn nguyên. Máy chủ lỗi thì có nút thử lại.
8. Thiếu từng quyền: không xem được thì không mở được mục; chỉ được xem thì không có nút sửa.
9. Năm đường dẫn cũ mở đúng mục mới.
10. Tên website dài, chữ dài: trang không cuộn ngang.

## Đã sửa khi đi thử

- Bộ phối ở 768: nút xóa tràn khỏi thẻ. Nay một cột cho tới 1024.
- Vừa mở form thêm bộ phối đã báo đỏ. Nay điền rồi mới báo.

## Ảnh

| Ảnh | Xem gì |
|---|---|
| `0-danh-sach` | Danh sách website, thẻ đang tạm dừng nhận đơn |
| `1-banner-danh-sach`, `1-banner-soan`, `1-khung-gio`, `1-banner-het-gio` | Banner: danh sách, soạn ảnh, chọn giờ, hết giờ |
| `2-bo-phoi`, `2-bo-phoi-soan`, `2-hai-nguoi-cung-sua` | Bộ phối: danh sách, đặt chấm, hai người cùng sửa |
| `4-hang-giao` | Hãng khách được chọn, hãng ưu tiên, phí dự phòng |
| `5-nhan-don`, `5-tam-dung` | Nhận đơn từ website, hộp hỏi lý do |
| `6-cai-dat`, `6-hai-nguoi-cung-sua` | Cài đặt website |
| `7-khoa`, `7-khoa-vua-tao` | Danh sách khóa, khóa hiện một lần |

## Chưa kiểm gì

- **Trang thật:** chưa tạm dừng nhận đơn, tạo hay thu hồi khóa; chưa nhập dữ liệu website cũ; chưa xem ở cỡ điện thoại.
- Điện thoại thật và Safari.
- Bản xem trước banner so với website đang chạy.
- Ảnh riêng cho điện thoại, tìm sản phẩm ghim ở banner, khung giờ của bộ phối.
