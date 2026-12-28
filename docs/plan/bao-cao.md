# Plan module Báo cáo

Trạng thái: **chủ shop đã duyệt plan 24/12/2026** (bản 1, 23/12/2026). Nội dung của Nhanh: `docs/luong-nhanh/tong-quan-bao-cao.md`. Giao diện: `DESIGN.md`. Quy ước chung: `docs/plan/tong.md`. Sáu mẫu sổ kế toán: `docs/plan/ke-toan.md`.

**Mục tiêu:** xem bán được bao nhiêu, lãi bao nhiêu, mẫu nào chạy, kho còn gì, trong bất kỳ khoảng ngày nào.

**Phạm vi luồng chính** (chủ shop chốt 20/12): 4 nhóm báo cáo ở việc 2 đến 5. Phần còn lại vẫn hiện, có ổ khóa.

**Chủ shop 23/12 (tối):** luồng nghiệp vụ báo cáo giống Nhanh, rà kỹ; CRM chỉ khác ở UI/UX (đẹp, gọn, linh hoạt, trực quan). Đã mở lại bốn báo cáo chính trên Nhanh và sửa mục "Hiện gì" của việc 2 đến 5 theo đúng những gì thấy; bằng chứng ở `docs/luong-nhanh/tong-quan-bao-cao.md`, mục "Bốn báo cáo chính". Rà thêm sáng 24/12: tab Nhân viên và Kênh bán của báo cáo trạng thái, các lựa chọn của ô Lọc theo ngày và Chế độ hiển thị (đã ghi ở việc 3). Rà tiếp 24/12 (lần hai): chế độ "Xem chi tiết các trạng thái", tab Kho hàng, mục Chú ý cuối trang (đã ghi ở việc 3). Chưa rà: nút Tùy chỉnh hiển thị, các báo cáo đang khóa.

## Tiến độ

Phần A, dữ liệu giả:

- [x] 1. Trang danh sách báo cáo và khung chung của một báo cáo
- [x] 2. Doanh thu theo thời gian
- [x] 3. Đơn hàng theo trạng thái, theo kênh bán
- [x] 4. Sản phẩm bán chạy
- [x] 5. Tồn kho theo sản phẩm
- [ ] 6. Tự kiểm → chủ shop chốt giao diện

Phần B:

- [ ] 7. Nối API thật

**Để sau, đang khóa:**

- [ ] 8. Xuất Excel, In báo cáo
- [ ] 9. Hãng vận chuyển, Tỷ lệ chiết khấu, Xuất nhập tồn (máy chủ đã có số)
- [ ] 10. Các báo cáo máy chủ chưa có số

## Từng mục của Nhanh: làm hay khóa

| Nhóm của Nhanh | Làm | Khóa |
|---|---|---|
| Doanh thu | Theo thời gian | Theo cửa hàng, nhân viên, phòng ban, chỉ tiêu, danh mục, sản phẩm, khách hàng, thương hiệu |
| Đơn hàng | Theo trạng thái; theo kênh bán và nguồn | Đơn tạo theo thời gian, đơn thành công, giá trị đơn, danh mục, sản phẩm, địa điểm, lý do hủy, nhân viên xử lý, UTM, tiền đối soát, hãng vận chuyển |
| Kho | Tồn theo trạng thái | Xuất nhập tồn theo sản phẩm, Chi tiết sản phẩm xuất nhập kho |
| Sản phẩm | Bán chạy | Tốc độ bán, danh mục theo cửa hàng, khoảng giá, theo ngày, theo thuộc tính |
| Khách hàng | | Cả nhóm |
| Khuyến mại | | Tỷ lệ chiết khấu, bảng giá |
| Bán lẻ, Bán sỉ, Zalo, SMS | | Cả nhóm |
| Sổ kế toán | Xem `ke-toan.md` | |

Mọi báo cáo: Xuất dữ liệu, In báo cáo đều khóa. Không mục nào bị bỏ.

---

## Việc 1. Trang danh sách và khung chung

**Mở từ đâu:** menu trái "Báo cáo".

**Hiện gì:**
- Các báo cáo chia nhóm như Nhanh: Doanh thu, Đơn hàng, Kho, Sản phẩm, Khách hàng, Khuyến mại, Sổ kế toán. Báo cáo làm được đứng trước; báo cáo khóa chữ mờ, có ổ khóa.
- **Khung chung của mọi báo cáo:** tên; bộ lọc (khoảng ngày, kho); biểu đồ nếu có; bảng có dòng Tổng cộng đứng yên; nút Xuất dữ liệu, In báo cáo (khóa); nút Cột.

