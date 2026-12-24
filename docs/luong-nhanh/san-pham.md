# Sản phẩm: các màn của CRM Nhanh

Chụp từ Nhanh ngày 23/12/2026 (chỉ xem). Đọc tệp này trước khi làm màn, không mở lại Nhanh; thiếu đúng chỗ nào mới xem chỗ đó rồi ghi thêm vào đây.
Không ghi dữ liệu khách, nhân viên thật. "(0 dòng)" nghĩa là shop chưa dùng màn đó.

## Danh sách sản phẩm

- **Tab:** Sản phẩm, Lịch sử sửa xóa.
- **Bộ lọc hiện sẵn:** Cửa hàng, ID, Tên/mã sản phẩm, Danh mục, Tồn (Còn tồn, Còn có thể bán). Có nút Lọc, mũi tên mở thêm bộ lọc, Lưu bộ lọc hiện tại, Bộ lọc đã lưu.
- **Tất cả bộ lọc** (mở xem 24/12): Cửa hàng, ID, Tên/mã sản phẩm, Danh mục, Tồn, Danh mục nội bộ, ID từ API, ô tích "Tồn theo SP cha", IMEI, ID cha, Tồn từ – đến, Ngày tạo, Cha con, Trạng thái tồn, Thương hiệu, Loại, Nhà cung cấp, Nhãn, Giá, Đặc điểm, Tag website, Giá từ – đến, Trạng thái bán, Cân nặng. Tab thứ hai "Bộ lọc hay dùng": trống.
- **Cột đang hiện:** ô tích, Ảnh, Mã vạch, Mã, Tên, Giá vốn, Giá bán, Tồn, Đang giao hàng, Tồn trong kho, Tạm giữ, Có thể bán, Bán, menu. Sắp xếp được theo Mã, Tên, Giá vốn, Giá bán, Tồn. Phân trang đếm mọi dòng, cha lẫn con (trang đầu 50 dòng gồm 42 con, 8 cha); dòng con đứng trên dòng cha (xem 24/12). Cột "Bán" là biểu tượng trạng thái bán; bấm vào mở popup "Sửa trạng thái sản phẩm" (ô Trạng thái bán, nút Cập nhật), xem 24/12, không bấm Cập nhật.
- **Mọi cột có thể bật:** ID, Ảnh, Mã vạch, Mã, Tên, Đơn vị tính, Giá nhập, Giá nhập + VAT, Giá vốn, Giá bán, Giá bán + VAT, Giá sỉ, Giá sỉ + VAT, Tổng tồn, Đang chuyển kho, Tồn, Đang giao hàng, Tồn trong kho, Lỗi, Tạm giữ, Có thể bán, Bảo hành, Tạm giữ linh kiện, Địa chỉ
  bảo hành, Chờ nhập, Đặt trước, Bán.
- **Dòng:** mỗi dòng là một sản phẩm con (một màu, một size). Sản phẩm cha là một dòng riêng, chữ đậm. 50 dòng một trang.
- **Thêm mới ▾:** Nhập từ file, Nhập từ Excel sản phẩm Combo.
- **Thao tác:** Xuất dữ liệu, Xuất Excel sản phẩm combo, In mã vạch, Đổi trạng thái sản phẩm, Set lại SP hot, Set lại SP new, Set lại cha con, Gắn nhãn, Gỡ nhãn, Xóa các dòng đã chọn, Xem giá sản phẩm theo chi nhánh, Cập nhật danh mục. Kèm Tùy chỉnh hiển thị.
- **Menu dòng:** Khuyến mại, Sửa, Xem trên website, Xóa.
- **Tab Lịch sử sửa xóa:** lọc Sản phẩm, Loại log, Kiểu log, Cha con, Người sửa, Ngày tạo; cột Mã sản phẩm, Tên sản phẩm, Loại log, Kiểu log, Người sửa, Thời gian.

## Thêm, sửa sản phẩm

Tab: Thông tin cơ bản, Website, Bảo hành. Lúc sửa có thêm tab Giá chi nhánh.

