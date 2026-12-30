# Plan module Hóa đơn điện tử

Trạng thái: **bản 1, 30/12/2026. Chủ shop duyệt plan và chốt giao diện việc 1 đến 9 ngày 30/12** ("t chốt giao diện rồi nhé"). Phần máy chủ: `docs/plan/ky-thuat/hoa-don-dien-tu-may-chu.md`. Nội dung của Nhanh: `docs/luong-nhanh/hoa-don-dien-tu.md`. Giao diện: `DESIGN.md`. Quy ước chung: `docs/plan/tong.md`.

**Mục tiêu:** một đơn CRM giao thành công thì ra được hóa đơn điện tử đúng, không xuất hai lần; khách trả hàng thì có hóa đơn điều chỉnh.

**Phạm vi** (chủ shop 30/12): làm giống Nhanh; shop là **hộ kinh doanh** (không có VAT); **chưa chọn hãng hóa đơn**, nên dựng màn và máy chủ với một "hãng giả" trước, chọn hãng rồi cắm vào sau (việc 14).

## Tiến độ

Làm:

- [x] 1. Menu và khung trang · chủ shop chốt giao diện 30/12; nối API thật 31/12 (HD-6)
- [x] 2. Cài đặt: Pháp nhân xuất hóa đơn · chủ shop chốt giao diện 30/12; nối API thật 31/12 (HD-6)
- [x] 3. Cài đặt: Kênh bán, dòng Đơn hàng · chủ shop chốt giao diện 30/12; nối API thật 31/12 (HD-6)
- [x] 4. Cài đặt khi xuất hóa đơn, thông tin khách hàng · chủ shop chốt giao diện 30/12; nối API thật 31/12 (HD-6)
- [x] 5. Sản phẩm xuất hóa đơn · chủ shop chốt giao diện 30/12; nối API thật 31/12 (HD-6)
- [x] 6. Ghép sản phẩm, Sản phẩm chưa ghép · chủ shop chốt giao diện 30/12; nối API thật 31/12 (HD-6)
- [x] 7. Danh sách hóa đơn · chủ shop chốt giao diện 30/12; nối API thật 31/12 (HD-6)
- [x] 8. Thao tác trên hóa đơn: phát hành, tạo lại, cập nhật, xóa, xem trước, tải · chủ shop chốt giao diện 30/12; nối API thật 31/12 (HD-6)
- [x] 9. Trong đơn hàng: tab Xuất hóa đơn, menu, khối hóa đơn · chủ shop chốt giao diện 30/12; nối API thật 31/12 (HD-6)
- [ ] 10. Hóa đơn điều chỉnh khi đơn hoàn, khách trả hàng
- [x] 11. Sáu quyền · máy chủ HD-1 đến HD-5; màn ẩn tab, nút, mục menu theo quyền 31/12 (HD-6)
- [ ] 12. Máy chủ và hãng giả
- [ ] 13. Nối API, chạy thử hết luồng với hãng giả · nối API xong 31/12 (HD-6), đã tự xem bằng API giả ở 1512 và 375; còn chạy thử trên trang thật (HD-7)

Đang khóa:

- [ ] 14. Nối hãng thật (chờ chủ shop chọn hãng, có tài khoản)
- [ ] 15. Các mục khóa khác

**Màn đã nối API thật 31/12/2026 (HD-6); giao diện chủ shop chốt 30/12/2026 giữ nguyên.** Xem bằng dữ liệu giả:
`cd console && npm run dev:gia`, mở `/kenh-ban/hoa-don-dien-tu`. Dữ liệu giả nằm ở `console/qa/fakeHoaDon.ts` (đầu tệp ghi
các ca: `?mau=trong`, `?thu=bo-<quyền>`, mật khẩu hãng "sai", hóa đơn hãng không trả lời). Chỗ màn khác plan: bảng "Khác plan"
của HD-6 ở `ky-thuat/hoa-don-dien-tu-may-chu.md`.

Thứ tự: màn giả 1 → 9 (chủ shop chốt giao diện) → 12 → 10, 11 → 13.

## Từng mục: làm hay khóa

