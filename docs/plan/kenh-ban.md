# Plan phần Kênh bán: Cửa hàng (bán tại quầy), Sàn TMĐT

**02/01/2027:** chủ shop bỏ một số dòng khóa trên menu; danh sách ở `tong.md`, mục "Bỏ khỏi menu". Chỗ nào dưới đây còn ghi khóa thì theo đó.

Trạng thái: **bản 2 (30/12/2026), chủ shop duyệt 30/12 ("Duyệt theo đề xuất"): cả plan và 7 câu ở mục "Chủ shop đã
chốt".** Đang dựng màn Phần A bằng dữ liệu giả. Phần B chờ cổng B0. Nội dung của Nhanh:
`docs/luong-nhanh/kenh-ban.md` (xem lại 30/12). Quy ước chung: `docs/plan/tong.md`. Giao diện: `DESIGN.md`.

Làm lần lượt từ việc 1. Xong việc nào đánh dấu `[x]`. Phát sinh khác plan thì dừng và hỏi.

**Mục tiêu:**
- Phần A: khách tới cửa hàng, nhân viên quét hoặc tìm món, thu tiền, in hóa đơn, tồn trừ ngay. Cuối ca đếm tiền, kết ca.
- Phần B: đơn trên Shopee, TikTok Shop tự về CRM, tồn của CRM tự đẩy lên sàn, không bán quá số có.

**Thứ tự:** Phần A trước, vì không phụ thuộc ai. Phần B chỉ bắt đầu khi shop có gian hàng thật (cổng ở việc B0).

**Khóa nghĩa là:** vẫn hiện đúng chỗ như Nhanh, chữ mờ, có ổ khóa, không bấm được.

## Tiến độ

Phần A, bán tại quầy:

- [x] A1. Menu Cửa hàng: đã mở Bán lẻ (30/12, màn giả, **chủ shop chốt 30/12**). Tìm hóa đơn, Trả hàng mở cùng A4, A5; nút "+" trên đầu trang chưa có vì vỏ app không có nút này
- [x] A2. Màn Bán lẻ: lập hóa đơn (30/12, màn giả, **chủ shop chốt 30/12**)
- [x] A3. Danh sách hóa đơn bán lẻ, chi tiết hóa đơn (30/12, màn giả, **chủ shop chốt 30/12**). In lại khóa tới A7
- [x] A4. Tìm hóa đơn (30/12, màn giả, **chủ shop chốt 30/12**)
- [x] A5. Trả hàng, đổi hàng tại quầy (30/12, màn giả, **chủ shop chốt 30/12**)
- [x] A6. Ca làm việc: tiền vào ca, chi phí khác, kết ca, báo cáo kết ca (30/12, màn giả, **chủ shop chốt 30/12**)
- [x] A7. In hóa đơn (chủ shop chốt 30/12, kể cả hai câu trên hóa đơn và không in SĐT khách). Sửa mẫu trong Cài đặt: mở ở Q-6
- [x] A8. Số bán tại quầy ở Tổng quan, Báo cáo, Kho hàng, Khách hàng (chủ shop chốt 30/12, phần màn; số thật do máy chủ tính ở A9)
- [ ] A9. Nối API thật, chạy thử trọn luồng. Plan kỹ thuật: `ky-thuat/kenh-ban-quay-may-chu.md` (Q-1 đến Q-7). Màn đã nối ở Q-6 (30/12); còn chạy thử trang thật (Q-7)

Phần B, sàn:

- [ ] B0. Cổng: có gian hàng thật, gọi API thật của sàn một lần, viết ADR
- [ ] B1. Kết nối sàn
- [ ] B2. Sản phẩm sàn: ghép với sản phẩm CRM
- [ ] B3. Đẩy tồn lên sàn
- [ ] B4. Đơn hàng sàn
- [ ] B5. Trả hàng, hoàn tiền của sàn
- [ ] B6. Nối API thật, thử bằng một đơn thật trên mỗi sàn

Khóa, để sau: mục "Khóa" ở cuối mỗi phần.

## Làm, khóa, bỏ so với Nhanh

