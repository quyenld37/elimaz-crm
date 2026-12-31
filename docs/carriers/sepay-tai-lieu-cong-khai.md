# SePay: ghi chú kỹ thuật (đọc tài liệu công khai ngày 31/12/2026)

Phương pháp và độ tin cậy:
- Chỉ đọc tài liệu công khai bằng WebFetch. Không đăng nhập, không gọi API.
- WebFetch trả bản tóm lược do một model nhỏ viết, không phải nguyên văn trang. Câu trong ngoặc kép là câu công cụ trích lại. Trước khi khóa thiết kế, nên mở lại trang gốc cho các điểm quan trọng và gọi thử API thật (sandbox).
- "Tài liệu không ghi" nghĩa là không thấy trong các trang đã đọc.

Viết tắt: DEV = https://developer.sepay.vn/vi ; DOCS = https://docs.sepay.vn

## 1. Xác thực webhook

Nguồn: DEV/sepay-webhooks/xac-thuc ; DEV/sepay-webhooks/bao-mat ; DEV/sepay-webhooks/lap-trinh-webhooks/lap-trinh-webhook-nodejs ; DOCS/tich-hop-webhooks.html

Có 4 kiểu: Không xác thực (chỉ để thử), API Key, HMAC-SHA256 (khuyến nghị), OAuth 2.0.

**HMAC-SHA256**
- Header `X-SePay-Signature: sha256={hex}`
- Header `X-SePay-Timestamp`: Unix time, đơn vị giây.
- Chuỗi ký: `{timestamp}.{raw_body}`. Mã hóa hex, có tiền tố `sha256=`.
- Ký trên byte thô của body. Không parse rồi serialize lại.
- Với form-urlencoded hoặc multipart, SePay ký chuỗi đã form-encode (kiểu `http_build_query`). Cách lấy "body thô" với multipart: tài liệu không ghi rõ. Nên dùng JSON.
- Chống phát lại: bên nhận tự làm, từ chối khi timestamp lệch quá 300 giây. Cần NTP. Tài liệu không ghi có nonce.
- Retry hoặc "Phát lại" có ký lại với timestamp mới hay giữ timestamp cũ: **tài liệu không ghi** (DEV/sepay-webhooks/giam-sat cũng không ghi). Riêng `sepay webhook listen` (sandbox, retry do CLI làm) giữ nguyên byte, chữ ký và timestamp (DEV/agents/cli/webhook-listen).
- Khóa: tự nhập hoặc bấm nút sinh trong wizard tạo webhook. Lưu xong chỉ còn thấy 4 ký tự cuối. Mất hoặc lộ thì tạo Secret Key mới.
- Đổi khóa: tài liệu không ghi có thời gian chạy song song khóa cũ và mới, cũng không ghi các bước chi tiết.
- Sao chép webhook không chép Secret (DEV/sepay-webhooks/tao-webhook).

**API Key**
- Header: `Authorization: Apikey <API_KEY>` (chữ `Apikey`, một dấu cách, rồi khóa). Khóa do mình nhập khi tạo webhook.
- Chỉ xác thực người gửi, không bảo vệ toàn vẹn body.

**OAuth 2.0**: SePay gọi token endpoint của mình rồi gửi `Authorization: Bearer`. Timeout 8 giây và bắt buộc trả 201 (DOCS/tich-hop-webhooks.html).

**IP gửi webhook** (DOCS/tich-hop-webhooks.html)
- IPv4: 172.236.138.20, 172.233.83.68, 171.244.35.2, 151.158.108.68, 151.158.109.79, 103.255.238.139, 45.57.137.67
- IPv6: 2400:8905::2000:8cff:fe98:45cd, 2600:3c15::2000:8aff:fedd:874b
- Danh sách có thể đổi; trang chính thức: DEV/dia-chi-ip

HTTPS được khuyến nghị; HTTP vẫn được nhận. URL nội bộ hoặc IP dành riêng bị từ chối (DEV/sepay-webhooks/bao-mat).

