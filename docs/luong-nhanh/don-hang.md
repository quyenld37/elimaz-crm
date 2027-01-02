# Đơn hàng: luồng của CRM Nhanh

Chụp từ Nhanh ngày 22/12/2026 (chỉ xem) và từ các lần khảo sát trước. Đọc tệp này trước khi làm màn Đơn hàng, không mở
lại Nhanh; thiếu đúng chỗ nào mới xem chỗ đó rồi ghi thêm vào đây. Không ghi dữ liệu khách thật.

## Danh sách

- **Tab:** Tất cả, Xác nhận thanh toán, Xác nhận, In & đóng gói, Đang chuyển, Cần xử lý, Thanh toán, Khiếu nại, GH1P
  (giao một phần).
- **Tab con:** In & đóng gói = In vận đơn, Đóng gói, Đơn đã đóng gói. Cần xử lý = Cần xử lý, HVC hủy đơn, Vượt cân, Xác
  nhận hoàn, Chuyển chậm, Hết hàng, Đơn đặt trước.
- **Bộ lọc hiện sẵn:** Ngày tạo, Cửa hàng, ID, Trạng thái, Khách hàng, Sản phẩm, Hãng vận chuyển, Mã vận đơn. Có sao "hay
  dùng": Cửa hàng, Người tạo, Nguồn đơn hàng. Còn khoảng 40 ô nữa trong "Tất cả bộ lọc".
- **Cột:** ID + giờ + cửa hàng, Khách (SĐT, tên, xã/tỉnh), Sản phẩm, Giá (kèm số giảm), SL, Hãng, Tiền thu, Ghi chú, Trạng
  thái (bấm vào là menu đổi trạng thái). 50 đơn một trang.
- **Thêm mới:** Nhập từ file, Nhập trạng thái từ file.
- **Sửa hàng loạt:** hãng vận chuyển, gắn/gỡ nhãn, nhân viên đóng gói, nhân viên bán hàng, cập nhật trạng thái từ HVC.
- **Thao tác:** Đổi trạng thái, Đổi kho hàng, Gộp đơn, Tách đơn Mega Live, Xuất dữ liệu, Gửi đơn sang hãng, Thêm vào biên
  bản bàn giao, Xóa, Thêm đối soát đơn tự vận chuyển.
- **In đơn:** phiếu gửi A4/A5, 4 phiếu 1 trang A4, K80, In nhãn.

## Dòng của danh sách

Mỗi sản phẩm một dòng riêng trong đơn: mã + tên - màu - size, giá, số giảm (cam, dưới giá), SL. Cột chung cả đơn: ID, giờ,
cửa hàng, icon nguồn; SĐT (menu: Lọc đơn của khách, Tạo đơn cho khách, Gọi điện), tên, xã/tỉnh; hãng + mã vận đơn; tổng
giảm + tiền thu; ghi chú; nút trạng thái có menu.

## Menu ở nút trạng thái (đọc từ Nhanh 22/12/2026)

| Trạng thái | Menu |
|---|---|
| Chờ xác nhận, Đã xác nhận | Xác nhận đơn hàng, Gửi sang hãng vận chuyển, Hóa đơn bán lẻ, Hóa đơn bán sỉ, Sửa, Xóa, Tạo phiếu trả hàng |
| Chờ thu gom, Đang chuyển | Tạo phiếu trả hàng, Báo hãng vận chuyển hủy đơn |
| Thất bại, Đang hoàn | Tạo phiếu trả hàng, Khiếu nại |
| Xác nhận hoàn, Đã hoàn | Tạo phiếu trả hàng |
| Thành công | Tạo phiếu trả hàng, Đã đối soát đơn hàng |
| Khách hủy (chưa gửi hãng) | Xác nhận đơn hàng, Gửi sang hãng, Sửa, Xóa, Tạo phiếu trả hàng |
| Hệ thống hủy | Gửi sang hãng, Sửa, Xóa, Tạo phiếu trả hàng |

Thêm ở mọi trạng thái: Copy đơn hàng, Hóa đơn điện tử nháp, Phát hành hóa đơn điện tử; phần lớn có Tạo link thanh toán.
Menu thật của Nhanh theo từng trạng thái (đọc 24/12 từ menu của mọi đơn trên trang danh sách, không bấm mục nào). Mục có ở mọi trạng thái: Tạo phiếu trả hàng, Copy đơn hàng, Tạo hóa đơn điện tử nháp, Phát hành hóa đơn điện tử; phần lớn có Tạo link thanh toán. Thêm vào đó:
- Mới, Chờ xác nhận, Đã xác nhận: Xác nhận đơn hàng, Gửi sang hãng vận chuyển, Tạo hóa đơn bán lẻ, Tạo hóa đơn bán sỉ, Sửa, Xóa.
- Chờ thu gom, Đang chuyển: Báo hãng vận chuyển hủy đơn.
- Thất bại: Khiếu nại. Đang hoàn: Khiếu nại. Xác nhận hoàn, Đã hoàn: không thêm gì.
- Thành công: Đã đối soát đơn hàng.
- Khách hủy, HVC hủy: đơn **còn mã vận đơn** thì có Báo hãng vận chuyển hủy đơn; đơn **không còn mã vận đơn** thì có Gửi sang hãng vận chuyển, Sửa, Xóa (Khách hủy thêm Xác nhận đơn hàng). Đối trên 50 đơn HVC hủy: khớp cả 50.
- Hệ thống hủy: Gửi sang hãng vận chuyển, Sửa, Xóa.
- Hết hàng, Đang đóng gói, Đã đóng gói: shop có 0 đơn từ 01/06 đến 24/12/2026, không đọc được menu. Đang xác nhận: 0 đơn, chủ shop không dùng.

