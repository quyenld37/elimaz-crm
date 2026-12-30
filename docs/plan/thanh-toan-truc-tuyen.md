# Plan module Thanh toán trực tuyến

Trạng thái: **chủ shop duyệt plan 30/12/2026**; chưa code. Plan kỹ thuật: `ky-thuat/thanh-toan-truc-tuyen-man-hinh.md`, `ky-thuat/thanh-toan-truc-tuyen-may-chu.md` . **Chủ shop duyệt plan kỹ thuật và bốn điểm đổi 30/12:** Khôi phục đơn đưa đơn về Đã xác nhận (không phải Mới); tiền không khớp đơn nào thì nút là "Đã hoàn tay" kèm ghi chú; khóa đã nhập chỉ ghi "Đã có khóa"; quyền mới `payment.settings.manage`. Mockup luồng: `thanh-toan-truc-tuyen-mockup.html`. Nội dung đã chốt: `docs/luong-nhanh/thanh-toan-truc-tuyen.md`. Giao diện: `DESIGN.md`.
Làm lần lượt từ việc 1. Xong việc nào đánh dấu `[x]` ở mục "Tiến độ". Phát sinh khác plan thì dừng và hỏi.

**Mục tiêu:** khách chọn "Chuyển khoản QR" trên web → quét mã → CRM tự biết tiền đã về → đơn thành đã thanh toán, thu hộ 0đ, đi tiếp như mọi đơn. Tiền về lệch (trễ, thiếu, thừa, trùng, sai nội dung) luôn có chỗ ghi và có người xử lý.

**Đợt này:** chuyển khoản VietQR tự xác nhận qua SePay. Ví, thẻ, trả góp, đặt cọc một phần: khóa.

**Cách làm:** chỉnh màn đang có ở `console/src/screens/don/` và Cài đặt, mở các mục đang khóa; không viết lại. Dữ liệu giả ở máy chủ giả, màn gọi đúng API như thật.

**Khóa nghĩa là:** vẫn hiện đúng chỗ, chữ mờ, có hình ổ khóa, không bấm được.

**Ba nguyên tắc** (đã chốt): hiện QR không tính là đã nhận tiền · CRM nhận webhook và quyết định · tiền thật về thì luôn có chỗ ghi.

## Tiến độ

Phần A, màn CRM bằng dữ liệu giả:

- [ ] 1. Cài đặt → Thanh toán → Tài khoản ngân hàng
- [ ] 2. Đơn chờ chuyển khoản: danh sách, chi tiết đơn
- [ ] 3. Tạo link thanh toán trên đơn
- [ ] 4. Màn Xác nhận thanh toán
- [ ] 5. Tab Cần xử lý: tiền về lệch
- [ ] 6. Tự kiểm ở 1512 và 375 → chủ shop chốt giao diện

Phần B, máy chủ CRM:

- [ ] 7. Gọi SePay thật một lần (cần chủ shop: tài khoản ngân hàng, OK tạo tài khoản SePay)
- [ ] 8. Máy chủ: lượt thanh toán, webhook, tự hỏi lại, quá hạn, API cho web
- [ ] 9. Nối API thật vào màn

Phần C, web mới (giao phiên web):

- [ ] 10. Checkout, màn QR, chữ chính sách và FAQ

Cuối:

- [ ] 11. Chạy thử trọn luồng trên trang thật bằng giao dịch thật số tiền nhỏ

## Đơn chờ chuyển khoản hiện thế nào

Chủ shop 24/12: tên trạng thái chỉ dùng tên của Nhanh. Vì vậy **không thêm tên trạng thái mới**:

| Tình huống | Hiện trên màn | Tab |
|---|---|---|
| Đơn chờ khách chuyển khoản | Trạng thái **Mới**, dòng nhỏ "Chờ chuyển khoản, còn 24 phút" | Xác nhận thanh toán |
| Tiền đã về đủ | **Mới**, dòng nhỏ "Đã chuyển khoản 450.000đ" | Xác nhận |
| Quá hạn chưa trả | **Hệ thống hủy**, lý do "Quá hạn thanh toán" | Tất cả |

Đơn đang chờ chuyển khoản: không xác nhận, không gửi hãng, không tự gửi được.

## Việc 1. Cài đặt → Thanh toán → Tài khoản ngân hàng