## 2. Payload webhook

Nguồn: DEV/sepay-webhooks/tich-hop-webhook. Mặc định `application/json`; chọn được multipart hoặc x-www-form-urlencoded.

| Trường | Kiểu | Null / rỗng | Ghi chú |
|---|---|---|---|
| `id` | integer | không null | ID giao dịch SePay, giữ nguyên khi retry và phát lại. Dùng chống trùng |
| `gateway` | string | không null | Tên ngân hàng |
| `transactionDate` | string | không null | `YYYY-MM-DD HH:mm:ss`, giờ Việt Nam (UTC+7), không kèm offset |
| `accountNumber` | string | không null | Số tài khoản ngân hàng |
| `subAccount` | string | có thể `""` | VA khớp được. VA chính thức: số VA khách chuyển vào. TKP: định danh trong nội dung |
| `code` | string | có thể `null` | Mã thanh toán tách từ nội dung theo cấu hình. Không liên quan VA |
| `content` | string | không null | Nội dung chuyển khoản gốc từ ngân hàng, SePay không xử lý |
| `transferType` | string | không null | `in` tiền vào, `out` tiền ra |
| `description` | string | có thể rỗng | Mô tả đầy đủ từ ngân hàng; rỗng nếu ngân hàng không hỗ trợ |
| `transferAmount` | integer | không null | VND, luôn dương |
| `accumulated` | integer | có thể `0` | Số dư sau giao dịch; `0` nếu ngân hàng không báo |
| `referenceCode` | string | có thể rỗng | Mã tham chiếu của ngân hàng |

Ví dụ trong tài liệu:
```json
{"id":92704,"gateway":"Vietcombank","transactionDate":"2024-07-02 11:08:33","accountNumber":"1017588888","subAccount":"","code":"SEVN63DC8E5C","content":"SEVN63DC8E5C chuyen tien","transferType":"in","description":"NGUYEN VAN A chuyen tien","transferAmount":5000000,"accumulated":105000000,"referenceCode":"FT24012345678"}
```

- `id` có duy nhất **toàn hệ thống** (mọi công ty, cả sandbox lẫn live) hay không: **tài liệu không ghi**. Chỉ ghi là khóa chống trùng.
- `id` webhook là số nguyên; API v2 dùng UUID. **Hai mã không dùng lẫn được** (DEV/agents/cli/webhook-listen; DEV/sepay-api/v2/nang-cap-tu-v1). Cách ánh xạ: tài liệu không ghi. CLI khuyên tra bằng `referenceCode`.
- `referenceCode` có duy nhất hay không: tài liệu không ghi.
- Thứ tự gửi không được bảo đảm (DEV/sepay-webhooks/xu-ly-loi).

### Mã thanh toán (`code`)

Nguồn: DEV/sepay-webhooks/cau-hinh-ma-thanh-toan ; DEV/agents/cli/ma-thanh-toan ; DOCS/cau-hinh-chung.md

- Cấu hình: my.sepay.vn → Cấu hình Công ty → Cấu hình chung → "Nhận diện mã thanh toán" (mặc định Bật) và "Cấu trúc mã thanh toán".
- Tiền tố 2 đến 5 chữ cái, lưu chữ hoa. Hậu tố 1 đến 30; mặc định tối thiểu 6, tối đa 8. Kiểu "Số nguyên" (0-9) hoặc "Số và chữ".
- Nhiều cấu trúc: xét theo thứ tự, chỉ cấu trúc đang hoạt động, khớp đầu tiên thì dừng. Không phân biệt hoa thường; ví dụ trong tài liệu `dh999999` trả `DH999999`.
- **Cho CRM (`ELZ` + 7 chữ số):** tiền tố `ELZ`, hậu tố min 7, max 7, kiểu "Số nguyên". Nếu "7 ký tự" có cả chữ thì chọn "Số và chữ".
- Mã dính liền chữ hoặc số khác, bị ngân hàng chèn dấu cách hay gạch, có khớp không: **tài liệu không ghi**. Cần thử.
- Ngân hàng có thể cắt nội dung làm mất mã.
- Không cấu hình hoặc tắt nhận diện: `code` rỗng/`null`; `content` vẫn là nội dung gốc từ ngân hàng. CRM có thể tự tách mã từ `content`. Lưu ý: "gốc" là thứ ngân hàng gửi cho SePay, ngân hàng có thể đã thêm tiền tố hay hậu tố.
- Sandbox và Live có cấu hình mã riêng, phải cấu hình cả hai.
- Không nhất quán: trang cấu hình nói `code` "empty", trang payload nói `null`. Bên nhận nên coi `null` và `""` như nhau.