## Chi tiết đơn: popup trên danh sách, có tab

Tab theo trạng thái: chưa gửi hãng = Thông tin, Xác nhận, In & đóng gói, Gửi vận chuyển, API. Đang chuyển = Thông tin, Lịch
trình, In & đóng gói, Thanh toán, API. Đang hoàn = Thông tin, In & đóng gói, Thanh toán, API. Góc phải: In đơn, Thao tác.

- **In đơn:** phiếu gửi A4/A5, 4 phiếu 1 trang A4, K80, In nhãn.
- **Thao tác:** Sửa, Xóa, Đổi trạng thái | Đổi kho hàng, Copy đơn hàng, Gửi lại Email, Trả lại (Đơn hàng), Trả lại (Tại
  quầy) | Hóa đơn bán lẻ, bán sỉ, Gửi trạng thái cho Open API, Hóa đơn điện tử nháp, Phát hành hóa đơn điện tử.
- **Thông tin, trái:** Khách hàng (thanh số đơn thành công/hoàn/khác, nguồn, tên, SĐT + nhà mạng, địa chỉ, xã/tỉnh, ghi chú
  nội bộ); Sản phẩm (#, tên, SL, giá bán + giảm, tổng); Hãng (cho xem hàng, giờ, tài khoản, mã vận đơn, mã chia, dịch vụ,
  khai giá, gửi tại bưu cục, cân nặng, phí vận chuyển, phí khi từ chối nhận); File đính kèm.
- **Thông tin, phải:** Nhãn; Thanh toán (phí ship báo khách, chiết khấu, thu người nhận, trả/thu người gửi, nút Tạo link,
  COD); Thông tin (cửa hàng, kênh + Xem hội thoại, loại đơn, NV đóng gói, người tạo + giờ); Lịch trình.
- **Xác nhận:** chính là form sửa đơn (dưới).
- **In & đóng gói** (từ trên xuống): **Ghi chú nội bộ**; **In phiếu gửi**: câu "Đơn sẽ chuyển trạng thái thành Đang đóng gói",
  4 nút Khổ A4 | A5, Khổ 80mm, In 4 phiếu gửi 1 trang A4, In nhãn, rồi Lý do không nhặt được hàng + Lưu; **Thống kê trạng thái
  đơn hàng của khách**: thanh số đơn, bảng Sản phẩm, ĐVT, khối lượng, Giá bán, IMEI, VAT, SL, giảm, Thành tiền, Mô tả, dòng
  Tổng; **Đổi kho hàng**: Kho, Đang xử lý, tồn từng sản phẩm. Không có khung xem trước. Đơn Thành công, Đang hoàn, Đã hoàn
  không mở được tab này.
- **Gửi vận chuyển, trái:** tiền hàng, khối lượng, tổng cước, phí ship báo khách, Lấy theo phí HVC, thu người nhận, thanh toán cho
  người gửi. **Phải:** mã khuyến mại, giao một phần, dễ vỡ, gộp kiện, thu phí khi từ chối, KL và kích thước, bảng giá hãng, nút
  "Gửi hãng vận chuyển".
- **Lịch trình:** người thao tác + giờ, hành động, trạng thái trước → sau.
- **API:** nội dung, AppName, loại, ngày. Chưa xem tab Thanh toán.

## Form thêm, sửa đơn (thứ tự khối của Nhanh)

1. **Khách hàng** (tab Xuất hóa đơn): thanh số đơn, cấp độ; tên, địa chỉ, SĐT, xã/tỉnh, Ghi chú khách hàng (để in), Ghi chú CSKH.
2. **Sản phẩm** (tab Quà tặng): Xem tồn, Giá bán lẻ/sỉ, kho, tìm (F3), combo, thêm, quét mã. Cột: sản phẩm + ghi chú, KL, giá bán,
   VAT, SL, tồn (T), tiền hàng, chiết khấu %/đ, đơn giá sau CK, thành tiền, thanh toán.
3. **Vận chuyển:** Tự vận chuyển, Ngày giao hàng, mã khuyến mại, phí ship báo khách, Lấy theo phí HVC, Giao một phần, Dễ vỡ,
   Khai giá, Gộp kiện, Thu phí khi từ chối, KL và kích thước, tùy chọn BEST/VIETTEL, **bảng giá hãng để chọn hãng ngay lúc lên đơn**.
