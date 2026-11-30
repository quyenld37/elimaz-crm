# Task 130 — SPX phần 2

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m3-van-chuyen.md` (Task 130, M3-39; mở lại CS-30/11-1; bỏ
`statement.go` vì SPX không có tệp/API đối soát). Nhánh bắt đầu từ task-129. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không đổi chữ ký nào. `(*spx.Adapter).Capabilities` đổi giá
  trị (thêm `Cancel`, `Track`, `Webhook`, `Labels`, `LabelsBatch` = true); chỗ dùng: `carrier.All`/`carrier.Adapters`
  (`internal/adapters/carrier/registry.go`) → lõi fulfillment đọc qua interface (`accounts.go` khả năng, `area_labels.go`,
  `cancel_command.go`, `refresh_status.go`, `InboundHandlers`), `carrier.WebhookSources` (thêm nguồn `spx` ở ingest/worker
  khi SPX cấu hình). Thêm phương thức của `fulfillment.CarrierAdapter` trên `*spx.Adapter` (thay bản của
  `fulfillment.Unsupported`): `Cancel`, `Track`, `GetStatus`, `Labels`, `VerifyWebhook`, `SplitWebhook`. Máy chủ giả
  `spxtest`: thêm `OpFee`, `OpLabelFile`, chế độ mới, `SetFee`; `Push` ghi thêm một bước hành trình.
  `config.Load` (ingest): `CarrierWebhookSecrets["spx"]` mặc định = `SPX_APP_SECRET` (QĐ-130-1).
- Gói phụ thuộc ngược (go list): `internal/adapters/carrier/spx` ← `internal/adapters/carrier` ← `cmd/crm`; `spxtest` chỉ
  test. `internal/platform/config` có 16 gói nhập (không đổi ký hiệu, chỉ thêm giá trị mặc định cho một khóa map).
- Operation OpenAPI bị chạm, oasdiff: không có.
- Chỗ dùng trên màn hình: không sửa màn. Nút Hủy / In nhãn / tra hành trình của vận đơn SPX hiện theo `Capabilities`
  sẵn có (màn đọc khả năng từ API tài khoản hãng).
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: `go test -race -run '<test mới>' ./internal/adapters/carrier/spx/` (lẻ khi viết), cả gói `spx`, `spxtest`
  build; `go test -run 'SPX\|CarrierWebhook' ./internal/platform/config/`; `go test -run '^TestWireM3_KeepsM1Parts$' ./cmd/crm/`;
  còn lại ở ci-task. Không e2e (kế hoạch Task 130 không có e2e).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (mục fulfillment
  `Unsupported`, `CarrierError`, `platform/webhooks`), mẫu `vtp/{cancel,track,webhook,labels}.go`, phần SPX của Task 129
  (`call`, `do`, `transportErr`, `classifyFail`, `afterSend`, `sign`, `money`, `downloadAllowed`, `searchData`),
  `carriertest.Run`.
- Dùng lại / viết mới vì: dùng lại client ký của Task 129 (`call` cho 1.3, 1.4, 1.5, 2.2; `sign` cho kiểm chữ ký
  webhook — cùng công thức theo 4.1), `do` + `transportErr` cho tải nhãn, bảng lớp lỗi (`classifyFail`, `afterSend` thêm
  loại việc hủy, nhãn), `money` cho phí thực tế, `searchData`/`searchOrder` của `LookupByCode` (thêm `routes`). Không dùng
  `downloadAllowed` cho link nhãn: link nhãn chỉ nhận đúng scheme + host của `SPX_BASE_URL` (chặt hơn `*.spx.vn` của tệp
  địa chỉ, theo sự thật gọi thử: `awb_link` cùng host test-stable.spx.vn). Kiểm webhook, nhãn, hủy viết mới trong gói
  `spx` (dây riêng của SPX: `fail_list` theo `tracking_no`, `awb_link` có access_token), hình dạng giống VTP nhưng mỗi
  hãng một lý do thay đổi (như Task 129).

## Soát thiết kế

Mục 5:
- 5.1, 5.2, 5.3, 5.4, 5.7, 5.9, 5.10: không áp dụng — adapter không chạm database; lõi fulfillment không đổi.
- 5.5, 5.6: hủy là việc đổi trạng thái ở hãng: lỗi sau khi gửi (quá giờ, 5xx, thân hỏng, 1002, 9900x) → `unknown_outcome`
  (lệnh hủy in_doubt, lõi tra lại bằng `Track`), không tự gửi lại. Tra hành trình, nhãn, phí là việc đọc: lỗi tạm → chưa
  gửi. 13002 (không hủy được) → tra 1.3 rồi trả `CancelDone` (đã hủy 7001) / `CancelRejectedPickedUp` (đã lấy, đang
  giao…) / `CancelPending` (còn chờ lấy: lõi ghi lệnh tra trạng thái).
- 5.8: chỉ gói adapter nhập `net/http`; module không đổi.
- 5.11: không thêm thư viện.
- 5.12: theo mẫu VTP (Task 126) và phần 1 của SPX.
Mục 6:
- 6.1, 6.3, 6.4, 6.5, 6.11, 6.13: không áp dụng (không database, không quyền mới).
- 6.2: hủy lại đơn đã hủy → 13002 → tra 1.3 thấy 7001 → `CancelDone`; `CancelIdempotent` vẫn false (tài liệu không
  nói hủy lặp được). Webhook lặp: khóa sự kiện `spx:<mã>:<status_code>:<thời điểm UTC>` giống nhau → lõi chống trùng.
- 6.6, 6.8: lớp lỗi như trên; webhook chỉ là tín hiệu (B10): lõi tra lại bằng 1.3, không tin `status_code` của thân
  (VC17). Ingest lưu rồi trả 200 ngay (mô hình sẵn có), trong 3 s của SPX.
- 6.7: 429 → `rate_limited` theo `Retry-After` (cả khi tải nhãn).
- 6.9: hạn giờ client: hủy, tra, nhãn 15 s; tải nhãn trong hạn riêng 15 s; nhãn ≤ 20 MiB.
- 6.10: phí thực tế (số JSON) → `int64` đồng bằng `money`; 0 hay âm → coi như chưa báo (nil).
- 6.12: không log, không đưa vào lỗi: `awb_link` (có `access_token`), `message` của hãng, `message` của bước hành trình
  (có thể có tên/SĐT), `driver_phone_number`, `sender_*`/`deliver_*` của webhook. Link nhãn chỉ tải khi cùng scheme +
  host với `SPX_BASE_URL`, không theo chuyển hướng (chống SSRF, như Task 107). Webhook: HMAC-SHA256 trên byte thô, so
  sánh hằng thời gian (`hmac.Equal`).

## Quyết định thay chủ shop

- **QĐ-130-1 (bí mật webhook SPX):** ở ingest, `CarrierWebhookSecrets["spx"]` mặc định = `SPX_APP_SECRET`;
  `CARRIER_SPX_WEBHOOK_SECRET` đặt trùng thì nhận, đặt khác → lỗi khởi động. Vì sao: 4.1 nói SPX ký webhook bằng
  app-secret như mọi request, nên bí mật đúng chỉ có một; app-secret do SPX cấp có thể ngắn hơn 32 ký tự (mẫu tài liệu
  15 ký tự) nên không bắt đặt biến `CARRIER_*` (luật ≥ 32 ký tự sẽ chặn); đặt khác thì mọi webhook bị từ chối im lặng.
  Adapter vẫn nhận bí mật qua tham số (luật chung của lõi, contract: bí mật rỗng → false). Phương án khác: (a) bắt đặt
  `CARRIER_SPX_WEBHOOK_SECRET` = app-secret (hỏng khi secret < 32 ký tự); (b) adapter dùng thẳng app-secret của nó, bỏ
  tham số (trái contract chung). Dễ đảo: một hàm `spxWebhookSecret` trong `config.go`.
- **QĐ-130-2 (header của webhook):** đòi đúng một `timestamp`, `random-num`, `check-sign` (cần để dựng chuỗi ký);
  `app-id` có thì phải là app-id của ứng dụng, thiếu thì dùng app-id của adapter; không kiểm độ cũ timestamp. Vì sao:
  4.1 chỉ ghi "chữ ký giống request", không liệt kê header; không có timestamp/random-num thì không kiểm được (từ
  chối là phía an toàn). Gửi lại thân cũ chỉ là tín hiệu tra lại (B10) nên không cần cửa sổ thời gian. Câu hỏi ghi ở
  `docs/carriers/spx.md` để hỏi SPX khi lên live.
- **QĐ-130-3 (hủy gặp 13002):** tra 1.3 rồi: 7001 → `CancelDone`; 1001/5001 → `CancelPending`; trạng thái khác →
  `CancelRejectedPickedUp`; `CancelIdempotent` = false. Vì sao: 13002 gộp cả "đã hủy" và "đã lấy"; sau hủy vài giây
  status mới thành 7001 (thử thật 30/11) nên 1001 lúc đó có thể là đang hủy → pending để lõi tra lại, không đoán.
  Phương án khác: 13002 → luôn rejected_picked_up (sai khi hủy lần hai hay đang hủy).
- **QĐ-130-4 (phí thực tế):** `Tracking.FeeActual` = `fee_info.actual_shipping_fee` của 2.2, chỉ hỏi khi trạng thái
  khác 1001/7001; 2.2 lỗi hay phí 0 → nil, không làm hỏng lần tra hành trình. Vì sao: lõi đã có chỗ nhận (`fee_actual`
  qua ApplyTracking); phí là phần phụ, lần tra sau đọc lại. Phương án khác: trả lỗi khi 2.2 lỗi (một API phụ làm hỏng
  cả đồng bộ trạng thái).
- **QĐ-130-5 (link nhãn):** chỉ tải `awb_link` cùng scheme + host với `SPX_BASE_URL` (theo điều phối và thử thật:
  cùng host test-stable.spx.vn), không theo chuyển hướng; thân JSON → `rejected spx_label_not_found`; có mã trong
  `fail_list` → không in cả lô. Phương án khác: nhận `*.spx.vn` như tệp địa chỉ (rộng hơn, chưa cần).
- **QĐ-130-6 (bước hành trình):** `SubStatus` = tên trạng thái (`status`) của tài liệu, không chép `message` của bước
  (có thể có tên/SĐT shipper); `Reason` rỗng. Phương án khác: lọc SĐT khỏi message (dễ sót).
- Bảng kê COD: không làm `statement.go` (chủ shop: "họ ko cung cấp thì bỏ qua"); `Capabilities.Statement = false`.
- Giới hạn kích thước "tổng ≤ 180 cm" (1.2) không cần mã mới: mỗi cạnh ≤ 60 cm (Task 129) đã bảo đảm; ghi bảng mâu thuẫn
  tài liệu vào `docs/carriers/spx.md`. Các lựa chọn 15 kg, `high_value_processing_collection = 1`, 30 mã của Task 129
  khớp ghi chú điều phối, không sửa.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| VC11 hủy đơn chờ lấy → done, thân 1.4 đúng user + mã; hủy lần hai (13002, 1.3 = 7001) → done; VC12 đã lấy (2001) + 13002 → rejected_picked_up; 13002 khi 1.3 = 1001/5001 → pending; 13002 rồi 1.3 lỗi khóa → auth | `TestCancel` | `go test -race -count=1 ./internal/adapters/carrier/spx/` | trước khi viết mã: `--- FAIL: TestCancel` (ErrNotSupported); sau: `ok … spx 4.165s` |
| Lớp lỗi hủy: 13001 rejected; 99001 fail_list / 1002 / quá giờ sau khi gửi → unknown_outcome; 99004, 503 → not_sent; 429 rate_limited; mã rỗng không gọi mạng; thiếu khóa → auth | `TestCancelErrors` | như trên | `ok` |
| VC05 hành trình 1.3: mọi bước routes, Unix giây → UTC, khóa `spx:<mã>:<code>:<RFC3339>`, 3001 unknown, SubStatus tên trạng thái, không SĐT/tên; phí 2.2 làm tròn 32400.4 → 32400; COD nil; thân 1.3 theo tracking_no_list | `TestTrack` | như trên | trước: FAIL; sau: `ok` |
| Track theo mã CRM (order_id_list); 1001/7001 không gọi 2.2; phí 0 → nil; 2.2 lỗi → hành trình vẫn có, phí nil; 13251 → not_sent; hai mã rỗng không gọi; 429 | `TestTrackEdges` | như trên | `ok` |
| GetStatus (B10): status_code hiện tại, thời điểm bước cùng mã, khóa trùng khóa Track | `TestGetStatus` | như trên | `ok` |
| Nhãn 1.5: hai mã → PDF, Pages 2, tải 1 lần; thân tracking_no_list | `TestLabels` | như trên | trước: FAIL; sau: `ok` |
| Nhãn: 0/31 mã, mã rỗng chặn trước mạng; 30 mã qua; 13201 → rejected; đơn hủy (JSON 1000) → spx_label_not_found; link ngoài host → permanent, không tải (SSRF); 302 không theo; 403; 429; không phải PDF; lỗi không lộ access_token | `TestLabelsErrors` | như trên | `ok` |
| VC17 chữ ký webhook đúng → true; hex hoa; thiếu app-id dùng app-id adapter; sai bí mật/rỗng, thân bị sửa ("đã giao" giả), thiếu/lặp header, app-id khác, timestamp không chuẩn → false | `TestVerifyWebhook` | như trên | trước: FAIL; sau: `ok` |
| Tách webhook: 3 mẫu 4.1 → một tín hiệu (mã SPX, mã CRM, khóa UTC), không SĐT; status số; thiếu thời điểm/mã → khóa rỗng; thân hỏng, mảng, thiếu mã, status lạ → lỗi | `TestSplitWebhook` | như trên | `ok` |
| Contract chung đủ khả năng mới (Cancel, Track, Webhook với testdata/spx/webhook.json, Labels + LabelsBatch) trên spxtest | `TestContractSPX` | như trên | `--- PASS` (lần đầu FAIL "SplitWebhook trả kết quả có SĐT": mã mẫu có dãy 0 + 9 số → đổi mã mẫu) |
| QĐ-130-1: ingest bí mật webhook spx mặc định = SPX_APP_SECRET (cả khi ngắn); đặt trùng nhận; đặt khác → lỗi nêu tên biến, không in bí mật; không SPX → rỗng; worker không đọc | `TestLoadSPXWebhookSecret` | `go test -count=1 -run 'SPX\|CarrierWebhook' ./internal/platform/config/` | trước: FAIL; sau: `ok … config 0.379s` |
| production + SPX: lệnh vận chuyển và một nguồn webhook `spx` | `TestWireM3_KeepsM1Parts/production_+_SPX` | `go test -count=1 -run '^(TestWireM3_KeepsM1Parts\|TestCheckM3Unique\|TestWireM3_FakeWebhookSecretByRole)$' ./cmd/crm/` | `ok … cmd/crm 0.780s` |
| Cổng của task (bản đã gộp main 5a228d58): mọi cổng tĩnh + test gói đổi và phụ thuộc (`-race`: cmd/crm, carrier, carriertest, spx, spxtest, config; thường: các gói nhập config) | toàn bộ cổng | `ci-task.sh` (GitHub run 46364889589) | `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh 5a228d58…)`. Lần trước (run 46363572028) đỏ: funlen `config.Load`, gosec G101/G705 trong spxtest, jscpd 2 đoạn trùng (`failOf`/`findFail` → `failBy`; `byTracking`), gitleaks (chuỗi giả trong spx_test.go) — đã sửa, không nới cổng. Lần đầu bị hạn 10 phút của lệnh nền cắt giữa chừng, không có kết quả |

### Tệp trong lượt review (số dòng)

`cmd/crm/wire_m3_test.go` 130, `docs/carriers/spx.md` 260, `docs/tasks/task-130.md`, `internal/adapters/carrier/carriertest/testdata/spx/webhook.json` 27,
`internal/adapters/carrier/spx/{adapter.go 97, cancel.go 73, cancel_test.go 117, client.go 141, contract_test.go 15, errors.go 208,
labels.go 111, labels_test.go 101, lookup.go 61, order.go 284, track.go 175, track_test.go 126, webhook.go 123, webhook_test.go 132}`,
`internal/adapters/carrier/spx/spxtest/server.go` 707, `internal/adapters/carrier/spx/testdata/webhook_{in_transit,pending_pickup,pickup_failed}.json` 4 mỗi tệp,
`internal/platform/config/{config.go 725, spx_test.go 106}`.

## Test bị xóa hoặc tắt

(không có)

## E2E viết sẵn, chưa chạy

(không có: kế hoạch Task 130 không có e2e; ca VC05, VC11, VC12, VC17 với SPX ở test của gói `spx`; TI02 bỏ — không có
bảng kê SPX.)

## Khác kế hoạch

- Không có `statement.go`, `statement_test.go`, `testdata/statement_spx_v1.xlsx` (CS-30/11-1: SPX không có đối soát).
- Thêm `cancel_test.go`, `labels_test.go` (kế hoạch chỉ ghi track/webhook/statement test); sửa `internal/platform/config`
  (QĐ-130-1) và `cmd/crm/wire_m3_test.go` (ca "production + SPX" giờ có một nguồn webhook `spx`).
- Không sửa `internal/adapters/carrier/webhook.go`, `fulfillment/webhook_source.go`, `cmd/crm/wire_m3.go` (phần URL
  chung của Task 619).

## Việc phát hiện thêm

- **Việc sau: bật cờ 619 cho SPX.** Lượt gộp main (30/11) chưa có Task 619 (nhận webhook ở URL chung `/hooks/spx`
  không khóa tuyến). Tới khi bật: SPX gửi `/hooks/spx` → nguồn hãng trả `fulfillment.ErrNoRouteKey`, tín hiệu không
  vào; trạng thái SPX vẫn về qua lệnh tra trạng thái định kỳ (Track 1.3).
- Hỏi SPX khi lên live (ghi ở `docs/carriers/spx.md`): webhook có kèm `timestamp`/`random-num`/`app-id` không; host
  `awb_link` của live; `actual_shipping_fee` gồm những phí nào.
- `docker/compose.prod.yml` (việc của Task 129, vẫn mở): thêm biến SPX cho `ingest` thì webhook SPX dùng được bí mật
  mặc định.

## Reviewer

Kết luận: **ĐẠT** (lượt 1, reviewer trên `git diff --cached` của bản đã gộp main 0a6e8068). Phát hiện phải sửa: không có.

- Tệp reviewer đã đọc: đọc hết `spx/{cancel,cancel_test,track,track_test,labels,labels_test,webhook,webhook_test,client,lookup}.go`;
  phần sửa và diff của `spx/{errors,adapter,order,contract_test}.go`, `spxtest/server.go`, `docs/carriers/spx.md`,
  `cmd/crm/wire_m3_test.go`, `config/{config.go (300–369, 490–552), spx_test.go}`; testdata webhook (4 tệp); tệp liên quan
  không sửa (`carrier/webhook.go`, `wire_m3.go`, `fulfillment/webhook_source.go`, `types.go`, `cancel_command.go`); tài liệu
  SPX 1.3, 1.4, 1.5, 2.2, 4.1.
- Ghi chú không bắt buộc (không sửa, không ảnh hưởng tính đúng): `findFail` → `failBy` gộp trong cùng commit hành vi
  (làm để qua jscpd); `GetStatus` không có thời điểm bước nào thì khóa không kèm giờ (1.3 luôn có `routes[].timestamp`);
  `Pages` đếm cả mã lặp (lõi không đọc); webhook dùng thật sau Task 619 và biến SPX cho ingest (đã ghi việc sau).
