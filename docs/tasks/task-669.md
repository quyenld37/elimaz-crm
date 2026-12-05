# Task 669 — Sửa lỗi CRM lộ ra khi chạy e2e website với CRM thật

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A — bốn việc nhỏ do phiên điều phối giao 05/12 (chạy e2e website với CRM thật): (1) seed bật thêm "Hãng giao hàng B"; (2) soát thứ tự thuộc tính theo từng mẫu; (3) cổng api dev 4190 → 4197; (4) ảnh công khai đọc ẩn danh.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không (chỉ `package main` của `cmd/crm`: `webCarrierSeed` thêm `Also`, hàm mới `webCarrierRefOf`, `(*fixtureApply).webCarrierAccount`, kiểu cờ `stringList`, hằng `maxWebCarriers`; `parseWebCarrierFlags` nhận `[]string` thay cho `string`, một chỗ gọi `runSeedWebFixture`). `tools/loadkit` chỉ đổi giá trị mặc định cờ `-base`.
- Gói phụ thuộc ngược (go list): `cmd/crm` không ai nhập; `tests/deploy` (test mới), `internal/platform/files` (test mới, vùng rủi ro cao → chạy cả bộ của vùng).
- Operation OpenAPI bị chạm, oasdiff: không.
- Chỗ dùng trên màn hình: không (chỉ mặc định proxy của Vite dev `console/vite.config.ts` 4190 → 4197 và chú thích, README).
- Câu sqlc, bảng, pha migration: không. Seed dùng public API có sẵn của fulfillment (`EnsureCarrierAccount` ghép theo `(carrier_key, external_account_ref)`, `GetAccount`, `UpdateAccount`, `EnsureSeedLocations`, `SaveWebCarrierSettings`).
- Cấu hình: `docker/seaweedfs/s3.json` (dev) thêm danh tính `anonymous` chỉ `Read:crm-public`; `docker/compose.dev.yml` cổng máy api mặc định `${CRM_API_PORT:-4197}` (container vẫn 4190); mặc định 4197 ở `loadtest/run.sh`, `loadtest/k6/common.js`, `scripts/demo/mot-don-compose.sh`, `scripts/ops/image-check.sh`, `tools/loadkit`; chú thích `Makefile`, `scripts/demo/mot-don-di-tron.sh`, `console/{README.md,playwright.config.ts,e2e/fixtures.ts}`. Không đổi: `PORT` trong container, `config.go` mặc định 4190, `compose.prod.yml`, tunnel `crm-api:4190`, `spikes/flashsale` (máy chủ riêng của phép đo), các tệp task cũ.
- Test sẽ chạy: `cmd/crm` (`TestSeedWebFixture_*`, `TestRunSeedWebFixture_Refusals`, `TestRunSeedWebFixture_*`), `internal/platform/files` (`TestPublicBucket_AnonymousReadOnly` trên SeaweedFS dev thật), `tests/deploy` (`TestSeaweedIdentities_*`), theo `scripts/agent/ci-task.sh` (từ xa).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `fulfillment.EnsureCarrierAccount`, `UpdateAccount`, `SaveWebCarrierSettings` (bước hãng có sẵn của Task 511), `filestest.S3FileStore`, `filestest.S3Config`, `tests/deploy` `seaweedActions`.
- Dùng lại / viết mới vì: tách thân vòng lặp cũ thành `webCarrierAccount` (cùng logic, chạy cho từng tên), không viết đường mới. `stringList` là cờ lặp lại tối thiểu của gói `main` (thư viện chuẩn `flag` không có sẵn kiểu lặp; không có bản dùng chung trong repo).

## Soát thiết kế