4. **Đơn hàng:** nguồn, nhãn, nhân viên bán hàng, loại đơn. **Thanh toán:** chiết khấu %/đ, đặt cọc, chuyển khoản, quẹt thẻ.
   **Đơn hàng gần đây** của khách: ID, ngày, tổng thu, trạng thái.
5. **Thanh dưới:** trạng thái đơn, Thu khách, Trả shop, Lưu, Lưu và in, lịch sử.

## Luồng nhân viên đang chạy thật

Tạo đơn (Đã xác nhận) → **Gửi đơn sang HVC → In đơn hàng** ngay sau đó → Chờ thu gom → HVC nhận hàng: Đang chuyển → Thành công, hoặc
Thất bại → Đang hoàn → Đã hoàn. Thấy ở lịch sử 2 đơn (22/12); lúc xem, tab con Đóng gói và Đơn đã đóng gói đều 0 đơn, nên bước
"Đang đóng gói" gần như không dùng.

## Trả hàng (Kênh bán → Trả hàng)

Dùng khi khách đã nhận hàng, trả tiền rồi mới trả. Từ 1/12 đến 22/12/2026 shop có 215 phiếu; 4 phiếu mở xem đều có đơn gốc Thành công.

- **Danh sách:** lọc ID hóa đơn, kho, sản phẩm, thời gian, khách. Cột: người tạo + giờ, ID, khách, sản phẩm, giá bán, SL, VAT, chiết khấu, trả lại, phí trả hàng, tổng tiền, ghi chú "(Trả từ đơn …)" + ID
  đơn trả. Nút: Tìm hóa đơn, Thêm mới, Thao tác (xuất dữ liệu, hóa đơn điện tử). Menu dòng: In, Sửa, Xóa.
- **Form thêm:** sản phẩm trả lại (giá, SL, thành tiền, chiết khấu, tổng); sản phẩm mua mới; khách hàng; bên phải: tổng tiền trả hàng, phí trả hàng, ghi chú, cần trả khách, tiền mặt/chuyển khoản/quẹt thẻ, còn thiếu, loại
  phiếu (bán lẻ, bán sỉ), Lưu.
- Mỗi phiếu sinh thêm một "đơn" trạng thái Thành công, tiền âm, ghi "Trả từ đơn …". Tiền ship không hoàn trong ví dụ đã xem.

## Mẫu in (Cài đặt → Mẫu in)

Soạn mẫu bằng từ khóa dạng `{__TEN_KHACH__}`, có bản xem trước, số bản in, lịch sử. Bốn kiểu in của đơn đều lấy từ đây: Phiếu gửi A4/A5 (chọn được theo hãng), K80, 4 phiếu 1 trang A4, In nhãn 105 x 60 mm.

Phiếu gửi A4/A5 chọn được mẫu theo hãng. **Mẫu của SPX** ("Shopee Express") khác mẫu chung: có mã chia, mã khu vực, dòng "ĐƠN NGOÀI SÀN", mã QR vận đơn, mã chia trả hàng, và tiền thu ghi "XEM TRÊN ỨNG DỤNG TÀI
XẾ" thay vì số tiền. Đơn SPX đã xem có đủ 4 kiểu in như mọi đơn, không có mục nào là nhãn riêng của SPX.

## Gửi vận chuyển, In, Lịch trình (đọc từ Nhanh 23/12/2026)

- **Gửi vận chuyển.** Trái "Đơn hàng": Tiền hàng, Khối lượng, Tổng cước, tích "Lấy theo phí HVC", ô "Phí ship báo khách", Thu
  người nhận, Thanh toán cho người gửi. Phải "Bảng giá vận chuyển": Mã khuyến mại, Giao hàng một phần, Hàng dễ vỡ, Gộp kiện,
  "Thu phí khi khách từ chối nhận hàng" + số tiền (30.000), khối lượng, dài, rộng, cao, bảng hãng để chọn.
- Khi mở đơn, Nhanh điền sẵn: Thu phí khi từ chối bật 30.000; khối lượng 100 g, 30 x 20 x 10 cm.
- **Mở tab Xác nhận của đơn "Mới" là đơn sang "Đang xác nhận" ngay,** chưa cần Lưu; lịch trình ghi "Xác nhận: Mới → Đang xác
  nhận" với tên người mở. Vì vậy khi xem Nhanh không mở tab này ở đơn Mới.