| Mục của Nhanh | CRM | Ghi chú |
|---|---|---|
| Pháp nhân: Loại, Tên, Mã số thuế, Địa chỉ, đối tác, tài khoản API, ký hiệu | Làm | Một pháp nhân, một ký hiệu. Loại chỉ chọn được Hộ kinh doanh |
| Pháp nhân: chờ Nhanh duyệt, cột Trạng thái duyệt | Bỏ (chủ shop đã thấy ở bước 1) | Việc riêng của Nhanh |
| Kênh bán: dòng Đơn hàng | Làm | |
| Kênh bán: Bán lẻ, Bán sỉ, Chuyển kho; tab Shopee, Tiktok, Lazada | Khóa | Theo `kenh-ban.md` |
| Áp dụng xuất: nháp tự động, phát hành tự động, thủ công | Làm | Mặc định nháp tự động |
| Tạo hóa đơn khi đơn ở trạng thái: Thành công | Làm | |
| Tạo hóa đơn ở Đang đóng gói, Đã đóng gói, Chờ thu gom, Đang chuyển | Khóa | CRM chỉ phát sự kiện ở Thành công và Đã hoàn; các trạng thái kia là nhãn tính ra |
| Điều chỉnh khi đơn Đã hoàn; khi phiếu trả hàng đã nhận | Làm | |
| Điều chỉnh ở Đang hoàn, Xác nhận hoàn; đơn trả ở Đang chuyển | Khóa | Như dòng trên |
| Chặn: chưa khai tên xuất hóa đơn; chưa có đơn vị tính; giá bán nhỏ hơn giá nhập; tồn âm; tổng tiền 0đ | Làm | |
| Chặn: sản phẩm quà tặng; đơn gửi hàng mẫu | Khóa | CRM chưa có dòng quà tặng, chưa có loại đơn này |
| Xuất tên, mã sản phẩm con theo sản phẩm cha | Làm | "Con" là màu, size; "cha" là sản phẩm |
| Không tạo khi đơn có nhãn; khi có sản phẩm chỉ định | Nhãn: khóa. Sản phẩm: làm | CRM chưa có nhãn đơn |
| Làm tròn số thập phân | Bỏ, hỏi chủ shop | Tiền CRM là số nguyên đồng |
| Tự xử lý sản phẩm 0đ: hiện giá 0đ kèm hậu tố, không hiện, xuất nguyên giá | Làm | |
| Tự xử lý quà tặng, hàng mẫu, combo | Khóa | CRM chưa có |
| Phí ship báo khách: không xuất, cộng vào giá, thêm dòng "Phí vận chuyển" | Làm | Mặc định không xuất |
| Hình thức thanh toán: tự động, TM, CK, TM / CK | Làm | Mặc định TM / CK |
| Thông tin khách mặc định: nhóm Đơn ngoại sàn | Làm | Nhóm Bán lẻ, Đơn sàn: khóa |
| Sản phẩm xuất hóa đơn: danh sách, thêm, sửa, bật tắt | Làm | |
| Ghép sản phẩm, hủy ghép, tab Sản phẩm chưa ghép | Làm | |
| Cột VAT, Giảm VAT, lọc Mức thuế | Khóa | Hộ kinh doanh |
| Danh mục ngành nghề, Thuế cho hộ kinh doanh | Làm, một giá trị cho cả shop | Xem câu hỏi 2 |
| Nhập từ file, Ghép từ file excel, Xuất dữ liệu | Khóa | |
| Danh sách hóa đơn: 6 tab, lọc, cột | Làm | |
| Tab "Đơn sàn có yêu cầu hóa đơn" | Khóa | |
| Thao tác: Phát hành, Tạo lại, Cập nhật thông tin, Xóa nháp, Xem trước, Tải hóa đơn | Làm | |
| "Tạo lại hóa đơn không khớp VAT - 2027" | Khóa | Hộ kinh doanh |
| Hóa đơn thay thế | Khóa | Nhanh cũng để làm bên hãng |
| Tab Xuất hóa đơn trong form đơn | Làm | Email 2: khóa |
| Hai mục trong menu đơn | Làm | Đang có ổ khóa |
| Sáu quyền | Làm | Đang là dòng khóa |
| Lịch sử cài đặt | Khóa | Thay đổi vẫn vào Nhật ký thao tác |
| Tab Bảng giá | Bỏ (chủ shop đã thấy ở bước 1) | Giá Nhanh bán dịch vụ |

---

## Việc 1. Menu và khung trang

**Mở từ đâu:** menu trái "Kênh bán" → Hóa đơn điện tử.

**Hiện gì:**
- Một mục menu "Hóa đơn điện tử" trong nhóm Kênh bán, thay dòng đang có ổ khóa. Các mục Cửa hàng, Sàn TMĐT khác giữ nguyên ổ khóa.
- Trang có ba tab theo thứ tự của Nhanh: **Cài đặt · Sản phẩm · Hóa đơn**. Nhanh để ba mục này ở cấp menu thứ ba; menu CRM chỉ có hai cấp nên đưa thành tab (câu hỏi 1).
- Chưa có pháp nhân: tab Sản phẩm và Hóa đơn hiện khối trống "Chưa có pháp nhân xuất hóa đơn" và nút "Tới Cài đặt".

**Bấm từng bước:** bấm mục menu → mở tab Hóa đơn (đã có pháp nhân) hoặc tab Cài đặt (chưa có). Đổi tab không tải lại trang, địa chỉ đổi theo tab.

**Khóa gì:** không.

**Khi lỗi:** như quy ước chung. Không có quyền nào trong sáu quyền thì mục menu ẩn hẳn; thiếu quyền của một tab thì tab đó ẩn.

**API và cách kiểm:** không gọi API riêng. Đường dẫn `/kenh-ban/hoa-don-dien-tu`, `/kenh-ban/hoa-don-dien-tu/san-pham`, `/kenh-ban/hoa-don-dien-tu/cai-dat`. Thêm nhóm "Kênh bán" vào `NAV_GROUPS` (`console/src/app/nav.ts`) và `MENU_OF_GROUP` (`console/src/app/menu.ts`), bỏ dòng khóa ở `menu.ts`. Kiểm: 1512, 768, 375; người chỉ có quyền xem danh sách; người không có quyền nào.

## Việc 2. Cài đặt: Pháp nhân xuất hóa đơn

**Mở từ đâu:** tab Cài đặt, khối đầu tiên "Pháp nhân xuất hóa đơn".