**Thông tin cơ bản**
- Trái: Tên (bắt buộc), Loại sản phẩm (bắt buộc: Sản phẩm, Voucher, Sản phẩm cân đo, theo IMEI, Gói, Dịch vụ, Dụng cụ, bán theo Lô, Combo, nhiều đơn vị tính), Mã sản phẩm, Mã vạch, Trạng thái (Mới, Đang bán, Ngừng bán, Hết hàng), Sản phẩm cha, Đơn vị tính, Danh mục (có nút thêm),
  Danh mục nội bộ, Thương hiệu (có nút thêm), Nhãn (có nút thêm), Chiều dài, rộng, cao (cm), Khối lượng (gram), Lấy số lượng đến số thập phân. Lúc sửa có thêm: cập nhật tên, mã sản phẩm con theo sản phẩm cha.
- Phải: Giá nhập (đã gồm hay chưa gồm VAT, VAT), Giá bán lẻ, Giá bán sỉ (có VAT). Hộ kinh doanh: Danh mục ngành nghề, Thuế, Giảm VAT. Upload ảnh.
- Dưới: khối Tồn đầu; khối Thuộc tính (Thêm thuộc tính, Tạo thuộc tính mới); khối Tạo sản phẩm con.
- Lưu xong được chọn đi tiếp: Thêm mới, Danh sách sản phẩm, In mã vạch.

**Website:** Meta title, description, keywords, Tags, Tag website; Sản phẩm UpSale; Video giới thiệu (tiêu đề, link Youtube); Mô tả ngắn; Bài viết chi tiết; Tên khác; Giá cũ; Thứ tự; Hiển thị trên; Hiển thị trang chủ; SP mới; SP hot; Đặc điểm nổi bật 1 đến 10; Khuyến mại (giá trị, mô tả).

**Bảo hành:** Xuất xứ, Số tháng, Địa chỉ, SĐT, Nội dung.

## Chi tiết sản phẩm

Tab: Thông tin, Tồn kho, Ảnh, Khuyến mại, Website, Lịch sử sửa, XNK, API.
- **Thông tin:** Trạng thái, Tên, Mã, Mã vạch, Danh mục, Thương hiệu, Loại, Nhà cung cấp, Người tạo, Đơn vị tính, Ngày tạo, Khối lượng; Giá nhập, Giá vốn, Giá bán (kèm % lãi), Giá sỉ. Bên phải: Nhãn, bảng Kênh bán và Số lượng. Dưới: bảng sản phẩm con (Mã vạch, Mã, Tên, Giá bán, Tồn,
  Đang giao hàng, Tồn trong kho, Tạm giữ, Có thể bán) và nút Thêm sản phẩm con.
- **Tồn kho:** Kho, Tồn, Lỗi, Đang giao hàng, Tồn trong kho, Đang xuất chuyển kho, Chờ nhập chuyển kho, Tạm giữ, Tạm giữ linh kiện, Bảo hành, Có thể bán, Chờ nhập hàng, Đặt trước. Có link Tìm đơn hàng đang chuyển, tạm giữ.
- **Khuyến mại:** chương trình chiết khấu, quà tặng, bảng giá đang áp dụng.
- **Lịch sử sửa:** Ngày tạo, Người tạo, Thao tác, Dữ liệu.
- **XNK:** ID và ngày, Kho, Kiểu, Sản phẩm, Lô, SL, Đơn vị tính, Giá, Giá vốn, Tiền, Chiết khấu, Tổng tiền, Ghi chú.
- **Thao tác:** In mã vạch, Sửa, Sửa trên website, Chia thuộc tính, và các mục "Tính lại số…" (không bấm: làm đổi dữ liệu).
- Bấm mã sản phẩm ở danh sách → màn Sản phẩm xuất nhập kho, lọc sẵn sản phẩm đó (xem lại 24/12: đúng; bấm Tên thì mở popup chi tiết).
- % lãi = (Giá bán − Giá vốn) / Giá bán, hiện 2 số lẻ (xem 24/12: bán 379.000, Giá nhập và Giá vốn cùng 110.000, ghi "Lãi: 70,98%"; chưa gặp ca Giá nhập khác Giá vốn).

