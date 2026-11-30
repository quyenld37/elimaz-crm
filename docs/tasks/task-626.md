# Task 626 — SPX soát trường bắt buộc + sửa 2.3

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m3-van-chuyen.md` (giao trực tiếp bởi điều phối 30/11, sau Task 625). Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có. Chỉ đổi ký hiệu không xuất của gói `spx`
  (`senderInfo`, `deliverInfo`, `fulfillmentInfo`, `parcelInfo` bỏ trường chỉ 1.2 dùng; kiểu mới cho thân 1.2;
  `addressFeeBody` thêm `deliver_detail_address`; `complete`, `detail`, `confirm`, `LookupByCode` chặn thiếu trường) và
  của `spxtest` (bảng trường bắt buộc mới, chưa xuất; hàm công khai của `spxtest.Server` giữ nguyên chữ ký).
- Gói phụ thuộc ngược (go list): `internal/adapters/carrier` (registry nhập `spx`), `cmd/crm` (qua registry); `spxtest`
  chỉ được test của `spx` và `carrier` nhập.
- Operation OpenAPI bị chạm, oasdiff: không.
- Chỗ dùng trên màn hình: không đổi mã màn; lỗi mới `spx_missing_field` đi qua đường lỗi hãng sẵn có (câu tiếng Việt
  trong lỗi, như `spx_partial_items`).
- Câu sqlc, bảng, pha migration: không.
- Test sẽ chạy: `go test -race -run` từng test lẻ của `internal/adapters/carrier/spx/` (mới: `TestRequiredFieldsFake`, `TestRequiredFieldsConditional`, `TestRequiredFieldsEnvelope`,
  `TestEstimateAddressFeeDetail`, `TestCreateRequiredFields`, `TestUpdateRequiredFields`, `TestEmptyTrackingBlocked`; sửa:
  `TestEstimateAddressFee`); cả gói `spx` + `carrier` ở ci-task.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` không có bộ kiểm "trường
  bắt buộc" JSON; trong gói đã có `rejected`, `notSent`, `complete` (1.11), `itemList`, `phone`/`phone9`, mẫu
  `updateMandatory`/`hasAll` của spxtest.
- Dùng lại / viết mới vì: dùng lại `rejected` (lỗi tiếng Việt), `notSent(codeIncomplete)` (1.3 trả thiếu), mẹo
  "trường nông che trường nhúng" của `updateSender` cho thân 1.2. Máy giả: thay `updateMandatory`/`hasAll`/`districtOK`
  và các kiểm rời rạc của create/addressFee bằng một bảng trường bắt buộc chung cho mọi API (một chỗ, đối chiếu thẳng
  với tài liệu) — xóa cách cũ, không giữ song song.

## Soát thiết kế

- 5.1–5.4 Chủ dữ liệu, ghi, đọc module khác, nguyên tử: không áp dụng (chỉ adapter hãng, không database).
- 5.5, 5.6 Gọi ra ngoài: không đổi đường lệnh. Mọi chặn mới đều TRƯỚC khi gọi mạng: lỗi dữ liệu CRM → từ chối
  (`spx_missing_field`, không gửi lại); dữ liệu 1.3 thiếu → chưa gửi (`spx_detail_incomplete`, lệnh thử lại như 1.11).
- 5.7 Tenant: không áp dụng. 5.8 HTTP: không đổi. 5.9 Đường ghi: không thêm. 5.10 Valkey: không áp dụng.
- 5.11 Thư viện: không thêm. 5.12 Mẫu: theo adapter `spx` sẵn có.
- 6.1–6.9 Đồng thời, khóa, việc nền: không áp dụng (không khóa, không lịch mới).
- 6.10 Tiền: không đổi kiểu (`cod_amount`, `express_insured_value` int64 đồng = integer VN của tài liệu; `item_price`
  chuỗi).
- 6.11 Quy luật: không chạm vùng rủi ro cao.
- 6.12 Dữ liệu cá nhân: 2.3 nay gửi `deliver_detail_address` = số nhà người nhận HIỆN TẠI đọc từ 1.3 của chính đơn
  (SPX đã có), không phải số nhà mới; không lưu vào bảng ước tính (giữ luật QĐ-624). Lỗi mới chỉ nêu tên trường,
  không chứa giá trị.