**Hiện gì:**
- Nút **Thêm mới** (ẩn khi đã có một pháp nhân). Bảng: STT, Tên đối tác, Thông tin pháp nhân (tên, mã số thuế, địa chỉ), Địa điểm kinh doanh, Ký hiệu hóa đơn, Trạng thái, menu dòng (Sửa, Kiểm tra kết nối).
- Popup "Pháp nhân xuất hóa đơn":
  - Loại*: Công ty (khóa), **Hộ kinh doanh**, Cá nhân kinh doanh (khóa). Công tắc Hoạt động.
  - Tên pháp nhân*, Mã số thuế*, Địa chỉ*, Địa điểm kinh doanh. Điền sẵn từ Thông tin kinh doanh của shop nếu đã có.
  - Khối Tài khoản API: Chọn đối tác*, Tên đăng nhập*, Mật khẩu*.
  - Khối Ký hiệu hóa đơn: Ký hiệu hóa đơn*. Nút "Thêm ký hiệu hoá đơn": khóa.

**Bấm từng bước:**
1. Thêm mới → popup → điền → Lưu.
2. Máy chủ gọi hãng kiểm tra tài khoản. Được: đóng popup, toast "Đã lưu pháp nhân", dòng hiện nhãn Hoạt động. Không được: giữ popup, báo đỏ dưới ô Mật khẩu "Hãng không nhận tài khoản này".
3. Sửa: mở lại popup; ô Mật khẩu để trống nghĩa là giữ mật khẩu cũ.

**Khóa gì:** nhiều pháp nhân; nhiều ký hiệu; Loại Công ty, Cá nhân kinh doanh; nút Lịch sử cài đặt; đối tác chỉ có "Hãng thử" cho tới việc 14.

**Khi lỗi:** mã số thuế không phải 10 hoặc 13 chữ số → đỏ dưới ô. Ký hiệu có dấu cách hay gạch → "Ký hiệu viết liền, ví dụ 2C25MAA". Hãng không trả lời → "Chưa kiểm tra được với hãng, thử lại", không lưu.

**API và cách kiểm:** mới: `getInvoiceEntity`, `putInvoiceEntity`, `checkInvoiceEntity`. Tên, mã số thuế, địa chỉ ghi vào `shop.profile.business` (đã có ở `/api/v1/settings/shop`); mật khẩu mã hóa bằng `internal/platform/fieldcrypt`, không bao giờ trả về màn hình. Kiểm: lưu rồi tải lại không thấy mật khẩu; sửa không gõ mật khẩu vẫn kết nối được; tài khoản sai.

## Việc 3. Cài đặt: Kênh bán, dòng Đơn hàng

**Mở từ đâu:** tab Cài đặt, khối "Kênh bán".

**Hiện gì:**
- Ba dòng lời dặn như Nhanh. Bốn dòng công tắc: Bán lẻ (khóa), Bán sỉ (khóa), **Đơn hàng**, Chuyển kho (khóa).
- Dòng Đơn hàng: công tắc, ô **Ngày bắt đầu áp dụng**. Mở ra:
  - Lời dặn về phí ship báo khách như Nhanh.
  - "Tạo hóa đơn điện tử với đơn hàng ở trạng thái": Thành công (bốn trạng thái kia hiện, khóa).
  - "Tạo hoá đơn điều chỉnh khi đơn cập nhật trạng thái": Đã hoàn (Đang hoàn, Xác nhận hoàn: khóa).
  - "Tạo hoá đơn điều chỉnh với đơn Trả hàng ở trạng thái": Thành công, nghĩa là kho đã nhận hàng trả (Đang chuyển: khóa).
  - Tab Ngoại sàn; Shopee, Tiktok, Lazada: khóa.
  - Bảng một dòng cho kho của shop: Kho hàng, **Áp dụng xuất hoá đơn** (Tự động xuất hóa đơn nháp · Tự động phát hành hóa đơn · Tự chọn thủ công), Pháp nhân xuất hóa đơn, Địa điểm kinh doanh, Ký hiệu hóa đơn. Nút Lưu.

**Bấm từng bước:** bật công tắc → chọn ngày → chọn Áp dụng xuất → Lưu → toast. Tắt công tắc → hỏi lại "Tắt xuất hóa đơn cho Đơn hàng? Đơn mới sẽ không tạo hóa đơn." → Lưu.

**Khóa gì:** các dòng và lựa chọn ghi khóa ở trên; nút Gắn, Gỡ (chỉ có một kho, một pháp nhân nên tự gắn).

**Khi lỗi:** chưa có pháp nhân → công tắc không bật được, ghi "Thêm pháp nhân trước". Bật mà chưa chọn ngày → đỏ dưới ô ngày. Chọn "Tự động phát hành" khi hãng báo tài khoản không ký từ xa được → đỏ "Tài khoản này chỉ tạo được nháp, phát hành phải làm bên hãng".

**API và cách kiểm:** mới: `getInvoiceSettings`, `putInvoiceSettings` (khóa cài đặt `invoice` trong `platform.settings`, có `version` để báo khi người khác vừa sửa). Kiểm: đơn tạo trước ngày áp dụng không ra hóa đơn; đổi thủ công sang tự động thì đơn cũ không tự xuất.

## Việc 4. Cài đặt khi xuất hóa đơn, thông tin khách hàng

**Mở từ đâu:** tab Cài đặt, hai khối cuối.