**Ví dụ:** chủ shop dán khóa API của SePay, chọn tài khoản ngân hàng nhận tiền, bấm Kiểm tra kết nối thấy "Đã nối", bật công tắc. Từ lúc đó web hiện lựa chọn Chuyển khoản QR.

**Mở từ đâu:** Cài đặt → nhóm Thanh toán (đang khóa) → Tài khoản ngân hàng.

**Hiện gì:**
- Bảng tài khoản như Nhanh: Ngân hàng, Số tài khoản, Chủ tài khoản, Trạng thái, nút Thêm mới. Đợt này chỉ dùng một tài khoản.
- Form: Nhà cung cấp (SePay), Khóa API, Khóa webhook (gõ xong chỉ hiện 4 ký tự cuối), Ngân hàng, Số tài khoản, Chủ tài khoản.
- Ô **Địa chỉ nhận webhook** của CRM, có nút Chép, để dán vào trang SePay.
- **Hạn thanh toán:** mặc định 30 phút.
- Công tắc **Nhận chuyển khoản QR trên web**. Công tắc **Cho tạo link thanh toán trên đơn**.
- Dòng tình trạng: "Đã nối, giao dịch gần nhất 14:02 hôm nay" hoặc "Chưa nối".

**Bấm từng bước:**
1. Thêm mới → điền form → **Kiểm tra kết nối** → Lưu.
2. Bật công tắc. Tắt công tắc: web thôi hiện Chuyển khoản QR; đơn đang chờ vẫn nhận tiền tới hết hạn.
3. Đổi hạn thanh toán: chỉ áp cho đơn tạo sau đó.

**Khóa gì:** MoMo; thêm tài khoản thứ hai; nhà cung cấp khác.

**Khi lỗi:** khóa sai → "SePay không nhận khóa này", không cho bật công tắc. Chưa nhận được webhook nào sau khi nối → nhắc "Chưa thấy SePay gọi về, kiểm lại địa chỉ webhook". Mất kết nối khi đang bật → băng báo ở đầu màn Xác nhận thanh toán.

**Quyền:** mở khóa "Cổng thanh toán và Bank QR Code", mặc định chỉ tài khoản chủ.

**API và cách kiểm:** máy chủ chưa có, thêm ở việc 8: đọc, lưu cài đặt; kiểm tra kết nối. Khóa lưu mã hóa, không trả lại nguyên văn, không vào log. Kiểm: chưa cài; khóa sai; lưu rồi mở lại; tắt bật công tắc; người không có quyền.

## Việc 2. Đơn chờ chuyển khoản: danh sách, chi tiết đơn

**Ví dụ:** chị A đặt đơn 450.000đ trên web, chọn Chuyển khoản QR. Đơn hiện ở tab Xác nhận thanh toán, ghi "Chờ chuyển khoản, còn 28 phút". Chị chuyển xong, đơn tự nhảy sang tab Xác nhận, ghi "Đã chuyển khoản 450.000đ", Thu khách 0đ.

**Mở từ đâu:** Đơn hàng → tab **Xác nhận thanh toán** (đang khóa, mở ra). Chi tiết đơn → khối Thanh toán.

**Hiện gì:**
- Tab có số đếm. Bảng như các tab khác, thêm dòng nhỏ dưới trạng thái: "Chờ chuyển khoản, còn N phút".
- Chi tiết đơn, khối Thanh toán: Phương thức (Chuyển khoản QR), mã chuyển khoản, số tiền, hạn, tình trạng (Chờ, Đã nhận, Quá hạn).
- Khi tiền về: giờ nhận, mã giao dịch ngân hàng, tài khoản người chuyển nếu SePay trả về.
- Lịch trình đơn: "Hệ thống ghi nhận chuyển khoản 450.000đ", "Hệ thống hủy đơn: quá hạn thanh toán".

**Bấm từng bước:**
1. Mở đơn đang chờ → nút **Kiểm tra lại**: CRM hỏi SePay ngay, có tiền thì ghi.
2. Khách báo đã chuyển mà chưa thấy → Kiểm tra lại; vẫn chưa có thì xem tab Cần xử lý (việc 5).
3. Khách muốn đổi sang COD → nút **Chuyển sang COD**: bỏ lượt thanh toán, đơn về tab Xác nhận, thu hộ đủ.
4. Hủy đơn đang chờ: như hủy đơn thường (việc 7a của Đơn hàng). Tiền về sau đó vào Cần xử lý.