| Mục của Nhanh | Quyết | Ở đâu |
|---|---|---|
| Bán lẻ (màn lập và danh sách) | Làm | A2, A3 |
| Tìm hóa đơn | Làm | A4 |
| Trả hàng | Làm | A5 |
| Ca làm việc, Báo cáo kết ca | Làm | A6 |
| In sau khi lưu | Làm | A7 |
| Nhiều hóa đơn mở cùng lúc (tab "Hóa đơn 1", dấu +) | Làm | A2 |
| Coupon, chiết khấu dòng, chiết khấu hóa đơn | Làm | A2 |
| Thanh toán Tiền mặt, Chuyển khoản | Làm | A2 |
| Thanh toán Quẹt thẻ, Khác, Trả góp | Khóa | Shop chưa có máy quẹt thẻ (chốt 30/12) |
| Bán sỉ, công nợ | Khóa | Shop không bán sỉ: 0 dòng trên Nhanh |
| Hóa đơn nháp | Khóa | Cần khi có nhân viên tư vấn riêng và thu ngân riêng |
| Hóa đơn điện tử, tab Xuất hóa đơn, VAT trên dòng | Khóa | Có plan riêng 30/12: `hoa-don-dien-tu.md` (phần cho đơn hàng; bán lẻ, bán sỉ vẫn khóa) |
| Nợ quà tặng, tab Quà tặng, In hóa đơn quà tặng | Khóa | 0 dòng trên Nhanh |
| Mã thẻ, Cấp độ khách hàng, tích điểm | Khóa | CRM chưa có thẻ và điểm |
| Báo cáo Bán lẻ ngoài kết ca (7 báo cáo) | Khóa | Làm sau khi có số thật |
| IMEI, lô, cân điện tử, nhân viên kỹ thuật | Bỏ (chốt 30/12) | Không hợp shop thời trang |
| Kết nối, Sản phẩm, Đơn hàng, Trả hàng của Shopee và TikTok | Làm | B1 đến B5 |
| Lazada, Tiki, Facebook Shop | Khóa | Làm sau hai sàn đầu |
| Đối soát sàn, Tài chính sàn, Tiền quảng cáo | Khóa | Cùng nhóm Tiền COD đang khóa |
| Tạo sản phẩm từ CRM lên sàn (tab "chưa tạo sang sàn") | Khóa | Đợt đầu sản phẩm đăng trên sàn, CRM chỉ ghép |

---

# Phần A. Bán tại quầy

**Cách ghi sổ (chốt 30/12):** một hóa đơn bán lẻ là một đơn hàng kênh "Cửa hàng", lưu xong ở luôn trạng thái Thành công,
không có vận đơn. Màn hình vẫn riêng như Nhanh (Bán lẻ, Tìm hóa đơn, Trả hàng).
- **Được:** mã giảm giá, chiến dịch giảm giá, khách hàng, hoa hồng CTV, Tổng quan, Báo cáo, phiếu trả chạy ngay cho
  hóa đơn quầy, vì đều đã chạy trên đơn hàng.
- **Mất:** hóa đơn quầy cũng hiện trong danh sách Đơn hàng (lọc theo kênh là tách được); mã là DH…, không phải dãy số
  riêng như Nhanh.
- **Tốn:** ít nhất. Máy chủ thêm một lệnh "bán tại quầy" và sổ ca.
- **Cách khác:** sổ hóa đơn riêng như Nhanh. Tách bạch hơn, nhưng phải viết lại giá, mã giảm giá, trả hàng, báo cáo
  cho một loại chứng từ thứ hai, và hai sổ dễ lệch số.

**Kho:** đợt đầu cửa hàng bán từ kho duy nhất đang có, chung tồn với đơn online (trên Nhanh shop cũng chỉ có một cửa
hàng "Elimaz"). Cửa hàng có kho riêng thì phải mở Chuyển kho và Cài đặt → Cửa hàng, đang khóa.

**Quyền:** thêm ba quyền vào bảng Phân quyền: Bán tại quầy, Trả hàng tại quầy, Kết ca. Thiếu quyền thì ẩn, như mọi
module.

## Việc A1. Menu Cửa hàng

**Mở từ đâu:** menu trái "Kênh bán" → Cửa hàng.

**Hiện gì:** theo thứ tự của Nhanh: Tìm hóa đơn, Hóa đơn nháp (khóa), Bán lẻ, Bán sỉ (khóa), Hóa đơn điện tử (khóa),
Trả hàng, Nợ quà tặng (khóa). Nút "+" trên đầu trang thêm mục Bán lẻ.

**Bấm từng bước:** Bán lẻ mở danh sách hóa đơn (A3); nút Thêm mới ở đó và mục Bán lẻ ở nút "+" mở màn lập (A2). Trả
hàng mở danh sách phiếu trả tại quầy (A5).

**Khóa gì:** bốn mục ghi "khóa" ở trên; cả nhóm Sàn tới khi làm Phần B.

**Khi lỗi:** không có.

**API và cách kiểm:** không cần API. Xem menu ở 1512 và 375; tài khoản thiếu quyền Bán tại quầy không thấy mục Cửa hàng.

## Việc A2. Màn Bán lẻ: lập hóa đơn

**Mở từ đâu:** A1. Mở toàn màn hình, không phải popup, vì nhân viên đứng quầy dùng cả ca.

**Hiện gì:** bố cục như Nhanh bản v2.
- **Thanh trên:** ô "(F3) Tìm sản phẩm", gõ tên, mã, hoặc quét mã vạch (máy quét gõ mã rồi Enter); các tab hóa đơn
  đang mở và dấu + để mở thêm; nút toàn màn hình.
- **Bảng món:** Ảnh, Sản phẩm (tên, màu, size, SKU), Giá bán, Số lượng, Số tồn, Chiết khấu (% hoặc tiền), Thành tiền,
  nút xóa dòng.
- **Khối phải:** NV Bán hàng (chọn sẵn người đang đăng nhập); Tổng tiền; Chiết khấu (F6); Coupon và nút kiểm tra; Tổng
  thanh toán; Khách thanh toán (F8); Tiền mặt, Chuyển khoản (Quẹt thẻ, Khác: khóa); Tiền thừa; Ghi chú; nút Lưu (F9),
  menu cạnh có "Tự động in sau khi lưu (F10)".
