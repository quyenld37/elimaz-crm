# Plan module Tổng quan

Trạng thái: **chủ shop đã duyệt plan 24/12/2026** (bản 1, 23/12/2026). Nội dung của Nhanh: `docs/luong-nhanh/tong-quan-bao-cao.md`. Giao diện: `DESIGN.md`. Quy ước chung: `docs/plan/tong.md`.

**Mục tiêu:** mở CRM là biết hôm nay bán được bao nhiêu và có bao nhiêu đơn đang chờ, bấm một cái là tới đúng tab.

**Phạm vi luồng chính** (chủ shop chốt 20/12): bảng theo kênh bán, biểu đồ doanh thu, đơn mới nhất, số đơn đang chờ. Phần còn lại vẫn hiện, có ổ khóa.

## Tiến độ

Phần A, dữ liệu giả:

- [ ] 1. Bảng Kênh bán
- [ ] 2. Biểu đồ Doanh thu theo thời gian
- [ ] 3. Đơn đang chờ và Đơn mới
- [ ] 4. Tự kiểm → chủ shop chốt giao diện

Phần B:

- [ ] 5. Nối API thật

## Từng mục của Nhanh: làm hay khóa

| Mục của Nhanh | CRM | Ghi chú |
|---|---|---|
| Bảng Kênh bán: Doanh thu, Số đơn, Giá trị trung bình, Lợi nhuận, % so kỳ trước | Làm | Việc 1 |
| Bảng Kênh bán: Số lượng SP trung bình, % doanh thu | Làm | Cột có trên Nhanh; máy chủ thiếu số SP (việc 5) |
| Ads | Khóa | Chưa nối quảng cáo |
| Biểu đồ: đường tổng, đường từng kênh, cột từng kênh, cột so kỳ trước | Làm | Việc 2 |
| Bảng Gian hàng (5 trạng thái theo từng gian hàng) | Khóa | Shop không có gian hàng sàn. Số đơn đang chờ nằm ở việc 3 |
| Đơn mới | Làm | Việc 3 |
| Danh sách thông báo | Khóa | Để sau (20/12) |

Không mục nào bị bỏ.

---

## Việc 1. Bảng Kênh bán

**Mở từ đâu:** menu trái "Tổng quan"; cũng là màn đầu tiên sau khi đăng nhập.

**Hiện gì:**
- Trên cùng: chọn Cửa hàng, chọn kỳ (Hôm nay, 7 ngày, Tháng này).
- Bảng, đúng như Nhanh (xem lại tối 23/12): Kênh bán; Doanh thu (% so kỳ trước, số tiền, tỷ trọng %); Số đơn (% so kỳ trước, số đơn, tỷ trọng %); GTTB (% so kỳ trước, số tiền); Ads (khóa); Lợi nhuận (% so kỳ trước, số tiền); **%DT = Lợi nhuận chia Doanh thu** (đã đối chiếu số trên Nhanh; bản trước ghi "% doanh thu" là chưa đúng nghĩa). Cột SL SP trung bình không thấy ở màn mặc định của Nhanh, để trong nút Cột. Mỗi số kèm mũi tên và % so kỳ trước: tăng xanh lá, giảm đỏ, chưa có kỳ trước thì "—".
- Dòng đầu là Tổng, chữ to nhất màn. Các dòng sau là từng kênh; dòng Đơn hàng mở ra Admin, Facebook, API như Nhanh.
- Lợi nhuận kèm dòng nhỏ "n dòng chưa có giá vốn" nếu có. Không dòng nào có giá vốn thì ghi "Chưa có giá vốn", không ghi 0đ.
- Điện thoại: Tổng là một khối; mỗi kênh một dòng gọn (doanh thu, số đơn), bấm mở thêm.

**Bấm từng bước:** đổi kỳ → bảng và biểu đồ đổi cùng lúc. Bấm một kênh → danh sách đơn lọc sẵn kênh đó và kỳ đó.

**Khóa gì:** cột Ads; tùy chọn ngày bất kỳ thì dùng ở Báo cáo.