**Khóa gì:** trạng thái, gửi hãng, in của đơn đang chờ chuyển khoản (mờ, ghi "Chờ khách chuyển khoản"). Gia hạn thêm thời gian: khóa.

**Khi lỗi:** SePay không trả lời khi Kiểm tra lại → "Chưa hỏi được ngân hàng, thử lại sau", đơn giữ nguyên. Tiền vừa về trong lúc đang bấm Chuyển sang COD → báo "Khách vừa chuyển khoản", tải lại đơn.

**Quyền:** ai xem được đơn thì xem được. Kiểm tra lại, Chuyển sang COD: ai sửa được đơn.

**API và cách kiểm:** `listOrders`, `countOrders` thêm lọc chờ thanh toán; chi tiết đơn thêm khối lượt thanh toán; hai lệnh mới Kiểm tra lại, Chuyển sang COD (việc 8). Kiểm: đơn đang chờ; vừa trả; quá hạn; chuyển COD; hủy; 0 đơn; đếm ngược về 0 khi đang mở màn.

## Việc 3. Tạo link thanh toán trên đơn

**Ví dụ:** khách chốt qua chat đơn 600.000đ, muốn chuyển khoản. Nhân viên lên đơn, bấm Tạo link thanh toán, chép link gửi khách. Khách mở link thấy QR, chuyển xong, đơn tự ghi đã trả, thu hộ 0đ.

**Mở từ đâu:** chi tiết đơn và menu của đơn → **Tạo link thanh toán** (đang khóa, mở ra). Chỉ có ở đơn Mới, Chờ xác nhận, Đã xác nhận, chưa gửi hãng, còn tiền phải thu.

**Hiện gì:** popup: số tiền (bằng Thu khách, không sửa), mã QR, link, nút **Chép link**, nút **Tải ảnh QR**, hạn, tình trạng. Đang có link còn hạn thì mở lại đúng link đó, không tạo cái mới.

**Bấm từng bước:**
1. Tạo link thanh toán → popup hiện QR và link → Chép link → dán cho khách ở Hộp chat.
2. Tiền về: popup và đơn tự đổi sang "Đã nhận", không phải tải lại.
3. Link hết hạn: đơn **không** bị hủy (đơn nhân viên lên, thu hộ vẫn đủ); bấm tạo lại được.
4. **Hủy link:** link cũ thôi nhận; tiền vẫn về thì vào Cần xử lý.

**Khóa gì:** sửa số tiền (đặt cọc một phần); gửi link tự động qua Zalo, SMS.

**Khi lỗi:** Cài đặt chưa bật → mục mờ, ghi "Chưa bật ở Cài đặt → Thanh toán". SePay lỗi → "Chưa tạo được link, thử lại". Đơn đổi tổng tiền khi link còn hạn → link cũ tự hủy, nhắc tạo lại.

**Quyền:** ai sửa được đơn.

**API và cách kiểm:** lệnh mới tạo, xem, hủy lượt thanh toán của đơn (việc 8). Trang khách mở link nằm ở web mới (việc 10). Kiểm: tạo; mở lại; hết hạn; hủy; sửa đơn làm đổi tổng; đơn đã trả trước một phần (link chỉ thu phần còn lại); bấm hai lần không ra hai link.

## Việc 4. Màn Xác nhận thanh toán

**Ví dụ:** cuối ngày kế toán mở màn, lọc Hôm nay, thấy 12 giao dịch tiền vào, 11 dòng đã gắn đơn, 1 dòng nằm ở Cần xử lý.

**Mở từ đâu:** menu Đơn hàng → **Xác nhận thanh toán** (đang khóa, mở ra), kèm số dòng Cần xử lý.

