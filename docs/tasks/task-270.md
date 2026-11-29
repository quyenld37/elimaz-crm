# Task 270 — Sổ đêm mở: các bước, bấm giờ, hai mốc đi/dừng, người quyết

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m7-dang-nhap-khoi-dong.md` (Task 270 = M7-25). Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): chỉ THÊM trong gói `reporting`: `CreateLaunchRun`, `GetLaunchRun`, `ListLaunchRuns`, `StartLaunchStep`, `FinishLaunchStep`, `EvaluateLaunchCheckpoint`, `DecideLaunchRun`, `OpenSales`, kiểu `LaunchRun`, `LaunchStep`, `LaunchCheckpoint`, `LaunchDeps`, `CreateLaunchInput`, hằng trạng thái/mốc, sentinel lỗi mới (`ErrRunInProgress`, `ErrStepOutOfOrder`, `ErrStepNotSkippable`, `ErrCheckpointNotPassed`, `ErrCheckpointStale`, `ErrNotDecider`, `ErrLiveAlreadyCompleted`, `ErrRunClosed`, `ErrDeciderInvalid`). Không đổi ký hiệu cũ (0 chỗ tham chiếu bị ảnh hưởng). Thân 8 hàm giữ chỗ trong `internal/httpapi/handlers_reporting_launch.go` (Task 260) được thay; chữ ký ogen giữ nguyên. Thực tế đổi thêm: `internal/httpapi/errors_reports.go` (+9 dòng đổi lỗi) và `errors_snapshot_test.go`; `tests/arch/testdata/m7_pending.txt` (−8 dòng) và `sqlusage_test.go` (+2 view); `*/internal/store/models.go` của mọi module do `sqlc generate` sinh lại (mã sinh vì 3 bảng mới; không sửa tay).
- Gói phụ thuộc ngược (go list): `reporting` được nhập bởi `internal/httpapi`, `cmd/crm`, `internal/testkit/reportseed`; gói mới không nhập thêm module nào (reporting chỉ gọi identity; `CheckOpening` của inventory đưa vào qua hàm trong `LaunchDeps`, httpapi nối).
- Operation OpenAPI bị chạm, oasdiff: không đổi `openapi.yaml` (hợp đồng đã chốt ở Task 260; mã lỗi đã có ở `x-error-codes` và `console/src/app/errors.ts`). 8 operation (createLaunchRun, listLaunchRuns, getLaunchRun, startLaunchStep, finishLaunchStep, evaluateLaunchCheckpoint, decideLaunchRun, openSales) hết trả 501: xóa 8 dòng khỏi `tests/arch/testdata/m7_pending.txt`. Thêm dòng cho `errors_snapshot_test.go`.
- Chỗ dùng trên màn hình: chưa có (màn đêm mở thuộc Task 272, để sau).
- Câu sqlc, bảng, pha migration: migration `0712_reporting_launch.sql` (pha mở rộng: CREATE bảng, GRANT; không thu hẹp) tạo 3 bảng `reporting.launch_runs`, `launch_steps`, `launch_checkpoints`; `queries/reporting/launch.sql` (câu ghi có điều kiện + câu đọc view mốc A, B, bước 4, 5). Thêm vào danh sách view reporting được đọc (`tests/arch/sqlusage_test.go`): `inventory.opening_status_v`, `fulfillment.shipment_events_v`.
- Test sẽ chạy: `go test -race -run` các test mới của `reporting` (launch_test, launch_checks_test, launch_property_test), `internal/httpapi` test route đêm mở (`handlers_reporting_launch_test.go`), `tests/arch` (m7contract, sqlusage, lockorder) và `errors_snapshot_test`; `tests/e2e/launch_drill_test.go` viết sẵn, không chạy.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (db.RetryTx, tenancy.WithTenant, idempotency qua `WriteTx`/`refusableWrite` của httpapi, `identity.RecordAudit`/`h.audit`, `identity.StaffHas`, `identity.ListEntityAudit`), mẫu `reporting/runs.go` (câu đổi trạng thái có điều kiện, version), `reporting.LaunchReadiness` (Task 269).
- Dùng lại / viết mới vì: dùng lại `LaunchReadiness` cho mốc readiness; `StaffHas` để kiểm người quyết; `refusableWrite` + `h.audit` cho đường ghi (lỗi nghiệp vụ không lưu vào khóa chống trùng); `ListEntityAudit` cho dấu `channel.go_live` của bước 5. Viết mới: máy trạng thái lượt chạy/bước và các kiểm mốc (chỉ đêm mở dùng, ở lại trong `reporting`). Không dùng `inventory` trực tiếp (luật ranh giới): `CheckOpening` đi vào qua `LaunchDeps.CheckOpening`.

## Soát thiết kế

5.1 Đúng chủ dữ liệu: bảng đêm mở thuộc `reporting` (ADR-46 nhóm 12a đã có chỗ). 5.2 Không ghi bảng module khác: chỉ ghi `reporting.launch_*`; đọc kho, đơn, vận đơn, Page, kênh qua view đã công bố, audit qua `identity.ListEntityAudit`. 5.3 View chỉ đọc: `inventory.warehouses_v`, `inventory.opening_status_v`, `ord.orders_v`, `fulfillment.shipments_v`, `fulfillment.shipment_events_v`, `fulfillment.carrier_accounts_v`, `channel.channel_accounts_v`, `identity.users_v` (qua identity). 5.4 Nguyên tử: mỗi thao tác một transaction của yêu cầu (khóa dòng `launch_runs` rồi bước rồi mốc). 5.5 Không có việc sau commit (không sự kiện, không lệnh). 5.6 Không gọi ra ngoài (không áp dụng). 5.7 Ngữ cảnh shop: mọi câu trong `tenancy.WithTenant`; bảng mới `platform.enable_tenant_rls`, `UNIQUE (tenant_id, id)`, khóa ngoại ghép. 5.8 Module không nhập net/http; handler mỏng. 5.9 Mọi đường ghi có `Idempotency-Key` và `x-permission` (hợp đồng Task 260). 5.10 Không dùng Valkey. 5.11 Không thư viện mới. 5.12 Theo mẫu `reporting/runs.go`, `catalog` Writer.

6.1 Đồng thời: mọi ghi khóa dòng `launch_runs` (`FOR UPDATE`) trước, rồi `launch_steps`; chỉ số duy nhất một phần chặn hai lượt `running` và hai lượt `live` hoàn tất (lỗi 23505 đổi sang `run_in_progress` / `live_already_completed`); cột `version`. 6.2 Gửi lại cùng khóa: `WriteTx` lưu kết quả; lỗi nghiệp vụ không lưu. 6.3 Thứ tự khóa: ADR-46 nhóm 12a: `launch_runs` → `launch_steps` → `launch_checkpoints`; không đường nào khóa ngược. 6.4 Lỗi tạm: chạy trong `db.TxAPI`/`WriteTx` có RetryTx; thân hàm gán lại mọi biến kết quả, không gửi ra ngoài. 6.5 READ COMMITTED + khóa dòng. 6.6–6.8 Không việc nền. 6.9 Không treo: các câu đọc mốc là đếm có chỉ mục sẵn. 6.10 Không tiền. 6.11 Quy luật "không có `point_of_no_return_at` khi mốc A hoặc B chưa có lần đạt gần nhất" có test rapid. 6.12 `result` của mốc chỉ có mã và số đếm (test); audit không SĐT, tên. 6.13 Quyền: guard theo `x-permission` (read/run/decide) + kiểm `not_decider` trong module (dù có quyền decide).

## Quyết định thay chủ shop

1. **Mốc A cần CheckOpening nhưng `reporting` không được nhập `inventory`** (luật ranh giới). Chọn: `LaunchDeps{CheckOpening func(ctx, tx, stocktakeID) (ok bool, err error)}` do httpapi nối bằng `inventory.CheckOpening`; module chỉ đọc view. Khác: nới luật ranh giới (trái kiến trúc), hoặc bỏ CheckOpening (thiếu so với kế hoạch).
2. **`openSales` đòi bước 1–6 `done` hay `skipped`.** Kế hoạch ghi `done` nhưng cho phép bỏ qua bước 1, 3, 4, 5; chọn nhận cả `skipped` (bước 2 và 6 không bỏ qua được nên hai mốc vẫn bắt buộc). Khác: chỉ `done` (làm cho "bỏ qua" vô nghĩa).
3. **Bước 4 và 5 không có đối tượng để kiểm (0 tài khoản hãng `api` đang bật, 0 Page đang bán) → kiểm KHÔNG đạt** (bước `failed`, `result.accounts = 0`); muốn bỏ thì chọn `skipped` có chủ ý. Khác: đạt vì "mọi phần tử của tập rỗng" (dễ lọt bước chưa làm thật).
4. **Bước 7 chỉ hoàn tất qua `openSales`**: `finish` bước 7 với `done` hay `failed` → 400 `bad_params`; với `skipped` → 422 `step_not_skippable` (hợp đồng: bước 2, 6, 7 không bỏ qua); `start` bước 7 được. Khác: `finish` bước 7 làm điểm không quay lại (đường thứ hai, dễ bỏ qua kiểm mốc).
5. **Tổng thực tế = từ `started_at` (bước 1 bắt đầu) tới `finished_at` (mở bán), làm tròn xuống phút**, kể cả thời gian chờ giữa bước (thật hơn cộng thời lượng từng bước). `drillPassed = drill ∧ completed ∧ tổng ≤ khung`. Thực tế mỗi bước = `finished_at − started_at` của bước, chênh = thực tế − dự kiến.
6. **Bước `failed` được bắt đầu lại** (giữ `started_at` đầu tiên, tính cả thời gian thất bại). Khác: khóa lượt (phải tạo lượt mới, mất bấm giờ).
7. **`decision go` chỉ ghi audit** (đúng kế hoạch), cho phép khi lượt `planned` hay `running`; `stop` đặt `stopped`, `finished_at = now`, lý do bắt buộc (thiếu → 400 `bad_params`).
8. **Mốc B chỉ đọc `ord.orders_v`** (`confirmed_at`, `cancelled_at`, `channel`) và `fulfillment.shipments_v`: các cột này đã đủ nên không cần `ord.order_status_history_v` kế hoạch nhắc. Mốc B khi lượt chưa bắt đầu (`started_at` rỗng): không đạt, thiếu cả năm.
9. **Bước 5 đọc dấu `channel.go_live` qua `identity.ListEntityAudit`** (action ghi bởi Task 267, `oldToolAutomationsOff: true` là điều kiện cứng của đường mở gửi nên có dòng là có xác nhận). Khác: thêm view audit (việc ngoài phạm vi).
10. **Tạo lượt: người quyết phải `StaffHas(reporting.launch.decide)`**, nếu không 422 `decider_invalid`. Mốc đạt phải được đánh giá trong 30 phút trước `now` (đồng hồ của yêu cầu, `h.now()`).
12. **Mốc quá cũ so theo độ chính xác micro giây của database** (`now` cắt xuống µs rồi trừ `evaluated_at`): đúng 30 phút còn được, 30 phút 1 µs mới `checkpoint_stale`. Lỗi biên này lộ ra ở bể thử, đã sửa trong module.
13. **Audit không ghi lý do dừng** (văn bản tự do, có thể chứa dữ liệu cá nhân): lý do chỉ nằm ở `launch_runs.stop_reason`; audit có `decision`, `mode`, `step`, `key`, `passed`.
14. **Kiểm quy luật chạy ở chế độ drill** (dùng lại một shop cho mọi lượt); "không có `point_of_no_return_at` khi mốc chưa đạt" ở live do CHECK `launch_runs_live_no_return_check` (live hoàn tất ⇔ có mốc) và `TestLaunchLiveOnce`, `TestLaunchOpenSalesConcurrent` khóa. Song song: 20 yêu cầu (kế hoạch 50).
11. **Lệnh `go`/`stop` và `openSales` đều kiểm `not_decider` TRƯỚC `run_closed`** để người lạ không biết trạng thái lượt.

## Phụ thuộc task để sau

- `tests/e2e/launch_drill_test.go` cần `seed-staging` (Task M7-30 = 275, chưa có): viết sẵn dựng dữ liệu tối thiểu bằng API/seed của e2e hiện có; không chạy.
- Màn đêm mở (Task 272) sẽ dùng các operation này.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Tạo lượt: 7 bước pending đúng phút; người quyết phải active có decide (`decider_invalid`) | `TestLaunchCreateSevenSteps`, `TestLaunchDeciderMustBeActiveWithPermission` | `go test -race -count=1 -run '^TestLaunch…' ./internal/modules/reporting/` | ok |
| Lượt thứ hai khi lượt đầu running → `run_in_progress` | `TestLaunchOnlyOneRunning`, `TestLaunchTwoLiveRunsRace` | như trên | ok |
| Bước sai thứ tự → `step_out_of_order`; bỏ qua bước 2, 6 → `step_not_skippable`; bước 7 chỉ qua mở bán; bấm giờ: thực tế, chênh | `TestLaunchStepOrderAndSkip` | như trên | ok (bước 1: 12 phút, chênh +2; bỏ qua bước 7 → step_not_skippable) |
| Mốc A: kho chưa đăng → `warehousesNotPosted`, đăng rồi đạt, CheckOpening lệch → `warehousesMismatch` | `TestLaunchCheckpointA` | như trên | ok |
| Mốc B thiếu `cancelled_order` → không đạt; đủ năm → đạt | `TestLaunchCheckpointB` | như trên | ok |
| `openSales`: A chưa đạt → `checkpoint_not_passed`; cách 31 phút → `checkpoint_stale`; không phải người quyết → `not_decider` | `TestLaunchOpenSalesGates` | như trên | ok |
| `decision stop` → stopped, mở bán sau đó → `run_closed`; `not_decider` đi trước `run_closed` | `TestLaunchDecisionStop` | như trên | ok |
| drillPassed: 3h50 → true, 4h10 → false (khung 240) (MO04) | `TestLaunchDrillPassedByWindow` | như trên | ok |
| Live hoàn tất có `point_of_no_return_at`; live thứ hai → `live_already_completed` | `TestLaunchLiveOnce`, `TestLaunchTwoLiveRunsRace` | như trên | ok |
| 20 yêu cầu mở bán song song → đúng một lần (kế hoạch ghi 50; 20 đủ làm lộ tranh chấp trên pool thử) | `TestLaunchOpenSalesConcurrent` | `go test -race` | ok: 1 thành công, 19 `run_closed` |
| `result` chỉ có số và mã | `TestLaunchResultsOnlyCodesAndCounts` | như trên | ok |
| Bước 4 (hãng + webhook) và bước 5 (Inbox mở gửi + audit go_live) tự kiểm | `TestLaunchStep4CarrierWebhooks`, `TestLaunchStep5InboxLive` | như trên | ok |
| Phân trang danh sách | `TestLaunchListPagination` | như trên | ok |
| Quy luật: không mở bán khi mốc A/B chưa đạt gần nhất; mở được khi đủ (mô hình độc lập, 200 lượt) | `TestLaunchProperty_NoOpenSalesWithoutFreshPassedCheckpoints` | `go test -race -run '^TestLaunchProperty'` | ok (6,3 s) |
| HTTP: quyền, người quyết, mã lỗi, chống trùng (phát lại cùng khóa), audit | `TestLaunchRunsAPI_Create`, `_Steps`, `_DecisionAndOpenSales` | `go test -race -run TestLaunchRunsAPI ./internal/httpapi/` | ok |
| Bảng lỗi → HTTP; 8 operation hết 501 | `TestDomainErrorSnapshot*`, `TestM7Contract_*` | `go test -count=1 -run 'TestDomainErrorSnapshot\|TestM7' ./internal/httpapi/`; `go test -run 'Contract\|Lock\|Views\|Errors' ./tests/arch/` | ok |
| E2E diễn tập | `TestLaunchDrill_GatesAndStop` (viết sẵn, chưa chạy) | `go vet ./tests/e2e/` | biên dịch, vet qua |

## E2E viết sẵn, chưa chạy

- `tests/e2e/launch_drill_test.go`: `TestLaunchDrill_GatesAndStop` (chủ shop 24/11: không chạy e2e trong lúc làm task). Bảy bước đủ và `drillPassed: true` cần seed-staging (Task 275, chưa có).

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(xem "Quyết định thay chủ shop")

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (lượt 2).

Lượt 1: CẦN SỬA, hai phát hiện: (1) `finish` bước 7 với `skipped` phải là 422 `step_not_skippable` theo hợp đồng (đã sửa: bước 2, 6, 7; thêm ca test); (2) tên test trong bảng bằng chứng không khớp (đã sửa). Lượt 2: ĐẠT, không còn phát hiện. Ghi chú không chặn: chưa có test riêng cho biên 30 phút + 1 µs và cho việc audit `decision stop` không chứa lý do.

Cổng máy: ci-task trên bể GitHub, lượt cuối trước khi gộp hàm `lockAndPrepareFinish`: 6/6 phần test xanh, lint xanh; jscpd đỏ vì một đoạn trùng, đã gộp, `make jscpd` (0 clone) và `golangci-lint run ./internal/modules/reporting/ ./internal/httpapi/ ./tests/...` (0 issues) sạch ở máy; test module chạy lại sau gộp xanh. Chưa chạy lại ci-task đầy đủ sau thay đổi cuối (chỉ tái cấu trúc một hàm).

## Gộp vào main

- Gốc: main `d06a9997`, nhánh `task-270` (`cbe1032d`).
- Xung đột: chỉ `tests/arch/testdata/m7_pending.txt`. Main đã bỏ `getT2Report`, `getFallbackTemplate`, `createFallbackImport`, `getFallbackImport` (Task 266, 268 đã có mã thật); nhánh bỏ tám thao tác đêm mở (`createLaunchRun` … `openSales`). Giải: bỏ cả hai nhóm, còn `getWatch`, `closeWatch`.
- Tự gộp không xung đột: `errors_reports.go`, `errors_snapshot_test.go`, mã sinh `internal/store/models.go` của các module. Migration `0712_reporting_launch.sql` không trùng số (main có 0710, 0711, 0720, 0742; chạy không theo thứ tự như các lần gộp trước).
- Kiểm máy: `go build ./...` qua; `go vet` cmd/crm, internal/httpapi, internal/modules/reporting/..., tests/arch qua; `make gen` không để lại chênh.
- Test từ xa: `merge-test.sh` cây `8cb748fd`, gói cmd/crm, internal/httpapi, internal/modules/reporting/..., tests/arch (-race: reporting, tests/arch): `MERGE-TEST XANH (github)`, run 46205538042, 50 phút máy, thoát 0. Không có test chập chờn.
- Reviewer (phần gộp): ĐẠT, không phát hiện phải sửa. Phần stage trùng hệt diff của nhánh (33 tệp, +3863/−36), giữ nguyên thay đổi của main (Task 221, 275, 266, 268); `m7_pending.txt` chỉ còn `getWatch`, `closeWatch` (vẫn trả 501); `errors_reports.go` thêm 9 dòng sau `ErrRunExpired`, `ErrNotImplemented` vẫn cuối, snapshot khớp; 16 tệp `models.go` đủ kiểu của hai bên; 0712 không trùng số, không đụng đối tượng của 0720/0742.
- Việc phát hiện thêm (ghi lại, không làm): chú thích `tests/e2e/launch_drill_test.go:10-13` nói seed-staging (Task 275) "chưa có", nay main đã có; có thể dùng seed-staging cho bước 3–7.
