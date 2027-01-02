# SPX Express (khóa hãng `spx`)

Task 129 (M3-38): xác thực, địa giới, báo phí, tạo vận đơn, tra theo mã tham chiếu, bảng trạng thái, lớp lỗi. Task 130
(M3-39): hủy, tra hành trình và trạng thái (kèm phí thực tế), webhook, nhãn. Task 618 (SPX phần 3): sửa thông tin
giao (1.11), giao lại (1.12 operation 2), tùy chọn giao (cho thử, phí khi không nhận, giá trị khai), danh sách API
không dùng. Bảng kê COD: SPX không có API hay tệp đối soát → bỏ (CS-30/11-1 (d), chủ shop "họ ko cung cấp thì bỏ
qua"; không có `statement.go`, `Capabilities.Statement = false`; kế toán dùng `elimaz_v1`). Chủ shop mở lại SPX 30/11
(CS-30/11-1, thay CS-21/11-3). Tên địa giới: xem thêm `dia-gioi.md`.

## Nguồn và ngày đọc

- Tài liệu SPX Open API công khai: `https://spx.vn/en/integration` (nội dung lấy từ API JSON công khai
  `lpop-portal.ssc.shopee.com/lpop_api/integration_doc/detail?doc_id=…`). **Đọc ngày 30/11/2026**; bản chép mỗi API một
  tệp nằm ở thư mục ghi chú của phiên điều phối (`spx-tai-lieu/`). Trang đã đọc: Guide (Introduction, How to call the
  open API, API authentication guide, API address, Get available addresses, Error codes mapping, Order status code,
  Parameter enumeration mapping, Error-prone fields, Suggestions of common errors, API list), API 1.1, 1.2, 1.3, 1.6,
  2.1, 3.1, 3.2, 5.1; Task 130 đọc thêm 1.4, 1.5, 2.2, 4.1 (cùng ngày, cùng thư mục); Task 618 đọc 1.3 (đủ trường), 1.9,
  1.10, 1.11, 1.12, 2.3, Guide "Update Order Flowchart" (vẽ cho 1.9), "Order status code", "Error codes mapping"
  (13401–13407).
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
| `Quote` | 2.1 `/open/api/v1/order/batch_check_order` (một đơn mỗi lô; không chỉ định dịch vụ → hai lần: tiêu chuẩn rồi hỏa tốc) | `Total = estimated_shipping_fee`; `Breakdown` các phần phí; `Service` `"1"` SPX Tiêu chuẩn, `"2"` SPX Hỏa tốc (mục Hỏa tốc), dịch vụ khác → từ chối `spx_service` |
| `CreateShipment` | 1.1 `/open/api/v1/order/get_pickup_time` (khi hãng tới lấy; `service_type` của đơn) rồi 1.2 `/open/api/v1/order/batch_create_order` | `order_id = ShipmentCode` (mã vận đơn CRM, ≤ 32 ký tự); `service_type` theo dịch vụ; trả `tracking_no` (tiêu chuẩn `SPXVN…`, hỏa tốc `VN…BU`), phí `estimated_shipping_fee` |
| `LookupByCode` | 1.3 `/open/api/v1/order/batch_search_order` `{order_id_list: [mã]}` | Có → `Found`, mã hãng, `status_code`; `fail_list` 13251 → chắc không có |
| `Locations` | 5.1 `/open/api/address/get_address_download_url` + tải tệp `.xlsx`, hoặc `SPX_ADDRESS_FILE` | Xem mục Địa giới |
| `MapCanonical`, `MapStatus` | bảng ở mục Trạng thái | |
| `Cancel` | 1.4 `/open/api/v1/order/batch_cancel_order` `{tracking_no_list: [mã]}` | Mục Hủy |
| `Track`, `GetStatus` | 1.3 theo `tracking_no_list` (Track không có mã SPX: `order_id_list`); 2.2 `/open/api/v1/order/batch_get_asf` | Mục Hành trình |
| `Labels` | 1.5 `/open/api/v1/order/batch_get_shipping_label` rồi GET `awb_link` | Mục Nhãn |
| `VerifyWebhook`, `SplitWebhook` | 4.1 Tracking Web Hook | Mục Webhook |
| `UpdateAddress` | 1.3 `batch_search_order` `{tracking_no_list}` rồi 1.11 `/open/api/v2/order/update_order` | Task 618, mục "Sửa thông tin giao" |
| `Redeliver` | 1.12 `/open/api/v1/order/confirm_order` `{tracking_no, operation: 2}` | Task 618, mục "Giao lại, hoàn" |
| `ReturnToSender` | 1.12 `/open/api/v1/order/confirm_order` `{tracking_no, operation: 1}` | Task 622, mục "Giao lại, hoàn" |

Không dùng 1.6 Create Order V2 (bất đồng bộ, phải hỏi lại kết quả bằng 1.7): 1.2 đồng bộ trả mã vận đơn ngay, tài
liệu không buộc dùng V2 (QĐ-129-4).

## Tra theo mã tham chiếu (R1) và gửi lại

- 1.3 nhận `order_id_list` (mã của hệ khách) → `Capabilities.LookupByRef = true`.
- Tài liệu: ngay sau khi tạo (đặc biệt trong 1 s) 1.3 có thể tạm trả 13251 "order id cannot be found". Không nguy
  hiểm: `order_id` ở SPX là duy nhất — gửi lại cùng mã trả 13103 ("The order id has been used already"). Adapter gặp
  13103 khi tạo thì tra 1.3 theo mã: thấy → trả đúng vận đơn đã có (không tạo vận đơn thứ hai); tra không thấy hay lỗi
  → lỗi `unknown_outcome` (`spx_13103_duplicate`), CRM tự tra lại mỗi 30 giây.
- API thật (môi trường thử, 02/01/2027) báo trùng bằng 13101 kèm "order id duplicate": adapter xử lý như 13103.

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
- Tệp tự lập (chủ shop chọn 28/12/2026, chưa có tệp SPX gửi): `data/admin-units/spx-2026-12-27.xlsx`, 34 tỉnh, 3.321 xã,
  tên đầy đủ theo danh mục nhà nước ("Thành phố Hà Nội"; 2.3 từ chối tên tỉnh ngắn), đổi theo `data/admin-units/spx-ten-khac.csv`
  ở nơi SPX viết khác. Danh mục đổi thì sinh lại, chép lên máy chủ, khởi động lại worker (bảng giữ 1 giờ), đồng bộ lại:
  `go run ./tools/adminunits -in data/admin-units/<ngày>.csv -spx-out data/admin-units/spx-<ngày>.xlsx -spx-names data/admin-units/spx-ten-khac.csv`.
- **Đã gọi thật 2.1 cho cả 3.321 xã (môi trường thử, 28/12/2026; lô 100 đơn):** SPX so tên đúng từng chữ. Khác danh mục
  nhà nước 27/12/2026 ở: 3 tỉnh còn ghi "Tỉnh" (Quảng Ninh, Bắc Ninh, Đồng Nai); 22 xã mới lên phường còn ghi "Xã"; cách đặt
  dấu ("Hòa", "Thủy", không "Hoà", "Thuỷ"); nháy cong ("Xã Ea H’Leo"). Tổng 39 xã, đều ở `spx-ten-khac.csv`. Còn 3 phường
  không lấy được giá (13051), hỏi kỹ 28/12 bằng 2.1, đọc `message` của `fail_list`:
  - Nhân Hòa (09253, Bắc Ninh), Bình Dương (25760, TP. Hồ Chí Minh): `NotSupportDeliverAddressErrorCode`. Tên đúng, SPX có
    phường này nhưng không nhận giao tới. Viết khác đi ("Nhân Hoà", "Xã Bình Dương") thì ra lỗi tên lạ ở dòng dưới.
  - Phú Thuỷ (22924, Lâm Đồng): `route code is not matched by location`, đúng lỗi của một tên bịa. Đã thử 180 cách viết, mọi
    tỉnh, tên các phường cũ gộp vào: SPX chưa có phường này.
  - Địa chỉ 3 cấp cũ (`version` 0, 1, không ghi) cũng ra 13051. Không gửi tên phường bên cạnh thay vào: hàng đi sai tuyến.
  Phải để SPX sửa phía họ; tới lúc đó đơn tới 3 phường này gửi hãng khác hoặc shop tự giao. Khi SPX cập nhật tên mới (tỉnh lên thành phố, xã lên phường) thì đơn tới đó ra 13051: gọi 2.1 lại và sửa bảng.
  Chưa đối chiếu với môi trường thật.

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
  `express_insured_value` = giá trị khai của kiện (`Parcel.DeclaredValue`; màn gửi hàng điền sẵn tiền hàng sau
  giảm = subtotal − discountTotal, không gồm phí ship — Task 623).
  Không khai (≤ 0) → từ chối `spx_declared_value_required` trước khi gọi mạng: **không** khai 0 (tài liệu bắt buộc
  khi = 1) và **không** lấy tiền COD (đơn trả trước có COD = 0) (QĐ-618-2, thay QĐ-129-5); ≥ 20 000 000 → chặn.
  Gửi tự động (Tự gửi hãng, `auto_dispatch_run.go`, `goodsValue`) khai cùng số tiền hàng như màn gửi hàng, cả lúc
  báo phí lẫn lúc gửi (Task 623, thay QĐ-622-B1 "tổng tiền đơn"). Đơn giảm hết (tiền hàng 0) → không khai → từ chối
  như trên, Tự gửi đưa đơn sang "Cần duyệt".
- `payment_role`: người nhận trả cước → 2, còn lại 1. `cod_collection` = 1 khi COD > 0.
- `collect_type`: mặc định 1 (hãng tới lấy, Task 629; chỉ `Options.DropOff` → 2; adapter gọi 1.1 ngay trước khi tạo, lấy khung đầu tiên của ngày
  sớm nhất — tài liệu khuyên gọi lại 1.1 trước khi tạo; hết khung → 10080 = chắc chưa tạo, lệnh gửi lại lấy khung mới);
  `DropOff` → 2 (shop mang ra bưu cục).
- Cho thử hàng (`Capabilities.Inspection`): `try` → `allow_try_on = 1`. `view` (cho xem) → **không hỗ trợ**: từ chối
  `spx_inspection_view` trước khi gọi mạng, không gửi `allow_mutual_check` — tài liệu chỉ ghi "whether the order
  allow mutual check", không nói đó là cho xem hàng (QĐ-618-1, thay QĐ-129-6; câu hỏi cho SPX ở cuối).
- Phí khi khách không nhận (`FeeOnRefuse`): `vas_types = ["1"]` ("use collect fee when buyer reject"),
  `collect_fee_amount`. Tài liệu (1.2, 1.3): "SPX Express does not guarantee to collect 100% of the amount" — tiền
  này không chắc về; không ghi vào sổ như tiền đã thu.
  Gọi thật môi trường thử 28/12/2026: 2.1 nhận 5.000–100.000đ, ngoài khoảng trả "collection amount can not be less than
  5000" / "greater than 100000" (tài liệu không ghi khoảng này; có khóa thật thì kiểm lại); bật hay không thì phí ship báo
  về như nhau; 1.3 trả lại số đã đặt ở `vas_ino.collect_fee_amount` (SPX viết thiếu chữ f). Mức chung của shop:
  `Settings.FeeOnRefuse` (Cài đặt → Đơn hàng và vận chuyển), áp khi bên gửi không kèm tùy chọn (Tự gửi hãng); 0 là
  không áp chung. Đơn đã tự đặt hay đã tắt (`shippingDraft.feeOnRefuse`, 0 là tắt) thì theo đơn. SPX Hỏa tốc (đang tắt,
  `SPX_INSTANT_ENABLED`) từ chối phí này: trước khi bật lại phải cho Tự gửi bỏ qua mức chung với dịch vụ `"2"`.
- Giao một phần (`allow_partial_delivery`, chỉ VN): lõi chưa có tùy chọn "cho giao một phần" lúc tạo (`Options`
  không có trường đó; ghi nhận giao một phần của M3 là việc sau khi giao) → luôn gửi 0 (1.2 không gửi, 1.11 gửi lại
  giá trị 1.3). **Việc sau** nếu chủ shop muốn bật.
- `parcel_item_name` (bắt buộc ở 1.2): "Thời trang" (CRM không gửi tên hàng ra hãng); `parcel_item_quantity` = số món;
  ghi chú giao → `deliver_instruction`.

## Trả lời của SPX qua nhóm chung (01/12/2026, Task 631)

Nguồn: chủ shop hỏi SPX trong **nhóm chung với SPX** ngày 01/12/2026 — đây là trả lời bằng tin nhắn, **không phải tài
liệu API**; nếu tài liệu API hay môi trường thật nói khác thì ghi vào bảng "Khác tài liệu" và hỏi lại.

| Câu hỏi | SPX trả lời | CRM |
|---|---|---|
| Hỏa tốc cho đơn ngoài sàn | chưa áp dụng | **tắt mặc định** (mục Hỏa tốc), chủ shop chốt: "ẩn đi, có support ngoài sàn đâu mà ko ẩn" |
| Hoàn và hủy | miễn phí | đã có từ Task 630 (mục khách hủy khi đang đi), không trừ phí vào COD |
| Đối soát COD | SPX đối soát **thứ 2, thứ 4, thứ 6** hằng tuần; shop xem ở mục **"Báo cáo dòng tiền"** trên trang SPX | CRM không có bảng kê tự động; kế toán tra trang SPX rồi lập bảng kê `elimaz_v1` (Task 631: chỉ ghi tài liệu) |
| API đối soát | SPX sẽ hỗ trợ, **đang chờ**; chưa có tài liệu | **chưa rõ** (tên API, trường, lịch): không đoán, không làm; có tài liệu thì mở task riêng. `Capabilities.Statement` vẫn `false` |
| Giao một phần cho đơn ngoài sàn | làm được | giữ nguyên Task 625 |

## Hỏa tốc (`service_type` 2, Task 625; **tắt mặc định từ Task 631**)

- **Tắt mặc định (01/12, chủ shop chốt):** SPX trả lời qua nhóm chung là hỏa tốc chưa áp dụng cho đơn ngoài sàn. Khi
  tắt (không đặt biến): báo phí không chỉ định dịch vụ chỉ trả dòng SPX Tiêu chuẩn và **không gọi 2.1 lần hai** cho hỏa
  tốc; chỉ định dịch vụ `"2"` ở báo phí hay tạo vận đơn → từ chối **trước mạng**, mã `spx_instant_disabled` ("SPX Hỏa
  tốc chưa áp dụng cho đơn ngoài sàn…: chọn SPX Tiêu chuẩn"); màn gửi hãng chỉ có lựa chọn Tiêu chuẩn; tự gửi không
  bao giờ chọn hỏa tốc (kể cả khi bật: `DispatchQuoteFrom` bỏ dòng `Express` khi không chỉ định dịch vụ).
- **Bật lại:** đặt biến môi trường `SPX_INSTANT_ENABLED=true` ở máy chủ rồi khởi động lại (cấu hình adapter, không theo
  tài khoản; QĐ-631-1). Mã hỏa tốc của Task 625/629 còn nguyên, bật lên là chạy lại như mô tả dưới đây. Chỉ bật khi SPX
  báo hỏa tốc áp dụng được cho đơn ngoài sàn.

- Tài liệu 1.1, 1.2, 2.1: `service_type` 1 standard, 2 instant. 1.2 ghi "instant service not support" cho
  `cod_collection`, `allow_mutual_check`, `allow_try_on`, `voucher_code`, `allow_partial_delivery`, `vas_types`;
  `deliver_state`/`deliver_city` "mandatory only when service type = 1" (CRM vẫn luôn gửi).
- Gọi thật môi trường thử (điều phối 30/11/2026 21h): 1.1 hỏa tốc trả ngày và khung riêng ("10h đến trước 15h"…);
  2.1 hỏa tốc HCM/Phường Sài Gòn → HCM/Phường Sài Gòn 15.000 đ; HCM → Hà Nội → `fail_list` 13051
  (NotSupportDeliverAddressErrorCode: hỏa tốc chỉ nội vùng); 1.2 hỏa tốc không COD tạo được, mã `VN263264942957BU`
  (không bắt đầu `SPX`: CRM không giả định tiền tố); 1.2 hỏa tốc CÓ COD 630.000 vẫn tạo được và 1.3 lưu cod 630000 —
  trái tài liệu.
- CRM (QĐ-625-1): theo tài liệu, chặn trước mạng: COD > 0 → `spx_instant_cod`; cho thử, thu phí khi từ chối, giao một
  phần → `spx_instant_option`. Báo phí không chỉ định dịch vụ: tiêu chuẩn trước; nếu đơn hợp hỏa tốc thì hỏi thêm
  hỏa tốc, hỏa tốc lỗi (13051 hay lỗi khác) chỉ bỏ dòng hỏa tốc (QĐ-625-2). Không tự kiểm "cùng vùng" trước (SPX quyết).
- Giao hàng cho hãng (Task 629, chủ shop chốt 01/12): hỏa tốc LUÔN `collect_type` 1 (SPX tới kho lấy) kèm `pickup_time`,
  `pickup_time_range_id` của 1.1 `service_type` 2, ở cả 1.2 và 2.1. SPX thật từ chối hỏa tốc + `collect_type` 2 (xem bảng
  "Khác tài liệu" 01/12), nên người dùng chọn "mang ra bưu cục" (`Options.DropOff`) cùng hỏa tốc bị chặn trước mạng:
  `spx_instant_dropoff` "Hỏa tốc SPX chỉ nhận hàng khi SPX tới kho lấy…" (báo phí hai dịch vụ: bỏ dòng hỏa tốc).
- Mặc định của shop là SPX tới kho lấy (mọi dịch vụ): `collect_type` 2 chỉ khi `Options.DropOff` = true; không chọn gì,
  tùy chọn mặc định của tài khoản `{}` hay `pickup` false → `collect_type` 1 (QĐ-629-1). Chọn cả `pickup` lẫn `dropOff` →
  `spx_handover`. Tài khoản đổi ở màn tài khoản hãng, ô "Giao hàng cho hãng".

## Giao một phần (Task 625)

- Gửi: 2.1 và 1.2 `fulfillment_info.allow_partial_delivery` = 1 khi `Options.PartialDelivery = "allow"` (`deny`, rỗng:
  không gửi trường). 1.2 kèm `parcel_info.item_list` từ dòng đơn: `item_name` (tên chụp lúc đặt, cắt 256 ký tự),
  `item_weight` (gam mỗi món của biến thể, chuỗi), `item_price` (giá mỗi món sau mọi giảm, chuỗi; lẻ đồng tách dòng để
  tổng khớp tiền dòng), `item_quantity`; không gửi `item_id`, `item_picture`. Thiếu món, món sai → `spx_partial_items`
  trước mạng; biến thể chưa có cân nặng → máy chủ CRM trả 422 `item_weight_missing` khi gửi (không đoán).
- Phí: `partial_delivery_service_fee` của 2.1 vào `Breakdown["partial_delivery"]`, màn so phí hiện "gồm phí giao một
  phần …".
- Theo dõi: 4.1 không có danh sách món; bảng mã trạng thái không có mã "giao một phần". 1.3 có
  `parcel_info.delivered_item_list` (tài liệu không mô tả). CRM (QĐ-625-7): đơn `allow_partial_delivery` = 1, 4001,
  `delivered_item_list` không rỗng và tổng số đã giao < tổng `item_list` → bước 4001 thành `partially_delivered`
  (anomaly `partial_reported`, "Cần xem"); người có `fulfillment.correct` ghi món khách nhận và tiền đã thu ở "Ghi giao
  một phần" (Task M3-26). CRM không tự trừ tồn, tiền theo tin hãng (B10, Q-15). `delivered_item_list` rỗng → giao đủ.
- 1.11 (sửa đơn) gửi lại nguyên `item_list`, `allow_partial_delivery` đọc từ 1.3 (Task 618), không đổi.

## Capabilities (Task 129, 130, 618, 622, 625, 630)

`Quote`, `Create`, `LookupByRef`, `Locations`, `Inspection` (chỉ `try`), `DeclaredValue`, `FeeOnRefuse` = `true`
(129); `Cancel`, `Track`, `Webhook`, `Labels`, `LabelsBatch` = `true` (130); `UpdateAddress`, `Redeliver` = `true`
(618); `ReturnToSender` = `true` (622, 1.12 operation 1); `PartialDelivery` = `true` (625); `ReturnByMessage` = `true`
(630: khách hủy khi hàng đang đi → nhắn nhóm chung với SPX, mục "Khách hủy khi hàng đang đi"). `CancelIdempotent` = `false` (tài liệu không nói hủy lặp được; hủy lần hai ra 13002 — adapter vẫn trả
`CancelDone` sau khi tra thấy 7001, mục Hủy). `Statement` = `false` (không có đối soát COD).

## Hủy (1.4)

- Gửi một mã SPX mỗi lần. Mã có trong `data.tracking_no_list` → `CancelDone` (môi trường thử 30/11: `status_code`
  thành 7001 sau vài giây).
- `fail_list` 13002 ("Only those orders with processing or pending pickup/dropoff status can be cancelled": đã lấy hay
  đã hủy) → tra 1.3: 7001 → `CancelDone`; 1001 / 5001 (hàng chưa rời shop, hãng đang xử lý) → `CancelPending` (lõi ghi
  lệnh tra trạng thái); mã khác (2001, 2006, 3001, 4001, 5002, 5003, 6xxx, mã lạ) → `CancelRejectedPickedUp` (VC12: đơn
  về như cũ, hàng không về sổ). Tra 1.3 lỗi → lỗi của lần tra (đọc: chưa gửi/auth/429), lệnh hủy chạy lại.
- 13001 "Cancel Order Failed." (`fail_list` hay `ret_code` cả lô; không nói lý do — sự cố 01/12/2026) → tra 1.3:
  7001 → `CancelDone`; đã rời shop (2001, 2006, 4001, 5002, 5003, 6001, 6003) → `CancelRejectedPickedUp`; còn lại
  (1001, 5001, 3001, mã lạ) hay tra lỗi → `not_sent_retry` `spx_13001` gửi lại an toàn (Task 628, mục Ngoại lệ).
- `fail_list` mã khác: 99001–99003 → `unknown_outcome`; 99004, 10080 → `not_sent_retry`.
- Hủy là việc đổi trạng thái ở hãng: quá giờ sau khi gửi, 5xx, 1002, thân không đọc được, trả lời không nhắc tới mã →
  `unknown_outcome` (lệnh in_doubt, lõi tra lại bằng Track; không tự gửi lại).

## Hành trình, trạng thái, phí thực tế (1.3, 2.2)

- `Track`: mỗi bước `routes[]` của 1.3 là một sự kiện: `RawStatus = status_code` (chuỗi), Canonical theo bảng dưới
  (mã mơ hồ giữ `unknown`), `OccurredAt = timestamp` (Unix **giây**) → UTC, `SubStatus = status` (tên trạng thái của
  tài liệu), khóa `spx:<mã SPX>:<status_code>:<thời điểm UTC RFC 3339>`. `message` của bước là câu viết
  cho người nhận: chỉ tách tên kho (`stationOf`, chủ shop chốt 01/01/2027) từ "Đơn hàng đã đến kho <tên>", "Đơn hàng đang
  được trung chuyển tới <tên>", tên kết thúc bằng Hub hay SOC; câu dạng khác bỏ, không lưu câu (có thể có tên, SĐT). Mẫu
  câu đọc ở hành trình SPX bên Nhanh, chưa đối chiếu 1.3 thật. `sender_info`, `deliver_info` (tên, SĐT, địa chỉ) không đọc. Bước thiếu mã hay thời điểm bị bỏ; khóa trùng giữ một.
- `GetStatus`: `status_code` hiện tại của đơn, thời điểm = bước mới nhất có cùng mã, khóa trùng khóa sự kiện của Track.
- Phí thực tế (`Tracking.FeeActual`, lõi ghi `fee_actual` của vận đơn): `fee_info.actual_shipping_fee` của 2.2, làm
  tròn về đồng; chỉ hỏi khi trạng thái khác 1001 và 7001 (4.1: chưa có phí ở 1001, 7001). 2.2 lỗi, phí 0 hay không đọc
  được → `nil` (chưa báo; lần tra sau đọc lại), hành trình vẫn trả. `CODCollected` luôn `nil` (không có API đối soát).
- Phí hoàn (Task 622, `Tracking.ReturnFeeActual`, lõi ghi `return_fee_actual`): `fee_info.return_shipping_fee` của
  cùng lần gọi 2.2, làm tròn về đồng; 0 → `nil` (4.6: phí hoàn chỉ có khi hàng đã hoàn, `actual_return_shipping_fee`).
- Không thấy mã (`fail_list` 13251) → `not_sent_retry` `spx_13251` (tài liệu: ngay sau khi tạo có thể tạm chưa thấy).

## Nhãn (1.5)

- 1–30 mã một lần (`LabelsBatch`); 0 hay > 30 mã, mã rỗng → `rejected` `spx_label_count`/`spx_no_tracking`, không gọi.
- Có mã trong `fail_list` (13201) → lỗi theo mã đó, không tải (không in thiếu); 13201 là mã "thất bại chung" →
  `not_sent_retry` (lệnh nhãn tự thử lại, Task 628).
- `awb_link` (link PDF có `access_token` trong query; hạn nửa giờ, mở tối đa 10 lần) chỉ được tải khi **cùng scheme và
  host** với `SPX_BASE_URL` (môi trường thử: `test-stable.spx.vn`), không đi theo chuyển hướng (3xx →
  `spx_label_redirect`), không gửi header ký — chống SSRF như Task 107. Link khác host → `permanent` `spx_label_host`.
  Link không bao giờ vào log hay lỗi.
- GET link: `application/pdf` (`%PDF-`) → nhãn, `Pages` = số mã; thân JSON (môi trường thử, đơn đã hủy: `retcode 1000
  "data not found in db"`) → `rejected` `spx_label_not_found`; 429/5xx → theo bảng HTTP; mã khác 200 → `permanent`
  `http_<mã>`; > 20 MiB → `too_large`; không phải PDF → `invalid_pdf`.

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
  tọa độ = rỗng (giá trị cũ không còn đúng nơi mới). Tên tỉnh: 1.3 trả tên đầy đủ SPX lưu ("Thành phố Hà Nội"), tệp
  địa chỉ chỉ có tên ngắn ("Hà Nội") → so "bằng nhau hoặc tên đầy đủ kết thúc bằng ' ' + tên ngắn"; tỉnh mới trùng
  tỉnh SPX đang ghi ở 1.3 (bên nhận hay bên gửi) thì gửi đúng tên đầy đủ đó, không thì tên tệp địa chỉ (Task 624,
  QĐ-624-3; không có bảng đổi tên trong mã).
- **Theo gọi thật 30/11 (môi trường thử, vận đơn SPXVN06281757410B), tài liệu 1.11 không ghi (Task 624):**
  (1) thiếu `*_address_version` → ret_code 11001 "sender district can not be null or empty" (SPX coi là địa chỉ 3
  cấp) → adapter **luôn gửi** `sender_info.sender_address_version = 2`, `deliver_info.deliver_address_version = 2`;
  (2) đơn drop off (`collect_type` 2) 1.3 trả `pickup_time` 0, gửi lại 0 → 13401 "invalid field
  FulfillmentInfo.PickupTime: value '0' must be greater than '0'" → `pickup_time`, `pickup_time_range_id` rỗng hay 0
  **không gửi**; (3) sau hai sửa trên → ret_code 0 success. Đơn hãng tới lấy (collect_type 1) vẫn đòi đủ giờ lấy từ
  1.3. Máy giả `spxtest` đòi đúng như vậy.
- SĐT ở 1.11: "max length: 9 digits, Must be numeric, eg. For VN: 912345678" (khác 1.2: 10–12 số) → `phone9`: 0 + 9
  số bỏ 0, 84 + 9 số bỏ 84, 1800/1900 8 chữ số và 9 chữ số giữ nguyên; số 11 chữ số, 1800/1900 10 chữ số → từ chối
  `spx_phone_invalid`. Áp cho cả `sender_phone` (gửi lại). Ví dụ yêu cầu của chính 1.11 lại ghi `84987654321` → câu
  hỏi ở cuối.
- Trường "không sửa được, phải gửi giá trị cũ" (`service_type`, `payment_role`, `high_value_processing_collection`,
  `collect_type`, `express_insured_value`) và `pickup_time`, `pickup_time_range_id`, `allow_*`, `item_list`: gửi lại
  đúng 1.3. `voucher_code`, `vas_info` không phải trường của 1.11 → không gửi.
- Kết quả: `update_info_type` 2 có `result_code` ≠ 0 → `UpdateRejected` (lõi: yêu cầu đổi địa chỉ bị từ chối);
  không → `UpdateDone`. ret_code 13401 (Update Order Failed, mã chung) → `not_sent_retry` gửi lại an toàn (Task 628:
  tối đa 4 lần chạy); 13402 (không cho sửa), mã khác → từ chối; 1002,
  99001–99003, quá giờ, đứt sau khi gửi → `unknown_outcome` (lệnh in_doubt, nhân viên xác nhận; không tự gửi lại vì
  mỗi lần gửi có thể tính một lượt sửa).
- Lỗi 10205 (đơn 4PL), 10206 (trạng thái không cho sửa) chỉ có trong ảnh flowchart của 1.9, không có trong bảng mã
  → rơi vào "mã khác → từ chối".
- In lại nhãn (Task 622): hãng nhận địa chỉ mới → lõi bỏ `label_printed_at` của vận đơn (`SetShipmentShipTo`), màn
  kho hiện "Chưa in" để in lại. Không tự in.

## Xem trước phí đổi địa chỉ (2.3 Estimate Address Adjustment Fee, Task 624)

Lõi: hộp "Đổi địa chỉ giao" chọn đủ tỉnh, xã → `POST /api/v1/shipments/{id}/address-fee-estimates` ghi một dòng
`fulfillment.address_fee_estimates` (chỉ mã tỉnh, mã phường) và lệnh `command.shipment.address_fee`; lệnh gọi
`EstimateAddressFee` ngoài transaction, ghi ok (hai số phí) hay error (mã); màn hỏi lại `GET …/{estimateId}` mỗi 1,5 s
(tối đa ~40 s). Chỉ để xem, không chặn gửi yêu cầu đổi địa chỉ. Hãng khác (không khai `Capabilities.AddressFee`) →
không hiện.
- Adapter: (1) đổi tỉnh/phường mới sang tên SPX (thiếu → `address_unmapped`, chặn trước mạng); (2) đọc 1.3 của vận
  đơn; (3) gửi 2.3 `/open/api/v1/order/estimate_address_adjustment_fee`: bên gửi nguyên như 1.3 (`sender_state` tên đầy
  đủ, `sender_city`, `sender_district`, mã bưu chính, tọa độ, `sender_detail_address`), bên nhận `deliver_state` theo
  luật tên tỉnh ở mục 1.11, `deliver_city` = phường mới, `deliver_district` = "", `deliver_post_code` = "" (cột "Y"
  nhưng mô tả "For VN: Optional", QĐ-624-4), `*_address_version = 2`, `deliver_detail_address` = số nhà người nhận
  **hiện tại** đọc từ 1.3 của chính đơn (Task 626: tài liệu ghi không bắt buộc nhưng SPX thật đòi; số nhà mới không
  rời CRM trước khi đổi thật, không lưu vào bảng ước tính); không gửi tên, SĐT. 1.3 trả thiếu tỉnh, phường, số nhà bên
  gửi hay số nhà bên nhận → chưa gửi `spx_detail_incomplete`, không gọi 2.3; (4) trả `estimated_shipping_fee` (phí
  ship theo địa chỉ mới) và `address_adjustment_fee` (phí đổi địa chỉ), số thực → đồng; thiếu hay âm → bad reply. Các phí thành phần khác
  (`basic_shipping_fee`, `cod_service_fee`, `vat_fee`…) không dùng: tài liệu không nói quan hệ cộng (QĐ-624-5).
- **Theo gọi thật 30/11 (tài liệu không ghi):** tỉnh tên ngắn "Hồ Chí Minh" → 99001 "location [Hồ Chí Minh Phường Sài
  Gòn] not found"; tên đầy đủ "Thành phố Hồ Chí Minh"/"Thành phố Hà Nội" + `*_address_version = 2` → ret_code 0, môi
  trường thử `address_adjustment_fee` = 0. (2.1, 1.2 nhận cả tên ngắn.) Tỉnh mới không trùng tỉnh nào trong 1.3 của đơn
  → gửi tên ngắn, SPX có thể trả 99001 → màn ghi "SPX chưa ước tính được phí cho địa chỉ này" (mã `spx_99001`).
- Lỗi: mọi lỗi thành kết quả `error` kèm mã (`spx_<ret_code>`, `address_unmapped`, `carrier_unknown`…); 429 có
  Retry-After ≤ 20 s chờ tối đa 3 lần rồi `rate_limited`; lệnh hết hạn 2 phút → `timeout`. Chỉ đọc nên không
  `in_doubt`, không Cần xem.

## Giao lại, hoàn (1.12 Confirm Order, Task 618, 622)

- `Redeliver` → 1.12 `{user_id, user_secret, tracking_no, operation: 2}` (2 = re-attempt). 1.12 không có trường ghi
  chú → ghi chú của nhật ký gọi lại không gửi. `data.operation_result` 1 → `UpdateDone`, 2 → `UpdateRejected`, khác
  → không rõ. ret_code 13403 (confirm failed, mã chung), 13407 ("inner problem, please try again") → chưa gửi, gửi lại
  an toàn (Task 628); 13404 (không có ticket đang xem xét), 13405, 13406 → từ chối; 1002, 99001–99003, quá giờ → không
  rõ.
- Tài liệu không nói 1.12 gọi được ở trạng thái nào → adapter không chặn trước theo trạng thái. Lõi chỉ gửi lệnh giao
  lại khi vận đơn `delivery_failed`; SPX không có mã "giao thất bại" (3001 On Hold → `unknown`, 6001 Returning →
  `returning`) nên với bảng trạng thái hiện tại lệnh giao lại của lõi chưa tới được SPX: chờ trả lời của SPX (câu hỏi
  ở cuối), không tự map 3001.
- Gọi thật 30/11 (Task 624): 1.12 operation 1 và 2 trên đơn đang chờ lấy (1001) → ret_code 13404 "this order dont
  have reviewing status ticket", `operation_result` 2 → 1.12 chỉ dùng được khi SPX đã mở phiếu "reviewing" (webhook
  4.5). Mã không đổi gì (13404 → từ chối, đúng bảng trên).