**Hiện gì:**
- **Chặn tạo hóa đơn, đưa về Cần xử lý, khi:** chưa khai báo tên sản phẩm xuất hóa đơn · chưa có đơn vị tính · giá bán nhỏ hơn giá nhập · tồn âm · tổng tiền 0đ. Hai ô khóa: sản phẩm quà tặng, đơn gửi hàng mẫu.
- Xuất tên sản phẩm con theo tên sản phẩm cha · Xuất mã sản phẩm con theo mã sản phẩm cha.
- **Không tạo hóa đơn khi:** đơn có chứa sản phẩm sau (ô chọn nhiều sản phẩm). Hai ô về nhãn: khóa.
- **Tự động xử lý đơn**, dòng "Có sản phẩm tổng tiền 0đ": ô chọn (Hiển thị sản phẩm giá 0đ · Không hiển thị sản phẩm · Xuất nguyên giá) và ô hậu tố, mặc định "Hàng khuyến mại không thu tiền". Hai dòng Quà tặng, Đơn gửi hàng mẫu và dòng Combo: khóa.
- **Tự động xử lý phí ship báo khách:** Không xuất hóa đơn (mặc định) · Tự động cộng vào giá sản phẩm · Tự động thêm dòng sản phẩm "Phí vận chuyển".
- **Cài đặt hiển thị hình thức thanh toán:** Tự động theo thông tin thanh toán · TM · CK · TM / CK (mặc định).
- **Cài đặt thông tin khách hàng khi xuất hóa đơn:** hai dòng lời dặn; nhóm **Đơn ngoại sàn**: Tên khách hàng (mặc định "Bán cho người tiêu dùng"), Số điện thoại, Địa chỉ; danh sách từ khóa `ORDER_ID`, `CUSTOMER_NAME`, `CUSTOMER_MOBILE`, `CUSTOMER_ADDRESS`. Nhóm Bán lẻ, Đơn sàn: khóa.
- Một nút Lưu ở cuối trang.

**Bấm từng bước:** đổi ô nào cũng chưa ghi; bấm Lưu mới ghi; rời trang khi chưa lưu thì hỏi lại.

**Khóa gì:** các ô ghi khóa ở trên; ô Làm tròn (câu hỏi 3).

**Khi lỗi:** gõ từ khóa không có trong danh sách (ví dụ `ORDER_CODE`) → đỏ "Từ khóa không đúng".

**API và cách kiểm:** `getInvoiceSettings`, `putInvoiceSettings` như việc 3. "Tự động theo thông tin thanh toán" đọc `cash.payments.method`: chỉ chuyển khoản, cọc → CK; chỉ tiền thu hộ, tiền mặt → TM; cả hai → TM/CK. Kiểm: từng luật chặn với một đơn mẫu; đơn có dòng 0đ ở cả ba lựa chọn; phí ship ở cả ba lựa chọn, tổng hóa đơn khớp số tiền khách trả.

## Việc 5. Sản phẩm xuất hóa đơn

**Mở từ đâu:** tab Sản phẩm → tab con "Sản phẩm xuất hóa đơn".

**Hiện gì:**
- Lọc: Trạng thái ghép nối, Id, Tên sản phẩm xuất hóa đơn (gõ từ 2 ký tự có gợi ý). Ô lọc Pháp nhân: ẩn vì chỉ có một.
- Nút **Thêm mới**; mũi tên "Nhập từ file": khóa. Xuất dữ liệu: khóa.
- Cột: ô tích, ID, Tên sản phẩm xuất hóa đơn, Số sản phẩm đang ghép, Trạng thái, menu dòng (Sửa).
- Popup thêm, sửa: Tên sản phẩm xuất hóa đơn*, Trạng thái (Hoạt động, Không hoạt động).

**Bấm từng bước:**
1. Thêm mới → gõ tên → Lưu → dòng mới ở đầu bảng, toast.
2. Bấm số ở cột "Số sản phẩm đang ghép" → sang tab Ghép, đã lọc theo tên đó.
3. Tắt trạng thái Hoạt động của một tên đang có sản phẩm ghép → hỏi lại "Tắt tên này sẽ gỡ N sản phẩm đang ghép." → Lưu.

**Khóa gì:** Nhập từ file, Xuất dữ liệu.

**Khi lỗi:** tên trùng tên đã có → đỏ "Tên này đã có".

**API và cách kiểm:** mới: `listInvoiceProducts`, `createInvoiceProduct`, `updateInvoiceProduct`. Kiểm: tên dài 200 ký tự; 0 dòng; tắt tên đang ghép 3 sản phẩm thì cả 3 về tab Sản phẩm chưa ghép.

## Việc 6. Ghép sản phẩm, Sản phẩm chưa ghép

**Mở từ đâu:** tab Sản phẩm → tab con "Ghép sản phẩm xuất hóa đơn" và "Sản phẩm chưa ghép".

**Hiện gì:**
- Lọc: Danh mục, Cha con, Đặc điểm, Tên hoặc mã sản phẩm, Tên sản phẩm xuất hóa đơn. Khóa: Mức thuế, Thuế cho hộ kinh doanh.
- Cột: ô tích, Tên sản phẩm (ảnh, tên, màu, size, mã), Giá bán, Đơn vị tính, Danh mục ngành nghề, Thuế cho hộ kinh doanh, **Tên sản phẩm xuất hóa đơn** (ô tìm ngay trên dòng). Khóa trong nút Cột: VAT, Giảm VAT.
- Danh mục ngành nghề, Thuế cho hộ kinh doanh: hiện giá trị chung của shop, không sửa từng dòng (câu hỏi 2).
- Đơn vị tính: lấy từ sản phẩm. Ô "Đơn vị tính" ở form sản phẩm đang khóa, mở khóa trong việc này; mặc định "Chiếc".
- Tab Ghép: nút **Thao tác** → Huỷ ghép nối sản phẩm. Tab Sản phẩm chưa ghép: như tab Ghép, đã lọc sẵn dòng chưa ghép; hai nút Xuất dữ liệu, Ghép sản phẩm từ file excel: khóa.