- 6.13 Quyền: không đổi.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Máy giả từ chối thiếu/null/""/[] của MỌI trường bắt buộc của 11 API có thân (bảng ở docs) bằng đúng tên trường; thân đủ thì qua | `TestRequiredFieldsFake` | `go test -race -count=1 -run '^(TestRequiredFieldsFake\|TestRequiredFieldsConditional\|TestRequiredFieldsEnvelope)$' ./internal/adapters/carrier/spx/spxtest/` | `--- PASS: TestRequiredFieldsFake` |
| Trường có điều kiện (COD, pickup, hỏa tốc, giao một phần, version 2 ↔ quận, 0 là giá trị, trường N không bị đòi) — 13 ca | `TestRequiredFieldsConditional` | như trên | `--- PASS` |
| Qua HTTP: 11001 + message "deliver_detail_address can not be null or empty", không tạo đơn | `TestRequiredFieldsEnvelope` | như trên | `--- PASS` |
| 2.3 gửi `sender_detail_address` và `deliver_detail_address` = số nhà hiện tại của 1.3 (không phải số nhà mới); 1.3 thiếu số nhà gửi/nhận, tỉnh, phường gửi (4 ca) → `spx_detail_incomplete`, không gọi 2.3 | `TestEstimateAddressFeeDetail`, `TestEstimateAddressFee` (sửa) | `go test -race -count=1 -run '^(TestEstimateAddressFee\|TestEstimateAddressFeeErrors\|TestEstimateAddressFeeDetail\|TestCreateRequiredFields\|TestUpdateRequiredFields\|TestEmptyTrackingBlocked)$' ./internal/adapters/carrier/spx/` | `--- PASS` (cả 6) |
| 1.2: tên/địa chỉ chi tiết người gửi, người nhận rỗng (4 ca) → `spx_missing_field`, 0 lời gọi mạng; đơn đủ tạo được qua máy giả chặt | `TestCreateRequiredFields` | như trên | `--- PASS` |
| 1.11: số nhà mới rỗng → `spx_missing_field`, không gọi gì (cả 1.3); 1.3 thiếu tên nhận, bảo hiểm, số món, SĐT gửi, SĐT nhận (5 ca; SĐT thiếu không bị coi là SĐT sai) → `spx_detail_incomplete`; 0 lời gọi 1.11 | `TestUpdateRequiredFields` | như trên | `--- PASS` |
| Mã rỗng ở 1.12 (giao lại, hoàn), 1.3 trước 1.11/2.3, tra theo mã CRM (5 ca) → `spx_no_tracking`, 0 lời gọi | `TestEmptyTrackingBlocked` | như trên | `--- PASS` |
| Test cũ của gói spx, spxtest, carrier, carriertest vẫn qua với máy giả chặt hơn | cả gói | `go test -count=1 ./internal/adapters/carrier/spx/... ./internal/adapters/carrier/ ./internal/adapters/carrier/carriertest/` | `ok` ×4 |
| Bảng trường bắt buộc + mục "Khác tài liệu (đã gọi thật)" | — (tài liệu) | `docs/carriers/spx.md` mục "Trường bắt buộc từng API", "Khác tài liệu (đã gọi thật)" | có |

## Test bị xóa hoặc tắt

- `TestEstimateAddressFee` (`estimate_test.go`): assertion "2.3 không gửi `deliver_detail_address`" đảo thành "phải
  gửi đúng số nhà hiện tại của 1.3" — đổi hành vi có chủ đích (SPX thật trả 11001 khi thiếu, 30/11), không nới.
  Guard "không gửi số nhà, SĐT, tên MỚI" của `lastAddressFee` giữ nguyên.

## Khác kế hoạch

- Máy giả: bỏ `updateMandatory`, `hasAll`, `districtOK` và các kiểm rời ở `create`, `addressFee`; thay bằng một bảng
  chung `spxtest/required.go` (xóa cách cũ, không giữ song song).
- Thêm chặn mã rỗng ở 2.2 (`actualFee`: không gọi khi 1.3 chưa có mã SPX) — chưa có test riêng (máy giả 1.3 luôn trả mã).

## Quyết định thay chủ shop

- **QĐ-626-1 (2.3 gửi số nhà nào):** `deliver_detail_address` = số nhà người nhận HIỆN TẠI đọc từ 1.3 của chính đơn
  (đúng chỉ dẫn của điều phối 30/11), `sender_detail_address` cũng từ 1.3. Vì sao: SPX thật đòi trường (11001), phí
  2.3 tính theo phường; số nhà mới không rời CRM trước khi đổi thật, không lưu vào bảng ước tính (luật QĐ-624). Phương
  án khác: gửi số nhà mới (có thể chính xác hơn nếu SPX tính theo số nhà) — câu hỏi ghi ở docs/carriers/spx.md.