- **Đơn "Mới" gửi hãng thẳng được** từ menu trạng thái, không phải xác nhận trước.
- Khối Đơn hàng: Nguồn đơn hàng (có nút thêm nguồn), Nhãn, Nhân viên bán hàng, loại đơn. Thanh dưới: Trạng thái đơn hàng + ô Lý do.
- **Xác nhận** có cùng khối tùy chọn đó, thêm Tự vận chuyển, Ngày giao hàng, Khai giá. Cuối màn: Thu khách, Trả shop.
- **In & đóng gói:** chọn 1 trong 4 kiểu in; bấm kiểu in là đơn sang Đang đóng gói, kể cả đơn Mới chưa gửi hãng. Xem lại 02/01/2027: mỗi lần bấm là một lệnh gọi máy chủ để tải phiếu, lịch trình thêm một dòng "In đơn hàng", lần đầu kèm "Đã xác nhận → Đang đóng gói"; không chờ Lưu hay Hủy ở hộp in. **Không có nút gửi hãng, không
  cảnh báo thiếu mã vận đơn.** Mã vận đơn SPX chỉ có sau khi gửi hãng, nên thứ tự
  thật là gửi hãng rồi in; mã nằm trên phiếu dạng mã vạch để shipper quét.
- **Lịch trình:** bảng ID, Người thao tác (tên + giờ), Hành động, Trạng thái (trước → sau), mới nhất trước, hiện hết. Khối bên
  phải tab Thông tin cũng hiện hết, có "Sao chép liên kết".
- **Trang hành trình** (biểu tượng mở ở đầu khối Lịch trình, mở trang mới; "Sao chép liên kết" chép link trang này). Từ trên xuống: địa chỉ nhận
  hàng (SĐT che giữa), sản phẩm, tổng tiền hàng, chiết khấu, phí vận chuyển, tổng thanh toán, Vận chuyển (logo hãng, các chặng nối bằng đường kẻ dọc,
  mới nhất trước: "9 giờ trước", giờ, "Đơn hàng đã đến kho …").

## Các màn phụ trong menu Đơn hàng (đọc từ Nhanh 23/12/2026, chỉ xem)

- **Đơn trùng.** Lọc: Ngày (mặc định 3 ngày gần nhất), Khách hàng, Kho hàng, Trạng thái, Kênh bán. Nút Xuất dữ liệu. Mỗi **khách** một dòng: Tên
  khách, Điện thoại, Địa chỉ, Tổng đơn. Bấm số điện thoại hoặc Tổng đơn → mở danh sách đơn, lọc sẵn khách đó và khoảng ngày đó. Không
  có nút xử lý trùng.
- **Đóng gói** (quét mã). Trái, từ trên xuống: **Quét mã vạch** (Kho hàng; chọn "ID đơn hàng / Mã vận đơn" hoặc "ID đơn sàn / Mã vận đơn sàn";
  ô mã đơn; ô Sản phẩm; bảng Sản phẩm, Số lượng đặt, Đã nhặt hàng, dòng Tổng số cần lấy); **Đơn đã đóng gói** (Đơn hàng, Hãng vận
  chuyển, Khách hàng, Sản phẩm; nút In đơn); **Cho vào biên bản bàn giao** (Chọn biên bản, Lưu). Phải: hướng dẫn. Quét đơn → quét từng
  sản phẩm → đủ số lượng thì đơn tự sang **Đã đóng gói**, hoặc bấm "Xác nhận đã đóng gói". Có âm thanh báo lỗi và báo xong.
- **Biên bản bàn giao.** Tab: Biên bản bàn giao, Đơn hàng đã bàn giao, Sản phẩm đã bàn giao. Lọc: Ngày, Cửa hàng, Hãng, ID, Người tạo, ID đơn hàng,
  Ghi chú, Loại, Kiểu. Cột: ID + hãng, Cửa hàng, Loại ("Gửi HVC chuyển đi"), SLSP, Số đơn, Đơn đã gửi HVC, chưa lấy, đang chuyển, hủy, thành
  công, hoàn, ghi chú, người tạo, tệp. Menu dòng: Thêm đơn hàng vào biên bản, Gửi biên bản sang HVC, In bảng tổng hợp sản phẩm, In rút
  gọn, In đầy đủ, In danh sách mã vận đơn, Xóa. **Biên bản mới nhất của shop là 31/03, hãng Best.** Chưa mở form Thêm mới.
- **Đơn chờ gửi vận chuyển.** Đơn gửi hãng bị lỗi (không kết nối được, thiếu thông tin, địa chỉ bị hạn chế). Tab: Cần gửi lại, Chờ xác thực kho, Đã huỷ.
  Lọc: Kho hàng, Hãng, ID đơn hàng. Cột: ID đơn hàng, Khách hàng, Hãng vận chuyển, Tags, Trạng thái, **Lỗi**. Thao tác: Gửi lại, Gắn tag, Đổi trạng
  thái, In, Xóa. Lúc xem: 0 đơn.
- **Khiếu nại** (là tab trong danh sách đơn). Tab con: Tất cả, Mới, Đang xử lý, Đã xử lý chờ kết quả, Xử lý thành công, Xử lý thất bại, Cần kiểm soát.
  Lọc: ID, Ngày tạo, Thời gian xử lý, Hãng, Trạng thái, Trạng thái khiếu nại, Người tạo khiếu nại, Người tạo, Lý do khiếu nại. Cột: người tạo + giờ, Mã đơn
  hàng, Hãng, TT đơn hàng, Lý do, Khiếu nại, Trả lời, Trạng thái khiếu nại, tệp. Nút: Import khiếu nại từ Excel, Xem thông tin vận chuyển. **Người
  trả lời là Nhanh**, vì đơn gửi hãng qua Nhanh. 22 khiếu nại, mới nhất 08/04, hãng Best. Chưa mở form tạo khiếu nại.
