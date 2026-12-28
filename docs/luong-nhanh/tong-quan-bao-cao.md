# Tổng quan và Báo cáo: các màn của CRM Nhanh

Chụp từ Nhanh ngày 23/12/2026 (chỉ xem). Chỉ ghi tên khối và cột, không ghi số liệu của shop.

## Tổng quan

- **Bảng Kênh bán:** chọn cửa hàng và kỳ (Hôm nay…). Cột Doanh thu, Số đơn, Giá trị trung bình, Số lượng sản phẩm trung bình, Ads, Lợi nhuận, % doanh thu; mỗi số kèm % so kỳ trước. Dòng Đơn hàng mở ra Admin, Facebook, API.
- **Biểu đồ Doanh thu theo thời gian:** 14 ngày; xem dạng đường tổng, đường từng kênh, cột từng kênh, cột so kỳ trước.
- **Bảng Gian hàng:** Đơn mới/Chờ xử lý, Đang đóng gói, Đang chuyển, Đơn hoàn hủy, Trả hàng hoàn tiền.
- **Cột phải:** Đơn mới (khách, giờ, tiền, trạng thái), Danh sách thông báo.

## Báo cáo

Báo cáo nào cũng có bộ lọc, Xuất dữ liệu, In báo cáo, Tùy chỉnh hiển thị.

- **Doanh thu:**
  - theo thời gian: Đơn đặt, VAT, Đơn thành công, Bán lẻ, Bán sỉ, Bảo hiểm mở rộng, Phí trả hàng, Doanh số, Chiết khấu, Tiêu điểm, Doanh thu, VAT, Dự kiến, Giá vốn, Lợi nhuận;
  - theo cửa hàng, nhân viên, phòng ban, chỉ tiêu, danh mục, sản phẩm, khách hàng, thương hiệu.
- **Đơn hàng:**
  - theo kênh bán và nguồn: Đơn tạo, Hoàn hủy, Tạo trừ hoàn hủy, Thành công (số đơn, %, SP, giá trị trung bình, doanh thu, chiết khấu, giá vốn, lợi nhuận, tỷ lệ chuyển đổi);
  - theo trạng thái: tab Thời gian, Kho, Nhân viên, Kênh; cột Xác nhận, Đóng gói, Đang chuyển, Thất bại, Thành công, Hủy, Chuyển hoàn, Tổng;
  - đơn tạo theo thời gian, đơn thành công, giá trị đơn, danh mục, sản phẩm (Đặt, Hủy, Đang chuyển, Thành công, Chuyển hoàn, Hết hàng, Chưa gửi hãng), địa điểm, lý do hủy, nhân viên xử lý, UTM, tiền đối soát theo tình trạng;
  - hãng vận chuyển: Tổng đơn, Chờ thu gom, Đang chuyển, Thất bại, Thành công, Chuyển hoàn, các loại phí, Tổng cước, Cước trung bình, Doanh thu, Giá vốn, Lợi nhuận.
- **Kho:** Xuất nhập tồn theo sản phẩm (đầu kỳ, nhập, xuất, cuối kỳ: SL, giá vốn, thành tiền), Chi tiết sản phẩm xuất nhập kho, Tồn theo trạng thái.
- **Sản phẩm:** bán chạy, tốc độ bán, danh mục theo cửa hàng, khoảng giá, theo ngày, theo thuộc tính.
- **Khách hàng:** tổng quan (tuổi, giới tính, địa chỉ, số lần mua), lượng khách và khách quay lại, sản phẩm theo khách, cấp độ, nhóm, khách tạo mới, chu kỳ mua, sinh nhật.
- **Khuyến mại:** tỷ lệ chiết khấu, bảng giá.

## Chưa mở xem

Báo cáo Bán lẻ, Bán sỉ, Zalo, SMS, quà tặng, hoa hồng; doanh thu theo phòng ban, danh mục nội bộ, nhà cung cấp, tỷ lệ tồn; tồn theo nhà cung cấp, danh mục, từng kho, chuyển kho; sản phẩm theo kho, kênh, IMEI. Sổ kế toán: phiên Kế toán ghi riêng.

## Bốn báo cáo chính, xem lại tối 23/12/2026 (chỉ xem)

