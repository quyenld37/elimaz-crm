# Thanh toán trực tuyến: nội dung module (bước 1)

Soạn 30/12/2026. Chủ shop chốt 30/12: làm **chuyển khoản VietQR tự xác nhận** trước; cổng ví/thẻ (VNPAY, MoMo) để đợt sau; BNPL chưa làm.

Bước 1 của module: chốt nội dung. Chủ shop duyệt tệp này rồi mới viết `docs/plan/thanh-toan-truc-tuyen.md`.

Nguồn:

- **Nhanh** (chỉ xem, đã ghi ở `don-hang.md` và `cai-dat.md`): màn "Xác nhận thanh toán", mục "Tạo link thanh toán" trong menu đơn, Cài đặt → Thanh toán (MoMo, Tài khoản ngân hàng). Shop chưa dùng: cả ba đều 0 dòng, nên chỉ biết khung màn, không biết luồng chạy thật.
- **Backend CRM đang có** (soát mã 30/12).
- **Tài liệu SePay và payOS** (đọc 30/12, chưa gọi API thật).
- **Research 30/12:** `reports/Thanh toán trực tuyến web mới.md` ở máy chủ shop (không nằm trong repo).

## Luồng của CRM

Khách đặt hàng trên web, chọn "Chuyển khoản QR" → web gửi đơn sang CRM → CRM tạo đơn **chờ thanh toán**, giữ hàng, tạo một **lượt thanh toán** có mã chuyển khoản và hạn → web hiện mã QR và đồng hồ đếm → khách quét bằng app ngân hàng → nhà cung cấp gọi webhook về CRM → CRM kiểm, ghi tiền, đơn thành **đã thanh toán**, COD về 0 → web hiện "Đã nhận tiền" → đơn đi tiếp như mọi đơn khác.

Ba nguyên tắc:

- **Hiện QR không tính là đã nhận tiền.** Chỉ webhook đã kiểm chữ ký, hoặc CRM tự hỏi lại nhà cung cấp, mới được ghi "đã trả". Web không tự kết luận.
- **CRM là nơi nhận webhook và quyết định.** Khóa bí mật của nhà cung cấp chỉ nằm ở CRM.
- **Tiền thật về thì luôn có chỗ ghi**, kể cả khi đơn đã hủy hay tiền lệch. Không từ chối tiền; đưa vào "Cần xử lý".

## CRM đang có gì

| Mục | Tình trạng |
|---|---|
| Trạng thái thanh toán trên đơn (chưa trả, trả một phần, đã trả, đã hoàn), số đã trả trước | Có |
| COD tự bằng tổng đơn trừ số đã trả trước | Có, database ép |
| Sổ ghi tiền nhận trên đơn (chỉ ghi thêm, sửa bằng dòng âm) | Có, nhân viên nhập tay |
| Khoản phải hoàn tự mở khi hủy đơn, trả hàng, đổi hàng, trả thừa; nhân viên ghi "đã hoàn" | Có |
| Khung nhận webhook chung (lưu nguyên văn, loại trùng) | Có, đang dùng cho hãng vận chuyển và chat |
| Tự gửi hàng phân biệt đơn trả trước đủ | Có |
| Nối ngân hàng hay nhà cung cấp thanh toán | Chưa có |
| Trạng thái "chờ thanh toán", lượt thanh toán, mã chuyển khoản, hạn | Chưa có |
| Chặn ghi trùng một giao dịch ngân hàng | Chưa có |
| Ghi tiền khi đơn đã hủy, đã gửi, hoặc tiền thừa | Đang **từ chối** |
| Người ghi tiền là "hệ thống" | Chưa có, đang bắt buộc là nhân viên |
| API nhận đơn từ web có thông tin thanh toán | Chưa có |
| Web mới | Chỉ COD; trang chính sách và FAQ ghi "chỉ COD" |

## So từng mục với nguồn

