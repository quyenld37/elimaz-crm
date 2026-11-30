# Task 625 — SPX hỏa tốc + giao một phần

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m3-van-chuyen.md` (task giao thêm của điều phối 30/11; chủ shop
30/11: "phải tích hợp thêm option này", "tích hợp tính năng này luôn, cho linh hoạt, bám sát docs API spx"). Gốc: main
2dff1c96 (đã có Task 622, 623); đã gộp main 2c3fe48e (Task 624) trước review. Loại việc (quy trình mục 3): A

Việc: (A) gói SPX Hỏa tốc (`service_type` 2): báo phí trả thêm dịch vụ hỏa tốc khi được, gửi hãng theo dịch vụ người
chọn, 1.1 khung lấy hàng theo đúng dịch vụ, chặn trước tùy chọn hỏa tốc không hỗ trợ. (B) Giao một phần
(`allow_partial_delivery`): tùy chọn gửi hãng (mặc định theo tài khoản, đổi từng đơn), gửi `item_list` từ dòng đơn,
phí giao một phần hiện trong báo phí, tin hãng "đã giao một phần" (1.3) đưa vận đơn vào "Cần xem" của luồng
"Ghi giao một phần" sẵn có (Task M3-26), không tự đổi tiền, tồn.

Tài liệu SPX (bản chép): 1.1, 1.2, 1.3, 1.11, 2.1, 2.2, 4.1, G-Order status code. Gọi thật của điều phối 30/11 21h (môi
trường thử) ghi ở prompt task: 1.1 hỏa tốc có khung riêng; 2.1 hỏa tốc HCM → HCM 15.000 đ, HCM → Hà Nội 13051; 1.2 hỏa
tốc mã dạng `VN263264942957BU`; 1.2 hỏa tốc có COD vẫn tạo được (mâu thuẫn tài liệu).

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences / grep): chỉ THÊM, không đổi chữ ký —
  `fulfillment.Options` thêm `PartialDelivery string` (`""` theo tài khoản/không, `allow`, `deny`); mọi chỗ dựng
  `Options{…}` có tên trường nên không gãy (grep `Options{`: `quote_command.go` quoteOptions.options,
  `handlers_carrier_accounts.go` carrierOptionsIn, adapter fake, carriertest fixtures, test); chuyển kiểu
  `optionsDoc(o)`/`Options(d)` ở `accounts.go` bắt buộc `optionsDoc` thêm cùng trường (cùng thứ tự).
  `fulfillment.Capabilities` thêm `PartialDelivery bool` (chỉ SPX khai true). `fulfillment.CreateRequest` thêm
  `Items []ParcelItem`; kiểu mới `fulfillment.ParcelItem` (tên, gam mỗi món, giá mỗi món, số lượng).
  `fulfillment.QuoteRow` thêm `PartialDeliveryFee *int64`. `fulfillment.QuoteResult` thêm `Express bool` (hỏa tốc;
  `webOptions` của báo phí website bỏ dòng Express — QĐ-625-9; Tự gửi hãng không đổi: `DispatchQuoteFrom` lấy dịch vụ
  đầu tiên = tiêu chuẩn khi không chỉ định). Sentinel mới `fulfillment.ErrItemWeightMissing` (bọc cùng
  `ErrShipInvalid` để Tự gửi hãng coi là "từ chối" như mọi lỗi dữ liệu gửi). `InputHash` giữ chuỗi cũ khi
  `PartialDelivery` rỗng (chỉ nối `|pd=…` khi có) → báo phí cũ còn hạn không bị coi là cũ sau khi gộp.
- Gói phụ thuộc ngược (go list): gói nhập `internal/modules/fulfillment`: cmd/crm, adapters/carrier (+best,
  carriertest, fake, manual, spx, spxtest, vtp, vtptest), httpapi, httpapi/web, cash (+formats, statement),
  fulfillment/internal/carriers/fake, testkit/codtest, testkit/shiptest, wiring/webcache, tools/fakecarrier/server,
  tools/loadkit — chỉ biên dịch lại. Gói nhập `adapters/carrier/spx`: adapters/carrier (registry).
- Operation OpenAPI bị chạm, oasdiff: chỉ thêm trường tùy chọn — `CarrierOptions.partialDelivery` (enum allow, deny;
  dùng ở createShipment, requestShippingQuotes, tài khoản hãng tạo/sửa/đọc), `CarrierCapabilities.partialDelivery`,
  `ShippingQuote.partialDeliveryFee` (Money, chỉ khi > 0); mã lỗi mới `item_weight_missing` (422) vào `x-error-codes`
  của `Error`. Không đổi trường cũ (oasdiff không có thay đổi phá vỡ).
- Chỗ dùng trên màn hình: `console/src/screens/shipping/SendForm.tsx` (ô "Giao một phần" cạnh "Cho xem hàng"),
  `QuoteTable.tsx` (dòng phụ "phí giao một phần …"), `console/src/screens/carriers/CarrierAccountForm.tsx` (mặc định
  của tài khoản, chỉ hãng có khả năng `partialDelivery`), `console/src/app/errors.ts` (câu cho `item_weight_missing`).
  Dòng hỏa tốc hiện tự nhiên là một dòng nữa của bảng so phí (QuoteTable đã một dòng mỗi dịch vụ, khóa
  "tài khoản|dịch vụ"; gửi hãng đã gửi `service` của dòng chọn) — không đổi cách chọn.
- Câu sqlc, bảng, pha migration: không migration, không bảng mới. Câu mới `queries/fulfillment/variant_weights.sql`
  `VariantWeights` (đọc `catalog.variants_v.weight_grams` theo người bán + danh sách biến thể) — fulfillment không được
  nhập gói catalog (tests/arch moduleCalls: fulfillment chỉ gọi order) nên đọc view công bố theo ngoại lệ
  `viewReadExceptions` (thêm `catalog.variants_v` cho fulfillment, ghi lý do ở cột "Mốc đọc" của `docs/views.md`) —
  QĐ-625-6. `ListQuotes` thêm một cột đọc `partial_delivery_fee` từ `fee_breakdown` đã lưu (jsonb có sẵn). Danh sách
  món gửi hãng lưu cùng bản chụp tùy chọn của vận đơn (cột `shipments.options` jsonb có sẵn, khóa `items`), không cột mới.
- Test sẽ chạy (lẻ, -run): adapter SPX `TestInstant*`, `TestPartial*` (tệp mới `instant_partial_test.go`) và các test
  SPX cũ chạm `newOrder`/Quote/Create — gói spx nhỏ, chạy cả gói (cả adapters/carrier/...); fulfillment
  `TestShip_PartialItems`, `TestShip_PartialItemsUnsupportedCarrier`, `TestListQuotes_PartialDeliveryFee` (tệp mới
  `ship_items_test.go`), `TestQuoteForWeb_SkipsExpress`, `TestQuoteForWeb_PreferredAndTimeout`; httpapi
  `TestDomainErrorSnapshot*`, `TestErrorCodes_DeclaredInContract`;
  console vitest `src/screens/shipping/`, `src/screens/carriers/`, `src/app/errors.test.ts`; tsc, eslint tệp sửa;
  ci-task một lần (cả gói fulfillment, httpapi, spx và gói phụ thuộc; test kiến trúc).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (không có gì về danh
  sách món gửi hãng, khối lượng biến thể); grep `weight_grams` (chỉ catalog, webcatalog, fulfillment kiện); grep
  `item_list` (spx/update.go `detailItem` của 1.3/1.11 — dạng đọc lại nguyên văn `json.Number`, khác dạng gửi của 1.2);
  `catalog.VariantsForSale` (không có cân nặng, và fulfillment không được nhập catalog); `QuoteParcel` (số món);
  `fee_breakdown` (đã lưu phí `partial_delivery` từ Task 129 `feeOrder.breakdown`); anomaly `partial_reported` và
  `CanonPartiallyDelivered` (shipstate, Task M3-26) — luồng "Cần xem" + "Ghi giao một phần" sẵn có.
- Dùng lại / viết mới vì: dùng lại `newOrder`/`checkParcel`/`rejected` (spx), `pickupWindow` (thêm tham số dịch vụ),
  `feeOrder.breakdown` (phí giao một phần đã có), `CanonPartiallyDelivered` → anomaly `partial_reported` có sẵn (không
  thêm luồng mới), `shipments.options` jsonb (bản chụp lúc Ship). Viết mới: `shipItems` (dòng đơn → món gửi hãng, chia
  giá sau giảm cho từng món, phần lẻ dồn vào một dòng tách để tổng khớp đúng tiền dòng) — luật riêng của gửi hãng;
  `spx.itemList` (dạng 1.2: gam và giá là chuỗi); `partialDelivered` (đọc `delivered_item_list` của 1.3).
  `detailItem` của update.go không dùng lại cho 1.2 vì là bản sao nguyên văn 1.3 để gửi lại 1.11 (json.Number, có
  `item_picture` rỗng) — hai lý do thay đổi khác nhau.

## Soát thiết kế

- 5.1 Chủ dữ liệu: món gửi hãng là bản chụp của vận đơn (fulfillment, cột options của `fulfillment.shipments`).
  Cân nặng biến thể thuộc catalog — chỉ đọc. Không bảng mới.
- 5.2 Không ghi bảng module khác: không.
- 5.3 Đọc module khác: dòng đơn qua `order.Get` (public API, đã dùng ở Ship); cân nặng qua view công bố
  `catalog.variants_v` (ngoại lệ chỉ-đọc-view có ghi lý do, như `customer.customers_v` của Task 581).
- 5.4 Nguyên tử: món dựng trong cùng transaction Ship (đơn đã khóa nhóm 7) rồi ghi cùng dòng vận đơn.
- 5.5, 5.6 Gọi ra ngoài: không đổi đường — vẫn qua lệnh `command.shipping.create` (in_doubt, tra theo mã CRM) và
  `command.shipping.quote` (chỉ đọc). Báo phí gọi 2.1 tối đa hai lần (tiêu chuẩn, rồi hỏa tốc) trong cùng hạn 10 s
  của một lần báo phí; hỏa tốc lỗi (13051 khác vùng hay lỗi khác) chỉ bỏ dòng hỏa tốc, không làm hỏng dòng tiêu chuẩn.
- 5.7 Tenant: câu `VariantWeights` chạy trong tx Ship (đã `tenancy.WithTenant`/WriteTx), lọc thêm `seller_id`.
- 5.8 HTTP mỏng: handler chỉ đổi `partialDelivery` ↔ Options; lỗi đổi ở `errors_fulfillment.go`.
- 5.9 Đường ghi: không thêm đường ghi; createShipment, requestShippingQuotes, tài khoản hãng đã có Idempotency-Key và
  `x-permission`.
- 5.10 Valkey: không áp dụng.
- 5.11 Thư viện: không thêm.
- 5.12 Mẫu: adapter theo `internal/adapters/carrier/spx` sẵn có; máy chủ giả spxtest nói đúng dây.
- 6.1–6.5 Đồng thời, khóa: không có khóa mới; câu đọc cân nặng không khóa (bản chụp lúc gửi; đổi cân nặng sau đó không
  ảnh hưởng vận đơn đã tạo). Ship chạy lại trong RetryTx: `items` gán lại mỗi lần (shipPlan dựng mới).
- 6.6–6.9 Việc nền: không đổi lịch thử, hạn giờ. Báo phí: hai lời gọi tuần tự dùng chung ctx có hạn của lệnh.
- 6.10 Tiền: `int64` đồng. Giá món = tiền dòng sau mọi giảm (`net_amount`) chia số lượng; phần lẻ tách thành dòng thứ
  hai (giá +1 đ) để tổng giá món = tổng `net_amount` đúng từng đồng. COD không đổi. Giao một phần: CRM không tự trừ
  tiền/tồn theo hãng (B10, Q-15): tin hãng chỉ mở "Cần xem" `partial_reported`; người có `fulfillment.correct` ghi.
  Hỏa tốc: chặn trước COD > 0, cho thử, thu phí khi từ chối, giao một phần (tài liệu "instant service not support")
  — QĐ-625-1.
- 6.11 Quy luật: không thêm vùng rủi ro cao mới (adapter, area_create không thuộc HIGH_RISK_DIRS).
- 6.12 Dữ liệu cá nhân: `item_list` chỉ có tên hàng, gam, giá, số lượng; 1.3 chỉ đọc `item_quantity` và
  `allow_partial_delivery` (không đọc tên, SĐT, địa chỉ). Payload lệnh báo phí thêm `partialDelivery` (không có dữ
  liệu cá nhân).
- 6.13 Quyền: không đổi quyền (fulfillment.ship, fulfillment.quote, carrier account quyền cũ).

## Quyết định thay chủ shop

- **QĐ-625-1 (hỏa tốc có COD):** tài liệu 1.2/1.6 ghi hỏa tốc không hỗ trợ `cod_collection`, `allow_try_on`,
  `allow_mutual_check`, `allow_partial_delivery`, `voucher_code`, `vas_types`; môi trường thử vẫn tạo được đơn hỏa tốc
  COD 630.000 (1.3 lưu cod). Chọn theo tài liệu: CRM chặn trước (không gọi mạng) với lỗi tiếng Việt `spx_instant_cod`,
  `spx_instant_option`; báo phí không hỏi hỏa tốc khi đơn có COD hay các tùy chọn đó (chỉ trả dòng tiêu chuẩn). Vì
  sao: tiền COD là vùng rủi ro (hãng có thể không thu ở thật dù thử nhận), dễ đảo (bỏ một điều kiện). Phương án khác:
  tin môi trường thử, cho gửi hỏa tốc COD. Câu hỏi cho SPX ghi ở `docs/carriers/spx.md`.
- **QĐ-625-2 (báo phí hai dịch vụ):** `Quote` không chỉ định dịch vụ → gọi 2.1 tiêu chuẩn rồi 2.1 hỏa tốc (một đơn mỗi
  lô như cũ); hỏa tốc lỗi bất kỳ (13051 khác vùng, quá giờ, hãng bận) → chỉ bỏ dòng hỏa tốc. Tiêu chuẩn lỗi → lỗi như
  cũ (không hỏi hỏa tốc). Lần hỏi hỏa tốc có hạn con bằng nửa thời gian còn lại tới hạn của bên gọi (còn < 200 ms
  thì bỏ hỏi) để hỏa tốc treo không làm quá hạn cả lần báo phí (reviewer lượt 1). Chỉ định "2" → chỉ hỏa tốc (lỗi trả như thường). Không tự kiểm cùng tỉnh trước (SPX quyết
  "nội vùng"; tài liệu không định nghĩa vùng). Phương án khác: một lô hai đơn (tài liệu không nói cách khớp đơn khi
  không có order_id ở 2.1) — bỏ.
- **QĐ-625-3 (tùy chọn giao một phần ba giá trị):** `partialDelivery` là chuỗi `allow`/`deny` (không phải bool) vì
  luật có sẵn "có một ô tùy chọn thì bỏ toàn bộ mặc định của tài khoản" so `Options` với giá trị rỗng: bool false
  không phân biệt được "không giao một phần" với "theo tài khoản", nên đơn không tắt được khi tài khoản bật sẵn. Giống
  `inspection` = `none`. Phương án khác: đổi luật mặc định sang "có gửi khối options" — đụng mọi hãng, bỏ.
- **QĐ-625-4 (giá từng món):** `item_price` = tiền dòng sau mọi giảm (`net_amount`: giảm dòng + phân bổ giảm đơn) chia
  số lượng; lẻ đồng → tách dòng thành hai món cùng tên (q − r món giá g, r món giá g + 1) để tổng khớp đúng. Luôn gửi
  `item_price` (1.2 ghi Y; 1.11 ghi chỉ bắt buộc khi giao một phần + COD). Đơn không COD vẫn gửi giá (vô hại; khai
  giá trị). Phí ship khách trả không chia vào món (COD gồm phí ship): ghi câu hỏi cho SPX.
- **QĐ-625-5 (khối lượng món):** gam mỗi món = `catalog.variants_v.weight_grams` của biến thể dòng đơn; thiếu (NULL)
  → Ship trả 422 `item_weight_missing`, không đoán (không dùng "gam mỗi món mặc định" của cài đặt). Chỉ dựng danh sách
  món khi tùy chọn là `allow` và hãng khai `Capabilities.PartialDelivery` (hãng khác không bị chặn vì thiếu cân nặng).
- **QĐ-625-6 (đọc cân nặng qua view):** fulfillment không được nhập gói catalog (bảng "Được gọi" của 04 mục 3: chỉ
  order). Chọn thêm `catalog.variants_v` vào ngoại lệ chỉ-đọc-view của fulfillment (cùng cơ chế Task 581) thay vì sửa
  bảng module được gọi của spec. Dễ đảo: bỏ một dòng ngoại lệ + một câu sqlc.
- **QĐ-625-7 (tin hãng giao một phần):** tài liệu 1.3 có `parcel_info.delivered_item_list` (không mô tả nghĩa),
  `allow_partial_delivery`; 4.1 không có danh sách món; bảng mã trạng thái không có mã "giao một phần". Chọn: khi 1.3
  trả đơn `allow_partial_delivery` = 1, trạng thái 4001, `delivered_item_list` không rỗng và tổng số lượng đã giao <
  tổng số lượng `item_list` → bước 4001 của hành trình đổi thành `partially_delivered` (shipstate mở "Cần xem"
  `partial_reported`, không tự trừ tồn, tiền). `delivered_item_list` rỗng → coi như giao đủ như cũ (không đoán). Webhook
  4.1 chỉ là tín hiệu tra lại (B10) nên đi cùng đường 1.3. Câu hỏi cho SPX ghi ở docs.
- **QĐ-625-9 (hỏa tốc không lên website):** báo phí cho website (khách tự chọn hãng, `QuoteForWeb`) bỏ dòng hỏa tốc
  (`QuoteResult.Express`). Vì sao: lựa chọn trên web chỉ có tên hãng + phí (không có tên dịch vụ), hỏa tốc rẻ hơn sẽ
  lên đầu và khách thấy hai dòng "SPX" khó phân biệt; đổi thứ khách thấy cần mockup duyệt (luật website). Hỏa tốc chỉ
  do nhân viên chọn trên CRM. Dễ đảo: bỏ một điều kiện trong `webOptions`. Phương án khác: thêm tên dịch vụ vào lựa chọn
  web (đổi hợp đồng web, storefront) — để task riêng khi chủ shop muốn.
- **QĐ-625-8 (mã vận đơn hỏa tốc):** mã dạng `VN…BU` — đã soát: mã CRM không giả định tiền tố "SPX" ở mã chạy thật
  (grep `SPX` trong internal, console: chỉ test cũ kiểm `SPXVN` của dịch vụ tiêu chuẩn); spxtest trả `VN…BU` cho
  hỏa tốc.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Báo phí nội vùng không COD: 2 dòng (tiêu chuẩn 32.400, hỏa tốc 15.000, Express), 2.1 gửi service_type 1 rồi 2 | `TestInstantQuoteSameRegion` | `go test -count=1 ./internal/adapters/carrier/...` | `ok elimaz.com.vn/crm/internal/adapters/carrier/spx 7.563s` |
| Khác vùng: 13051 chỉ bỏ hỏa tốc; chỉ định "2" → `spx_13051`; hỏa tốc 503 → chỉ bỏ hỏa tốc; tiêu chuẩn lỗi → lỗi, không hỏi hỏa tốc | `TestInstantQuoteOtherRegion` | như trên | ok |
| Hỏa tốc + COD/cho thử/phí từ chối/giao một phần: báo phí chỉ tiêu chuẩn (1 lần gọi); chỉ định 2 hay tạo → `spx_instant_cod`/`spx_instant_option` trước mạng; dịch vụ "3" → `spx_service` | `TestInstantUnsupportedOptions` | như trên | ok |
| Tạo hỏa tốc: 1.1 service_type 2, 1.2 service_type 2, mã `^VN\d{12}BU$`, tra 1.3 được; tiêu chuẩn 1.1 service_type 1 | `TestInstantCreate` | như trên | ok |
| Giao một phần: 2.1 allow_partial_delivery 1, phí partial 3.000 vào Breakdown; 1.2 item_list (tên, gam chuỗi, giá chuỗi, số lượng); deny/rỗng không gửi | `TestPartialDeliveryCreate` | như trên | ok |
| Món thiếu/sai (5 ca) → `spx_partial_items`; giá trị lạ → `spx_partial_delivery`; không gọi mạng | `TestPartialDeliveryRejected` | như trên | ok |
| 1.3: 4001 + delivered 2/3 → partially_delivered; đủ 3/3 hay rỗng → delivered; đơn không bật → delivered | `TestPartialDeliveryTrack` | như trên | ok |
| Capabilities.PartialDelivery của SPX | `TestPartialDeliveryCapability` | như trên | ok |
| Ship: chưa cân nặng → ErrItemWeightMissing + ErrShipInvalid, 0 vận đơn; có cân nặng → lệnh tạo nhận [1×249.999, 2×250.000] (net 749.999); không bật → không món; mặc định tài khoản allow áp, đơn deny thắng | `TestShip_PartialItems` | `go test -race -count=1 -run '^(TestShip_PartialItems\|TestShip_PartialItemsUnsupportedCarrier)$' ./internal/modules/fulfillment/` | `ok elimaz.com.vn/crm/internal/modules/fulfillment 2.139s` |
| Hãng không nhận giao một phần: allow không đòi cân nặng | `TestShip_PartialItemsUnsupportedCarrier` | như trên | ok |
| ListQuotes: phí giao một phần 3.000 có; 0 → nil | `TestListQuotes_PartialDeliveryFee` | `go test -race -count=1 -run '^(TestListQuotes_PartialDeliveryFee)$' ./internal/modules/fulfillment/` | `ok … 2.187s` |
| Website bỏ dòng hỏa tốc (Express) dù rẻ hơn | `TestQuoteForWeb_SkipsExpress` | `go test -race -count=1 -run '^(TestQuoteForWeb_SkipsExpress\|TestQuoteForWeb_PreferredAndTimeout)$' ./internal/modules/fulfillment/` | `ok … 5.221s` |
| `item_weight_missing` 422, khai trong hợp đồng | `TestDomainErrorSnapshot*`, `TestErrorCodes_DeclaredInContract` | `go test -count=1 -run '^(TestDomainErrorSnapshot\|TestDomainErrorSnapshot_TableMembership\|TestDomainErrorSnapshot_Order\|TestErrorCodes_DeclaredInContract)$' ./internal/httpapi/` | `ok elimaz.com.vn/crm/internal/httpapi 0.880s` |
| Màn: ô Giao một phần (allow/deny gửi đúng, bỏ mặc định tài khoản), dòng SPX Hỏa tốc chọn được + gửi service 2, "gồm phí giao một phần 3.000 ₫"; toParams 3 ca; hộp thêm tài khoản SPX API có ô mặc định → defaultOptions.partialDelivery allow, VTP không có ô; câu tiếng Việt cho mã mới | ShippingPanel.test.tsx (2 ca mới + 1 ca sửa đếm ô "Theo tài khoản"), SendForm.test.ts, CarrierAccountsPage.test.tsx, errors.test.ts | `npx vitest run src/screens/shipping/ src/app/errors.test.ts src/screens/carriers/` | `Test Files 10 passed (10) Tests 153 passed (153)` |
| Sau gộp main 2c3fe48e (Task 624; xung đột `Capabilities` và `spx.capabilities` giữ cả `AddressFee` lẫn `PartialDelivery`; `make gen` lại): adapter, test lẻ fulfillment/httpapi, màn | như trên | `go test -count=1 ./internal/adapters/carrier/spx/...`; `-run` 4 test fulfillment; 4 test httpapi; `npx vitest run src/screens/shipping/ src/app/errors.test.ts src/screens/carriers/`; tsc; eslint | `ok …/spx 7.611s`; `ok …/fulfillment 3.927s`; `ok …/httpapi 0.755s`; `Test Files 11 passed (11) Tests 160 passed (160)`; TSC-OK; ESLINT-OK |
| Sửa sau review lượt 1: hỏa tốc treo không kéo cả lần báo phí qua hạn của bên gọi (hạn con = nửa thời gian còn lại, còn < 200 ms thì không hỏi hỏa tốc); spxtest `SetInstantMode(ModeTimeoutAfterSend)` treo riêng 2.1 hỏa tốc | `TestInstantQuoteOtherRegion` (ca "hỏa tốc treo": hạn bên gọi 1 s, đòi 1 dòng tiêu chuẩn, không lỗi, `ctx.Err()` nil) | `go test -count=1 -race -run '^TestInstant' ./internal/adapters/carrier/spx/`; đảo tạm hạn con = cả thời gian còn lại; `go test -count=1 ./internal/adapters/carrier/spx/...` | xanh `ok …/spx 2.281s` (ca 0.52 s); khi đảo: `instant_partial_test.go:113: hỏa tốc treo = [{Service:1 …}] <nil>, quá hạn bên gọi: context deadline exceeded` FAIL; cả gói `ok …/spx 8.153s` |
| Cổng kiểm sau sửa review (bản cuối đã stage) | ci-task (CRM_CI_RUNNER=github) | run GitHub 46461784678 | `REMOTE-TEST XANH`, `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh 2c3fe48e…)`; static, plan, test (1)–(6) success |
| Cổng kiểm của task (cổng tĩnh + test gói đổi và phụ thuộc, -race cho spx, httpapi, fulfillment) trên bản đã gộp | `scripts/agent/ci-task.sh` (CRM_CI_RUNNER=github) | run GitHub 46456533043, commit tạm 20f8be7e (tree 19aec4bf) | plan, static, test (1)–(6) success. Lượt đầu test (5) đỏ một ca đo kế hoạch truy vấn của `cash` (`TestListDiscrepancies_OpenRemainderReadsFlagged`: "đọc 1034 dòng, muốn ≤ 51") — gói cash và migration của nó task không đổi, ca này xanh ở lượt trước (run 46451712731) trên cùng mã task; chạy lại job đỏ (`gh run rerun --failed`) → success. Tiến trình ci-task trên máy bị dừng do hết hạn nền nên không in dòng `CI-TASK`, kết quả đọc thẳng bằng `gh run view`. |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Phần fulfillment (ship_items.go) viết mã trước rồi mới viết test `TestShip_PartialItems` (adapter SPX thì test đỏ
  trước). Test đã kiểm cả ca lỗi và ca lẻ đồng.
- Thêm QĐ-625-9 (hỏa tốc không lên website) — không có trong prompt, phát hiện khi soát chỗ dùng `Quote`.

## E2E viết sẵn, chưa chạy

(không có — chủ shop 28/11: không Playwright; không có ca tests/e2e trong phạm vi task)

## Việc phát hiện thêm

- Màn hình chưa có chỗ sửa tùy chọn mặc định (`defaultOptions`) của tài khoản hãng đã tạo (chỉ đặt lúc thêm tài khoản;
  có sẵn từ trước). Tài khoản SPX đang có muốn bật "giao một phần" mặc định phải tạo lại hay chọn từng đơn.
- Lựa chọn hãng trên website chỉ có tên hãng + phí (không có tên dịch vụ): muốn bán hỏa tốc trên web cần task riêng
  (QĐ-625-9).
- Câu hỏi cho SPX (hỏa tốc COD, vùng hỏa tốc, `delivered_item_list`, COD khi giao một phần) ghi ở
  `docs/carriers/spx.md` mục "Câu hỏi còn mở".
- `cash` `TestListDiscrepancies_OpenRemainderReadsFlagged` (đo kế hoạch truy vấn, Task 613) đỏ ngẫu nhiên một lần ở bể
  GitHub (planner chọn nhánh đọc 1034 dòng), chạy lại xanh — có thể không ổn định theo thống kê; cần task riêng.
- Nhánh tạm `ci/task-625` trên GitHub còn lại (ci-task bị dừng trước bước tự xóa; hook chặn push xóa nhánh): điều phối
  viên xóa khi tiện.

## Reviewer

Kết luận: ĐẠT (bản đã gộp main 2c3fe48e; hai lượt theo nhóm tệp).

- Lượt Go/hợp đồng/SQL: lần 1 CẦN SỬA — hỏa tốc treo tới hạn làm `quoteOne` (fulfillment/quote.go) coi cả lần báo
  phí là quá giờ, mất dòng tiêu chuẩn (web 3 s, Tự gửi hãng 5 s). Đã sửa (hạn con `instantCtx`, test "hỏa tốc treo"
  đỏ khi đảo, xanh khi sửa); lần 2 ĐẠT. Ghi chú không bắt buộc đã xử lý: câu hỏi SPX về `delivered_item_list` điền sau
  mốc 4001 (khóa sự kiện trùng) ghi vào docs/carriers/spx.md. Không sửa: `shipRefused` liệt kê thừa
  `ErrItemWeightMissing` (vô hại); hãng khác nhận `partialDelivery=allow` thì bỏ qua (màn chỉ hiện ô cho SPX).
  Tệp đã đọc: spx/{adapter,create,errors,lookup,order,quote,track,instant_partial_test,adapter_test,spxtest/server}.go;
  fulfillment/{accounts,adapter,area_create,auto_dispatch_run,create_shipment,credentials,errors,quote_command,
  quote_request,types,webcarriers,webcarriers_test,ship_items,ship_items_test}.go, internal/store/{quotes,
  variant_weights}.sql.go (+ quote.go, auto_dispatch_eval.go, refresh_status.go, dispatch_reviews.go để đối chiếu);
  httpapi/{errors_fulfillment,errors_snapshot_test,handlers_carrier_accounts,handlers_quotes}.go; openapi.yaml,
  queries/fulfillment/{quotes,variant_weights}.sql, tests/arch/sqlusage_test.go, docs/views.md; tài liệu SPX 1.1–2.1.
- Lượt màn hình + tài liệu: ĐẠT, không phát hiện phải sửa. Ghi chú không bắt buộc (để lại): ô chọn/ô tích mới viết
  `<select>`/`<input type=checkbox>` như các ô bên cạnh của cùng form thay vì `ui/Select`, `ui/Checkbox` (dọn chung cả
  form, lint không chặn); `PARTIAL_DELIVERY_CARRIERS = {"spx"}` cố định vì hộp thêm tài khoản chưa có capabilities;
  hai nút gửi SPX chỉ khác phí. Tệp đã đọc hết: console/src/screens/shipping/{SendForm.tsx,SendForm.test.ts,
  QuoteTable.tsx}, carriers/CarrierAccountForm.tsx; phần diff của ShippingPanel.test.tsx, CarrierAccountsPage.test.tsx,
  app/errors.ts, api/types.gen.ts, docs/carriers/spx.md, docs/views.md.
