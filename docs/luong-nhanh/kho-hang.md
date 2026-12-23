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

## Cách Kho chạy trên Nhanh (xem tối 23/12/2026, chỉ xem)

**Các con số tồn của một sản phẩm.** Đối chiếu trên số thật của một mẫu: cả 6 màu, size và dòng Tổng đều khớp hai phép tính dưới.
- **Tồn:** số trên sổ, còn gồm cả hàng đã gửi đi chưa giao xong.
- **Đang giao hàng:** hàng của đơn đã gửi hãng, chưa Thành công.
- **Tồn trong kho** = Tồn − Đang giao hàng.
- **Tạm giữ:** hàng của đơn chưa gửi hãng (theo tên cột và link "Tìm đơn hàng đang chuyển, tạm giữ"; chưa đối chiếu từng đơn).
- **Có thể bán** = Tồn trong kho − Tạm giữ.
- Số âm có thật: một màu, size đang Tồn trong kho −2, Có thể bán −3.

**Tồn đổi khi nào.**

| Việc | Phiếu sinh ra | Ai tạo |
|---|---|---|
| Đơn sang Thành công | "Xuất giao hàng", có dòng "Từ đơn hàng …". Phiếu mẫu tạo đúng phút hãng báo Thành công; lúc gửi hãng chưa có phiếu | Máy |
| Khách trả hàng (phiếu trả) | "Nhập giao hàng", ghi chú "Trả từ đơn: …" | Máy, theo phiếu trả |
| Đơn hoàn về, chưa từng Thành công | Không thấy phiếu; hàng chỉ rời cột Đang giao hàng. Đây là suy ra, chưa mở một đơn hoàn để đối chiếu | |
| Thêm sản phẩm mới có nhập Tồn đầu | "Nhập nhà cung cấp", ghi chú "Nhập tồn đầu khi thêm sản phẩm mới có thuộc tính" | Máy, từ form sản phẩm |
| Hàng về thêm cho mẫu đã có | "Nhập khác" | Nhân viên lập tay |
| Kiểm kho rồi bấm Bù trừ | "Nhập bù trừ kiểm kho", "Xuất bù trừ kiểm kho", ghi chú "Phiếu nhập bù kiểm kho số …" | Máy |
| Xuất tay | "Xuất khác", "Xuất nhà cung cấp" | Nhân viên lập tay |

Phiếu do đơn sinh ra: menu dòng chỉ có In mã vạch, In IMEI, không có Sửa phiếu. Phiếu nhập tay có Sửa phiếu. Chi tiết phiếu xuất giao hàng là màn "Chi tiết hóa đơn": khách, sản phẩm, tổng tiền, chiết khấu, **lợi nhuận tính ngay trên phiếu**, link đơn gốc, tab Lịch sử sửa.

**Shop dùng gì.** 90 ngày, 23/9 đến 23/12/2026, tổng 12.585 phiếu:

| Kiểu | Nhập | Xuất |
|---|---|---|
| Giao hàng | 1.065 | 11.213 |
| Nhà cung cấp | 98, các phiếu đã xem đều là tồn đầu từ form sản phẩm | 1 |
| Khác | 108 | 13 |
| Bù trừ kiểm kho | 29 | 58 |
| Bán lẻ, Chuyển kho, Tặng kèm, Bán sỉ và các kiểu còn lại | 0 | 0 |

Kiểm kho: 131 phiếu từ trước tới nay, tất cả loại "Theo sản phẩm", gần như phiếu nào cũng bù trừ trong vài phút sau khi tạo. Tháng 12 có 9 phiếu.

**Cài đặt đang bật, tắt** (Cài đặt → Bán hàng và XNK):
- "Chặn bán âm" khi lập đơn: **tắt**. Shop đang lên đơn được cả khi hết hàng.
- Xuất âm trả nhà cung cấp, chuyển kho, bán sỉ, khác: tắt, tức phiếu xuất tay không được vượt tồn.
- Ẩn cột giá nhập khi lập phiếu: tắt. Bắt nhập nhà cung cấp khi lập phiếu nhà cung cấp: tắt.
- Có hai cài đặt số ngày được sửa, được xóa phiếu XNK; chưa mở xem số ngày.

**Form thêm sản phẩm, tab Tồn đầu:** ô Tồn đầu, Cửa hàng, Nhà cung cấp (không bắt buộc, có nút thêm). Lưới tồn đầu theo từng màu, size chưa xem, vì phải chọn danh mục mới hiện.

**Menu Kho hàng có thêm:** Gói sản phẩm (Thêm gói, Bung gói). Chưa mở xem.

**Chưa xem:** một đơn hoàn để chắc không sinh phiếu; phiếu "Xuất khác" dùng cho việc gì (không có ghi chú); form Kiểm kho lúc đang đếm.

**Tab Sản phẩm xuất nhập kho** (xem đêm 23/12): lọc Kho hàng, ID, Ngày, Loại, Kiểu, Sản phẩm; nút Thêm mới, Thao tác; cột ID và ngày, Kho hàng kèm chữ Xuất [G] hoặc Nhập [N], Sản phẩm, SL, Giá, chiết khấu, Tổng tiền, ghi chú. 10 ngày (13/12 đến 23/12) có 1.873 dòng. Không có số liệu nào cho biết nhân viên mở màn này nhiều hay ít.

**Form Nhập kho, Xuất kho, Kiểm kho** (mở đêm 23/12, không lưu): khớp phần đã chép ở trên. Thêm ba điều: ô Loại của form Nhập kho và Xuất kho mặc định là "Nhà cung cấp"; form có nút chọn file Excel ngay giữa bảng khi chưa có dòng nào; form Kiểm kho giải thích "Kiểm kho theo sản phẩm: sẽ chỉ giới hạn bù trừ các sản phẩm được thêm vào phiếu kiểm kho", còn "Kiểm kho toàn bộ" thì cân đối tồn của toàn bộ sản phẩm.
