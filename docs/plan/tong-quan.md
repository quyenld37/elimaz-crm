# Plan module Tổng quan

Trạng thái: **chủ shop đã duyệt plan 24/12/2026** (bản 1, 23/12/2026). Nội dung của Nhanh: `docs/luong-nhanh/tong-quan-bao-cao.md`. Giao diện: `DESIGN.md`. Quy ước chung: `docs/plan/tong.md`.

**Mục tiêu:** mở CRM là biết hôm nay bán được bao nhiêu và có bao nhiêu đơn đang chờ, bấm một cái là tới đúng tab.

**Phạm vi luồng chính** (chủ shop chốt 20/12): bảng theo kênh bán, biểu đồ doanh thu, đơn mới nhất, số đơn đang chờ. Phần còn lại vẫn hiện, có ổ khóa.

**Rà lại sáng 24/12, sau khi chủ shop duyệt.** Mở lại màn Tổng quan của Nhanh và cuộn hết trang (lần xem tối 23/12 mới thấy nửa trên). Màn có 8 khối: Tổng quan (bảng Kênh bán), Doanh thu theo thời gian, Đơn hàng, Số dư, Sản phẩm bán chạy, Tồn kho, Đơn mới, Danh sách thông báo. Plan thiếu ba khối và ghi sai hai chỗ; đã sửa ở dưới theo lời chủ shop 23/12 "làm mới lại giống Nhanh, thể hiện được các con số": Sản phẩm bán chạy và Tồn kho làm, Số dư khóa (đều 0, là ví của Zalo và sàn), khối Đơn hàng làm vì dòng "Ngoại sàn" có số thật. Chủ shop muốn khóa khối nào thì nói lại.

## Tiến độ

Phần A, dữ liệu giả:

- [ ] 1. Bảng Kênh bán
- [ ] 2. Biểu đồ Doanh thu theo thời gian
- [ ] 3. Khối Đơn hàng, Đơn mới, Sản phẩm bán chạy, Tồn kho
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
| Khối Đơn hàng: bảng theo gian hàng, 5 cột trạng thái | Làm dòng "Ngoại sàn"; dòng gian hàng sàn khóa | Việc 3. Sáng 24/12 dòng Ngoại sàn có số thật (76, 127, 10 đơn) |
| Khối Số dư: Zalo OA, Ví doanh thu, Ví Ads, bảng theo gian hàng | Khóa | Đều 0, "Chưa có dữ liệu" |
| Khối Sản phẩm bán chạy | Làm | Việc 3 |
| Khối Tồn kho: ba số | Làm | Việc 3 |
| Đơn mới | Làm | Việc 3 |
| Danh sách thông báo | Khóa | Để sau (20/12) |

Không mục nào bị bỏ.

---

## Việc 1. Bảng Kênh bán

**Mở từ đâu:** menu trái "Tổng quan"; cũng là màn đầu tiên sau khi đăng nhập.

**Hiện gì:**
- Trên cùng: chọn Cửa hàng, chọn kỳ. Kỳ có 9 lựa chọn như Nhanh (xem sáng 24/12): Hôm qua, Hôm nay, 7 ngày; Tuần trước, Tuần này, 14 ngày; Tháng trước, Tháng này, 30 ngày. Mặc định Hôm nay.
- Bảng, đúng như Nhanh (xem lại tối 23/12): Kênh bán; Doanh thu (% so kỳ trước, số tiền, tỷ trọng %); Số đơn (% so kỳ trước, số đơn, tỷ trọng %); GTTB (% so kỳ trước, số tiền); Ads (khóa); Lợi nhuận (% so kỳ trước, số tiền); **%DT = Lợi nhuận chia Doanh thu** (đã đối chiếu số trên Nhanh; bản trước ghi "% doanh thu" là chưa đúng nghĩa). Cột SL SP trung bình không thấy ở màn mặc định của Nhanh, để trong nút Cột. Mỗi số kèm mũi tên và % so kỳ trước: tăng xanh lá, giảm đỏ, chưa có kỳ trước thì "—".
- Dòng đầu là Tổng, chữ to nhất màn. Các dòng sau là từng kênh; dòng Đơn hàng mở ra Admin, Facebook, API như Nhanh.
- Lợi nhuận kèm dòng nhỏ "n dòng chưa có giá vốn" nếu có. Không dòng nào có giá vốn thì ghi "Chưa có giá vốn", không ghi 0đ.
- Điện thoại: Tổng là một khối; mỗi kênh một dòng gọn (doanh thu, số đơn), bấm mở thêm.

