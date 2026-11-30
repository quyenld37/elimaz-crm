# SPX Express (khóa hãng `spx`)

Task 129 (M3-38): xác thực, địa giới, báo phí, tạo vận đơn, tra theo mã tham chiếu, bảng trạng thái, lớp lỗi. Task 130
(M3-39): hủy, tra hành trình, webhook, nhãn (gói đã chừa chỗ; mọi khả năng đó khai `false` tới khi Task 130 làm).
Task 618 (SPX phần 3): sửa thông tin giao (1.11), giao lại (1.12 operation 2), tùy chọn giao (cho thử, phí khi không
nhận, giá trị khai), danh sách API không dùng. Bảng
kê COD: SPX không có API hay tệp đối soát → bỏ (CS-30/11-1 (d), kế toán dùng `elimaz_v1`). Chủ shop mở lại SPX 30/11
(CS-30/11-1, thay CS-21/11-3). Tên địa giới: xem thêm `dia-gioi.md`.

## Nguồn và ngày đọc

- Tài liệu SPX Open API công khai: `https://spx.vn/en/integration` (nội dung lấy từ API JSON công khai
  `lpop-portal.ssc.shopee.com/lpop_api/integration_doc/detail?doc_id=…`). **Đọc ngày 30/11/2026**; bản chép mỗi API một
  tệp nằm ở thư mục ghi chú của phiên điều phối (`spx-tai-lieu/`). Trang đã đọc: Guide (Introduction, How to call the
  open API, API authentication guide, API address, Get available addresses, Error codes mapping, Order status code,
  Parameter enumeration mapping, Error-prone fields, Suggestions of common errors, API list), API 1.1, 1.2, 1.3, 1.6,
  2.1, 3.1, 3.2, 5.1 (1.4, 1.5, 4.x đọc ở Task 130); Task 618 đọc 1.3 (đủ trường), 1.9, 1.10, 1.11, 1.12, 2.3, Guide
  "Update Order Flowchart" (vẽ cho 1.9), "Order status code", "Error codes mapping" (13401–13407).
- Sự thật gọi thật ở môi trường thử (phiên điều phối, 30/11/2026; task này **không** gọi SPX): chữ ký đúng theo
  vector của tài liệu; 2.1 chạy được và trả thêm trường ngoài tài liệu (`basic_shipping_fee_without_discount`,
  `discount_shipping_fee`, `mutual_check_service_fee`, `try_on_service_fee`, `remote_area_fee: null`, `remark`,
  `exchange_service_fee`); địa chỉ `*_address_version = 2` (tỉnh / phường-xã sau sáp nhập) chạy được, tỉnh cũ (Nam
  Định) và 3 cấp cũ (`version 0`, Quận 1 / Phường Bến Nghé) ra 13051; link tệp địa chỉ của 5.1 ở môi trường thử
  (`uat.spx.vn`) trả 403 từ mọi mạng ngoài.
- Payload mẫu ở `internal/adapters/carrier/spx/testdata/` có `_source`; SĐT, tên, địa chỉ, khóa là dữ liệu giả.

## Môi trường và khóa

| Biến (cấu hình máy chủ, mọi vai trò trừ migrate) | Việc |
|---|---|
| `SPX_BASE_URL` | Host: thử `https://test-stable.spx.vn/`, thật `https://spx.vn/` (Guide "API address"). Phải `https://` |
| `SPX_APP_ID` | app-id của **ứng dụng ELIMAZ** (số nguyên dương, SPX cấp) |
| `SPX_APP_SECRET` | app-secret của ứng dụng (bí mật: không log, `LogValue` chỉ báo có/không) |
| `SPX_ADDRESS_FILE` | Tùy chọn: đường dẫn tệp địa chỉ `.xlsx` trên đĩa máy chủ, thay cho tải qua 5.1 (QĐ-129-2) |

Ba biến đầu đặt đủ cả ba hoặc không đặt biến nào (thiếu một → lỗi khởi động). Đủ ba → `carrier.All` dùng adapter thật
`spx.New(...)` và tiến trình nối lệnh vận chuyển cho SPX cả khi không có hãng giả (QĐ-129-3). Lên live = đổi
`SPX_BASE_URL` sang `https://spx.vn/` và app-id/app-secret live do SPX cấp sau bước Testing → Deploy.