**Bấm từng bước:** bấm một báo cáo → mở → đổi ngày → bảng đổi ngay. Khoảng ngày giữ nguyên khi sang báo cáo khác.

**Khóa gì:** các báo cáo ở việc 8, 9, 10.

**Khi lỗi:** khoảng ngày quá dài thì máy chủ chạy nền → hiện "Đang tính, sẽ báo khi xong", vẫn làm việc khác được. Không có quyền → báo cáo đó ẩn. Bỏ chọn ngày → dùng 7 ngày gần nhất.

**API và cách kiểm:** `getSalesReportFilters`, `createSalesReportRun`, `getSalesReportRun`. Kiểm: 1 ngày, 1 năm, không có số, 375px.

## Việc 2. Doanh thu theo thời gian

**Mở từ đâu:** Báo cáo → Doanh thu → Theo thời gian.

**Hiện gì,** đúng như Nhanh (xem lại tối 23/12):
- Bộ lọc: Hiển thị (theo ngày, theo tháng), Khoảng ngày, Kho hàng; Thương hiệu, Danh mục (khóa).
- Biểu đồ: cột Đơn thành công, đường Lợi nhuận; cột Bán lẻ, Bán sỉ có chỗ trong chú thích nhưng khóa.
- Bảng 19 cột theo thứ tự của Nhanh: #, Thời gian, Đơn đặt, VAT (khóa), Đơn đặt + VAT (khóa), Đơn thành công, Bán lẻ (khóa), Bán sỉ (khóa), BHMR (khóa), Phí trả hàng, Doanh số, Chiết khấu, Tiêu điểm (khóa), Doanh thu, VAT (khóa), Doanh thu + VAT (khóa), Doanh thu dự kiến (khóa), Giá vốn, Lợi nhuận. Mặc định hiện như Nhanh: Đơn thành công, Phí trả hàng, Chiết khấu, Doanh thu, Giá vốn, Lợi nhuận. Doanh thu, Giá vốn, Lợi nhuận không ẩn được.
- Ba dòng đầu bảng đứng yên: Tổng, Trung bình, Tỷ lệ / Tổng; rồi mỗi ngày (hoặc tháng) một dòng.
- Chú thích cách tính ngay dưới bảng, chép của Nhanh: các cột bán đã trừ đơn trả hàng, chưa trừ chiết khấu; Doanh thu = Đơn thành công − Chiết khấu; Lợi nhuận = Doanh thu − giá vốn của hàng đã xuất kho + Phí trả hàng; **Đơn đặt theo số thật của Nhanh (chủ shop 28/12, thay chú thích chép của Nhanh):** đơn tạo trong kỳ ở các trạng thái Mới, Chờ xác nhận, Đã xác nhận, Đang đóng gói, Đã đóng gói, Chờ thu gom, Đang chuyển, Thành công, Hết hàng, không gồm Thất bại; đã trừ chiết khấu và hàng khách trả theo ngày tạo phiếu trả (Nhanh còn kể "Đang xác nhận"; CRM không có trạng thái này, chủ shop 24/12).

**Bấm từng bước:** chọn khoảng ngày, chọn xem theo ngày hay tháng → bấm một ngày → danh sách đơn của ngày đó.

**Khóa gì:** các cột đã ghi; cột Phí trả hàng đã mở 27/12, khi Đơn hàng PR 6 gộp; tab Theo cửa hàng, nhân viên, phòng ban, chỉ tiêu, danh mục, sản phẩm, khách hàng, thương hiệu.

**Khi lỗi:** có đơn thiếu giá vốn → ghi "n dòng chưa có giá vốn" cạnh Lợi nhuận.

**API và cách kiểm:** `getSalesOrdersReport` nhóm theo ngày có số đơn, tiền hàng, đơn đã giao. **Thiếu:** chiết khấu, giá vốn, lợi nhuận, phí trả hàng theo ngày; gộp theo tháng (việc 7). Kiểm: tổng của bảng bằng tổng các đơn mở ra; đơn giao sang tháng sau.

## Việc 3. Đơn hàng theo trạng thái, theo kênh bán

**Mở từ đâu:** Báo cáo → Đơn hàng → Trạng thái, hoặc Kênh bán và nguồn.

