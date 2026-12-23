# Plan module Đơn hàng

Trạng thái: **chủ shop đã chốt giao diện Phần A (23/12/2026)**; còn việc 10 rồi việc 9. Bản 3 (22/12/2026: mở lại đơn hủy, 4 kiểu in, phiếu gửi theo mẫu SPX của Nhanh, phiếu trả hàng). Nội dung của Nhanh: `docs/luong-nhanh/don-hang.md`. Giao diện: `DESIGN.md`.
Làm lần lượt từ việc 1. Xong việc nào đánh dấu `[x]` ở mục "Tiến độ". Phát sinh khác plan thì dừng và hỏi.

**Mục tiêu:** một đơn đi hết: Thêm đơn → Đã xác nhận → Gửi SPX → In → Chờ thu gom → Đang chuyển → Thành công, hoặc Thất bại →
Đang hoàn → Đã hoàn. Mọi thứ của đơn mở ngay trên danh sách, không chuyển trang.

**Cách làm:** chỉnh màn đang có ở `console/src/screens/don/`, không viết lại từ đầu. Dữ liệu giả nằm ở máy chủ giả
(`console/qa/fakeDon.ts`), màn gọi đúng API như thật, nên lúc nối API không phải làm lại màn.

**Khóa nghĩa là:** vẫn hiện đúng chỗ như Nhanh, chữ mờ, có hình ổ khóa, không bấm được. Cuối menu có một dòng "Mục có khóa sẽ làm sau".

## Tiến độ

Phần A, dữ liệu giả:

- [x] 1. Danh sách, tab, bộ lọc, phân trang
- [x] 2. Menu trạng thái, menu SĐT, chọn nhiều đơn
- [x] 3. Thêm đơn, sửa đơn
- [x] 4. Chi tiết: Thông tin, Lịch trình
- [x] 5. Gửi hãng SPX
- [x] 6. In đơn: 4 kiểu như Nhanh
- [x] 7. Hủy đơn, mở lại đơn hủy, hàng hoàn, phiếu trả hàng
- [x] 8. Tự kiểm trọn luồng ở 1512 và 375 → chủ shop chốt giao diện 23/12/2026
- [ ] 10. Lịch trình dạng đường kẻ, link "Xem hành trình đơn" (dữ liệu giả, làm trước việc 9)
- [ ] 11. Hiện các mục phụ của menu Đơn hàng, **tất cả đều khóa** (chỉ làm menu, không dựng màn)

**Để sau, chưa làm** (chủ shop 23/12/2026: "ghi vào các task nhưng để khóa hết, chỉ làm luồng chính đã"). Nội dung đã ghi sẵn để khi mở khóa thì làm:

- [ ] 12. Đơn trùng
- [ ] 13. Đóng gói bằng quét mã
- [ ] 14. Đơn chờ gửi vận chuyển
- [ ] 15. Yêu cầu về đơn hàng (từ website)
- [ ] 16. Biên bản bàn giao, Khiếu nại, Xác nhận thanh toán

Phần B:

- [ ] 9. Nối API thật: các mục ở "Việc 9", chạy thử với máy chủ thật, commit

Việc chưa xong, gom đủ một chỗ: mục "Còn lại" ở cuối tệp.

## Bảng trạng thái

Tên theo Nhanh. Cột "Của CRM" là khóa backend trả về.

| Tên hiện trên màn | Của CRM | Tab | Tab con |
|---|---|---|---|
| Mới; mở tab Xác nhận thì thành "Đang xác nhận", đứng tên người mở (ghi vào nhân viên bán hàng) | `new` | Xác nhận | |
| Chờ khách xác nhận | `awaiting_customer` | Xác nhận | |
| Đã xác nhận | `confirmed` | In & đóng gói | In vận đơn |
| Đang đóng gói | `packing` | In & đóng gói | Đóng gói |
| Đã đóng gói | `packed` | In & đóng gói | Đơn đã đóng gói |
| Chờ thu gom | `awaiting_pickup` | Đang chuyển | |
| Đang chuyển | `shipping` | Đang chuyển | |
| Thất bại | `delivery_failed` | Cần xử lý | Cần xử lý |
| HVC hủy | `cancelled`, loại `carrier` | Cần xử lý | HVC hủy đơn |
| Đang hoàn | `returning` | Cần xử lý | Xác nhận hoàn |
| Xác nhận hoàn: hãng đã trả hàng về, kho chưa nhận | `returning`, vận đơn `returned` | Cần xử lý | Xác nhận hoàn |
| Hết hàng | `out_of_stock`; `cancelled` loại `out_of_stock` | Cần xử lý | Hết hàng |
| Thành công, Đã hoàn, Khách hủy, Hệ thống hủy | `delivered`, `returned`, `cancelled` | Tất cả | |

Nhanh không có, CRM có, vẫn phải hiện để không mất đơn:

| Tên | Khi nào | Tab |
|---|---|---|
| Nháp | Đơn lưu dở | Xác nhận |
| Chờ duyệt giảm giá | Giảm tay vượt mức shop đặt | Xác nhận |
| Đang gửi hãng | Vài giây chờ SPX trả lời, hoặc chưa rõ kết quả | Đang chuyển |
| Đang yêu cầu hủy | Đã báo hãng hủy, chờ hãng trả lời | Cần xử lý, tab con Cần xử lý |

---

## Việc 1. Danh sách, tab, bộ lọc, phân trang

**Mở từ đâu:** menu trái "Đơn hàng".

**Hiện gì,** từ trên xuống:
- Tiêu đề, nút **Thêm mới** góc phải. Bỏ toàn bộ ô con số tổng quan.
- Tab có số đếm: Tất cả, Xác nhận thanh toán, Xác nhận, In & đóng gói, Đang chuyển, Cần xử lý, Thanh toán, Khiếu nại, GH1P. Tab
  In & đóng gói và Cần xử lý có thêm hàng tab con.
