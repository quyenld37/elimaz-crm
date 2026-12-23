# Plan module Báo cáo

Trạng thái: **chờ chủ shop duyệt** (bản 1, 23/12/2026). Nội dung của Nhanh: `docs/luong-nhanh/tong-quan-bao-cao.md`. Giao diện: `DESIGN.md`. Quy ước chung: `docs/plan/tong.md`. Sáu mẫu sổ kế toán: `docs/plan/ke-toan.md`.

**Mục tiêu:** xem bán được bao nhiêu, lãi bao nhiêu, mẫu nào chạy, kho còn gì, trong bất kỳ khoảng ngày nào.

**Phạm vi luồng chính** (chủ shop chốt 20/12): 4 nhóm báo cáo ở việc 2 đến 5. Phần còn lại vẫn hiện, có ổ khóa.

## Tiến độ

Phần A, dữ liệu giả:

- [ ] 1. Trang danh sách báo cáo và khung chung của một báo cáo
- [ ] 2. Doanh thu theo thời gian
- [ ] 3. Đơn hàng theo trạng thái, theo kênh bán
- [ ] 4. Sản phẩm bán chạy
- [ ] 5. Tồn kho theo sản phẩm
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

**Hiện gì:** biểu đồ cột và bảng theo ngày hoặc theo tháng. Cột theo thứ tự của Nhanh: Đơn đặt, VAT (khóa), Đơn thành công, Bán lẻ, Bán sỉ, Bảo hiểm mở rộng (khóa), Phí trả hàng, Doanh số, Chiết khấu, Tiêu điểm (khóa), Doanh thu, VAT (khóa), Dự kiến (khóa), Giá vốn, Lợi nhuận.

**Bấm từng bước:** chọn khoảng ngày, chọn xem theo ngày hay tháng → bấm một ngày → danh sách đơn của ngày đó.

**Khóa gì:** các cột đã ghi; tab Theo cửa hàng, nhân viên, phòng ban, chỉ tiêu, danh mục, sản phẩm, khách hàng, thương hiệu.

**Khi lỗi:** có đơn thiếu giá vốn → ghi "n dòng chưa có giá vốn" cạnh Lợi nhuận.

**API và cách kiểm:** `getSalesOrdersReport` nhóm theo ngày có số đơn, tiền hàng, đơn đã giao. **Thiếu:** chiết khấu, giá vốn, lợi nhuận, phí trả hàng theo ngày; gộp theo tháng (việc 7). Kiểm: tổng của bảng bằng tổng các đơn mở ra; đơn giao sang tháng sau.

## Việc 3. Đơn hàng theo trạng thái, theo kênh bán

**Mở từ đâu:** Báo cáo → Đơn hàng → Trạng thái, hoặc Kênh bán và nguồn.

**Hiện gì:**
- **Trạng thái:** tab Thời gian, Kho (khóa), Nhân viên, Kênh. Cột Xác nhận, Đóng gói, Đang chuyển, Thất bại, Thành công, Hủy, Chuyển hoàn, Tổng; mỗi ô có số đơn và %.
- **Kênh bán và nguồn:** Đơn tạo; Hoàn hủy; Tạo trừ hoàn hủy; Thành công (số đơn, %, giá trị trung bình, doanh thu). Mở một kênh ra từng nguồn đơn. Khóa: số SP, chiết khấu, giá vốn, lợi nhuận theo kênh; tỷ lệ chuyển đổi.

**Bấm từng bước:** bấm một ô số → danh sách đúng các đơn đó → bấm đơn mở chi tiết.

**Khóa gì:** đơn tạo theo thời gian, đơn thành công, giá trị đơn, danh mục, sản phẩm, địa điểm, lý do hủy, nhân viên xử lý, UTM, tiền đối soát.

**Khi lỗi:** như việc 1.

**API và cách kiểm:** `getSalesOrdersReport` nhóm theo trạng thái, kênh, nguồn, nhân viên; `listSalesOrdersDrilldown` ra danh sách đơn. Thiếu: bảng hai chiều (trạng thái × ngày, × nhân viên, × kênh). Kiểm: số ở ô bằng số đơn mở ra.