- `ReturnToSender` (Task 622) → 1.12 `{user_id, user_secret, tracking_no, operation: 1}` (1 = return): cùng kết quả,
  cùng bảng mã lỗi như `Redeliver`; không chặn trước theo trạng thái. Luồng của lõi ("Khách hủy — yêu cầu hoàn", chủ
  shop chốt 30/11): vận đơn đang chuyển hay giao thất bại (hủy 1.4 đã bị 13002) → nhân viên bấm nút trên thẻ vận đơn →
  `return_request = pending` + lệnh `command.shipment.return` → hãng nhận → `accepted` (băng "chờ hãng chuyển hoàn"),
  vận đơn đi tiếp theo tra 1.3/webhook (6001 → `returning`: phiếu hoàn của hãng; 6003 → mốc hãng báo đã hoàn; kho
  nhận hàng hoàn như thường, đơn thành "hoàn" khi kho nhận); phí hoàn từ 2.2. Thất bại, chưa gửi, không rõ →
  `failed` + "Cần xem" `return_request_failed` kèm mã SPX (`spx_134xx`), không tự thử lại; nhân viên bấm lại được.

## Khách hủy khi hàng đang đi (Task 630, chủ shop chốt 01/12/2026)

Nguồn: chủ shop hỏi SPX ngày 01/12/2026 (không phải tài liệu API).