- Một hàng bộ lọc: Ngày tạo, ô tìm (ID, SĐT, tên khách), Trạng thái, Hãng vận chuyển, Nguồn đơn hàng, Nhân viên bán hàng, nút Lọc thêm.
- Bảng: ô tích; ID + giờ + nguồn; Khách (SĐT, tên, địa chỉ); **mỗi sản phẩm một dòng: ảnh, tên - màu - size, giá, số giảm màu cam,
  SL**; Vận chuyển (hãng, mã vận đơn); Tiền thu (tổng giảm, số phải thu); Ghi chú; nút Trạng thái.
- Nút **Cột** (máy tính, chủ shop duyệt 23/12): tích để hiện hay ẩn cột, ghim trái hoặc phải, "Về mặc định". ID và Sản phẩm luôn
  hiện. Bật thêm được: Ngày tạo, Nguồn đơn hàng, Địa chỉ giao, Đã nhận, Ghi chú, Tổng đơn, Giảm giá, Đã trả, Nhân viên bán hàng. Lưu trên
  trình duyệt; lưu theo tài khoản cần thêm API (việc 9, chưa duyệt).
- Chân bảng: "1 - 50 / tổng số", chọn 20/50/100 dòng, Trước, Sau.
- Bảng vừa màn hình: tiêu đề, tab, bộ lọc, chân bảng đứng yên, chỉ các dòng đơn cuộn.
- Điện thoại: mỗi đơn một thẻ, vẫn đủ từng sản phẩm có giá.

**Bấm từng bước:**
1. Bấm tab → bảng đổi đơn, về trang đầu, bỏ tích.
2. Chọn bộ lọc → bảng và số đếm trên tab đổi ngay. Bộ lọc đang bật hiện thành chip, bấm x để bỏ, có "Xóa lọc".
3. Bấm ID hoặc dòng đơn → mở chi tiết (việc 4). Đóng lại vẫn đúng chỗ đang xem.

**Khóa gì:** tab Xác nhận thanh toán, Thanh toán, Khiếu nại, GH1P; tab con Vượt cân, Chuyển chậm, Đơn đặt trước; lọc theo Sản phẩm,
Mã vận đơn, Cửa hàng; lưu bộ lọc; nút kênh sàn (Shopee, Tiktok, Lazada, Tiki); nhập từ file.

**Khi lỗi:** đang tải hiện khung xám, không hiện "0 đơn". Không có đơn: một câu và nút Xóa lọc. Lỗi mạng: một câu và nút Thử lại.

**API và cách kiểm:** `listOrders`, `countOrders`. Thiếu: dòng sản phẩm, giá, tổng giảm, địa chỉ, ghi chú (việc 9). Kiểm: đơn 1 món, 4 món, tên
dài, giảm giá, chưa có địa chỉ, 0 đơn, hơn 1 trang.

## Việc 2. Menu trạng thái, menu SĐT, chọn nhiều đơn

**Mở từ đâu:** nút Trạng thái ở cuối dòng; mũi tên cạnh SĐT; ô tích đầu dòng.

**Hiện gì:** menu trạng thái như bảng dưới.

| Trạng thái | Làm ngay | Khóa |
|---|---|---|
| Mới, Đang xác nhận, Chờ khách xác nhận, Nháp, Hết hàng (đơn chưa hủy) | Xác nhận đơn hàng, Gửi sang hãng vận chuyển (tự xác nhận trước), Chờ khách xác nhận, Sửa, Hủy đơn | Xóa, Tạo phiếu trả hàng |
| Chờ duyệt giảm giá | Duyệt giảm giá (người có quyền), Sửa, Hủy đơn | Xác nhận đơn hàng, Xóa |
| Đã xác nhận, Đang đóng gói, Đã đóng gói | Gửi sang hãng vận chuyển, Sửa, Hủy đơn | Xóa, Tạo phiếu trả hàng |
| Chờ thu gom, Đang chuyển | Báo hãng vận chuyển hủy đơn | Tạo phiếu trả hàng |
| Thất bại | Xem vận đơn, Báo hãng hoàn hàng | Khiếu nại, Tạo phiếu trả hàng |
| Đang hoàn, Xác nhận hoàn | Nhận hàng hoàn | Khiếu nại, Tạo phiếu trả hàng |
| Thành công | Tạo phiếu trả hàng | Đã đối soát đơn hàng |
| Đang gửi hãng, Đang yêu cầu hủy | Kiểm tra với hãng, Xem chi tiết | Sửa, Hủy đơn, Xóa |
| Khách hủy, Hết hàng (đơn đã hủy), **chưa từng gửi hãng** | Xác nhận đơn hàng, Gửi sang hãng vận chuyển, Sửa | Xóa, Tạo phiếu trả hàng |
| Hệ thống hủy | Gửi sang hãng vận chuyển, Sửa | Xóa, Tạo phiếu trả hàng |
| Khách hủy **đã gửi hãng**, HVC hủy, Đã hoàn | Xem chi tiết | Tạo phiếu trả hàng |

"Tạo phiếu trả hàng" ở trạng thái khác Thành công: hiện như Nhanh nhưng khóa, ghi "Chỉ tạo khi khách đã nhận hàng" (lý do ở việc 7).

Khóa ở mọi trạng thái: Copy đơn hàng, Tạo link thanh toán, Hóa đơn bán lẻ, bán sỉ, Hóa đơn điện tử nháp, Phát hành hóa đơn điện tử.

Menu SĐT: Lọc đơn của khách, Tạo đơn cho khách, Gọi điện, Sao chép số.

**Bấm từng bước:**
1. Tích đơn → hiện thanh "Đã chọn n đơn" với: Xác nhận, Gửi sang hãng, In đơn, Bỏ chọn.
2. Bấm Xác nhận → làm lần lượt → báo "Đã xác nhận n đơn", đơn không làm được thì liệt kê kèm lý do.

**Khóa gì** (thanh chọn nhiều): đổi hãng, gắn nhãn, đổi nhân viên, đổi kho, gộp, tách, xuất dữ liệu, biên bản bàn giao, xóa.

**Khi lỗi:** đơn vừa bị người khác sửa → "Đơn vừa đổi ở chỗ khác", tải lại đơn đó. Thiếu quyền → mục mờ, ghi cần quyền gì.

**API và cách kiểm:** `confirmOrder`, `approveOrderDiscount`, `setOrderPending`, `listCustomers`. Kiểm mỗi trạng thái đúng menu; chọn lẫn đơn làm được và
không làm được.