**Hiện gì:**
- **Trạng thái:** tab Thời gian, Kho hàng, Nhân viên, Kênh bán. Bộ lọc như Nhanh: Hiển thị, Khoảng ngày, Kho hàng, Lọc theo ngày (mặc định Ngày tạo), Chế độ hiển thị. Cột Xác nhận, Đóng gói, Đang chuyển, Thất bại, Thành công, Hủy, Chuyển hoàn, Tổng; **mỗi ô hai dòng: số đơn kèm % của dòng, và số tiền**. Ba dòng đầu đứng yên: Tổng, Trung bình, %. Trên bảng có khối Lưu ý của Nhanh (đơn nằm lâu ở xác nhận, đóng gói; đơn gửi hãng lâu chưa xong), đóng được. Lọc theo ngày có ba lựa chọn: Ngày tạo, Ngày gửi hãng vận chuyển, Ngày giao hàng. Chế độ hiển thị có hai: Xem rút gọn các trạng thái (mặc định, là các cột trên), Xem chi tiết các trạng thái. **Chế độ chi tiết** (xem 24/12): **CRM hiện 17 cột, không có cột "Đang xác nhận"** (chủ shop 24/12: trạng thái này không dùng, CRM không có). Nhanh có 18 cột, đúng thứ tự: Mới, Chờ xác nhận, Đang xác nhận, Đã xác nhận, Hết hàng, Đổi kho hàng, Đang đóng gói, Đã đóng gói, Chờ thu gom, Đang chuyển, Thành công, Thất bại, Khách hủy, Hệ thống hủy, HVC hủy, Đang hoàn, Xác nhận hoàn, Đã hoàn. **Cột rút gọn gộp như sau** (chép từ mục Chú ý cuối trang của Nhanh): Xác nhận = Mới + Chờ xác nhận (Nhanh cộng thêm Đang xác nhận, CRM không có); Đóng gói = Đã xác nhận + Đang đóng gói + Đã đóng gói + Đổi kho hàng; Đang chuyển = Chờ thu gom + Đang chuyển; Hủy = Hết hàng + Khách hủy + Hệ thống hủy + HVC hủy; Chuyển hoàn = Đang hoàn + Xác nhận hoàn + Đã hoàn. **Luật tính của báo cáo này, theo Nhanh:** chỉ tính đơn loại Chuyển hàng tận nhà và Đặt trước, không tính đơn mua tại quầy và đơn trả (trong CRM: là đơn `order_type = ship`; không tính `exchange`, `customer_return`; CRM chưa có loại Đặt trước, Đền bù, Hàng mẫu vì ô loại đơn đang khóa); Doanh thu = Tổng (đã trừ chiết khấu) − (Khách hủy + Hệ thống hủy + HVC hủy + Đang hoàn + Đã hoàn). **Con số thật của Nhanh trừ nhiều hơn câu ghi chú này** (cộng tay tháng 11, ngày 24/12): số tiền dưới cột Tổng Đơn = tổng mọi cột − cả nhóm Hủy (gồm cả Hết hàng) − cả nhóm Chuyển hoàn (gồm cả Xác nhận hoàn), tức chỉ còn tiền của các cột Xác nhận, Đóng gói, Đang chuyển, Thành công, Thất bại. CRM tính theo con số thật; mục Chú ý cuối trang viết lại cho đúng với cách tính. Cuối trang hiện mục Chú ý ghi lại các công thức này, như Nhanh. **Tab Kho hàng** (xem 24/12): mỗi kho một dòng, thêm cột Tổng Đơn đứng ngay sau cột Kho hàng, có dòng Tổng; shop có một kho nên có một dòng. Tab Nhân viên và tab Kênh bán (xem sáng 24/12): cùng bộ lọc và cùng các cột, chỉ đổi cột đầu thành Nhân viên, hoặc Kênh bán (mỗi dòng một nguồn đơn); tab Kênh bán có thêm nút Cột.
- **Kênh bán và nguồn:** bộ lọc như Nhanh: Lọc theo ngày (mặc định Ngày tạo đơn), Thời gian, Kho hàng, Kênh bán hàng, Fanpage, Nguồn đơn hàng. Bốn nhóm cột: Đơn tạo, Đơn hoàn hủy, Đơn tạo − Hoàn hủy, Đơn thành công; mỗi nhóm có Đơn, %, Doanh thu, VAT (khóa), Doanh thu + VAT (khóa), %. Cuối bảng: % và CVR (đơn thành công chia đơn tạo). Dòng Tổng ở đầu; mở một kênh ra từng nguồn đơn. **Doanh thu của Đơn tạo, Đơn tạo − Hoàn hủy, Đơn thành công trừ hàng khách trả như Nhanh (chủ shop 28/12);** tiền trừ về kênh và nguồn của đơn gốc (Nhanh dồn vào kênh Admin), lọc theo Ngày gửi hãng thì không trừ. **Tùy chỉnh hiển thị của Nhanh (mở xem 24/12, không bấm Lưu):** cột luôn hiện, không tắt được: Kênh bán, tên bốn nhóm, và trong mỗi nhóm Đơn, %, Doanh thu, % của doanh thu; cuối bảng % và CVR. Shop đang bật thêm: Nguồn, VAT, Doanh thu + VAT. Shop đang tắt: SP, TB SP/Đơn, Giá trị TB, Chiết khấu và % của nó, Giá vốn, Lợi nhuận (trong các nhóm), và nhóm thứ năm "Doanh thu + Trả" (Đơn tạo, Đơn thành công). CRM: nút Cột liệt kê đủ như Nhanh; các cột shop đang tắt thì hiện có ổ khóa.

