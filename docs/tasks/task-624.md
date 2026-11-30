# Task 624 — SPX sửa đổi địa chỉ 1.11 + xem trước phí 2.3

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m3-van-chuyen.md` (CS-30/11-1, SPX ưu tiên 1; tiếp Task 618,
622 mục B3 "Dừng để hỏi"). Loại việc (quy trình mục 3): A

Phạm vi (giao của điều phối 30/11, kèm KẾT QUẢ GỌI THẬT trên môi trường test SPX, vận đơn SPXVN06281757410B):
(a) 1.11 `update_order`: gửi `sender_info.sender_address_version = 2`, `deliver_info.deliver_address_version = 2`
(thiếu → 11001 "sender district can not be null or empty"); bỏ `pickup_time`, `pickup_time_range_id` khi rỗng/0 (đơn
drop off: 1.3 trả 0 → 13401 "PickupTime must be greater than 0"); máy giả spxtest đòi như SPX thật. (b) xem trước phí
đổi địa chỉ 2.3 trên hộp đổi địa chỉ (lệnh nền, không gọi hãng trong handler/transaction; lỗi báo, không chặn đổi; hãng
khác không hiện). (c) ghi chú docs/carriers/spx.md (1.11, 2.3, 1.12 13404, nhãn 1.5 ô "Tiền thu Người nhận" trống).

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences / grep hiện thực):
  - `fulfillment.CarrierAdapter` thêm `EstimateAddressFee(ctx, acc, trackingCode, to Address) (AddressFee, error)`;
    hiện thực phải thêm: `spx.Adapter` (thật), `fulfillment.Unsupported` (ErrNotSupported — vtp, best, manual và các
    adapter giả trong test nhúng nó), `adapters/carrier/fake.Client` (ErrNotSupported), `fulfillment/internal/carriers/fake.Carrier`
    (chế độ để test lệnh). Không chỗ gọi cũ nào đổi (thêm phương thức).
  - `fulfillment.Capabilities` thêm trường `AddressFee bool` (khởi tạo theo tên trường ở mọi nơi → không gãy).
  - Kiểu mới: `fulfillment.AddressFee`, `AddressFeeEstimate`, `AddressFeeInput`, sentinel `ErrAddressFeeNotAvailable`;
    hàm `Service.RequestAddressFee`, `AddressFeeEstimateOf`, `AddressFeeKind`; lệnh `AddressFeeCommand`
    (`NewAddressFeeCommand`, nối ở `addressHandlers`, dọn ở `addressCleanups`).
  - `fulfillment.ShipmentView` thêm `AddressFeePreview bool` (như `ReturnRequestable` của Task 622).
  - spx (nội bộ gói): `updateOrder` dùng nhóm gửi đi riêng (có `*_address_version`, pickup omitempty) — `detailSender`,
    `detailDeliver`, `detailFulfillment` (đọc 1.3) giữ nguyên.
- Gói phụ thuộc ngược (go list): `internal/modules/fulfillment` được 34 gói nhập (httpapi, cmd/crm, adapters/carrier/*,
  tests/e2e, tests/arch…) — ci-task tự test theo `affected.py`. Gói sửa trực tiếp: `internal/adapters/carrier/spx`
  (+ `spxtest`), `internal/adapters/carrier/fake`, `internal/adapters/carrier/carriertest`, `internal/modules/fulfillment`
  (+ `internal/carriers/fake`, `internal/store` sinh), `internal/httpapi` (+ gen sinh), `console`.
- Operation OpenAPI bị chạm, oasdiff: thêm `requestAddressFeeEstimate` (POST
  `/api/v1/shipments/{id}/address-fee-estimates`, `fulfillment.ship`, IdempotencyKey) và `getAddressFeeEstimate` (GET
  `/api/v1/shipments/{id}/address-fee-estimates/{estimateId}`, `fulfillment.read`); schema `Shipment` thêm trường tùy
  chọn `addressFeePreview`. Chỉ thêm → oasdiff không phá vỡ. Mã lỗi mới `address_fee_not_available` (409).
- Chỗ dùng trên màn hình: `console/src/screens/shipping/AddressChangeDialog.tsx` (khung "Phí đổi địa chỉ" khi
  `s.addressFeePreview`), test `AddressFeePreview.test.tsx`,
  `console/src/api/**` (sinh), `console/src/app/errors.ts` (câu tiếng Việt cho mã lỗi mới), thành phần mới
  `AddressFeePreview.tsx`, `shippingTestkit.tsx` (đường giả GET).
- Câu sqlc, bảng, pha migration: migration mới `0748_fulfillment_address_fee_estimates.sql` (chỉ thêm: bảng
  `fulfillment.address_fee_estimates` có RLS, FK ghép tenant tới `shipments`, quyền crm_app; số 0748 trống ở main và mọi
  nhánh `task-*` — kiểm `git ls-tree` 30/11: lớn nhất 0747 của Task 622). Câu sqlc mới trong
  `queries/fulfillment/address_fee.sql`: chèn pending, đọc theo id + vận đơn, đọc đích lệnh, ghi kết quả có điều kiện
  `status = 'pending'`, dọn cũ. ShipmentView không đổi câu (cờ tính trong Go từ trạng thái, chế độ, adapter).
- Test sẽ chạy: spx (`TestUpdateAddressBeforePickup`, `TestUpdateAddressDropOff` mới, `TestUpdateAddressAfterPickup`,
  `TestUpdateAddressErrors`, `TestEstimateAddressFee`, `TestEstimateAddressFeeErrors` mới, `TestContractSPX`);
  carriertest contract (hãng giả, ca `AddressFee` mới); fulfillment (`TestAddressFee_Flow`, `TestAddressFee_NotAvailable`,
  `TestAddressFee_Errors`, `TestAddressFee_Terminal` mới); httpapi (`TestAddressFeeEstimateAPI` mới, `TestDomainErrorSnapshot*`); console vitest
  (`AddressFeePreview.test.tsx` mới, `ShipmentCard.test.tsx`, `errors.test.ts`), tsc, eslint. Cả gói ở ci-task.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (commands, queue,
  tenancy), mẫu lệnh báo phí `quote_command.go` / `quote_request.go` (bảng pending + lệnh + OnDone/OnTerminal), lệnh hoàn
  hàng `return_request_command.go` (cờ trên ShipmentView, `commandAccount`, `targetFailed`), `checkMapped`,
  `address.Changeable`, `lockForCancel`, `safeCode`, `classifyCreateError`; spx: `call`, `detail` (1.3), `mapPlace`,
  `money`, `userOf`, máy giả `spxtest`.
- Dùng lại / viết mới vì:
  - Dùng lại: `commands.CommandKind`, `queue.Enqueue`, `tenancy.WithTenant`, `Service.commandAccount`,
    `checkMapped`, `address.Changeable`, `classifyCreateError` + `safeCode` (mã lỗi), `sellerShipmentWrite`,
    `readableShipment`, spx `detail`/`mapPlace`/`money`/`call`, hook `FormDialog`, `useWriteAction`, `ui/`.
  - Viết mới bảng + lệnh riêng thay vì nhét vào `shipping_quotes`: báo phí là theo đơn (chưa có vận đơn, so nhiều tài
    khoản, InputHash cho tạo vận đơn), xem trước phí đổi địa chỉ là theo vận đơn đã có ở hãng, một tài khoản, hai số
    phí khác nghĩa; gộp sẽ làm `shipping_quotes` mang hai lý do thay đổi. Lệnh viết mới theo đúng khung lệnh báo phí
    (Lookup luôn not_sent, chỉ đọc ở hãng).
  - spx: thân 2.3 viết mới (khác thân 1.11: phẳng, không có tên, SĐT, kiện); nhóm gửi 1.11 tách khỏi nhóm đọc 1.3 để
    thêm `*_address_version` và bỏ giờ lấy 0 mà không đổi đường đọc.

## Soát thiết kế

Mục 5 (khớp kiến trúc):
- 5.1: bảng `address_fee_estimates` thuộc fulfillment (vận đơn, hãng) — schema `fulfillment`.
- 5.2, 5.3: không ghi/đọc bảng module khác (chỉ `fulfillment.shipments`, `carrier_accounts`, `carrier_locations`).
- 5.4: ghi dòng pending + lệnh trong một transaction (handler `WriteTx`).
- 5.5, 5.6: gọi SPX 2.3 chỉ trong `Execute` của lệnh (ngoài transaction); 2.3 chỉ đọc → Lookup luôn `not_sent`, không
  có `in_doubt` thật (lỗi không rõ → kết quả `error`, nhân viên bấm lại). 1.11 giữ nguyên đường lệnh của Task 618.
- 5.7: bảng mới có `tenant_id`, RLS (`platform.enable_tenant_rls`), FK ghép `(tenant_id, shipment_id)`; mọi câu trong
  `tenancy.WithTenant`/`WriteTx`.
- 5.8: module không nhập net/http; handler mỏng.
- 5.9: POST có `IdempotencyKey` và `x-permission: fulfillment.ship`; GET `fulfillment.read` theo kho.
- 5.10: không dùng Valkey.
- 5.11: không thư viện mới.
- 5.12: theo mẫu lệnh báo phí (Task M3-13) và lệnh hoàn (Task 622).

Mục 6 (đúng khi chạy đồng thời):
- 6.1: ghi kết quả bằng `UPDATE … WHERE status = 'pending'` (chạy lại, hai lần ghi không hại).
- 6.2: Idempotency-Key ở POST; mỗi lần bấm/đổi địa chỉ một dòng ước tính mới (DedupeKey `addrfee:<id>`).
- 6.3: không khóa dòng: POST đọc vận đơn không khóa (xem trước không đổi gì của vận đơn), chèn một dòng; OnDone chỉ
  UPDATE có điều kiện dòng của chính nó. Bảng mới thêm vào ADR-46 nhóm 8 (sau `shipping_quotes`, chỉ cập nhật dòng
  riêng, không khóa dòng khác).
- 6.4: đường yêu cầu dùng `WriteTx` (chạy lại lỗi tạm có sẵn); lệnh: hàng đợi có sẵn.
- 6.5: không áp dụng: mặc định + câu có điều kiện.
- 6.6: lệnh hết hạn 2 phút chờ, mỗi lần chạy 20 s; dead/expired → OnTerminal ghi `error timeout`.
- 6.7: 429 → `not_sent` có Retry-After (như báo phí) tới 3 lần, quá → `error rate_limited`.
- 6.8: tiến trình chết → lệnh về hàng chờ (Lookup not_sent) hay hết hạn → timeout.
- 6.9: hạn gọi hãng 15 s trong hạn lệnh 20 s (1.3 15 s + 2.3 15 s chung ctx của lệnh).
- 6.10: phí là `int64` đồng (spx `money`: số thực của SPX → đồng, chặn âm/NaN); không ghi sổ tiền.
- 6.11: không áp dụng: không có quy luật tồn/tiền; test lệnh không gửi hai lần không cần (chỉ đọc).
- 6.12: bảng chỉ lưu mã tỉnh, mã phường (không tên, SĐT, số nhà) → không phải dữ liệu cá nhân, không cần xóa theo yêu
  cầu xóa dữ liệu khách (ADR-49); payload lệnh chỉ có mã. Thân 2.3 không gửi địa chỉ chi tiết mới.
- 6.13: POST kiểm `fulfillment.ship` theo kho của tài khoản hãng (`shipAuthorize`), GET `readableShipment` (thiếu phạm
  vi → 404); dòng ước tính đọc theo cả `shipment_id` (không đọc chéo vận đơn).

## Quyết định thay chủ shop

- **QĐ-624-1 (1.11 *_address_version, giờ lấy 0):** theo gọi thật 30/11 (tài liệu 1.11 không ghi): luôn gửi
  `sender_address_version = 2`, `deliver_address_version = 2` (CRM chỉ tạo đơn địa chỉ 2 cấp, Task 129 QĐ (c));
  `pickup_time`, `pickup_time_range_id` rỗng hay "0" → không gửi (đơn drop off); đơn hãng tới lấy (collect_type 1) vẫn
  đòi đủ giờ lấy từ 1.3 như Task 618. Thay QĐ-618-4 phần "không gửi *_address_version". Phương án khác: chỉ gửi version
  khi district rỗng — bỏ vì CRM không bao giờ có district.
- **QĐ-624-2 (2.3 chạy thế nào):** phương án (a) của Task 622 B3 nhưng không lưu địa chỉ: bảng
  `fulfillment.address_fee_estimates` chỉ giữ mã tỉnh/phường + kết quả, lệnh nền `command.shipment.address_fee`, màn hỏi
  lại theo id (mỗi 1,5 s, tối đa ~40 s). Không gửi địa chỉ chi tiết (2.3 ghi không bắt buộc; phí theo phường). Xem
  trước không chặn đổi địa chỉ: lỗi/chưa có kết quả vẫn bấm "Gửi yêu cầu" được. Dọn dòng quá 1 ngày. Dễ đảo ngược: bỏ
  khung trên màn + bảng không ai đọc. Phương án khác: gọi SPX đồng bộ trong handler (trái mẫu gọi hãng) — bỏ.
- **QĐ-624-3 (tên tỉnh cho 2.3):** 2.3 đòi tên tỉnh đầy đủ ("Thành phố Hồ Chí Minh"), tệp địa chỉ SPX (5.1) chỉ có tên
  ngắn. Không chế bảng đổi tên. Adapter đọc 1.3 của chính vận đơn: bên gửi gửi nguyên `sender_*` SPX trả (tên đầy đủ);
  bên nhận: tỉnh mới trùng tỉnh SPX đang ghi ở 1.3 (`deliver_state` hay `sender_state`, so tên đầy đủ = tên ngắn hoặc
  kết thúc bằng " " + tên ngắn) → dùng tên đầy đủ đó; không trùng → gửi tên của tệp địa chỉ. SPX không tìm thấy (99001
  "location not found") → kết quả lỗi `spx_99001`, màn ghi "SPX chưa ước tính được phí cho địa chỉ này", vẫn đổi được.
  Câu hỏi cho SPX ghi ở `docs/carriers/spx.md`. Phương án khác: bảng tên đầy đủ 34 tỉnh trong mã — bỏ theo chỉ đạo.
- **QĐ-624-4 (`deliver_post_code`):** cột bắt buộc "Y" nhưng mô tả "For VN: Optional" → gửi khóa với chuỗi rỗng.
- **QĐ-624-5 (hiện số nào):** lưu và hiện "Phí đổi địa chỉ" = `address_adjustment_fee` và "Phí ship theo địa chỉ
  mới" = `estimated_shipping_fee`; các phí thành phần khác (COD, VAT…) không lưu, không hiện (tài liệu không giải thích
  quan hệ cộng giữa chúng — không bịa tổng; câu hỏi cho SPX ở spx.md).
- **QĐ-624-6 (màn, không mockup riêng):** khung phí là một `Notice` của `ui/` nằm trong hộp "Đổi địa chỉ giao" đã
  duyệt (mockup M3 trạng thái F, Task 134), không đổi bố cục hay nút; chỉ để xem, không chặn "Gửi yêu cầu cho hãng".
  Hỏi lại mỗi 1,5 s tối đa 27 lần (~40 s) rồi ghi "chưa trả lời". Đảo ngược: bỏ một dòng `<AddressFeePreview>`.
- **QĐ-624-7 (1.11 so tên tỉnh):** sửa luôn lỗi tiềm ẩn của Task 618 lộ ra khi 1.3 trả tên tỉnh đầy đủ: so tỉnh cũ/mới
  bằng `sameState` (không thì chỉ đổi SĐT sau khi lấy bị coi là đổi địa chỉ và bị chặn `spx_update_after_pickup`); máy
  giả 1.3 trả tên đầy đủ như SPX thật (bảng tên chỉ trong máy giả, cho dữ liệu test).
- **QĐ-624-8 (kiểm tỉnh/phường ở POST):** chỉ kiểm khớp mã hãng (`checkMapped`), không kiểm phường thuộc tỉnh: xem trước
  không đổi gì; sai cặp thì SPX trả lỗi → khung ghi "chưa xem trước được". Yêu cầu đổi địa chỉ thật vẫn kiểm đủ như cũ.

## Dừng để hỏi

(không có)

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| (a) 1.11 gửi `sender_address_version = 2`, `deliver_address_version = 2`; máy giả đòi như SPX thật (thiếu → 11001) | `TestUpdateAddressBeforePickup` (`checkUpdateBody`), `TestUpdateAddressDropOff`; trước khi sửa adapter cả 4 test 1.11 đỏ | `go test -count=1 -run '^(TestUpdateAddress.*\|TestEstimateAddressFee.*\|TestContractSPX)$' ./internal/adapters/carrier/spx/` | trước sửa: `--- FAIL … carrier rejected spx_11001`; sau: `ok … spx 2.956s` |
| (a) đơn drop off: 1.3 trả pickup_time 0 → 1.11 không gửi `pickup_time`, `pickup_time_range_id` (máy giả: có mà = 0 → 13401); đơn hãng tới lấy vẫn gửi giờ lấy | `TestUpdateAddressDropOff`, `TestUpdateAddressBeforePickup` (`f["pickup_time"] == 0.0` → lỗi) | như trên | `ok` |
| (a) 1.3 trả tên tỉnh đầy đủ: chỉ đổi SĐT sau khi lấy vẫn gửi được (`sameState`); tỉnh trùng → gửi tên đầy đủ của 1.3 | `TestUpdateAddressAfterPickup` (deliver_state "Thành phố Hồ Chí Minh"), `checkUpdateBody` ("Thành phố Hà Nội") | như trên | `ok` |
| (b) adapter 2.3: đọc 1.3, bên gửi nguyên 1.3, bên nhận tỉnh đầy đủ khi trùng, phường mới, district/post_code rỗng, version 2; không gửi số nhà, tên, SĐT; trả hai số phí đồng | `TestEstimateAddressFee` | như trên | `ok` |
| (b) adapter 2.3 lỗi: tỉnh ngoài 1.3 → tên tệp địa chỉ, 99001 → `spx_99001`; vận đơn lạ → `spx_13251`; phường chưa khớp, thiếu khóa, 1.3 lỗi tạm → không gọi 2.3 | `TestEstimateAddressFeeErrors` | như trên | `ok` |
| (b) khả năng `AddressFee`: không hỗ trợ → `ErrNotSupported`; hỗ trợ → phí ≥ 0 | carriertest ca `AddressFee` (hãng giả HTTP; SPX qua `TestContractSPX`) | `go test -count=1 ./internal/adapters/carrier/carriertest/` | `ok … carriertest 1.093s` |
| (b) yêu cầu ghi dòng pending + một lệnh `addrfee:<id>`; lệnh ngoài transaction → ok hai số phí; hãng nhận đúng tỉnh/phường; vận đơn không đổi; Authorize, thiếu phường, đọc chéo vận đơn | `TestAddressFee_Flow` | `go test -race -count=1 -run '^(TestAddressFee_Flow\|TestAddressFee_NotAvailable\|TestAddressFee_Errors\|TestAddressFee_Terminal)$' ./internal/modules/fulfillment/` | `ok … fulfillment 5.121s` |
| (b) hãng không ước tính → không cờ, `ErrAddressFeeNotAvailable`; hãng thôi ước tính trước khi chạy → `not_available`, không gọi hãng | `TestAddressFee_NotAvailable` | như trên | `ok` |
| (b) lỗi hãng → error kèm mã, gọi hãng 1 lần (không in_doubt, không gửi lại); dead/expired → `timeout`; in_doubt không ghi; ghi hai lần không đổi | `TestAddressFee_Errors`, `TestAddressFee_Terminal` | như trên | `ok … 2.325s` |
| (b) HTTP: cờ `addressFeePreview`; 403 thiếu ship; cùng khóa → cùng thân 201, một lệnh; mã sai dạng 400; GET pending/ok; vận đơn khác 404; đã giao → 409 `address_fee_not_available` | `TestAddressFeeEstimateAPI`, `TestDomainErrorSnapshot*` | `go test -race -count=1 -run '^(TestAddressFeeEstimateAPI\|TestDomainErrorSnapshot.*)$' ./internal/httpapi/` | `ok … httpapi 3.110s` |
| (b) nối lệnh, dọn: worker có thêm một hàm dọn | `TestWireM3_KeepsM1Parts` | `go test -count=1 -run '^TestWireM3_KeepsM1Parts$' ./cmd/crm/` | `ok … cmd/crm 0.762s` |
| (b) màn: POST một lần có khóa, đúng mã; đang hỏi; ok hiện hai phí; spx_99001, 409 báo tiếng Việt; nút gửi không bị chặn; không cờ → không hỏi | `AddressFeePreview.test.tsx` (6 ca), `ShipmentCard.test.tsx`, `errors.test.ts` | `cd console && npx vitest run src/screens/shipping/ src/app/errors.test.ts`; `npx tsc --noEmit`; `npx eslint <tệp sửa>`; `npx prettier --check src/screens/shipping` | `Tests 100 passed (100)`; tsc, eslint, prettier sạch |
| Cổng tĩnh + test gói bị ảnh hưởng | ci-task | ci-task.sh (bể github) | lần 1 ĐỎ (gocognit, revive, jscpd 2 bản lặp, prettier, `TestWireM3` đếm dọn) → đã sửa; lần 2 `CI-TASK XANH` run 46436292123; lần 3 (cây đã review, có sửa `OnTerminal`) `CI-TASK XANH` run 46439683245 |

## E2E viết sẵn, chưa chạy

(không có — chủ shop 28/11: không Playwright; kế hoạch không có e2e Go cho task này)

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- Đường 429 của lệnh xem trước phí (not_sent chờ Retry-After, quá 3 lần → `rate_limited`) chưa có test riêng (hãng giả
  đã có `AddressFeeModeRateLimited`); reviewer ghi chú không bắt buộc. Thêm một ca khi chạm lại gói.
- Gọi thật sau gộp (điều phối): 1.11 trên đơn drop off với bản sửa, 2.3 qua lệnh nền trên môi trường thử SPX —
  "chờ gọi thật của điều phối" (task không gọi SPX thật).
- `docs/RUNBOOK.md` thêm một câu về lệnh `command.shipment.address_fee` (tài liệu, không nêu ở Ảnh hưởng).

## Reviewer

Kết luận: ĐẠT (lượt 1, agent reviewer, trên phần đã stage gồm cả sửa `OnTerminal` chỉ dead/expired).

- Phát hiện phải sửa: không có.
- Ghi chú không bắt buộc: thiếu test đường 429 (ghi ở Việc phát hiện thêm); nên thêm `TestAddressFee_Terminal`,
  RUNBOOK vào Ảnh hưởng (đã thêm).
- Tệp reviewer đọc hết: `docs/tasks/task-624.md`; màn `console/src/screens/shipping/AddressFeePreview.tsx`,
  `AddressFeePreview.test.tsx`, `AddressChangeDialog.tsx`; Go `internal/modules/fulfillment/address_fee.go`,
  `address_fee_test.go`, `internal/httpapi/handlers_address_fee.go`, `address_fee_test.go`,
  `internal/adapters/carrier/spx/estimate.go`, `estimate_test.go`; `migrations/0748_…sql`,
  `queries/fulfillment/address_fee.sql`. Đọc phần diff: spx `update.go`, `update_test.go`, `spxtest/server.go`,
  `adapter.go`; `carriertest/contract.go`, `fake/ops.go`; fulfillment `area_address.go`, `area_create.go`, `types.go`,
  `adapter.go`, `unsupported.go`, `internal/carriers/fake/adapter.go`; httpapi `errors_fulfillment.go`,
  `errors_snapshot_test.go`, `handlers_shipment.go`, `routes_gen.go`; `cmd/crm/wire_m3_test.go`, `openapi.yaml`;
  console `errors.ts`, `ShipmentCard.test.tsx`, `shippingTestkit.tsx`; docs `spx.md`, `RUNBOOK.md`, ADR-46.