- **Đối soát.** Tab: POS Đơn tự kết nối (Thêm mới, Xuất dữ liệu; cột ID, Ngày thanh toán, Số đơn hàng, Phí vận chuyển, Hãng, Số tiền, Ghi chú, Người tạo), POS Đơn gửi
  qua Nhanh (tab con Đã thanh toán, Đơn hàng đã thanh toán, Nợ cước), Sàn TMĐT. Lúc xem: không có dữ liệu ở hai tab POS.
- **Xác nhận thanh toán.** Tab con: Tất cả thanh toán, Chờ thanh toán, Đã thanh toán. Lọc: Cửa hàng, Ngày tạo, Số tiền, Mã (nội dung) giao dịch, ID đơn hàng, Loại
  giao dịch, Ngân hàng, Số tài khoản. Cột: ID đơn hàng, Khách chuyển khoản, Mã giao dịch, Số tài khoản, Ngày giao dịch, Cửa hàng, Nội dung giao dịch, Người
  xác nhận. Nút: Tải giao dịch, Xuất dữ liệu. Lúc xem: 0 dòng.
- **Lịch sử sửa xóa.** Lọc: Kênh bán, ID đơn hàng, Ngày, Khách hàng, Thao tác, Người thao tác. Cột: ID đơn hàng, Người thao tác, Hành động, Khách hàng, Trạng thái.

## Form thêm đơn, xem tối 23/12/2026 (mở form, thử rồi rời đi, không lưu)

- Đầu form có băng: "Tính năng sẽ ngừng hỗ trợ… Bạn cần sử dụng phiên bản mới v2". Bản đã xem là bản cũ (`/order/manage/add`); **bản V2 chưa mở xem**.
- **Món hết hàng:** gõ đúng mã một màu, size đang có thể bán âm thì dòng vẫn được thêm vào đơn. Cột T cạnh ô SL hiện số tồn màu đỏ. Không có câu báo, nút Lưu vẫn bấm được.
- **Chọn khách cũ:** gõ SĐT hiện gợi ý tên kèm SĐT; chọn thì Tên, Địa chỉ, Phường xã của khách được chép vào các ô của đơn, hiện thanh số đơn, cấp độ và khối Đơn hàng gần đây. Cạnh ô Điện thoại có nút lưu khách. Địa chỉ sau đó là của riêng đơn, sửa ngay trong form.
- **Trùng SĐT (xem 28/12/2026, chỉ xem):** Nhanh coi một SĐT là một khách. Màn Đơn trùng 26–28/12 có 4 SĐT, mỗi số 2 đơn; tra từng số ở Danh sách
  khách hàng đều ra đúng 1 hồ sơ, kể cả khi hai đơn khác kênh (Facebook và API). CRM làm theo: lên đơn không chọn khách mà SĐT đã có hồ sơ thì đơn
  gắn vào hồ sơ đó, tên hồ sơ giữ nguyên, người nhận trên đơn theo tên đã gõ. Chưa thử trên Nhanh: gõ tên khác thì tên hồ sơ có đổi không.
- Giá bán ở từng dòng là ô nhập. Cạnh ô trạng thái có dấu hỏi: "Trạng thái được ghi nhớ và chọn sẵn cho lần tiếp theo".
- Trong trang có câu "Lưu đơn nháp khi khách chưa chốt mua sản phẩm, chỉ cung cấp tên, số điện thoại"; chưa tìm ra nó gắn với nút nào.

## Form thêm đơn V2 và đơn trả hàng, xem tối 23/12/2026 (chỉ xem, không lưu)

**Form thêm đơn V2** (`/order/manage/add2`, mục "Thêm mới V2" ở nút dấu cộng trên đầu trang):
- Cùng bố cục với mục "Form thêm, sửa đơn" ở trên: Khách hàng (tab Xuất hóa đơn), Đơn hàng, Sản phẩm (tab Quà tặng), Vận chuyển, Thanh toán, thanh dưới. Plan Đơn hàng đang theo đúng bản này.
- Cột bảng sản phẩm: Sản phẩm, khối lượng, Giá bán (kèm VAT), SL, T, Tiền hàng, Chiết khấu (% hoặc $), Đơn giá sau CK, Thành tiền, Thanh toán.
- Món hết hàng: như bản cũ, vẫn thêm được, cột T hiện số màu đỏ, không báo, không chặn.
- Ô Trạng thái đơn hàng lúc thêm có 7 lựa chọn: Mới, Đã xác nhận, Đang xác nhận, Chờ xác nhận, Hết hàng, Hệ thống hủy, Thất bại.
- Mũi tên cạnh nút Lưu: một công tắc "Gửi sang hãng vận chuyển".