- 5.x: lệnh seed chỉ chạy dev/test/staging (`errSeedFixtureProduction`), vai trò migrate, một transaction như cũ; audit như màn hình. Không đổi kiến trúc.
- 6.x: seed một tiến trình, một transaction; khóa nhóm 8 (ADR-46) theo thứ tự carrier_accounts → carrier_locations → channel_carrier_settings như cũ; nhiều tài khoản hãng khóa lần lượt theo thứ tự cờ (không có đường ghi song song nào khác khóa nhiều tài khoản giả này cùng lúc; không có test deadlock vì chỉ lệnh seed chạm).
- Bảo mật (mục 4): danh tính `anonymous` chỉ `Read` đúng bucket công khai (không `List` → không liệt kê khóa; không ghi; không bucket riêng tư, gốc, tạm, xuất); bucket này theo spec 04 mục 16 vốn công khai (khách xem qua Cloudflare). Tệp prod nằm ngoài repo, không đổi ở task này.

## Giao diện

Không áp dụng: không chạm `console/src` (chỉ `vite.config.ts`, README, chú thích e2e).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| (1) Seed A rồi A+B: thêm đúng 1 tài khoản `web-e2e-2` hiện trên web, cài đặt không đổi; báo phí web ra A (ưu tiên, đầu), B; chạy lại 0; bỏ B khỏi cờ 0 thay đổi | `cmd/crm` `TestSeedWebFixture_TwoWebCarriers` | `scripts/agent/ci-task.sh` (từ xa, blacksmith, run 47457353859; mọi gói dưới chạy `-race`) | `ok elimaz.com.vn/crm/cmd/crm 8.844s`; `REMOTE-TEST XANH`, `CI-TASK XANH` |
| (1) Cờ sai: tên sau rỗng, trùng tên không phân biệt hoa thường, quá 5 hãng → `errSeedFixtureUsage` | `TestRunSeedWebFixture_Refusals` (thêm 3 ca) | như trên | qua (cùng gói `cmd/crm`) |
| (1) Một hãng như cũ | `TestSeedWebFixture_WebCarrier`, `TestRunSeedWebFixture_*` | như trên | qua (cùng gói `cmd/crm`) |
| (4) GET ẩn danh ảnh `crm-public` 200 đúng nội dung; GET ẩn danh `crm-private`, liệt kê `crm-public`, PUT ẩn danh → 403 | `internal/platform/files` `TestPublicBucket_AnonymousReadOnly` (SeaweedFS compose dev của CI, `s3-bootstrap` với `docker/seaweedfs/s3.json` mới) | như trên | `ok elimaz.com.vn/crm/internal/platform/files 70.310s` (cả bộ vùng rủi ro cao) |
| Cổng tĩnh: lint, jscpd, test kiến trúc, gitleaks…; `tests/deploy`, `tools/loadkit` | — | như trên | lượt 1 (run 47456691818) đỏ: forbidigo `http.DefaultClient` trong test mới, jscpd lời gọi báo phí lặp ở hai test → sửa (`http.Client` có `Timeout`, hàm `quoteWeb`); lượt 2: `static: success`; `ok tests/deploy 24.450s`, `ok tools/loadkit 3.522s` |
| (4) `anonymous` chỉ đúng `[Read:crm-public]`; kho ngoài giả không có `anonymous` | `tests/deploy` `TestSeaweedIdentities_AnonymousOnlyReadsPublic` | `go test ./tests/deploy/ -run TestSeaweedIdentities -count=1` (tĩnh, đọc tệp) | `ok elimaz.com.vn/crm/tests/deploy 0.506s` |
| Build, vet | — | `go build ./cmd/crm && go vet ./cmd/crm`; `go vet ./internal/platform/files/` | OK; VET-OK |

## Kết luận các mục không sửa mã