- SPX **không có API** cho việc khách hủy khi hàng đã được lấy (hủy 1.4 bị 13002; 1.12 chỉ nhận khi SPX đã mở phiếu
  "reviewing" — gọi thật 30/11, 13404). Shop nhắn lên **nhóm chung với SPX**, bên SPX xử lý hoàn.
- **Hoàn và hủy đều miễn phí** (thỏa thuận với SPX; SPX xác nhận lại qua nhóm chung 01/12).
- Lõi: `Capabilities.ReturnByMessage = true` → nút "Khách hủy — yêu cầu hoàn" (hay hủy đơn từ màn đơn khi vận đơn
  đang chuyển / giao thất bại) **không gọi 1.12**: vận đơn `return_request = to_message` ("Chờ hoàn — nhắn nhóm SPX"),
  việc Cần xem `return_message`, thẻ vận đơn có nội dung tin chép sẵn (mã vận đơn SPX, mã đơn, lý do) và nút "Đã nhắn
  SPX" (`messaged`, ghi người và lúc, đóng việc nhắc). Sau đó theo tra 1.3/webhook như cũ: 6001 → `returning` (việc
  nhắc chưa đóng thì tự đóng), 6003 → mốc hãng báo đã hoàn, kho nhận hàng hoàn → nhập lại kho, đơn thành **"Hoàn"**
  (QĐ-630-2, giữ CS-30/11-1 mục h).
