# Phân quyền Việc 1: bảng nút màn Khách hàng

Thiếu quyền thì ẩn hẳn; dòng khóa (chức năng chưa làm) giữ. Khóa đặt tên ở `console/src/shared/khung/perms.ts`
(`PERM`). Cột "Nhanh" là tên ô trong `phan-quyen-bang-khop.md` phần Khách hàng.

| Nút, chỗ | Khóa cần | Nhanh | Thiếu thì |
|---|---|---|---|
| Mục Khách hàng, `/khach` | `customer.read` | Danh sách khách hàng | ẩn cả mục, đường dẫn hiện NoAccess |
| Thêm khách hàng, `?sua=moi` | `customer.create` | Thêm khách hàng | ẩn nút Thêm mới, không mở form |
| Mở hồ sơ (tên, dòng, `?khach=`, `/khach/:id`) | `customer.detail` | Chi tiết khách hàng | tên là chữ; `/khach/:id` hiện NoAccess |
| Số lần mua (mở lịch sử) | `customer.detail` + `order.read` | Chi tiết khách hàng | số là chữ |
| Sửa (dòng, hồ sơ, `?sua=`) | `customer.write` + `customer.detail` | Sửa thông tin khách hàng | ẩn |
| Ghi chú, các dòng khóa trong Thao tác | `customer.write` | Sửa thông tin khách hàng | ẩn |
| Gộp khách (dòng khóa) | `customer.merge` | không có ô | ẩn |
| Xóa (dòng, hồ sơ) | `customer.delete` + `customer.detail` | Xóa khách hàng | ẩn (hộp xóa phải đọc hồ sơ) |
| Tab Đã xóa, Khôi phục | `customer.delete` | Xóa khách hàng | ẩn tab, không gọi API |
| "Mở khách đó" khi SĐT trùng | `customer.detail` | Chi tiết khách hàng | chỉ báo trùng, không nêu tên |
| Tạo đơn cho khách | `order.create` | (Đơn hàng) | ẩn |
| Lọc đơn của khách, tab Lịch sử mua | `order.read` | (Đơn hàng) | ẩn |
| Hồ sơ khách đọc từ màn Đơn (form đơn, đóng gói, gửi hãng, lọc) | `customer.detail` | Chi tiết khách hàng | không gọi, không có thanh chỉ số khách |

## SĐT bị che (không có `customer.phone.read`)

- Số hiện dạng `******1234`: không có đường gọi (`tel:`), không có mục Gọi điện.
- Form sửa địa chỉ để trống ô SĐT, chữ mờ "Để trống là giữ số đang che". Không gõ lại thì thân sửa không có `phone`
  (kiểu tạm ở `console/src/screens/khach/pendingApi.ts`, chờ PQ-6).
- Địa chỉ mới không điền sẵn số che. Số có dấu `*` không qua được kiểm tra nên không gửi đi.