## Việc 4. Sản phẩm bán chạy

**Mở từ đâu:** Báo cáo → Sản phẩm → Bán chạy.

**Hiện gì:** bảng: Ảnh, Sản phẩm, SL bán, Số đơn, Doanh thu, SL trả, Còn (có thể bán). Xem theo sản phẩm hoặc theo màu, size. Nút chọn "Đơn lên, chưa hủy" hoặc "Đơn thành công" (chủ shop giữ hai cách xem này, 16/12).

**Bấm từng bước:** đổi kỳ, đổi cách xem → bấm sản phẩm mở chi tiết.

**Khóa gì:** tốc độ bán, danh mục theo cửa hàng, khoảng giá, theo ngày, theo thuộc tính.

**Khi lỗi:** không có quyền xem kho → ẩn cột Còn.

**API và cách kiểm:** `getSalesBestSellers`: đủ. Kiểm: tên dài, sản phẩm bán nhiều nhưng hết hàng, sản phẩm bị trả nhiều.

## Việc 5. Tồn kho theo sản phẩm

**Mở từ đâu:** Báo cáo → Kho → Tồn theo trạng thái.

**Hiện gì:** chọn ngày (hôm nay hoặc một ngày đã qua), kho. Bảng: Mã, Sản phẩm, Màu, Size, Kho, Tồn, Đang giao hàng, Tồn trong kho, Lỗi, Tạm giữ, Có thể bán.

**Bấm từng bước:** chọn ngày → bảng ra số cuối ngày đó. Bấm sản phẩm → mở chi tiết, tab Tồn kho.

**Khóa gì:** giá trị tồn theo giá vốn; xuất nhập tồn (việc 9).

**Khi lỗi:** ngày trước khi CRM bắt đầu lưu → "Chưa có số của ngày này", ghi rõ ngày sớm nhất xem được.

**API và cách kiểm:** `getInventoryStock`: đủ; ô tìm hiện chỉ nhận đầu mã sản phẩm, muốn tìm theo tên thì bổ sung ở việc 7. Kiểm: ngày chưa có số, tồn âm, hơn 1 trang.

## Việc 6. Tự kiểm

Dữ liệu giả, ở 1512, 768 và 375: mỗi báo cáo thử 1 ngày, 30 ngày, không có số; cộng tay một bảng nhỏ so với dòng Tổng cộng.

## Việc 7. Nối API thật

- Doanh thu theo ngày, tháng: thêm chiết khấu, giá vốn, lợi nhuận, phí trả hàng.
- Bảng trạng thái hai chiều. Tìm tồn kho theo tên.
- Vùng tiền: viết test trước, agent `reviewer` ĐẠT rồi mới commit. So một tháng với báo cáo của Nhanh trước khi tin số.

---

## Việc 8 (khóa, để sau). Xuất Excel, In báo cáo

**Mở từ đâu:** nút Xuất dữ liệu ở mỗi báo cáo. **Hiện gì:** danh sách tệp đã xuất: báo cáo, kỳ, người tạo, trạng thái, hạn tải.

**Bấm từng bước:** Xuất dữ liệu → máy làm tệp chạy nền → toast khi xong → Tải. **Khóa gì:** In báo cáo. **Khi lỗi:** tệp hết hạn → nút Xuất lại. Không có quyền xuất → nút khóa, nói cần quyền gì.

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
| Nhanh tính "Doanh số" và "Doanh thu" khác nhau thế nào | Doanh số = tiền hàng của đơn thành công; Doanh thu = Doanh số trừ Chiết khấu. So với số thật trên Nhanh trước khi chốt |
| Đơn thành công tính theo ngày lên đơn hay ngày giao xong | Có nút chọn, mặc định ngày giao xong |
| CRM chưa có bán sỉ, bán tại quầy | Cột Bán lẻ, Bán sỉ hiện nhưng khóa cho tới khi có màn bán tại quầy |
| Báo cáo cũ của Nhanh có cần mang sang không | Không mang; xem số cũ trên Nhanh. **Hỏi chủ shop khi chuyển** |