## Việc 3. Thêm đơn, sửa đơn

**Mở từ đâu:** nút Thêm mới; "Tạo đơn cho khách" ở menu SĐT; Sửa ở menu trạng thái; tab Xác nhận trong chi tiết. Cả bốn dùng **một form**, mở
trong hộp thoại trên danh sách. Điện thoại: ngăn kéo toàn màn.

**Hiện gì,** đúng thứ tự khối của Nhanh:
1. **Khách hàng:** SĐT, tên, địa chỉ, tỉnh và xã/phường, ghi chú khách hàng (để in), ghi chú CSKH (nội bộ); thanh số đơn thành công và hoàn.
2. **Sản phẩm:** ô tìm; bảng: ảnh, tên - màu - size, giá bán, SL, tồn, tiền hàng, chiết khấu (% hoặc đ), đơn giá sau chiết khấu, thành tiền; dòng tổng.
3. **Vận chuyển:** phí ship báo khách, mã khuyến mại, giao một phần, dễ vỡ, gộp kiện, khai giá, phí thu khi khách từ chối nhận, khối lượng, kích thước, **bảng giá để chọn hãng và dịch vụ** (đơn đã lưu, chưa gửi hãng; đơn mới chưa lưu cần thêm API ở việc 9).
4. **Đơn hàng:** nguồn đơn hàng, nhân viên bán hàng. **Thanh toán:** chiết khấu cả đơn, mã giảm giá. **Đơn hàng gần đây** của khách.
5. **Thanh dưới, luôn thấy:** Trạng thái đơn, Thu khách, Lưu, Lưu và in.

**Bấm từng bước:**
1. Gõ SĐT → tìm khách cũ → bấm chọn → tự điền tên, địa chỉ, hiện đơn gần đây. Không có thì gõ tiếp thành khách mới.
2. Gõ mã hoặc tên sản phẩm → chọn màu, size → thêm một dòng. Chọn lại món đã có thì tăng SL.
3. Đổi SL, chiết khấu → tiền tính lại ngay.
4. Chọn trạng thái: Đã xác nhận (mặc định, như nhân viên đang làm), Mới, Chờ khách xác nhận.
5. Bấm Lưu → hộp đóng → đơn mới ở đầu danh sách, sáng nền một lát.
6. Bấm Lưu và in → lưu xong mở bản in (việc 6).

**Khóa gì:** tab Xuất hóa đơn, tab Quà tặng, cấp độ khách, giá sỉ, VAT, combo, quét mã, chọn kho, thêm nhanh sản phẩm, ghi chú từng món, tự
vận chuyển, ngày giao, mã khuyến mại vận chuyển, lấy theo phí hãng, giao một phần, dễ vỡ, khai giá, gộp kiện, các hãng ngoài SPX, nhãn, loại đơn, đặt
cọc, chuyển khoản, quẹt thẻ.

**Khi lỗi:** thiếu ô bắt buộc → viền đỏ, câu nói cách sửa ngay dưới ô, tự cuộn tới. Hết tồn → báo ở dòng đó, còn bao nhiêu. Chiết khấu quá tiền hàng → không cho
lưu. Đơn có thể trùng → cảnh báo kèm link đơn kia, vẫn cho lưu. Đóng khi đang gõ dở → hỏi lại. Mất mạng lúc lưu → giữ nguyên những gì đã gõ.

**Khác Nhanh, do backend:**
- **Giá bán sửa được từng dòng như Nhanh** (chủ shop 23/12), cao hay thấp hơn giá niêm yết đều được. Màn gửi `unitPrice` chỉ ở dòng
  có giá mới. Việc 9: API tạo và sửa đơn nhận `unitPrice`, ghi ai sửa giá, test trước, reviewer ĐẠT.
- **Khai giá là ô tiền như Nhanh;** để trống thì khai theo tiền hàng sau giảm. Số nhập giữ ở tab đang mở, việc 9 lưu ở máy chủ.
- **Bảng giá SPX chỉ có khi đơn đã lưu.** Thêm đơn mới: lưu xong tự mở tab Gửi vận chuyển. Sửa đơn: bảng giá có ngay trong form.
- **Đơn đã gửi hãng không sửa được** nội dung; form chỉ xem và ghi rõ lý do.

**API và cách kiểm:** `createOrder`, `updateOrder`, `searchVariants`, `listCustomers`, `checkCoupon`, `checkOrderDuplicates`, `addOrderNote`, `/admin-units`. Tính tiền
dùng `len-don/pricing.ts` đã có, khớp backend. Kiểm: khách cũ, khách mới, 1 và 5 món, giảm % và đ, giảm cả đơn, sửa rồi lưu.

## Việc 4. Chi tiết: Thông tin, Lịch trình

**Mở từ đâu:** bấm ID hoặc dòng đơn. Popup trên danh sách; điện thoại là ngăn kéo.

**Hiện gì:** đầu popup có ID, nhãn trạng thái, nút lùi và tới đơn kế, In đơn, Thao tác, đóng. Các tab:

| Tab | Khi nào có | Nội dung |
|---|---|---|
| Thông tin | Luôn có | Dưới đây |
| Xác nhận | Chưa gửi hãng | Form ở việc 3 |
| In & đóng gói | Luôn có | Việc 6 |
| Gửi vận chuyển | Chưa gửi hãng | Việc 5 |
| Lịch trình | Luôn có | Người làm + giờ, hành động, trạng thái trước → sau |
| Thanh toán, API | Khóa | |

Tab Thông tin, bên trái: Khách hàng (thanh số đơn, nguồn, tên, SĐT, địa chỉ, ghi chú); Sản phẩm (ảnh, tên, SL, giá bán, số giảm, tổng); Vận chuyển (tài
khoản, mã vận đơn, dịch vụ, cân nặng, phí). Bên phải: Thanh toán (phí ship báo khách, chiết khấu, **thu người nhận**); Thông tin (cửa hàng, kênh, người phụ
trách, người tạo, giờ); Lịch trình rút gọn, ô thêm ghi chú nội bộ.