**Bấm từng bước:**
1. Ở cột Tên sản phẩm xuất hóa đơn, gõ từ khóa → chọn một tên → nút Lưu hiện trên dòng → Lưu → toast.
2. Ghép nhầm: chọn lại tên khác → Lưu.
3. Tích nhiều dòng → Thao tác → Huỷ ghép nối sản phẩm → hỏi lại → các dòng sang tab Sản phẩm chưa ghép.

**Khóa gì:** VAT, Giảm VAT, Mức thuế; hai nút file; sửa ngành nghề từng sản phẩm.

**Khi lỗi:** tên vừa bị người khác tắt → "Tên này đã tắt, chọn tên khác".

**API và cách kiểm:** mới: `listInvoiceProductMatches` (lọc `matched`), `putInvoiceProductMatch`, `deleteInvoiceProductMatches`. Sửa `openapi/openapi.yaml` thêm `unit` cho sản phẩm và migration mới thêm cột. Kiểm: sản phẩm 12 màu, size; ghép theo từng màu, size; bật "Xuất tên sản phẩm con theo tên sản phẩm cha" thì hóa đơn ra tên của sản phẩm.

## Việc 7. Danh sách hóa đơn

**Mở từ đâu:** tab Hóa đơn. Từ chi tiết đơn: bấm số hóa đơn (việc 9).

**Hiện gì:**
- Tab: Tất cả · Cần xử lý (số đếm đỏ) · Đơn sàn có yêu cầu hóa đơn (khóa) · Hóa đơn nháp (số đếm) · Đang phát hành · Đã phát hành · Không xuất hóa đơn.
- Lọc: Mã tham chiếu, Lý do (tích nhiều), Ngày bán, Ngày tạo (mặc định 30 ngày), Hành động (Nháp, Phát hành, Điều chỉnh; Thay thế: khóa), Số hóa đơn. Ngăn "Tìm kiếm" thêm Ngày xuất hóa đơn. Ẩn vì chỉ có một: Pháp nhân, Kho hàng, Ký hiệu hóa đơn.
  - Lý do: Sản phẩm chưa có đơn vị tính · Sản phẩm có giá bán nhỏ hơn giá nhập · Sản phẩm có tồn âm · Sản phẩm chưa ghép nối · Hóa đơn gốc chưa có mã cơ quan thuế · Chưa có thông tin tên người mua. Khóa: Sản phẩm chưa khai báo VAT.
- Cột: ô tích, Mã tham chiếu (mã đơn và giờ tạo đơn; bấm mở chi tiết đơn tại chỗ), Kênh bán, Khách hàng, Sản phẩm (tên xuất hóa đơn, số lượng, đơn giá), Tổng tiền, Hành động, Trạng thái, Lỗi, menu dòng. Tab Đã phát hành thêm: Số hóa đơn, Ngày phát hành, Mã cơ quan thuế.
- **Mã tham chiếu** của CRM: mã đơn (ví dụ `DH1001`); hóa đơn điều chỉnh thêm đuôi `-DC1`, `-DC2`. Đây là khóa chống xuất trùng gửi sang hãng.
- Nút **Thao tác** (việc 8). Xuất dữ liệu: khóa.

**Bấm từng bước:** đổi tab → bảng lọc theo; bấm dòng → popup xem hóa đơn (việc 8); bấm ô Lỗi dài → hiện đủ câu lỗi và cách xử lý.

**Khóa gì:** tab Đơn sàn; Xuất dữ liệu; lý do VAT; hành động Thay thế; "Tạo lại hóa đơn không khớp VAT - 2027".

**Khi lỗi:** như quy ước chung. Số đếm tab tải riêng, lỗi thì hiện "–", không hiện 0.

**API và cách kiểm:** mới: `listInvoices` (lọc `tab`, `reason`, `action`, kỳ, con trỏ trang), `countInvoices`. Kiểm: 0 dòng ở từng tab; 200 dòng, đổi trang; tên khách và tên hàng dài; SĐT hiện theo quyền xem SĐT khách.

## Việc 8. Thao tác trên hóa đơn

**Mở từ đâu:** nút Thao tác ở danh sách (cho các dòng đã tích); menu từng dòng; popup xem hóa đơn.

**Hiện gì:**
- Nút Thao tác: Cập nhật thông tin · Phát hành hóa đơn điện tử · Tạo lại hóa đơn điện tử · Xóa hóa đơn (chữ đỏ). Khóa: Xuất dữ liệu, Tạo lại hóa đơn không khớp VAT - 2027.
- Menu dòng: Xem trước · Tải hóa đơn · Xóa hóa đơn.
- Popup xem hóa đơn: thông tin người bán, người mua, bảng hàng, tổng tiền, hình thức thanh toán, số hóa đơn, mã cơ quan thuế, dòng thời gian (tạo nháp, gửi hãng, phát hành, lỗi). Nút theo trạng thái.