- **Khối dưới:** tab Khách hàng (SĐT (F4), Tên, Giới tính, Ngày sinh, Nguồn khách hàng, Nhóm, Địa chỉ, Ghi chú); tab Ca
  làm việc (A6); tab Xuất hóa đơn, Quà tặng: khóa.

**Bấm từng bước:**
1. Quét mã hoặc gõ tìm, chọn món. Món đã có trong bảng thì tăng số lượng lên 1, dòng đó nhảy lên đầu.
2. Sửa số lượng, chiết khấu từng dòng nếu cần. Giá bán lấy giá đang chạy, gồm cả chiến dịch giảm giá có Nơi áp "Mọi
   đơn" (cùng luật với đơn nhân viên lên, ADR-56). Sửa tay giá bán cần quyền giảm giá như ở form đơn.
3. Gõ SĐT khách: khách cũ thì tự điền tên; khách mới thì gõ tên, lưu hóa đơn là tạo khách. Để trống thì hóa đơn ghi
   "Khách lẻ".
4. Gõ mã giảm giá nếu có, bấm kiểm tra: hiện số tiền giảm hoặc lý do bị từ chối.
5. Gõ số tiền khách đưa. Tiền mặt: hiện Tiền thừa. Chuyển khoản: ô số tiền tự bằng Tổng thanh toán. Được chia hai hình
   thức trong một hóa đơn.
6. Bấm Lưu (F9). Máy chủ làm một lần: tạo hóa đơn, trừ tồn, ghi phiếu thu, gắn vào ca đang mở. Xong thì toast có link
   tới hóa đơn, in nếu đang bật tự in, màn về trống để bán tiếp.
7. Khách chưa xong mà khách sau tới: bấm + mở hóa đơn mới, hóa đơn cũ nằm lại ở tab của nó. Các hóa đơn đang mở lưu
   trên máy đang dùng; tải lại trang không mất. Chưa bấm Lưu thì chưa giữ hàng.

**Khóa gì:** Quẹt thẻ, Khác; VAT; Mã thẻ, Cấp độ; tab Xuất hóa đơn, Quà tặng; nút nhãn; đổi kho (chỉ một kho).

**Khi lỗi:**
- Hết hàng hoặc không đủ số: báo đỏ ở dòng đó, không lưu. Bán tại quầy **không được bán âm** (hàng phải cầm trên tay);
  khác đơn nhân viên lên là được vượt tồn. Chủ shop chốt 30/12.
- Khách đưa thiếu tiền: không lưu, báo số còn thiếu. Bán tại quầy không ghi nợ.
- Chưa mở ca: không lưu, hiện nút "Tiền vào ca" (A6).
- Mã giảm giá bị từ chối: hiện đúng lý do máy chủ trả, hóa đơn giữ nguyên.
- Giá vừa đổi (chiến dịch hết giờ): báo giá mới, nhân viên xem lại rồi mới lưu, như form đơn.
- Mất mạng lúc lưu: giữ nguyên hóa đơn, nút Thử lại; bấm hai lần chỉ ghi một hóa đơn.

**API và cách kiểm:** máy chủ thiếu, làm ở A9: lệnh bán tại quầy (một giao dịch: đơn kênh Cửa hàng ở trạng thái Thành
công, xuất kho, phiếu thu tiền mặt hoặc chuyển khoản, gắn ca); tìm sản phẩm theo mã vạch. Dùng lại: báo giá, mã giảm
giá, tìm khách của form đơn. Kiểm trên dữ liệu giả ở 1512 và 768 (máy tính bảng ở quầy), 375 chỉ cần dùng được; bán
một món, nhiều món, có mã giảm giá, chia hai hình thức, hết hàng, hai hóa đơn mở cùng lúc; phím F3, F4, F6, F8, F9.

## Việc A3. Danh sách hóa đơn bán lẻ, chi tiết hóa đơn

**Mở từ đâu:** Kênh bán → Cửa hàng → Bán lẻ.

**Hiện gì:** lọc ID hóa đơn, Thời gian, Khách hàng, Sản phẩm (ô Cửa hàng hiện, chọn sẵn kho duy nhất). Cột như Nhanh:
Người tạo, ID, Khách hàng, Sản phẩm, Giá bán, SL, Chiết khấu, Tổng tiền, Thanh toán, Ghi chú. Nút Thêm mới. Tab "Xác
nhận thanh toán": khóa.

**Bấm từng bước:** bấm một dòng mở chi tiết tại chỗ: món, tiền, hình thức thanh toán, người bán, ca, lịch sử. Trong
chi tiết có: In lại, Tạo phiếu trả hàng (sang A5).

**Khóa gì:** sửa hóa đơn đã lưu, xóa hóa đơn, xuất dữ liệu. Bán nhầm thì lập phiếu trả (A5), để tiền và tồn có dấu vết.

**Khi lỗi:** theo quy ước chung (đang tải, trống, mất mạng).

**API và cách kiểm:** dùng danh sách đơn sẵn có, lọc kênh Cửa hàng; thiếu cột hình thức thanh toán thì bổ sung ở A9.
Kiểm 0 dòng, nhiều dòng, tên dài, hóa đơn nhiều món.