## Các màn khác trong menu Sản phẩm

- **Danh mục:** tab Danh mục sản phẩm, Danh mục nội bộ. Danh mục sản phẩm: lọc Tên, Mã; cột #, Tên (dạng cây), Mã, Ảnh, Icon, Trạng thái, Thứ tự (sửa tại dòng), Số SP. Thêm mới, Nhập excel. Thao tác: Xuất dữ liệu, Đổi trạng thái, Xoá cache, Xóa. Menu dòng: Sửa, Thêm danh mục con, Up ảnh,
  Up icon, Link website, Xóa, Chuyển SP sang danh mục khác, Gỡ SP. Form: Trạng thái, Tên*, Mã*, Danh mục cha, Hiển thị trang chủ, Thứ tự, Mô tả, Tag website, 3 ô meta, Ảnh, Mô tả chi tiết. Danh mục nội bộ (0 dòng): ID, Tên, Mã, Danh mục cha, Số SP, Người tạo.
- **Thuộc tính:** tab Thuộc tính, Nhóm thuộc tính. Lọc Nhóm, Danh mục, ID, Tên, Mã. Cột ID, Tên, Giá trị, Mã, Bắt buộc nhập, Tìm kiếm, Thứ tự, Người tạo. Menu dòng: Sửa, Xóa, Nhập excel. Form: Nhóm, Thuộc tính cha, Tên*, Mã*, Đơn vị, Thứ tự, Mô tả, Phải nhập, Có thể tìm kiếm. Shop có 10:
  Màu sắc (87 giá trị), Kích thước (5), Chất liệu vải (16), Form dáng (5), Kiểu cổ áo (6), Kiểu tay áo (4), Nẹp cúc (3), Túi ngực (3), Vạt áo (2), Họa tiết (4).
- **Thương hiệu:** lọc ID, Tên, Mã, Trạng thái; cột #, ID, Tên, Mã, Ảnh, Số SP, Thứ tự, Ghi chú, Người tạo, Trạng thái. Menu dòng: Sửa, Thêm thương hiệu con, Bỏ gắn, Chuyển SP sang thương hiệu mới, Link website, Upload ảnh, Xóa. Form: Tên*, Mã, Mô tả, Thương hiệu cha, Thứ tự, Trạng thái
  (Hoạt động, Ẩn), 3 ô meta, ảnh, bài viết.
- **Nhà cung cấp (0 dòng):** tab Nhà cung cấp, Sản phẩm nhà cung cấp. Lọc ID, NCC, Ngày, SĐT, Người tạo, Loại, Trạng thái; cột Mã, Tên, Loại, Điện thoại, Người tạo, Ghi chú, Trạng thái. Form: Trạng thái (Đang giao dịch, Ngừng giao dịch), Tên*, Mã, SĐT, Email, Địa chỉ, Mã số thuế, Loại
  (Cá nhân, Doanh nghiệp), CCCD, Ngân hàng, Chi nhánh, Số tài khoản, Chủ tài khoản, Ghi chú. Tab Sản phẩm nhà cung cấp: Nhà cung cấp, Mã SP, Mã vạch, Tên SP, Lô hàng, Mã NCC, Mã sản phẩm NCC.
- **Tồn kho:** lọc ID, Tên, Cửa hàng, Thương hiệu, Tồn, NCC; cột Sản phẩm, Ảnh, Giá bán, Giá sỉ, Đang chuyển kho, Tổng, và mỗi kho một cột.
- **Lô sản phẩm (0 dòng):** ID, Số lô, Tên SP, Trạng thái, Giá nhập, Ngày sản xuất, Hạn sử dụng, Số ngày còn hạn, Số tồn.
- **Thời gian lưu kho:** xem Nhập lâu chưa bán được hoặc Bán chậm; cột Sản phẩm, Ảnh, NCC, Giá nhập, Giá bán, Tồn, Tổng tồn, Lỗi, Ngày bắt đầu và Ngày cuối xuất nhập kho, Ngày bán cuối, số ngày lưu, Có thể bán.
- **In mã vạch:** nhập sản phẩm và số lượng; bảng Mã, Mã SP, Tên, Giá lẻ, Giá sỉ, SL. Cấu hình tem: loại mã (EAN13, C128, C39, C128A, QRCODE), hiện tên shop hoặc tên thay thế, mã, tên, giá, giá cũ, 3 dòng tên, thứ tự, lề trái, lề trên. Chọn khổ giấy rồi Xem và in.