| Trạng thái | Nút dùng được |
|---|---|
| Cần xử lý | Tạo lại hóa đơn điện tử, Xóa hóa đơn |
| Nháp | Phát hành, Cập nhật thông tin, Xem trước, Xóa hóa đơn |
| Đang phát hành | Cập nhật thông tin |
| Đã phát hành | Cập nhật thông tin, Xem trước, Tải hóa đơn |
| Không xuất hóa đơn | Tạo lại hóa đơn điện tử |

**Bấm từng bước:**
1. **Phát hành:** tích các dòng nháp → Thao tác → Phát hành → hỏi lại "Phát hành N hóa đơn? Phát hành rồi không sửa, không xóa được." → các dòng sang Đang phát hành → hãng trả kết quả → Đã phát hành, có số hóa đơn; mã cơ quan thuế về sau.
2. **Tạo lại:** dùng sau khi đã sửa nguyên nhân (ghép sản phẩm, thêm đơn vị tính) → máy chủ dựng lại hóa đơn từ đơn → về Nháp hoặc lại Cần xử lý kèm lỗi mới.
3. **Cập nhật thông tin:** hỏi hãng trạng thái mới nhất. Dùng khi đã phát hành bên trang của hãng mà CRM vẫn hiện Nháp.
4. **Xóa:** chỉ nháp và dòng cần xử lý. Máy chủ xóa bên hãng trước, được rồi mới xóa ở CRM.
5. **Xem trước, Tải hóa đơn:** mở tệp PDF hãng trả về.

**Khóa gì:** Xuất dữ liệu; hóa đơn thay thế; gửi email hóa đơn cho khách.

**Khi lỗi:**
- Tích lẫn dòng không hợp lệ (ví dụ phát hành dòng đã phát hành) → làm các dòng hợp lệ, báo "Đã phát hành 8, bỏ qua 2", kể tên 2 dòng.
- Hãng không trả lời, không biết đã nhận chưa → dòng ở Đang phát hành, ghi "Chưa rõ kết quả, bấm Cập nhật thông tin". **Không tự gửi lại.**
- Hãng báo mã tham chiếu đã phát hành → CRM kéo hóa đơn đó về, chuyển dòng sang Đã phát hành.
- Bấm hai lần → chỉ gửi một lần.

**API và cách kiểm:** mới: `issueInvoices`, `rebuildInvoices`, `refreshInvoices`, `deleteInvoices`, `getInvoice`, `getInvoiceFile`. Gửi hãng chạy qua `internal/platform/commands` (kết quả `done`, `not_sent`, `rejected`, `unknown`) như lệnh tạo vận đơn SPX. Kiểm với hãng giả: hãng trả chậm, hãng lỗi, hãng không trả lời, phát hành hai lần cùng lúc.

## Việc 9. Trong đơn hàng

**Mở từ đâu:** form thêm, sửa đơn; menu Thao tác của đơn; chi tiết đơn.

**Hiện gì:**
- **Tab "Xuất hóa đơn"** cạnh tab Khách hàng (đang khóa, mở khóa):
  - Công tắc "Khách lấy hóa đơn điện tử". Tắt: hai ô chỉ đọc Số hóa đơn, Ngày phát hành, lời dặn như Nhanh.
  - Bật: chọn Công ty · Hộ kinh doanh · Cá nhân · Cá nhân kinh doanh. Khối Thông tin xuất hóa đơn: Mã số thuế* (bắt buộc trừ khi chọn Cá nhân), Tên công ty*, Địa chỉ*. Khối Thông tin người nhận: Người nhận, Số điện thoại, Email.
- **Menu Thao tác của đơn:** Hóa đơn điện tử nháp · Phát hành hóa đơn điện tử (đang ở danh sách khóa, mở khóa).
- **Chi tiết đơn:** dòng "Hóa đơn điện tử" trong khối thanh toán: trạng thái, số hóa đơn (bấm mở popup việc 8), hoặc "Chưa có".

**Bấm từng bước:**
1. Lên đơn → mở tab Xuất hóa đơn → bật công tắc → điền → Lưu đơn. Thông tin đi theo đơn.
2. Đơn Thành công, cài đặt "nháp tự động" → hóa đơn nháp tự có, chi tiết đơn hiện "Nháp".
3. Cài đặt "thủ công": mở menu đơn → Hóa đơn điện tử nháp → toast có link tới hóa đơn. Hoặc Phát hành hóa đơn điện tử → hỏi lại như việc 8.

**Khóa gì:** nút "Tìm thông tin" theo mã số thuế; Email 2; tab Quà tặng (vẫn khóa theo `don-hang.md`).

**Khi lỗi:**
- Đơn chưa ở trạng thái đã cài → mục menu vẫn hiện, bấm thì báo "Đơn phải ở trạng thái Thành công mới tạo được hóa đơn".
- Đơn tạo trước ngày bắt đầu áp dụng → "Đơn tạo trước ngày áp dụng xuất hóa đơn".
- Đơn đã có hóa đơn → mục Hóa đơn điện tử nháp đổi thành "Xem hóa đơn điện tử".
- Sửa tab Xuất hóa đơn sau khi đã phát hành → các ô chỉ đọc, ghi "Hóa đơn đã phát hành".