## Việc A4. Tìm hóa đơn

**Mở từ đâu:** Kênh bán → Cửa hàng → Tìm hóa đơn; nút Tìm hóa đơn ở danh sách Trả hàng.

**Hiện gì:** như Nhanh: ô ID hóa đơn, SĐT khách hàng, Ngày tạo. Chưa gõ thì hiện câu "Bạn vui lòng điền ID hóa đơn
hoặc Số điện thoại khách hàng". Cột: ID, Người tạo, Khách hàng, Sản phẩm, Tổng tiền, Ghi chú.

**Bấm từng bước:** gõ ID hoặc SĐT, Enter. Bấm một dòng mở chi tiết hóa đơn (A3), từ đó trả hàng hoặc in lại.

**Khóa gì:** không.

**Khi lỗi:** không thấy thì ghi "Không tìm thấy hóa đơn", không vẽ như đang tải.

**API và cách kiểm:** dùng API của A3. Kiểm tìm theo ID, theo SĐT có nhiều hóa đơn, SĐT không có hóa đơn nào.

## Việc A5. Trả hàng, đổi hàng tại quầy

Form trả tại quầy của Nhanh chưa xem được (không có quyền mở, `docs/luong-nhanh/kenh-ban.md`). Việc này dựng theo
phiếu trả hàng đã chốt ở Đơn hàng, thêm phần riêng của quầy. Mục "Trả lại (Tại quầy)" đang khóa ở Đơn hàng thì mở.

**Mở từ đâu:** chi tiết hóa đơn → Tạo phiếu trả hàng; danh sách Trả hàng → Tìm hóa đơn.

**Hiện gì:** danh sách Trả hàng như Nhanh: Người tạo, ID, Khách hàng, Sản phẩm, Giá bán, SL, Chiết khấu, Trả lại, Phí
trả hàng, Tổng tiền, Ghi chú. Form: các món của hóa đơn gốc với số đã mua, số đã trả, ô số trả lần này; Phí trả hàng;
Tiền trả khách; hình thức trả (Tiền mặt, Chuyển khoản); Ghi chú.

**Bấm từng bước:**
1. Chọn món và số trả. Tiền trả khách tự tính theo giá đã bán sau giảm, trừ Phí trả hàng.
2. Bấm Lưu: hàng nhập lại kho ngay (khách đưa hàng tại quầy), ghi phiếu chi hoàn, gắn vào ca đang mở.
3. **Đổi hàng:** lưu phiếu trả xong, bấm "Bán món mới cho khách này": mở màn Bán lẻ có sẵn khách và một dòng "Trừ tiền
   trả hàng". Khách trả thêm phần chênh; hàng mới rẻ hơn thì trả lại khách phần thừa.

**Khóa gì:** "Trả hàng không cần hóa đơn" (nút Thêm mới của Nhanh); bắt buộc đổi hàng; số ngày được trả; thu hồi điểm.

**Khi lỗi:** trả quá số đã mua thì chặn ở ô đó. Hóa đơn đã trả hết thì không mở được form, ghi rõ. Chưa mở ca thì như A2.

**API và cách kiểm:** dùng lại phiếu trả của Đơn hàng; máy chủ thêm kiểu "tại quầy": nhận hàng và chi hoàn ngay trong
một lần ghi, có khoản trừ tiền trả vào hóa đơn mới. Kiểm: trả một phần, trả hết, trả có phí, đổi sang món đắt hơn và
rẻ hơn; tồn và tiền trong ca đổi đúng.

## Việc A6. Ca làm việc

**Mở từ đâu:** tab Ca làm việc ở màn Bán lẻ, bốn nút như Nhanh. Báo cáo → Bán lẻ → Báo cáo kết ca.

**Hiện gì:**
- **Tiền vào ca:** ô số tiền mặt có sẵn trong két đầu ca. Lưu là mở ca cho người đang đăng nhập.
- **Thêm chi phí khác:** số tiền, lý do (ví dụ mua túi, trả tiền ship hộ). Trừ vào tiền mặt trong ca.
- **Kết ca:** hiện số máy tính: Tiền đầu ca, Tiền mặt bán được, Chuyển khoản, Trả hàng bằng tiền mặt, Chi phí khác,
  Tiền mặt cuối ca phải có. Nhân viên gõ "Tiền bàn giao thực tế"; hiện Chênh lệch; ô ghi chú.
- **Lịch sử kết ca** và **Báo cáo kết ca:** bảng như Nhanh: Thời gian, Tiền đầu ca, Tiền mặt, Chi phí khác, Trả hàng,
  Tiền trong ca, Tiền cuối ca, Tiền bàn giao thực tế, Chênh lệch ca, Thu ngân. Bốn ô tổng phía trên.

**Công thức, chép của Nhanh:** Tiền mặt trong ca = Tiền mặt − (chi phí + trả hàng bằng tiền mặt). Tiền mặt cuối ca =
Tiền đầu ca + Tiền mặt trong ca. Chênh lệch ca = Tiền bàn giao thực tế − Tiền mặt cuối ca.