Không ghi số của shop, chỉ ghi cách bày và cách tính.

**Doanh thu → Theo thời gian**
- Bộ lọc: Hiển thị (đang để Theo ngày), Khoảng ngày, Kho hàng, Thương hiệu, Danh mục.
- Biểu đồ: cột Bán sỉ, Bán lẻ, Đơn thành công; đường Lợi nhuận.
- 19 cột theo thứ tự: #, Thời gian, Đơn đặt, VAT, Đơn đặt + VAT, Đơn thành công, Bán lẻ, Bán sỉ, BHMR, Phí trả hàng, Doanh số, Chiết khấu, Tiêu điểm, Doanh thu, VAT, Doanh thu + VAT, Doanh thu dự kiến, Giá vốn, Lợi nhuận. Mặc định hiện: Đơn thành công, Bán lẻ, Bán sỉ, Phí trả hàng, Chiết khấu, Tiêu điểm, Doanh thu, Giá vốn, Lợi nhuận. Doanh thu, Giá vốn, Lợi nhuận không ẩn được.
- Ba dòng đầu: Tổng, Trung bình, Tỷ lệ / Tổng; rồi mỗi ngày một dòng.
- Chú thích của Nhanh dưới bảng:
  - Các cột chuyển hàng, bán sỉ, bán lẻ là số bán đã trừ đơn trả hàng, chưa trừ chiết khấu.
  - Lợi nhuận = Doanh thu đã trừ chiết khấu − tổng giá trị sản phẩm xuất nhập kho tính theo giá vốn + Phí trả hàng − điểm đã dùng.
  - Doanh thu dự kiến = Doanh thu đơn đặt − chiết khấu − điểm đã dùng.
  - Đơn đặt = đơn ở các trạng thái Mới, Chờ xác nhận, Đang xác nhận, Đã xác nhận, Đổi kho hàng, Đang đóng gói, Đã đóng gói, Chờ thu gom, Đang chuyển, Thành công, Thất bại, Hết hàng; đã trừ đơn trả lại.
- Đối chiếu trên số tháng 12: Đơn thành công − Chiết khấu = Doanh thu; Doanh thu − Giá vốn = Lợi nhuận; khớp tới từng đồng.

**Đơn hàng → Theo trạng thái**
- Tab: Thời gian, Kho hàng, Nhân viên, Kênh bán. Chỉ xem tab Thời gian.
- Khối Lưu ý trên bảng, đóng được: đơn tạo lâu vẫn ở đang xác nhận, đóng gói thì kiểm tra lại; đơn gửi hãng lâu chưa thành công hay hoàn về thì kiểm tra, khiếu nại.
- Bộ lọc: Hiển thị (Theo ngày), Khoảng ngày, Kho hàng, Lọc theo ngày (đang để Ngày tạo), Chế độ hiển thị (đang để Xem rút gọn…). Chưa mở các lựa chọn của hai ô cuối.
- Cột: Thời gian, Xác nhận, Đóng gói, Đang chuyển, Thất bại, Thành công, Hủy, Chuyển hoàn, Tổng. Mỗi ô hai dòng: số đơn kèm % của dòng, và số tiền. Số đơn bấm được.
- Ba dòng đầu: Tổng, Trung bình, %.

**Đơn hàng → Theo kênh bán** (tên màn: theo kênh bán và nguồn đơn hàng)
- Bộ lọc: Lọc theo ngày (đang để Ngày tạo đơn), Thời gian, Kho hàng, Kênh bán hàng, Fanpage, Nguồn đơn hàng.
- Bốn nhóm cột: Đơn tạo, Đơn hoàn hủy, Đơn tạo − Hoàn hủy, Đơn thành công. Mỗi nhóm: Đơn, %, Doanh thu, VAT, Doanh thu + VAT, %. Cuối bảng: %, CVR. CVR = đơn thành công chia đơn tạo (đối chiếu một dòng: khớp).
- Dòng Tổng ở đầu; các dòng là từng nguồn đơn. Nút Tùy chỉnh hiển thị (mở xem 24/12, không lưu): cột luôn hiện là Kênh bán, tên nhóm, Đơn, %, Doanh thu, % của doanh thu, CVR; shop đang bật thêm Nguồn, VAT, Doanh thu + VAT; đang tắt SP, TB SP/Đơn, Giá trị TB, Chiết khấu và %, Giá vốn, Lợi nhuận, và nhóm "Doanh thu + Trả" (Đơn tạo, Đơn thành công).

