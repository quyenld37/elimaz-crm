# Ô địa chỉ: 2 cấp và địa chỉ cũ

Nguồn: tài liệu công khai của Nhanh, trang "Thêm đơn hàng" (pos.manual.nhanh.vn, xem 27/12/2026). Chưa xem màn thật
của Nhanh vì cần đăng nhập.

## Nhanh có gì

- Một ô "Tỉnh/Thành phố, Phường/Xã", bấm vào có công tắc **Địa chỉ 2 cấp**. Bật: chọn tỉnh, rồi phường, xã. Tắt: chọn
  tỉnh, quận/huyện, phường/xã như trước sáp nhập.
- Nhanh ghi các hãng chưa nhận địa chỉ 2 cấp: Shopee Express, Vietnam Post, EMS, SuperShip.

## CRM làm gì (chủ shop chốt 27/12/2026)

| Mục | Cách làm |
|---|---|
| Công tắc "Địa chỉ 2 cấp" | Làm, tên như Nhanh, mặc định bật |
| Bật | Hai ô tỉnh, xã như đang có |
| Tắt | Ba ô tỉnh cũ, quận/huyện, xã cũ; tự đổi sang địa chỉ mới và hiện ngay bên dưới |
| Xã cũ tách ra nhiều xã mới | Hiện các xã mới để nhân viên chọn, không tự đoán. 440 trên 10.040 xã cũ thuộc loại này |
| Chọn dở | Không cho lưu, báo ô còn thiếu |
| Nơi dùng | Form thêm khách, sổ địa chỉ của khách, form đơn |
| Kho lấy hàng, bảng phí ship | Giữ địa chỉ 2 cấp, không có công tắc |

## Lưu và hiện

- Lưu cả hai: tỉnh, xã mới (`provinceCode`, `wardCode`) và mã xã cũ (`oldWardCode`). Máy chủ từ chối khi xã cũ không nhập
  vào xã mới đã chọn. Nhập lại theo địa chỉ 2 cấp thì bỏ địa chỉ cũ.
- Danh sách khách, đơn, nhật ký xóa, hành trình và phiếu in: hiện địa chỉ khách đọc. Hồ sơ khách, sổ địa chỉ và chi tiết
  đơn: thêm dòng "Địa chỉ mới".
- Gửi hãng, tính phí ship, báo cáo: luôn dùng địa chỉ mới. SPX nhận địa chỉ 2 cấp, đã gọi API thật
  (`docs/carriers/spx.md`); tài liệu Nhanh ghi ngược lại là bản cũ.
- Danh mục cũ, bảng đối chiếu và cách cập nhật: `docs/RUNBOOK.md`, mục "Cập nhật danh mục tỉnh, xã khi địa giới đổi".