**Bấm từng bước:** đổi kỳ → bảng đổi. Mỗi khối có ô chọn kỳ riêng như Nhanh (bảng mặc định Hôm nay, biểu đồ 14 ngày, khối Đơn hàng 2 ngày, Sản phẩm bán chạy 7 ngày). Bấm một kênh → danh sách đơn lọc sẵn kênh đó và kỳ đó.

**Khóa gì:** cột Ads; tùy chọn ngày bất kỳ thì dùng ở Báo cáo.

**Khi lỗi:** đang tải là khung xám, không hiện 0đ. Một khối lỗi thì các khối khác vẫn hiện, khối lỗi có nút Thử lại. Không có quyền xem doanh thu → ẩn bảng và biểu đồ, chỉ còn việc 3.

**API và cách kiểm:** `getSalesDashboard`, đã có kỳ trước và "so cùng giờ" khi xem Hôm nay. Thiếu: việc 5. Kiểm: 0 đơn, 1 kênh, 3 kênh, số hàng tỷ, giảm so kỳ trước, thiếu giá vốn.

## Việc 2. Biểu đồ Doanh thu theo thời gian

**Mở từ đâu:** ngay dưới bảng Kênh bán.

**Hiện gì:** 4 cách xem như Nhanh, chọn ở nút bánh răng: Biểu đồ đường: Tổng doanh thu; Biểu đồ đường: Từng kênh bán; Biểu đồ cột: Từng kênh bán (mặc định); Biểu đồ cột: Từng kênh bán, so sánh kỳ trước. Mặc định 14 ngày; các lựa chọn khác của ô số ngày chưa mở được, xem trước khi dựng. Có chú thích màu, bấm vào một ngày hiện số của ngày đó. Cột hôm nay màu chính, theo `DESIGN.md`.

**Bấm từng bước:** đổi cách xem → biểu đồ đổi; bấm một ngày → hiện số, có link xem đơn ngày đó.

**Khóa gì:** không có.

**Khi lỗi:** ngày không có đơn vẽ bằng 0, không bỏ trống. Lỗi mạng → một câu và nút Thử lại.

**API và cách kiểm:** `getSalesDashboard` có số theo ngày của cả shop; theo từng kênh thì thiếu (việc 5). Kiểm: 1 ngày, 14 ngày, một ngày cao gấp 10 lần, 375px vẫn đọc được.

## Việc 3. Khối Đơn hàng, Đơn mới, Sản phẩm bán chạy, Tồn kho

**Mở từ đâu:** cột phải trên máy tính; trên điện thoại nằm trên cùng, vì đây là việc cần làm ngay.

**Hiện gì:**
- **Khối Đơn hàng,** như Nhanh: ô chọn kỳ (Hôm nay, Hôm qua, 2 ngày mặc định, 3 ngày, 5 ngày, 7 ngày; các lựa chọn dài hơn chưa cuộn xem) và 5 số: Đơn mới / Chờ xử lý, Đang đóng gói, Đang chuyển, Đơn hoàn hủy, Trả hàng hoàn tiền. Mỗi số là số đơn **tạo trong kỳ** đang ở nhóm trạng thái đó; bấm số ra danh sách đơn đã lọc sẵn ngày tạo và nhóm trạng thái (đã bấm thử số Đang đóng gói trên Nhanh: danh sách lọc theo ngày tạo của kỳ và ba trạng thái). Nhóm trạng thái của bốn số còn lại chưa bấm xem: bấm từng số trên Nhanh và chép đúng trước khi dựng. Trên Nhanh đây là bảng mỗi gian hàng một dòng; shop chỉ có dòng "Ngoại sàn", CRM hiện dòng này, các gian hàng sàn khóa. Bản trước ghi ba ô Xác nhận, In & đóng gói, Cần xử lý là tự đặt, không phải của Nhanh.
- **Đơn mới:** 5 đơn mới nhất như Nhanh: biểu tượng nguồn, khách, giờ, tiền, nhãn trạng thái.
- **Sản phẩm bán chạy,** như Nhanh: ô chọn kỳ (Hôm nay, 7 ngày mặc định, Tuần này, 14 ngày, Tháng này, 30 ngày), ô Top 10 (các lựa chọn khác chưa mở được); bảng #, Tên sản phẩm (mã, tên, màu, size), SL bán, SL trả (chữ đỏ), Doanh thu. Bấm dòng → chi tiết sản phẩm.
- **Tồn kho,** ba số như Nhanh: Số lượng tồn, Giá trị tồn theo giá vốn, Giá trị tồn theo giá bán. Người thiếu quyền xem giá nhập thì ẩn ô giá vốn.
- **Số dư** (Zalo OA, Ví doanh thu, Ví Ads): khóa.
- **Danh sách thông báo:** khóa.