**Bấm từng bước:** bấm một ô số → danh sách đúng các đơn đó → bấm đơn mở chi tiết.

**Khóa gì:** đơn tạo theo thời gian, đơn thành công, giá trị đơn, danh mục, sản phẩm, địa điểm, lý do hủy, nhân viên xử lý, UTM, tiền đối soát.

**Khi lỗi:** như việc 1.

**API và cách kiểm:** `getSalesOrdersReport` nhóm theo trạng thái, kênh, nguồn, nhân viên; `listSalesOrdersDrilldown` ra danh sách đơn. Thiếu: bảng hai chiều (trạng thái × ngày, × nhân viên, × kênh). Kiểm: số ở ô bằng số đơn mở ra.

## Việc 4. Sản phẩm bán chạy

**Mở từ đâu:** Báo cáo → Sản phẩm → Bán chạy.

**Hiện gì,** đúng như Nhanh (xem lại tối 23/12): tab Bộ lọc; Báo cáo đã lưu (khóa). Bộ lọc: Ngày, Kho hàng, Kiểu xuất kho (khóa), Sản phẩm, Danh mục, ô tích Sản phẩm cha (gộp theo sản phẩm thay vì từng màu, size). Bảng: #, Sản phẩm, Ảnh, Tồn, SL bán, Tổng bán, Tổng trả, Chiết khấu, Doanh thu, VAT (khóa), Doanh thu + VAT (khóa), Lợi nhuận; sắp xếp được theo SL bán, Chiết khấu, Doanh thu, Lợi nhuận. Chú thích dưới bảng, chép của Nhanh: Tổng bán = số lượng xuất × giá bán; Tổng trả = số lượng nhập lại × giá bán; Doanh số = Tổng bán − Tổng trả; Doanh thu = Doanh số − chiết khấu. Nhanh tính trên hàng đã xuất kho, tức đơn Thành công, và hàng khách trả. **Khác bản 16/12:** nút chọn "Đơn lên, chưa hủy" và cột Số đơn không có trên Nhanh. Theo lời chủ shop tối 23/12 (nghiệp vụ giống Nhanh) thì không làm; chủ shop muốn giữ thì nói lại.

**Bấm từng bước:** đổi kỳ, đổi cách xem → bấm sản phẩm mở chi tiết.

**Khóa gì:** tốc độ bán, danh mục theo cửa hàng, khoảng giá, theo ngày, theo thuộc tính.

**Khi lỗi:** không có quyền xem kho → ẩn cột Tồn.

**API và cách kiểm:** `getSalesBestSellers` đã có; phải kiểm lại nó có đủ Tổng bán, Tổng trả, Chiết khấu, Lợi nhuận theo cách tính của Nhanh không (việc 7). Kiểm: tên dài, sản phẩm bán nhiều nhưng hết hàng, sản phẩm bị trả nhiều.

## Việc 5. Tồn kho theo sản phẩm

**Mở từ đâu:** Báo cáo → Kho → Tồn theo trạng thái.

