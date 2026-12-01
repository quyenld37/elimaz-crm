# Task 628 — SPX xử lý ngoại lệ mọi lời gọi

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m3-van-chuyen.md` (việc chủ shop giao 01/12/2026 sau sự cố hủy SPXVN06709135248C trên crm-thu). Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): chỉ THÊM, không đổi chữ ký cũ.
  `fulfillment.CarrierError` thêm hai trường `SafeRetry bool`, `Message string` (23 tệp không phải test dùng kiểu này,
  mọi chỗ dựng bằng tên trường nên không gãy). `commands.Outcome` thêm trường `Retry bool` (55 tệp dùng, dựng bằng tên
  trường). Không đổi tên, không xóa ký hiệu nào.
- Gói phụ thuộc ngược (go list): `internal/platform/commands` (22 gói nhập — vùng rủi ro cao: chạy cả bộ của gói),
  `internal/modules/fulfillment` (vùng rủi ro cao theo `fulfillment/status.go` không chạm; gói fulfillment chạy theo
  ci-task), `internal/adapters/carrier/spx` (+ `spxtest`), `cmd/crm` (build).
- Operation OpenAPI bị chạm, oasdiff: không. Thông điệp hãng đi vào `label`/`detail` có sẵn của `ShipmentReviewItem`
  (`GET /api/v1/shipment-reviews`): không đổi hợp đồng.
- Chỗ dùng trên màn hình: màn "Cần xem" (`console/src/screens/ops-lists/ReviewPage.tsx`) hiện `label` có sẵn — không
  sửa mã màn hình; câu "Hãng báo …" nối vào label phía máy chủ.
- Câu sqlc, bảng, pha migration: migration mới `0749_fulfillment_shipment_carrier_error.sql` (pha mở rộng: thêm hai
  cột rỗng được `last_carrier_error`, `last_carrier_error_at` vào `fulfillment.shipments` + GRANT UPDATE hai cột cho
  crm_app). Câu mới `NoteCarrierError` (UPDATE một dòng theo id). Sửa `ListOpenAnomalies` (thêm hai cột đọc). Dùng lại
  `ResolveStaffCancelAnomalies` (resolved_by NULL = hệ thống) để tự đóng việc hủy khi hãng báo đã hủy.
- Test sẽ chạy: `go test -race ./internal/adapters/carrier/spx/...` (test mới + test cũ đổi kỳ vọng mã chung),
  `./internal/platform/commands/` (Outcome.Retry), test lẻ fulfillment (`-run` các test mới của lệnh hủy, tạo, giao
  lại, sửa địa chỉ, tự đóng Cần xem, nhãn Cần xem); cả gói chạy trong ci-task.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (commands: lịch thử lại
  `queue.NextDelay`, `Outcome.KeepAttempt`, `ResolveInDoubt`; logging: `ScrubText`), fulfillment: `classifyCreateError`,
  `openAnomaly`, `ResolveStaffCancelAnomalies`, lịch `fulfillment.poll` (PollMinutes có `cancel_requested` 15 phút),
  cầu dao tự gửi (`auto_dispatch_watch.go`).
- Dùng lại / viết mới vì: thử lại có giãn cách dùng lịch có sẵn của hàng đợi (`RescheduleNotSent` + `NextDelay`), chỉ
  thêm cờ `Outcome.Retry` cho đúng một lần chạy (loại lệnh ghi để AutoRetryNotSent false theo Q-5; không có cách nào
  cho phép thử lại riêng một lần mà handler đã chắc an toàn). Che thông điệp hãng bằng `logging.ScrubText` (bộ che duy
  nhất). Đối soát định kỳ dùng lại lịch tra bù `fulfillment.poll` + `ResolveInDoubt` (không thêm lịch mới). Tự đóng
  việc hủy dùng lại câu `ResolveStaffCancelAnomalies`. Viết mới: tập mã "thất bại chung" của SPX (chỉ SPX biết), cột
  lưu lỗi hãng gần nhất (chưa có chỗ nào lưu thông điệp của hãng; `last_sync_error` chỉ là mã đồng bộ dùng để đếm
  cảnh báo nên không ghép vào).

## Soát thiết kế

Mục 5:
- 5.1 Chủ dữ liệu: cột mới ở `fulfillment.shipments` (module fulfillment). 5.2 Không ghi bảng module khác. 5.3 Không
  đọc bảng module khác mới. 5.4 Tự đóng việc hủy chạy trong transaction của ApplyTracking (cùng transaction đổi vận
  đơn sang cancelled). 5.5 Ghi lỗi hãng là transaction ngắn riêng ngoài lời gọi hãng (sau Execute), không giữ
  transaction khi gọi mạng. 5.6 Lời gọi ra ngoài vẫn qua lệnh `commands`: thử lại chỉ khi adapter chắc chắn gửi lại an
  toàn (SPX chặn trùng order_id bằng 13103; hủy lần hai ra 13002 → tra 1.3); không rõ vẫn in_doubt. 5.7 Câu mới chạy
  trong `tenancy.WithTenant`; cột thêm vào bảng đã có RLS. 5.8 Module không nhập net/http. 5.9 Không thêm đường ghi
  HTTP. 5.10 Không dùng Valkey. 5.11 Không thư viện mới. 5.12 Theo mẫu adapter (`errors.go` phân lớp một chỗ) và mẫu
  lệnh (Task 12).

Mục 6:
- 6.1 `NoteCarrierError` là UPDATE một dòng theo id, ghi đè giá trị cuối (không cộng dồn); tự đóng việc dùng câu có
  điều kiện `status = 'open'`. 6.2 Gửi lại: tạo cùng order_id (13103 → tra 1.3, không tạo hai vận đơn); hủy lần hai →
  13002 → tra 1.3. 6.3 Khóa: ApplyTracking đã khóa vận đơn rồi mới đóng anomaly (ADR-46 nhóm vận đơn → anomaly như
  `closeInDoubtCancel`); ghi lỗi hãng chỉ khóa một dòng vận đơn, không khóa gì khác. 6.4 Lỗi tạm database ở ghi lỗi
  hãng: bỏ qua (chỉ là thông tin hiển thị), không đổi kết quả lệnh. 6.5 Mặc định. 6.6 Thử lại: lịch 5 s → 30 s → 2 phút
  của hàng đợi, tối đa 4 lần chạy (`carrierSafeRetries`) cho mã "thất bại chung" của lệnh ghi; hết lượt → như cũ (hủy:
  dead → manual_cancel; tạo: in_doubt → tra 1.3; sửa địa chỉ, giao lại, hoàn: dead → Cần xem/ cảnh báo). 6.7 429:
  không đổi (RetryAfter). 6.8 Tiến trình chết: không đổi (in_doubt). 6.9 Không thêm việc treo lâu (tra 1.3 sau 13001
  dùng chung hạn của lần hủy). 6.10 Không chạm tiền. 6.11 Quy luật "một lệnh không tạo hai vận đơn": test 13101 rồi
  13103 ra đúng một vận đơn. 6.12 Thông điệp của SPX qua `logging.ScrubText` và cắt 200 ký tự trước khi lưu; không vào
  log; khóa (user_secret, app-secret) không bao giờ nằm trong thông điệp vì adapter không chép thân gửi đi. 6.13 Quyền:
  thông điệp chỉ hiện trong danh sách Cần xem đã kiểm `fulfillment.read` + phạm vi kho.

## Quyết định thay chủ shop

- **QĐ-628-1 — Tập mã "thất bại chung"**: 13001, 13101, 13102, 13151, 13201, 13301, 13401, 13403 (Guide chỉ ghi
  "... Failed"), 13407 và 10049 (Guide ghi "try again"), 10020, 10044, 10045, 10052 (Guide ghi "unexpected error").
  Không đưa vào: 13251 (thực tế SPX trả "order id cannot be found", Task 129 đã dùng làm "không có đơn"), 13051 (chủ
  shop xếp là địa chỉ sai), 13002, 13402, 13404–13406 (tài liệu nói rõ trạng thái không cho), 11001, 10xxx nói rõ dữ
  liệu. Phương án khác: chỉ ba mã chủ shop kể (13001, 13101, 13403) — bỏ vì chủ shop yêu cầu "mọi mã chỉ ghi Failed".
  Đảo ngược: sửa một hàm `generic` trong `spx/errors.go`.
- **QĐ-628-2 — Giới hạn thử lại của lệnh ghi**: tối đa 4 lần chạy (lịch có sẵn của hàng đợi: 5 s, 30 s, 2 phút ≈ 2,5
  phút) rồi mới Cần xem. Phương án khác: 8 lần như mọi lệnh (kéo tới ~7 giờ, vận đơn kẹt "Đang yêu cầu hủy" quá lâu
  trước khi người biết). Đảo ngược: hằng `carrierSafeRetries`.
- **QĐ-628-3 — 13401 (sửa địa chỉ 1.11) cũng được gửi lại** dù tài liệu flowchart 1.9 nói "tối đa 3 lần sửa": một lần
  SPX báo "Update Order Failed" coi như chưa sửa (chưa rõ SPX có tính lượt hay không — ghi "chưa rõ" vào câu hỏi còn
  mở). Phòng trường hợp lần trước thật ra đã sửa: lần gửi lại mà SPX "từ chối" (13402, nhóm giao hàng lỗi) → không rõ
  (in_doubt, nhân viên xác nhận) chứ không ghi là hãng từ chối. Cùng cách cho 1.12 (giao lại, hoàn: 13404 sau 13403).
- **QĐ-628-4 — Tạo đơn hết lượt sau 13101 → không rõ (in_doubt)**, không phải "chưa gửi": SPX có thể đã giữ đơn dù báo
  lỗi; lịch tra lại (30 s) tra 1.3 theo mã — có thì nhận mã, chắc không có thì vận đơn "chưa gửi" chờ người bấm gửi lại.
  Không bao giờ tạo hai vận đơn (gửi lại luôn cùng `order_id`, SPX chặn bằng 13103).
- **QĐ-628-5 — Hủy 13001**: tra 1.3 ngay trong lần gọi; 7001 → đã hủy; trạng thái đã rời shop → "hãng đã lấy, không hủy
  được" (như 13002); 1001/5001/3001/mã lạ hay tra lỗi → thử lại. Không đoán theo thông điệp.
- **QĐ-628-6 — Thông điệp SPX hiện ở "Cần xem"** (nối vào nhãn có sẵn + `detail.carrierError`), không thêm trường vào
  thẻ vận đơn: không đổi hợp đồng OpenAPI và màn hình. Lưu ở cột mới `shipments.last_carrier_error` (mã + thông điệp
  đã che SĐT/khóa, ≤ 300 ký tự, giờ ghi). Phương án khác: trường mới trên thẻ vận đơn (cần OpenAPI + console) — để
  task sau nếu chủ shop muốn thấy ngay trên thẻ.
- **QĐ-628-7 — Tự đóng Cần xem**: khi trạng thái thật (tra 1.3 / webhook → ApplyTracking, nguồn hãng) chuyển vận đơn
  sang `cancelled`, các việc `manual_cancel`, `in_doubt_cancel` còn mở tự đóng với cách xử lý `carrier_cancelled`
  (resolved_by rỗng = hệ thống), needs_review tính lại. Nguồn nhân viên ghi tay giữ đường cũ (ghi người làm). Đối soát
  định kỳ dùng lại lịch có sẵn: `fulfillment.poll` (cancel_requested 15 phút, awaiting_pickup 120 phút…) và
  `platform.resolve_in_doubt` (30 s) — không thêm lịch mới.
- **QĐ-628-9 — Hết lượt của sửa địa chỉ / giao lại / hoàn sau mã chung** → như "chưa gửi" của lệnh đó (sửa địa chỉ:
  dead → yêu cầu từ chối; giao lại: dead + cảnh báo; hoàn: failed + Cần xem), khác với tạo (in_doubt): bốn lần liền SPX
  đều nói "Failed" nên coi là chưa làm; chỉ khi một lần gửi lại trả lời "không" mới không chắc (QĐ-628-3). Lỗi hãng
  hiện kèm việc Cần xem chỉ khi ghi không quá 24 giờ trước lúc mở việc (lỗi cũ không dính vào việc không liên quan).
- **QĐ-628-8 — Thân trả lời `ret_code` 0 mà thiếu `data`** → "trả lời lạ": việc đọc chưa gửi, việc ghi không rõ. Trước
  đây kiểm khóa (3.2) thiếu data bị hiểu nhầm là "khóa sai".

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| 1. Bảng ngoại lệ mọi hàm × mọi kiểu hỏng (HTTP 500/502/504/503/401/403/429/404, thân không phải JSON, thiếu data, 99001, 99004, mã lạ, quá giờ) | `spx` `TestExceptionTable` (13 hàm × 14 kiểu), `TestFeeFailureKeepsTrack`; bảng ở `docs/carriers/spx.md` mục "Ngoại lệ" | `go test -count=1 -run 'TestCancelGenericFailure\|TestCreateGenericFailure\|TestGenericCodes\|TestExceptionTable\|TestFeeFailureKeepsTrack\|TestLabelsErrors\|TestUpdateAddressErrors\|TestRedeliver' ./internal/adapters/carrier/spx/` | `ok … 8.649s` |
| 2. 13001: rồi thành công; mãi; 1.3 = 7001 → đã hủy; 1.3 đã lấy → từ chối vì đã lấy; ret_code cả lô; tra 1.3 lỗi | `spx` `TestCancelGenericFailure` | như trên | ok |
| 2. 13101 rồi thành công; 13101 rồi 13103 (hãng đã giữ đơn) → đúng một vận đơn; ret_code cả lô | `spx` `TestCreateGenericFailure` | như trên | ok |
| 2. Mã chung → gửi lại an toàn; mã sai dữ liệu (13051, 10001, 10003, 10019, 11001, 13402, 13404–13406) không thử lại | `spx` `TestGenericCodes` | như trên | ok |
| 2. Lệnh ghi thử lại có giới hạn (4 lần chạy), hết lượt → Cần xem (hủy: dead + manual_cancel; tạo: in_doubt); lần gửi lại bị "từ chối" → in_doubt; chưa gửi thường vẫn dead ngay | `fulfillment` `TestCarrierRetry_CancelGenericThenDone`, `TestCarrierRetry_CancelGenericExhaustedThenCarrierCancels`, `TestCarrierRetry_CreateGeneric`, `TestCarrierRetry_UpdateRefusedAfterRetryIsInDoubt` (ca "chưa gửi thường") | `go test -count=1 -run '^TestCarrierRetry_' ./internal/modules/fulfillment/` | `ok … 2.837s` |
| 2. Cờ `Outcome.Retry` hẹn lại dù AutoRetryNotSent false; hết MaxAttempts → dead; không cờ → dead như cũ | `commands` `TestNotSentRetryOverridesPolicy` | `go test -race -count=1 -run '^(TestNotSentRetryOverridesPolicy\|TestNotSent\|TestNotSentLastAttemptDead)$' ./internal/platform/commands/` | `ok … 7.905s` |
| 2. Giao lại, hoàn, sửa địa chỉ: mã chung → gửi lại; hết lượt → như chưa gửi; lần gửi lại mà hãng "không" (lỗi từ chối, khóa sai, KẾT QUẢ UpdateRejected) → in_doubt | `fulfillment` `TestCarrierRetryDecisions` (hàm chung của ba lệnh, gồm giao lại — hãng giả trong bộ nhớ không có 1.12 giao lại), `TestCarrierRetry_ReturnGeneric` (13403 rồi nhận; rồi "không hoàn"/từ chối → in_doubt; 13403 mãi → 4 lần rồi failed + Cần xem có spx_13403), `TestCarrierRetry_UpdateRefusedAfterRetryIsInDoubt` (ca "lỗi từ chối", "kết quả không sửa") | `go test -count=1 -run '^(TestCarrierRetry.*)$' ./internal/modules/fulfillment/` | `ok … 2.658s` |
| 2. 13001 rồi tra 1.3 lỗi khóa → lỗi khóa (auth), không thử lại | `spx` `TestCancelGenericFailure` | `go test -count=1 ./internal/adapters/carrier/spx/...` | `ok … 12.299s` |
| 3. Thông điệp SPX (đã che SĐT) vào lỗi và vào nhãn Cần xem kèm mã | `TestCancelGenericFailure` (Message không có "0912345678"); `TestCarrierRetry_CancelGenericExhaustedThenCarrierCancels`, `TestCarrierRetry_CreateGeneric` (label chứa "spx_13001", "Cancel Order Failed.", "Create Order Failed.") | như trên | ok |
| 4. Hãng báo đã hủy → manual_cancel tự đóng (`carrier_cancelled`, resolved_by rỗng), needsReview false; nhân viên ghi tay giữ đường cũ | `TestCarrierRetry_CancelGenericExhaustedThenCarrierCancels`; test cũ `TestCancel_*`, `TestManual*` | `go test -count=1 -run '^Test(Address\|Redeliver\|Return\|Ship\|Create\|Apply\|Track\|Terminal\|Callback\|Inbound\|Cancel\|Manual\|Review\|Mut)' ./internal/modules/fulfillment/` | `ok … 37.910s` |
| Không gãy gì khác (cổng tĩnh, test gói đổi + phụ thuộc, race) | theo `affected.py` | cổng kiểm của task (ci-task) | `CI-TASK XANH (từ xa trên github …)` run 46562385650: static success, test (1)–(6) success |

Lần ci-task đầu bị dừng giữa chừng (hạn 10 phút của lệnh nền — lỗi của phiên, không phải của mã); lần hai ĐỎ ở cổng
tĩnh (errcheck/wrapcheck/ineffassign/gosec trong test mới, funlen của `spxtest.ServeHTTP`, danh mục dùng chung chưa
sinh lại) — đã sửa; lần ba XANH (run 46562385650). Sau reviewer vòng 1 (thêm test giao lại/hoàn, hàm chung
`refusedAfterRetry`, lỗi khóa khi tra 1.3 sau 13001, giới hạn 24 giờ của nhãn): lần bốn ĐỎ jscpd (hai test sửa địa chỉ
giống nhau → gộp thành test bảng `TestCarrierRetry_UpdateRefusedAfterRetryIsInDoubt`); lần năm **CI-TASK XANH** run
46565906407 (static success, test (1)–(6) success).

## Test bị xóa hoặc tắt

Không xóa, không tắt. Đổi kỳ vọng (theo yêu cầu mới của chủ shop 01/12: mã "thất bại chung" không còn là từ chối vĩnh
viễn — kỳ vọng mới chặt hơn: phải `not_sent_retry` VÀ `SafeRetry`):
- `spx/cancel_test.go` `TestCancelErrors` ca "13001": `rejected` → `not_sent_retry`.
- `spx/labels_test.go` `TestLabelsErrors` ca "fail_list 13201": `rejected` → `safeRetry`.
- `spx/return_test.go` `TestReturnToSender` ca 13403: `rejected` → `not_sent_retry` (13405 giữ `rejected`).
- `spx/update_test.go` `TestUpdateAddressErrors` ca 13401 và `TestRedeliver` ca "vận đơn lạ" (máy giả trả 13403):
  `rejected` → `safeRetry`.

## Khác kế hoạch

- Việc giao trong chat (01/12), không có mục riêng trong kế hoạch M3; làm theo đúng 6 điểm chủ shop nêu.
- Thêm cờ `commands.Outcome.Retry` ở vùng rủi ro cao `internal/platform/commands` (chỉ thêm, mặc định false: mọi
  handler cũ giữ nguyên hành vi).

## Việc phát hiện thêm

- Không có cầu dao chung cho mọi lệnh SPX do nhân viên bấm (cầu dao hiện chỉ che đường tự gửi). SPX sập hàng loạt thì
  mỗi lệnh tự dừng sau số lần chạy của nó (đọc: 8, ghi mã chung: 4, chưa gửi: dead ngay), lịch tra bù vẫn chạy mỗi kỳ
  (tối đa 200 vận đơn mỗi tài khoản). Đủ an toàn (không mất tiền, không trùng); nếu muốn bớt tiếng ồn thì cần task
  riêng "cầu dao theo hãng cho mọi lệnh".
- Thẻ vận đơn chưa hiện lỗi hãng gần nhất (chỉ Cần xem) — xem QĐ-628-6.
- Yêu cầu đổi địa chỉ / hoàn ở trạng thái không rõ (in_doubt) vẫn chờ nhân viên xác nhận: SPX không có API đọc trạng
  thái của một yêu cầu sửa/xác nhận (Lookup của các lệnh này luôn unknown như trước).
- Chưa gọi SPX thật cho các ca mới (luật task: phiên SPX gọi thật sau khi gộp): cần xác nhận 13001 thật có tra 1.3 ra
  1001 không, và 13401 có bị tính lượt sửa không.

## Reviewer

Kết luận: ĐẠT (vòng 2).

- Vòng 1 — CẦN SỬA: đường thử lại của giao lại, hoàn và nhánh "kết quả UpdateRejected ở lần gửi lại" chưa có test.
  Đã sửa: hàm chung `refusedAfterRetry` + `TestCarrierRetryDecisions` (11 ca, phủ cả giao lại ở mức hàm),
  `TestCarrierRetry_ReturnGeneric`, `TestCarrierRetry_UpdateRefusedAfterRetryIsInDoubt`. Ghi chú không bắt buộc cũng đã
  làm: lỗi hãng cũ hơn 24 giờ trước lúc mở việc không hiện kèm việc Cần xem; tra 1.3 sau 13001 lỗi khóa → trả lỗi khóa;
  QĐ-628-9.
- Vòng 2 — ĐẠT, không còn phát hiện phải sửa. Ghi chú không bắt buộc còn lại: chưa có test riêng cho khoảng 24 giờ của
  nhãn (chỉ hiển thị) và cho tự đóng `in_doubt_cancel` (dùng chung câu SQL với `manual_cancel` đã có test); cần gọi SPX
  thật xác nhận 13401 có tính lượt sửa, 13001 với vận đơn chờ lấy có tra 1.3 ra 1001.
- Không có tệp màn hình bị sửa (console không đổi).