**Đơn trả hàng** (xem một phiếu trả, đơn trả và đơn gốc của nó):
- Mỗi phiếu trả sinh **một đơn riêng**, có ID trong dãy ID đơn hàng. Loại đơn: "Khách trả lại hàng". Trạng thái **Thành công ngay lúc tạo** (lịch trình chỉ có một dòng "Tạo đơn hàng → Thành công"). Hãng: "Tự Vận Chuyển". Nguồn đơn giống đơn gốc.
- Đơn trả chỉ chứa món khách trả, giá và chiết khấu như lúc mua. Khối Thanh toán: Chuyển khoản bằng số tiền trả khách, **Thu người nhận là số âm** bằng số đó. Chi tiết chỉ có tab Thông tin và API.
- Đơn trả có dòng "Từ đơn hàng <ID đơn gốc>". Đơn gốc giữ nguyên Thành công, có thêm dòng "Đơn khách trả lại hàng <ID đơn trả>"; lịch trình đơn gốc không thêm dòng nào.
- Cùng giây đó sinh phiếu kho "Nhập giao hàng" (màn "Hóa đơn trả hàng"), ghi chú "Trả từ đơn: <ID đơn gốc>", có dòng "Từ đơn hàng <ID đơn trả>" và "Tiền chuyển khoản từ đơn hàng".
- Màn Trả hàng (`/pos/return/index`): nút Tìm hóa đơn, Thêm mới, Thao tác. Cột: Người tạo, ID (kèm kho và ký hiệu [G]), Khách hàng, Sản phẩm, Giá bán, SL, VAT, chiết khấu, Trả lại, Phí trả hàng, Tổng tiền, ghi chú kèm "ID đơn hàng" (link tới đơn trả). Tháng 12 có 221 phiếu.
- Đơn gốc của 5 phiếu mở xem tối 23/12 đều Thành công; cộng 4 phiếu xem lần trước là 9 trên 9.
- Mục "Tạo phiếu trả hàng" ở menu trạng thái (bấm trên đơn test 24/12, chủ shop cho phép): hiện popup "Tạo phiếu trả hàng" có ô Hình thức (mặc định Đơn giao hàng) và nút Tạo phiếu. Bấm Tạo phiếu thì mở form Thêm đơn hàng điền sẵn khách, địa chỉ, ghi chú, sản phẩm và giá của đơn gốc; Loại đơn "Khách trả lại hàng" kèm ID đơn gốc; trạng thái chọn được Mới, Đã xác nhận, Đang chuyển (mặc định), Thành công; chân form ghi "Trả khách" và "Thu shop"; đầu form có khối hướng dẫn hai bước (làm đơn trả, rồi trả tiền hoặc làm đơn đổi hàng). Chưa bấm Lưu thì chưa có gì được tạo. Bấm Lưu trên đơn gốc đang ở trạng thái Mới: Nhanh không chặn, sinh đơn trả trạng thái Đang chuyển, tiền thu âm, ghi chú tự thêm "Trả từ đơn: <ID>". Menu của đơn trả đang Đang chuyển: Xóa, Copy đơn hàng, Tạo link thanh toán, hai mục hóa đơn điện tử.
- Form Thêm đơn hàng (bản V2) **bắt nhập địa chỉ khách**: thiếu thì báo "Bạn chưa nhập địa chỉ khách hàng", không lưu. Ô Phí ship báo khách tự điền theo cài đặt. Đơn tích "Tự vận chuyển" thì menu trạng thái không có mục Gửi sang hãng vận chuyển.

## Tab của chi tiết đơn, xem lại tối 23/12/2026

- Đơn Đã xác nhận, chưa gửi hãng: Thông tin, Xác nhận, In & đóng gói, Gửi vận chuyển, API.
- Đơn Đang chuyển và đơn Thành công (mỗi loại mở một đơn): Thông tin, In & đóng gói, Thanh toán, API. **Không thấy tab Lịch trình**; lịch trình là một khối trong tab Thông tin. Điều này khác dòng "Đang chuyển = Thông tin, Lịch trình, …" ghi ở trên; cần xem lại trước khi dựng.
- Đơn chưa gửi hãng đã có sẵn hãng, tài khoản kết nối, dịch vụ và phí vận chuyển (chọn lúc lên đơn).
- Chiết khấu dòng ở các đơn tối 23/12: 99.000 đến 209.000 trên giá 339.000 đến 389.000, tức khoảng 29% đến 54%.

## Tab Gửi vận chuyển, In & đóng gói và form trả hàng, xem lại tối 23/12/2026 (chỉ xem)