**Sản phẩm → Bán chạy nhất**
- Tab: Bộ lọc, Báo cáo đã lưu (0).
- Bộ lọc: Ngày, Kho hàng, Kiểu xuất kho, Sản phẩm, Danh mục, ô tích Sản phẩm cha. Phải bấm Lọc mới ra báo cáo.
- Cột: #, Sản phẩm, Ảnh, Tồn, SL bán, Tổng bán, Tổng trả, Chiết khấu, Doanh thu, VAT, Doanh thu + VAT, Lợi nhuận. Sắp xếp được theo SL bán, Chiết khấu, Doanh thu, Lợi nhuận.
- Chú thích của Nhanh: Doanh thu = Tổng bán − Tổng trả − chiết khấu. Doanh số = Tổng bán − Tổng trả, chưa trừ chiết khấu. Tổng bán = số lượng xuất × giá bán (loại xuất bán lẻ, bán buôn, giao hàng). Tổng trả = số lượng nhập × giá bán (loại nhập bán lẻ, bán buôn, giao hàng).
- Chưa bấm Lọc để xem số.

**Kho hàng → Theo trạng thái từng sản phẩm**
- Bộ lọc: Kho hàng, Nhà cung cấp, Sản phẩm, Tồn kho. Không có ô chọn ngày.
- Cột: #, Sản phẩm, Tồn, Tạm giữ, Đang Giao hàng, Có thể bán, Giá vốn (= giá vốn sản phẩm × Có thể bán), Giá bán (= giá bán sản phẩm × Có thể bán). Mỗi màu, size một dòng, 100 dòng một trang.
- Dòng Tổng ở đầu, có nút "Hiển thị tổng tất cả các trang". Có Xuất dữ liệu, In báo cáo.

## Tổng quan, xem lại tối 23/12/2026 (chỉ xem)

- Bảng Kênh bán: Doanh thu (ba số: % so kỳ trước, số tiền, **tỷ trọng %**), Số đơn (ba số tương tự), GTTB (% so kỳ trước, số tiền), Ads, Lợi nhuận (% so kỳ trước, số tiền), **%DT**. Dòng "Đơn hàng" mở ra Admin, Facebook, API.
- **%DT là Lợi nhuận chia Doanh thu**, không phải tỷ trọng doanh thu: đối chiếu cả 4 dòng đều khớp.
- Biểu đồ Doanh thu theo thời gian: cột chồng theo kênh, đang để 14 ngày. Cột phải: Đơn mới (5 đơn), Danh sách thông báo.

## Tổng quan và báo cáo trạng thái, xem lại sáng 24/12/2026 (chỉ xem)

**Tổng quan, cuộn hết trang.** Màn có 8 khối; lần xem tối 23/12 mới thấy nửa trên.