**Hiện gì,** đúng như Nhanh (xem lại tối 23/12): bộ lọc Kho hàng, Nhà cung cấp (khóa), Sản phẩm, Tồn kho. Bảng, mỗi màu, size một dòng: #, Sản phẩm, Tồn, Tạm giữ, Đang giao hàng, Có thể bán, Giá vốn (= giá vốn × Có thể bán), Giá bán (= giá bán × Có thể bán). Dòng Tổng ở đầu, có nút "Hiển thị tổng tất cả các trang". 100 dòng một trang. Nhanh chỉ có số hiện tại, không có ô chọn ngày; xem số của một ngày đã qua là phần CRM có thêm (máy chủ đã có). **Chờ quyết:** chưa có lời chủ shop cho ô chọn ngày này; tạm làm theo Nhanh, không có ô chọn ngày, chỉ số hiện tại.

**Lọc Tồn kho** (xem lại 25/12, chủ shop chọn theo Nhanh): "Tồn kho" (mặc định) là mọi dòng, kể cả dòng mọi ngăn bằng 0; "Còn tồn" là Tồn khác 0, gồm số âm; "Còn có thể bán" là Có thể bán khác 0, gồm số âm. Không có "Hết hàng", không có "Âm". Có thể bán ≤ 0 thì để trống ô Giá vốn, Giá bán và không cộng vào Tổng. CRM còn khác Nhanh một chỗ: mã chưa từng nhập, xuất kho chưa có dòng tồn nên không hiện, kể cả ở mức "Tồn kho".

**Bấm từng bước:** đổi bộ lọc → bảng đổi. Bấm sản phẩm → mở chi tiết, tab Tồn kho. (Bước "chọn ngày → số cuối ngày đó" chỉ thêm khi chủ shop đồng ý ô chọn ngày.)

**Khóa gì:** xuất nhập tồn (việc 9). Hai cột giá trị Giá vốn, Giá bán là cột chính trên Nhanh nên làm; người thiếu quyền xem giá nhập thì ẩn cột Giá vốn.

**Khi lỗi:** như việc 1. Nếu sau này có ô chọn ngày: ngày trước khi CRM bắt đầu lưu → "Chưa có số của ngày này", ghi rõ ngày sớm nhất xem được.

**API và cách kiểm:** `getInventoryStock`: đủ; ô tìm hiện chỉ nhận đầu mã sản phẩm, muốn tìm theo tên thì bổ sung ở việc 7. Kiểm: tồn âm, hơn 1 trang (ngày chưa có số: chỉ khi có ô chọn ngày).

## Việc 6. Tự kiểm

Dữ liệu giả, ở 1512, 768 và 375: mỗi báo cáo thử 1 ngày, 30 ngày, không có số; cộng tay một bảng nhỏ so với dòng Tổng cộng.

## Việc 7. Nối API thật

- Doanh thu theo ngày, tháng: thêm chiết khấu, giá vốn, lợi nhuận, phí trả hàng.
- Bảng trạng thái hai chiều. Tìm tồn kho theo tên.
- **Lưu giá vốn lúc xuất kho** cho từng dòng hàng của đơn Thành công, báo cáo lấy số đó thay cho giá vốn hiện tại (xem Chưa rõ).
- Vùng tiền: viết test trước, agent `reviewer` ĐẠT rồi mới commit. So một tháng với báo cáo của Nhanh trước khi tin số.

---

## Việc 8 (khóa, để sau). Xuất Excel, In báo cáo

**Mở từ đâu:** nút Xuất dữ liệu ở mỗi báo cáo. **Hiện gì:** danh sách tệp đã xuất: báo cáo, kỳ, người tạo, trạng thái, hạn tải.

**Bấm từng bước:** Xuất dữ liệu → máy làm tệp chạy nền → toast khi xong → Tải. **Khóa gì:** In báo cáo. **Khi lỗi:** tệp hết hạn → nút Xuất lại. Không có quyền xuất → nút đó ẩn (chủ shop 23/12, `phan-quyen.md`).

**API và cách kiểm:** `createSalesReportRun`, `listSalesReportRuns`, `getSalesReportRunFile`, `createInventoryReportRun`, `listInventoryReportRuns`, `getInventoryReportRunFile`: đủ. Kiểm: tệp 10.000 dòng.

## Việc 9 (khóa, để sau). Ba báo cáo máy chủ đã có số

Màn dùng khung ở việc 1, chỉ khác bảng.