**Hiện gì,** theo Nhanh:
- **Tab:** Tất cả thanh toán, Chờ thanh toán, Đã thanh toán, thêm **Cần xử lý** (Nhanh không có, chủ shop duyệt 30/12).
- **Bộ lọc:** Ngày tạo, Số tiền, Mã (nội dung) giao dịch, ID đơn hàng, Ngân hàng, Số tài khoản.
- **Bảng:** ID đơn hàng (bấm mở đơn), Khách chuyển khoản, Mã giao dịch, Số tài khoản, Ngày giao dịch, Nội dung giao dịch, Số tiền, Người xác nhận ("Hệ thống" hoặc tên nhân viên).
- **Nút:** Tải giao dịch, Xuất dữ liệu.
- Chân bảng, điện thoại: như danh sách đơn.

**Bấm từng bước:**
1. Bấm tab, chọn lọc → bảng và số đếm đổi.
2. **Tải giao dịch:** CRM kéo giao dịch từ SePay trong khoảng ngày đang lọc; dòng đã có thì bỏ qua, dòng mới thì ghi như webhook.
3. **Xuất dữ liệu:** tải file theo bộ lọc đang bật.

**Khóa gì:** lọc Cửa hàng, Loại giao dịch (shop một kho, một loại).

**Khi lỗi:** đang tải hiện khung xám, không hiện "0 dòng". Tải giao dịch lỗi → "Chưa kéo được từ SePay, thử lại", bảng giữ nguyên. Mất kết nối SePay → băng báo đầu màn, có link tới Cài đặt.

**Quyền:** xem: ai có quyền ghi tiền (`cash.payments.record`). Tải giao dịch, Xuất dữ liệu: như trên.

**API và cách kiểm:** máy chủ chưa có, thêm ở việc 8: danh sách và đếm giao dịch, kéo giao dịch, xuất. Số tài khoản người chuyển là dữ liệu cá nhân: không vào log. Kiểm: 0 dòng; hơn 1 trang; lọc từng ô; tải hai lần không ra dòng đôi; người không có quyền.

## Việc 5. Tab Cần xử lý: tiền về lệch

**Ví dụ:** anh B chuyển 450.000đ lúc đơn đã quá hạn và bị hủy. Giao dịch hiện ở Cần xử lý, ghi "Đơn đã hủy". Nhân viên thấy còn hàng, bấm Khôi phục đơn: đơn về Mới, đã trả đủ. Hết hàng thì bấm Hoàn tiền khách: mở khoản phải hoàn 450.000đ.

**Mở từ đâu:** Xác nhận thanh toán → tab Cần xử lý. Từ chi tiết đơn có tiền lệch: dòng nhỏ "Có tiền cần xử lý", bấm tới đây.

**Hiện gì:** bảng như việc 4, thêm cột **Vì sao** và nút theo từng ca:

| Vì sao | CRM đã làm sẵn | Nút |
|---|---|---|
| Đơn đã hủy hoặc quá hạn | Ghi nhận giao dịch, chưa gắn tiền vào đơn | Khôi phục đơn · Hoàn tiền khách |
| Chuyển thiếu | Ghi số đã nhận, đơn "trả một phần", vẫn giữ hàng tới hết hạn | Chờ khách chuyển thêm · Chuyển phần còn lại sang COD · Hoàn tiền khách và hủy đơn |
| Chuyển thừa, chuyển hai lần | Ghi đủ tổng đơn, phần thừa mở khoản phải hoàn | Xem khoản phải hoàn |
| Không khớp đơn nào (sai, thiếu mã) | Ghi nhận giao dịch | Gắn vào đơn · Hoàn tiền khách · Không phải tiền đơn hàng |
| Đơn đã gửi hãng | Ghi nhận giao dịch, không đổi thu hộ | Hoàn tiền khách |

**Bấm từng bước:**
1. **Gắn vào đơn:** gõ ID đơn hoặc SĐT → chọn đơn → CRM ghi tiền vào đơn đó; lệch số thì rơi về ca thiếu hoặc thừa.
2. **Khôi phục đơn:** chỉ khi còn đủ hàng; đơn về Mới, tiền đã gắn.
3. **Hoàn tiền khách:** mở khoản phải hoàn (việc 7h của Đơn hàng); nhân viên chuyển khoản tay rồi ghi "đã hoàn" như hiện nay. Hiện sẵn tài khoản người chuyển nếu có.
4. **Không phải tiền đơn hàng:** bắt nhập lý do, dòng rời tab, vẫn còn ở Tất cả.
5. Xử lý xong dòng nào, dòng đó rời tab; số đếm giảm.

