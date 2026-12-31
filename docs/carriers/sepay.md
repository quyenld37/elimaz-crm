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
- API tra giao dịch (TT-6): xem mục "API v2" dưới. Mới gọi thật khi **không có khóa**; thân thành công chưa đối chiếu.
- Chuyển thật qua MBBank: ngân hàng đổi nội dung thế nào, QR tự dựng có sinh webhook không, độ trễ thật. Làm khi chủ
  shop nối tài khoản MBBank ở chế độ Live.
- Gói FREE theo tài liệu: 50 giao dịch tiền vào một tháng.

## API v2 (TT-6): đã gọi thật gì, giả định gì

**Đã thấy bằng lần gọi thật (31/12/2026, không kèm khóa):**

- `GET https://userapi.sepay.vn/v2/bank-accounts`, `GET https://userapi-sandbox.sepay.vn/v2/bank-accounts`,
  `GET …/v2/transactions`: HTTP 401, `content-type: application/json`, thân
  `{"status":"error","message":"Missing Authorization header","error_code":"unauthorized"}`
  (`internal/adapters/sepay/testdata/api_unauthorized_real.json`).
- Header giới hạn tần suất có ngay ở câu 401: `x-ratelimit-limit: 3`, `x-ratelimit-remaining`, `x-ratelimit-reset` (giây).
- Khóa API tạo ở Test mode chỉ dùng được với `userapi-sandbox.sepay.vn`; khóa Live chỉ với `userapi.sepay.vn`. Vì vậy gốc
  API là biến `SEPAY_API_BASE_URL` (mặc định Live); máy chủ thử đặt `https://userapi-sandbox.sepay.vn/v2`.

**CHƯA ĐỐI CHIẾU THÂN THẬT.** Chưa có khóa nên chưa gọi thành công lần nào. Mọi điều dưới đây theo tài liệu công khai
(đọc 31/12/2026), gom ở **một tệp** `internal/adapters/sepay/api_shape.go`; có thân thật thì lưu vào `testdata/`, sửa tệp
đó, sửa mục này. Tệp mẫu `testdata/api_transactions_theo_tai_lieu.json` là thân **tự dựng theo tài liệu**, không phải thân thật.