**Bấm từng bước:** mở đơn → xem → đổi nhân viên bán hàng hoặc nguồn tại chỗ → thêm ghi chú → đóng, danh sách cập nhật theo. Menu Thao tác giống menu trạng thái ở việc 2.

**Khóa gì:** nhãn, tệp đính kèm, nhà mạng của SĐT, tạo link thanh toán, sửa COD, đổi kho, gửi lại email.

**Khi lỗi:** link đơn không còn → "Không tìm thấy đơn" và nút về danh sách. Người khác vừa sửa → tự tải bản mới; đang gõ dở thì hỏi trước.

**API và cách kiểm:** `getOrder`, `getOrderTimeline`, `updateOrder`, `addOrderNote`, `getShipment`. Kiểm mỗi trạng thái mở đúng tab; dán link mở thẳng một đơn.

## Việc 5. Gửi hãng SPX

**Mở từ đâu:** "Gửi sang hãng vận chuyển" ở menu trạng thái; tab Gửi vận chuyển; thanh chọn nhiều đơn.

**Hiện gì:** trái: tiền hàng, khối lượng, tổng cước, phí ship báo khách, thu người nhận, thanh toán cho người gửi. Phải, như Nhanh: mã khuyến mại, giao một phần, dễ vỡ, gộp kiện, phí thu khi từ chối, khối lượng, kích thước,
bảng giá SPX (dịch vụ, số ngày, phí), nút **Gửi hãng vận chuyển**. Gửi nhiều đơn: bảng tóm tắt từng đơn và phí.

**Bấm từng bước:**
1. Mở ra, phí tự tải. Đổi khối lượng hoặc kích thước → bấm Tính lại phí.
2. Chọn dịch vụ → bấm Gửi hãng vận chuyển → hỏi lại một lần, ghi rõ phí và số tiền thu hộ.
3. Xong → hiện mã vận đơn, đơn sang Chờ thu gom, có nút **In đơn** để in ngay.

**Khóa gì:** hãng ngoài SPX, mã khuyến mại, dễ vỡ, gộp kiện. Giao một phần, phí thu khi từ chối: dùng được, trừ Hỏa tốc của SPX (Hỏa tốc cũng không thu hộ).
Chọn dịch vụ ở tab Xác nhận thì tab Gửi vận chuyển và gửi nhiều đơn dùng đúng dịch vụ đó. Lựa chọn đang giữ trong bộ nhớ trình duyệt, việc 9 lưu vào máy chủ.

**Khi lỗi:** SPX từ chối → hiện lý do, giữ nguyên ô đã nhập để sửa. Phí hết hạn → tự báo giá lại. **Chưa rõ SPX đã nhận chưa** → "Chưa rõ hãng đã nhận", nút Kiểm tra với
hãng, không tự gửi lại để tránh trùng vận đơn. Chưa cài tài khoản SPX → nói rõ và dẫn sang Cài đặt.

**API và cách kiểm:** `requestShippingQuotes`, `listShippingQuotes`, `createShipment`, `resolveShipmentCreate`; dùng lại `useShipSend.ts`. Kiểm: gửi được, bị từ chối, chưa rõ, phí hết hạn, gửi 5 đơn
trong đó 1 đơn lỗi.

## Việc 6. In đơn: 4 kiểu như Nhanh

**Mở từ đâu:** nút In đơn trong chi tiết; tab In & đóng gói; thanh chọn nhiều đơn; Lưu và in; sau khi gửi hãng.

**Hiện gì:** đủ các kiểu in của Nhanh, đều do CRM dựng từ mẫu, không gọi SPX.

- **Tab In & đóng gói của một đơn** có đúng 4 khối như Nhanh: Ghi chú nội bộ; In phiếu gửi (câu "Đơn sẽ chuyển trạng thái thành Đang đóng gói", nút Khổ A4, Khổ A5, Khổ 80mm, In 4 phiếu gửi 1 trang A4, In nhãn, ô Lý do không nhặt được hàng đang khóa); Thống kê trạng thái đơn hàng của khách kèm bảng sản phẩm có dòng Tổng; Đổi kho hàng đang khóa. Cột ĐVT, IMEI, VAT, Mô tả hiện nhưng khóa. **In phiếu gửi là khối chính, ở đầu tab**; Ghi chú nội bộ nằm bên phải khối đó (không có ghi chú thì khối in trải hết ngang); dưới là Thống kê và Đổi kho hàng. Điện thoại xếp dọc theo đúng thứ tự này.
- **Màn in nhiều đơn:** bên trái chọn kiểu và nút In, bên phải bản xem trước.

| Kiểu | Khổ | Nội dung theo mẫu của Nhanh |
|---|---|---|
| Phiếu gửi | A4, A5 | **Mẫu riêng cho SPX của Nhanh:** logo SPX, ID đơn, mã vận đơn; mã vạch; mã chia và mã khu vực in to; Từ, Đến (tên, SĐT, địa chỉ); dòng "ĐƠN NGOÀI SÀN"; nội dung hàng (mã - tên, SL); mã QR vận đơn, mã chia trả hàng; chỉ dẫn giao hàng (cho xem hàng, ghi chú); ngày đặt; khối lượng; tiền thu ghi **"XEM TRÊN ỨNG DỤNG TÀI XẾ"**, không in số |
| 4 phiếu gửi 1 trang | A4 | Như phiếu gửi, thu gọn |
| Phiếu gửi | K80 | Tên shop, mã vạch, tổng thu, người gửi, người nhận, bảng sản phẩm (tên, SL, giá) |
| In nhãn | 105 x 60 mm | Logo hãng, mã vạch, mã đơn; Từ, Đến; mã chia; hàng hóa (tổng SL, từng món); tiền thu; cho xem hàng, ghi chú; "Chuyển hoàn sau 3 lần phát", "Lưu kho tối đa 5 ngày"; khối lượng; ô chữ ký người nhận |

**Mẫu in:** nội dung mẫu để ở **một chỗ riêng**, dùng từ khóa như Nhanh (tên khách, mã vận đơn, tiền thu…), không viết cứng trong màn Đơn hàng. Lúc này mẫu cố định. Màn
cho shop tự sửa mẫu làm ở module Cài đặt (`docs/plan/cai-dat.md`), khi đó không phải làm lại phần in.

