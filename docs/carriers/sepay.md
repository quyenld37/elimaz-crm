# SePay: kết quả gọi thật (TT-0)

Làm ngày 31/12/2026 trên **Test mode** của tài khoản SePay của shop (my.sepay.vn/testmode). Dữ liệu ở đây là dữ liệu giả
lập của SePay, không có tài khoản hay khách thật. Bản đọc tài liệu công khai: `sepay-tai-lieu-cong-khai.md` (bản tóm
lược, chưa đối chiếu nguyên văn; chỗ nào khác tệp này thì theo tệp này).

Chủ shop chốt 31/12/2026: nhận tiền ở **MBBank, tài khoản công ty**. Theo tài liệu SePay, MBBank nối online và nhận tiền
trên tài khoản chính, không cần tài khoản ảo, không cần chữ `SEVQR` trong nội dung.

## Đã thấy bằng lần gọi thật

Webhook kiểu HMAC-SHA256, định dạng JSON, một giao dịch giả lập 1.000.000đ, rồi "Phát lại" một lần.

- **Yêu cầu:** `POST`, `Content-Type: application/json`, header `X-SePay-Signature: sha256=<hex>` và
  `X-SePay-Timestamp: <giây Unix>`. Không có header nào khác trong nhật ký của SePay.
- **Thân:** nguyên văn ở `internal/adapters/sepay/testdata/webhook_in_testmode.json`. Thứ tự trường khác ví dụ trong tài
  liệu (`id` nằm cuối). `id` là số nguyên. `transactionDate` không kèm múi giờ (giờ Việt Nam). `accumulated` là 0.
  `subAccount` là chuỗi rỗng. Không có tên hay số tài khoản người chuyển thành trường riêng.
- **`code` giữ nguyên chữ thường như trong nội dung** (`elz7k2m9pqr`), SePay không đổi sang chữ hoa. Tài liệu ghi ngược
  lại. CRM phải tự `ExtractTransferCode` từ `content` (đã bỏ khoảng trắng, không phân biệt hoa thường), không tin `code`.
- **Cấu hình mã thanh toán** đã đặt trong Test mode: tiền tố `ELZ`, hậu tố từ 8 đến 8 ký tự, kiểu "Số và chữ". SePay
  hiện mẫu khớp là `ELZ[A-Za-z0-9]{8}`. Mã nằm giữa các chữ khác, cách nhau bằng dấu cách, vẫn nhận ra. Cấu hình Live là
  bản riêng, phải đặt lại khi nối ngân hàng thật.
- **Phát lại thủ công:** thân và `id` giữ nguyên; `X-SePay-Timestamp` là giờ phát lại (mới), chữ ký cũng mới. Vậy cửa sổ
  chống phát lại 5 phút không chặn nhầm lần phát lại. Chống trùng theo `id`.
- **Câu trả lời:** CRM hiện trả 200 kèm trang HTML cho đường chưa có; SePay ghi HTTP 200 nhưng đánh dấu "Response không
  đúng quy cách: Body thiếu {"success": true}". Vậy phải trả 200 hoặc 201 với thân JSON `{"success": true}`.
- **Độ trễ:** giao dịch lúc 10:26:41, webhook gửi lúc 10:26:43 (một lần đo, môi trường thử).
- **Test mode:** có, tách khỏi Live; tài khoản ngân hàng giả lập, 500 giao dịch mô phỏng một ngày, 50 webhook, 50 API
  key. Không cần ngân hàng thật.

## Chưa kiểm bằng lần gọi thật

- Công thức chữ ký `HMAC-SHA256(khóa, "<timestamp>.<thân thô>")`, hex: mới theo tài liệu. Nhật ký SePay che chữ ký nên
  chưa đối chiếu được. Kiểm khi CRM có đường nhận webhook: gửi thử từ Test mode, chữ ký phải khớp.
- Tự gửi lại khi lỗi (tùy chọn "Tự động gửi lại khi server trả lỗi" đang tắt trên webhook thử): timestamp có mới không.
- `id` có trùng giữa Test mode và Live không. Chống trùng theo (tài khoản nhà cung cấp, `id`), không theo `id` trần.
- API tra giao dịch (TT-6): chưa gọi. Theo tài liệu: Bearer token, 3 yêu cầu một giây, mã giao dịch của API v2 là UUID,
  khác `id` của webhook, ghép hai bên bằng `referenceCode`, số tiền, thời gian.
- Chuyển thật qua MBBank: ngân hàng đổi nội dung thế nào, QR tự dựng có sinh webhook không, độ trễ thật. Làm khi chủ
  shop nối tài khoản MBBank ở chế độ Live.
- Gói FREE theo tài liệu: 50 giao dịch tiền vào một tháng.