| Mục | Nguồn | Đề xuất |
|---|---|---|
| Web: chọn phương thức ở checkout (COD, Chuyển khoản QR) | Yêu cầu chủ shop | Làm (phiên web) |
| Web: màn QR sau khi đặt, đồng hồ hạn, tự chuyển sang "Đã nhận tiền" | Yêu cầu chủ shop; SePay, payOS | Làm (phiên web) |
| Web: sửa chữ trang chính sách và FAQ | Soát mã | Làm (phiên web), chủ shop duyệt chữ |
| CRM: đơn "chờ thanh toán", giữ hàng, không tự gửi khi còn chờ | Soát mã | Làm |
| CRM: lượt thanh toán có mã chuyển khoản, số tiền, hạn | SePay, payOS | Làm |
| CRM: nhận webhook, kiểm chữ ký, chặn trùng, ghi tiền bằng tên "Hệ thống" | SePay, payOS | Làm |
| CRM: tự hỏi lại nhà cung cấp cho đơn đang chờ (khi webhook rớt), hỏi lần cuối trước khi nhả hàng | SePay chỉ gửi lại trong khoảng 33 phút | Làm |
| CRM: quá hạn chưa trả thì xử lý đơn theo cài đặt | Yêu cầu chủ shop | Làm, xem câu 3 |
| Màn **Xác nhận thanh toán**: tab Tất cả, Chờ thanh toán, Đã thanh toán; lọc và cột như Nhanh | Nhanh (đang khóa ở CRM) | Mở khóa, làm |
| Tab **Cần xử lý** trong màn đó: tiền về sau khi đơn hủy, thiếu, thừa, trùng, sai nội dung; nhân viên gắn vào đơn, khôi phục đơn hoặc mở khoản hoàn | Đề xuất mới; Nhanh không có | Làm, xem câu 4 |
| Nút "Tải giao dịch" (kéo giao dịch từ nhà cung cấp về) | Nhanh | Làm |
| Nút "Xuất dữ liệu" | Nhanh | Làm |
| Trên đơn: dòng lịch sử "Hệ thống ghi nhận chuyển khoản", mã giao dịch, giờ nhận | Soát mã | Làm |
| Trên đơn: **Tạo link thanh toán** (nhân viên tạo QR cho đơn Admin, chat, live rồi gửi khách) | Nhanh (đang khóa ở CRM) | Làm ở đợt này, dùng chung lượt thanh toán; xem câu 6 |
| **Cài đặt → Thanh toán → Tài khoản ngân hàng**: nhà cung cấp, khóa API, tài khoản nhận, hạn thanh toán, bật/tắt | Nhanh (đang khóa ở CRM) | Mở khóa, làm |
| Quyền "Cổng thanh toán và Bank QR Code" | Nhanh (đang khóa ở CRM) | Mở khóa |
| Hoàn tiền | CRM đã có khoản phải hoàn | Giữ như cũ: nhân viên chuyển khoản tay rồi ghi "đã hoàn". Hiện thêm tài khoản người chuyển nếu nhà cung cấp trả về |
| Đặt cọc một phần, COD phần còn lại | CRM tính được COD | **Khóa**, xem câu 7 |
| Giảm giá hoặc freeship cho đơn chuyển khoản | Thị trường 3–5% | Không thuộc module này; dùng Khuyến mãi nếu chủ shop muốn |
| Cài đặt → Thanh toán → MoMo | Nhanh | **Khóa** (đợt cổng ví/thẻ) |
| Quẹt thẻ, trả góp, BNPL | Nhanh, thị trường | **Khóa** |
| Hoàn tiền tự động qua nhà cung cấp | payOS và SePay gần như không có | **Khóa** |
| Sổ quỹ tiền mặt, ngân hàng | Module Kế toán | Không vẽ ở đây |
| Hóa đơn điện tử | Module riêng | Không đổi: xuất theo trạng thái đơn, không theo lúc nhận tiền |

## Tiền và đơn lệch nhau: CRM làm gì

