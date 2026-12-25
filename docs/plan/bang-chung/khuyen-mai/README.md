# Khuyến mãi: bằng chứng phần màn hình (25/12/2026)

Chụp và đi thử trên **màn giả** (`npm run dev:gia`), dữ liệu bịa. Ảnh chụp bằng trình duyệt tự động ở 1512, 768 và 375.
**Chủ shop chưa chốt.**

## Kết quả kiểm

- `npx tsc --noEmit -p .`: không lỗi. `npx eslint` trên các tệp đã đổi: không lỗi.
- `npx vitest run` trên các thư mục bị ảnh hưởng (coupon, menu, dữ liệu giả, khung chung, đơn, ba màn khuyến mãi khóa):
  251 ca qua, 0 hỏng.

## Đã đi thử

| Việc | Kết quả |
|---|---|
| Lên đơn 409.000đ với mã 10% tối đa 50.000đ | Giảm 40.900đ, số lượt tăng 1 |
| Hủy đơn đó | Lượt trả lại, bảng ghi "Đã trả lại lượt" |
| Gõ 3 mã một lúc; tạo đợt 1.000 mã | Ra một chương trình 3 mã, 1.000 mã |
| Trùng mã | Đỏ dưới ô, ghi rõ mã nào đã có |
| Bấm Lưu hai lần liền | Chỉ tạo một chương trình |
| Mất mạng khi lưu | Báo lỗi, chữ đã gõ còn nguyên, bấm Lưu lại được |
| Sửa mã đã có người dùng | Chỉ mở tên, ngày kết thúc, trạng thái, số lần sử dụng |
| Hai người cùng sửa một mã | Người lưu sau bị chặn, có nút tải bản mới |
| Tắt, bật lại, xóa | Đúng tab, đúng số đếm |
| Chỉ có quyền xem | Không thấy Thêm mới, Sửa, menu dòng; không có quyền xem đơn thì không thấy mã đơn |
| Không có quyền xem khuyến mãi | Ẩn cả mục Khuyến mãi trên menu |

## Ảnh

| Ảnh (`-1512`, `-768`, `-375`) | Việc |
|---|---|
| `1-danh-sach`, `1-menu-dong` | 1. Danh sách, menu của một dòng |
| `2-form-them`, `2-sua-ma-da-dung` | 2. Thêm, sửa mã đã có người dùng |
| `3-xem-mot-ma`, `3-dot-1000-ma` | 3. Xem một mã, một đợt 1.000 mã |

## Chưa kiểm gì

- Chưa nối máy chủ thật: danh sách gộp, số đếm, sửa, tắt, xóa cả đợt mã, trạng thái từng mã còn chờ KM-1 đến KM-3.
- Chưa thử trên điện thoại thật, chỉ giả lập cỡ 375.
- "Doanh số mang về" mới xem ở mức 0đ, chưa đi thử tới đơn giao thành công.
