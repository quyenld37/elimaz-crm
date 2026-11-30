# Task 129 — SPX phần 1

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m3-van-chuyen.md` (Task 129, M3-38; mở lại CS-30/11-1; luật chung
"Phần D"; Interface theo Task 125). Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): `spx.New` đổi chữ ký `New(config.Config)` → `New(spx.Config)`;
  chỗ dùng: `internal/adapters/carrier/registry.go:26` (`carrier.All`) và `internal/adapters/carrier/carriertest/contract_test.go:50`
  (`TestContractFrames`) — 2 chỗ, sửa cả hai. Thêm mới: `spx.Config`, `spx.Adapter` (đủ phương thức của
  `fulfillment.CarrierAdapter` cho phần 129), `spx/spxtest.Server`, `carrier.SPXOn`, `carrier.Adapters`,
  `config.Config.SPX` (`config.SPXConfig{AppID, AppSecret, BaseURL, AddressFile}`). `carrier.FakeOn` giữ nguyên, chỗ
  dùng trong `cmd/crm/wire_m3.go:58` đổi sang `carrier.Adapters(cfg)`.
- Gói phụ thuộc ngược (go list): `internal/adapters/carrier/spx` ← `internal/adapters/carrier` ← `cmd/crm`;
  test: `carriertest_test`. `internal/platform/config` có 16 gói nhập (chỉ thêm trường, không đổi ký hiệu cũ).
- Operation OpenAPI bị chạm, oasdiff: không có.
- Chỗ dùng trên màn hình: `console/src/screens/carriers/carrierRules.ts` `credentialFields("spx")` → hai ô `user_id`,
  `user_secret` (trước: một ô `token`, adapter không đọc được), test `carrierRules.test.ts`.
- Câu sqlc, bảng, pha migration: không có (địa giới SPX ghi vào `fulfillment.carrier_locations` sẵn có qua lệnh đồng
  bộ của Task 109, tên SPX làm `carrier_code`).
- Test sẽ chạy: `go test -race ./internal/adapters/carrier/...` (spx mới, carriertest, registry),
  `go test ./internal/platform/config/ -run 'SPX'`, `go test ./cmd/crm/ -run '^TestWireM3_KeepsM1Parts$'`,
  console `vitest run src/screens/carriers/carrierRules.test.ts`; còn lại ở ci-task. Không e2e.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (mục `platform/xlsx`,
  `logging.Secret`, `logging.Phone`), `fulfillment.Unsupported`, `fulfillment.CarrierError`, mẫu `vtp/*`
  (client, errors, quote, create, locations, statuses), `carriertest.Run`, `vtptest.Server`.
- Dùng lại / viết mới vì: **không** dùng được `platform/xlsx` (`xlsx.Read`) cho tệp địa chỉ: luật kiến trúc (j)
  (`tests/arch`, `TestBoundariesRealCode`) chỉ cho adapter hãng nhập phần công khai của fulfillment,
  `platform/{logging,telemetry,config,webhooks}` và thư viện chuẩn (lượt ci-task đầu đỏ ở đây) → viết bộ đọc `.xlsx`
  tối thiểu bằng `archive/zip` + `encoding/xml` trong gói (`spx/xlsxfile.go`: trang đầu theo workbook, chuỗi chung,
  inlineStr, chặn zip bomb); không nới luật. Dùng lại `fulfillment.Unsupported` (phần Task 130), `carriertest.Run`, `logging.Secret` (app-secret). Viết mới client, lớp lỗi,
  máy chủ giả trong gói `spx`: dây của SPX khác VTP (chữ ký HMAC thân, phong bì `ret_code`, lô `fail_list`, không mã
  truy cập); kiểu `kind`/`afterSend`/`classifyHTTP` có hình giống VTP nhưng mỗi hãng một lý do thay đổi (bảng mã lỗi
  của hãng) nên để riêng trong gói hãng (CLAUDE.md "Logic nghiệp vụ … ở lại", như `vtp` không dùng chung với `fake`).
  Lượt ci-task đầu jscpd báo 15 đoạn trùng mới (spx với vtp, vtptest, fake, cash, order test): không thêm baseline;
  viết lại hình dạng từng đoạn (bảng `opOf`, `reply`/`do`, `errorCode`, vòng `mapRoute`, `classifyHTTP` theo `switch
  status`, `retryAfter` một dòng, helper test) vì mỗi hãng một lý do thay đổi.

## Soát thiết kế

Mục 5 (khớp kiến trúc):
- 5.1, 5.2, 5.3, 5.4, 5.7, 5.9, 5.10: không áp dụng — adapter không chạm database; dữ liệu địa giới đi qua lệnh đồng bộ
  sẵn có của fulfillment.
- 5.5, 5.6: gọi SPX chỉ trong `Execute` của lệnh (adapter được gọi ngoài transaction); lớp lỗi theo bảng ở
  `docs/carriers/spx.md`: không chắc đã tạo → `unknown_outcome` (in_doubt), không tự gửi lại; 13103 (mã đã dùng) → tra
  1.3 rồi trả đúng vận đơn cũ, không tạo thứ hai.
- 5.8: gói `internal/adapters/carrier/spx` nhập `net/http` (adapter, được phép); module không đổi.
- 5.11: không thêm thư viện (excelize qua `platform/xlsx` đã có; `crypto/hmac`, `crypto/rand` chuẩn).
- 5.12: theo mẫu adapter VTP (Task 125): `Config`, `kind` theo việc, máy chủ giả `<hãng>test`, testdata có `_source`,
  contract test.
Mục 6:
- 6.1, 6.3, 6.4, 6.5, 6.11, 6.13: không áp dụng (không database, không quyền mới).
- 6.2: gửi lại cùng `order_id` = mã vận đơn CRM: SPX chặn bằng 13103, adapter tra lại theo mã → idempotent.
- 6.6, 6.8: lỗi phân lớp đúng để hàng đợi lệnh lên lịch lại/`dead`/`in_doubt`.
- 6.7: HTTP 429 → `rate_limited` theo `Retry-After`.
- 6.9: hạn giờ client 10/20/15 s qua ctx; tải tệp địa chỉ trong hạn của lần gọi `Locations`.
- 6.10: tiền `int64` đồng; gửi `cod_amount`, `express_insured_value`, `collect_fee_amount` là số nguyên; khối lượng kg
  viết từ gam nguyên (không float); phí hãng (số JSON) đổi sang `int64` (số lẻ làm tròn).
- 6.12: SĐT, tên, địa chỉ, `user_secret`, app-secret không vào lỗi, log; `message`/`debug_msg` của hãng không chép vào
  lỗi; `config.Config.LogValue` chỉ in `spx_configured`.

## Quyết định thay chủ shop

- **QĐ-129-1 (nối vào hệ):** `carrier.All` dùng `spx.New` thật khi đủ `SPX_APP_ID`, `SPX_APP_SECRET`, `SPX_BASE_URL`,
  không thì giữ khung (mọi khả năng false). Ba biến đặt đủ hoặc không đặt (thiếu một → lỗi khởi động), base URL phải
  `https`. Vì sao: chủ shop muốn chạy trên server thử ngay sau task. Phương án khác: chờ Task 140 mới nối (như VTP).
- **QĐ-129-2 (địa giới):** `Locations` đọc tệp địa chỉ chuẩn của SPX: `SPX_ADDRESS_FILE` (tùy chọn, đường dẫn `.xlsx`
  trên máy chủ) nếu đặt, không thì 5.1 lấy link và tải (chỉ `https` + host `spx.vn`/`*.spx.vn` hoặc cùng host base).
  Tệp phải có cột `State`, `Ward`; có cột `District` có giá trị (địa giới cũ 3 cấp) → lỗi `spx_address_file_v0`; tải
  lỗi → lỗi `spx_address_download`; không bao giờ ghép đoán. Tên SPX = `carrier_code` = `carrier_name`. Vì sao: link
  của môi trường thử trả 403 nên cần đường nạp tay để server thử chạy được, và tệp cũ 3 cấp gửi kèm `version 2` sẽ bị
  13051. Phương án khác: (a) chỉ 5.1 (server thử không đồng bộ được); (b) khớp thẳng theo tên bộ 2025 của CRM trong
  adapter (adapter không đọc được danh mục CRM; ghép đoán).
- **QĐ-129-3 (tiến trình):** `wireM3` dựng bộ adapter bằng `carrier.Adapters(cfg)`: hãng giả bật → như cũ
  (`carrier.All`); không hãng giả mà SPX cấu hình → **chỉ** adapter SPX (không đăng ký khung vtp/best ở chế độ api);
  còn lại rỗng như cũ. Vì sao: lệnh vận chuyển chỉ được nối khi có adapter; production chỉ nên nhận hãng thật đã cấu
  hình. Phương án khác: luôn `carrier.All` (mở mode api cho khung vtp/best ở production — sai).
- **QĐ-129-4:** dùng 1.2 Create Order đồng bộ, không 1.6 V2 (bất đồng bộ, cần hỏi lại 1.7); tài liệu không buộc V2.
- **QĐ-129-5 (bảo hiểm, CS-30/11-1 (e)) — đã thay bằng QĐ-618-2 (Task 618: không khai → từ chối, không lấy COD):** luôn `high_value_processing_collection = 1`; `express_insured_value` =
  `Parcel.DeclaredValue`, kiện không khai giá trị thì lấy tiền COD (giá trị hàng gần nhất adapter có); ≥ 20 000 000 →
  chặn `spx_insured_limit`. **Việc sau: tinh chỉnh khai giá.** Phương án khác: gửi 0 khi không khai (tài liệu bắt buộc
  khi = 1).
- **QĐ-129-6 (cho xem/thử hàng) — đã thay bằng QĐ-618-1 (Task 618: "view" không hỗ trợ, không gửi allow_mutual_check):** `Inspection = try` → `allow_try_on = 1`; `view` → `allow_mutual_check = 1` (đồng
  kiểm). Phương án khác: khai `Inspection = false` (mất tùy chọn tài liệu có).
- **QĐ-129-7:** giới hạn khối lượng lấy 15 kg (2.1 và Suggestions) dù 1.2 ghi 17 kg; thêm chặn cạnh ≤ 60 cm theo
  Suggestions 10084–10086; `parcel_item_name` cố định "Thời trang"; khung lấy hàng = khung đầu của ngày sớm nhất trong 1.1.
- **QĐ-129-8 (màn hình):** ô khóa API của SPX trên màn Tài khoản hãng: `user_id`, `user_secret` (thay ô `token`
  chung), để chủ shop nhập được khóa adapter đọc.

## E2E viết sẵn, chưa chạy

(không có: kế hoạch Task 129 không có e2e; ca VC01–VC03, VC16 với SPX nằm ở test của gói `spx`.)

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Chữ ký đúng vector tài liệu (97e21b23…ba17d); ký đúng byte thân | `TestSignVector` (spx, gói trong) | `go test -race -count=1 -v ./internal/adapters/carrier/spx/` | `--- PASS: TestSignVector` |
| Mọi yêu cầu có app-id, timestamp (giây), random-num, check-sign khớp thân; app-secret sai → auth `spx_1007` | `TestSignedHeaders` | như trên | `--- PASS: TestSignedHeaders` |
| VC01 xác thực: 3.2 khóa đúng OK; sai → `Health{OK:false}` + auth; thiếu khóa → auth, không gọi mạng | `TestCheckConnection` | như trên | `--- PASS: TestCheckConnection` |
| VC02 báo phí đơn mẫu HN → HCM 900 g COD 630.000: Total 32.400 đúng mẫu (trường lạ, null); địa chỉ v2 tỉnh/phường, không district, không SĐT; bảo hiểm 1 + giá trị khai/COD; thử/xem hàng, phí khi không nhận; dịch vụ lạ → từ chối | `TestQuoteSample` | như trên | `--- PASS: TestQuoteSample` |
| Địa chỉ chưa có tên SPX → `address_unmapped` trước khi gọi mạng | `TestUnmappedBeforeNetwork` | như trên | `--- PASS: TestUnmappedBeforeNetwork` |
| Giới hạn VN (cân 0/15,001 kg, cạnh 61, thể tích, COD > 20 tr, bảo hiểm ≥ 20 tr, SĐT, mã đơn > 32) chặn trước mạng, lỗi tiếng Việt, không lộ SĐT; SĐT hợp lệ đi qua | `TestLimitsBeforeNetwork` | như trên | `--- PASS: TestLimitsBeforeNetwork` |
| VC03 tạo vận đơn `E261118ABC123` → order_id đúng mã, khung lấy hàng sớm nhất, mã SPX, phí; drop off không gọi 1.1 | `TestCreateWithRef` | như trên | `--- PASS: TestCreateWithRef` |
| VC16 quá giờ sau tạo → không rõ; LookupByCode → Found; gửi lại → 13103 → cùng vận đơn; 13103 tra không thấy → không rõ | `TestTimeoutThenLookup` | như trên | `--- PASS: TestTimeoutThenLookup` |
| Bảng mã lỗi → lớp lỗi; lỗi 1.1 trước khi tạo → chưa gửi | `TestErrorCodes` | như trên | `--- PASS: TestErrorCodes` |
| 12 mã trạng thái tài liệu → Canonical; 3001, 5001, 6002, mã lạ → unknown | `TestStatuses` | như trên | `--- PASS: TestStatuses` |
| Địa giới: tải qua 5.1 một lần, tỉnh/phường theo tên; 403, tệp 3 cấp, thiếu cột, tệp hỏng → lỗi rõ; `SPX_ADDRESS_FILE` không gọi SPX; link ngoài spx.vn bị chặn | `TestLocationsDownload`, `TestLocationsFileErrors`, `TestLocationsLocalFile`, `TestDownloadURLAllowed` | như trên | 4 × `--- PASS` |
| Gam → kg không float; phí JSON → đồng | `TestWeightKg`, `TestMoney` | như trên | `--- PASS` |
| Bộ đọc .xlsx thư viện chuẩn: trang đầu theo workbook, inlineStr, rich text, cột bỏ; zip bomb, thiếu workbook → lỗi | `TestXLSXRowsInlineAndShared`, `TestXLSXRowsLimits` | `go test -race -count=1 -run TestXLSX ./internal/adapters/carrier/spx/` | `ok … spx 1.626s` |
| (Sửa sau review 1) Tệp nhỏ phình bộ nhớ: ô cột XFD không làm dòng dài quá 64 cột; quá trần dòng dừng ngay (`errTooManyRows`); quá 60 000 dòng → lỗi | `TestXLSXRowsBloat` | `go test -race -count=1 -run 'TestLocationsNoRedirect\|TestXLSX\|TestTimeoutThenLookup' ./internal/adapters/carrier/spx/` | `ok`, cả gói `ok … spx 3.837s` |
| (Sửa sau review 1) Link tải trả 302 → không đi theo, lỗi `spx_address_download`, đích chuyển hướng 0 lần gọi | `TestLocationsNoRedirect` | như trên | trước khi sửa: FAIL "lỗi = <nil> … adapter đi theo chuyển hướng 1 lần"; sau: `--- PASS` |
| (Sửa sau review 1, ghi chú) 13103 ở `ret_code` của lô → tra lại, trả vận đơn cũ | `TestTimeoutThenLookup` (đoạn cuối) | như trên | `--- PASS` |
| Contract chung trên spxtest (khả năng true qua ca, false → ErrNotSupported, không SĐT trong kết quả/lỗi) | `TestContractSPX` | như trên | `--- PASS: TestContractSPX`; gói `ok … spx 2.280s` |
| Cấu hình SPX đủ ba hay không; https; app-id dương; không lộ secret; migrate không đọc | `TestLoadSPX`, `TestLoadSPXInvalid` | `go test -count=1 -v -run TestLoadSPX ./internal/platform/config/` | `--- PASS: TestLoadSPX` |
| `carrier.All`/`Adapters`/`SPXOn`: khung khi chưa cấu hình; adapter thật khi cấu hình; production chỉ spx | `TestSPXWiring`, `TestAll`, `TestManualKeys` | `go test -count=1 -v -run 'TestSPXWiring\|TestAll$\|TestManualKeys' ./internal/adapters/carrier/` | 3 × `--- PASS` |
| `wireM3` production + SPX có lệnh vận chuyển, không nguồn webhook | `TestWireM3_KeepsM1Parts/production_+_SPX` | `go test -count=1 -run '^(TestWireM3_KeepsM1Parts\|TestCheckM3Unique\|TestWireM3_FakeWebhookSecretByRole)$' ./cmd/crm/` | `ok elimaz.com.vn/crm/cmd/crm` (trước khi sửa: FAIL "lệnh = [command.cash.statement_parse]") |
| Khung frames và contract cũ không vỡ | `TestContractFrames`, cả gói carriertest | `go test -race -count=1 ./internal/adapters/carrier/carriertest/` | `ok … carriertest 2.443s` |
| Màn hình: ô khóa SPX `user_id`, `user_secret` | `carrierRules.test.ts` "ô theo hãng…" | `npx vitest run src/screens/carriers/` | `Test Files 5 passed, Tests 54 passed` |
| Cổng của task: mọi cổng tĩnh (build, vet, lint, gen, catalog, jscpd, gitleaks, test kiến trúc, console) + test gói đổi và phụ thuộc (`-race` cho cmd/crm, carrier, carriertest, spx, config) | toàn bộ cổng | `ci-task.sh` (GitHub, run 46356191939) | `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh e01c9869…)`; static success, test (1)–(6) success. Lần 1 đỏ: lint 5, jscpd 15 đoạn trùng, gitleaks 2 (vector tài liệu), ranh giới (j) `spx` nhập `platform/xlsx`; lần 2 đỏ: gocognit `parseAddresses`, gofumpt `order.go`; đã sửa hết, không nới cổng |
| Cổng của task sau sửa review lượt 1 (redirect, phình bộ nhớ .xlsx, 13103 cấp lô) | toàn bộ cổng | `ci-task.sh` (GitHub, run 46358715195) | `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh e01c9869…)`; static success, test (1)–(2) success (`-race` spx, spxtest; thường cmd/crm, carrier, fulfillment) |

## Dừng để hỏi

- `docker/compose.prod.yml` liệt kê biến môi trường từng dịch vụ (khối `x-crm-env`), chưa có `SPX_APP_ID`,
  `SPX_APP_SECRET`, `SPX_BASE_URL`, `SPX_ADDRESS_FILE`. Task không sửa `docker/` (hạ tầng, ngoài phạm vi phiên). Để
  server thử dùng adapter SPX: chủ shop/điều phối thêm bốn biến đó vào môi trường của `api`, `worker`, `ingest` (và gắn
  tệp `.xlsx` nếu dùng `SPX_ADDRESS_FILE`). Không có thì tiến trình chạy như cũ (SPX khung nhập tay).

## Test bị xóa hoặc tắt

- `TestContractFrames` (carriertest): bỏ `spx.New(cfg)` khỏi danh sách khung (SPX có contract riêng `TestContractSPX`
  trên spxtest, và `carriertest/testdata/spx/statuses.json` giờ có mã thật nên khung all-false không còn hợp). Không
  bớt ca nào: khung self, best vẫn chạy.

## Khác kế hoạch

- Thêm tệp `spx/order.go` (dựng đơn chung cho 2.1 và 1.2, giới hạn VN, SĐT, tiền) và `sign_test.go` ngoài danh sách
  Files của kế hoạch; thêm biến tùy chọn `SPX_ADDRESS_FILE` (QĐ-129-2); sửa `cmd/crm/wire_m3.go` (QĐ-129-3),
  `console/src/screens/carriers/carrierRules.ts` (QĐ-129-8).

## Việc phát hiện thêm

- Việc sau: tinh chỉnh khai giá bảo hiểm SPX (QĐ-129-5; Task 618 sửa phần "không khai", QĐ-618-2).

## Reviewer

Lượt 1 (reviewer đọc hết 34 tệp: spx/client.go 1–141, errors.go 1–196, create.go 1–135, auth.go 1–72, order.go
1–281, quote.go 1–79, lookup.go 1–49, statuses.go 1–37, locations.go 1–237, xlsxfile.go 1–183, adapter_test.go 1–594,
spxtest/server.go 1–464, contract_test.go 1–15, sign_test.go 1–64, xlsxfile_test.go 1–75, 4 tệp testdata, spx.md 1–190,
task-129.md 1–148, config/spx_test.go 1–70; diff đầy đủ của spx/adapter.go 1–92, registry.go, registry_test.go,
config.go, wire_m3.go, wire_m3_test.go, main.go, carrierRules.ts/.test.ts, carriertest/contract_test.go,
carriertest/testdata/spx/statuses.json, danh-muc-dung-chung.md): **CẦN SỬA**, 2 phát hiện:
1. Tải tệp địa chỉ đi theo chuyển hướng (client mặc định theo 10 redirect) → vượt chặn SSRF của `downloadAllowed`.
   Sửa: bản sao client với `CheckRedirect = ErrUseLastResponse`, 3xx là lỗi tải (`locations.go`); test
   `TestLocationsNoRedirect` (đỏ trước khi sửa).
2. Bộ đọc .xlsx có thể phình bộ nhớ (ô cột XFD làm dòng 16 384 ô; dựng hết mọi dòng rồi mới kiểm trần). Sửa: đọc dần
   từng `<row>` bằng `xml.Decoder`, dừng ngay khi quá trần dòng (`errTooManyRows`), bỏ ô từ cột 64 (`xlsxfile.go`);
   test `TestXLSXRowsBloat`.
Ghi chú không bắt buộc đã làm: 13103 ở `ret_code` cấp lô cũng tra lại (`create.go`, đoạn cuối `TestTimeoutThenLookup`);
câu lỗi `spx_insured_limit` nói rõ lấy COD khi không khai giá trị. Để nguyên: tải 5xx ra `rejected` (người bấm đồng bộ
lại).

Lượt 2 (đọc lại toàn bộ `spx/xlsxfile.go` 1–221, `spx/locations.go` 1–244; `spx/client.go` 84–141, `spx/create.go`
53–139, `spx/order.go` 38, 119, 154–218, `spx/spxtest/server.go` 38–61, 195–226, 443–456, `spx/adapter_test.go`
415–480, 588–615, `spx/xlsxfile_test.go` 55–102, `docs/carriers/spx.md` 74–76, 87–88, 168, `docs/tasks/task-129.md`;
`git diff --cached --stat` 34 tệp; grep chỗ gọi `.do(`): hai phát hiện lượt 1 đã sửa, mỗi chỗ có test; ghi chú 13103
cấp lô đã làm; không phát hiện mới, không test bị xóa/tắt/nới. Ghi chú không bắt buộc (thông báo của
`TestXLSXRowsBloat` khi `rows` nil sẽ panic thay vì in lỗi — test vẫn đỏ): để nguyên.

Kết luận: ĐẠT

## Gộp vào main

- Phiên gộp tuần tự 30/11. `git merge --no-ff --no-commit task-129` trên main (bbde57d7): **không xung đột văn bản**;
  git tự gộp `docs/danh-muc-dung-chung.md` (main thêm mục của Task 607/608, nhánh thêm mục SPX — hai khối khác chỗ).
- Phía main từ điểm tách (e01c9869, 18 commit) trong `cmd/crm` chỉ chạm `softdelete*.go`; ở `internal/modules/fulfillment` (gói adapter SPX nhập) chỉ thêm tệp mới, `CarrierAdapter` không đổi; không trùng
  tên khai, không chạm `wire_m3.go`, `registry.go`, `config.go`.
- Trên máy: `go build ./...` qua; `go vet ./cmd/crm/ ./internal/adapters/carrier/... ./internal/platform/config/` qua.
- Reviewer (gộp, lượt 1): **ĐẠT** — không va chạm ngữ nghĩa (cmd/crm, registry, config, tests/arch luật (j), console
  carrierRules); danh mục dùng chung khớp `go doc`; chỉ ghi chú sửa câu chữ mục này (607/608, fulfillment) — đã sửa.

### Gộp vào main — chốt (phiên điều phối SPX, 30/11)
Phiên gộp tự động dừng do hết hạn mức sau khi reviewer ĐẠT. Cây gộp 83cec69c không đổi; merge-test trên GitHub XANH (run 46372262012, 101 gói theo danh sách + race gói sửa; cổng tĩnh xanh). Chốt commit gộp.
