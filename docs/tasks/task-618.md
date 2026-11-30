# Task 618 — SPX phần 3 — đổi địa chỉ, giao lại/hoàn, tùy chọn giao

Kế hoạch: giao việc của điều phối 30/11 (không có mục riêng trong `../../docs/superpowers/plans/2026-11-18-crm-m3-van-chuyen.md`;
nối tiếp Task 129 M3-38, chạy song song Task 130 M3-39). Nhánh gốc `task-129`. Tài liệu SPX: bản chép `spx-tai-lieu/`
của phiên điều phối (1.3, 1.9, 1.11, 1.12, 2.3, Guide "Update Order Flowchart", "Error codes mapping", "Order status
code"). Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): `spx.Adapter` thêm phương thức `UpdateAddress`, `Redeliver`
  (che bản `fulfillment.Unsupported` đang nhúng; chữ ký theo `fulfillment.CarrierAdapter`, không đổi interface);
  `(*spx.Adapter).Capabilities` đổi giá trị `UpdateAddress`, `Redeliver` → `true`. Chỗ dùng adapter SPX ngoài gói:
  `internal/adapters/carrier/registry.go` (`carrier.All`, `spx.New`) — không đổi. Thêm vào `spxtest`: hằng
  `OpUpdate`, `OpConfirm`, `ModeOpFailed`, `ModeUpdateFailed`, phương thức `Server.Detail`, `Server.DropDetail` (chỉ
  test dùng); 1.3 giả trả đủ nhóm thông tin đơn đã tạo. Trong gói (không xuất): `kindWrite`, mã lỗi mới, bỏ
  `fulfillmentInfo.MutualCheck` (không còn gửi). Không ký hiệu xuất nào bị xóa hay đổi tên. Tài liệu:
  `docs/carriers/spx.md`, `docs/tasks/task-129.md` (ghi chú QĐ-129-5/6 đã thay).
- Gói phụ thuộc ngược (go list): `internal/adapters/carrier/spx` ← `internal/adapters/carrier` ← `cmd/crm`; test
  `spx_test`, `carriertest` (contract chạy qua `spx/contract_test.go`).
- Operation OpenAPI bị chạm, oasdiff: không có.
- Chỗ dùng trên màn hình: không đổi mã màn. Lõi đã có luồng dùng hai khả năng này: lệnh
  `command.shipment.update_address` (`fulfillment/address_command.go`, gọi `UpdateAddress` khi tài khoản api và
  `Capabilities.UpdateAddress`), lệnh `command.shipment.redeliver` (`fulfillment/redeliver_command.go`, gọi
  `Redeliver` khi vận đơn `delivery_failed` và `Capabilities.Redeliver`); màn "Đổi địa chỉ" / "Gọi lại khách" đọc
  `capabilities` qua `handlers_carrier_accounts.go` sẵn có.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: `go test -race -count=1 -run '<test mới/sửa>' ./internal/adapters/carrier/spx/...` trong lúc viết;
  `TestContractSPX`; còn lại ở ci-task (gói spx, spxtest, carrier, carriertest, cmd/crm). Không e2e, không Playwright.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (mục `spx`,
  `fulfillment.Unsupported`, `fulfillment.UpdateResult`), mẫu `vtp/cancel.go` (`Redeliver` của VTP), `fake/ops.go`
  (`UpdateAddress`, `Redeliver` của hãng giả), trong gói `spx`: `call`, `userOf`, `phone`, `classifyRet`,
  `afterSend`, `money`, `mapRoute`.
- Dùng lại / viết mới vì: dùng lại `a.call` (ký, phong bì, phân lớp lỗi), `userOf`, `classifyRet`; thêm loại việc
  `kindWrite` vào `kind` có sẵn (lỗi sau khi gửi của việc ghi = không rõ, như tạo vận đơn). Viết mới: thân 1.11 (khác
  thân 1.2: không có `*_address_version`, không có `vas_info`, có `tracking_no`, `item_list`, mọi trường phải gửi, SĐT
  9 số) nên kiểu riêng `updateOrder` thay vì nới `order` của 1.2; đọc chi tiết 1.3 (`orderDetail`) riêng với
  `searchOrder` của `LookupByCode` (chỉ cần mã, trạng thái) để không đổi đường tra của Task 129/130. `phone9` (định
  dạng 1.11) viết mới bên cạnh `phone` (luật 1.2 khác hẳn: 8–12 số). Không dùng VTP, hãng giả: dây khác.

## Soát thiết kế

Mục 5 (khớp kiến trúc):
- 5.1, 5.2, 5.3, 5.4, 5.7, 5.9, 5.10: không áp dụng — adapter không chạm database, không thêm bảng, quyền, lệnh; lõi
  (lệnh sửa địa chỉ, lệnh giao lại) có sẵn.
- 5.5, 5.6: gọi SPX chỉ trong `Execute` của lệnh (ngoài transaction). 1.11 và 1.12 là việc ghi ở hãng: quá giờ, đứt
  sau khi gửi, lỗi nội bộ 99001–99003, 1002 → `unknown_outcome` (lệnh in_doubt, không tự gửi lại — luật M3 và luật
  chủ shop "không tự thử lại vòng lặp"); đọc 1.3 trước khi sửa lỗi → chưa gửi (chưa có gì đổi ở hãng).
- 5.8: chỉ gói `internal/adapters/carrier/spx` (được nhập `net/http`); module không đổi.
- 5.11: không thêm thư viện.
- 5.12: theo mẫu adapter Task 129 (client `call`, lớp lỗi `kind`, máy chủ giả `spxtest`, contract `carriertest.Run`).
Mục 6:
- 6.1, 6.3, 6.4, 6.5, 6.11, 6.13: không áp dụng (không database, không quyền mới, không hàng đợi mới).
- 6.2: lệnh sửa địa chỉ, giao lại có khóa chống trùng của lõi; adapter không tự gửi lại; kết quả không chắc → in_doubt.
  Tài liệu flowchart (1.9) ghi tối đa 3 lần sửa: không gửi lại tự động nên không đốt lượt.
- 6.6, 6.8: lớp lỗi theo bảng trong `docs/carriers/spx.md` (mục 1.11, 1.12).
- 6.7: 429 → `rate_limited` như các API khác.
- 6.9: hạn giờ: đọc 1.3 15 s, 1.11/1.12 20 s, nằm trong hạn 20 s của lệnh (ctx của lệnh cắt trước).
- 6.10: tiền (`cod_amount`, `express_insured_value`, `item_price`) gửi lại **đúng giá trị SPX trả ở 1.3** (giữ nguyên
  số JSON, không qua float), không tự đổi; giá trị khai bảo hiểm không khai → từ chối, không khai 0, không lấy COD.
- 6.12: SĐT, tên, địa chỉ không vào lỗi, log; `result_msg`, `message` của SPX không chép vào lỗi.

## Quyết định thay chủ shop

- **QĐ-618-1 (cho xem hàng, thay QĐ-129-6):** `Inspection = view` → từ chối `spx_inspection_view` trước khi gọi mạng
  (báo phí và tạo), không gửi `allow_mutual_check`; `try` → `allow_try_on = 1` giữ. Vì sao: tài liệu chỉ ghi "whether
  the order allow mutual check", nói "cho xem hàng" là suy diễn (luật chủ shop 30/11). `Capabilities.Inspection` vẫn
  `true` (cờ chung một bit, contract kiểm bằng `try`). Phương án khác: khai `Inspection = false` (mất cho thử hàng mà
  tài liệu có). Câu hỏi cho SPX ghi ở `docs/carriers/spx.md`.
- **QĐ-618-2 (giá trị khai bảo hiểm, thay QĐ-129-5):** `express_insured_value` = `Parcel.DeclaredValue` (màn gửi hàng
  điền sẵn tổng tiền đơn); ≤ 0 → từ chối `spx_declared_value_required` trước khi gọi mạng, không khai 0, không lấy COD.
  Vì sao: adapter không nhận tổng tiền hàng từ lõi (chỉ `DeclaredValue`); COD = 0 ở đơn trả trước nên lấy COD khai 0
  trong khi VN bắt buộc `high_value_processing_collection = 1`. Phương án khác: sửa lõi cho mọi đường gửi truyền tổng
  tiền đơn (đổi `QuoteParcel`/`InputHash` của mọi hãng — ngoài phạm vi, ghi việc sau cho đường gửi tự động).
- **QĐ-618-3 (chặn sửa theo trạng thái):** chặn trước 1.11 theo cột "Update Info Type" chỉ ở trạng thái chắc chắn đã
  qua mốc (bảng trong `spx.md`); 1001, 5001, mã lạ để SPX quyết định qua `update_order_result_list`. Vì sao: tránh tốn
  một trong 3 lượt sửa (flowchart) cho yêu cầu chắc bị từ chối, nhưng không đoán thay SPX ở trạng thái mơ hồ.
  Phương án khác: không chặn gì (tốn lượt), hay chỉ cho 1001 (chặn 5001 khi hàng thật ra chưa lấy).
- **QĐ-618-4 (dữ liệu gửi lại ở 1.11):** mọi trường lấy nguyên từ 1.3 (số giữ dạng JSON), chỉ thay phần giao hàng; 1.3
  thiếu trường bắt buộc (gồm `cod_amount` khi `cod_collection = 1`, `express_insured_value` khi bảo hiểm = 1) → chưa
  gửi `spx_detail_incomplete`. Đổi địa chỉ thì `deliver_district`, mã bưu chính, tọa độ = rỗng (địa chỉ 2 cấp; tọa độ
  cũ sai nơi mới). Không gửi `*_address_version`, `vas_info`, `voucher_code` (không phải trường của 1.11). Không đổi gì
  → `UpdateDone`, không gọi 1.11. Phương án khác: gửi `deliver_address_version = 2` như 1.2 (bịa trường).
- **QĐ-618-5 (SĐT ở 1.11):** theo bảng 1.11 ("max length 9 digits", "912345678"): 0 + 9 số → bỏ 0, 84 + 9 số → bỏ
  84, 1800/1900 8 chữ số và 9 chữ số giữ nguyên, khác → `spx_phone_invalid`; áp cả `sender_phone`. Vì sao: điều phối
  chỉ đạo theo bảng; ví dụ của 1.11 ghi `84987654321` mâu thuẫn → câu hỏi SPX.
- **QĐ-618-6 (giao lại):** `Redeliver` = 1.12 operation 2; không gửi ghi chú (1.12 không có trường); 13407 → chưa gửi
  (tài liệu "please try again"), 13403–13406 → từ chối; không chặn theo trạng thái. Lệnh giao lại của lõi chỉ chạy khi
  vận đơn `delivery_failed`, SPX không có mã đó (3001 giữ `unknown` theo chỉ đạo) → thực tế chưa tới SPX: ghi rõ ở
  `spx.md`, chờ trả lời của SPX; không map 3001.
- **QĐ-618-7 (việc ngoài adapter):** hoàn hàng (1.12 operation 1, luồng "Khách hủy — yêu cầu hoàn" chủ shop chốt
  30/11), xem trước phí đổi địa chỉ (2.3), báo in lại nhãn sau khi sửa, tùy chọn giao một phần, giá trị khai ở đường
  gửi tự động: lõi chưa có chỗ (phương thức interface, lệnh, trạng thái, nút màn) → ghi việc sau, không tự thêm màn
  hay đổi interface chung (Task 130 chạy song song cùng vùng).

## E2E viết sẵn, chưa chạy

(không có: ca nằm ở test gói `spx` chạy trên `spxtest`.)

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| 1.11 trước khi lấy: đọc 1.3 theo tracking_no_list; gửi v2 đủ mọi trường bắt buộc lấy từ 1.3; chỉ thay giao hàng (tên SPX tỉnh/phường, district rỗng, SĐT 9 số); COD, bảo hiểm, collect_type, pickup_time giữ nguyên; không `*_address_version`, `vas_info`; không đổi gì → không gọi 1.11 | `TestUpdateAddressBeforePickup` (+ `checkUpdateBody`, `checkMandatory`) | `go test -race -count=1 -v -run '^(TestUpdateAddressBeforePickup\|TestUpdateAddressAfterPickup\|TestUpdateAddressErrors\|TestRedeliver\|TestCapabilitiesPart3\|TestQuoteSample\|TestOptionsRejectedBeforeNetwork\|TestPhone9\|TestContractSPX)$' ./internal/adapters/carrier/spx/` | `--- PASS: TestUpdateAddressBeforePickup`; `ok … spx 6.087s` |
| Chặn theo "Update Info Type": sau khi lấy đổi địa chỉ/tên → `spx_update_after_pickup`, không gọi 1.11; chỉ đổi SĐT → gửi, địa chỉ giữ 1.3; 3001 đổi tên được, đổi địa chỉ không; 4001/6001/6003/7001 → `spx_update_closed`; địa chỉ không SĐT → giữ SĐT cũ | `TestUpdateAddressAfterPickup` | như trên | `--- PASS` |
| Kết quả/lỗi 1.11: nhóm 2 lỗi → UpdateRejected; 13401 → từ chối; quá giờ → không rõ; vận đơn lạ → `spx_13251`; 1.3 503 → chưa gửi; 1.3 thiếu `cod_amount` → `spx_detail_incomplete`, không gọi 1.11; phường chưa khớp, SĐT 11 số, thiếu khóa → chặn trước mạng | `TestUpdateAddressErrors` | như trên | `--- PASS` |
| SĐT dạng 1.11 (9 số): 0/84/+84 → 9 số; 1800/1900 8 số; 11 số, 1800 10 số, có chữ → `spx_phone_invalid` | `TestPhone9` | như trên | `--- PASS` |
| 1.12 operation 2, không gửi ghi chú; result 1 → Done, 2 → Rejected; 13404/13406 → từ chối, 13407 → chưa gửi; quá giờ → không rõ; vận đơn lạ → 13403 | `TestRedeliver` | như trên | `--- PASS` |
| "view" → `spx_inspection_view` (báo phí, tạo), không gửi `allow_mutual_check`; không khai giá trị (0, âm, cả khi có COD) → `spx_declared_value_required`; không gọi mạng | `TestOptionsRejectedBeforeNetwork`, `TestQuoteSample` (không gửi `allow_mutual_check`, bảo hiểm = giá trị khai) | như trên | 2 × `--- PASS` |
| Khả năng `UpdateAddress`, `Redeliver` true; contract chung (UpdateAddress, Redeliver qua ca trên spxtest) | `TestCapabilitiesPart3`, `TestContractSPX` | như trên | 2 × `--- PASS` |
| Test viết trước: trước khi có mã, test không biên dịch (`undefined: spxtest.OpUpdate`, `e.srv.Detail undefined`) | các test trên | gopls / `go vet` | lỗi biên dịch trước khi viết `spxtest`, `update.go`, `confirm.go` |
| Cổng của task trên bản đã gộp main: mọi cổng tĩnh (lint, gen, catalog, jscpd, gitleaks, test kiến trúc, console) + test gói đổi và phụ thuộc (`-race` cmd/crm, carrier, carriertest, spx, spxtest, config; thường các gói nhập) | toàn bộ cổng | `ci-task.sh` (GitHub, run 46365702901) | `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh 5a228d58…)`; static, test (1)–(6) success. Lần trước (run 46364121481) đỏ: gochecknoglobals, gocognit 3 hàm, gofumpt 2 tệp, jscpd 2 đoạn (`Capabilities` giống vtp, `switch` trạng thái giống cash) — đã sửa, không nới cổng, không thêm baseline. Hai lượt trước nữa: một bị dừng do hạn lệnh nền 10 phút của phiên, một không có máy GitHub nhận trong 180 s |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Task không có mục riêng trong kế hoạch M3; phạm vi theo giao việc của điều phối 30/11. Không làm webhook (Task 620),
  hủy/hành trình/nhãn (Task 130). Sửa lại QĐ-129-5, QĐ-129-6 của Task 129 (ghi chú thay thế trong `task-129.md`).

## Việc phát hiện thêm

- Việc sau (lõi + màn): "Khách hủy — yêu cầu hoàn" sau khi lấy hàng (1.4 trả 13002) → 1.12 operation 1, trạng thái
  "chờ hoàn" tới 6003, `actual_return_shipping_fee`, "Cần xem" khi thất bại (luồng chủ shop chốt 30/11, chi tiết ở
  `docs/carriers/spx.md` mục "Giao lại, hoàn").
- Việc sau (màn): xem trước phí đổi địa chỉ SPX bằng 2.3 trên màn "Đổi địa chỉ".
- Việc sau (lõi): báo "cần in lại nhãn" sau khi hãng nhận sửa địa chỉ (tài liệu 1.11: AWB phải in lại).
- Việc sau (lõi): gửi tự động (`auto_dispatch_run.go`) truyền giá trị khai (tổng tiền đơn) như màn gửi hàng; giờ SPX
  từ chối rõ `spx_declared_value_required` ở đường đó.
- Việc sau (nếu chủ shop muốn): tùy chọn "cho giao một phần" lúc tạo (`allow_partial_delivery`).
- Chờ SPX trả lời (câu hỏi ở `docs/carriers/spx.md`): nghĩa của mutual check, địa chỉ 2 cấp ở 1.11, định dạng SĐT
  1.11, trạng thái gọi được 1.12, mã giao thất bại.

## Reviewer

Kết luận: CHƯA REVIEW
