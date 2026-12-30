# Plan module Tổng quan

Trạng thái: **chủ shop đã duyệt plan 24/12/2026** (bản 1, 23/12/2026). Nội dung của Nhanh: `docs/luong-nhanh/tong-quan-bao-cao.md`. Giao diện: `DESIGN.md`. Quy ước chung: `docs/plan/tong.md`.

**Mục tiêu:** mở CRM là biết hôm nay bán được bao nhiêu và có bao nhiêu đơn đang chờ, bấm một cái là tới đúng tab.

**Phạm vi luồng chính** (chủ shop chốt 20/12): bảng theo kênh bán, biểu đồ doanh thu, đơn mới nhất, số đơn đang chờ. Bổ sung 24/12: khối Đơn hàng (5 cột, thay "số đơn đang chờ"), Sản phẩm bán chạy, Tồn kho. Khối Số dư ẩn hẳn; Ads, Danh sách thông báo và cột "Trả hàng hoàn tiền" hiện có ổ khóa.

**Rà lại sáng 24/12, sau khi chủ shop duyệt.** Mở lại màn Tổng quan của Nhanh và cuộn hết trang (lần xem tối 23/12 mới thấy nửa trên). Màn có 8 khối: Tổng quan (bảng Kênh bán), Doanh thu theo thời gian, Đơn hàng, Số dư, Sản phẩm bán chạy, Tồn kho, Đơn mới, Danh sách thông báo. Plan thiếu ba khối và ghi sai hai chỗ; đã sửa ở dưới theo lời chủ shop 23/12 "làm mới lại giống Nhanh, thể hiện được các con số": Sản phẩm bán chạy và Tồn kho làm, Số dư ẩn hẳn (đều 0, là ví của Zalo và sàn), khối Đơn hàng làm vì dòng "Ngoại sàn" có số thật.

**Chủ shop trả lời 24/12 (sáng):** khối Đơn hàng đưa vào làm; khối Số dư **ẩn đi**; Đơn mới không cần đúng 5 dòng, miễn đẹp, trực quan, có giá trị; doanh thu tính giống Nhanh (cách tính đã đối số, xem Chưa rõ); "trực quan, có value, bố trí đẹp thì làm, đừng cái gì cũng nhét vào Tổng quan". Vì vậy Tổng quan **chỉ có các khối của Nhanh** (trừ Số dư), không thêm khối mới. Đã mở lại Nhanh lần nữa để chép đủ các ô chọn và nhóm trạng thái; kết quả ở việc 1 đến 3.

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
| Bảng Kênh bán: Số lượng SP trung bình, %DT | Làm | %DT = Lợi nhuận chia Doanh thu (việc 1). SL SP trung bình nằm trong nút Cột; máy chủ thiếu số SP (việc 5) |
| Ads | Khóa | Chưa nối quảng cáo |
| Biểu đồ: đường tổng, đường từng kênh, cột từng kênh, cột so kỳ trước | Làm | Việc 2 |
| Khối Đơn hàng: bảng theo gian hàng, 5 cột trạng thái | Làm (chủ shop 24/12) | Việc 3. "Ngoại sàn" là đơn không qua sàn (Shopee, TikTok, Lazada, Tiki): đơn Facebook, website, nhân viên tạo. Shop không bán trên sàn nên mọi đơn đều là ngoại sàn |
| Khối Số dư: Zalo OA, Ví doanh thu, Ví Ads, bảng theo gian hàng | **Ẩn** (chủ shop 24/12) | Đều 0, "Chưa có dữ liệu"; không vẽ khối này |
| Khối Sản phẩm bán chạy | Làm | Việc 3 |
| Khối Tồn kho: ba số | Làm | Việc 3 |
| Đơn mới | Làm | Việc 3 |
| Danh sách thông báo | Khóa | Để sau (20/12) |

Chỉ khối Số dư không hiện (chủ shop 24/12: ẩn đi). Các mục khác không bỏ.

---

## Việc 1. Bảng Kênh bán

