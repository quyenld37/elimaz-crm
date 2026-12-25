# Cài đặt: bằng chứng phần màn hình (25/12/2026)

Bấm thử và chụp trên **màn giả**, khách và SĐT bịa. Ảnh có ba bề rộng: `-1512` (máy tính), `-768` (máy tính bảng),
`-375` (điện thoại). **Chủ shop đã chốt 25/12/2026**, kèm
thêm cảnh báo khi phiếu không in đủ món. Mục Nhân viên không nằm ở đây (`phan-quyen.md`).

## Kết quả kiểm

- `npx tsc --noEmit -p .`: không lỗi.
- `npx eslint` các tệp nhánh này đổi: không lỗi.
- `npx vitest run`: 1096 ca qua, 0 hỏng (119 tệp).
- Bấm thử tự động ở 1512, 768, 375: lượt cuối 0 hỏng.

## Ảnh

| Ảnh | Xem gì |
|---|---|
| `1-trang-cai-dat` | Các mục chia nhóm, mục chưa làm có ổ khóa |
| `3-don-hang-va-van-chuyen` | Tài khoản SPX, bảng phí ship. Kho phụ có hai tài khoản, một đang tạm dừng |
| `3-bang-phi-375` | Bảng phí ship trên điện thoại |
| `3-them-spx` | Form thêm tài khoản SPX, khóa hiện dấu chấm |
| `3-spx-sai-khoa` | SPX không nhận khóa |
| `3-them-muc-phi` | Form mức phí: miễn phí đơn từ 500.000đ |
| `4-cai-dat-chung` | Thông tin shop, địa chỉ lấy hàng |
| `4-thieu-xa` | Chưa chọn xã, phường: báo đỏ dưới ô |
| `5-mau-in` | Sửa mẫu A5, thêm "ĐỔI TRẢ 7 NGÀY" |
| `5-lich-su` | Lịch sử mẫu in |
| `6-nguon-don` | Danh sách nguồn đơn |
| `7-them-nguon-giua-don` | Thêm nguồn khi đang lên đơn |
| `7-don-du-500000` | Đơn đúng 500.000đ: phí ship 0đ |
| `7-in-mau-moi` | Phiếu in ra đúng mẫu vừa sửa |
| `8-in-20-mon` | Bản in đơn 20 món: A4, A5 (2 trang), 4 phiếu 1 trang, K80, phiếu trả (2 trang) |
| `8-in-nhan` | In nhãn: 1 món, 20 món, tên dài |
| `9-canh-bao-mot-don`, `9-canh-bao-nhieu-don` | Hộp In báo vàng khi khổ đang chọn không in đủ món (chỉ có 1512, 375) |
| `9-canh-bao-dong-goi` | Tab In & đóng gói: nêu tên các khổ in thiếu (chỉ có 1512, 375) |
| `8-in-ten-dai` | Tên khách, địa chỉ, tên hàng dài ở 5 khổ còn lại |

## Đã đi thử

1. Trọn luồng: SPX sai khóa → đúng khóa → địa chỉ lấy hàng → miễn phí ship từ 500.000đ → thêm nguồn → sửa mẫu A5 → lên
   đơn → in ra mẫu mới. Đơn 499.999đ thu phí 30.000đ, đơn 500.000đ miễn phí.
2. Phí ship: chọn khách cũ thì địa chỉ điền sẵn và phí tính lại; đã gõ tay thì giữ số đã gõ; sửa đơn cũ thì phí không tự đổi.
3. Khóa SPX: lưu xong không còn trên màn, trên đường dẫn hay trong bộ nhớ trình duyệt.
4. Sáu mẫu in: thêm vài chữ rồi lưu, phần còn lại y nguyên mẫu gốc. Mẫu có mã độc: bản xem trước không chạy mã.
5. Thêm nguồn khi đang lên đơn: các ô giữ nguyên, tự chọn nguồn mới. Ẩn nguồn: đơn cũ vẫn hiện, đơn mới không chọn được.
6. Bấm đúp Lưu, bấm Enter hai lần: chỉ lưu một lần. Tab không ra khỏi hộp, Esc đóng hộp.
7. Đang tải, lỗi, chưa có dữ liệu ở từng màn; mất mạng lúc lưu thì chữ còn, bấm lại không bị trùng.
8. Quyền (chỉ ở 1512): chủ, quản lý, bán hàng, thủ kho, sáu trường hợp quyền lẻ và người không có quyền nào; vào thẳng
   bằng đường dẫn cũng bị chặn đúng.

9. Cảnh báo in thiếu món: đơn 1 món, 20 món, tên dài, ba đơn lẫn lộn, bảy đơn; đủ 5 khổ phiếu gửi, ở 1512 và 375. Có
   báo vẫn in được. Đo 50 đơn, mỗi đơn 20 món, cả 5 khổ: 0,2 giây. Phiếu trả hàng không bị cắt, dài thì sang tờ hai.

## Đã sửa khi đi thử

| Sửa | Trước đó |
|---|---|
| Enter lưu được ở hộp Thêm SPX, Đổi khóa, Mức phí | Bấm Enter không có gì xảy ra |
| Ô bắt buộc có dấu * | Thiếu dấu ở SPX, mức phí, Cài đặt chung |
| Người chỉ có quyền cài đặt vận chuyển vào được màn Đơn hàng và vận chuyển | Bị báo không có quyền |
| Người khác vừa sửa: câu báo nói đúng chuyện vừa xảy ra | Bảo tải lại trang dù màn đã tự tải bản mới |
| Rời Mẫu in, Cài đặt chung khi chưa lưu: hỏi lại | Mất chữ, không hỏi |
| Phiếu không in đủ món: báo vàng trước nút In, gợi ý khổ in đủ | Thiếu dòng hàng mà không báo |
| Shop chưa có SĐT: phiếu ghi "ELIMAZ" | Thừa dấu gạch: "ELIMAZ -" |
| In nhãn, tên hàng dài: chữ nằm trong ô | Chữ đè lên dòng Khối lượng |
| Bảng Nguồn đơn ở máy tính bảng hiện đủ Trạng thái | Chữ bị cắt |
| Mẫu in lúc đang tải vẫn hiện tên màn | Mất tên màn |

## Để lại

- Máy tính bảng: bảng phí ship phải kéo ngang mới thấy cột Phí.

## Chưa kiểm gì

- SPX thật, máy chủ thật: mọi thứ ở trên là dữ liệu giả.
- In ra giấy thật, quét mã vạch và mã QR bằng máy quét. Mới xem tệp PDF.
- So bản in với phiếu in thật từ Nhanh. Mới so với mẫu gốc đang có trong CRM.
- Phiếu trả hàng 1 món, 20 món, tên dài: dựng từ dữ liệu mẫu, chưa in từ một phiếu trả có 20 món trên màn.
- Điện thoại thật, Safari. Mới thử bằng Chrome thu nhỏ.
- Quyền Mẫu in riêng: máy chủ vừa có, màn còn tạm theo quyền cài đặt đơn, đổi khi nối máy chủ thật.