**Bấm từng bước:** đầu ca bấm Tiền vào ca → bán hàng → cuối ca bấm Kết ca, đếm tiền, gõ số, Lưu. Ca đã kết thì không
sửa. Mỗi người một ca mở tại một thời điểm.

**Khóa gì:** dòng Quẹt thẻ, Tiêu điểm trong báo cáo; xuất dữ liệu; tab Chi phí của báo cáo.

**Khi lỗi:** kết ca khi còn hóa đơn đang mở chưa lưu: hỏi lại. Chênh lệch khác 0: vẫn cho kết, bắt buộc ghi chú. Quên
kết ca hôm trước: sáng sau vào bán thì bắt kết ca cũ trước.

**API và cách kiểm:** máy chủ làm mới: sổ ca (mở, chi phí, kết, danh sách). Kiểm: một ca có bán tiền mặt, chuyển khoản,
một phiếu trả, một chi phí; số trên màn Kết ca cộng tay khớp; chênh lệch âm, dương, bằng 0.

## Việc A7. In hóa đơn

**Mở từ đâu:** tự in sau khi lưu (bật ở menu cạnh nút Lưu); nút In lại ở chi tiết hóa đơn. Mẫu sửa ở Cài đặt → Mẫu in,
thêm một mẫu "Hóa đơn bán lẻ".

**Hiện gì:** khổ giấy nhiệt 80 mm (chốt 30/12): tên và địa chỉ shop, mã hóa đơn, ngày giờ,
người bán, khách, các món (tên, màu, size, SL, giá, thành tiền), giảm giá, tổng, khách đưa, tiền thừa, quy định đổi
trả, lời cảm ơn. Hóa đơn in ra của Nhanh chưa xem được, nên mẫu này dựng theo mẫu in đơn hàng đang có.

**Bấm từng bước:** bấm in mở hộp in của trình duyệt như các phiếu khác của CRM.

**Khóa gì:** in hóa đơn quà tặng; in thẳng ra máy in không qua hộp in của trình duyệt.

**Khi lỗi:** hóa đơn đã lưu mà in hỏng thì in lại ở chi tiết; in không ảnh hưởng tới việc lưu.

**API và cách kiểm:** dùng khung Mẫu in sẵn có. Kiểm: xem trước ở khổ 80 mm với hóa đơn 1 món, 15 món, tên món dài,
có giảm giá. In ra giấy thật là việc của chủ shop.

## Việc A8. Số bán tại quầy ở các module khác

Không dựng màn mới, chỉ để số chạy đúng:
- **Tổng quan, Báo cáo:** thêm kênh "Cửa hàng" vào khối Kênh bán và báo cáo Kênh bán; doanh thu, lợi nhuận tính như đơn
  Thành công.
- **Kho hàng:** phiếu xuất của hóa đơn quầy mang kiểu "Bán lẻ", phiếu nhập trả mang kiểu "Trả hàng", lọc được như Nhanh.
- **Khách hàng:** hóa đơn quầy tính vào số lần mua, tổng mua; "Khách lẻ" không tạo hồ sơ.
- **CTV:** hóa đơn quầy không tính hoa hồng (khách tới cửa hàng không qua link). Chủ shop chốt 30/12.

**Cách kiểm:** bán một hóa đơn, trả một phần; cộng tay số ở Tổng quan, Báo cáo Doanh thu, phiếu kho, hồ sơ khách.

## Việc A9. Nối API thật

Viết plan kỹ thuật ngay trước khi làm (`docs/plan/ky-thuat/`). Vùng rủi ro (tiền, đơn, tồn): test viết trước, agent
`reviewer` trước khi mở pull request. Máy chủ cần thêm:

| Thiếu | Dùng cho |
|---|---|
| Kênh đơn "Cửa hàng"; lệnh bán tại quầy trong một giao dịch | A2 |
| Tìm sản phẩm theo mã vạch | A2 |
| Phiếu trả kiểu tại quầy, khoản trừ tiền trả vào hóa đơn mới | A5 |
| Sổ ca: mở, chi phí, kết, danh sách | A6 |
| Ba quyền mới | A1 |
| Kiểu phiếu kho "Bán lẻ"; kênh Cửa hàng trong báo cáo | A8 |

Danh sách này là đối mã sơ bộ ngày 30/12, plan kỹ thuật sẽ rà lại từng dòng với mã thật.

**Đã nối ở Q-6 (30/12), màn khác bản đã chốt ở các chỗ sau** (theo đúng điều máy chủ làm):

- Dòng đang ăn giá chiến dịch: khóa ô chiết khấu dòng, chữ "Đã có giá giảm". Chiết khấu cả hóa đơn vẫn dùng được.
- Khách cũ: khóa giới tính, ngày sinh (chỉ lưu khi tạo khách mới; API danh sách khách không trả giới tính). Đổi SĐT của
  khách cũ thì xóa tên và ngày sinh của hồ sơ cũ.
- Khách lẻ có gõ giới tính, ngày sinh, địa chỉ, ghi chú khách: nhắc là không được lưu. Khách lẻ dùng mã giảm giá: nhắc
  mã giới hạn lượt mỗi khách cần SĐT.