**Khóa gì:** hoàn tiền tự động qua SePay.

**Khi lỗi:** Khôi phục đơn mà hết hàng → "Không đủ hàng: áo X size M còn 0", gợi ý Hoàn tiền khách. Hai người cùng xử lý một dòng → người sau được báo, tải lại. Gắn vào đơn đã trả đủ → chặn, ghi rõ đơn đã trả bao nhiêu.

**Quyền:** người có quyền ghi tiền (chủ shop chốt 30/12). Hoàn tiền khách theo quyền ghi hoàn hiện có.

**API và cách kiểm:** lệnh mới: gắn giao dịch vào đơn, khôi phục đơn kèm tiền, đánh dấu không phải tiền đơn hàng (việc 8); hoàn tiền dùng `refund_obligations` đang có. Kiểm: đủ 5 ca trong bảng; khôi phục khi hết hàng; gắn nhầm đơn; hai người cùng bấm; 0 dòng.

## Việc 6. Tự kiểm và chốt giao diện

Chạy `cd console && npm run dev:gia`, đi hết việc 1 tới 5 ở 1512 và 375: tên dài, 0 dòng, nhiều dòng, đang tải, lỗi mạng, không có quyền. `npx tsc --noEmit -p .`, `npx eslint` và `npx vitest run` cho các tệp đổi. Gửi chủ shop xem, chủ shop chốt giao diện.

## Việc 7. Gọi SePay thật một lần

Luật dự án: gọi API thật trước khi thiết kế máy chủ; tài liệu khác API thật thì theo API thật.

**Cần chủ shop:** tài khoản ngân hàng nhận tiền (ngân hàng nào, hộ kinh doanh hay công ty); OK tạo tài khoản SePay và nối tài khoản đó.

**Làm gì:** tạo một mã QR 10.000đ, chuyển thật, ghi lại đúng nguyên văn webhook; thử chuyển thiếu, sai nội dung; thử API tra giao dịch; đo từ lúc chuyển tới lúc webhook về.

**Phải trả lời được:** webhook có trả tài khoản người chuyển không; ngân hàng của shop có tài khoản ảo theo đơn không; SePay đếm giao dịch thế nào; có sandbox dùng được cho test không.

**Kết quả:** ghi vào `docs/carriers/` cùng kiểu với SPX (mẫu webhook đã bỏ dữ liệu thật). Khác plan chỗ nào thì dừng, báo chủ shop. SePay không hợp ngân hàng của shop thì thử payOS, hỏi chủ shop trước.

## Việc 8. Máy chủ CRM

Vùng tiền và đơn: viết test thất bại trước, `reviewer` ĐẠT mới mở pull request. Chia nhiều pull request, mỗi cái một việc:

1. **Lượt thanh toán:** bảng mới (đơn, số tiền, mã chuyển khoản, hạn, tình trạng). Đơn có cờ chờ thanh toán; chặn xác nhận, gửi hãng, tự gửi khi còn chờ. Giữ hàng như đơn Mới.
2. **Giao dịch ngân hàng:** bảng mới, **duy nhất theo mã giao dịch của nhà cung cấp**; ghi mọi giao dịch tiền vào, gắn đơn hay chưa.
3. **Ghi tiền bằng tên Hệ thống:** `cash.payments` nhận người ghi là hệ thống; lịch trình đơn hiện "Hệ thống".
4. **Webhook SePay:** dùng khung nhận webhook đang có; kiểm khóa, lưu nguyên văn, chặn trùng, trả đúng câu SePay đòi trong 30 giây; xử lý 5 ca ở việc 5. Không từ chối tiền.
5. **Tự hỏi lại:** job định kỳ hỏi SePay cho đơn đang chờ; hỏi lần cuối trước khi hủy đơn quá hạn.
6. **Quá hạn:** hủy đơn web, lý do "Quá hạn thanh toán", nhả hàng. Link nhân viên tạo hết hạn: chỉ đóng link.
7. **Lớp nối nhà cung cấp:** SePay nằm sau một giao diện chung (tạo QR, tra giao dịch, đọc webhook) để đổi sang payOS chỉ thêm một lớp nối.
8. **API cho web:** `POST /api/v1/web/orders` nhận phương thức thanh toán, trả QR, mã chuyển khoản, số tiền, hạn; thêm API web hỏi tình trạng thanh toán của đơn và của link. Service key của web thêm đúng quyền này.
9. **API cho màn:** cài đặt (việc 1), lệnh trên đơn (việc 2, 3), danh sách giao dịch và các lệnh xử lý (việc 4, 5). Sửa `openapi/openapi.yaml` rồi `make gen`.
10. **Quyền:** mở "Cổng thanh toán và Bank QR Code".