**API và cách kiểm:** sửa `createOrder`, `updateOrder`, `getOrder` thêm khối `invoiceBuyer`; mới: `createOrderInvoice` (nháp hoặc phát hành). Email, SĐT người nhận là dữ liệu cá nhân: kiểu có `LogValue()`, không vào log. Kiểm: đơn có và không điền tab; đơn hủy không ra hóa đơn; đơn loại "khách trả lại hàng" không ra hóa đơn bán.

## Việc 10. Hóa đơn điều chỉnh khi đơn hoàn, khách trả hàng

**Mở từ đâu:** không có màn riêng. Kết quả hiện ở danh sách hóa đơn (Hành động: Điều chỉnh) và chi tiết đơn.

**Hiện gì:** hóa đơn điều chỉnh giảm: mã tham chiếu `<mã đơn>-DC1`, dẫn số hóa đơn gốc, các dòng hàng trả với số lượng và tiền giảm. Chi tiết đơn hiện cả hóa đơn gốc và các hóa đơn điều chỉnh.

**Bấm từng bước** (máy tự làm, theo cài đặt Áp dụng xuất):

| Việc xảy ra | Hóa đơn gốc đã phát hành | Hóa đơn gốc còn nháp | Chưa có hóa đơn |
|---|---|---|---|
| Đơn chuyển Đã hoàn (hãng trả cả đơn) | Lập điều chỉnh giảm toàn bộ | Xóa nháp | Không làm gì |
| Giao một phần, kho nhận phần hoàn | Lập điều chỉnh giảm phần hoàn | Dựng lại nháp theo phần đã giao | Không làm gì |
| Khách trả hàng, kho đã nhận | Lập điều chỉnh giảm phần trả | Dựng lại nháp | Không làm gì |
| Đơn Thành công bị lùi về Đã xác nhận | Đưa về Cần xử lý, lỗi "Đơn đã lùi trạng thái sau khi phát hành" | Xóa nháp | Không làm gì |

Điều chỉnh cũng đi qua nháp rồi phát hành như hóa đơn bán.

**Khóa gì:** điều chỉnh tăng, điều chỉnh thông tin (tên, địa chỉ người mua), thay thế: làm bên trang của hãng.

**Khi lỗi:** hóa đơn gốc chưa có mã cơ quan thuế → điều chỉnh nằm ở Cần xử lý với lý do "Hóa đơn gốc chưa có mã cơ quan thuế"; có mã rồi bấm Tạo lại.

**API và cách kiểm:** không thêm API. Máy chủ nghe sự kiện `order.delivered`, `order.returned`, `order.partially_returned`, `order.delivery_reversed` (mẫu: `internal/modules/fulfillment/return_received.go`). Kiểm bằng test máy chủ cho đủ 12 ô của bảng trên; trả hai lần trên một đơn ra `-DC1`, `-DC2`; tổng các điều chỉnh không vượt hóa đơn gốc.

## Việc 11. Sáu quyền

**Mở từ đâu:** Nhân viên → Phân quyền nhóm, nhóm "Hóa đơn điện tử" (đang là sáu dòng khóa).

**Hiện gì:** sáu dòng tích được, tên như Nhanh:

| Dòng | Khóa quyền | Mở ra |
|---|---|---|
| Cài đặt hóa đơn điện tử | `invoice.settings.manage` | Tab Cài đặt |
| Danh sách sản phẩm xuất hóa đơn điện tử | `invoice.product.manage` | Tab Sản phẩm |
| Danh sách hóa đơn điện tử | `invoice.read` | Tab Hóa đơn, dòng hóa đơn ở chi tiết đơn |
| Tạo hóa đơn điện tử nháp | `invoice.draft.create` | Tạo nháp, Tạo lại, tab Xuất hóa đơn trong đơn |
| Phát hành hóa đơn điện tử | `invoice.issue` | Phát hành |
| Xóa hóa đơn điện tử nháp | `invoice.draft.delete` | Xóa hóa đơn |

**Bấm từng bước:** như các dòng quyền khác (`phan-quyen.md`).

**Khóa gì:** không.

**Khi lỗi:** thiếu quyền thì ẩn nút, ẩn tab; gọi thẳng API thì máy chủ trả 403.

**API và cách kiểm:** thêm sáu khóa vào `internal/modules/identity/permissions.go`, `roles.go`, `docs/quyen.md`; đổi sáu dòng trong `functions.tsv` sang `ready`; migration mới cấp cả sáu cho nhóm chủ shop (mẫu: `migrations/0870_unlocked_screens_permissions.sql`). Kiểm: người chỉ có `invoice.read` không thấy nút nào trong Thao tác.

## Việc 12. Máy chủ và hãng giả

**Mở từ đâu:** không có màn.

**Hiện gì:** không.

**Bấm từng bước:** không.

**Khóa gì:** hãng thật (việc 14).

**Khi lỗi:** xem việc 8, mục Khi lỗi.