### Bộ lọc webhook (DEV/sepay-webhooks/tao-webhook)
- Loại sự kiện: tiền vào, tiền ra, cả hai. Tiền ra chỉ với Sacombank, TPBank, VietinBank và VA kiểu TKP (theo trang này).
- "Chỉ gửi khi có mã thanh toán" và lọc theo tiền tố (phân biệt hoa thường). Bật lên thì khách gõ sai mã sẽ không có webhook, nên CRM nên để tắt.
- Chọn "tất cả tài khoản" thì tài khoản mới tự vào; chọn từng tài khoản thì không.
- Có chế độ VA: tất cả / chỉ VA đã chọn / không nhận VA (DEV/sepay-webhooks/tai-khoan-ngan-hang).

## 3. Phản hồi, timeout, retry, gửi thử

Nguồn: DEV/sepay-webhooks/tich-hop-webhook ; DEV/sepay-webhooks/xu-ly-loi ; DEV/sepay-webhooks/giam-sat ; DOCS/tich-hop-webhooks.html

- Thành công cần đủ: HTTP 200 hoặc 201, body JSON `{"success": true}`, trong 30 giây (OAuth 2.0: 201, 8 giây). 202, redirect, body khác đều là thất bại.
- Lỗi kết nối hoặc timeout: luôn retry. HTTP ngoài 2xx: **chỉ retry khi bật "Tự động gửi lại khi server trả lỗi"**.
- Trả 200 mà thiếu `{"success": true}`: ghi là thất bại và **không** retry (DOCS).
- Lịch: 1, 1, 2, 3, 5, 8, 13 phút; tổng 8 lần gửi trong khoảng 33 phút. Cron retry bỏ qua webhook cũ hơn 5 giờ.
- Phát lại thủ công: từng log hoặc tối đa 20 log một lần, 10 lượt/phút/công ty.
- Gửi thử: menu ⋯ của webhook, gửi payload mẫu (`id` giả, ví dụ 0).
- Trùng có thể do retry, phát lại, hoặc nhiều webhook cùng trỏ một URL.
- Cảnh báo lỗi qua Telegram, Slack, Discord; ngưỡng 1 đến 20 lần (mặc định 3), nghỉ 60 phút.
- Số webhook mỗi công ty: không giới hạn cứng, khuyến nghị dưới 20.

## 4. QR tĩnh NAPAS, VA của terminal, ngân hàng

Nguồn: DOCS/tich-hop-webhooks.html ; DOCS/qr-tinh-napas.md ; DEV/sepay-webhooks/tai-khoan-ngan-hang

Câu gốc: "WebHooks chưa hỗ trợ tài khoản chỉ dùng QR tĩnh NAPAS và VA của các terminal."