- **Gửi vận chuyển** (đơn Đã xác nhận): trái là khối Đơn hàng (thanh số đơn; Tiền hàng, Khối lượng, Tổng cước, ô tích Lấy theo phí HVC, Phí ship báo khách, Thu người nhận, Thanh toán cho người gửi). Phải là Bảng giá vận chuyển: Mã khuyến mại; công tắc Giao hàng một phần, Hàng dễ vỡ, Gộp kiện; **Khai giá là công tắc kèm ô Giá trị khai giá** (điền sẵn bằng tiền thu); công tắc Thu phí khi khách từ chối nhận hàng kèm ô Giá trị phí cần thu (30.000); KL, dài, rộng, cao; bảng Hãng, Cước của Nhanh.vn, Cước tự kết nối; ô đồng ý quy định; nút Gửi hãng vận chuyển; 4 dòng ghi chú. Khớp plan việc 5.
- **In & đóng gói** (đơn Đã xác nhận): khối In phiếu gửi (câu "Đơn sẽ chuyển trạng thái thành Đang đóng gói"; Khổ A4 | A5, Khổ 80mm, In 4 phiếu gửi 1 trang A4, In nhãn; Lý do không nhặt được hàng có hai lựa chọn Hết hàng, Lý do khác, nút Lưu); khối Thống kê trạng thái đơn hàng của khách (Sản phẩm, ĐVT, khối lượng, Giá bán, IMEI, VAT, SL, chiết khấu, Thành tiền, Mô tả, dòng Tổng); khối Đổi kho hàng. Khớp plan việc 6.
- **Màn Trả hàng, nút Tìm hóa đơn:** popup lọc ID hóa đơn, SĐT khách hàng, Ngày tạo; câu "Bạn vui lòng điền ID hóa đơn hoặc Số điện thoại khách hàng"; cột ID, Người tạo, Khách hàng, Sản phẩm, Tổng tiền, Ghi chú.
- **Màn Trả hàng, nút Thêm mới** mở màn **"Trả hàng không cần hóa đơn"**: ô tìm sản phẩm trả lại (Giá bán, Số lượng, Thành tiền, Chiết khấu, Tổng); ô Sản phẩm mua mới; tab Khách hàng, Xuất hóa đơn, Quà tặng; bên phải Tổng trả (Tổng tiền trả hàng, Phí trả hàng, Ghi chú hóa đơn trả), Cần trả khách (Tiền mặt, Chuyển khoản, Quẹt thẻ), Còn thiếu, Loại phiếu* (Bán lẻ, Bán sỉ), nút Lưu.

## Đổi trả theo tài liệu chính thức của Nhanh (đọc 24/12/2026)

Nguồn: `pos.manual.nhanh.vn/pos/don-hang/quy-trinh-xu-ly-don/doi-tra-don-hang` và `pos.manual.nhanh.vn/pos/kenh-ban/cua-hang/tra-hang`.

- Từ đơn gốc, chọn "Tạo phiếu trả hàng", loại trả hàng **"Tại quầy"** hoặc **"Chuyển hàng"**. (Trong menu Thao tác của chi tiết đơn, hai mục này mang tên "Trả lại (Tại quầy)" và "Trả lại (Đơn hàng)"; thấy cả hai ở một đơn Đang chuyển.)
- **Chuyển hàng:** sinh một đơn "Tự vận chuyển", loại "Khách trả lại hàng". Trạng thái mặc định là Đang chuyển khi chưa nhận hàng, chọn được trạng thái khác trước khi Lưu; đổi sang Thành công khi đã nhận hàng, lúc đó hệ thống sinh phiếu nhập kho [G]. Trạng thái mặc định đặt ở Cài đặt đơn hàng. Doanh thu đơn gốc không đổi. Tiền trả khách điền ở ô tiền mặt hoặc chuyển khoản.
- **Tại quầy:** sinh hóa đơn trả hàng kiểu [L] bán lẻ, ghi chú ID đơn gốc; đơn gốc được ghi chú đã bị trả lại tại quầy.
- Khách đổi sang sản phẩm khác: lập đơn trả cho món cũ rồi lập đơn mới cho món mới.
- Tài liệu **không nêu điều kiện nào về trạng thái của đơn gốc**.
- Màn Trả hàng: "Trả hàng không cần hóa đơn" dùng khi không có hóa đơn cũ; "Tìm hóa đơn" lọc theo ID hóa đơn, SĐT khách, ngày tạo.
- Bấm thử "Trả lại (Đơn hàng)" trên Nhanh ngày 24/12: lớp kiểm tra tự động của phiên chặn, chưa xem được bước sau.

## Thấy thêm khi xóa dữ liệu test, 24/12/2026

- **Không xóa được đơn đang chuyển, thành công hoặc đã chuyển hoàn:** Nhanh báo đúng câu đó. Phải đổi trạng thái trước (đã đổi đơn trả test sang Hệ thống hủy rồi mới xóa được). Đơn Mới xóa được.
- **Đổi sang trạng thái hủy bắt chọn lý do:** thiếu thì báo "Bạn chưa chọn lý do thay đổi trạng thái". Lý do của Hệ thống hủy gồm: Đơn trùng, Không gọi được khách, Hết hàng, Lý do khác, và vài lý do của gian hàng.
- **Chi tiết đơn, nút Thao tác:** Xóa, Đổi trạng thái, Đổi kho hàng, Copy đơn hàng, Gửi lại Email đơn hàng, Gửi trạng thái cho Open API, hai mục hóa đơn điện tử.
- **Lịch sử sửa xóa của đơn hàng:** cột ID đơn hàng, Người thao tác, Hành động, Khách hàng, Trạng thái.
- **Phiếu kho, menu dòng:** In phiếu, Sửa phiếu, In mã vạch sản phẩm trong phiếu, In IMEI sản phẩm phiếu XNK, Xuất Excel in mã vạch bằng Bartender, Xóa phiếu. Phiếu do đơn hàng sinh ra không có Sửa phiếu.

