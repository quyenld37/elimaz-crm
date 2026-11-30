# SPX Express (khóa hãng `spx`)

Task 129 (M3-38): xác thực, địa giới, báo phí, tạo vận đơn, tra theo mã tham chiếu, bảng trạng thái, lớp lỗi. Task 130
(M3-39): hủy, tra hành trình và trạng thái (kèm phí thực tế), webhook, nhãn. Bảng kê COD: SPX không có API hay tệp đối
soát → bỏ (CS-30/11-1 (d), chủ shop "họ ko cung cấp thì bỏ qua"; không có `statement.go`, `Capabilities.Statement =
false`; kế toán dùng `elimaz_v1`). Chủ shop mở lại SPX 30/11
(CS-30/11-1, thay CS-21/11-3). Tên địa giới: xem thêm `dia-gioi.md`.

## Nguồn và ngày đọc

- Tài liệu SPX Open API công khai: `https://spx.vn/en/integration` (nội dung lấy từ API JSON công khai
  `lpop-portal.ssc.shopee.com/lpop_api/integration_doc/detail?doc_id=…`). **Đọc ngày 30/11/2026**; bản chép mỗi API một
  tệp nằm ở thư mục ghi chú của phiên điều phối (`spx-tai-lieu/`). Trang đã đọc: Guide (Introduction, How to call the
  open API, API authentication guide, API address, Get available addresses, Error codes mapping, Order status code,
  Parameter enumeration mapping, Error-prone fields, Suggestions of common errors, API list), API 1.1, 1.2, 1.3, 1.6,
  2.1, 3.1, 3.2, 5.1; Task 130 đọc thêm 1.4, 1.5, 2.2, 4.1 (cùng ngày, cùng thư mục).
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
| `Cancel` | 1.4 `/open/api/v1/order/batch_cancel_order` `{tracking_no_list: [mã]}` | Mục Hủy |
| `Track`, `GetStatus` | 1.3 theo `tracking_no_list` (Track không có mã SPX: `order_id_list`); 2.2 `/open/api/v1/order/batch_get_asf` | Mục Hành trình |
| `Labels` | 1.5 `/open/api/v1/order/batch_get_shipping_label` rồi GET `awb_link` | Mục Nhãn |
| `VerifyWebhook`, `SplitWebhook` | 4.1 Tracking Web Hook | Mục Webhook |
| `UpdateAddress`, `Redeliver` | 1.9/1.11, 1.12 | Chưa làm (không thuộc 129, 130) → `ErrNotSupported` |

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
- Bảo hiểm (CS-30/11-1 (e), chủ shop "để sau"): luôn `high_value_processing_collection = 1`, `express_insured_value` =
  giá trị khai của kiện (`Parcel.DeclaredValue`), kiện không khai giá trị thì lấy tiền thu hộ (COD) (QĐ-129-5); ≥ 20 000 000
  → chặn. **Việc sau: tinh chỉnh khai giá.**
- `payment_role`: người nhận trả cước → 2, còn lại 1. `cod_collection` = 1 khi COD > 0.
- `collect_type`: `Options.Pickup` → 1 (hãng tới lấy; adapter gọi 1.1 ngay trước khi tạo, lấy khung đầu tiên của ngày
  sớm nhất — tài liệu khuyên gọi lại 1.1 trước khi tạo; hết khung → 10080 = chắc chưa tạo, lệnh gửi lại lấy khung mới);
  không → 2 (shop mang ra bưu cục).
- Cho xem/thử hàng (`Capabilities.Inspection`): `try` → `allow_try_on = 1`; `view` → `allow_mutual_check = 1` (đồng
  kiểm: người nhận kiểm hàng cùng shipper) (QĐ-129-6). Phí khi khách không nhận (`FeeOnRefuse`): `vas_types = ["1"]`,
  `collect_fee_amount`.
- `parcel_item_name` (bắt buộc ở 1.2): "Thời trang" (CRM không gửi tên hàng ra hãng); `parcel_item_quantity` = số món;
  ghi chú giao → `deliver_instruction`.

## Capabilities

`Quote`, `Create`, `LookupByRef`, `Locations`, `Inspection`, `DeclaredValue`, `FeeOnRefuse` = `true` (Task 129);
`Cancel`, `Track`, `Webhook`, `Labels`, `LabelsBatch` = `true` (Task 130). `CancelIdempotent` = `false` (tài liệu không
nói hủy lặp được; hủy lần hai ra 13002 — adapter vẫn trả `CancelDone` sau khi tra thấy 7001, mục Hủy). `UpdateAddress`,
`Redeliver` = `false` (1.9/1.11, 1.12: việc khác). `Statement` = `false` (không có đối soát COD).

## Hủy (1.4)

