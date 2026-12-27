# Ô địa chỉ: 2 cấp và địa chỉ cũ

Nguồn: tài liệu công khai của Nhanh, trang "Thêm đơn hàng" (pos.manual.nhanh.vn, xem 27/12/2026). Chưa xem màn thật
của Nhanh vì cần đăng nhập.

## Nhanh có gì

- Một ô "Tỉnh/Thành phố, Phường/Xã", bấm vào có công tắc **Địa chỉ 2 cấp**. Bật: chọn tỉnh, rồi phường, xã. Tắt: chọn
  tỉnh, quận/huyện, phường/xã như trước sáp nhập.
- Nhanh ghi các hãng chưa nhận địa chỉ 2 cấp: Shopee Express, Vietnam Post, EMS, SuperShip.

## CRM làm gì (chờ chủ shop duyệt)

| Mục | Cách làm |
|---|---|
| Công tắc "Địa chỉ 2 cấp" | Làm, tên như Nhanh, mặc định bật |
| Bật | Hai ô tỉnh, xã như đang có |
| Tắt | Ba ô tỉnh cũ, quận/huyện, xã cũ; tự đổi sang địa chỉ mới và hiện ngay bên dưới |
| Xã cũ tách ra nhiều xã mới | Hiện các xã mới để nhân viên chọn, không tự đoán. 441 trên 10.033 xã cũ thuộc loại này |
| Chọn dở | Không cho lưu, báo ô còn thiếu |
| Nơi dùng | Form thêm khách, sổ địa chỉ của khách, form đơn |
| Kho lấy hàng, bảng phí ship | Giữ địa chỉ 2 cấp, không có công tắc |

## Còn lại (bước 3)

- Danh mục cũ và bảng đối chiếu ở máy chủ, thay `console/src/shared/oldAreasSample.ts` (dữ liệu mẫu).
- Lưu cả hai địa chỉ; danh sách, chi tiết và phiếu in hiện địa chỉ khách đọc.
- Kiểm với API SPX: code đang gửi địa chỉ 2 cấp, còn Nhanh ghi SPX chưa nhận.
