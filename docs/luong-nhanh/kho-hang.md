# Kho hàng: các màn của CRM Nhanh

Chụp từ Nhanh ngày 23/12/2026 (chỉ xem). "(0 dòng)" nghĩa là shop chưa dùng màn đó.

## Xuất nhập kho

- **Tab:** Phiếu xuất nhập kho, Sản phẩm xuất nhập kho.
- **Bộ lọc tab phiếu:** Kho hàng, ID, Loại (Nhập, Xuất), Kiểu, Ngày. Kiểu gồm: Giao hàng, Bán lẻ, Chuyển kho, Tặng kèm (Bán lẻ), Nhà cung cấp, Bán sỉ, Bù trừ kiểm kho, Khác, Bảo hành, Sửa chữa, các loại linh kiện và Combo.
- **Cột:** ID và ngày, Kho hàng, SP (số loại), SL, Tổng tiền thanh toán, Chiết khấu, Người tạo, Khách hàng, Đính kèm, Ghi chú.
- **Thêm mới:** Nhập kho, Xuất kho, Nhập excel. **Thao tác:** Xuất dữ liệu, In phiếu, Gắn nhãn, Gỡ nhãn, Xóa.
- **Menu dòng:** In phiếu, In mã vạch, In IMEI, Xuất Excel Bartender, Xóa phiếu, Sửa phiếu.
- **Cột tab sản phẩm:** ID và ngày, Kho, Mã SP cha, Tên SP cha, Mã SP, Sản phẩm, Lô, SL, Đơn vị tính, Giá, Giá vốn, Tiền hàng, Chiết khấu, Tổng tiền, Số hóa đơn VAT, Ghi chú, Người tạo, Khách.

**Chi tiết phiếu:** bảng #, Ảnh, Sản phẩm, Mã, SL, Giá, VAT, Đơn vị tính, Chiết khấu, Tổng, Ghi chú, Ảnh. Thao tác: In phiếu, Sửa phiếu, Xuất dữ liệu, Xóa phiếu. Bên phải: Nhãn, Ảnh và Upload.

## Nhập kho

- **Đầu form:** Kho hàng*, Loại nhập hàng* (Nhà cung cấp, Khác), Nhà cung cấp (có nút thêm), Nhãn (có nút thêm).
- **Sản phẩm:** ô Tìm sản phẩm (sản phẩm hoặc cân điện tử), thêm từ file Excel, công tắc "Cập nhật giá nhập sản phẩm theo giá nhập lần này". Bảng: Sản phẩm, Giá, SL, Chiết khấu (tiền hoặc %), Thành tiền, Thanh toán. Bật thêm được: Lô, Đơn vị tính, Số tồn, Tiền hàng, Đơn giá sau chiết khấu,
  VAT, Khối lượng, Ghi chú.
- **Bên phải:** Tổng tiền hàng (Chiết khấu, Số hóa đơn VAT, Ngày xuất hóa đơn, VAT), Thanh toán (Tiền mặt, Chuyển khoản), Ghi chú.
- **Chân:** lưu xong thì Xem chi tiết phiếu hoặc Tiếp tục thêm; Lưu; Lưu và in.

## Xuất kho

Như Nhập kho, khác: Loại trả hàng* (Nhà cung cấp, Khác), thêm cột SL lỗi, thêm ô Tìm IMEI.

## Các màn khác trong menu Kho hàng

- **Chuyển kho (0 dòng):** tab Chuyển kho, Phiếu nháp, Đang chuyển đi, Sắp chuyển đến. Form: Từ kho, Đến kho, Nhãn, Ghi chú, File đính kèm, tìm sản phẩm; cột Sản phẩm, Có thể chuyển, SL, Lỗi. Kho đi trừ tồn ngay, kho đến xác nhận mới cộng.
- **Kiểm kho (shop có dùng, 100 dòng):** tab Kiểm kho, Sản phẩm kiểm kho. Lọc Kho, Ngày tạo, ID, Loại (Theo sản phẩm, Tất cả, Theo danh mục), Phiếu bù trừ, Ghi chú, Ngày bù trừ. Cột ID và ngày, Loại, Kho, Người tạo, SP, SL, Ghi chú, SP thiếu, Bù trừ kiểm kho. Thao tác: Xuất dữ liệu,
  Gộp phiếu. Menu dòng: In phiếu, Báo cáo, Xóa, Xuất Excel sản phẩm, Xem phiếu xuất nhập kho từ phiếu này, Bù trừ kiểm kho.
  - Form: Kho, Loại, thêm sản phẩm (quét); tab Tất cả, Khớp, Thừa, Thiếu, Thừa thiếu; cột Sản phẩm, Tồn kho, Đang giao, Trong kho, Tạm giữ, Thực tế, Lệch, Giá trị lệch; tổng thực tế, thừa, thiếu, lệch; Ghi chú; Import file; Tìm sản phẩm thiếu; khối Kiểm gần đây.
  - Tab Sản phẩm kiểm kho: ID, Ngày, Kho, Mã sản phẩm, Mã vạch, Tên, Ảnh, Giá vốn, Giá bán, Tồn, Đang chuyển, Tạm giữ, Tồn thực tế, Chênh lệch, IMEI, Mô tả.
- **Phiếu nháp (0 dòng):** tab Phiếu xuất nhập kho nháp, Sản phẩm xuất nhập kho nháp; có cột Duyệt, Xác nhận.
- **Hạn mức tồn kho (0 dòng):** Kho, Mã vạch, Mã, Tên, Ảnh, Tồn hiện tại, Tồn tối thiểu, Tồn tối đa, Chờ nhập, Có thể bán, Người tạo.
- **Vị trí sản phẩm (0 dòng):** kèm Danh mục vị trí, Hóa đơn xuất nhập vị trí, Sản phẩm xuất nhập vị trí.
- **Dự báo nhập hàng:** lọc Ngày, Kho, Danh mục, SP con hoặc cha, Số ngày nhập hàng bán. Cột: có thể bán, tối thiểu, sắp tới, chờ nhập, SL cần nhập, Tồn đủ bán bao nhiêu ngày.
- **Tồn tổng công ty (0 dòng).**
- **Hàng lỗi (0 dòng):** ID, Kho, Mã, Tên, NCC, Số tồn, Số lỗi, Giá nhập, Giá bán, Ghi chú; Lập phiếu xuất, phiếu nháp.
- **Lịch sử sửa xóa:** tab phiếu, sản phẩm; lọc Kiểu log, Loại, Kiểu, Ngày, Người thao tác, Thời gian.