**Bấm từng bước:** một đơn: bấm kiểu in → hộp in của trình duyệt. Nhiều đơn: chọn kiểu → xem trước → In. Đơn Mới (tự xác nhận) hoặc Đã xác nhận, chưa gửi hãng: in xong chuyển sang Đang đóng gói như Nhanh. Đơn đã gửi hãng: in không đổi trạng thái.

**Khóa gì:** lý do không nhặt được hàng, đổi kho, sửa mẫu in.

**Khi lỗi:** đơn chưa có mã vận đơn vẫn in được như Nhanh, chỗ mã vạch trên phiếu ghi "Chưa gửi hãng", màn không cảnh báo. In nhiều đơn, đơn lỗi được liệt kê, các đơn khác vẫn in.

**API và cách kiểm:** `getOrder`, `getShipment`, `setPackingStatus`. Kiểm bản in cả 4 khổ, đơn 1 món và 6 món, tên và địa chỉ dài, quét thử mã vạch bằng điện thoại.

## Việc 7. Hủy đơn, mở lại đơn hủy, hàng hoàn, phiếu trả hàng

**Mở từ đâu:** menu trạng thái hoặc Thao tác trong chi tiết. Phiếu trả có thêm màn danh sách riêng: menu trái "Trả hàng".

### 7a. Hủy đơn
- **Chưa gửi hãng:** Hủy đơn → chọn lý do (khách đổi ý, hết hàng, không liên lạc được, sai thông tin, khác) → đơn thành Khách hủy hoặc Hết hàng, hàng về kho bán ngay.
- **Đã gửi hãng:** Báo hãng vận chuyển hủy đơn → chọn lý do → Đang yêu cầu hủy → hãng đồng ý thì hủy; hãng từ chối thì đơn quay về trạng thái cũ và báo lý do.

### 7b. Mở lại đơn đã hủy, như Nhanh
- **Xác nhận đơn hàng:** hỏi lại một lần → đơn về Đã xác nhận.
- **Gửi sang hãng vận chuyển:** mở lại đơn rồi mở luôn tab Gửi vận chuyển.
- **Sửa:** mở form, sửa, chọn trạng thái, Lưu → đơn mở lại với nội dung mới.
- Mở lại thì **giữ hàng lại từ kho và dùng lại mã giảm giá**. Hết hàng → không cho, ghi món nào còn bao nhiêu. Mã hết hạn hoặc hết lượt → báo, cho bỏ mã rồi mở lại.
- Lịch trình ghi ai mở lại, lúc nào. Lần hủy cũ vẫn còn trong lịch trình.

### 7c. Hàng hoàn: khách không nhận, hãng chở về
Đơn Đang hoàn → Nhận hàng hoàn → mỗi món nhập số còn bán được, hỏng, thiếu → Lưu → Đã hoàn, chỉ hàng còn bán được vào kho. Không phải hoàn tiền vì chưa thu.

### 7d. Phiếu trả hàng: khách đã nhận, trả tiền rồi mới trả
**Danh sách Trả hàng,** cột như Nhanh: người tạo + giờ, ID, khách (tên, SĐT), sản phẩm, giá bán, SL, chiết khấu, phí trả hàng, tổng tiền, ghi chú kèm link đơn gốc. Mỗi sản phẩm một
dòng. Bộ lọc: ID, sản phẩm, thời gian, khách hàng. Menu dòng: In, Sửa, Xóa (chỉ khi chưa nhập kho).

**Tạo phiếu:**
1. Mở từ đơn Thành công, hoặc bấm Thêm mới ở danh sách Trả hàng rồi tìm đơn theo ID, SĐT.
2. Món của đơn tự hiện → tích món trả, nhập số lượng. Tổng tiền trả tự tính theo giá khách đã mua.
3. Nhập phí trả hàng nếu có, ghi chú.
4. Khối **Cần trả khách**: số tiền, chọn Tiền mặt hoặc Chuyển khoản.
5. Hàng về ngay thì để nguyên "Đã nhận hàng" (mặc định, như Nhanh) và nhập tình trạng → Lưu → hàng vào kho, ghi tiền hoàn. Hàng chưa về thì bỏ chọn → phiếu ở "Chờ nhận hàng", nhận sau.

**Khóa gì:** Xóa đơn (backend chưa có); sản phẩm mua mới trên phiếu trả (đổi hàng: tạm tạo đơn mới cho khách); quẹt thẻ; trả hàng không có đơn; khiếu nại; xuất dữ liệu; hóa đơn điện tử.

**Khác Nhanh:**
- Nhanh hiện mục Tạo phiếu trả ở mọi trạng thái; CRM chỉ mở ở đơn Thành công. Đơn chưa giao xong mà lập phiếu trả thì hàng vào kho hai lần và hoàn tiền chưa từng thu. Trên Nhanh, 4 trên 4 phiếu đã mở xem
  đều có đơn gốc Thành công.
- Nhanh sinh thêm một "đơn" mang số tiền âm cho mỗi phiếu trả; CRM chỉ có phiếu trả gắn với đơn gốc, để danh sách đơn không lẫn.

**Khi lỗi:** hãng đã lấy hàng, không hủy được → nói rõ, gợi ý Báo hãng hoàn hàng. Trả quá số đã mua, hoặc tổng bán được + hỏng + thiếu khác số trả → không cho lưu. Lưu phiếu xong mà ghi tiền hoàn lỗi →
phiếu vẫn còn, hiện "Chưa ghi hoàn tiền" và nút ghi lại, không tạo phiếu thứ hai.

**API và cách kiểm:** `cancelOrder`, `requestShipmentReturn`, `createReturn`, `receiveReturn`, `listReturns`, `cancelReturn`, `listRefundObligations`, `payRefundObligation`; dùng lại `returnRules.ts`, `receiveRules.ts`. Thiếu: mở lại đơn đã hủy, phí trả hàng
(việc 9). Kiểm: hủy trước và sau khi gửi hãng; mở lại khi còn hàng, hết hàng, mã hết lượt; hoàn đủ, hoàn thiếu 1 món; trả 1 trong 2 món; trả hai lần; có phí trả hàng.