- **(2) Thứ tự thuộc tính:** CRM chủ ý dùng một thứ tự chung cho cả shop, không phải lỗi API → không sửa. Bằng chứng: bảng nối `catalog.product_attribute_values` (migration 0120) không có cột thứ tự; API web sắp theo `position` chung của thuộc tính rồi của giá trị (`internal/queries/webcatalog/webcatalog.go` `compareAttr`, `attachAttributes`; câu `queries/webcatalog/taxonomy.sql` `Attributes … ORDER BY position`, `AttributeValues … ORDER BY attribute_id, position`), `WebAttr.position` là vị trí của thuộc tính; màn phân loại mẫu (`SetClassificationRequest.attributeValueIds`) không có thứ tự. Đã ghi từ Task 218 (`docs/tasks/task-218.md`, Việc phát hiện thêm 4: "Thứ tự giá trị thuộc tính là vị trí chung của giá trị … vd `test-skirt-long` có "Chéo Hàn nhập" trước "Tơ Hàn" ở fixture; ở CRM "Tơ Hàn" có trước"). Spec, ADR không có dòng riêng về thứ tự theo mẫu. Muốn theo từng mẫu: thêm cột vị trí ở bảng nối + màn kéo thả — việc mới, chủ shop quyết.
- **(4) crm-thu, compose prod:** trước task này không nơi nào cho đọc ẩn danh `crm-public` (dev `s3.json` không có `anonymous`; tệp danh tính prod ngoài repo, RUNBOOK chỉ nói quyền `crm-app`, `crm-filesync`; không có tuyến tên miền ảnh trong tunnel hay `compose.prod.yml`). crm-thu chạy `compose.dev.yml` + `docker/seaweedfs/s3.json` của repo nên cũng từ chối đọc ẩn danh, và theo cấu hình đã biết (`compose.thu.yml` chỉ định tuyến `crm-thu`, `hooks-thu`) không có tên miền ảnh công khai → ảnh website trên crm-thu không tải được. Không vào máy chủ để kiểm `.env` (chưa có OK). Việc máy chủ ghi ở RUNBOOK "Ảnh công khai đọc ẩn danh".

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

Không có trong kế hoạch mốc: việc do phiên điều phối giao 05/12. Hãng B báo cùng phí cố định 30.000 của hãng giả (fixture website ghi 45.000): `FAKECARRIER_QUOTE_FEE` là một phí cho mọi tài khoản và yêu cầu báo phí không mang tài khoản; test price-review của website không kiểm phí B.

## Việc phát hiện thêm

- Website cần thêm `--web-carrier "Hãng giao hàng B"` vào lệnh seed của `.github/workflows/crm-integration-e2e.yml` (dòng 183, 212) và bỏ `test.skip(onCrm, ONE_CARRIER)` ở `price-review.spec.ts` — việc phía website.
- Máy chủ (cần OK chủ shop): tệp danh tính SeaweedFS thêm `anonymous` `Read:<tiền tố>public`, tên miền ảnh qua Cloudflare, `FILES_PUBLIC_BASE_URL` (RUNBOOK mục mới).
- crm-thu đang dùng `s3.json` cũ: cần đưa bản có commit này lên và khởi động lại `seaweedfs` mới đọc ẩn danh được; vẫn thiếu tên miền ảnh.

## Reviewer

Kết luận: ĐẠT (lượt 1, 05/12/2026). Không phát hiện ảnh hưởng tính đúng hay an toàn.

- Đã đối chiếu: (1) cờ lặp từ chối tên rỗng ở mọi vị trí, trùng hoa thường, quá 5, phí không kèm tên; hãng đầu giữ `web-e2e`, ưu tiên, phí dự phòng; thứ tự khóa ADR-46 nhóm 8 giữ nguyên. (2) Kết luận thứ tự chung khớp mã (migration 0120 không cột thứ tự, `compareAttr`, `taxonomy.sql`, task-218). (3) Không sót chỗ cổng máy api dev; các chỗ còn 4190 đều là cổng trong container hay prod. (4) `anonymous` chỉ `Read:crm-public` (SeaweedFS khớp đúng tên bucket); `checkS3` không đổi; awk của `bootstrap.sh` không vướng; chính sách bucket chỉ có Deny cho `crm-app`, `crm-filesync`.
- Ghi chú không chặn: `crm-public` giữ phiên bản nên GET theo `versionId` đọc được bản cũ nếu biết mã (không đoán được, không có List) — có thể thêm ca `?versions` phải 403; test ghi `test-anonymous/*` không dọn (như test S3 khác); đổi thứ tự cờ đổi tên hai tài khoản `web-e2e`/`web-e2e-2`.