**Khi lỗi:** đang tải là khung xám, không hiện 0đ. Một khối lỗi thì các khối khác vẫn hiện, khối lỗi có nút Thử lại. Không có quyền xem doanh thu → ẩn bảng và biểu đồ, chỉ còn việc 3.

**API và cách kiểm:** `getSalesDashboard`, đã có kỳ trước và "so cùng giờ" khi xem Hôm nay. Thiếu: việc 5. Kiểm: 0 đơn, 1 kênh, 3 kênh, số hàng tỷ, giảm so kỳ trước, thiếu giá vốn.

## Việc 2. Biểu đồ Doanh thu theo thời gian

**Mở từ đâu:** ngay dưới bảng Kênh bán.

**Hiện gì:** 4 cách xem như Nhanh: đường tổng, đường từng kênh, cột từng kênh, cột so kỳ trước. Mặc định 14 ngày. Có chú thích màu, bấm vào một ngày hiện số của ngày đó. Cột hôm nay màu chính, theo `DESIGN.md`.

**Bấm từng bước:** đổi cách xem → biểu đồ đổi; bấm một ngày → hiện số, có link xem đơn ngày đó.

**Khóa gì:** không có.

**Khi lỗi:** ngày không có đơn vẽ bằng 0, không bỏ trống. Lỗi mạng → một câu và nút Thử lại.

**API và cách kiểm:** `getSalesDashboard` có số theo ngày của cả shop; theo từng kênh thì thiếu (việc 5). Kiểm: 1 ngày, 14 ngày, một ngày cao gấp 10 lần, 375px vẫn đọc được.

## Việc 3. Đơn đang chờ và Đơn mới

**Mở từ đâu:** cột phải trên máy tính; trên điện thoại nằm trên cùng, vì đây là việc cần làm ngay.

**Hiện gì:**
- **Đơn đang chờ,** ba ô có số: Xác nhận, In & đóng gói, Cần xử lý. Số lấy đúng bằng số trên tab màn Đơn hàng.
- **Đơn mới:** 10 đơn mới nhất: khách, giờ, tiền, trạng thái.
- **Danh sách thông báo:** khóa.

**Bấm từng bước:** bấm ô → màn Đơn hàng đúng tab đó. Bấm đơn → mở chi tiết đơn ngay trên Tổng quan.

**Khóa gì:** thông báo. **Khi lỗi:** như việc 1.

**API và cách kiểm:** `countOrders`, `listOrders`: đủ. Kiểm: 0 đơn chờ, 999 đơn chờ, tên khách dài.

## Việc 4. Tự kiểm

Dữ liệu giả, ở 1512, 768 và 375: đổi 3 kỳ, 4 kiểu biểu đồ, bấm từng ô chờ và từng đơn mới, thử tài khoản không có quyền xem doanh thu.

## Việc 5. Nối API thật

- **Theo từng kênh, thêm:** lợi nhuận, số sản phẩm, số kỳ trước, số theo từng ngày. Hiện máy chủ chỉ có số đơn và tiền hàng theo kênh.
- **"Doanh thu" ở đây là gì:** máy chủ có hai số là đơn đã lên chưa hủy và đơn đã giao xong (xem Chưa rõ).
- Lợi nhuận = tiền hàng sau giảm trừ **giá vốn hiện tại**, chưa trừ phí ship và chi phí khác. Sửa giá vốn thì số cũ đổi theo.
- Vùng tiền: viết test trước, agent `reviewer` ĐẠT rồi mới commit.

## Chưa rõ

| Điều chưa rõ | Tạm làm |
|---|---|
| Doanh thu ở Tổng quan của Nhanh tính trên đơn vừa lên hay đơn thành công | Tính trên đơn đã lên, chưa hủy; ghi rõ dưới tiêu đề. So lại với số trên Nhanh lúc nối API |
| Yêu cầu 16/12 (việc cần làm, mục tiêu ngày, so theo giờ, khách sinh nhật) có giữ không, vì bản 20/12 chỉ còn các khối của Nhanh | **Chủ shop 23/12:** không giữ. Làm mới giống Nhanh, thể hiện được các con số và linh hoạt hơn Nhanh. "Linh hoạt hơn" gồm những gì thì ghi vào plan này cho chủ shop xem trước khi dựng |