- **Tổng quan (bảng Kênh bán):** ô Tất cả cửa hàng; ô kỳ có 9 lựa chọn: Hôm qua, Hôm nay, 7 ngày, Tuần trước, Tuần này, 14 ngày, Tháng trước, Tháng này, 30 ngày (đang để Hôm nay); nút Cột.
- **Doanh thu tính trên đơn tạo trong kỳ:** lúc 08:40, kỳ Hôm nay đã ghi 11 đơn kèm doanh thu và lợi nhuận, trong khi khối Đơn mới cho thấy các đơn sáng nay đang Mới hoặc Đã xác nhận.
- **Doanh thu theo thời gian:** ô số ngày (đang để 14 ngày, chưa mở được danh sách lựa chọn); nút bánh răng có 4 cách xem: Biểu đồ đường: Tổng doanh thu; Biểu đồ đường: Từng kênh bán; Biểu đồ cột: Từng kênh bán (đang chọn); Biểu đồ cột: Từng kênh bán, so sánh kỳ trước.
- **Đơn hàng:** ô kỳ (Hôm nay, Hôm qua, 2 ngày đang chọn, 3 ngày, 5 ngày, 7 ngày, còn nữa chưa cuộn). Bảng Gian hàng × Đơn mới / Chờ xử lý, Đang đóng gói, Đang chuyển, Đơn hoàn hủy, Trả hàng hoàn tiền. Shop có một dòng "Ngoại sàn": 8, 76, 127, 10, trống; vài phút sau là trống, 88, 127, 10. Bấm số Đang đóng gói → danh sách đơn lọc `fromDate`, `toDate` theo kỳ (ngày tạo) và ba `statuses` (42, 40, 73). Chưa bấm ba số còn lại.
- **Số dư:** Zalo OA 0 (có link Nạp tiền), Ví doanh thu 0, Ví Ads 0; bảng Gian hàng, Ví doanh thu, Ví Ads: "Chưa có dữ liệu".
- **Sản phẩm bán chạy:** ô kỳ (Hôm nay, 7 ngày đang chọn, Tuần này, 14 ngày, Tháng này, 30 ngày), ô Top 10 (chưa mở được lựa chọn). Cột #, Tên sản phẩm (mã, tên, màu, size), SL bán, SL trả (chữ đỏ), Doanh thu. 10 dòng có số thật.
- **Tồn kho:** ba số: Số lượng tồn; Giá trị tồn theo giá vốn; Giá trị tồn theo giá bán.
- **Đơn mới** (cột phải): 5 đơn mới nhất, mỗi đơn có biểu tượng nguồn, tên khách, giờ, tiền, nhãn trạng thái. **Danh sách thông báo** ở dưới.

**Báo cáo Đơn hàng → Theo trạng thái** (`/report/order/status`).

- Lọc theo ngày: Ngày tạo, Ngày gửi hãng vận chuyển, Ngày giao hàng. Chế độ hiển thị: Xem rút gọn các trạng thái, Xem chi tiết các trạng thái (chưa chọn thử chế độ chi tiết).
- Tab Nhân viên: cùng bộ lọc, cùng 8 cột; cột đầu là Nhân viên; ba dòng đầu Tổng, Trung bình, %.
- Tab Kênh bán: cùng bộ lọc, cùng 8 cột; cột đầu là Kênh bán, mỗi dòng một nguồn đơn; có dòng Tổng; có thêm nút Cột.
- Có nút Xuất dữ liệu. Tab Kho hàng chưa mở.

## Xem tiếp 24/12/2026, lần hai (chỉ xem), theo lời chủ shop "rà kỹ"

**Tổng quan.**

- Ô Cửa hàng: tích chọn nhiều; shop có một lựa chọn "Elimaz".
- Ô số ngày của biểu đồ, 5 lựa chọn: 7 ngày, 14 ngày, 30 ngày, Tháng trước, Tháng này.
- Khối Đơn hàng, ô kỳ có đúng 6 lựa chọn: Hôm nay, Hôm qua, 2 ngày, 3 ngày, 5 ngày, 7 ngày (đoạn trên ghi "còn nữa" là sai).
- Link của từng số trong khối Đơn hàng (đọc `href`, rồi mở danh sách đơn xem ô Trạng thái): Đang đóng gói = Đang đóng gói, Đã đóng gói, Đổi kho hàng (`statuses` 42, 40, 73); Đang chuyển = Chờ thu gom, Đang chuyển (43, 59); Đơn hoàn hủy = Khách hủy, Hệ thống hủy, HVC hủy, Đang hoàn, Xác nhận hoàn, Đã hoàn (63, 64, 58, 71, 74, 72). Cả ba link đều lọc ngày tạo theo kỳ và 4 loại đơn (`type` 1, 3, 17, 20).
- Ô "Đơn mới / Chờ xử lý" và "Trả hàng hoàn tiền" trống ở cả 6 kỳ lúc 09:30, không có link, nên chưa đọc được nhóm trạng thái.
- Sản phẩm bán chạy, ô Top: Top 10, Top 30, Top 50.
- ~~Doanh thu trừ đơn hủy~~ **Sai, đã đối lại trưa 24/12, xem đoạn dưới.** Kỳ Hôm qua (23/12) Tổng quan ghi 98 đơn; danh sách đơn lọc ngày tạo 23/12 có 104 đơn, trong đó 6 đơn hủy. 104 − 6 = 98 chỉ là trùng số.