Nghĩa theo tài liệu:
- "QR tĩnh NAPAS" là sản phẩm QR cửa hàng đăng ký qua NAPAS (cho hộ kinh doanh hoặc doanh nghiệp). Mỗi quầy (terminal) là một VA. NAPAS không gửi nội dung, số dư, tiền ra. **Không phải ảnh VietQR tự dựng.**
- Giao dịch qua QR này **không bao giờ** gửi webhook, kể cả chọn "Tất cả tài khoản".
- Tài khoản chỉ dùng QR NAPAS (không nối API/SMS) không chọn được trong webhook. VA của terminal cũng không chọn được.
- Tài khoản nối API hoặc SMS mà cũng dùng QR NAPAS: giao dịch ngân hàng vẫn có webhook, giao dịch QR NAPAS bị bỏ qua. Mỗi khoản QR chỉ ghi một lần.

Suy luận cần kiểm: nếu một tài khoản vừa nối API vừa đăng ký QR NAPAS, mà khách quét mã VietQR thường (chuyển khoản Napas 247) thì đó là giao dịch ngân hàng, không phải "QR tĩnh NAPAS". Tài liệu không nói thẳng câu này.

**Được nhận webhook:** tài khoản đã liên kết (API hoặc SMS), đang hoạt động, và ngân hàng hỗ trợ loại giao dịch đó.

### Phạm vi nhận theo kiểu kết nối (rủi ro lớn)
- Chỉ nối API (không SMS) tại **BIDV cá nhân/hộ KD, KienLongBank, MSB, OCB, Vietcombank**: **chỉ nhận qua VA**. Tiền vào số tài khoản chính không được ghi nhận. (DEV/sepay-webhooks/tai-khoan-ngan-hang; DOCS/ket-noi-bidv.md dặn không chuyển vào số chính.)
- VietinBank doanh nghiệp dùng MAP: chỉ nhận qua VA.
- VPBank cá nhân/hộ KD: qua VA, có thể đồng bộ thêm tài khoản chính (chỉ tiền vào); tính năng đồng bộ này sắp ngừng nhận liên kết mới.
- Nhận được trên tài khoản chính: ACB, MBBank, TPBank, Shinhan (doanh nghiệp), VietinBank cá nhân/hộ KD, VietinBank doanh nghiệp không dùng MAP, VPBank doanh nghiệp (không có VA chính thức). Có kết nối SMS thì nhận cả tài khoản chính lẫn VA.

### Ngân hàng hỗ trợ kết nối API
Nguồn: DOCS/them-tai-khoan-ngan-hang.md ; DOCS/so-sanh-ngan-hang.md

| Loại | Dùng ngay (online) | Phải ký hợp đồng (1-2 tuần) |
|---|---|---|
| Cá nhân | VietinBank, Sacombank, TPBank, VPBank, ACB, BIDV, MBBank, OCB, KienLongBank, MSB | (không có) |
| Hộ kinh doanh | VietinBank, Sacombank, TPBank, VPBank, ACB, BIDV, MBBank, KienLongBank, MSB | Vietcombank, OCB |
| Doanh nghiệp | TPBank, VPBank, ACB, MBBank, KienLongBank | VietinBank, Vietcombank, BIDV, OCB, ShinhanBank, MSB |

- Vietcombank cá nhân không có trong danh sách API.
- Ngoài API còn cách SMS biến động số dư; danh sách ngân hàng hỗ trợ SMS: tài liệu không ghi. SMS cần gói có hỗ trợ.
- Có ghi nhận tiền ra: xem cột "Money out" ở trang so sánh. Ví dụ BIDV cá nhân/hộ KD, VPBank cá nhân/hộ KD, OCB, MSB, KienLongBank, Vietcombank không có.
- Trang VietinBank cá nhân ghi tài khoản định danh (ví dụ số điện thoại) không được hỗ trợ (DOCS/ket-noi-vietinbank.md).
- TPBank: người dùng không tự hủy liên kết được, phải gọi ngân hàng (DOCS/ket-noi-tpbank.md).

## 5. API Giao dịch và API tài khoản ngân hàng