Tầng thứ hai là khóa của **tài khoản shop** ở SPX (tạo bằng 3.1 Create Account, hoặc SPX cấp), nằm trong
`Credentials` của tài khoản hãng (mã hóa ở cột `credential_enc`): khóa `user_id` (số), `user_secret`. Thân mọi API
đơn/phí có hai trường này. Thiếu, hoặc `user_id` không phải số → lỗi lớp `auth` mã `spx_no_credentials`, không gọi mạng.

## Gọi API và chữ ký

- Mọi API: `POST`, `Content-Type: application/json`, UTF-8; header `app-id`, `check-sign`, `timestamp` (giây),
  `random-num` (int64).
- `check-sign = hex(HMAC-SHA256(app-secret, "<app-id>_<timestamp>_<random-num>_<thân>"))` trên **đúng byte thân gửi
  đi**: adapter mã hóa JSON một lần, ký và gửi cùng một mảng byte. Vector kiểm thử của Guide (app-id, secret mẫu,
  timestamp, random-num, thân và chữ ký mong đợi) chép nguyên trong `internal/adapters/carrier/spx/sign_test.go`.
- `random-num` lấy từ `crypto/rand` (số dương). Trả lời: `{"ret_code": 0, "message": "…", "data": …}`; API lô (2.1,
  1.2, 1.3) có `data.orders` và `data.fail_list[{ret_code, message, debug_msg, order_id}]`. Giải mã chịu trường lạ và
  `null` (phản hồi thật có trường ngoài tài liệu). `message`, `debug_msg` của hãng không chép vào lỗi (có thể có dữ liệu
  đơn).
- Hạn giờ: báo phí 10 s, tạo vận đơn 20 s, còn lại 15 s (Global Constraints M3). Thân trả lời đọc tối đa 1 MiB.

## Hàm của `CarrierAdapter` → endpoint

| Hàm | Endpoint | Ghi chú |
|---|---|---|
| `CheckConnection` | 3.2 `/open/api/v1/account/verify` `{user_id, user_secret}` | `match_result = true` → OK; `false` → `Health{OK: false, Detail: "spx_credentials"}` + lỗi `auth` |
| `Quote` | 2.1 `/open/api/v1/order/batch_check_order` (một đơn mỗi lô) | `Total = estimated_shipping_fee`; `Breakdown` các phần phí; `Service = "1"` (standard), dịch vụ khác → từ chối `spx_service` |
| `CreateShipment` | 1.1 `/open/api/v1/order/get_pickup_time` (khi hãng tới lấy) rồi 1.2 `/open/api/v1/order/batch_create_order` | `order_id = ShipmentCode` (mã vận đơn CRM, ≤ 32 ký tự); trả `tracking_no`, phí `estimated_shipping_fee` |
| `LookupByCode` | 1.3 `/open/api/v1/order/batch_search_order` `{order_id_list: [mã]}` | Có → `Found`, mã hãng, `status_code`; `fail_list` 13251 → chắc không có |
| `Locations` | 5.1 `/open/api/address/get_address_download_url` + tải tệp `.xlsx`, hoặc `SPX_ADDRESS_FILE` | Xem mục Địa giới |
| `MapCanonical`, `MapStatus` | bảng ở mục Trạng thái | |
| `Cancel`, `Track`, `GetStatus`, `Labels`, `VerifyWebhook`, `SplitWebhook` | 1.4, 1.3, 1.5, 4.1 | **Task 130**; trong Task 129 trả `ErrNotSupported` |
| `UpdateAddress` | 1.3 `batch_search_order` `{tracking_no_list}` rồi 1.11 `/open/api/v2/order/update_order` | Task 618, mục "Sửa thông tin giao" |
| `Redeliver` | 1.12 `/open/api/v1/order/confirm_order` `{tracking_no, operation: 2}` | Task 618, mục "Giao lại, hoàn" |

Không dùng 1.6 Create Order V2 (bất đồng bộ, phải hỏi lại kết quả bằng 1.7): 1.2 đồng bộ trả mã vận đơn ngay, tài
liệu không buộc dùng V2 (QĐ-129-4).

## Tra theo mã tham chiếu (R1) và gửi lại

