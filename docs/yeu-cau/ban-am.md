# Bán âm: đơn nhân viên lên được vượt tồn

Yêu cầu của PR 10 trong `docs/plan/ky-thuat/don-hang-may-chu.md`. Giống Nhanh: hết hàng vẫn lên đơn được, tồn hiện số âm
cho tới khi nhập hàng hoặc kiểm kho.

## Luật

- Được vượt tồn: đơn nhân viên lên (form đơn, hộp chat, khách hàng), lúc tạo và lúc sửa.
- Vẫn chặn khi hết: website (kể cả nhân viên sửa đơn website), chốt live, flash sale, phiếu kho tay (xuất, chuyển
  hỏng, điều chỉnh giảm).
- Cho hay không ghi ở từng dòng giữ hàng lúc giữ. Hãng lấy, giao xong, giao một phần, đổi số lượng dùng đúng cờ đó.
- Chỉ tồn (`on_hand`) và "Có thể bán" được âm. Đang giữ, đang giao, hỏng luôn từ 0 trở lên.
- Hàng hoàn của hãng về bị hỏng hay thiếu luôn ghi được, kể cả khi mã đang âm: món đó vừa về từ chính đơn này.

## Các ca

Có thể bán = tồn − hỏng − giữ − đang giao.

| Ca | Tồn, giữ, đang giao trước | Việc | Sau | Có thể bán |
|---|---|---|---|---|
| 1 | 0, 0, 0 | Lên đơn 1 | 0, 1, 0 | −1 |
| 2 | 0, 1, 0 | Hãng lấy | 0, 0, 1 | −1 |
| 3 | 0, 0, 1 | Giao xong | −1, 0, 0 | −1 |
| 4 | −1, 0, 0 | Nhập 5 | 4, 0, 0 | 4 |
| 5 | 1, 0, 0 | Hai nhân viên cùng lên đơn 1 | 1, 2, 0 | −1, cả hai được |
| 6 | 1, 0, 0 | Nhân viên và website cùng lúc | website được khi còn ≥ 1, không thì `out_of_stock` | tùy thứ tự |
| 7 | −1, 0, 0 | Kiểm kho đếm được 3 | 3, 0, 0; bù trừ +4 | 3 |
| 8 | 0, 1, 0 | Hủy đơn | 0, 0, 0 | 0 |
| 9 | −1, 0, 0 | Khách trả 1 món tốt | 0, 0, 0 | 0 |

## Hệ quả cần biết

- Đơn website đã giữ món cuối, nhưng nhân viên bán âm và gửi hàng trước: tới lượt đơn website, hãng lấy hàng thì hệ
  thống báo thiếu hàng (`stock_short`) như khi kiểm kho thiếu. Nhân viên nhập hàng hoặc kiểm kho rồi làm tiếp.
- Đơn website hãng đã lấy hàng rồi thì luôn giao xong được, kể cả khi đơn bán âm giao trước làm hết tồn; tồn xuống âm.
- Đơn nhân viên giữ hàng trước migration 0819 không có cờ: tăng số lượng hay lấy hàng khi thiếu vẫn bị chặn như cũ.
- Đơn nhập từ tệp dự phòng (Excel) kênh thủ công, Facebook cũng là đơn nhân viên lên, được vượt tồn.
- `crm verify-flash` báo số dư âm khi nhân viên bán âm đúng món đang flash sale; xem đơn của món đó trước khi kết luận.
- Báo cáo tồn: "Giá trị tồn" của mã có thể bán ≤ 0 để trống, như Nhanh (đã chốt ở báo cáo tồn), không hiện số tiền âm.
- Bản chụp tồn hằng ngày giữ đúng số âm.
- Giá vốn khi nhập hàng lúc tồn ≤ 0: lấy giá của phiếu nhập (đã có từ KHO-2).