Nguồn: DEV/sepay-api/v2/gioi-thieu ; .../v2/xac-thuc ; .../v2/giao-dich/danh-sach ; .../v2/giao-dich/chi-tiet ; .../v2/tai-khoan-ngan-hang/danh-sach ; DOCS/gioi-thieu-api.md ; DOCS/tao-api-token.md ; DOCS/api-giao-dich.md ; DOCS/api-tai-khoan-ngan-hang.md

**Chung (v2, nên dùng)**
- Gốc: `https://userapi.sepay.vn/v2`; sandbox `https://userapi-sandbox.sepay.vn/v2`. (Trang tổng quan và trang xác thực còn nhắc `https://my.sepay.vn`, đó là gốc của v1.)
- Xác thực: `Authorization: Bearer <API_TOKEN>`.
- Tạo token: Cấu hình Công ty → API Access (my.sepay.vn/companyapi) → "+ Thêm API", đặt tên, trạng thái, giới hạn IP. Tối đa 50 IP/CIDR mỗi token.
- **Token không phân quyền**: một token đủ mọi quyền của API v1 và v2, gồm cả tạo/hủy đơn và VA. Token tạo trong Test mode chỉ dùng cho sandbox v2.
- Giới hạn: v2 là 3 request/giây (trang xác thực ghi theo IP, kiểm trước xác thực). Trả 429. Header chờ: tài liệu ghi lẫn `Retry-After` và `x-sepay-userapi-retry-after` (bên nhận nên đọc cả hai).
- Lỗi: 401 `unauthorized`, 403 `ip_not_allowed`, 404, 422, 429 `rate_limited`.

**Liệt kê giao dịch** `GET /v2/transactions`
- Tham số: `q` (tìm trong reference_number, transaction_content, code), `bank_account_id` (UUID), `va_id`, `bank_brand_name`, `transaction_date_from`, `transaction_date_to` (`YYYY-MM-DD HH:mm:ss`, gồm cả hai đầu), `amount_in_min/max`, `amount_out_min/max`, `reference_number` (khớp chính xác), `transaction_content`, `transfer_type` (`in|out`), `webhook_success` (`0|1`), `since_id` (UUID; ID không tồn tại thì trả rỗng), `transaction_date_sort` (mặc định `desc`), `amount_in_sort`, `amount_out_sort`, `page`, `per_page` (mặc định 20, tối đa 100), `fields`, `timestamp_format=iso8601`.
- **Không có lọc theo số tài khoản** ở v2; lọc bằng `bank_account_id`.
- Phản hồi: `{"status":"success","data":[...],"meta":{"pagination":{"total","per_page","current_page","last_page","has_more"}}}`
- Phần tử: `id` (UUID), `transaction_date`, `account_number`, `va`, `transfer_type`, `amount_in` (int), `amount_out` (int), `accumulated` (int), `transaction_content`, `reference_number`, `code` (string|null), `bank_brand_name`, `bank_account_id` (UUID), `va_id` (UUID|null), `webhook_success` (0, 1, null).
- Tên trường khác webhook (`va` thay `subAccount`, tách `amount_in/amount_out`).

**Chi tiết** `GET /v2/transactions/{transaction_id}` (UUID); trả `{"status","data":{...}}`; 404 nếu không có hoặc không thuộc công ty. Giao dịch QR NAPAS: `va` là mã terminal, `accumulated` luôn 0.

**Tài khoản ngân hàng (kiểm tra kết nối)** `GET /v2/bank-accounts`
- Tham số: `bank_short_name`, `last_transaction_from/to`, `accumulated_min/max`, `q`, `active` (`1|0`), `created_at_sort`, `last_transaction_sort`, `accumulated_sort`, `page`, `per_page` (mặc định 20, tối đa 100).
- Trường: `id`, `account_holder_name`, `account_number`, `accumulated`, `last_transaction`, `label`, `account_type`, `active`, `created_at`, `bank_short_name`, `bank_full_name`, `bank_bin`, `bank_code`, `connection_type` (ví dụ `api`), `official_va_supported`, `va_only`.
- `va_only=true`: chỉ nhận qua VA. `active` = kết nối API/SMS đang bật; tài khoản chỉ dùng QR NAPAS luôn `active=0`.