| Báo cáo | Cột có sẵn | API |
|---|---|---|
| Đơn hàng → Hãng vận chuyển | Tổng đơn, Đang chuyển, Thất bại, Thành công, Chuyển hoàn, Hủy, % thành công, Tổng cước, Cước trung bình, Thu hộ. Khóa: doanh thu, giá vốn, lợi nhuận | `getSalesCarriersReport` |
| Khuyến mại → Tỷ lệ chiết khấu | Loại (mã giảm giá, chiến dịch, giảm tay), Tên, Số đơn, Tiền hàng, Tiền giảm, %, Giảm trung bình | `getSalesDiscountsReport` |
| Kho → Xuất nhập tồn | Đầu kỳ, Nhập, Hàng trả về, Bán, Xuất khác, Bù trừ, Cuối kỳ, Lỗi cuối kỳ. Khóa: giá vốn, thành tiền | `getInventoryMovements` |

**Khi lỗi, cách kiểm:** như việc 1; đầu kỳ + nhập − xuất phải bằng cuối kỳ.

## Việc 10 (khóa, để sau). Báo cáo máy chủ chưa có số

Doanh thu theo cửa hàng, nhân viên, phòng ban, chỉ tiêu, danh mục, sản phẩm, khách hàng, thương hiệu; đơn theo địa điểm, giá trị, UTM, lý do hủy; tốc độ bán, khoảng giá, thuộc tính; toàn bộ nhóm Khách hàng; Chi tiết sản phẩm xuất nhập kho; Khuyến mại theo bảng giá; Bán lẻ, Bán sỉ, Zalo, SMS. Cột đã chép ở `docs/luong-nhanh/tong-quan-bao-cao.md`; các báo cáo ghi
"Chưa mở xem" ở đó thì phải xem Nhanh trước khi làm.

## Chưa rõ

| Điều chưa rõ | Tạm làm |
|---|---|
| Nhanh tính "Doanh số" và "Doanh thu" khác nhau thế nào | **Đã xem Nhanh tối 23/12:** Doanh số = bán trừ trả, chưa trừ chiết khấu; Doanh thu = Doanh số trừ chiết khấu. Số tháng 12 trên Nhanh: Đơn thành công − Chiết khấu = Doanh thu, Doanh thu − Giá vốn = Lợi nhuận, khớp tới từng đồng |
| Đơn thành công tính theo ngày lên đơn hay ngày giao xong | Theo ngày giao xong như Nhanh, không thêm nút chọn. Nhanh: báo cáo doanh thu tính trên phiếu xuất kho, mà phiếu sinh lúc đơn Thành công (`docs/luong-nhanh/kho-hang.md`), tức theo ngày giao xong; báo cáo đơn hàng có ô Lọc theo ngày (Ngày tạo, Ngày gửi hãng vận chuyển, Ngày giao hàng), mặc định Ngày tạo |
| CRM chưa có bán sỉ, bán tại quầy | Cột Bán lẻ, Bán sỉ hiện nhưng khóa cho tới khi có màn bán tại quầy |
| Báo cáo cũ của Nhanh có cần mang sang không | **Chủ shop 23/12:** không mang. Nhưng luồng, nghiệp vụ báo cáo và UI/UX phải giống Nhanh, **quan trọng**: báo cáo nào còn ghi "Chưa mở xem" thì xem Nhanh trước khi dựng. Nhắc lại tối 23/12: luồng nghiệp vụ giống Nhanh, rà kỹ; CRM chỉ khác ở UI/UX: đẹp, gọn, linh hoạt, trực quan |
| Giá vốn dùng để tính Lợi nhuận | Nhanh lấy giá vốn ghi trên phiếu xuất lúc bán (phiếu có sẵn dòng Lợi nhuận). CRM đang lấy giá vốn hiện tại, sửa giá vốn thì lợi nhuận cũ đổi theo. Chủ shop 23/12 (tối): nghiệp vụ báo cáo giống Nhanh, nên **phải lưu giá vốn lúc xuất kho** thì Lợi nhuận mới đúng kiểu Nhanh: việc máy chủ, vùng tiền, làm ở việc 7 |

## Rà 24/12: đã chốt và còn chờ

Chỗ nào ở trên còn ghi "chờ quyết" thì đáp án nằm ở đây. Căn cứ ghi trong ngoặc: Nhanh (đã xem), luật (luật chủ shop đã chốt), kỹ thuật (phiên rà tự chốt, không đổi thứ chủ shop thấy).

**Đã chốt:**
- **Ô chọn ngày của Tồn kho theo sản phẩm (việc 5):** không làm, vì Nhanh không có (luật: không thêm thứ ngoài Nhanh).
- **Lợi nhuận ở Tổng quan và ở báo cáo Doanh thu:** xem mục cùng tên ở `tong-quan.md`.

**Còn chờ chủ shop:** không.