- Phiếu trả thuộc ca khác ca đang mở: không có nút đổi hàng, có câu giải thích.
- Không có quyền Kết ca: ẩn các nút của ca, hiện "Nhờ người có quyền Kết ca làm giúp."
- Tìm hóa đơn: SĐT chưa đủ số thì báo ngay, không gửi.
- Tổng quan: bấm được tên kênh Cửa hàng để mở danh sách đơn lọc sẵn.

**Chạy thử trọn luồng trên trang thật:** mở ca → bán tiền mặt → bán chuyển khoản có mã giảm giá → trả một món → đổi một
món → kết ca; đối tồn, tiền, báo cáo.

## Khóa ở Phần A, để sau

Bán sỉ và công nợ · Hóa đơn nháp · Hóa đơn điện tử, VAT · Nợ quà tặng · Quẹt thẻ, Trả góp · thẻ khách và tích điểm ·
7 báo cáo Bán lẻ còn lại · nhiều cửa hàng, nhiều kho · dùng khi mất mạng.

---

# Phần B. Sàn TMĐT

**Đề xuất làm Shopee và TikTok Shop trước** (hai sàn bán thời trang nhiều nhất), Lazada, Tiki, Facebook Shop khóa. Chủ shop chốt 30/12.

**Đơn sàn vào CRM thế nào (chốt 30/12):** đơn sàn là một đơn hàng của CRM, kênh là tên sàn, trạng thái đi theo sàn. Sàn lo
vận chuyển và thu tiền, nên CRM không gửi hãng, không tính phí ship, không thu COD cho đơn này. CRM giữ tồn, xuất kho,
in phiếu của sàn, nhận hàng hoàn.
- **Được:** một nơi xem mọi đơn, tồn chung không bán quá, doanh thu sàn vào Tổng quan và Báo cáo.
- **Mất:** tiền thật nhận về sau khi sàn trừ phí chưa có, tới khi mở Tài chính sàn. Báo cáo ghi doanh thu theo giá bán.
- **Tốn:** nhiều nhất trong cả plan, phần lớn ở máy chủ: mỗi sàn một bộ nối riêng, phải chạy nền liên tục.
- **Cách khác:** chưa nối, nhân viên chép tay đơn sàn vào CRM với nguồn đơn "Shopee". Không tốn công viết, nhưng tồn
  trên sàn không tự cập nhật.

## Việc B0. Cổng trước khi làm

Luật của dự án: tích hợp dịch vụ ngoài thì gọi API thật một lần trước khi thiết kế. Nên các việc B1 đến B6 dưới đây mới
là nội dung theo màn của Nhanh; chi tiết kỹ thuật chốt sau B0.

1. **Chủ shop:** mở gian hàng trên sàn muốn nối, đăng vài sản phẩm.
2. **Chủ shop:** đăng ký tài khoản nhà phát triển của sàn (Shopee Open Platform, TikTok Shop Partner Center) bằng giấy
   tờ của shop. Tôi chuẩn bị nội dung khai, chủ shop tự bấm tạo tài khoản. Sàn duyệt mất bao lâu thì chưa biết.
3. **Tôi:** gọi thật bốn việc trên gian hàng đó: ủy quyền, đọc sản phẩm, đọc một đơn, đẩy tồn một sản phẩm. Viết ADR:
   sàn báo đơn mới bằng cách nào, giới hạn số lần gọi, token sống bao lâu, lấy phiếu in ra sao.
4. Tài liệu của sàn khác API thật thì theo API thật và báo chủ shop. Xong mới viết plan kỹ thuật và sửa B1 đến B6.

## Việc B1. Kết nối sàn

**Mở từ đâu:** Cài đặt → Đồng bộ sàn TMĐT; nút "Thêm kênh bán" cuối menu Kênh bán.

**Hiện gì:** như Nhanh: cột trái Tất cả, Shopee, Tiktok (Lazada, Tiki, Facebook Shop: khóa). Bảng: Tên gian hàng và
Shop ID, Đồng bộ sản phẩm, Cập nhật tồn kho, Đồng bộ đơn hàng, Hạn token. Nút Thêm kết nối.

**Bấm từng bước:** Thêm kết nối → chọn sàn → sang trang của sàn, chủ shop đăng nhập và đồng ý → quay về CRM, gian hàng
hiện trong bảng. Ba công tắc bật, tắt từng loại đồng bộ. Menu dòng: Kết nối lại, Ngắt kết nối.

**Khóa gì:** cột Hạn sử dụng (là hạn gói của Nhanh, CRM không có); các kênh khác ở cột trái của Nhanh (Tiếp thị liên
kết, Website, Chat đa kênh, Zalo Mini App: CRM đã có chỗ riêng).

**Khi lỗi:** token sắp hết hạn hoặc sàn từ chối: dải báo trên đầu CRM và dòng đó đỏ, có nút Kết nối lại, như dải báo
mất kết nối của Hộp chat. Ngắt kết nối: hỏi lại, nói rõ đơn cũ vẫn giữ, tồn ngừng đẩy.