## Thử lần hai bằng dữ liệu test, 24/12/2026 (chủ shop cho phép tạo rồi xóa)

Một sản phẩm test không nhập kho (tồn 0), một đơn test Tự vận chuyển, hai đơn trả test. Xong đã xóa hết.

- **Lưu đơn khi tồn 0:** Nhanh cho lưu đơn Mới và cho chuyển sang Đang chuyển. Khi đó sản phẩm hiện Đang giao hàng 1, Tồn trong kho −1, Có thể bán −1. Hủy và xóa đơn thì các số về lại 0.
- **Địa chỉ:** đơn Tự vận chuyển chỉ cần gõ ô Địa chỉ, không bắt chọn Tỉnh, Quận, Phường.
- **Hộp Đổi trạng thái** (chi tiết đơn → Thao tác): chọn được cả 18 trạng thái. Lý do theo trạng thái:
  - Khách hủy: Đặt nhầm sản phẩm; Phí vận chuyển cao; Không muốn chuyển khoản; Đơn trùng; Không gọi được khách; Khách không mua nữa; Thời gian giao hàng lâu; Đã mua tại quầy; Lý do khác.
  - Hết hàng: Hết hàng; Lý do khác.
  - Hệ thống hủy: Đơn trùng; Không gọi được khách; Hết hàng; Lý do khác; Không liên hệ được với gian hàng; Gian hàng không bán hàng online/bán lẻ/ngoại tỉnh; Gian hàng không bàn giao hàng cho HVC; HVC đến lấy hàng muộn; Sai địa chỉ kho lấy hàng; Tự vận chuyển.
  - HVC hủy và các trạng thái không phải hủy: không có ô Lý do.
  - Chọn "Lý do khác" không hiện ô gõ thêm.
- **Đơn Tự vận chuyển đổi thẳng Mới → Đang chuyển → Khách hủy được.** Sau khi Khách hủy, chi tiết đơn có lại tab Xác nhận.
- **Menu Thao tác của chi tiết đơn** khi Đang chuyển: Xóa, Đổi trạng thái, Đổi kho hàng, Copy đơn hàng, Gửi lại Email đơn hàng, **Trả lại (Đơn hàng)**, **Trả lại (Tại quầy)**, Gửi trạng thái cho Open API, hai mục hóa đơn điện tử. Khi Khách hủy có thêm Sửa. Hai mục Trả lại không có ở đơn Mới.
- **Trả hàng:** bấm Trả lại (Đơn hàng) mở thẳng form đơn trả (không qua popup chọn Hình thức). Đơn gốc Đang chuyển vẫn lưu được đơn trả. Bấm lần hai cho cùng đơn gốc (đơn chỉ có 1 món) vẫn điền sẵn số lượng 1 và **vẫn lưu được**: Nhanh không chặn trả quá số đã mua. Đơn gốc hiện thêm dòng "Đơn khách trả lại hàng: Có 2 Đơn hàng". Chi tiết đơn trả chỉ có tab Thông tin và API; menu Thao tác không có Trả lại.
- **Xóa đơn:** hộp "Thông báo: Bạn có chắc chắn muốn xóa?", một nút Xóa đỏ, không hỏi lý do. Đơn Đang chuyển: báo "Bạn không thể xóa đơn hàng đang chuyển, thành công hoặc đã chuyển hoàn". Đơn Khách hủy, Hệ thống hủy: "Xóa thành công". Đơn gốc có hai đơn trả vẫn xóa được, đơn trả còn nguyên và vẫn ghi "Từ đơn hàng <ID đã xóa>".
- **Lịch sử sửa xóa** (tab cạnh danh sách đơn): cột ID đơn hàng, Người thao tác kèm giờ, Hành động (Xóa đơn hàng), Khách hàng (tên, SĐT, địa chỉ), Trạng thái lúc xóa; lọc theo Kênh bán.
- **Hồ sơ khách:** lần này Nhanh có tạo hồ sơ khách (loại Khách lẻ, các cột tiền và lần mua để trống) sau khi đơn sang Đang chuyển; lần thử trước đơn chỉ ở Mới thì không thấy hồ sơ. Đã xóa hồ sơ test.
- **Phân quyền xem dữ liệu:** các công tắc áp cho **cả shop**, không bật riêng cho một tài khoản được; shop đang tắt hết. Vì vậy không thử được bằng dữ liệu test mà không đổi quyền của nhân viên thật. Muốn thấy màn của nhân viên đổi ra sao còn phải đăng nhập bằng tài khoản nhân viên.