**Đối soát** (DEV/sepay-webhooks/doi-soat-giao-dich): gọi định kỳ (ví dụ mỗi giờ), khớp theo `id` (UUID) hoặc `reference_number`. Vì `id` webhook là số nguyên còn v2 là UUID, khớp chéo phải dựa vào `referenceCode` + số tiền + tài khoản + thời gian.

**v1** (vẫn chạy, chưa công bố ngày ngừng; DEV/sepay-api/v2/nang-cap-tu-v1)
- `https://my.sepay.vn/userapi/transactions/{list|details/{id}|count}`, `.../userapi/bankaccounts/{list|details/{id}|count}`.
- `/transactions/list`: `account_number`, `transaction_date_min/max`, `since_id` (>=), `limit` (mặc định và tối đa 5000), `reference_number`, `amount_in`, `amount_out`.
- ID số tự tăng; số tiền là chuỗi thập phân; lỗi xác thực có thể trả HTTP 200.
- Giới hạn: DOCS/gioi-thieu-api.md ghi 2 lần/giây/IP; trang nâng cấp ghi 3. Mâu thuẫn.
- `id` v1 có trùng `id` webhook không: **tài liệu không ghi**.

## 6. Sandbox và SePay CLI

Nguồn: DOCS/test-mode.md ; DOCS/gia-lap-giao-dich.md ; DEV/sepay-api/v2/sandbox ; DEV/sepay-webhooks/test-mode/bat-dau-nhanh ; .../so-sanh-voi-live ; DEV/tien-ich-khac/test-mode/han-muc ; .../mo-phong-giao-dich ; DEV/agents/cli/{cai-dat,sandbox,webhook-listen,xac-thuc}

- Có Test mode: bật công tắc ở sidebar my.sepay.vn (cần công ty được bật Test mode và vai trò Admin, SuperAdmin hoặc Developer). Vẫn phải có tài khoản SePay. **Không cần tài khoản ngân hàng thật**: tạo tài khoản test.
- API sandbox: `https://userapi-sandbox.sepay.vn/v2`, token riêng.
- Giả lập: Giao dịch / "Mô phỏng giao dịch" trên dashboard, hoặc CLI `sepay sandbox simulate payment_in --bank-account <xid> --amount 100000`. Số tiền 1.000 đến 499.000.000; nội dung tối đa 200 ký tự. Với OCB, KienLongBank, MSB, BIDV cá nhân/hộ KD bắt buộc chọn VA. `referenceCode` giả bắt đầu `SB`.
- Muốn thử nhận diện mã: dùng `--override content="ELZ1234567 ..."`; `--code` điền thẳng vào `code`, không chạy qua cấu trúc mã.
- Webhook sandbox cần URL công khai (không nhận localhost, IP nội bộ); bỏ kiểm SSL, nhận cả HTTP.
- Nhận về máy: `sepay webhook listen --forward localhost:3000/webhooks/sepay`, không cần tunnel; body và header như production (kiểm được chữ ký). Chỉ chạy với sandbox. Có thể mất sự kiện khi mạng kém.
- `sepay webhook test`: tạo giao dịch, gửi tới handler, exit code theo phản hồi.
- `sepay sandbox init [--with-webhook-listen]`, `seed`, `reset` (xóa hết dữ liệu sandbox, không hoàn tác).
- Cài: `brew install sepayvn/sepay-cli/sepay`, `npm install -g sepay-cli`, `go install github.com/sepayvn/sepay-cli/cmd/sepay@latest`, hoặc script `get.sepay.vn`. Mã nguồn github.com/sepayvn/sepay-cli. Đăng nhập: `sepay login` (device code).
- Hạn mức sandbox: 500 giao dịch/ngày, 50 tài khoản, 100 VA/tài khoản, 50 webhook, 50 token.
- Sandbox không có cảnh báo; một số tính năng nâng cao không hỗ trợ (không liệt kê).