**Không được:** SĐT, số tài khoản, nội dung chuyển khoản, khóa API vào log hay audit. Dữ liệu webhook thật không vào testdata.

**Test phải có:** đúng tiền; webhook đến hai lần; webhook đến cùng lúc hai luồng; thiếu; thừa; sau khi hủy; sau khi gửi hãng; không khớp đơn; khóa sai; webhook rớt rồi job tìm ra; quá hạn đúng lúc tiền về.

## Việc 9. Nối API thật vào màn

Thay dữ liệu giả bằng API ở việc 8 cho việc 1 tới 5. Mọi lệnh ghi mang `Idempotency-Key`. Kiểm lại từng ca ở mục "cách kiểm" của mỗi việc với máy chủ thật.

## Việc 10. Web mới (giao phiên web)

Sửa mã web làm ở phiên dự án web, không làm từ phiên CRM. Thay đổi shopper nhìn thấy: theo quy trình mockup của web, chủ shop duyệt riêng.

- **Checkout:** chọn phương thức: **Chuyển khoản QR** đứng đầu, **COD** thứ hai. Cài đặt CRM tắt thì chỉ còn COD.
- **Màn QR sau khi đặt:** mã QR, số tiền, nội dung chuyển khoản, đồng hồ 30 phút, nút "Mở app ngân hàng" trên điện thoại; tự đổi sang "Đã nhận tiền" khi CRM báo. Web chỉ hỏi CRM, không tự kết luận.
- **Quá hạn:** "Đơn đã hủy vì quá hạn thanh toán", nút Đặt lại.
- **Trang cho link thanh toán** nhân viên gửi (việc 3): cùng màn QR.
- **Trang đơn của khách:** hiện Đã thanh toán, Chờ chuyển khoản thay cho "Chưa thu tiền".
- **Chữ:** trang chính sách và FAQ đang ghi chỉ COD; sửa, ghi hoàn tiền bằng chuyển khoản trong 3 ngày làm việc. Chủ shop duyệt chữ.
- **Schema đơn của web:** bỏ cố định `NOT_COLLECTED`. Đụng checkout: chạy đủ bộ e2e theo luật web.

## Việc 11. Chạy thử trọn luồng

Trên trang thật (hệ thống thử), bằng giao dịch thật số tiền nhỏ:

1. Đặt trên web, chuyển đúng → đơn đã trả, thu hộ 0đ, gửi SPX bản thử thấy thu hộ 0đ.
2. Đặt rồi để quá hạn → đơn hủy, hàng nhả.
3. Chuyển sau khi quá hạn → vào Cần xử lý → khôi phục đơn; lần nữa → hoàn tiền.
4. Chuyển thiếu; chuyển hai lần; sai nội dung.
5. Tắt máy chủ CRM 5 phút lúc chuyển → bật lại, tiền vẫn được ghi.
6. Link thanh toán cho đơn nhân viên lên.
7. Hủy đơn đã trả → khoản phải hoàn → ghi đã hoàn.

Báo kết quả từng ca, dọn dữ liệu thử do mình tạo.

## Khóa ở đợt này

MoMo, ví, thẻ, quẹt thẻ, trả góp, BNPL · đặt cọc một phần qua QR · hoàn tiền tự động · gia hạn thanh toán · gửi link tự động qua Zalo, SMS · nhiều tài khoản ngân hàng · sổ quỹ (module Kế toán).

## Chưa rõ

- Ngân hàng của shop và loại đăng ký kinh doanh (việc 7 cần).
- SePay có tài khoản ảo theo đơn cho tài khoản của shop không. Có thì ngân hàng tự chặn ca thiếu, thừa, sai nội dung; không có thì các ca đó đi qua việc 5 như plan.
- Webhook SePay có trả tài khoản người chuyển không (ảnh hưởng ô hiện sẵn ở việc 5).