- **QĐ-626-2 (hai lớp lỗi khi thiếu):** dữ liệu CRM thiếu (tên, số nhà, số nhà mới, mã đơn) → từ chối
  `spx_missing_field` kèm câu tiếng Việt nêu trường; dữ liệu đọc lại từ 1.3 thiếu → chưa gửi `spx_detail_incomplete`
  (lệnh thử lại, vì tài liệu 1.3 nói ngay sau khi tạo có thể trả thiếu), câu nêu tên trường. Dễ đảo (một hàm).
- **QĐ-626-3 (quận "Y (VN)"):** không gửi `*_district`, luôn `*_address_version = 2` (2 cấp) ở 1.2, 2.1, 1.11, 2.3 — đã
  gọi thật chạy (30/11); máy giả đòi quận chỉ khi thiếu version 2 (đúng câu lỗi thật của 1.11).
- **QĐ-626-4 (`deliver_post_code` của 2.3):** cột "Y" nhưng "For VN: Optional" → giữ gửi chuỗi rỗng như Task 624; máy
  giả không đòi; ghi "chưa kiểm thật" ca bỏ hẳn trường.
- **QĐ-626-5 (1.11 chặt hơn):** `express_insured_value` luôn bắt buộc (tài liệu "Y"; trước chỉ khi bảo hiểm = 1); hãng
  tới lấy mà 1.3 trả giờ lấy 0 coi là thiếu (CRM bỏ giờ 0 khi gửi, SPX sẽ đòi); tên, tỉnh, phường, số nhà người nhận
  của đơn sắp gửi phải có.
- **QĐ-626-6 (`order_id` của 1.2):** tài liệu ghi N nhưng CRM luôn gửi và chặn rỗng (`spx_missing_field`): CRM tra lại
  vận đơn theo mã này sau 13103 hay quá giờ (R1).
- **QĐ-626-7 (tách thân 1.2 khỏi 2.1):** trường chỉ 1.2 có (`sender_name`, `sender_phone`, `sender_detail_address`,
  `deliver_name`, `deliver_phone`, `deliver_detail_address`, `payment_role`, `parcel_item_name`) nằm ở kiểu riêng
  `orderCreate`, không `omitempty`; thân 2.1 không có các trường đó (2.1 ghi N hay không có) — dây 2.1 không đổi.

## Việc phát hiện thêm

- Điều phối gọi thật sau khi gộp: kiểm lại 2.3 (SPXVN06215428435B hay đơn mới) ret_code 0 với số nhà hiện tại; ca
  "chưa kiểm thật" trong bảng "Khác tài liệu" (2.3 bỏ hẳn `deliver_post_code`, 1.2 hỏa tốc thiếu tỉnh nhận).

## E2E viết sẵn, chưa chạy

(không có: kế hoạch không có e2e cho task này)

## Reviewer

Kết luận: ĐẠT (lượt 3).

- Lượt 1: ĐẠT; đối chiếu bảng docs và `spxtest/required.go` với 12 trang tài liệu SPX, không sót trường "Y". Ghi chú
  đã làm: ghi mục "Test bị xóa hoặc tắt" cho assertion đảo của `TestEstimateAddressFee`; chặn số nhà mới rỗng trước cả
  1.3. Sau đó cổng tĩnh CI đỏ (gofumpt, jscpd trùng bảng 1.2/1.11 của máy giả, errcheck, funlen ServeHTTP) → sửa.
- Lượt 2: CẦN SỬA — `updatedOrder`: 1.3 thiếu `sender_phone` (hay `deliver_phone` khi không có SĐT mới) ra
  `spx_phone_invalid` (từ chối) thay vì `spx_detail_incomplete` (thử lại), trái QĐ-626-2. Sửa: `complete` kiểm hai SĐT
  khác rỗng và chạy trước `phone9` người gửi; thêm 2 ca vào `TestUpdateRequiredFields`.
- Lượt 3: ĐẠT, không phát hiện mới; thứ tự lỗi cũ của `TestUpdateAddressErrors`, `…BeforePickup`, `…AfterPickup`,
  `…DropOff` vẫn đúng.
- Tệp reviewer đã đọc hết (qua các lượt): `spx/update.go`, `spx/required_test.go`, `spx/order.go`, `spx/create.go`,
  `spx/estimate.go`, `spx/errors.go`, `spx/track.go`, `spx/lookup.go`, `spx/confirm.go`, `spx/spxtest/server.go`,
  `spx/spxtest/required.go`, `spx/spxtest/required_test.go`, `spx/estimate_test.go`, `docs/tasks/task-626.md`, phần
  sửa của `docs/carriers/spx.md`; tài liệu SPX 1.1, 1.2, 1.3, 1.4, 1.5, 1.11, 1.12, 2.1, 2.2, 2.3, 3.2, 5.1.
- ci-task: XANH (từ xa trên github, run 46479790747) cho bản cuối.