## 7. Gói dịch vụ

Nguồn: https://sepay.vn/bang-gia.html ; DOCS/goi-dich-vu.md

| Gói | Giá | Giao dịch/tháng | Ghi chú |
|---|---|---|---|
| FREE | 0đ | 50 | Có webhook và API; 12 ngân hàng (VCB, VPBank, ACB, Sacombank, VietinBank, MBBank, BIDV, MSB, TPBank, KienLongBank, Shinhan, OCB) |
| STARTUP | từ 120.000đ | chọn mức 180 đến 986.000 | Có webhook và API. Giá từng mức: trang không hiện |
| SHOP (theo điểm bán) | 99.000đ/cửa hàng/tháng (70.000đ nếu trả năm) | không giới hạn | **Không hỗ trợ API** |
| eShop | 50.000đ; 99.000đ và 199.000đ "dự kiến ra mắt" | tài liệu không ghi | Phần mềm bán hàng |

- Trang giá đếm giao dịch là giao dịch **tiền vào** trong tháng.
- Vượt hạn mức: tính thêm theo đơn giá một giao dịch (đơn giá không công bố). Tắt "Cho phép vượt gói" để chặn; khi chặn thì giao dịch vượt xử lý ra sao: **tài liệu không ghi**.
- Dữ liệu giao dịch giữ tối đa 6 tháng.
- Số tài khoản ngân hàng không giới hạn. Số webhook theo gói: tài liệu không ghi. Kết nối SMS/API và ngân hàng hỗ trợ có thể khác nhau giữa các gói.

## 8. Ảnh QR và nội dung chuyển khoản

Nguồn: DEV/tien-ich-khac/tao-qr-code ; DOCS/tao-qr-code-vietqr-dong.md ; DEV/sepay-webhooks/tao-qr-va-form-thanh-toan ; DOCS/ket-noi-vietinbank.md

- Dịch vụ ảnh của SePay: `https://vietqr.app/img?acc=...&bank=...&amount=...&des=...` (trình tạo: https://qr.sepay.vn). Không bắt buộc dùng; CRM tự dựng VietQR thì chỉ cần đúng số tài khoản và nội dung.
- `des` qua vietqr.app: tối đa 94 ký tự, tự bỏ dấu và ký tự đặc biệt. Giới hạn của chính ngân hàng: tài liệu không ghi.
- **Yêu cầu theo ngân hàng/kiểu VA:**
  - VietinBank cá nhân/hộ KD: nội dung **phải chứa `SEVQR`**, thiếu thì SePay có thể không nhận được biến động. Ví dụ `SEVQR ELZ1234567`.
  - VA kiểu TKP: nội dung chứa `TKP<mã VA>`, `acc` là số tài khoản gốc.
  - VA chính thức: `acc` là **số VA**, nội dung tùy ý.
  - Bắt buộc VA: OCB, KienLongBank, MSB (mọi loại); BIDV cá nhân/hộ KD. (Trang webhook còn liệt kê Vietcombank chỉ nhận qua VA.)
  - Còn lại: số tài khoản, nội dung tùy ý.
- Để SePay điền `code`, nội dung phải chứa mã đúng cấu trúc đã cấu hình. Tài liệu khuyến nghị mã khó đoán.
- Ví dụ xử lý của SePay chỉ đánh dấu đã trả khi `transferType=in`, khớp mã, đơn đang chờ và số tiền nhận >= số phải trả.

## Việc nên kiểm thật trước khi khóa thiết kế
1. Retry/phát lại: `X-SePay-Timestamp` có được ký lại không.
2. `code` khi mã dính chữ khác hoặc ngân hàng chèn thêm ký tự.
3. `id` webhook so với `id` v1; cách khớp với UUID v2.
4. `va_only` và `connection_type` của đúng tài khoản shop sẽ dùng.