**Mở từ đâu:** menu trái "Tổng quan"; cũng là màn đầu tiên sau khi đăng nhập.

**Hiện gì:**
- Trên cùng: ô Cửa hàng, ô kỳ, nút Cột. **Ô Cửa hàng** trên Nhanh ghi "Tất cả cửa hàng", tích chọn được nhiều; shop có đúng một cửa hàng "Elimaz". CRM hiện ô này với danh sách kho của máy chủ (hiện có một kho), để trống là tất cả. Cửa hàng khai báo ở đâu: `cai-dat.md`, mục "Cửa hàng (kho)". Kỳ có 9 lựa chọn như Nhanh (xem sáng 24/12): Hôm qua, Hôm nay, 7 ngày; Tuần trước, Tuần này, 14 ngày; Tháng trước, Tháng này, 30 ngày. Mặc định Hôm nay. **"7 ngày" ở bảng này là 7 ngày lịch tính cả hôm nay** (ngày 24/12 là từ 18 đến 24/12; đã đối số đơn với danh sách đơn); 14 ngày, 30 ngày cùng cách, như biểu đồ 14 ngày vẽ từ 11 đến 24/12. Khác với khối Đơn hàng ở việc 3, nơi "N ngày" dài hơn một ngày.
- Bảng, đúng như Nhanh (xem lại tối 23/12): Kênh bán; Doanh thu (% so kỳ trước, số tiền, tỷ trọng %); Số đơn (% so kỳ trước, số đơn, tỷ trọng %); GTTB (% so kỳ trước, số tiền); Ads (khóa); Lợi nhuận (% so kỳ trước, số tiền); **%DT = Lợi nhuận chia Doanh thu** (đã đối chiếu số trên Nhanh; bản trước ghi "% doanh thu" là chưa đúng nghĩa). Cột SL SP trung bình không thấy ở màn mặc định của Nhanh, để trong nút Cột. Mỗi số kèm mũi tên và % so kỳ trước: tăng xanh lá, giảm đỏ, chưa có kỳ trước thì "—".
- **Bày lại 25/12 theo yêu cầu chủ shop (đơn giản, nổi bật, dễ nhìn):** trên cùng là bốn số tổng chữ to: Doanh thu, Lợi nhuận (kèm %DT), Số đơn, GTTB. Dưới là mỗi kênh một dòng: Admin, Facebook, Website (Nhanh gọi là API; chủ shop 25/12: chính là Website), có thanh tỷ trọng doanh thu cùng màu với biểu đồ. Bỏ dòng "Đơn hàng" (trùng với tổng) và tỷ trọng của Số đơn. Cột Ads vẫn khóa, tắt sẵn trong nút Cột.
- **Làm gọn 30/12 (chủ shop: "nhìn rối thế"):** bốn số tổng chung một hàng; % so kỳ trước trong bảng chỉ ở cột Doanh thu, bốn số tổng vẫn đủ %; % trên 999 ghi ">999%"; số dòng chưa có giá vốn ghi ở chân bảng. Đơn mới: tên và tiền chung một dòng, tên dài thì cắt.
- Lợi nhuận kèm dòng nhỏ "n dòng chưa có giá vốn" nếu có. Không dòng nào có giá vốn thì ghi "Chưa có giá vốn", không ghi 0đ.
- Điện thoại: bốn số tổng, rồi mỗi kênh một nhóm đủ số, không phải bấm mở.

**Bấm từng bước:** đổi kỳ → bảng đổi. Mỗi khối có ô chọn kỳ riêng như Nhanh (bảng mặc định Hôm nay, biểu đồ 14 ngày, khối Đơn hàng 2 ngày, Sản phẩm bán chạy 7 ngày). Bấm một kênh → danh sách đơn lọc sẵn kênh đó và kỳ đó.

**Khóa gì:** cột Ads; tùy chọn ngày bất kỳ thì dùng ở Báo cáo.