- Gửi một mã SPX mỗi lần. Mã có trong `data.tracking_no_list` → `CancelDone` (môi trường thử 30/11: `status_code`
  thành 7001 sau vài giây).
- `fail_list` 13002 ("Only those orders with processing or pending pickup/dropoff status can be cancelled": đã lấy hay
  đã hủy) → tra 1.3: 7001 → `CancelDone`; 1001 / 5001 (hàng chưa rời shop, hãng đang xử lý) → `CancelPending` (lõi ghi
  lệnh tra trạng thái); mã khác (2001, 2006, 3001, 4001, 5002, 5003, 6xxx, mã lạ) → `CancelRejectedPickedUp` (VC12: đơn
  về như cũ, hàng không về sổ). Tra 1.3 lỗi → lỗi của lần tra (đọc: chưa gửi/auth/429), lệnh hủy chạy lại.
- `fail_list` mã khác: 13001 → `rejected`; 99001–99003 → `unknown_outcome`; 99004, 10080 → `not_sent_retry`.
- Hủy là việc đổi trạng thái ở hãng: quá giờ sau khi gửi, 5xx, 1002, thân không đọc được, trả lời không nhắc tới mã →
  `unknown_outcome` (lệnh in_doubt, lõi tra lại bằng Track; không tự gửi lại).

## Hành trình, trạng thái, phí thực tế (1.3, 2.2)

- `Track`: mỗi bước `routes[]` của 1.3 là một sự kiện: `RawStatus = status_code` (chuỗi), Canonical theo bảng dưới
  (mã mơ hồ giữ `unknown`), `OccurredAt = timestamp` (Unix **giây**) → UTC, `SubStatus = status` (tên trạng thái của
  tài liệu), khóa `spx:<mã SPX>:<status_code>:<thời điểm UTC RFC 3339>`. `message` của bước, `sender_info`,
  `deliver_info` (tên, SĐT, địa chỉ) không đọc. Bước thiếu mã hay thời điểm bị bỏ; khóa trùng giữ một.
- `GetStatus`: `status_code` hiện tại của đơn, thời điểm = bước mới nhất có cùng mã, khóa trùng khóa sự kiện của Track.
- Phí thực tế (`Tracking.FeeActual`, lõi ghi `fee_actual` của vận đơn): `fee_info.actual_shipping_fee` của 2.2, làm
  tròn về đồng; chỉ hỏi khi trạng thái khác 1001 và 7001 (4.1: chưa có phí ở 1001, 7001). 2.2 lỗi, phí 0 hay không đọc
  được → `nil` (chưa báo; lần tra sau đọc lại), hành trình vẫn trả. `CODCollected` luôn `nil` (không có API đối soát).
- Không thấy mã (`fail_list` 13251) → `not_sent_retry` `spx_13251` (tài liệu: ngay sau khi tạo có thể tạm chưa thấy).

## Nhãn (1.5)

- 1–30 mã một lần (`LabelsBatch`); 0 hay > 30 mã, mã rỗng → `rejected` `spx_label_count`/`spx_no_tracking`, không gọi.
- Có mã trong `fail_list` (13201) → lỗi theo mã đó, không tải (không in thiếu).
- `awb_link` (link PDF có `access_token` trong query; hạn nửa giờ, mở tối đa 10 lần) chỉ được tải khi **cùng scheme và
  host** với `SPX_BASE_URL` (môi trường thử: `test-stable.spx.vn`), không đi theo chuyển hướng (3xx →
  `spx_label_redirect`), không gửi header ký — chống SSRF như Task 107. Link khác host → `permanent` `spx_label_host`.
  Link không bao giờ vào log hay lỗi.
- GET link: `application/pdf` (`%PDF-`) → nhãn, `Pages` = số mã; thân JSON (môi trường thử, đơn đã hủy: `retcode 1000
  "data not found in db"`) → `rejected` `spx_label_not_found`; 429/5xx → theo bảng HTTP; mã khác 200 → `permanent`
  `http_<mã>`; > 20 MiB → `too_large`; không phải PDF → `invalid_pdf`.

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
| 1002 (yêu cầu trùng) | tạo → `unknown_outcome`; việc khác → `not_sent_retry` |
| 99004 (bận) | `not_sent_retry` |
| 99001, 99002, 99003 | tạo → `unknown_outcome`; việc khác → `not_sent_retry` |
| 10080 (hết giờ chốt lấy hàng) trong `fail_list` | `not_sent_retry` (đơn chắc chưa tạo) |
| 13103 khi tạo | tra 1.3 theo mã (mục trên) |
| 11001, 13xxx, 10xxx khác (gồm 13051 địa chỉ sai) | `rejected` |
| Mã lạ ở `fail_list` | `rejected` (đơn đó chắc chưa tạo) |
| Mã lạ ở `ret_code` của lô | `rejected` |
| Thân không đọc được, quá giờ sau khi gửi | tạo → `unknown_outcome`; việc khác → `not_sent_retry` |