**Bấm từng bước:** bấm ô → màn Đơn hàng đúng tab đó. Bấm đơn → mở chi tiết đơn ngay trên Tổng quan.

**Khóa gì:** thông báo. **Khi lỗi:** như việc 1.

**API và cách kiểm:** `countOrders`, `listOrders`, `getSalesBestSellers`, `getInventoryStock`. Thiếu: đếm đơn theo ngày tạo và nhóm trạng thái; tổng số lượng và giá trị tồn (việc 5). Kiểm: 0 đơn, 999 đơn, tên khách và tên sản phẩm dài, sản phẩm có trả hàng, chưa có giá vốn.

## Việc 4. Tự kiểm

Dữ liệu giả, ở 1512, 768 và 375: đổi 3 kỳ, 4 kiểu biểu đồ, bấm từng ô chờ và từng đơn mới, thử tài khoản không có quyền xem doanh thu.

## Việc 5. Nối API thật

- **Theo từng kênh, thêm:** lợi nhuận, số sản phẩm, số kỳ trước, số theo từng ngày. Hiện máy chủ chỉ có số đơn và tiền hàng theo kênh.
- **"Doanh thu" ở đây là đơn tạo trong kỳ** (xem Chưa rõ); máy chủ có sẵn số đơn đã lên chưa hủy.
- **Khối Đơn hàng:** đếm đơn theo ngày tạo và nhóm trạng thái. **Khối Tồn kho:** tổng số lượng tồn, giá trị theo giá vốn, theo giá bán. **Sản phẩm bán chạy:** kiểm SL bán, SL trả tính trên đơn nào so với Nhanh.
- Lợi nhuận = tiền hàng sau giảm trừ **giá vốn hiện tại**, chưa trừ phí ship và chi phí khác. Sửa giá vốn thì số cũ đổi theo. Đơn ở Tổng quan phần lớn chưa xuất kho nên chưa có giá vốn lúc xuất; Nhanh lấy giá vốn nào cho các đơn này thì chưa rõ, so số lúc nối API.
- Vùng tiền: viết test trước, agent `reviewer` ĐẠT rồi mới commit.

## Chưa rõ

| Điều chưa rõ | Tạm làm |
|---|---|
| Doanh thu ở Tổng quan của Nhanh tính trên đơn vừa lên hay đơn thành công | **Đã xem Nhanh sáng 24/12:** tính trên đơn tạo trong kỳ. Lúc 08:40, kỳ Hôm nay đã ghi 11 đơn kèm doanh thu, trong khi các đơn đó vừa tạo sáng nay, đang Mới hoặc Đã xác nhận, chưa đơn nào giao. Còn chưa rõ: có trừ đơn hủy không; so số lúc nối API |
| Yêu cầu 16/12 (việc cần làm, mục tiêu ngày, so theo giờ, khách sinh nhật) có giữ không, vì bản 20/12 chỉ còn các khối của Nhanh | **Chủ shop 23/12:** không giữ. Làm mới giống Nhanh, thể hiện được các con số và linh hoạt hơn Nhanh. **"Linh hoạt hơn" trong plan này gồm** (đều là cách bấm, không đổi con số): bấm một kênh ra danh sách đơn của kênh và kỳ đó; bấm một ngày trên biểu đồ ra số và đơn của ngày đó; bấm đơn mới mở chi tiết ngay trên Tổng quan; nút Cột để ẩn, hiện cột; trên điện thoại khối Đơn hàng và Đơn mới đứng trên cùng. Chưa có: chọn khoảng ngày bất kỳ (Nhanh cũng không có ở Tổng quan; dùng ở Báo cáo) |