**Báo cáo Đơn hàng → Theo trạng thái.**

- Chế độ "Xem chi tiết các trạng thái", 18 cột: Mới, Chờ xác nhận, Đang xác nhận, Đã xác nhận, Hết hàng, Đổi kho hàng, Đang đóng gói, Đã đóng gói, Chờ thu gom, Đang chuyển, Thành công, Thất bại, Khách hủy, Hệ thống hủy, HVC hủy, Đang hoàn, Xác nhận hoàn, Đã hoàn.
- Tab Kho hàng: cột Kho hàng, Tổng Đơn, rồi các cột trạng thái; dòng Tổng và một dòng cho kho "Elimaz".
- Mục "Chú ý" cuối trang, chép nguyên ý:
  - Báo cáo chỉ tính đơn hàng loại Chuyển hàng tận nhà và Đặt trước, không tính đơn mua tại quầy và đơn trả.
  - Doanh thu = Tổng (đã trừ chiết khấu) − (Khách hủy + Hệ thống hủy + HVC hủy đơn + Đang hoàn + Đã hoàn).
  - Xác nhận (rút gọn) = Mới + Chờ xác nhận + Đang xác nhận.
  - Đóng gói (rút gọn) = Đã xác nhận + Đang đóng gói + Đã đóng gói + Đổi kho hàng.
  - Đang chuyển (rút gọn) = Chờ thu gom + Đang chuyển.
  - Hủy (rút gọn) = Hết hàng + Khách hủy + Hệ thống hủy + HVC hủy đơn.
  - Chuyển hoàn (rút gọn) = Đang hoàn + Xác nhận hoàn + Đã hoàn.
  - Số đang chuyển ở báo cáo này không khớp số đang chuyển ở danh sách, vì đơn Đang hoàn và Xác nhận hoàn được xếp vào cột Chuyển hoàn để đánh giá tỷ lệ hoàn hủy.

**Cửa hàng.** Menu Cài đặt có 14 mục: Nhân viên, Cài đặt chung, Bán hàng và XNK, Đơn hàng và vận chuyển, Cài đặt nhãn, Mẫu in, Gửi Zalo, Gửi email, Gửi SMS, Thanh toán, Chi nhánh, Đại lý, Hạn sử dụng, Business Tools. Không có mục danh sách cửa hàng. Chi nhánh: bảng ID, Mã, Tên, Người tạo, Ngày tạo, 0 dòng. Chỗ tạo cửa hàng chưa tìm thấy.

## Đối số trưa 24/12/2026 (chỉ xem)

- **4 loại đơn của Tổng quan** (`type` 1, 3, 17, 20; mở ô Loại ở danh sách đơn): Giao hàng tận nhà, Đặt trước, Đền bù mất hàng, Đơn gửi hàng mẫu. Ô Loại có 11 lựa chọn: Giao hàng tận nhà, Mua tại quầy, Đặt trước, Đổi quà, Xin báo giá, Đổi trả sản phẩm, Khách trả lại hàng, Hàng chuyển kho, Đơn hoàn một phần, Đền bù mất hàng, Đơn gửi hàng mẫu.
- **Số đơn ở bảng Tổng quan = mọi đơn 4 loại tạo trong kỳ, không trừ hủy, không trừ hoàn.** Ngày 23/12: Tổng quan 98; danh sách đơn 4 loại tạo 23/12: 98; mọi loại: 104. Tháng 11: số ở Tổng quan lệch 1 so với danh sách đơn 4 loại tạo trong tháng; trong danh sách đó, đơn hủy (Khách hủy, Hệ thống hủy, HVC hủy) và đơn hoàn (Đang hoàn, Xác nhận hoàn, Đã hoàn) cộng lại hơn một nghìn đơn, nên chắc chắn không bị trừ. Chưa cộng tay được tiền doanh thu.
- **Ô "Đơn mới / Chờ xử lý"** vẫn trống ở kỳ 2 ngày và 7 ngày, trong khi tab Xác nhận của danh sách đơn có 16 đơn, các đơn đầu là Chờ xác nhận tạo ngày 20 đến 22/12. Vậy ô này không đếm Chờ xác nhận. Sáng 08:40 ô có số lúc còn đơn Mới.
- **Ô "Trả hàng hoàn tiền"** trống ở mọi kỳ.