- 1.3 nhận `order_id_list` (mã của hệ khách) → `Capabilities.LookupByRef = true`.
- Tài liệu: ngay sau khi tạo (đặc biệt trong 1 s) 1.3 có thể tạm trả 13251 "order id cannot be found". Không nguy
  hiểm: `order_id` ở SPX là duy nhất — gửi lại cùng mã trả 13103 ("The order id has been used already"). Adapter gặp
  13103 khi tạo thì tra 1.3 theo mã: thấy → trả đúng vận đơn đã có (không tạo vận đơn thứ hai); tra không thấy hay lỗi
  → lỗi `unknown_outcome` (`spx_13103_duplicate`), chờ người.

## Địa chỉ và địa giới

- CRM dùng bộ địa giới 2025 (tỉnh + phường/xã). Adapter **luôn** gửi `sender_address_version = 2`,
  `deliver_address_version = 2`: `*_state` = tên tỉnh, `*_city` = tên phường/xã, không gửi `*_district`. SPX nhận
  **tên**, không có mã: `carrier_code` = `carrier_name` = tên SPX (tỉnh: tên tỉnh; phường: tên phường, cha là tên tỉnh).
- Tên lấy qua `acc.Locations` (bảng `carrier_locations` do lệnh đồng bộ địa giới ghi). Thiếu tên → `address_unmapped`
  trước khi gọi mạng; không bao giờ gửi tên đoán.
- `Locations`: đọc tệp địa chỉ chuẩn của SPX (Guide "Get available addresses"): `SPX_ADDRESS_FILE` nếu đặt, không thì
  5.1 lấy link rồi tải. Link chỉ được tải khi là `https` và host là `spx.vn` hay `*.spx.vn` (hoặc cùng host với
  `SPX_BASE_URL`), và không đi theo chuyển hướng (3xx là lỗi tải) — chống SSRF. Tệp tối đa 20 MiB (giải nén tối đa
  50 MiB), 60 000 dòng, 64 cột; đọc bằng bộ đọc `.xlsx` tối thiểu viết bằng thư viện chuẩn trong gói (`xlsxfile.go`:
  chỉ giá trị đã lưu, không chạy công thức, đọc dần từng dòng và dừng khi quá trần, chặn zip bomb) vì luật kiến trúc (j) không cho adapter hãng nhập `platform/xlsx` hay excelize. Trang đầu, dòng 1 là tiêu đề, phải có cột `State` và `Ward`. Tệp có cột `District` có giá trị là địa
  giới **cũ 3 cấp** (mẫu VN của Guide: State / District / Ward) → lỗi `spx_address_file_v0`, không dùng (gửi tên cũ với
  `version 2` ra 13051). Tải lỗi (403 như môi trường thử) → lỗi `spx_address_download`, không ghép đoán. Bảng đọc được
  giữ trong bộ nhớ 1 giờ (đồng bộ gọi tỉnh rồi từng tỉnh: tải một lần).
- Môi trường thử (link 403): chủ shop đặt `SPX_ADDRESS_FILE` trỏ tới tệp `.xlsx` có cột `State`, `Ward` (tệp SPX gửi,
  hoặc chủ shop tự lập từ bộ 2025 khi chấp nhận rủi ro tên lệch — đơn sai tên chỉ bị SPX từ chối 13051, không đi sai
  địa chỉ) rồi bấm "Đồng bộ địa giới" (QĐ-129-2).

## Giới hạn chặn trước khi gọi mạng (VN)

| Giới hạn | Nguồn | Mã lỗi (lớp `rejected`) |
|---|---|---|
| `0 < parcel_weight ≤ 15 kg` | 2.1, Suggestions 10001, 10083 (1.2 ghi 17 kg: lấy số chặt hơn) | `spx_weight_limit` |
| Mỗi cạnh ≤ 60 cm; thể tích D×R×C ≤ 90 000 cm³ | Suggestions 10083–10086 | `spx_size_limit` |
| `cod_amount ≤ 20 000 000` | 1.2, Suggestions 10003 | `spx_cod_limit` |
| `express_insured_value < 20 000 000` | Error-prone fields 3 | `spx_insured_limit` |
| SĐT: bắt đầu 1800/1900 → 8 hoặc 10 số; bắt đầu 0 → 10–11 số; bắt đầu 84 → 11–12 số | 1.2 | `spx_phone_invalid` |
| `order_id` ≤ 32 ký tự | 1.2 | `spx_order_id_too_long` |

Lỗi có câu tiếng Việt trong `Err`, không chứa SĐT hay địa chỉ.