**Khi lỗi:** đang tải là khung xám, không hiện 0đ. Một khối lỗi thì các khối khác vẫn hiện, khối lỗi có nút Thử lại. Không có quyền xem doanh thu → ẩn bảng và biểu đồ, chỉ còn việc 3 (**chờ quyết:** khối nào cần quyền nào, xem mục Rà 24/12 ở cuối tệp).

**API và cách kiểm:** `getSalesDashboard`, đã có kỳ trước và "so cùng giờ" khi xem Hôm nay. Thiếu: việc 5. Kiểm: 0 đơn, 1 kênh, 3 kênh, số hàng tỷ, giảm so kỳ trước, thiếu giá vốn.

## Việc 2. Biểu đồ Doanh thu theo thời gian

**Mở từ đâu:** ngay dưới bảng Kênh bán.

**Hiện gì:** 4 cách xem như Nhanh, chọn ở nút bánh răng: Biểu đồ đường: Tổng doanh thu; Biểu đồ đường: Từng kênh bán; Biểu đồ cột: Từng kênh bán (mặc định); Biểu đồ cột: Từng kênh bán, so sánh kỳ trước. Ô số ngày có 5 lựa chọn (xem 24/12): 7 ngày, 14 ngày (mặc định), 30 ngày, Tháng trước, Tháng này. Có chú thích màu, bấm vào một ngày hiện số của ngày đó. Cột hôm nay màu chính, theo `DESIGN.md`.

**Bấm từng bước:** đổi cách xem → biểu đồ đổi; bấm một ngày → hiện số, có link xem đơn ngày đó.

**Khóa gì:** không có.

**Khi lỗi:** ngày không có đơn vẽ bằng 0, không bỏ trống. Lỗi mạng → một câu và nút Thử lại.

**API và cách kiểm:** `getSalesDashboard` có số theo ngày của cả shop; theo từng kênh thì thiếu (việc 5). Kiểm: 1 ngày, 14 ngày, một ngày cao gấp 10 lần, 375px vẫn đọc được.

## Việc 3. Khối Đơn hàng, Đơn mới, Sản phẩm bán chạy, Tồn kho

**Mở từ đâu:** như Nhanh: Đơn mới ở cột phải; khối Đơn hàng, Sản phẩm bán chạy, Tồn kho nối tiếp dưới biểu đồ ở cột trái. Trên màn hẹp (điện thoại, máy tính bảng) Kênh bán đứng trên cùng (chủ shop 25/12), rồi tới Đơn hàng và Đơn mới.