## Chốt số Tổng quan, trưa 24/12/2026 (chỉ xem)

Cách kiểm: đọc số trên Tổng quan, rồi so với báo cáo Đơn hàng → Theo trạng thái (chế độ chi tiết, lọc Ngày tạo) và danh sách đơn lọc 4 loại đơn, cùng khoảng ngày.

- **Tiền doanh thu bảng Kênh bán.** Kỳ Hôm qua và kỳ Tháng trước: doanh thu ở Tổng quan = tổng tiền mọi cột trạng thái của báo cáo, kể cả Khách hủy, Hệ thống hủy, HVC hủy, Đang hoàn, Xác nhận hoàn, Đã hoàn. Khớp từng đồng ở cả hai kỳ.
- **Kỳ của bảng Kênh bán.** "7 ngày" xem ngày 24/12 = số đơn của danh sách đơn tạo 18 đến 24/12 (7 ngày lịch).
- **Khối Đơn hàng, ba kỳ:**
  - Hôm qua (23/12): ô Đang đóng gói = cột Đã xác nhận của báo cáo; ô Đang chuyển = Chờ thu gom + Đang chuyển; ô Đơn hoàn hủy = ba cột hủy; ô Đơn mới trống, báo cáo cũng không có đơn Mới.
  - 7 ngày: bốn ô bằng đúng báo cáo của 17 đến 24/12 (8 ngày lịch): Mới; Đã xác nhận; Chờ thu gom + Đang chuyển; ba cột hủy + ba cột hoàn. 14 đơn Chờ xác nhận trong khoảng này không nằm trong ô nào.
  - 2 ngày: bằng danh sách đơn tạo 22 đến 24/12 (lệch 1 đơn ở hai ô, do đơn đổi trạng thái trong lúc xem).
  - Hôm nay: chỉ gồm đơn tạo hôm nay.
- **Link của các ô lệch với số.** Link ô Đơn mới lọc `statuses` 54, 55, 56 (Mới, Đang xác nhận, Đã xác nhận) và ngày 23 đến 24/12 cho kỳ 2 ngày: ô ghi 1, bấm ra 33 đơn. Link ô Đang đóng gói lọc 42, 40, 73, không có Đã xác nhận: ô ghi 78, bấm ra 0 đơn. Con số mới là cái đúng với báo cáo.
- **Báo cáo theo trạng thái, số tiền dưới cột Tổng Đơn.** Tháng 11: bằng tiền của các cột Chờ thu gom + Đang chuyển + Thành công (các cột xác nhận, đóng gói, thất bại đều 0), tức đã trừ cả Hết hàng và Xác nhận hoàn, dù mục Chú ý không nhắc hai cột này.
- **Trả hàng hoàn tiền.** Tài liệu hướng dẫn của Nhanh có mục "Trả hàng hoàn tiền đơn sàn" (Kênh bán → Tài chính sàn TMĐT); tài liệu API ghi chỉ hỗ trợ Shopee, TikTok, Lazada.

## Đối số 25/12: Lợi nhuận và Sản phẩm bán chạy ở Tổng quan

Mở bằng trình duyệt, chỉ xem. Không ghi số của shop ở đây.

- **Lợi nhuận.** Kỳ Tháng trước (01 đến 30/11): Lợi nhuận và Doanh thu ở Tổng quan **không** bằng báo cáo Doanh thu → Theo thời gian cùng kỳ, Tổng quan lớn hơn nhiều. Lý do nhìn thấy được: Tổng quan tính trên đơn tạo trong kỳ, báo cáo tính trên đơn giao xong trong kỳ. Đơn chưa xuất kho vẫn được trừ giá vốn: xem lại 25/12, kênh API kỳ Hôm nay có đúng một đơn đang ở trạng thái Mới, Lợi nhuận nhỏ hơn Doanh thu. Kênh Admin cùng kỳ có Lợi nhuận lớn hơn Doanh thu (%DT trên 100%); cùng ngày có đơn trả hàng, **đoán** là do đơn trả, chưa kiểm. %DT vẫn là Lợi nhuận chia Doanh thu.
- **Sản phẩm bán chạy.** Kỳ 7 ngày so với báo cáo Bán chạy nhất 19 đến 25/12: hai mã khớp cả số lượng lẫn doanh thu, các mã khác ở Tổng quan nhỉnh hơn vài cái. Kết luận: cùng tính trên **hàng đã xuất, tức đơn Thành công**, không phải đơn tạo trong kỳ. Phần nhỉnh hơn có thể do "7 ngày" ở khối này tính thêm một ngày như khối Đơn hàng: **đoán, chưa kiểm**.
- **% so kỳ trước** khi kỳ này bằng 0 là −100%. Kênh không có số vẫn có dòng ở kỳ Hôm nay.