## Tiền, bảo hiểm, tùy chọn

- Tiền gửi đi là số nguyên đồng (`cod_amount`, `express_insured_value`, `collect_fee_amount`). Khối lượng gửi kg dạng
  thập phân viết từ số gam nguyên (700 g → `0.7`, không qua float). Phí hãng trả (số JSON) đổi sang `int64` đồng:
  số nguyên đọc thẳng, số lẻ làm tròn gần nhất.
- Bảo hiểm (CS-30/11-1 (e), chủ shop "để sau"): luôn `high_value_processing_collection = 1` (VN "Required as 1"),
  `express_insured_value` = giá trị khai của kiện (`Parcel.DeclaredValue`; màn gửi hàng điền sẵn tổng tiền đơn).
  Không khai (≤ 0) → từ chối `spx_declared_value_required` trước khi gọi mạng: **không** khai 0 (tài liệu bắt buộc
  khi = 1) và **không** lấy tiền COD (đơn trả trước có COD = 0) (QĐ-618-2, thay QĐ-129-5); ≥ 20 000 000 → chặn.
  **Việc sau:** gửi tự động (`auto_dispatch_run.go`, `ShipInput` không có giá trị khai) chưa truyền giá trị khai →
  SPX từ chối rõ ở đường đó tới khi lõi truyền tổng tiền đơn như màn gửi hàng.
- `payment_role`: người nhận trả cước → 2, còn lại 1. `cod_collection` = 1 khi COD > 0.
- `collect_type`: `Options.Pickup` → 1 (hãng tới lấy; adapter gọi 1.1 ngay trước khi tạo, lấy khung đầu tiên của ngày
  sớm nhất — tài liệu khuyên gọi lại 1.1 trước khi tạo; hết khung → 10080 = chắc chưa tạo, lệnh gửi lại lấy khung mới);
  không → 2 (shop mang ra bưu cục).
- Cho thử hàng (`Capabilities.Inspection`): `try` → `allow_try_on = 1`. `view` (cho xem) → **không hỗ trợ**: từ chối
  `spx_inspection_view` trước khi gọi mạng, không gửi `allow_mutual_check` — tài liệu chỉ ghi "whether the order
  allow mutual check", không nói đó là cho xem hàng (QĐ-618-1, thay QĐ-129-6; câu hỏi cho SPX ở cuối).
- Phí khi khách không nhận (`FeeOnRefuse`): `vas_types = ["1"]` ("use collect fee when buyer reject"),
  `collect_fee_amount`. Tài liệu (1.2, 1.3): "SPX Express does not guarantee to collect 100% of the amount" — tiền
  này không chắc về; không ghi vào sổ như tiền đã thu.
- Giao một phần (`allow_partial_delivery`, chỉ VN): lõi chưa có tùy chọn "cho giao một phần" lúc tạo (`Options`
  không có trường đó; ghi nhận giao một phần của M3 là việc sau khi giao) → luôn gửi 0 (1.2 không gửi, 1.11 gửi lại
  giá trị 1.3). **Việc sau** nếu chủ shop muốn bật.
- `parcel_item_name` (bắt buộc ở 1.2): "Thời trang" (CRM không gửi tên hàng ra hãng); `parcel_item_quantity` = số món;
  ghi chú giao → `deliver_instruction`.

## Capabilities (Task 129, 618)

`Quote`, `Create`, `LookupByRef`, `Locations`, `Inspection` (chỉ `try`), `DeclaredValue`, `FeeOnRefuse` = `true`
(129); `UpdateAddress`, `Redeliver` = `true` (618). `Cancel`, `Track`, `Webhook`, `Labels`, `LabelsBatch` = `false`
tới Task 130 (API có: 1.4, 1.3, 4.1, 1.5 tối đa 30 mã). `Statement`, `CancelIdempotent` = `false`.

## Sửa thông tin giao (1.11 Update Order V2, Task 618)

Lõi: lệnh `command.shipment.update_address` gọi `UpdateAddress(mã SPX, địa chỉ mới)` khi tài khoản api. 1.9 Update
Order đã Deprecated → không dùng.
- Tài liệu 1.11: một đơn mỗi lần; **mọi trường phải gửi, trường thiếu bị ghi đè giá trị 0**; nhãn (AWB) phải in lại
  sau khi sửa; `update_order_result_list` cho biết nhóm nào (`update_info_type` 1 người gửi, 2 giao hàng, 3 kiện, 4
  fulfillment, 5 cách lấy) sửa lỗi.