- SPX vẫn giao thành công (4001) sau khi đã yêu cầu hoàn → việc Cần xem `delivered_after_return` (đơn theo hãng: "Đã
  giao", tiền thu hộ như thường).
- 1.12 operation 1 vẫn dùng khi vận đơn đang có phiếu 4.5 mở (Cần xem `carrier_ticket`): yêu cầu hoàn lúc đó đi lệnh
  `command.shipment.return` như Task 622 (mục "Giao lại, hoàn").
- Phí: CRM **không trừ** phí hoàn/hủy SPX vào tiền thu hộ và không tạo khoản lệch đối soát vì phí này (sổ COD chỉ ghi
  phí từ dòng bảng kê; SPX không có bảng kê). Nếu 2.2/4.6 vẫn báo `return_shipping_fee` > 0 thì chỉ lưu
  (`return_fee_actual`, để tra), không hiện trên màn, không vào sổ (QĐ-630-3). Kế toán **không nhập** phí hoàn/hủy SPX
  khi lập bảng kê `elimaz_v1` cho SPX.

## API không dùng (Task 618)

| API | Vì sao |
|---|---|
| 1.6 Create Order V2, 1.7 Get Order Create Result V2, 1.8 Get AWB V2 | Bất đồng bộ (tạo rồi hỏi lại kết quả theo `batch_no`): trùng chức năng 1.2 tạo đơn và 1.5 lấy nhãn đồng bộ đang dùng (QĐ-129-4) |
| 1.9 Update Order | Deprecated, tài liệu bảo thay bằng 1.11 |
| 1.10 List Voucher | Chủ shop 30/11: để sau |
| 2.3 Estimate Address Adjustment Fee | Đã dùng (Task 624): xem trước phí đổi địa chỉ, mục riêng ở trên |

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
| HTTP 4xx khác | `rejected` |
| HTTP 5xx khác (500, 502, 504…) | tạo, hủy, 1.11, 1.12 → `unknown_outcome`; việc khác → `not_sent_retry` |
| 1001, 1005, 1007 (app-id/app-secret/chữ ký sai), 12051, 12052 (khóa tài khoản sai/khóa) | `auth` |
| 1003, 1004, 1006, 1008 (thiếu header, thân rỗng: lỗi của adapter) | `permanent` |
| 1009 (timestamp quá cũ) | `not_sent_retry` |
| 1002 (yêu cầu trùng) | tạo, 1.11, 1.12 → `unknown_outcome`; việc khác → `not_sent_retry` |
| 99004 (bận) | `not_sent_retry` |
| Mã "thất bại chung" (Task 628): 13001, 13101, 13102, 13151, 13201, 13301, 13401, 13403, 13407, 10020, 10044, 10045, 10049, 10052 | `not_sent_retry` + `SafeRetry` (gửi lại an toàn; 13001 tra 1.3 trước) |
| 99001, 99002, 99003 | tạo, sửa đơn (1.11), giao lại (1.12) → `unknown_outcome`; việc khác → `not_sent_retry` |
| 10080 (hết giờ chốt lấy hàng) trong `fail_list` | `not_sent_retry` (đơn chắc chưa tạo) |
| 13103 khi tạo | tra 1.3 theo mã (mục trên) |
| 11001, 13xxx khác (13002 → tra 1.3; 13051 địa chỉ, 13251 không thấy đơn, 13402, 13404–13406), 10xxx khác (nói rõ dữ liệu: quá cân, COD, địa chỉ…) | `rejected` |
| Mã lạ ở `fail_list` | `rejected` (đơn đó chắc chưa tạo) |
| Mã lạ ở `ret_code` của lô | `rejected` |
| Thân không đọc được, thiếu `data` (ret_code 0), quá giờ sau khi gửi | tạo, hủy, 1.11, 1.12 → `unknown_outcome`; việc khác → `not_sent_retry` |

`CarrierError.Code` = `spx_<mã>` hay `http_<mã>`. `CarrierError.Message` = `message` của phong bì hay dòng `fail_list`
đã che (`logging.ScrubText`), tối đa 200 ký tự (Task 628).

## Ngoại lệ (Task 628, 01/12/2026)

Chủ shop 01/12: "hệ thống SPX không đảm bảo trơn tru 100%, cover hết". Bảng dưới là việc CRM làm với mỗi kiểu hỏng
của mỗi lời gọi. Test: `internal/adapters/carrier/spx/exceptions_test.go` (`TestExceptionTable`: 13 hàm × 14 kiểu
hỏng; `TestCancelGenericFailure`, `TestCreateGenericFailure`, `TestGenericCodes`, `TestFeeFailureKeepsTrack`), lõi
`internal/modules/fulfillment/carrier_retry_test.go`, `internal/platform/commands` `TestNotSentRetryOverridesPolicy`.

**Chữ viết tắt cột "CRM làm":** *tự thử lại* = lệnh hẹn lại theo lịch của hàng đợi (5 s, 30 s, 2 phút, 10 phút,
1 giờ, 6 giờ…, ±20%), tối đa 8 lần rồi dead + cảnh báo; *thử lại có giới hạn* = lệnh ghi tự gửi lại cùng yêu cầu tối
đa 4 lần chạy (5 s, 30 s, 2 phút) rồi như "hết lượt"; *không rõ* = lệnh in_doubt, không tự gửi lại, lịch
`platform.resolve_in_doubt` (30 s) tra lại; *Cần xem* = việc mở trong màn "Cần xem" (nhãn có thêm "Hãng báo lỗi gần
nhất (giờ): spx_<mã>: <thông điệp SPX>").

### Kiểu hỏng chung (mọi hàm)

| Kiểu hỏng | Việc đọc: CheckConnection (3.2), Quote (2.1), khung lấy hàng (1.1), LookupByCode/Track/GetStatus (1.3), phí thực tế (2.2), Labels (1.5), EstimateAddressFee (2.3), Locations (5.1) | Việc ghi: CreateShipment (1.2), Cancel (1.4), UpdateAddress (1.11), Redeliver / ReturnToSender (1.12) |
|---|---|---|
| Không nối được (dial) | chưa gửi → tự thử lại | chưa gửi → lệnh dead (Q-5: người bấm gửi lại), Cần xem / cảnh báo theo lệnh |
| Quá giờ, đứt sau khi gửi | chưa gửi → tự thử lại | không rõ → tra lại (tạo: 1.3 theo mã; hủy: tra trạng thái; 1.11/1.12: Cần xem) |
| HTTP 401, 403; 1001/1005/1007; 12051/12052 | auth: tài khoản hãng → auth_failed, cảnh báo, dừng gửi | như cột trái |
| HTTP 429 | chờ `Retry-After` (thiếu → 30 s) rồi tự thử lại | như cột trái |
| HTTP 503; 99004; 1009 | chưa gửi → tự thử lại | chưa gửi → lệnh dead / Cần xem (không tự gửi lại) |
| HTTP 500, 502, 504, 5xx khác; 99001–99003; 1002 | chưa gửi → tự thử lại | không rõ → tra lại |
| HTTP 4xx khác (404…) | từ chối → lỗi hiện cho người bấm / Cần xem | từ chối → như hãng từ chối |
| Thân không phải JSON, thiếu `ret_code` | chưa gửi → tự thử lại | không rõ → tra lại |
| `ret_code` 0 mà thiếu `data` | chưa gửi → tự thử lại (kiểm khóa không bị coi là "khóa sai") | không rõ → tra lại |
| Mã "thất bại chung" (bảng mã ở trên) | chưa gửi → tự thử lại | thử lại có giới hạn → hết lượt: như cột "hết lượt" dưới |
| Mã nói rõ sai dữ liệu (11001, 13051, 10001, 10003, 10019…) | từ chối, không thử lại | từ chối, không thử lại; thông điệp SPX vào Cần xem |
| Mã lạ (không có trong Guide) | từ chối | từ chối |
| `fail_list` không có dòng của mã đã gửi, `orders` không khớp | chưa gửi / Inconclusive | không rõ → tra lại |

### Riêng từng hàm

| Hàm | Trường hợp | CRM làm | Người dùng thấy |
|---|---|---|---|
| Cancel (1.4) | 13001 → 1.3 = 7001 | đã hủy (CancelDone) | vận đơn "Đã hủy" |
| Cancel | 13001 → 1.3 đã rời shop | hủy bị từ chối vì đã lấy (VC12) | "Hãng đã lấy hàng, không hủy được" |
| Cancel | 13001 → 1.3 = 1001/5001/3001/lạ, hay tra lỗi | thử lại có giới hạn (gửi lại ra 13002 → tra 1.3) | vẫn "Đang yêu cầu hủy" |
| Cancel | 13001 hết lượt | dead → việc `manual_cancel` | Cần xem: "Hủy tay trên trang hãng…" + "Hãng báo lỗi gần nhất: spx_13001: Cancel Order Failed." |
| Cancel | 13002 | tra 1.3 (mục Hủy) | theo trạng thái thật |
| Cancel, bất kỳ | sau đó tra trạng thái (lịch `fulfillment.poll`: `cancel_requested` mỗi 15 phút) ra 7001 | vận đơn cancelled; việc `manual_cancel`/`in_doubt_cancel` tự đóng (`carrier_cancelled`), needs_review tính lại | hết Cần xem |
| CreateShipment (1.2) | 13101 (không kèm "order id duplicate") | thử lại có giới hạn cùng `order_id`; hãng đã giữ đơn → lần sau 13103 → tra 1.3 → đúng vận đơn đó | đơn ở "Đang gửi hãng" |
| CreateShipment | 13101 hết lượt | không rõ (in_doubt) → tra 1.3 theo mã: có → nhận mã; không → chưa tạo, chờ người gửi lại | Cần xem "Không rõ đã tạo…" + lỗi SPX |
| CreateShipment | 10080 (hết giờ chốt) | chưa gửi (lần sau lấy khung mới) | như chưa gửi |
| CreateShipment | 1.1 lỗi bất kỳ | chưa gửi (1.2 chưa đi) | như chưa gửi |
| UpdateAddress (1.11) | 1.3 đọc lỗi / thiếu trường | chưa gửi | yêu cầu đổi địa chỉ chưa gửi |
| UpdateAddress | 13401 | thử lại có giới hạn; lần gửi lại mà hãng "từ chối" → không rõ (lần trước có thể đã sửa) | yêu cầu "đang gửi"; hết lượt → yêu cầu bị từ chối + lỗi SPX |
| Redeliver / ReturnToSender (1.12) | 13403, 13407 | thử lại có giới hạn; lần gửi lại mà hãng từ chối (13404…, `operation_result` 2) → không rõ | hết lượt: giao lại dead (cảnh báo) / hoàn "failed" + lỗi SPX |
| Labels (1.5) | 13201, link lỗi | lệnh nhãn tự thử lại; link khác host, không phải PDF → permanent | "Chưa lấy được nhãn" |
| Track/GetStatus (1.3) | 13251 | chưa gửi (mới tạo có thể chưa thấy) | "cập nhật lần cuối" giữ giờ cũ, mã lỗi đồng bộ |
| Phí thực tế (2.2) | mọi lỗi | bỏ qua, hành trình vẫn áp; lần tra sau đọc lại | phí thực tế chưa có |
| EstimateAddressFee (2.3) | mọi lỗi | theo cột việc đọc; lệnh ước tính tự thử lại | hộp đổi địa chỉ: "Chưa ước tính được phí" |
| Locations (5.1) | 403 link, tệp hỏng | `spx_address_download` / `spx_address_file` | đồng bộ địa giới báo lỗi |
| CheckConnection (3.2) | `match_result` false | auth `spx_credentials` | tài khoản "Khóa sai" |
| Webhook nhận (4.x) | chữ ký sai, thân hỏng, khóa trùng | từ chối / bỏ (mục Webhook); webhook chỉ là tín hiệu, tra lại 1.3 mới áp | không thấy gì; lịch tra bù vẫn chạy |

### Quá tải, lỗi hàng loạt

- 429: lệnh chờ đúng `Retry-After`; báo phí lúc nhân viên chờ chỉ đợi khi ≤ ngưỡng ngắn (quote).
- Cầu dao tự gửi (`auto_dispatch_watch.go`): `BreakerThreshold` lỗi liên tiếp của hãng (quá giờ, 429, khóa sai, chưa
  gửi, không rõ — mã chung của SPX là "chưa gửi" nên được đếm) → dừng tự gửi theo hãng, nửa mở thử một đơn, cảnh báo
  Telegram khi mở/đóng. Chỉ che đường tự gửi; lệnh do nhân viên bấm tự giới hạn bằng số lần chạy của từng lệnh (không có
  cầu dao chung cho mọi lệnh SPX — xem "Việc phát hiện thêm" của task 628).

## Webhook (4.1–4.7)

- URL do SPX gắn **một cho cả ứng dụng** khi cấp app-id (không theo tài khoản); chủ shop nhắn SPX
  `https://hooks-thu.13-140-64-56.sslip.io/hooks/spx` (CS-30/11-1 (b)) — không có `route_key`. Khung nhận ở URL chung
  (Task 619): SPX khai `AppWebhook()` = true; tài khoản nhận lấy từ `CARRIER_SPX_APP_ROUTE_KEY` (QĐ-622-A3).
- Loại gói (Task 620, `webhook_kinds.go`): phân theo trường riêng của từng mục, cùng chữ ký: 4.1 (`status_code`) và
  4.6 (`latest_shipping_fee`, phí) → tín hiệu tra lại 1.3/2.2; 4.5 phiếu (`ticket_status` 1/2/lạ → việc Cần xem
  `carrier_ticket`, 3/4 → chỉ tra lại); 4.4 (`reverse_tracking_no`), 4.7 (URL bằng chứng, không tải) → tra lại; 4.2,
  4.3 (tạo bất đồng bộ 1.6, CRM không dùng) → nhận, bỏ qua (QĐ-620-1…6).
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

## Trường bắt buộc từng API (Task 626, soát 01/12/2026)

Nguồn: cột "Mandatory (Y/N)" của từng trang API trong `spx-tai-lieu/` (bản chép 30/11). Áp luật VN: "Y (VN)", "For VN:
Mandatory" là bắt buộc; "Y (TH、ID) N (VN)", "For VN: Optional" thì không; "mandatory only when …" ghi điều kiện.
`app-id`, `check-sign`, `timestamp`, `random-num` là header của mọi API (chữ ký, mục "Gọi API và chữ ký"), không phải
trường thân. Luật chung: trường bắt buộc **không** để `omitempty`; dữ liệu CRM thiếu → chặn trước khi gọi với câu
tiếng Việt (`spx_missing_field`, lớp từ chối); dữ liệu đọc lại từ 1.3 thiếu → chưa gửi `spx_detail_incomplete` (lệnh
thử lại; tài liệu 1.3: ngay sau khi tạo có thể trả thiếu), câu lỗi nêu tên trường. Máy giả `spxtest` (`required.go`)
từ chối thiếu, null, chuỗi rỗng, mảng rỗng của đúng các trường này bằng 11001 "<trường> can not be null or empty"
(như SPX thật); test `TestRequiredFieldsFake`, `TestRequiredFieldsConditional`, `TestRequiredFieldsEnvelope`.

Mọi API có thân (trừ 5.1): `user_id` (integer), `user_secret` (string) "Y" → từ `Credentials` của tài khoản
(`userOf`); thiếu hay `user_id` không phải số dương → `spx_no_credentials` (auth) trước mạng (`TestCheckConnection`,
`TestEstimateAddressFeeErrors`, `TestUpdateAddressErrors`…).

| API | Trường "Y" (kiểu tài liệu) | CRM gửi từ đâu | Thiếu → CRM | Test |
|---|---|---|---|---|
| 1.1 Get Pickup Timeslot | `service_type` (integer) | dịch vụ của đơn: 1 tiêu chuẩn, 2 hỏa tốc (luôn có) | không thể thiếu (hằng); mã dịch vụ lạ → `spx_service` | `TestInstantCreate` |
| 1.2 Create Order | `orders` (list, 1 đơn); `base_info.service_type` (integer) | lô một đơn; mã dịch vụ | mã lạ → `spx_service` | `TestCreateWithRef`, `TestInstantCreate` |
| 1.2 | `sender_state`, `sender_city` (string); `sender_district` "Y (VN)" | tên SPX của tỉnh, phường kho qua tệp địa chỉ 5.1; quận: không gửi, vì `sender_address_version` = 2 (2 cấp, đã gọi thật) | chưa khớp → `address_unmapped` | `TestUnmappedBeforeNetwork` |
| 1.2 | `sender_name`, `sender_detail_address` (string) | tên kho, dòng địa chỉ kho (`From.Name`, `From.Line`) | rỗng → `spx_missing_field` "thiếu tên người gửi …" | `TestCreateRequiredFields` |
| 1.2 | `sender_phone`, `deliver_phone` (string; 1800/1900 8 hay 10 số, 0 + 10–11 số, 84 + 11–12 số) | SĐT kho, SĐT người nhận | sai/rỗng → `spx_phone_invalid` | `TestLimitsBeforeNetwork` |
| 1.2 | `payment_role` (integer) | 1 shop trả, 2 người nhận trả (`Options.Payer`) | luôn có (hằng) | `TestCreateWithRef` |
| 1.2 | `cod_collection` (integer); `cod_amount` (VN integer) "khi cod_collection = 1" | 1 khi COD > 0 kèm `cod_amount` = COD (int64 đồng); không thì 0, không gửi `cod_amount` | âm, > 20 tr → `spx_cod_limit` | `TestLimitsBeforeNetwork` |
| 1.2 | `high_value_processing_collection` (integer) | luôn 1 (mục "Tài liệu tự mâu thuẫn") | — | `TestQuoteSample` |
| 1.2 | `collect_type` (integer); `pickup_time`, `pickup_time_range_id` (integer) "chỉ khi pickup" | 1 mặc định (+ khung của 1.1), 2 khi `DropOff` (không gửi giờ); hỏa tốc luôn 1 |  1.1 hết khung → `spx_no_pickup_slot` | `TestCreateWithRef` |
| 1.2 | `deliver_state`, `deliver_city` "Y (chỉ khi service_type = 1)"; `deliver_district` "Y (VN)" | tên SPX tỉnh, phường người nhận; luôn gửi (cả hỏa tốc); quận: không, `deliver_address_version` = 2 | chưa khớp → `address_unmapped` | `TestUnmappedBeforeNetwork` |
| 1.2 | `deliver_name`, `deliver_detail_address` (string) | `To.Name` hay `ReceiverName`; `To.Line` hay `Address` | rỗng → `spx_missing_field` | `TestCreateRequiredFields` |
| 1.2 | `parcel_weight` (number, kg) | gam của kiện → kg thập phân (`weightKg`) | ≤ 0, > 15 kg → `spx_weight_limit` | `TestLimitsBeforeNetwork` |
| 1.2 | `parcel_item_name` (string ≤ 256) | hằng "Thời trang" | — | `TestCreateWithRef` |
| 1.2 | `item_list[]`: `item_name`, `item_weight` (string, g), `item_price` (string), `item_quantity` (integer) — danh sách N | chỉ khi giao một phần: tên, gam, giá, số lượng từng món | món thiếu/sai → `spx_partial_items` | `TestPartialDeliveryRejected` |
| 1.3 Track Order | (chỉ `user_id`, `user_secret`; `tracking_no_list`, `order_id_list` N) | mã SPX, hay mã vận đơn CRM | cả hai rỗng → `spx_no_tracking`; đọc đơn trước 1.11/2.3 hay tra theo mã CRM với mã rỗng → `spx_no_tracking` | `TestEmptyTrackingBlocked`, `TestTrackEdges` |
| 1.4 Cancel Order | `tracking_no_list` (list) | `[mã SPX]` | rỗng → `spx_no_tracking` | `TestCancelErrors` |
| 1.5 Get AWB | `tracking_no_list` (list) | 1–30 mã SPX | 0 hay > 30 → `spx_label_count`; mã rỗng → `spx_no_tracking` | `TestLabelsErrors` |
| 1.11 Update Order V2 | `order`, `order.tracking_no`; `service_type`, `payment_role`, `high_value_processing_collection`, `collect_type`, `express_insured_value` ("không sửa, gửi giá trị cũ") | đọc lại từ 1.3 của chính đơn | 1.3 thiếu → `spx_detail_incomplete` (nêu trường) | `TestUpdateRequiredFields`, `TestUpdateAddressErrors` |
| 1.11 | `sender_state`, `sender_city`, `sender_name`, `sender_phone` (9 số), `sender_detail_address` | 1.3; SĐT viết lại 9 số (`phone9`) | 1.3 thiếu → `spx_detail_incomplete`; SĐT sai → `spx_phone_invalid` | `TestUpdateAddressErrors` |
| 1.11 | `cod_collection`; `cod_amount` "khi cod_collection = 1"; `pickup_time`, `pickup_time_range_id` "chỉ khi pickup" | 1.3 (giờ lấy 0 hay rỗng không gửi) | 1.3 thiếu (giờ lấy 0 khi collect_type 1 coi là thiếu) → `spx_detail_incomplete` | `TestUpdateAddressErrors`, `TestUpdateAddressDropOff` |
| 1.11 | `deliver_state`, `deliver_city`, `deliver_name`, `deliver_phone` (9 số), `deliver_detail_address`; `deliver_district` "Y for VN" | địa chỉ mới (tên SPX tỉnh, phường; số nhà mới) hay 1.3 khi không đổi; quận không gửi, `*_address_version` = 2 (đã gọi thật) | số nhà mới rỗng → `spx_missing_field`; 1.3 thiếu tên/tỉnh… → `spx_detail_incomplete` | `TestUpdateRequiredFields` |
| 1.11 | `parcel_weight`, `parcel_item_name` (≤ 64), `parcel_item_quantity`, `express_insured_value` | 1.3 (CRM tạo với "Thời trang", ≤ 64) | 1.3 thiếu → `spx_detail_incomplete` | `TestUpdateRequiredFields` |
| 1.11 | `item_list[]`: `item_name`; `item_weight` "khi giao một phần"; `item_price` "khi giao một phần và COD" | 1.3 | 1.3 thiếu → `spx_detail_incomplete` | `TestRequiredFieldsConditional` (máy giả); adapter (`complete`) chưa có test riêng cho món |
| 1.12 Confirm Order | `tracking_no` (string), `operation` (integer 1 hoàn, 2 giao lại) | mã SPX; hằng theo việc | mã rỗng → `spx_no_tracking` | `TestEmptyTrackingBlocked`, `TestRedeliver`, `TestReturnToSender` |
| 2.1 Check Shipping Fee | `orders`; `service_type`; `sender_state`, `sender_city`, `deliver_state`, `deliver_city`; `*_district` "Y (VN)"; `parcel_weight`; `express_insured_value` "khi high_value = 1"; `cod_amount` "khi cod_collection = 1" | như 1.2 (không gửi tên, SĐT, số nhà: 2.1 ghi N); quận: version 2 | như 1.2 (`address_unmapped`, `spx_weight_limit`, `spx_declared_value_required`…) | `TestQuoteSample`, `TestLimitsBeforeNetwork` |
| 2.2 Get Order Fee | `tracking_no_list` (list) | `[mã SPX]` của 1.3 vừa đọc | mã rỗng → không gọi 2.2 (phí chưa báo) | `TestTrack` (đường thường; ca mã rỗng không có test riêng: máy giả 1.3 luôn trả mã) |
| 2.3 Estimate Address Adjustment Fee | `tracking_no`; `sender_state`, `sender_city`, `sender_detail_address`; `deliver_state`, `deliver_city`; `deliver_post_code` "Y" nhưng "For VN: Optional"; `*_district` "For VN: Mandatory" | bên gửi nguyên 1.3; bên nhận tỉnh, phường mới; mã bưu chính "" (VN tùy chọn — chưa kiểm thật ca bỏ hẳn trường); quận: version 2 (đã gọi thật); thêm `deliver_detail_address` = số nhà hiện tại của 1.3 (xem "Khác tài liệu") | mã rỗng → `spx_no_tracking`; 1.3 thiếu → `spx_detail_incomplete`; phường chưa khớp → `address_unmapped` | `TestEstimateAddressFeeDetail`, `TestEstimateAddressFeeErrors` |
| 3.2 Check Account Credentials | (chỉ `user_id`, `user_secret`) | Credentials | thiếu → `spx_no_credentials` | `TestCheckConnection` |
| 5.1 Get Address file download link | (không có tham số thân; thân `{}`) | — | — | `TestLocationsDownload` |

Kiểu dữ liệu: số nguyên gửi số JSON (`service_type`, `payment_role`, `collect_type`, `cod_collection`, `cod_amount`
VN integer, `express_insured_value` VN integer, `item_quantity`, `*_address_version`, `user_id`); `parcel_weight` số
thập phân (kg); `item_weight`, `item_price` chuỗi; 1.11 gửi lại số của 1.3 nguyên dạng (`json.Number`).

## Khác tài liệu (đã gọi thật)

Chỉ ghi điều đã gọi thật ở môi trường thử; chỗ chưa gọi thật ghi "chưa kiểm thật". Không thêm giả định.

| Ngày | API | Tài liệu nói | Gọi thật ra | CRM làm |
|---|---|---|---|---|
| 30/11 | 1.11 | không có `*_address_version` | thiếu → 11001 "sender district can not be null or empty" | luôn gửi `*_address_version` = 2 (Task 624) |
| 30/11 | 1.11 | `pickup_time` "N", không nói 0 | đơn drop off 1.3 trả 0, gửi lại 0 → 13401 "value '0' must be greater than '0'" | không gửi giờ lấy rỗng hay 0 (Task 624) |
| 30/11 | 2.3 | `deliver_detail_address` không bắt buộc | thiếu → 11001 "deliver_detail_address can not be null or empty" (vận đơn SPXVN06215428435B); gửi đủ `sender_detail_address`, `deliver_detail_address`, tên tỉnh đầy đủ, version 2 → ret_code 0 | gửi số nhà người nhận hiện tại của 1.3 (Task 626) |
| 30/11 | 2.3 | ví dụ tỉnh "TP. Hồ Chí Minh" | tên ngắn "Hồ Chí Minh" → 99001 "location [Hồ Chí Minh Phường Sài Gòn] not found"; tên đầy đủ "Thành phố Hồ Chí Minh" → 0 | dùng tên đầy đủ đọc từ 1.3 (Task 624) |
| 01/12 | 2.1, 1.2 | `collect_type` 2 (drop off) dùng được với mọi `service_type`; không nói hỏa tốc | hỏa tốc (`service_type` 2) + `collect_type` 2: 2.1 → `fail_list` 13051 `[-2001004][line collect ability not support][availableLaneCodeList is empty]`; 1.2 cùng dữ liệu → 13101 cùng thông điệp. `collect_type` 1 + khung 1.1 `service_type` 2 → tạo được (`VN269016248449LU`) | hỏa tốc luôn `collect_type` 1; chọn mang ra bưu cục + hỏa tốc → chặn `spx_instant_dropoff` (Task 629) |
| 30/11 | 1.2 | hỏa tốc "not support" COD | hỏa tốc COD 630.000 vẫn tạo được | theo tài liệu: chặn hỏa tốc có COD (QĐ-625-1) |
| 30/11 | 1.12 | không nói trạng thái gọi được | đơn 1001, operation 1 và 2 → 13404 "this order dont have reviewing status ticket" | không chặn trước; 13404 → từ chối (Task 618, 624) |
| 28/12 | 2.1 | cước theo cân nặng | HCM → Hà Nội: 0,5 kg không kích thước hay hộp 10×10×10 cm: 50.000đ; cùng 0,5 kg hộp 40×40×40: 90.000đ; 50×50×50 → `fail_list` 13051 "Weight=20834", tức cân quy đổi = thể tích ÷ 6000. 16 kg, cạnh 61 cm vẫn báo phí. COD, khai giá không đổi phí ở môi trường thử | luôn gửi kích thước lúc hỏi giá và lúc gửi; hãng từ chối thì hiện lỗi, không phí 0 (PR 11) |
| 28/12 | 2.1 | — | phản hồi có thêm `remote_area_fee`, `remark`, `exchange_service_fee`; `debug_msg` chép lại địa chỉ | không đọc, không log `debug_msg` |
| 28/12 | 1.3 | không nói mã chia | có `sort_code_info` {`r_first_sort_code` "104125", `r_third_sort_code` "", `return_first_sort_code` "Test RR pickup"}. Đối chiếu nhãn PDF thử: ô mã chia lớn, ô bên cạnh, mã dưới QR | `sortCode`, `zoneCode`, `returnSortCode` của vận đơn; đọc ở 1.2 lúc tạo, 1.3 bổ sung khi tra hành trình (PR 11) |
| — | 1.2 | mã chia để thẳng trong đơn (`r_first_sort_code`…) | chưa kiểm thật từ khi CRM đọc mã chia | đọc cả hai chỗ: thẳng trong đơn và `sort_code_info` |
| — | 2.3 | `deliver_post_code` "Y", "For VN: Optional" | chưa kiểm thật ca bỏ hẳn trường | gửi chuỗi rỗng |
| — | 1.2, 2.1 | `*_district` "Y (VN)" | 2.1, 1.2 với version 2 không quận chạy được (30/11); bỏ version → chưa kiểm thật ở 1.2 | luôn gửi version 2, không gửi quận |
| — | 1.2 | `deliver_state`/`deliver_city` chỉ bắt buộc khi tiêu chuẩn | chưa kiểm thật hỏa tốc thiếu tỉnh nhận | luôn gửi |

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

Task 625:
- (Đã rõ 01/12: hỏa tốc chưa áp dụng cho đơn ngoài sàn → CRM tắt, các câu hỏi hỏa tốc dưới đây chỉ cần khi bật lại.)
- Hỏa tốc có thu hộ (COD) được không? Tài liệu 1.2 ghi không hỗ trợ, môi trường thử vẫn tạo đơn hỏa tốc COD 630.000.
  Tới khi trả lời: CRM chặn hỏa tốc có COD.
- "Nội vùng" của hỏa tốc là cùng tỉnh hay vùng giao riêng của SPX? Có API hay tệp liệt kê vùng hỏa tốc không?
- `delivered_item_list` của 1.3 có ở mọi đơn đã giao (giao đủ cũng có) hay chỉ khi giao một phần? Có tin webhook riêng
  khi giao một phần không? Số tiền COD thực thu khi giao một phần đọc ở đâu (1.3 không có, 4.6 có
  `latest_actual_partial_delivery_fee` là phí)? `delivered_item_list` có điền cùng lúc với mốc 4001 không? Nếu điền
  sau: lần tra đầu đã ghi bước 4001 là `delivered`, lần tra sau cùng mã, cùng giờ bị coi là sự kiện trùng (khóa sự
  kiện: mã, trạng thái, thời điểm) nên không mở "Cần xem" — nhân viên ghi giao một phần bằng tay như cũ.
- (Đã rõ 01/12: SPX xác nhận đơn ngoài sàn giao một phần được.)
- Khi giao một phần, SPX thu COD theo `item_price` của món đã giao hay theo `cod_amount`? Phí ship khách trả (nằm trong
  COD, không chia vào món) xử lý thế nào?
- `item_id` do SPX sinh có cần gửi lại ở 1.11 không (CRM gửi lại đúng như 1.3 trả)?

Task 618:
- `allow_mutual_check` ("mutual check") là gì: người nhận được xem hàng, hay đồng kiểm cùng shipper? Có phí
  `mutual_check_service_fee`. Tới khi trả lời: CRM không gửi, "cho xem hàng" không hỗ trợ với SPX.
- (Đã rõ bằng gọi thật 30/11, Task 624) 1.11 cần `*_address_version = 2` dù tài liệu không ghi; đề nghị SPX bổ sung
  tài liệu 1.11 (cả việc không nhận `pickup_time` = 0 với đơn drop off).
- SĐT ở 1.11: bảng ghi "max length 9 digits" (912345678) nhưng ví dụ yêu cầu ghi `84987654321`; dạng nào đúng? Số
  1800/1900 10 chữ số sửa thế nào?
- 1.11 không có `vas_info`: sửa đơn có làm mất phí thu khi khách không nhận (`collect_fee_amount`) không? `voucher_code`
  có bị xóa không?
- Giới hạn "tối đa 3 lần sửa" và lỗi 10205/10206/13401 trong flowchart của 1.9 có áp cho 1.11 không? "before delivery"
  có gồm 2006 Delivering không? 5001 Pickup Failed có coi là "before Pickup" không?
- 1.12 gọi được ở trạng thái nào (chỉ khi có ticket "reviewing" của 4.5 — mã 13404 gợi ý vậy)? Đơn giao không được
  có vào 3001 On Hold không, và sau bao lâu tự chuyển 6001 nếu shop không xác nhận?
- Sau 1.11 thành công, nhãn cũ (1.5) còn dùng được không, hay phải lấy nhãn mới ngay?

Task 631 (hỏi SPX khi có tài liệu):
- API đối soát COD: tên endpoint, trường, lịch (SPX đối soát thứ 2, 4, 6; đang chờ hỗ trợ): **chưa rõ**.

Task 624:
- Nhãn 1.5 (in qua CRM, gọi thật 30/11): ô "Tiền thu Người nhận" để **trống** dù 1.3 của đơn trả `cod_amount` 660000
  và `cod_collection` 1. Nhãn có in tiền COD không, cần trường nào khác (vd. ở 1.2) để in? Tới khi trả lời: không sửa
  mã; kho kiểm tiền thu trên trang SPX.
- 2.3 đòi tên tỉnh đầy đủ ("Thành phố Hồ Chí Minh") trong khi tệp địa chỉ 5.1 chỉ có tên ngắn: có tệp/API trả tên đầy
  đủ không? (Đã rõ 30/11, Task 626: 2.3 **đòi** `deliver_detail_address` dù tài liệu ghi không bắt buộc.) Phí 2.3 có
  tính theo số nhà không, hay chỉ theo phường (CRM gửi số nhà hiện tại, không phải số nhà mới)?
- Quan hệ giữa `estimated_shipping_fee`, `basic_shipping_fee`, `address_adjustment_fee` (phí đổi địa chỉ đã gồm trong
  phí ship mới chưa)?

Task 129:

- Tệp địa chỉ của live (5.1) đã theo địa giới 2 cấp chưa (tiêu đề cột là gì)?
- Đơn vị của `edt_min`/`edt_max` (2.1) — chưa rõ nên `ExpectedDays = 0`.
- Mã lỗi giới hạn tần suất (nếu có).
- Webhook có gửi kèm header `app-id`, `timestamp`, `random-num` không (4.1 chỉ nói "giống request"; adapter đòi
  `timestamp`, `random-num`)? Có độ trễ/lặp lại khi CRM trả lỗi không?
- `awb_link` của live có cùng host với `https://spx.vn/` không (adapter chỉ tải từ host của `SPX_BASE_URL`)?
- `actual_shipping_fee` đã gồm phí COD, bảo hiểm, xem hàng chưa (adapter ghi nguyên số này làm phí thực tế)?