| Ca | CRM làm |
|---|---|
| Đúng tiền, đúng hạn | Ghi tiền, đơn "đã thanh toán", COD = 0 |
| Cùng một giao dịch báo về hai lần | Ghi một lần, lần sau bỏ qua |
| Webhook không tới | CRM tự hỏi lại nhà cung cấp theo lịch; thấy tiền thì ghi như trên |
| Tiền về sau khi đơn đã quá hạn hoặc đã hủy | Vẫn ghi nhận giao dịch, đưa vào Cần xử lý. Nhân viên chọn: khôi phục đơn (nếu còn hàng) hoặc mở khoản hoàn |
| Chuyển thiếu | Ghi số đã nhận, đơn "trả một phần", vào Cần xử lý |
| Chuyển thừa, chuyển hai lần | Ghi đủ tổng đơn, phần thừa mở khoản hoàn |
| Sai hoặc thiếu mã trong nội dung chuyển khoản | Giao dịch không gắn được đơn nào, vào Cần xử lý cho nhân viên gắn tay |

Dùng **tài khoản ảo theo đơn** thì ngân hàng tự chặn ca thiếu, thừa, sai nội dung. Có dùng được không tùy ngân hàng của shop (câu 1, 2).

## Chưa kiểm được

- **Chưa gọi API thật** của SePay hay payOS. Luật dự án: gọi thật một lần trước khi thiết kế. Cần tài khoản nhà cung cấp và tài khoản ngân hàng của shop; tạo tài khoản cần chủ shop OK.
- **Giá payOS** chưa xác nhận (trang giá lỗi). Giá SePay đọc ở trang chính thức 30/12: 0đ tới 50 giao dịch/tháng, từ 120.000đ/tháng cho 180 giao dịch.
- **Ngân hàng nào** cho hộ kinh doanh dùng tài khoản ảo theo đơn: các nguồn chưa khớp nhau, phải hỏi nhà cung cấp.
- **Luồng thật của màn Xác nhận thanh toán trên Nhanh:** shop chưa dùng nên chỉ có khung màn.

## Cần chủ shop chốt

1. **Tài khoản nhận tiền.** Shop nhận bằng hộ kinh doanh hay công ty, ở ngân hàng nào? Đề xuất: mở một tài khoản riêng chỉ nhận tiền web, đứng đúng tên đăng ký kinh doanh. Được: đối soát sạch, đúng quy định từ 01/3/2026. Mất: thêm một tài khoản phải theo dõi. Tốn: công mở tài khoản. Cách khác: dùng tài khoản đang có.
2. **Nhà cung cấp.** Đề xuất: SePay, chốt hẳn sau một giao dịch thử thật. Được: giá công khai, có sandbox, công bố lịch gửi lại webhook, sau này thêm thẻ trên cùng tích hợp. Mất: không có trạng thái "trả thiếu" sẵn như payOS. Tốn: 0đ tới 50 giao dịch/tháng, sau đó từ 120.000đ/tháng. Cách khác: payOS. CRM dựng sao cho đổi nhà cung cấp chỉ đổi lớp nối.
3. **Hạn thanh toán và đơn quá hạn.** Đề xuất: 30 phút, giữ hàng trong lúc chờ, quá hạn thì hủy đơn và nhả hàng. Được: không kẹt tồn. Mất: khách chậm tay phải đặt lại. Cách khác: quá hạn thì chuyển đơn về COD.
4. **Ai xử lý tab Cần xử lý.** Đề xuất: người có quyền ghi tiền (chủ shop, kế toán, quản lý). Cách khác: chỉ chủ shop và kế toán.
5. **Thứ tự ở checkout.** Đề xuất: giữ COD, đặt Chuyển khoản QR lên đầu. Cách khác: COD lên đầu.
6. **Tạo link thanh toán cho đơn nhân viên lên** (Admin, chat, live). Đề xuất: làm luôn đợt này vì dùng chung phần lõi. Được: đơn chat và live cũng thu trước được. Tốn: thêm một việc màn hình trên đơn. Cách khác: để đợt sau, đợt này chỉ đơn web.
7. **Đặt cọc một phần.** Đề xuất: khóa ở đợt này. Được: luồng gọn, ít ca lệch. Mất: chưa ép cọc được với đơn lớn. Cách khác: làm luôn, CRM đã tính được COD còn lại.
8. **Cam kết hoàn tiền.** Hoàn bằng chuyển khoản tay; ghi trên web hoàn trong mấy ngày? Đề xuất: 3 ngày làm việc.