**API và cách kiểm:** dùng lại khung tài khoản kênh và lưu token của module `channel`; mỗi sàn một adapter. Kiểm trên dữ
liệu giả: 0 gian hàng, 2 gian hàng cùng sàn, token hết hạn.

## Việc B2. Sản phẩm sàn: ghép với sản phẩm CRM

**Mở từ đâu:** Kênh bán → Shopee (hoặc TikTok) → Sản phẩm.

**Hiện gì:** như Nhanh. Tab: Tất cả, Sản phẩm đã ghép, Sản phẩm chưa ghép ("Sản phẩm chưa tạo sang sàn": khóa). Lọc:
Gian hàng, ID trên sàn, SKU, tên. Cột: SKU và itemId, Sản phẩm (sàn), Giá bán (sàn), SL, Sản phẩm (CRM), Giá bán (CRM),
Tồn, Trạng thái trên sàn, Trạng thái đồng bộ tồn. Nút Đồng bộ.

**Bấm từng bước:**
1. Bấm Đồng bộ: tải danh sách sản phẩm của gian hàng về.
2. SKU trên sàn trùng SKU của CRM thì tự ghép. Còn lại nằm ở tab chưa ghép.
3. Ở dòng chưa ghép, bấm ô Sản phẩm (CRM), tìm và chọn đúng màu, size. Bỏ ghép được.

**Khóa gì:** tạo sản phẩm lên sàn; sửa giá, tên trên sàn từ CRM.

**Khi lỗi:** một màu, size của CRM bị ghép với hai sản phẩm cùng gian hàng: cảnh báo, vẫn cho (sàn cho đăng trùng). Sản
phẩm đã xóa trên sàn: dòng mờ, ghi "Không còn trên sàn".

**API và cách kiểm:** máy chủ làm mới: bảng sản phẩm sàn và bảng ghép. Kiểm: tự ghép theo SKU, ghép tay, bỏ ghép, 500
sản phẩm.

## Việc B3. Đẩy tồn lên sàn

**Mở từ đâu:** không có màn riêng; công tắc "Cập nhật tồn kho" ở B1, cột "Trạng thái đồng bộ tồn" ở B2.

**Hiện gì:** mỗi sản phẩm đã ghép hiện số vừa đẩy, giờ đẩy, hoặc lỗi của sàn.

**Bấm từng bước:** tự chạy. Số "có thể bán" của CRM đổi (bán ở web, quầy, sàn khác, nhập kho, trả hàng) thì đẩy số mới
lên mọi gian hàng đang bật. Nút "Đẩy lại" trên từng dòng và cho cả gian hàng.

**Khóa gì:** giữ riêng một phần tồn cho từng sàn; đẩy tồn theo tỷ lệ.

**Khi lỗi:** sàn từ chối hoặc quá giới hạn gọi: tự thử lại, quá số lần thì dòng đỏ và vào dải báo. Flash sale của CRM
đang giữ hàng thì số đẩy lên đã trừ phần giữ.

**API và cách kiểm:** máy chủ làm mới: việc nền đẩy tồn, nghe sự kiện đổi tồn. Kiểm ở B6 bằng gian hàng thật: bán một
món trên web, xem số trên sàn giảm.

## Việc B4. Đơn hàng sàn

**Mở từ đâu:** Kênh bán → Shopee (hoặc TikTok) → Đơn hàng. Đơn sàn cũng hiện ở danh sách Đơn hàng, lọc theo kênh.

**Hiện gì:** như Nhanh. Hàng nút chọn sàn. Tab Shopee: Tất cả, Chờ xác nhận, Chờ lấy hàng, Đang giao, Đã huỷ, Trả hàng,
Chưa đồng bộ. Tab Tiktok: Tất cả, Xác nhận, Đã huỷ, In đóng gói, Đang chuyển, Trả hàng, Chưa đồng bộ. Lọc: ID, ID trên
sàn, Mã vận đơn, Gian hàng, Trạng thái, Sản phẩm, Khách hàng, Ngày tạo. Cột: Sản phẩm, Giá bán, Thành tiền, Vận chuyển,
Thanh toán. Nút Tải đơn, Thao tác, In đơn.

**Bấm từng bước:**
1. Đơn mới trên sàn tự về, giữ hàng ngay. Nút Tải đơn để kéo tay theo khoảng ngày khi nghi sót.
2. Nhân viên chọn đơn → Thao tác → Xác nhận (chuẩn bị hàng): CRM báo sàn, sàn trả mã vận đơn.
3. In đơn: in phiếu giao của sàn, kèm phiếu nhặt hàng của CRM.
4. Shipper của sàn lấy hàng → sàn báo → CRM xuất kho, đơn sang Đang chuyển → Thành công hoặc hoàn, theo sàn.
5. Đơn bị hủy trên sàn: CRM tự hủy, trả hàng đã giữ.

**Khóa gì:** tab "Đơn sàn" và nút "Đơn ngoài sàn" của Nhanh (chưa rõ nghĩa khi chưa có đơn thật, xem lại ở B0); sửa
món, sửa giá, sửa địa chỉ đơn sàn (sàn không cho); chat với khách của sàn.

