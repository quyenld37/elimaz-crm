# Khuyến mãi: bằng chứng phần màn hình (25/12/2026)

Chụp và đi thử trên **màn giả** (`npm run dev:gia`), dữ liệu bịa. Ảnh chụp bằng trình duyệt tự động ở 1512, 768 và 375.
**Chủ shop chốt giao diện 27/12/2026.**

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

## Sau khi nối API (25/12/2026)

- **Máy chủ và PostgreSQL thật**, bằng test `TestCouponFlow_ScreenToOrder` trên CI, thân yêu cầu như màn gửi: tạo đợt 2 mã →
  lên đơn → số lượt tăng → hủy đơn → lượt trả lại → đơn khác dùng lại mã, giao xong → doanh số 200.000đ → không đổi được
  mức giảm, đổi được tên → tắt đợt thì đơn mới không dùng được mã.
- **Bấm trên màn, dữ liệu giả đúng hợp đồng API**, ở 1512: tạo đợt 2 mã; hai đơn dùng mã thì còn 0 lượt; hủy một đơn thì còn 1;
  doanh số 768.000đ khớp đơn đã giao (818.000đ trừ 50.000đ); sửa tên; hai người cùng sửa thì người sau bị chặn; tắt.
  Gắn mã vào đơn và hủy đơn làm bằng lời gọi API, không bấm ở màn Đơn hàng.
- 768, 375: xem danh sách, xem một mã, xem một đợt.

## Nghiệm thu với máy chủ thật (27/12/2026)

Trình duyệt tự bấm trên màn thật, máy chủ và PostgreSQL thật, dữ liệu giả, chạy trên GitHub ở nhánh tạm
`ci/nghiem-thu-coupon-2712` (không gộp): **đạt hết 27 bước**, [lượt chạy 52109965838](https://github.com/quyenld37/elimaz-crm/actions/runs/52109965838), kèm ảnh từng bước.

- **Máy tính 1512, tài khoản chủ (19 bước):** thiếu ô thì báo đỏ; thêm mã lẻ, đợt tự nhập, đợt 100 mã máy sinh; trùng mã; số đếm
  tab; tìm theo mã trong đợt; lên đơn có mã ở form Đơn hàng; mã hết lượt; hủy đơn trả lại lượt; khóa mức giảm khi đã dùng;
  tắt, bật lại, xóa; hai người cùng sửa.
- **Quản lý, Bán hàng, Kho, Kế toán (4 bước):** không vào được Coupon, menu không hiện, máy chủ trả 403. Đúng bảng quyền chép
  từ Nhanh: chỉ Kiểm soát viên và Trưởng nhóm CSKH được tích sẵn (thử ngày 28/12, xem dưới).
- **iPhone (WebKit), Android giả lập (4 bước):** danh sách, chi tiết, thêm mã lẻ, trang không cuộn ngang.

## Nghiệm thu lại trên bản mới nhất (28/12/2026)

Các module khác vừa đổi phần dùng chung nên bấm lại từ đầu, cùng cách với lần trước: **đạt hết 31 bước**, [lượt chạy 52145081841](https://github.com/quyenld37/elimaz-crm/actions/runs/52145081841). Ca thêm so với lần trước:

- **Doanh số:** gửi hãng giả, giao xong, màn ghi 778.000 = tiền hàng 798.000 trừ mã 20.000, không cộng phí ship.
- **Mở lại đơn đã hủy:** đơn dùng lại đúng mã cũ, lượt đã dùng tăng lại.
- **Kiểm soát viên, Trưởng nhóm CSKH:** thấy menu, xem đợt, thêm và tắt được coupon.

Xem trên trang thật `crm.elimaz.com.vn` bằng tài khoản chủ, không lưu gì: danh sách, số đếm tab, tìm theo mã, menu dòng, chi tiết mã,
form thêm và hộp hỏi khi thoát đều đúng.

**Lỗi tìm thấy, đã sửa:** đơn vừa có hàng giảm sẵn vừa có mã thì màn đơn ghi cả hai khoản là của mã (DH0000009 ghi 114.500, mã chỉ
giảm 20.000; tiền thu khách vẫn đúng). Nay tách hai dòng "Chiết khấu" và "Mã giảm giá". Bản dữ liệu giả cũng thôi cộng phí ship vào doanh số.

### Lưu thử trên trang thật (28/12/2026, chủ shop đồng ý)

Bản `cec48dc58`, bấm trên Chrome bằng tài khoản chủ:

- Tạo mã `THU2812` (giảm 20.000, 1 lượt, chỉ ngày 28/12): lưu được, tab Đang khuyến mại tăng 1.
- Lên đơn DH24914141 có mã: hàng 200.000 trừ 20.000 cộng ship 30.000, thu 210.000. Màn Coupon ghi đã dùng 1, còn 0.
- Hủy đơn: lượt ghi "Đã trả lại lượt", đã dùng 0, còn 1; tồn bán được về 22 như trước. Đơn chưa gửi hãng.
- Tắt mã: chuyển sang Chưa kích hoạt. Để lại một đơn đã hủy và một mã đã tắt; khách thử dùng lại KH000020.
- DH0000009 đã hiện hai dòng Chiết khấu và Mã giảm giá.

Bấm lại 31 bước trên `main` `cfdbb4009`, sau khi form đơn và SPX đổi: **đạt hết 31 bước**, [lượt chạy 52203862037](https://github.com/quyenld37/elimaz-crm/actions/runs/52203862037).

## Ảnh

| Ảnh (`-1512`, `-768`, `-375`) | Việc |
|---|---|
| `1-danh-sach`, `1-menu-dong` | 1. Danh sách, menu của một dòng |
| `2-form-them`, `2-sua-ma-da-dung` | 2. Thêm, sửa mã đã có người dùng |
| `3-xem-mot-ma`, `3-dot-1000-ma` | 3. Xem một mã, một đợt 1.000 mã |

## Chưa kiểm gì

- Trang thật chưa có đơn dùng mã nào giao xong, nên doanh số ở đó đang là 0 (số này đã kiểm với máy chủ thật trên GitHub).
- Chưa thử trên điện thoại thật, chỉ giả lập cỡ 375.