| Giả định | Dùng ở đâu | Sai thì sao |
|---|---|---|
| `Authorization: Bearer <khóa>` | mọi lời gọi | 401: kiểm kết nối báo `sepay_credentials` |
| `GET /transactions` nhận `transaction_date_from`, `transaction_date_to` dạng `YYYY-MM-DD HH:MM:SS` **giờ Việt Nam**, tính cả hai đầu | khoảng hỏi | hỏi lệch 7 giờ: sót hoặc thừa giao dịch. CRM hỏi rộng thêm 5 phút mỗi đầu, không đủ bù 7 giờ |
| `transfer_type=in` lọc tiền vào; dòng có `transfer_type`, `amount_in` | chỉ lấy tiền vào | tham số bị bỏ qua thì vẫn lọc lại theo từng dòng |
| `timestamp_format=iso8601` làm `transaction_date` kèm múi giờ (`2026-03-18T09:00:00+07:00`) | giờ giao dịch | không kèm múi giờ thì đọc là giờ Việt Nam |
| Trường của một giao dịch: `id` (UUID), `transaction_date`, `account_number`, `amount_in`, `transaction_content`, `reference_number`, `code` | `cash.Incoming` | thiếu `id`, giờ hay số tiền vào: dòng bị bỏ, log cảnh báo "sepay: bỏ giao dịch không đọc được" kèm số dòng. **Không đọc được dòng nào** thì cả lần hỏi là lỗi `bad_shape` (`last_error = poll_bank_failed`), đơn quá hạn chưa bị hủy ngay |
| `reference_number` của API bằng `referenceCode` của webhook cho cùng khoản tiền | ghép hai mã của một khoản tiền | không bằng (đã bỏ dấu cách hai đầu, không phân biệt hoa thường): vẫn ghép khi giờ và nội dung trùng khít. Lệch cả giờ: một khoản tiền thành **hai dòng**, dòng sau vào Cần xử lý với lý do `possible_duplicate` và **không ghi tiền vào đơn**, nên không ghi tiền hai lần. Dòng bị giữ chỉ được ghi tiền khi đường kia báo đúng nó với một mã riêng (bằng chứng là hai khoản tiền) |
| `transaction_content` của API bằng `content` của webhook | ghép khi thiếu mã tham chiếu; tách mã chuyển khoản | như trên |
| Số tiền là số nguyên (đọc được cả chuỗi `"45000.00"`) | số tiền | phần lẻ khác 0: dòng bị bỏ như dòng không đọc được |
| Không lọc được theo số tài khoản (chỉ có `bank_account_id` là UUID của SePay): CRM lấy mọi tài khoản của công ty rồi lọc theo `account_number` từng dòng | giao dịch của đúng tài khoản | dòng không có `account_number` vẫn được nhận (thà dư việc Cần xử lý) |
| Phân trang: `page`, `per_page` (tối đa 100), `meta.pagination.has_more` hoặc `last_page` | đọc hết các trang | thiếu cả hai: trang đủ 100 dòng thì đọc tiếp; trần 100 trang |
| `GET /bank-accounts` trả `data[].account_number` | kiểm kết nối: thấy tài khoản | tên trường khác: báo `sepay_account_missing` dù khóa đúng |
| `GET /bank-accounts` trả `data[].active` là `1` hoặc `0`: kết nối ngân hàng (API/SMS) của tài khoản đang bật hay tắt. **Chưa kiểm với API thật** (tên trường, kiểu giá trị, và `active = 0` có đúng nghĩa là tiền không về không) | tự kiểm kết nối: `sepay_bank_inactive` khi mọi dòng mang số tài khoản của shop đều ghi rõ tắt (`0`, `"0"`, `false`) | thiếu trường, `null`, giá trị lạ: coi như đang bật, không báo động. Tên trường khác: không bao giờ báo `sepay_bank_inactive` (mất một tín hiệu, không sai tiền). Theo tài liệu, tài khoản **chỉ dùng QR NAPAS luôn `active = 0`**: nếu shop dùng loại đó thì băng báo sai, phải sửa `api_shape.go` |
| 429 kèm `Retry-After` hoặc `x-sepay-userapi-retry-after` (giây) | chờ rồi hỏi lại, tối đa 2 lần, mỗi lần tối đa 5 giây | không có header: chờ 1 giây |

**Tự kiểm kết nối (31/12/2026).** Lịch `cash.check_providers` gọi `GET /bank-accounts` 2 phút một lần cho mỗi shop (một lời
gọi một kỳ khi tài khoản nằm ở trang đầu; giới hạn của SePay là 3 yêu cầu một giây mỗi IP). Mất kết nối, cảnh báo và tự tải bù:
`docs/RUNBOOK.md` mục "SePay ngừng trả lời". Tự tải bù dùng `GET /transactions` như nút Tải giao dịch, từng đoạn một ngày.

**Việc phải làm khi có khóa Test mode:** lưu thân thật của `GET /bank-accounts` vào `testdata/` và đối chiếu trường `active`
(tắt kết nối một tài khoản thử trong Test mode nếu làm được, xem `last_check_result` có thành `sepay_bank_inactive`); bấm Kiểm tra kết nối; chuyển thử một khoản, chờ webhook, rồi bấm Kiểm tra lại
trên đơn và xem `cash.bank_transactions` còn **một** dòng có `twin_txn_id`. Hai dòng (dòng sau `possible_duplicate`, không có phiếu
thu) là giả định về `reference_number` hay giờ sai: tiền không bị ghi hai lần, nhưng sửa `api_shape.go` trước khi dùng thật. Xem
log worker có dòng "sepay: bỏ giao dịch không đọc được" không.