## Việc 8. Tự kiểm trọn luồng

Đi hết ba đường bằng dữ liệu giả, ở 1512 và 375:
1. Thêm đơn 2 món → gửi SPX → in nhãn → Chờ thu gom → Đang chuyển → Thành công → khách trả 1 món.
2. Thêm đơn → sửa địa chỉ → hủy → mở lại → gửi SPX.
3. Đơn Thất bại → Đang hoàn → nhận hàng hoàn → Đã hoàn.

Bước do hãng đổi (Đang chuyển, Thành công, Thất bại) có công tắc giả lập chỉ hiện ở bản dữ liệu giả. Xong thì gửi chủ shop đường link để bấm thử và chốt.

## Việc 10. Lịch trình và hành trình đơn, như Nhanh

Chủ shop yêu cầu 23/12/2026, làm sau. Làm bằng dữ liệu giả trước, xong mới tới việc 9.

**Mở từ đâu:** khối Lịch trình ở tab Thông tin, và tab Lịch trình.

**Hiện gì:**
- **Lịch trình của đơn:** mỗi lần thao tác là một mốc, các mốc nối nhau bằng đường kẻ dọc, mới nhất ở trên. Mỗi mốc: người làm + giờ, hành động, trạng thái trước → sau. Nội dung giữ như đang có,
  chỉ đổi cách vẽ.
- **Link "Xem hành trình đơn"** ở đầu khối, chỉ có khi đơn đã gửi hãng. Mở popup, từ trên xuống như trang hành trình của Nhanh: địa chỉ nhận hàng (SĐT che giữa), sản phẩm (ảnh, tên, giá, SL, số giảm), tổng tiền
  hàng, chiết khấu, phí vận chuyển, tổng thanh toán, rồi **Vận chuyển**: tên hãng, mã vận đơn, các chặng hãng báo nối bằng đường kẻ dọc, mỗi chặng có giờ và nội dung.

**Bấm từng bước:** mở đơn → "Xem hành trình đơn" → đọc các chặng → đóng, vẫn ở đơn đang xem.

**Khóa gì:** "Sao chép liên kết" để gửi khách. Cần một trang công khai có khóa riêng cho từng đơn; CRM chưa có.

**Khi lỗi:** hãng chưa báo chặng nào → "Hãng chưa cập nhật hành trình". Đọc lỗi → một câu và nút Thử lại.

**API và cách kiểm:** `getOrderTimeline`, `listShipmentEvents` (đã có, có phân trang). Hiện máy chủ chỉ lưu tên trạng thái và giờ của từng chặng; **không lưu câu của SPX** như "Đơn hàng đã đến kho …", vì câu đó có thể lẫn
tên, SĐT. Muốn có tên kho như Nhanh thì việc 9 lọc bỏ tên, SĐT rồi mới lưu. Kiểm: đơn chưa gửi, đang chuyển nhiều chặng, đã hoàn, gửi lại hãng lần hai.

## Đối chiếu menu Đơn hàng của Nhanh (23/12/2026)

| Màn của Nhanh | CRM | Ở đâu |
|---|---|---|
| Danh sách, chi tiết, thêm, sửa, gửi hãng, in | Làm | Việc 1 đến 8 |
| Trả hàng | Làm | Việc 7 |
| Đơn trùng | **Khóa** | Việc 12 |
| Đóng gói | **Khóa** | Việc 13 |
| Chờ gửi vận chuyển | **Khóa** | Việc 14 |
| Biên bản bàn giao, Khiếu nại, Xác nhận thanh toán | **Khóa** | Việc 16 |
| Đối soát | Chuyển sang module Tiền COD | Plan Tiền COD |
| Nguồn đơn hàng | Chuyển sang module Cài đặt | `docs/plan/cai-dat.md` |
| Lịch sử sửa xóa | **Để sau** (chủ shop 23/12): dữ liệu đã lưu, khi cần thì làm màn | |
| Nhanh không có: Yêu cầu về đơn hàng | **Khóa** | Việc 15 |

## Việc 11. Các mục phụ của menu Đơn hàng, khóa hết

**Mở từ đâu:** menu trái, mở mục Đơn hàng.

**Hiện gì:** Danh sách đơn, Trả hàng (bấm được); rồi Đơn trùng, Đóng gói, Biên bản bàn giao, Chờ gửi vận chuyển, Khiếu nại, Xác nhận thanh toán, Yêu cầu về đơn hàng: chữ mờ, có ổ khóa, không bấm được. Gõ thẳng đường dẫn cũ của các màn này cũng không mở ra
màn làm dở.

**Chỗ cần để ý khi khóa:**
- Đơn gửi hãng bị lỗi vẫn xem và gửi lại được ở từng đơn (việc 5), chỉ thiếu danh sách gom chung.
- Khách gửi yêu cầu hủy, đổi, trả từ website thì **CRM chưa có chỗ xem**. Phải mở khóa việc 15 trước khi website mới nhận đơn thật.

## Việc 12 (khóa, để sau). Đơn trùng

**Mở từ đâu:** menu Đơn hàng → Đơn trùng. Nhãn "Nghi trùng" trên danh sách đơn giữ như đang có.

**Hiện gì:** bộ lọc Ngày (mặc định 3 ngày gần nhất), Khách hàng, Kho hàng, Trạng thái, Kênh bán. Bảng mỗi khách một dòng: Tên khách, Điện thoại, Địa chỉ, Tổng đơn. Phân trang như danh sách đơn.

**Bấm từng bước:** bấm số điện thoại hoặc Tổng đơn → danh sách đơn, lọc sẵn khách đó và khoảng ngày đó → xem từng đơn, đơn nào trùng thì Hủy đơn như việc 7. Màn này chỉ để xem, không đổi đơn, tiền hay tồn.

**Khóa gì:** Xuất dữ liệu.

**Khi lỗi:** không khách nào có từ 2 đơn → một câu. Lỗi mạng → một câu và nút Thử lại.