**Khi lỗi:** đơn có sản phẩm chưa ghép: nằm ở tab Chưa đồng bộ, không giữ hàng, có nút "Ghép sản phẩm" dẫn sang B2;
ghép xong đơn tự vào. Hết hàng: đơn vẫn về (khách đã đặt trên sàn), tồn âm, đơn có nhãn "Thiếu hàng". Tên và SĐT khách
sàn che thì CRM hiện đúng như sàn trả, không tạo hồ sơ khách từ dữ liệu che.

**API và cách kiểm:** máy chủ làm mới: nhận đơn và đổi trạng thái từ sàn, lệnh xác nhận, lấy phiếu in; đơn kênh sàn bỏ
qua bước gửi hãng và thu COD. Kiểm trên dữ liệu giả từng tab; ở B6 một đơn thật mỗi sàn đi hết tới Thành công, một đơn
hủy.

## Việc B5. Trả hàng, hoàn tiền của sàn

**Mở từ đâu:** Đơn hàng → Sàn TMĐT → Trả hàng, hoàn tiền.

**Hiện gì:** như Nhanh. Tab sàn: Shopee, Tiktok. Tab con: Tất cả, Chờ xử lý, Đang hoàn về, Khiếu nại (khóa). Cột: Mã
yêu cầu, Trạng thái sàn, Sản phẩm, SL, Số tiền trả, Lý do hoàn, Trạng thái yêu cầu, Trạng thái đơn gốc. Nút Nhập hoàn
kho.

**Bấm từng bước:** yêu cầu trả trên sàn tự về. Hàng về tới shop: nhân viên chọn dòng, bấm Nhập hoàn kho, chọn hàng còn
bán được hay hàng lỗi; tồn tăng. Tiền hoàn do sàn trả khách, CRM chỉ ghi giảm doanh thu.

**Khóa gì:** đồng ý, từ chối yêu cầu trả từ CRM (làm trên ứng dụng của sàn); Khiếu nại.

**Khi lỗi:** nhập hoàn hai lần cùng một yêu cầu: chặn. Hàng về thiếu: nhập đúng số nhận được, phần thiếu ghi hàng mất.

**API và cách kiểm:** dùng lại nhận hàng hoàn của Đơn hàng; máy chủ thêm phần đọc yêu cầu trả của sàn. Kiểm ở B6 nếu
tạo được một yêu cầu trả thật.

## Việc B6. Nối API thật

Plan kỹ thuật viết sau B0. Vùng rủi ro: test viết trước, `reviewer`. Thử trên gian hàng thật, mỗi sàn: nối → ghép 3 sản
phẩm → đổi tồn ở CRM, xem trên sàn → đặt một đơn thật giá thấp → xác nhận, in → hủy một đơn khác. Đặt đơn thật là tiền
thật: hỏi chủ shop trước khi đặt.

## Khóa ở Phần B, để sau

Lazada, Tiki, Facebook Shop · Đối soát sàn, Tài chính sàn, Tiền quảng cáo · tạo và sửa sản phẩm trên sàn từ CRM · chat
của sàn · hóa đơn điện tử cho đơn sàn · chia tồn riêng từng sàn.

---

## Chủ shop đã chốt (30/12/2026, theo đề xuất)

| # | Câu hỏi | Chốt |
|---|---|---|
| 1 | Sàn nào làm trước, và shop có mở gian hàng không? | Shopee và TikTok Shop. Chưa mở gian hàng thì Phần B dừng ở plan này |
| 2 | Hóa đơn quầy ghi là đơn hàng kênh "Cửa hàng" (mã DH…), hay sổ hóa đơn riêng như Nhanh? | Đơn hàng kênh Cửa hàng (được, mất, tốn ở đầu Phần A) |
| 3 | Bán tại quầy có cho bán khi máy báo hết hàng không? | Không. Tồn sai thì kiểm kho rồi bán |
| 4 | Quầy dùng máy in gì, có máy quẹt thẻ, máy quét mã vạch không? | In giấy nhiệt 80 mm, có máy quét, chưa quẹt thẻ |
| 5 | Bỏ hẳn IMEI, lô, cân điện tử, nhân viên kỹ thuật khỏi màn Bán lẻ? | Bỏ, không hiện cả ổ khóa |
| 6 | Hóa đơn quầy có tính hoa hồng CTV không? | Không |
| 7 | Cửa hàng bán chung kho với online, hay có kho riêng? | Chung kho. Kho riêng thì phải mở thêm Chuyển kho |

## Chưa rõ

| Điều chưa rõ | Tạm làm |
|---|---|
| Hóa đơn in, chi tiết hóa đơn, form trả tại quầy, form kết ca của Nhanh: chưa xem được vì không được ghi lên Nhanh | Dựng theo màn tương ứng đã chốt của CRM (phiếu trả, mẫu in). Chủ shop muốn sát Nhanh hơn thì cho lập một hóa đơn thử trên Nhanh rồi xóa |
| Mọi màn Sàn của Nhanh đều trống | B0 xong thì xem lại bằng dữ liệu thật |
| Shop có mã vạch trên tem sản phẩm chưa | Chưa có thì mở khóa In mã vạch ở Sản phẩm trước khi bán tại quầy |