## Chưa mở xem

Đánh giá sản phẩm (tài khoản không có quyền).

## Thử bằng dữ liệu test, 24/12/2026 (chủ shop cho phép tạo rồi xóa)

- Danh sách sản phẩm mặc định **không hiện sản phẩm Ngừng bán**; ô lọc Trạng thái bán có: Tất cả trạng thái, Chưa có trạng thái, Mới, Đang bán, Ngừng bán, Hết hàng.
- Sản phẩm Ngừng bán **không tìm được** trong ô tìm sản phẩm của phiếu nhập kho; đổi sang Mới thì tìm được.
- Sản phẩm mới tạo, đã gõ Giá nhập: cột Giá vốn để trống. Sau hai phiếu nhập nhà cung cấp (10 cái giá 100.000, 10 cái giá 200.000): Giá vốn 150.000, Tồn 20. Phiếu nhập tự điền ô Giá bằng Giá nhập của sản phẩm; công tắc "Cập nhật giá nhập sản phẩm theo giá nhập lần này" mặc định tắt.
- Nhập thêm 30 cái giá 300.000: Giá vốn 240.000, Tồn 50. Lập phiếu xuất loại Khác 10 cái (phiếu tự điền giá bán lẻ 200.000), rồi nhập 10 cái giá 500.000: Giá vốn 292.000, Tồn 50. Cột Giá nhập vẫn 100.000. Xuất thêm 10 cái nữa: Giá vốn vẫn 292.000, Tồn 40 (phiếu xuất không đổi giá vốn).
- **Công thức giá vốn:** sau mỗi phiếu nhập, Giá vốn mới = (tồn trước khi nhập × Giá vốn cũ + số lượng nhập × giá của phiếu nhập) / tồn sau khi nhập (bình quân gia quyền, tính lại sau mỗi lần nhập). Phiếu xuất có hai loại: Nhà cung cấp, Khác; loại Khác có thêm ô Khách hàng, Số điện thoại.

**Trạng thái "Hết hàng", thử tối 24/12** (một sản phẩm [TEST] tồn 0, không lưu đơn hay phiếu nào, đã xóa):

- Không tìm được trong ô tìm sản phẩm của form thêm đơn V2 ("Không tìm thấy sản phẩm"), kể cả gõ đủ mã; phiếu nhập kho cũng vậy. Đổi sang "Mới" thì tìm ra và thêm được vào đơn dù tồn 0; đổi lại "Hết hàng" thì lại không tìm được.
- Vẫn hiện ở danh sách sản phẩm mặc định; cột Bán là biểu tượng đồng hồ cát.
- Trước khi thử, shop có 0 sản phẩm ở trạng thái này.

**Tồn đầu trong form thêm V2, xem tối 24/12** (chọn danh mục Sơ mi nữ, hai màu, hai size; không lưu):

- Ba tab cạnh nhau dưới khối Ảnh: Tồn đầu, Thuộc tính, Tạo sản phẩm con.
- Tab Tồn đầu: một ô số Tồn đầu, ô Cửa hàng, ô Nhà cung cấp có nút thêm.
- Tab Tạo sản phẩm con: chọn màu, size xong thì hiện bảng, mỗi màu × size một dòng. Cột: ảnh, Tên mở rộng ("- BE - S"), Mã mở rộng ("-BE-S"), **Tồn đầu**, Khối lượng (g), nút xóa dòng. Tiêu đề cột Tồn đầu có ô số và nút mũi tên xuống để điền cho mọi dòng.
- Nút ẩn hiện cột của bảng này: Mã vạch, Giá nhập, Giá bán, Giá sỉ, Kích thước (mặc định đều tắt).