**API và cách kiểm:** thiếu API gom theo khách, thêm ở việc 9. API đang có, `listOrderDuplicates`, tính khác Nhanh: ghép từng cặp đơn cùng khách hoặc cùng SĐT **và có chung sản phẩm**; tiếp tục dùng cho nhãn "Nghi trùng". Kiểm: khách 2 đơn, 5 đơn,
không có đơn trùng, tên và địa chỉ dài, hơn 1 trang.

## Việc 13 (khóa, để sau). Đóng gói bằng quét mã

**Mở từ đâu:** menu Đơn hàng → Đóng gói.

**Hiện gì,** như Nhanh: khối **Quét mã vạch** (Kho hàng, ô ID đơn hàng / Mã vận đơn, ô Sản phẩm, bảng Sản phẩm, Số lượng đặt, Đã nhặt hàng, dòng Tổng số cần lấy, nút Xác nhận đã đóng gói); khối **Đơn đã đóng gói** (Đơn hàng, Hãng vận chuyển, Khách hàng, Sản phẩm, nút In đơn
4 kiểu); khối **Cho vào biên bản bàn giao** (khóa); phần Các bước thao tác.

**Bấm từng bước:**
1. Quét mã trên phiếu (hoặc gõ ID) → hiện các món của đơn, con trỏ sang ô Sản phẩm.
2. Quét mã từng món → Đã nhặt tăng 1.
3. Đủ mọi món → đơn tự sang **Đã đóng gói**, xuống khối dưới, con trỏ về ô mã đơn. Hoặc bấm Xác nhận đã đóng gói.

Không đổi tiền, không đổi tồn. **Đã đóng gói thì không lùi lại được** (máy chủ chỉ cho đi tới).

**Khóa gì:** ID đơn sàn / Mã vận đơn sàn; Cho vào biên bản bàn giao. Phím tắt F3, F4 của Nhanh: không làm, theo quy ước CRM không dùng phím tắt.

**Khi lỗi:** có tiếng báo và một câu: không thấy đơn; món không có trong đơn; quét quá số lượng; đơn đã đóng gói; đơn đã hủy hoặc chưa xác nhận.

**API và cách kiểm:** `setPackingStatus`, `searchVariants` (tìm theo mã vạch), `getOrder` đã có. Thiếu: tìm đơn theo mã vận đơn, vì `listOrders` chỉ tìm theo mã đơn, SĐT, tên (việc 9). Kiểm: đơn 1 món, đơn 1 món SL 3, đơn 6 món, quét nhầm món, quét dư, quét hai lần
cùng một đơn; thử bằng máy quét hoặc điện thoại thật.

## Việc 14 (khóa, để sau). Đơn chờ gửi vận chuyển

**Mở từ đâu:** menu Đơn hàng → Chờ gửi vận chuyển.

**Hiện gì:** tab Cần gửi lại, Chờ xác thực kho (khóa), Đã huỷ. Bộ lọc Kho hàng, Hãng vận chuyển, ID đơn hàng. Cột: ID đơn hàng, Khách hàng, Hãng vận chuyển, Tags (khóa), Trạng thái, **Lỗi** (câu dễ hiểu và cách sửa).

**Bấm từng bước:** đọc cột Lỗi → bấm ID mở đơn, sửa chỗ sai → Gửi lại → đơn có mã vận đơn, rời khỏi danh sách. Gửi lại là tạo vận đơn ở hãng, muốn bỏ thì phải báo hãng hủy. Tích nhiều đơn → Gửi lại, In (4 kiểu như việc 6).

**Khóa gì:** Gắn tag, Đổi trạng thái hàng loạt, Xóa.

**Khi lỗi:** **chưa rõ hãng đã nhận hay chưa thì không cho Gửi lại**, chỉ có "Kiểm tra với hãng", để không sinh hai vận đơn cho một đơn.

**API và cách kiểm:** `resendShipment`, `createShipment`, `resolveShipmentCreate` đã có. Thiếu: danh sách đơn gửi lỗi kèm lý do (việc 9). Kiểm: sai địa chỉ, hãng không trả lời, chưa rõ kết quả, gửi lại xong, hai người cùng bấm Gửi lại.

## Việc 15 (khóa, để sau). Yêu cầu về đơn hàng (từ website)

Nhanh không có màn này. Nguồn: khách gửi yêu cầu hủy, đổi, trả, hỏi ở trang đơn trên website; CRM đã có đủ API.

**Mở từ đâu:** menu Đơn hàng → Yêu cầu về đơn hàng, có số yêu cầu đang mở.

**Hiện gì:** lọc trạng thái, loại (Hủy đơn, Đổi hàng, Trả hàng, Hỏi về đơn), ô tìm (mã yêu cầu, mã đơn, SĐT, tên). Bấm một dòng → popup: lời khách, ảnh kèm, đơn liên quan, tin qua lại, ghi chú nội bộ.

**Bấm từng bước:** mở yêu cầu → trả lời khách hoặc ghi chú nội bộ → đổi trạng thái: Đã tiếp nhận, Đang kiểm tra, Cần bổ sung, Đã xác nhận đổi (chỉ đổi hàng), Đã nhận hàng gửi về, Hoàn tất, Từ chối (bắt buộc có lý do). Khách tự rút thì hiện Khách đã hủy. **Đổi trạng thái yêu cầu không tự hủy đơn hay hoàn tiền**; nhân viên mở đơn làm
riêng ở việc 7.

**Khóa gì:** không có.

**Khi lỗi:** yêu cầu vừa bị người khác đổi → báo và tải lại. Yêu cầu đã đóng → không trả lời khách được nữa, vẫn ghi chú nội bộ được.

**API và cách kiểm:** `listOrderRequests`, `countOrderRequests`, `getOrderRequest`, `replyOrderRequest`, `setOrderRequestStatus`, đủ cả. Kiểm: đủ 4 loại, có và không có ảnh, lời dài, yêu cầu đã đóng.

## Việc 16 (khóa, để sau). Biên bản bàn giao, Khiếu nại, Xác nhận thanh toán

Cột, bộ lọc, nút của từng màn đã chép ở `docs/luong-nhanh/don-hang.md`, khi cần thì làm theo đó.