**API và cách kiểm:**
- Module mới `internal/modules/invoice`. Bảng mới (migration mới): pháp nhân và tài khoản hãng; tên sản phẩm xuất hóa đơn; ghép sản phẩm; hóa đơn; dòng hóa đơn. Mỗi đơn tối đa một hóa đơn bán; mã tham chiếu là khóa duy nhất.
- Cổng `InvoiceProvider` nằm trong module: kiểm tra tài khoản, tạo nháp, phát hành, hỏi trạng thái theo mã tham chiếu, xóa nháp, lập điều chỉnh, tải tệp. Cài đặt đầu tiên: `internal/adapters/invoice/fake`, tắt ở bản chạy thật, bật được các ca lỗi để thử (mẫu: `internal/adapters/carrier/fake`).
- Gọi hãng qua `internal/platform/commands`; việc nền trong `platform.jobs`; kết quả "không rõ" thì hỏi lại theo mã tham chiếu, không gửi lại. Hãng không có webhook thì hỏi định kỳ các hóa đơn Đang phát hành và các hóa đơn chưa có mã cơ quan thuế (mẫu: `fulfillment/track_poll.go`).
- Vùng rủi ro (migration, OpenAPI, quyền): chạy agent `reviewer` một lần trước khi mở pull request.
- Kiểm: test máy chủ cho luật chặn, ba kiểu xử lý 0đ, ba kiểu phí ship, chống xuất trùng, bảng việc 10.

## Việc 13. Nối API, chạy thử hết luồng với hãng giả

**Mở từ đâu:** bản thử `crm.elimaz.com.vn` sau khi chủ shop cho deploy.

**Hiện gì:** các màn việc 1 đến 9 chạy bằng dữ liệu thật của bản thử.

**Bấm từng bước** (kịch bản nghiệm thu):
1. Thêm pháp nhân với Hãng thử → bật dòng Đơn hàng, nháp tự động.
2. Tạo 3 tên xuất hóa đơn, ghép 5 sản phẩm, để 1 sản phẩm chưa ghép.
3. Lên 4 đơn: đủ thông tin; có sản phẩm chưa ghép; khách lấy hóa đơn công ty; có dòng 0đ. Cho cả 4 Thành công.
4. Thấy 3 nháp, 1 Cần xử lý. Ghép nốt → Tạo lại → về nháp.
5. Phát hành cả 4 → Đã phát hành, có số, có mã cơ quan thuế.
6. Hoàn một đơn, khách trả một món ở đơn khác → 2 hóa đơn điều chỉnh.
7. Bật ca lỗi của hãng giả: không trả lời → dòng ở Đang phát hành → Cập nhật thông tin.

**Khóa gì:** không.

**Khi lỗi:** ghi vào `bang-chung/hoa-don-dien-tu/`, sửa, chạy lại bước đó.

**API và cách kiểm:** dùng các API ở việc 2 đến 9. Xong thì ghi `trang-thai.md`.

## Việc 14 (khóa). Nối hãng thật

Mở khi chủ shop chọn hãng và có tài khoản. Các bước: gọi API thật một lần, ghi khác biệt so với hãng giả; viết ADR; viết `internal/adapters/invoice/<hãng>` kèm test hợp đồng; thêm hãng vào ô "Chọn đối tác"; chạy lại kịch bản việc 13 trên tài khoản thử của hãng. So sánh hãng: mục "Hãng hóa đơn có API mở" trong `docs/luong-nhanh/hoa-don-dien-tu.md`.

## Việc 15 (khóa). Các mục khác

Bán lẻ, Bán sỉ, Chuyển kho, sàn · quà tặng, combo, đơn gửi hàng mẫu · luật theo nhãn đơn · VAT và kiểu Công ty · nhiều pháp nhân, nhiều ký hiệu · nhập, xuất file · hóa đơn thay thế · gửi email hóa đơn · tìm thông tin theo mã số thuế · lịch sử cài đặt · tạo hóa đơn ở các trạng thái trước Thành công.

---

## Chờ chủ shop quyết

Không câu nào chặn việc 1 đến 13, trừ khi chủ shop muốn khác đề xuất.

| # | Câu hỏi | Vì sao | Đề xuất |
|---|---|---|---|
| 1 | Ba mục Cài đặt, Sản phẩm, Hóa đơn là ba tab trong một trang, hay ba mục menu riêng? | Nhanh để ở cấp menu thứ ba, menu CRM chỉ có hai cấp. Được: không phải sửa khung menu. Mất: khác Nhanh một bước bấm. Cách khác: ba mục menu ngang hàng dưới Kênh bán | Ba tab |
| 2 | Danh mục ngành nghề và thuế hộ kinh doanh: một giá trị cho cả shop, hay sửa từng sản phẩm như Nhanh? | Shop chỉ bán thời trang, mọi sản phẩm cùng ngành "Phân phối, cung cấp hàng hóa". Được: không phải điền từng sản phẩm. Mất: sau này bán thêm dịch vụ thì phải mở khóa. Cách khác: sửa từng dòng như Nhanh | Một giá trị cho cả shop |
| 3 | Bỏ ô "Làm tròn giá bán có số thập phân"? | Tiền trong CRM là số nguyên đồng, không có số lẻ | Bỏ |
| 4 | Đơn vị tính mặc định của sản phẩm là gì? | Hóa đơn cần đơn vị tính, CRM chưa có ô này | "Chiếc", sửa được từng sản phẩm |
| 5 | Mặc định Áp dụng xuất | Phát hành rồi không sửa được | Tự động xuất hóa đơn nháp |
| 6 | Hãng hóa đơn, loại chữ ký số, loại hóa đơn (có mã cơ quan thuế hay máy tính tiền) | Chỉ chặn việc 14 | Viettel SInvoice; hỏi kế toán về loại hóa đơn |