- Adapter: (1) đổi tỉnh/phường mới sang tên SPX, SĐT mới sang dạng 1.11 — chặn trước mạng nếu thiếu; (2) đọc đủ đơn
  bằng 1.3 `tracking_no_list`; 1.3 thiếu trường bắt buộc (tài liệu: ngay sau khi tạo có thể trả thiếu) →
  `spx_detail_incomplete` chưa gửi, **không bao giờ gửi rỗng làm SPX ghi đè COD, bảo hiểm về 0**; (3) chặn theo cột
  "Update Info Type" và mã trạng thái 1.3; (4) không đổi gì → `UpdateDone`, không gọi 1.11 (flowchart: tối đa 3 lần
  sửa); (5) gửi 1.11 với mọi trường lấy nguyên từ 1.3 (số giữ nguyên dạng JSON), chỉ thay phần giao hàng.
- Chặn trước theo trạng thái (1.11 "Update Info Type"):

| Đổi | Tài liệu 1.11 | Chặn khi trạng thái 1.3 là | Mã lỗi |
|---|---|---|---|
| tỉnh, phường, địa chỉ chi tiết | "Can be updated before Pickup/Dropoff" | 2001, 2006, 3001, 4001, 5002, 5003, 6001–6003, 7001 | `spx_update_after_pickup` (đã giao/hoàn/hủy: `spx_update_closed`) |
| tên người nhận | "before pickup/dropoff or the status is delivery on hold" | như trên trừ 3001 | như trên |
| SĐT người nhận | "before delivery or the status is delivery on hold" | 4001, 5002, 5003, 6001–6003, 7001 | `spx_update_closed` |

  1001, 5001 (chưa lấy được) và mã lạ không chặn: SPX quyết định, kết quả đọc ở `update_order_result_list`. Sau khi
  lấy, chỉ đổi SĐT (địa chỉ giữ đúng giá trị 1.3) thì được gửi. COD (`cod_collection`, `cod_amount`, "before
  delivery or … on hold") lõi chưa có luồng sửa → gửi lại nguyên giá trị.
- Đổi địa chỉ: `deliver_state` = tên tỉnh, `deliver_city` = tên phường (2 cấp), `deliver_district`, mã bưu chính,
  tọa độ = rỗng (giá trị cũ không còn đúng nơi mới). 1.11 **không có** `*_address_version` → không gửi (không bịa
  trường; câu hỏi ở cuối).
- SĐT ở 1.11: "max length: 9 digits, Must be numeric, eg. For VN: 912345678" (khác 1.2: 10–12 số) → `phone9`: 0 + 9
  số bỏ 0, 84 + 9 số bỏ 84, 1800/1900 8 chữ số và 9 chữ số giữ nguyên; số 11 chữ số, 1800/1900 10 chữ số → từ chối
  `spx_phone_invalid`. Áp cho cả `sender_phone` (gửi lại). Ví dụ yêu cầu của chính 1.11 lại ghi `84987654321` → câu
  hỏi ở cuối.
- Trường "không sửa được, phải gửi giá trị cũ" (`service_type`, `payment_role`, `high_value_processing_collection`,
  `collect_type`, `express_insured_value`) và `pickup_time`, `pickup_time_range_id`, `allow_*`, `item_list`: gửi lại
  đúng 1.3. `voucher_code`, `vas_info` không phải trường của 1.11 → không gửi.
- Kết quả: `update_info_type` 2 có `result_code` ≠ 0 → `UpdateRejected` (lõi: yêu cầu đổi địa chỉ bị từ chối);
  không → `UpdateDone`. ret_code 13401 (Update Order Failed), 13402 (không cho sửa), mã khác → từ chối; 1002,
  99001–99003, quá giờ, đứt sau khi gửi → `unknown_outcome` (lệnh in_doubt, nhân viên xác nhận; không tự gửi lại vì
  mỗi lần gửi có thể tính một lượt sửa).
- Lỗi 10205 (đơn 4PL), 10206 (trạng thái không cho sửa) chỉ có trong ảnh flowchart của 1.9, không có trong bảng mã
  → rơi vào "mã khác → từ chối".
- **Việc sau (lõi):** báo "cần in lại nhãn" khi sửa xong (`UpdateResult` chỉ là chuỗi kết quả; lõi chưa xóa
  `label_file_id` / `label_printed_at` khi đổi địa chỉ).
- **Việc sau (màn):** xem trước phí đổi địa chỉ bằng 2.3 Estimate Address Adjustment Fee
  (`/open/api/v1/order/estimate_address_adjustment_fee`, trả `address_adjustment_fee`): lõi và màn "Đổi địa chỉ"
  chưa có chỗ hiện phí → chưa gọi.

## Giao lại, hoàn (1.12 Confirm Order, Task 618)

- `Redeliver` → 1.12 `{user_id, user_secret, tracking_no, operation: 2}` (2 = re-attempt). 1.12 không có trường ghi
  chú → ghi chú của nhật ký gọi lại không gửi. `data.operation_result` 1 → `UpdateDone`, 2 → `UpdateRejected`, khác
  → không rõ. ret_code 13403 (confirm failed), 13404 (không có ticket đang xem xét), 13405, 13406 → từ chối; 13407
  ("inner problem, please try again") → chưa gửi; 1002, 99001–99003, quá giờ → không rõ.
- Tài liệu không nói 1.12 gọi được ở trạng thái nào → adapter không chặn trước theo trạng thái. Lõi chỉ gửi lệnh giao
  lại khi vận đơn `delivery_failed`; SPX không có mã "giao thất bại" (3001 On Hold → `unknown`, 6001 Returning →
  `returning`) nên với bảng trạng thái hiện tại lệnh giao lại của lõi chưa tới được SPX: chờ trả lời của SPX (câu hỏi
  ở cuối), không tự map 3001.
- operation 1 (return, hoàn về): luồng chủ shop chốt 30/11 ("Khách hủy — yêu cầu hoàn" khi 1.4 trả 13002 → 1.12
  operation 1; thành công → vận đơn "chờ hoàn", theo dõi tới 6003, ghi `actual_return_shipping_fee`, kho nhận hàng
  hoàn; thất bại → "Cần xem" kèm mã SPX, không tự thử lại; đơn bán không thành "đã hủy" trước 6003). Lõi chưa có
  hành động này (kết quả gọi lại `customer_cancel` không gọi hãng; `CarrierAdapter` chưa có phương thức yêu cầu hoàn)
  → **việc sau (lõi + màn)**: phương thức adapter, lệnh, trạng thái "chờ hoàn", nút trên màn.

## API không dùng (Task 618)

| API | Vì sao |
|---|---|
| 1.6 Create Order V2, 1.7 Get Order Create Result V2, 1.8 Get AWB V2 | Bất đồng bộ (tạo rồi hỏi lại kết quả theo `batch_no`): trùng chức năng 1.2 tạo đơn và 1.5 lấy nhãn đồng bộ đang dùng (QĐ-129-4) |
| 1.9 Update Order | Deprecated, tài liệu bảo thay bằng 1.11 |
| 1.10 List Voucher | Chủ shop 30/11: để sau |
| 2.3 Estimate Address Adjustment Fee | Chưa có chỗ hiện phí (việc sau, mục trên) |

## Trạng thái (G-Order status code) → Canonical

| Mã | SPX | Canonical |
|---|---|---|
| 1001 | Pending Pickup | `awaiting_pickup` |
| 2001 | In Transit (đã lấy/gửi, đang chuyển) | `in_transit` |
| 2006 | Delivering | `out_for_delivery` |
| 3001 | On Hold | `unknown` (tạm giữ: không rõ thất bại hay chờ) |
| 4001 | Delivered | `delivered` |
| 5001 | Pickup Failed | `unknown` (lấy hàng hỏng một lần, hãng có thể lấy lại) |
| 5002 | Damaged | `damaged` |
| 5003 | Lost | `lost` |
| 6001 | Returning | `returning` |
| 6002 | Return Failed | `unknown` (hoàn thất bại: không phải trạng thái cuối rõ ràng) |
| 6003 | Returned | `returned_to_shop` |
| 7001 | Cancelled | `cancelled` |

Mã lạ → `unknown`. Mã mơ hồ không bị ép sang trạng thái kết thúc (chờ người).

## Mã lỗi → lớp lỗi

| Mã SPX | Lớp |
|---|---|
| HTTP 429 | `rate_limited` (theo `Retry-After`, thiếu → 30 s); tài liệu không nói, theo thông lệ |
| HTTP 503 | `not_sent_retry` |
| HTTP 401, 403 | `auth` |
| HTTP 4xx khác | `rejected`; 5xx khác: tạo → `unknown_outcome`, việc khác → `not_sent_retry` |
| 1001, 1005, 1007 (app-id/app-secret/chữ ký sai), 12051, 12052 (khóa tài khoản sai/khóa) | `auth` |
| 1003, 1004, 1006, 1008 (thiếu header, thân rỗng: lỗi của adapter) | `permanent` |
| 1009 (timestamp quá cũ) | `not_sent_retry` |
| 1002 (yêu cầu trùng) | tạo, 1.11, 1.12 → `unknown_outcome`; việc khác → `not_sent_retry` |
| 99004 (bận), 13407 (1.12: lỗi nội bộ, thử lại) | `not_sent_retry` |
| 99001, 99002, 99003 | tạo, sửa đơn (1.11), giao lại (1.12) → `unknown_outcome`; việc khác → `not_sent_retry` |
| 10080 (hết giờ chốt lấy hàng) trong `fail_list` | `not_sent_retry` (đơn chắc chưa tạo) |
| 13103 khi tạo | tra 1.3 theo mã (mục trên) |
| 11001, 13xxx, 10xxx khác (gồm 13051 địa chỉ sai) | `rejected` |
| Mã lạ ở `fail_list` | `rejected` (đơn đó chắc chưa tạo) |
| Mã lạ ở `ret_code` của lô | `rejected` |
| Thân không đọc được, quá giờ sau khi gửi | tạo, 1.11, 1.12 → `unknown_outcome`; việc khác → `not_sent_retry` |

`CarrierError.Code` = `spx_<mã>` hay `http_<mã>`.

## Webhook

URL do SPX gắn khi cấp app-id; chủ shop nhắn SPX `https://hooks-thu.13-140-64-56.sslip.io/hooks/spx` (CS-30/11-1
(b)). Kiểm và tách webhook: Task 130.

## Giới hạn tần suất

Tài liệu không ghi giới hạn tần suất; lô tối đa 100 đơn (1.2, 1.3, 2.1), nhãn tối đa 30 (1.5).

## Câu hỏi còn mở (hỏi SPX khi lên live)

Task 618:
- `allow_mutual_check` ("mutual check") là gì: người nhận được xem hàng, hay đồng kiểm cùng shipper? Có phí
  `mutual_check_service_fee`. Tới khi trả lời: CRM không gửi, "cho xem hàng" không hỗ trợ với SPX.
- 1.11 không có `sender_address_version` / `deliver_address_version`: sửa đơn tạo bằng địa chỉ 2 cấp (version 2) thì
  gửi `deliver_state` = tỉnh, `deliver_city` = phường, `deliver_district` rỗng có đúng không, hay phải gửi trường
  version như 1.2?
- SĐT ở 1.11: bảng ghi "max length 9 digits" (912345678) nhưng ví dụ yêu cầu ghi `84987654321`; dạng nào đúng? Số
  1800/1900 10 chữ số sửa thế nào?
- 1.11 không có `vas_info`: sửa đơn có làm mất phí thu khi khách không nhận (`collect_fee_amount`) không? `voucher_code`
  có bị xóa không?
- Giới hạn "tối đa 3 lần sửa" và lỗi 10205/10206/13401 trong flowchart của 1.9 có áp cho 1.11 không? "before delivery"
  có gồm 2006 Delivering không? 5001 Pickup Failed có coi là "before Pickup" không?
- 1.12 gọi được ở trạng thái nào (chỉ khi có ticket "reviewing" của 4.5 — mã 13404 gợi ý vậy)? Đơn giao không được
  có vào 3001 On Hold không, và sau bao lâu tự chuyển 6001 nếu shop không xác nhận?
- Sau 1.11 thành công, nhãn cũ (1.5) còn dùng được không, hay phải lấy nhãn mới ngay?

Task 129:

- Tệp địa chỉ của live (5.1) đã theo địa giới 2 cấp chưa (tiêu đề cột là gì)?
- Đơn vị của `edt_min`/`edt_max` (2.1) — chưa rõ nên `ExpectedDays = 0`.
- Mã lỗi giới hạn tần suất (nếu có).