| Màn | Vì sao khóa |
|---|---|
| Biên bản bàn giao | Biên bản mới nhất trên Nhanh là 31/03, hãng Best. CRM chưa có API |
| Khiếu nại | Mới nhất 08/04, hãng Best; trên Nhanh người trả lời là Nhanh. CRM nối thẳng SPX, chưa rõ SPX nhận khiếu nại qua API không |
| Xác nhận thanh toán | Trên Nhanh đang 0 dòng; cần nối ngân hàng, CRM chưa có |

## Việc 9. Nối API thật

**Danh sách và đếm**
- `listOrders`: mỗi đơn thêm dòng sản phẩm (ảnh, tên, màu, size, đơn giá, số giảm, SL), tổng giảm, địa chỉ, ghi chú. Đo lại tốc độ danh sách vì mỗi trang đọc nhiều dữ liệu hơn.
- Lọc đơn hủy theo loại hủy; đếm đơn theo hãng; nhớ cột đã chọn theo tài khoản (nay chỉ nhớ trên máy).

**Thêm và sửa đơn** (vùng tiền)
- **Sửa giá bán từng dòng:** máy chủ nhận giá mới, ghi lại ai đổi và đổi từ bao nhiêu. API hiện chưa có trường này, nên giá sửa trên màn mới chạy với dữ liệu giả.
- Ô tìm sản phẩm: thêm ảnh và số còn bán được.
- Ghi vào lịch trình lúc nhận đơn (mở tab Xác nhận); cho bỏ người phụ trách.
- **Mở lại đơn đã hủy:** backend hiện không cho. Thêm đường từ đã hủy về Đã xác nhận: giữ hàng lại, kiểm mã giảm giá lại, ghi lịch sử, chặn đơn từng gửi hãng. Test gồm hai người bấm cùng lúc và đơn vừa hết hàng.

**Gửi SPX**
- Bảng giá cho đơn chưa lưu; gửi kèm kích thước khi hỏi giá.
- Lưu dịch vụ, khối lượng, kích thước, khai giá đã nhập ở đơn, để lần mở sau không phải nhập lại.
- Mã chia, mã chia trả hàng, mã khu vực để in trên phiếu: mã chia mới thấy trong tin SPX gửi về, chưa thấy CRM lưu; mã khu vực chưa rõ lấy từ đâu. Thiếu mã thì để trống, không tự đặt.
- Câu của từng chặng hành trình (việc 10).

**In**
- Khối lượng từng sản phẩm trong đơn cho tab In & đóng gói: màn đang dùng số giả.

**Trả hàng**
- Phí trả hàng, trừ vào tiền hoàn. Danh sách phiếu trả: thêm tên khách, tên sản phẩm, giá; tìm theo chữ, theo ngày, theo đơn.

**Màn phụ (chỉ làm khi mở khóa màn đó)**
- Đơn trùng: gom đơn theo khách trong khoảng ngày. Đóng gói: tìm đơn theo mã vận đơn. Chờ gửi vận chuyển: danh sách đơn gửi lỗi kèm lý do.

**Cách làm**
- Tiền, tồn, đơn là vùng rủi ro: test trước, agent `reviewer` ĐẠT rồi mới commit. Phần còn lại dùng API đã có.
- Test backend chạy trên GitHub, cần đẩy một nhánh tạm lên repo công khai: **hỏi chủ shop riêng trước khi đẩy.**
- Xong thì xóa `console/src/screens/don/pendingApi.ts`, chạy lại ba đường ở việc 8 với máy chủ thật. Gửi SPX thật chỉ làm khi chủ shop cho phép riêng.

## Còn lại (cập nhật 23/12/2026)

| Nhóm | Việc | Chờ gì |
|---|---|---|
| Giao diện | Việc 10: Lịch trình, hành trình đơn | Chủ shop bảo làm |
| Giao diện | Việc 11: hiện các mục phụ, khóa hết | Làm cùng việc 10 |
| Để sau | Việc 12 đến 16: dựng các màn phụ | Chủ shop bảo mở khóa |
| Máy chủ | Việc 9: các mục trên | Xong việc 10; OK riêng để chạy test trên GitHub |
| Thử thật | In 4 kiểu ra giấy, quét mã vạch bằng điện thoại, in phiếu trả hàng | Máy in của shop |
| Thử thật | Gửi 1 đơn SPX thật, so phiếu in với phiếu của Nhanh | OK riêng của chủ shop |
| Lưu code | Commit: toàn bộ giao diện mới đang nằm trên máy, chưa commit lần nào | Chủ shop bảo commit |
| Module Cài đặt | Mẫu in; thêm nguồn đơn hàng (`docs/plan/cai-dat.md`) | Tới lượt module Cài đặt |

**Đang khóa trên màn, chưa hẹn ngày:** xác nhận thanh toán, khiếu nại, biên bản bàn giao, GH1P; tab Thanh toán, API; nhập từ file; nhãn, tệp đính kèm; đặt cọc, chuyển khoản, quẹt thẻ; tạo link thanh toán, sửa COD; đổi kho; lý do không nhặt được
hàng; ĐVT, IMEI, VAT, mô tả; hãng khác, tự vận chuyển, ngày giao hàng, mã khuyến mại của hãng.

## Chưa rõ

| Điều chưa rõ | Tạm làm |
|---|---|
| Mã khu vực trên phiếu SPX lấy từ đâu | Để trống ô này; hỏi SPX hoặc so với đơn thật lúc nối API |
| Bấm "Tạo phiếu trả hàng" từ một đơn trên Nhanh hiện gì | Chưa bấm trên đơn thật vì không chắc có tạo phiếu luôn không; theo form Thêm mới của Nhanh |
| Menu của Mới, Đang xác nhận, Hết hàng, HVC hủy, Đang/Đã đóng gói trên Nhanh | Dùng menu của trạng thái gần nhất như bảng ở việc 2 |
| Form Thêm biên bản bàn giao, form tạo khiếu nại trên Nhanh | Chưa mở, vì hai màn này đang khóa; xem khi tới lúc làm |
| Kho có dùng màn Đóng gói quét mã không. Ngày 22/12 hai tab con Đóng gói và Đơn đã đóng gói đều 0 đơn | Đang khóa (việc 13); hỏi lại khi mở khóa |