**Hiện gì:**
- **Khối Đơn hàng,** như Nhanh. **Đã chốt 24/12 bằng cách đối từng số với báo cáo đơn theo trạng thái của Nhanh** ở ba kỳ Hôm qua, 2 ngày, 7 ngày: khớp hết (kỳ 2 ngày lệch 1 đơn vì đơn đang chạy trong lúc xem).
  - Ô chọn kỳ có đúng 6 lựa chọn: Hôm nay, Hôm qua, 2 ngày (mặc định), 3 ngày, 5 ngày, 7 ngày. **"N ngày" ở khối này là hôm nay cộng N ngày trước đó:** ngày 24/12, "2 ngày" là đơn tạo từ 22 đến 24/12, "7 ngày" là từ 17 đến 24/12. Hôm qua là riêng ngày hôm qua.
  - Chỉ tính 4 loại đơn: Giao hàng tận nhà, Đặt trước, Đền bù mất hàng, Đơn gửi hàng mẫu. Không tính Mua tại quầy, Khách trả lại hàng, Đổi trả sản phẩm và các loại khác. **Trong CRM:** là đơn `order_type = ship`; không tính `exchange`, `customer_return`. CRM chưa có loại Đặt trước, Đền bù mất hàng, Đơn gửi hàng mẫu (ô loại đơn ở form đơn đang khóa).
  - 5 cột. Mỗi số là số đơn **tạo trong kỳ** đang ở một nhóm trạng thái:

    | Cột | Gồm các trạng thái |
    |---|---|
    | Đơn mới / Chờ xử lý | Mới. CRM không có trạng thái "Đang xác nhận" (chủ shop 24/12: không dùng; trên Nhanh tháng 12 cũng không có đơn nào ở trạng thái này) |
    | Đang đóng gói | **Đã xác nhận**, Đang đóng gói, Đã đóng gói, Đổi kho hàng. Bản trước thiếu Đã xác nhận; ở shop gần như cả ô là đơn Đã xác nhận |
    | Đang chuyển | Chờ thu gom, Đang chuyển |
    | Đơn hoàn hủy | Khách hủy, Hệ thống hủy, HVC hủy, Đang hoàn, Xác nhận hoàn, Đã hoàn |
    | Trả hàng hoàn tiền | **Khóa.** Đây là yêu cầu trả hàng hoàn tiền của đơn sàn: tài liệu của Nhanh ghi tính năng này chỉ có cho Shopee, TikTok, Lazada. Shop không bán trên sàn nên ô luôn trống. Cột vẫn hiện, có ổ khóa |

  - **Không cột nào tính:** Chờ xác nhận (8 ngày gần nhất shop có 14 đơn Chờ xác nhận, không ô nào cộng chúng), Thành công, Thất bại, Hết hàng. CRM làm đúng như vậy.
  - **Bấm một số** → danh sách đơn đúng bằng số đó: đúng kỳ, đúng nhóm trạng thái, đúng 4 loại đơn. Trên Nhanh link của ô đang lệch với chính con số của nó (link lọc ngắn hơn một ngày và xếp Đã xác nhận sang link của ô Đơn mới, nên ô ghi 1 mà bấm ra 33 đơn); CRM theo con số, không chép chỗ lệch này.
  - Trên Nhanh đây là bảng mỗi gian hàng một dòng. Shop chỉ có một dòng "Ngoại sàn" (đơn không qua sàn). CRM chưa nối sàn nào nên hiện 5 số thành một hàng, không cần cột Gian hàng; khi nối sàn thì thêm dòng. Bản trước ghi ba ô Xác nhận, In & đóng gói, Cần xử lý là tự đặt, không phải của Nhanh.
- **Đơn mới:** các đơn mới nhất: biểu tượng nguồn, khách, giờ, tiền, nhãn trạng thái. Nhanh hiện 5 đơn; CRM không cố định 5 (chủ shop 24/12), hiện vừa chiều cao khối, khoảng 5 đến 8 đơn, cuối khối có link "Xem tất cả đơn".
- **Sản phẩm bán chạy,** như Nhanh: ô chọn kỳ (Hôm nay, 7 ngày mặc định, Tuần này, 14 ngày, Tháng này, 30 ngày), ô Top 10, Top 30, Top 50 (mặc định Top 10); bảng #, Tên sản phẩm (mã, tên, màu, size), SL bán, SL trả (chữ đỏ), Doanh thu. Bấm dòng → chi tiết sản phẩm. **Chờ quyết:** "7 ngày" ở khối này đếm kiểu nào và tính trên đơn nào (mục Rà 24/12 ở cuối tệp).
- **Tồn kho,** ba số như Nhanh: Số lượng tồn, Giá trị tồn theo giá vốn, Giá trị tồn theo giá bán. Người thiếu quyền xem giá nhập thì ẩn ô giá vốn.
- **Số dư:** không hiện (chủ shop 24/12).
- **Danh sách thông báo:** khóa.

**Bấm từng bước:** bấm một số → danh sách đơn đã lọc đúng kỳ và nhóm trạng thái đó. Bấm đơn → mở chi tiết đơn ngay trên Tổng quan.

**Khóa gì:** thông báo; cột "Trả hàng hoàn tiền" của khối Đơn hàng. **Khi lỗi:** như việc 1.

**API và cách kiểm:** `countOrders`, `listOrders`, `getSalesBestSellers`, `getInventoryStock`. Thiếu: đếm đơn theo ngày tạo và nhóm trạng thái; tổng số lượng và giá trị tồn (việc 5). Kiểm: 0 đơn, 999 đơn, tên khách và tên sản phẩm dài, sản phẩm có trả hàng, chưa có giá vốn.

