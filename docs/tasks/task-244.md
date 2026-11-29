# Task 244 — Đóng mốc M6 (M6-21)

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m6-bao-cao.md`, mục "Task 244 (M6-21)". Loại việc (quy trình mục 3): A (đóng mốc), kèm test bắt đột biến và sửa phát hiện của review độc lập (nếu có).

Chủ shop duyệt 27/11 sáng bắt đầu M6 dù M5 chưa đóng mốc (221 còn chờ staging): điều kiện "M1–M5 đóng" của M6-00 được miễn.

## Ảnh hưởng

Ghi chú thứ tự: mục này điền trước test; phần sửa của review độc lập (giữa task) bổ sung ở dưới trước khi viết test sửa.

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): **một trường mới** `perfseed.Options.StatusHistory` (1 chỗ dùng:
  `tools/seedperf/main.go`, cờ `-status-history`). Hàm không xuất: `reporting.canSeeRun` (thêm tham số họ, 1 chỗ gọi
  `GetRun`), `reporting.canSeeOthers` (mới; gọi ở `canSeeRun`, `ListRuns`), `reporting.stockExportRowsAt` (mới; gọi ở
  `stockExportRows`), hằng `config.maxReportRows`. Hàm xuất có hành vi đổi, chữ ký giữ: `reporting.GetRun`,
  `reporting.ListRuns`, `reporting.FileLink` (qua `GetRun`) — người có `report.exports.manage` thiếu quyền đọc toàn shop
  của họ đó không còn thấy lần chạy của người khác; `config.Load` (trần `REPORT_MAX_ROWS`). Chỉ trong test:
  `xlsx.XstringChainsForTest`, `xlsx.UnsanitizeForTest`, `reporting.StockExportRowsAt` (`export_test.go`).
- Gói phụ thuộc ngược (go list): `reporting` ← `internal/httpapi`, `cmd/crm`; `config` ← hầu hết gói (chỉ đổi trần một
  biến); `perfseed` ← `tools/seedperf`; `reportseed` (chỉ test). Bài tải `loadtest/m2_run.sh` (pha `reports`).
- Operation OpenAPI bị chạm, oasdiff: `listSalesReportRuns` (summary), `getSalesReportRun` (description) — chỉ chữ mô tả,
  không đổi lược đồ; `make gen` sinh lại chú thích trong `internal/httpapi/gen`, `console/src/api/sdk.gen.ts`.
- Chỗ dùng trên màn hình: màn Tệp xuất (`RunsPage`) liệt kê/xem theo API — người quản lý thiếu quyền toàn shop giờ chỉ
  thấy lần chạy của mình (không cần sửa màn: màn hiện đúng danh sách API trả).
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: `TestRuns_ManagerNeedsFullScope`, `TestRuns_Get`, `TestRuns_List`, `TestStockExport_OneClockAllPages`
  (reporting), `TestLoad_ReportBadValues`, `TestLoad_ReportOverrides` (config), `TestSeed_StatusHistory` (perfseed),
  `TestMutM6_*` (xlsx) — chạy lẻ khi viết; cả gói đổi và gói phụ thuộc qua ci-task; `TestReportsPerf` (nhãn perf) và bài
  tải BC05 trên GitHub Actions; bộ chạy mutation tạm `tests/mutationrun/<nhóm>` (không commit); e2e Go một lần sau
  commit.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: helper test sẵn có của reporting (`reportseed`,
  `newReadyEnv`, môi trường của `runs_test.go`, `customers_export_test.go`), `xlsxtest` của xlsx, `testkit.Staff.Exec`;
  cách chạy mutation từ xa của Task 182 (`docs/mutation.md`, mục "Lần chạy M4").
- Dùng lại / viết mới vì: test thêm dùng lại helper của chính gói (không tạo helper chung mới); bộ chạy mutation tạm
  dựng lại theo mô tả của Task 182, không commit.

## Soát thiết kế

- 5.1–5.12: không áp dụng cho phần tài liệu và test: không thêm dữ liệu, bảng, API, thư viện, gói mới. Test thêm chạy
  trên PostgreSQL thật (`testkit.OpenStaff`), `t.Parallel()`, mọi câu chạm bảng có `tenant_id` trong ngữ cảnh tenant.
- 6.1–6.13: không áp dụng cho mã thật (không đổi). Test mới không dùng trạng thái chung của tiến trình (`t.Setenv`, cổng
  cố định), không so giờ database với giờ máy test, chờ theo sự kiện (Bẫy đã gặp).
- RUNBOOK mục Báo cáo: lệnh SQL trong ngữ cảnh tenant; lệnh chưa chạy được trên máy này (máy chủ thật) ghi rõ "chờ
  server thử của hệ mới".

## Quyết định thay chủ shop

- **QĐ-244-1 Mutation chạy trên GitHub Actions bằng bộ chạy tạm, không commit** (như QĐ-182-1): `tests/mutationrun/<nhóm>`
  gọi `gremlins unleash --config .gremlins.yaml --workers 4 --timeout-coefficient 10 -E '/' -E '^<tệp ngoài nhóm>\.go$'
  …`, luôn đỏ để log hiện, dừng ở 27 phút. `runs.go` tách hai nhóm theo loại đột biến (đảo điều kiện / còn lại) để vừa
  hạn; nhóm nào dừng ở 27 phút thì tính phần đã chạy (như M4). Ngưỡng tính theo nhóm tệp của kế hoạch (scope, runs,
  customers_export*, xlsx).
- **QĐ-244-2 Sửa phát hiện trung bình của review độc lập ngay trong task**: `report.exports.manage` chỉ cho xem, tải lần
  chạy của người khác khi người xem đọc được toàn shop họ đó (bán hàng: `report.sales.read` all; tồn:
  `report.inventory.read` all; khách: `customer.export`); liệt kê theo cùng luật. Vai mẫu Chủ, Quản lý đã có đủ nên
  không ai mất quyền thật. Đảo ngược: `canSeeOthers` trả `identity.Can(u, permExportsManage, nil)`. Phương án khác: chỉ
  ghi `docs/quyen.md` "gán kèm quyền toàn shop" (dễ gán lệch, không chặn bằng mã).
- **QĐ-244-3 Hai phát hiện thấp sửa luôn (rẻ, rõ đúng)**: trần `REPORT_MAX_ROWS` 1.048.573 (dòng kỳ + dòng "Đã cắt…"
  nằm trong trang); tệp tồn "hôm nay" lấy giờ một lần cho mọi trang. **Hai phát hiện không sửa, ghi lại**: (a) người tạo
  bị thu hẹp phạm vi sau khi xuất vẫn tải được tệp của chính mình trong hạn 7 ngày (đã ghi audit; muốn chặn phải lưu
  phạm vi lúc chạy — thêm cột, ngoài phạm vi đóng mốc); (b) tệp xuất nhiều trang đọc ở READ COMMITTED nên các trang là
  ảnh ở thời điểm khác nhau — đổi sang REPEATABLE READ trái quyết định "mọi transaction READ COMMITTED" của kế hoạch M6,
  để chủ shop chọn (Việc phát hiện thêm).
- **QĐ-244-4 Bài tải BC05 nạp thêm lịch sử trạng thái đơn**: `seedperf` (M2) không nạp `ord.order_status_history`, nên
  lượt đầu (run 46190413416) báo cáo đọc tập rỗng (p95 báo cáo 15,8 ms, 0 phiên báo cáo) — số "đạt" đó vô nghĩa. Thêm
  tùy chọn `StatusHistory` (`-status-history`, chỉ bật ở pha `reports`; đơn rải 12 tháng = 2.000 đơn/ngày như kế hoạch).
  Bài M2 không đổi dữ liệu.
- **QĐ-244-5 `BulkStock` bỏ hạn giờ trong transaction dựng dữ liệu đo** (`SET LOCAL statement_timeout = 0`): ở quy mô đủ
  câu tạo 50.000 biến thể quá hạn giờ của chủ bảng (run 46190798771). Chỉ ảnh hưởng dữ liệu thử.
- **QĐ-244-8 BC05: giữ mặc định 2 chỗ báo cáo mỗi tiến trình dù tỉ số B/A không đạt 1,25 trên máy thử.** Bài tải
  đủ (730.000 đơn có lịch sử, máy `ubuntu-24.04` 4 nhân của GitHub dùng chung cho PostgreSQL, api, worker, ingest và k6):
  mặc định `REPORT_API_SLOTS=2`, `REPORT_WORKER_SLOTS=2` (run 46191773337): p95 tạo đơn A 13,2 ms, B 40,0 ms — **dưới
  400 ms (đạt)**, **B/A 3,0 (không đạt 1,25)**, phiên báo cáo lớn nhất 4 (đạt), 0 lỗi, mọi lần chạy nền xong. Thử 1 chỗ
  mỗi tiến trình (bản tạm, run 46192752540): B 17,3 ms, B/A 1,38 (vẫn không đạt) và 2 lần chạy nền chưa xong khi hết
  bài (hàng chờ dài). Chọn giữ 2/2: mục tiêu tuyệt đối của spec (BC05 "không làm chậm việc lên đơn", p95 < 400 ms) đạt
  xa; tỉ số trên máy 4 nhân dùng chung phần lớn là tranh CPU với k6 và các vai trò khác; hạ chỗ làm báo cáo chờ lâu mà
  vẫn không đạt tỉ số. **Đo lại trên server thử** (ADR-31) trước chạy thật; không đạt ở đó thì hạ `REPORT_WORKER_SLOTS`
  /`REPORT_API_SLOTS` (bốn biến Q8, không đổi mã) hoặc theo ADR-42 tách database. Phương án khác: hạ mặc định xuống 1
  ngay (đã đo: không đạt tỉ số, báo cáo chờ lâu).
- **QĐ-244-9 Tổng quan 31 ngày vượt 2 s ở quy mô gấp 10 lần (3,82 s; ADR-20 "Xem lại khi")**: không thêm bảng tổng hợp
  ở M6; màn mặc định "Hôm nay"; đo lại trên server thử; xử lý khi số đơn thật gấp ~5 lần hôm nay (tổng quan nhiều ngày
  dùng bản chụp cuối ngày, ADR mới cần chủ shop duyệt). Số đo, lý do, phương án khác: `docs/nghiem-thu/m6.md`, mục QĐ-244-9.
- **QĐ-244-10 Trả `tests/e2e/reports_golden_test.go` về bản `main`, golden chờ Task 538** (29/11): lượt e2e lần 2
  (run 46205150422) cho thấy sửa Q-9 của commit 3298d314 chưa đủ (golden còn 500 ở `POST /api/v1/orders`: tenant của
  stack chưa có `ord.order_settings`; còn lệch `from_status` NULL) và làm hàm `scenario` dài 83 dòng (lint funlen đỏ ở
  cổng tĩnh). Task 538 (điều phối giao) đang sửa đúng tệp này, đủ ba lỗi, đã xanh từ xa (run 46204776015), chưa gộp
  `main`. Chọn: bỏ phần sửa golden của 244 để 538 là một nguồn, không xung đột khi gộp, cổng tĩnh xanh. Golden ghi
  "chờ 538" ở nghiệm thu M6. Phương án khác: chép cách sửa của 538 vào 244 (hai nhánh sửa cùng tệp, xung đột khi gộp).
- **QĐ-244-6 Tệp nghiệm thu ở `docs/nghiem-thu/m6.md`** (ghi chú điều phối 28/11, như M4), không ở `docs/m6/nghiem-thu.md`
  của kế hoạch. Phần staging (Step 4–6): "chờ server thử của hệ mới" (giao việc /goal 28/11), không chặn commit.
  `make ci` toàn bộ (Step 3) thay bằng ci-task + lượt e2e sau commit (điều phối viên chạy toàn bộ trên `main`).
- **QĐ-244-7 `.gremlins.yaml` chỉ thêm ghi chú vùng M6** (như QĐ-182-2): danh sách thư mục là `HIGH_RISK_DIRS` của hook
  (chỉ chủ shop sửa). Đề xuất thêm `internal/modules/reporting/{scope,runs,customers_export,customers_export_dynsql}.go`
  và `internal/platform/xlsx` (Việc phát hiện thêm).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Step 1: mutation vùng cao M6 ≥ 80% | gremlins qua bộ chạy tạm (QĐ-244-1), 7 nhóm | `remote-test.sh <tree> HEAD <nhóm>.pkgs`; run 46190587612 (scope), 46190587536 + 46190587697 (runs), 46190588567, 46193263158, 46193267737 (customers_export*), 46190587818 (xlsx) | scope 10/0 = 100%; runs 27/0 + 33/0 = 100% (nhóm đảo điều kiện dừng ở 27 phút); customers_export 32/0, dynsql 26/0 = 100%; xlsx 253/50 = 83,50% → 277/26 = 91,42% |
| Đột biến xlsx còn sống: test bắt hoặc lý do | `TestMutM6_SanitizeXMLCharBounds`, `TestMutM6_UnsanitizeShortest`, `TestMutM6_XstringChainsDigitsAndMarkers`, `TestMutM6_MaxColumnsBound`, `TestMutM6_ColumnWidthAndStyle`, `TestMutM6_DateSerialNanos` | `go test -overlay <bản đột biến> -run '^TestMutM6_…$' ./internal/platform/xlsx/` (24 đột biến) | 24/24 bị giết; mã thật `ok`; 26 còn lại có lý do ở `docs/mutation.md` |
| Step 2 review độc lập, phát hiện 1 (Q14) | `TestRuns_ManagerNeedsFullScope` | `go test -count=1 -run '^TestRuns_ManagerNeedsFullScope$' ./internal/modules/reporting/` | trước sửa FAIL ("bán hàng: quản lý một Page: <mã>, <nil>" và hai ca tồn, khách), sau sửa `ok`; `TestRuns_Get`, `TestRuns_List`, `TestReportRuns_HTTPView`, `TestReportRunFile_HTTPLink`, `TestCustomerExport_HTTP` `ok` |
| Phát hiện 3 (trần REPORT_MAX_ROWS) | `TestLoad_ReportBadValues`, `TestLoad_ReportOverrides` | `go test -count=1 -run '^(TestLoad_ReportBadValues\|TestLoad_ReportOverrides)$' ./internal/platform/config/` | trước sửa FAIL ("worker: mong ErrInvalid, có <nil>"), sau `ok` |
| Phát hiện 4 (tồn qua 24:00) | `TestStockExport_OneClockAllPages` | `go test -count=1 -run '^TestStockExport_OneClockAllPages$' ./internal/modules/reporting/` | trước sửa FAIL ("500 dòng, tồn ngày 2026-01-05: … chưa có bản chụp tồn"), sau `ok` |
| BC05 có dữ liệu thật (QĐ-244-4) | `TestSeed_StatusHistory` | `go test -count=1 -run '^TestSeed_StatusHistory$' ./internal/testkit/perfseed/` | trước: không biên dịch (thiếu trường), sau `ok` |
| X3: báo cáo 31 ngày quy mô đủ | `TestReportsPerf` (nhãn perf) | `CRM_CI_LOADTEST=reports remote-test.sh …`, run 46192709095 | tổng quan 3.817 ms (vượt, QĐ-244-9); khác 66–942 ms; 53 câu không Seq Scan |
| X4: BC05 | `make perf-reports-load` | `CRM_CI_LOADTEST=reportsload`, run 46191773337 (2+2 chỗ), 46192752540 (1+1, thử) | B 40,0 ms < 400 đạt; B/A 3,0 không đạt (QĐ-244-8) |
| Xuất danh sách khách (đo thêm, Task 238) | `TestReportsPerf/xuất_danh_sách_khách` | `REPORT_PERF_SCALE=0.01 go test -tags perf -run '^TestReportsPerf$/^xuất_danh_sách_khách$' ./internal/modules/reporting/` (máy dev) | 50.001 dòng 0,49 s, bộ nhớ +59 MB; 200.000 chưa đo (Việc phát hiện thêm) |
| Step 3: RUNBOOK mục Báo cáo, SQL chạy thật | bộ chạy tạm `tests/runbooktmp` (không commit) | `go test -count=1 -v -run '^TestRunbookSQL$' ./tests/runbooktmp/` | ba câu SQL trả đúng dòng (trích dưới mỗi lệnh trong RUNBOOK) |
| ADR-20, ADR-27 "Kiểm bằng"; nghiệm thu | — | mọi tên test trong `docs/nghiem-thu/m6.md`, hai ADR, RUNBOOK: `git grep -qE "func <tên>\\("` | có thật (trừ hai tiền tố `TestExports_`, `TestTmpExpiry_` có từ trước) |
| Cổng kiểm | ci-task | `scripts/agent/ci-task.sh` | lần 1 đỏ (cổng tĩnh: 2 biến toàn cục trong test, 2 tệp chưa gofumpt, 2 đoạn jscpd trong test perf; `TestOrderSet_ExplainNoSeqScan` quá hạn giờ khi dựng dữ liệu) — đã sửa; lần 2 `CI-TASK XANH`, run 46202831242 (test ALL vì đổi testkit) |
| E2E đóng mốc, lần 1 (commit e1f1d8fe) | tests/e2e + ALL | `CRM_CI_E2E=1 CRM_CI_RUNNER=github remote-test.sh HEAD $(git merge-base main HEAD) ALL ALL`, run 46204003649 | job e2e đỏ 3 ca: `TestReportsGolden`, `TestReportsGolden_MatchIndependentCounts`, `TestReportsGolden_ExcelExportMatchesJSON` ("quá 5s chờ vận đơn returned"); test (6) đỏ `TestCountImport_ReplaceAddAndRowErrors`; console-e2e (Playwright) bỏ qua theo chủ shop 28/11 |
| Sửa e2e golden (lỗi test, không đổi mã) | `TestReportsGolden*` | `go vet ./tests/e2e/`; chạy lại ở lượt e2e lần 2 | Q-9 của M3 (gộp sau Task 242): hãng báo "đã hoàn" chỉ ghi mốc, vận đơn `returning` tới khi kho nhận — test chờ mốc, kho nhận, rồi chờ `returned` (như Task 527 sửa `TestM3FullFlow_CarrierReturn`); **bỏ ở commit thứ ba** (chưa đủ, QĐ-244-10) |
| Sửa test chập chờn M7 | `TestCountImport_ReplaceAddAndRowErrors` | `go test -count=1 -run '^TestCountImport_ReplaceAddAndRowErrors$' ./internal/modules/inventory/` | nguyên nhân: tìm "abc" trong cả JSON bản nhập, mã người tạo ngẫu nhiên "28bc1abf-ef67-4186-**abc6**-…" khớp nhầm; bỏ UUID, mã băm khỏi chuỗi trước khi tìm (vẫn kiểm ba ô); sau sửa `ok` |
| E2E đóng mốc, lần 2 (commit 3298d314) | như trên | run 46205150422 | job e2e đỏ đúng 3 ca golden (`POST /api/v1/orders` = 500, thiếu `ord.order_settings` — lỗi test, Task 538 sửa); 6 phần test xanh (gồm `TestCountImport_ReplaceAddAndRowErrors`); static đỏ funlen `scenario` 83 > 80 → QĐ-244-10 |
| Cổng kiểm commit thứ ba | ci-task | ci-task.sh | `CI-TASK XANH`, run 46218723266 (static xanh: không còn funlen; test inventory xanh) |
| E2E đóng mốc, lần 3 (commit be7783db) | như trên | run 46219519324 | static, 6 phần test xanh; job e2e chỉ đỏ 3 ca golden ("quá 5s chờ vận đơn returned", bản `main`, chờ Task 538); nhánh tạm `ci/task-244` còn trên GitHub (lệnh chờ bị dừng trước bước tự xóa; hook cấm push xóa) |

## E2E viết sẵn, chưa chạy

Không thêm e2e mới. E2E chạy lúc đóng mốc (bảng bằng chứng); `tests/e2e/reports_golden_test.go` giữ bản `main`, Task 538 sửa (QĐ-244-10).

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- `make ci`, `make perf-reports` trên máy → ci-task và lượt đo trên GitHub Actions (QĐ-244-6; chủ shop 26–27/11: Mac
  không chạy tải nặng). Tệp nghiệm thu `docs/nghiem-thu/m6.md` thay `docs/m6/nghiem-thu.md`.
- Step 4–6 (staging, nhân viên, máy thử): chờ server thử của hệ mới.
- Thêm ngoài kế hoạch (cần để đo đúng): `perfseed` nạp lịch sử trạng thái (QĐ-244-4); `reportseed` bỏ hạn giờ khi dựng
  dữ liệu thử (QĐ-244-5; cả `Bulk`, vì ci-task lần 1 đỏ `TestOrderSet_ExplainNoSeqScan` do quá hạn giờ trên máy CI);
  sửa lỗi biên dịch `readiness_perf_test.go` (nhãn perf, của Task 269) chặn `make perf-reports`; phép đo xuất danh sách
  khách trong `TestReportsPerf` (giao việc 28/11 "đo thêm xuất khách").
- Commit thứ hai (sau e2e đóng mốc lần 1): sửa hai test đỏ không thuộc mã M6 đổi — e2e golden theo Q-9 của M3, test
  chập chờn của Task 263 (`count_import_test.go`).
- Commit thứ ba: trả tệp golden về bản `main` (QĐ-244-10); golden chờ Task 538.
- Một commit (tài liệu, test, ba sửa nhỏ của review độc lập): một lượt reviewer duyệt cả; gộp phần đo chung
  `measureExport` trong test perf là dọn trùng của chính task (jscpd).

## Việc phát hiện thêm

- Thêm vùng cao M6 vào `HIGH_RISK_DIRS` (tệp `lib.sh` của hook, chủ shop sửa): `internal/modules/reporting/scope.go
  internal/modules/reporting/runs.go internal/modules/reporting/customers_export.go
  internal/modules/reporting/customers_export_dynsql.go internal/platform/xlsx`.
- Review độc lập M6 phát hiện 2 (không sửa): người tạo bị thu hẹp phạm vi vẫn tải tệp của mình trong hạn — muốn chặn thì
  lưu phạm vi lúc chạy vào `report_runs` (migration mới) và so lúc tải.
- Review độc lập M6 phát hiện 5 (chủ shop chọn): tệp xuất nhiều trang đọc ở READ COMMITTED; đổi transaction đọc của tệp
  sang REPEATABLE READ READ ONLY để cả tệp là một ảnh dữ liệu (trái dòng "mọi transaction READ COMMITTED" của kế hoạch M6).
- Tổng quan 31 ngày ở quy mô gấp 10 lần: 3,82 s (QĐ-244-9) — xử lý khi số đơn thật gấp ~5 lần hôm nay.
- Xuất danh sách khách 200.000 dòng chưa đo: dựng ≥ 100.000 khách trong `TestReportsPerf` bằng một câu (hay lô 25.000)
  không xong trong vài phút trên PostgreSQL dev, 50.000 khách thì 1,2 s (nghi chỉ mục GIN `customers_name_search_trgm`
  khi mọi tên cùng mẫu "Khách đo N"). Dựng bằng `seedperf` (COPY, tắt trigger) hoặc tên ngẫu nhiên rồi đo lại.
- Bộ đọc XLSX của M1 (`read.go`, `formulas.go`): 21 đột biến sống ở biên của giới hạn kích thước, phần bắt buộc của tệp
  — thêm ca "đúng bằng biên" khi có task sửa bộ đọc.
- Mutation nhóm `runs.go` (đảo điều kiện) chỉ chạy được phần đầu trong 27 phút: đo lại khi `HIGH_RISK_DIRS` có M6 (lượt
  `mutation` của CI không giới hạn 27 phút).
- Bài học: bài đo "đạt" với số quá đẹp (BC05 lượt đầu: 0 phiên báo cáo, báo cáo 15 ms trên 730.000 đơn) là dấu hiệu dữ
  liệu đo sai; bảng chấm của bài tải nên in số dòng báo cáo đọc được.
- Lần chạy test cục bộ bị dừng giữa chừng để lại câu SQL chạy tiếp trong database thử (`statement_timeout = 0`): phải
  `pg_terminate_backend` đúng pid đó (đã làm cho pid của mình, 29/11).

## Reviewer

Kết luận: ĐẠT (lượt 1, agent `reviewer` trên `git diff --cached` của bản đã gộp `main` 14a5b60d; 35 tệp; ci-task XANH
run 46202831242).

- Không có phát hiện phải sửa. Reviewer kiểm: trần `REPORT_MAX_ROWS` 1.048.573 đúng với `writeRows` (dòng kỳ + dữ liệu +
  dòng "Đã cắt…" trong `xlsx.MaxDataRows`); `canSeeOthers` đúng ba họ, `scopeIDs` khớp `identity.Can`, `FileLink` đi
  qua `GetRun`, test HTTP cũ vẫn đúng; `stockExportRowsAt` gọi đồng hồ một lần, test thật sự bắt việc đọc lại giờ;
  `SET LOCAL statement_timeout = 0` chỉ trong transaction dựng dữ liệu thử; `m2_run.sh` an toàn với `set -u`; không test
  nào bị xóa, tắt, nới; mã sinh chỉ đổi chú thích; mọi tên test trong tài liệu có thật.
- Ghi chú không bắt buộc đã làm: thêm dòng QĐ-244-9 vào tệp này. Còn lại: `E2E_RESULT` ở `docs/nghiem-thu/m6.md` điền
  sau lượt e2e (commit tài liệu riêng); summary openapi của danh sách xuất khách vẫn đúng vì route đòi `customer.export`;
  `TestMutM6_ColumnWidthAndStyle` hơi lỏng ở cột 1 (không ảnh hưởng tính đúng).

Commit thứ hai (sửa hai test đỏ của e2e đóng mốc lần 1): ĐẠT (lượt 1, `git diff --cached` 3 tệp). Reviewer kiểm: ca golden
kiểm dương hành vi Q-9 (vận đơn `returning` có mốc, kho nhận rồi `returned`), khớp `apply_effects.go:55` và cách Task 527
sửa ca M3, `count` chạy trong ngữ cảnh tenant; regex chỉ bỏ đúng dạng UUID và 64 chữ hex (cột `id`, `tenant_id`,
`stocktake_id`, `file_id`, `created_by`, `file_sha256` theo migration 0705) nên ô bị lưu vẫn bị bắt — test không nới.
(Test của Task 263 là M7-18: hai cách ghi ở bảng và "Khác kế hoạch" cùng chỉ một test.)

Commit thứ ba (trả `tests/e2e/reports_golden_test.go` về bản `main`, QĐ-244-10): ĐẠT (lượt 1, `git diff --cached` 3 tệp).
Reviewer kiểm: tệp golden đúng bằng `main` (diff rỗng), không test bị tắt hay nới, Task 538 chưa gộp `main` và sửa đủ ba
lỗi golden (run 46204776015 khớp), tài liệu khớp. Ghi chú: điều phối viên chạy lại e2e golden sau khi gộp 538.

## Gộp vào main

Phiên gộp tuần tự 29/11, gộp nhánh `task-244` (đỉnh `813bdd69`) vào `main` (`18bd26ab`, đã có Task 221 M5, Task 538).

- Xung đột (2 tệp, chỉ tài liệu): `.gremlins.yaml` (chú thích "Vùng cao M5" của Task 221 ở main và "Vùng cao M6" của
  nhánh cùng chèn một chỗ) và `docs/mutation.md` (mục "Lần chạy M5" của main và "Lần chạy M6" của nhánh cùng nối cuối tệp).
  Giải: giữ đủ hai bên, M5 trước M6 theo thứ tự mốc; không đổi chữ nào của hai bên.
- Không xung đột mã: mã sinh (`internal/httpapi/gen/**`, `console/src/api/sdk.gen.ts`) tự gộp; `make gen` sau gộp không
  chênh. `tests/e2e/reports_golden_test.go` nhánh đã trả về bản main (QĐ-244-10), nên giữ bản sửa của Task 538 trên main.
- Kiểm trên máy: `go build ./...` qua; `go vet` các gói chạm (reporting, xlsx, config, testkit, httpapi, inventory,
  tools/seedperf) qua.
- Test từ xa: `CRM_CI_POOL_SLOTS=vps=0 CRM_CI_LABEL=integrate-main-244 scripts/ci/merge-test.sh <tree b08ded04> HEAD <gói> <race>`
  (gói: cmd/crm, httpapi, reporting, inventory, platform/xlsx, platform/config, testkit/perfseed, testkit/reportseed,
  tools/seedperf, tests/arch; -race: reporting, xlsx, config, perfseed) → run 46223507245 trên github: static success
  (17 phút), test 6 phần success, 55 phút máy, `MERGE-TEST XANH (github)`. Không test chập chờn. Cây đã test chỉ khác
  cây commit ở mục này của tệp task (tài liệu).
- Reviewer (phần gộp): ĐẠT, không phát hiện phải sửa. Ghi chú: e2e golden chạy lại sau gộp 538 thuộc lượt gộp mốc
  (`CRM_CI_E2E=1`), phiên gộp này không chạy e2e theo lệnh của điều phối viên.