`CarrierError.Code` = `spx_<mã>` hay `http_<mã>`.

## Webhook (4.1)

- URL do SPX gắn **một cho cả ứng dụng** khi cấp app-id (không theo tài khoản); chủ shop nhắn SPX
  `https://hooks-thu.13-140-64-56.sslip.io/hooks/spx` (CS-30/11-1 (b)) — không có `route_key`. Khung nhận ở URL chung
  không khóa tuyến là Task 619 (hiện nguồn webhook hãng chỉ nhận `/hooks/<hãng>/<route_key>`).
- Chữ ký: SPX ký thân bằng app-secret **đúng như ký request**: `check-sign = hex(HMAC-SHA256(app-secret,
  "<app-id>_<timestamp>_<random-num>_<thân thô>"))`. Adapter kiểm trên byte thô, so sánh hằng thời gian; cần đúng một
  giá trị `timestamp`, `random-num`, `check-sign` (số viết dạng `%d`); `app-id` có thì phải là app-id của ứng dụng,
  thiếu thì dùng app-id của ứng dụng (4.1 không liệt kê header đi kèm, QĐ-130-2). Không kiểm độ cũ của timestamp: tín
  hiệu chỉ để tra lại.
- Bí mật: `CarrierWebhookSecrets["spx"]` (ingest) mặc định = `SPX_APP_SECRET`; đặt `CARRIER_SPX_WEBHOOK_SECRET` khác
  `SPX_APP_SECRET` → lỗi khởi động (QĐ-130-1).
- Thân là JSON phẳng (`status`, `status_code`, `tracking_no`, `order_id`, `timestamp`, `id`, `latest_shipping_fee`, tên,
  SĐT, địa chỉ…). Tách một tín hiệu: `TrackingCode = tracking_no`, `ShipmentCode = order_id`, khóa
  `spx:<tracking_no>:<status_code>:<UTC>` (cùng khóa với sự kiện của Track); thiếu mã trạng thái, thời điểm hay mã
  SPX → khóa rỗng. Không đưa trạng thái, phí, tên, SĐT ra lõi: **webhook chỉ là tín hiệu, lõi tra lại 1.3** (B10,
  chủ shop 30/11; VC17).
- Phải trả HTTP 200 trong 3 s: ingest lưu thân rồi trả ngay, xử lý sau (mô hình sẵn có). Bị từ chối hay quá giờ lặp lại
  thì SPX ngừng gửi (mất trạng thái): lệnh tra trạng thái định kỳ của lõi vẫn chạy.
- Mẫu: `internal/adapters/carrier/spx/testdata/webhook_*.json` (mẫu của 4.1, dữ liệu giả),
  `internal/adapters/carrier/carriertest/testdata/spx/webhook.json`.

## Tài liệu tự mâu thuẫn (chọn phía an toàn)

| Điểm | Chỗ ghi | Chọn |
|---|---|---|
| Cân tối đa | 1.2: 17 kg; 2.1, Suggestions 10001/10083: 15 kg | 15 kg |
| `high_value_processing_collection` | Guide: "VN bắt buộc 1"; 1.2: bắt buộc 1 khi `express_insured_value` ≥ 3.000.000 | luôn 1 |
| Số mã mỗi lần in nhãn | API list: ≤ 30; trang 1.5: ≤ 100 | 30 |
| Kích thước VN | 1.2: mỗi cạnh ≤ 60 cm, tổng D+R+C ≤ 180 cm; Suggestions 10083: thể tích ≤ 90 000 cm³ | cả hai (tổng ≤ 180 luôn đúng khi mỗi cạnh ≤ 60; thể tích chặt hơn) |

## Giới hạn tần suất

Tài liệu không ghi giới hạn tần suất; lô tối đa 100 đơn (1.2, 1.3, 2.1), nhãn tối đa 30 (1.5).

## Câu hỏi còn mở (hỏi SPX khi lên live)

- Tệp địa chỉ của live (5.1) đã theo địa giới 2 cấp chưa (tiêu đề cột là gì)?
- Đơn vị của `edt_min`/`edt_max` (2.1) — chưa rõ nên `ExpectedDays = 0`.
- Mã lỗi giới hạn tần suất (nếu có).
- Webhook có gửi kèm header `app-id`, `timestamp`, `random-num` không (4.1 chỉ nói "giống request"; adapter đòi
  `timestamp`, `random-num`)? Có độ trễ/lặp lại khi CRM trả lỗi không?
- `awb_link` của live có cùng host với `https://spx.vn/` không (adapter chỉ tải từ host của `SPX_BASE_URL`)?
- `actual_shipping_fee` đã gồm phí COD, bảo hiểm, xem hàng chưa (adapter ghi nguyên số này làm phí thực tế)?