## Việc 4. Tự kiểm

Dữ liệu giả, ở 1512, 768 và 375: đổi đủ 9 kỳ của bảng Kênh bán và 6 kỳ của khối Đơn hàng, 4 kiểu biểu đồ, bấm từng số trong 4 cột của khối Đơn hàng (cột "Trả hàng hoàn tiền" khóa) và từng đơn mới, thử tài khoản không có quyền xem doanh thu.

## Việc 5. Nối API thật

- **Theo từng kênh, thêm:** lợi nhuận, số sản phẩm, số kỳ trước, số theo từng ngày. Hiện máy chủ chỉ có số đơn và tiền hàng theo kênh.
- **"Doanh thu" và "Số đơn" ở đây là mọi đơn tạo trong kỳ thuộc 4 loại đơn giao hàng (Giao hàng tận nhà, Đặt trước, Đền bù mất hàng, Đơn gửi hàng mẫu), không trừ đơn hủy, không trừ đơn hoàn,** đúng như Nhanh (xem Chưa rõ). Trong CRM 4 loại này là đơn `order_type = ship`; không tính `exchange`, `customer_return` (CRM chưa có loại Đặt trước, Đền bù, Hàng mẫu). Máy chủ đang có số "đơn đã lên chưa hủy": phải thêm cách tính này. Số ở đây vì vậy lớn hơn Doanh thu của báo cáo đơn theo trạng thái (báo cáo đó trừ hủy và hoàn, `bao-cao.md` việc 3); ghi một dòng chú thích nhỏ dưới bảng để người xem không nhầm.
- **Khối Đơn hàng:** đếm đơn theo ngày tạo và nhóm trạng thái. **Khối Tồn kho:** tổng số lượng tồn, giá trị theo giá vốn, theo giá bán. **Sản phẩm bán chạy:** kiểm SL bán, SL trả tính trên đơn nào so với Nhanh; `getSalesBestSellers` có cả hai cách (đơn lên, đơn thành công), chọn cách nào: chờ quyết.
- Lợi nhuận = tiền hàng sau giảm trừ **giá vốn hiện tại**, chưa trừ phí ship và chi phí khác. Sửa giá vốn thì số cũ đổi theo. Đơn ở Tổng quan phần lớn chưa xuất kho nên chưa có giá vốn lúc xuất; Nhanh lấy giá vốn nào cho các đơn này thì chưa rõ, so số lúc nối API. **Chờ quyết:** Lợi nhuận tính trên đơn nào, giá vốn nào (mục Rà 24/12 ở cuối tệp).
- Vùng tiền: viết test trước, agent `reviewer` ĐẠT rồi mới commit.

## Chưa rõ