## Đối số 25/12: đổi hàng và đơn bị đảo ở báo cáo Doanh thu (chỉ xem)

Chủ shop quyết: CRM tính như Nhanh. Cách kiểm: mở báo cáo Doanh thu → Theo thời gian, bấm số ngày 16 và 17/12 để sang báo cáo Đơn hàng → Đơn thành công, đọc điều kiện lọc trong link từng ô, rồi mở danh sách đơn cùng điều kiện. Không ghi số và mã đơn của shop.

- **Đã đối số, khớp từng đồng cả hai ngày:** Doanh thu = Tổng bán − Tổng trả − Chiết khấu, và bằng cột Doanh thu của báo cáo Theo thời gian. Tổng trả đã trừ chiết khấu của món trả.
- **Hàng bán** (đọc từ link): đơn loại Giao hàng tận nhà, Đặt trước, Đơn gửi hàng mẫu, **đang** ở Thành công, theo ngày giao. **Hàng trả:** loại Khách trả lại hàng, Đơn hoàn một phần, ở Thành công hoặc Đã hoàn.
- **Đổi hàng, đã đối bằng một ca thật:** nhân viên lập một phiếu Khách trả lại hàng cho món cũ và một đơn Giao hàng tận nhà cho món mới, nguồn đơn tên "Đổi_Trả". Cả hai cùng nằm trong danh sách của ngày đó, nên báo cáo **tính cả hai vế**: đổi món đắt hơn thì doanh thu tăng phần chênh lệch. Shop không có đơn loại Đổi trả sản phẩm nào tạo trong năm 2025 và 2026.
- **Đơn giao xong rồi bị đảo, mới suy ra, chưa đối bằng ca thật:** báo cáo chỉ lấy đơn đang Thành công, nên đơn đã rời Thành công thì không còn được tính. Đọc lịch trình 83 đơn (phần lớn là đơn hoàn), không đơn nào từng Thành công rồi đổi trạng thái.
- Cột Đơn đặt lấy 5 loại đơn: Giao hàng tận nhà, Đặt trước, Đền bù mất hàng, Khách trả lại hàng (trừ đi), Đơn gửi hàng mẫu.
- **Cột Đơn đặt, số thật khác chú thích của Nhanh** (28/12, đối trọn tháng 11 và 01–27/12, khớp từng đồng): Đơn đặt = tiền đơn tạo trong kỳ **đã trừ chiết khấu**, **không gồm Thất bại**, hủy, chuyển hoàn, rồi trừ phiếu khách trả theo **ngày tạo phiếu**, kể cả phiếu chưa nhận hàng. Chú thích của Nhanh lại kể cả Thất bại.
- **Kênh bán và nguồn, cột Doanh thu** (28/12, đối trọn tháng 11): Nhanh trừ thêm phiếu khách trả. Nhóm cột "Doanh thu + Trả" (đang tắt) là số chưa trừ. Lọc theo ngày của Nhanh chỉ có hai lựa chọn, Ngày tạo đơn và Ngày thành công: Đơn tạo trừ mọi phiếu chưa hủy, Đơn thành công chỉ trừ phiếu đã Thành công (đối cả hai lựa chọn, khớp từng đồng). Nhanh xếp phiếu trả vào kênh Admin với nguồn của phiếu; số đơn không đổi. Báo cáo này không tính đơn Hết hàng vào Hoàn hủy, dù báo cáo Trạng thái có tính vào Hủy.
- Mở nhiều đơn liên tiếp quá nhanh thì Nhanh trả lỗi 429; mở chậm từng đơn.