## Xem lại tối 23/12/2026 (chỉ xem)

- Form thêm sản phẩm chỉ có **một ô Giá nhập** (cùng Giá bán lẻ, Giá bán sỉ, VAT); không có ô Giá vốn. Trạng thái mặc định là "Mới". Chỉ Tên và Loại sản phẩm có dấu bắt buộc; Mã không bắt buộc. Form này có băng báo sẽ ngừng, có bản V2; **bản V2 chưa mở xem**.
- Chi tiết sản phẩm mở bằng popup trên danh sách, đủ 8 tab như đã ghi. Khối giá của sản phẩm cha: Giá nhập có số, Giá vốn trống, Giá bán kèm % lãi.
- **Sản phẩm ở trạng thái "Mới" vẫn đang bán bình thường:** mẫu đã mở có trạng thái Mới, tồn 45, đang giao 30.
- **Form thêm sản phẩm bản V2** (`/product/item/add2`, đã mở tối 23/12): giống bản cũ, chỉ khác khối giá: Giá nhập kèm ô chọn "Giá chưa bao gồm VAT" và VAT; Giá bán lẻ, Giá bán sỉ kèm ô chọn "Giá chưa bao gồm VAT" và VAT.
- **Tab Tạo sản phẩm con** (sau khi chọn danh mục Sơ mi nữ): công tắc "Copy ảnh đại diện cho các phân loại"; liệt kê đủ 10 thuộc tính của danh mục (Màu sắc, Kích thước, Chất liệu vải, Form dáng, Kiểu cổ áo, Kiểu tay áo, Nẹp cúc, Túi ngực, Vạt áo, Họa tiết), mỗi thuộc tính có ô chọn nhiều giá trị, nút thêm giá trị, ô Thứ tự, nút xóa. Sản phẩm con sinh từ các giá trị đã chọn.
- **Danh mục, xem lại tối 23/12:** danh sách, menu dòng và form thêm khớp phần đã chép ở trên. Shop có 14 danh mục, hai cấp, có dòng Tổng số SP. Form thêm: Trạng thái, Tên*, Mã*, Chọn danh mục cha, Hiển thị trang chủ, Thứ tự, Mô tả, Tag website; khối Meta tag (Tiêu đề trang, Mô tả trang, Từ khóa trang); khối Ảnh (Ảnh, Icon); Mô tả chi tiết. Màn Thuộc tính có ô lọc Danh mục; chưa tìm thấy chỗ gắn thuộc tính với danh mục.
- **Tab Lịch sử sửa xóa** (xem tối 23/12): 8.115 dòng log. Ô Loại log có: Sửa sản phẩm, Xóa sản phẩm, Xóa links sản phẩm, Thêm hàng lỗi, Sửa hàng lỗi, Xóa hàng lỗi. Lọc "Xóa sản phẩm": 39 dòng, gần nhất 12/12. Nút: In mã vạch, Xuất dữ liệu, In thông tin sản phẩm.
- **Thuộc tính** (xem tối 23/12): 10 thuộc tính; Màu sắc 88 giá trị (bản chép buổi chiều ghi 87), Kích thước 5, Chất liệu vải 16. Ô lọc: Nhóm thuộc tính, Danh mục, ID, Tên, Mã. Trong form sản phẩm, cạnh từng thuộc tính có nút + để thêm giá trị.
- **Form thuộc tính** (thêm, sửa; xem đêm 23/12): Danh mục, Nhóm thuộc tính, Thuộc tính cha, Tên thuộc tính*, Mã thuộc tính* (viết liền không dấu), Đơn vị, Thứ tự, Mô tả, công tắc Phải nhập, công tắc Có thể tìm kiếm (bật sẵn). Thuộc tính Màu sắc đang để trống ô Danh mục và vẫn hiện khi tạo sản phẩm thuộc danh mục Sơ mi nữ.