| Điều chưa rõ | Tạm làm |
|---|---|
| Doanh thu ở Tổng quan của Nhanh tính trên đơn vừa lên hay đơn thành công | **Đã đối số trên Nhanh 24/12 (trưa):** tính trên **mọi đơn tạo trong kỳ thuộc 4 loại đơn giao hàng, không trừ đơn hủy, không trừ đơn hoàn.** Kỳ Hôm qua (23/12): Tổng quan ghi 98 đơn; danh sách đơn lọc ngày tạo 23/12 và 4 loại này cũng đúng 98 (không lọc loại thì 104, 6 đơn còn lại thuộc loại khác). Kỳ Tháng trước: số đơn ở Tổng quan chỉ lệch 1 so với số đơn 4 loại tạo trong tháng, dù trong số đó có hơn một nghìn đơn đã hủy hoặc hoàn. **Bản sáng 24/12 ghi "trừ đơn hủy" là sai:** 104 − 6 = 98 khớp chỉ vì trùng số. **Đã đối cả tiền (24/12):** ở kỳ Hôm qua và kỳ Tháng trước, doanh thu ở Tổng quan bằng đúng tổng tiền của mọi cột trạng thái trong báo cáo đơn theo trạng thái, kể cả các cột hủy và hoàn, khớp tới từng đồng. Lưu ý: báo cáo đó chỉ tính 2 loại đơn (Chuyển hàng tận nhà, Đặt trước), Tổng quan tính 4 loại; hai số chỉ bằng nhau khi kỳ đó không có đơn Đền bù mất hàng, Đơn gửi hàng mẫu. Trong CRM cả hai đều là đơn `ship` nên bằng nhau |
| Yêu cầu 16/12 (việc cần làm, mục tiêu ngày, so theo giờ, khách sinh nhật) có giữ không, vì bản 20/12 chỉ còn các khối của Nhanh | **Chủ shop 23/12:** không giữ. Làm mới giống Nhanh, thể hiện được các con số và linh hoạt hơn Nhanh. **Chủ shop 24/12:** trực quan, có giá trị, bố trí đẹp thì làm, không nhét thêm thứ gì vào Tổng quan. **"Linh hoạt hơn" vì vậy chỉ gồm cách bấm trên các khối sẵn có của Nhanh,** không thêm khối, không thêm con số: bấm một kênh hay một số ra đúng danh sách đơn; bấm một ngày trên biểu đồ ra số của ngày đó; bấm đơn mới mở chi tiết tại chỗ; nút Cột để ẩn, hiện cột; trên điện thoại Kênh bán đứng trên cùng, rồi Đơn hàng, Đơn mới (chủ shop 25/12). Chưa có: chọn khoảng ngày bất kỳ (Nhanh cũng không có ở Tổng quan; dùng ở Báo cáo) |

## Rà 24/12: đã chốt và còn chờ

Chỗ nào ở trên còn ghi "chờ quyết" thì đáp án nằm ở đây. Căn cứ ghi trong ngoặc: Nhanh (đã xem), luật (luật chủ shop đã chốt), kỹ thuật (phiên rà tự chốt, không đổi thứ chủ shop thấy).

**Đã chốt:**
- **Thiếu quyền thì hiện gì** (luật: thiếu quyền thì ẩn hẳn): mỗi khối ẩn theo quyền của API nó gọi. Bảng Kênh bán, biểu đồ: `report.revenue.read`; Sản phẩm bán chạy: `report.best_sellers.read` (tách khóa ở PQ-1). Khối Đơn hàng: `order.read`. Khối Tồn kho: quyền xem tồn; ô giá vốn ẩn theo quyền "Xem giá nhập sản phẩm". Không còn khối nào thì hiện một câu "Bạn chưa có quyền xem số liệu ở trang này".
- **Sản phẩm bán chạy, cách đếm ngày** (kỹ thuật): đếm như bảng Kênh bán cùng màn, N ngày lịch tính cả hôm nay.

**Xem lại Nhanh ở bước 2 của module (chỉ xem), không cần chủ shop:**
- **Lợi nhuận và %DT của bảng Kênh bán:** so số Lợi nhuận ở Tổng quan của Nhanh với báo cáo Doanh thu cùng kỳ. Khớp thì dùng đúng công thức của báo cáo (`bao-cao.md` việc 7). ~~Không khớp thì cột Lợi nhuận và %DT hiện khóa và báo chủ shop.~~ **Chủ shop 25/12: phải hiện, không khóa.** Cách tính: Lợi nhuận = Doanh thu trừ giá vốn trên chính các đơn của cột Doanh thu, kể cả đơn chưa xuất kho; %DT = Lợi nhuận chia Doanh thu. Thiếu quyền xem giá nhập thì ẩn cả hai. Số này không bằng báo cáo Doanh thu vì báo cáo tính đơn giao xong (`docs/luong-nhanh/tong-quan-bao-cao.md`, mục Đối số 25/12).
- **Sản phẩm bán chạy, SL bán và SL trả** tính trên đơn tạo trong kỳ hay đơn Thành công: so số với Nhanh. **Đã đối 25/12: tính trên đơn Thành công và hàng khách trả,** cùng cách với báo cáo Bán chạy.

**Còn chờ chủ shop:** không.
