# Task 243 — Hiệu năng: dữ liệu gấp 10 lần, kế hoạch chạy, dưới 2 giây (M6-20)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không đổi ký hiệu xuất nào của mã chạy thật. Mã chạy thật đổi ba chỗ không xuất (gói reporting): `drilldownRows` (columns.go) đọc bằng `streamDrill` mới (orders_dynsql.go, 1 chỗ gọi) thay vòng gọi `Drilldown` từng trang; `drillRows` tách `scanDrillItem` (dùng chung với `streamDrill`); `dashboardSQL` (dashboard_dynsql.go, 1 chỗ gọi: `dashboardCells`) gộp ba ô; `orderSetSelect` bỏ DISTINCT ON cho tập `anchorCurrent`. Thêm mới: tệp test nhãn `perf` (`reports_perf_test.go`, `export_perf_test.go`) và `reportseed.BulkStock` (mới, 0 chỗ tham chiếu cũ). `reportseed.Bulk` giữ nguyên.
- Gói phụ thuộc ngược (go list): `reporting` được `internal/httpapi` (handlers_reports_*, đường tại chỗ và chạy nền), `cmd/crm` nhập; `drilldownRows` chỉ đổi cách đọc, không đổi ký hiệu. `reportseed` được nhập bởi test của reporting và httpapi; chỉ thêm hàm.
- Operation OpenAPI bị chạm, oasdiff: không có.
- Chỗ dùng trên màn hình: không có.
- Câu sqlc, bảng, pha migration: không đổi câu sqlc. Migration chỉ thêm khi đo thấy thiếu chỉ mục (Step 2 của kế hoạch, số kế tiếp trong dải 0600–0699, pha mở rộng); xem mục "Khác kế hoạch".
- Test sẽ chạy: `go vet -tags perf` của hai gói; `TestBulkStock` (reportseed); `TestExport_DrilldownBeyondOnePage`, `TestExport_DrilldownPlaced`, `TestExport_Truncated`, `TestDashboard_NineOrders`, `TestDashboard_ExplainNoSeqScan`, `TestOrderSet_*` (reporting); ci-task chạy cả gói reporting, httpapi (đường dùng báo cáo) và cổng tĩnh. `make perf-reports` (nhãn perf) chạy ngoài ci: 10% và 30% quy mô trên máy này, quy mô đủ ở bể từ xa.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (testkit, reportseed), `testkit.ExplainAsApp`/`RequireNoSeqScan`/`SeqScanTables`, `reportseed.Bulk`, `exportEnv`/`runsEnv` (exports_test.go, runs_test.go), `stockEnv.bulkVariants`, `snapEnv`, `loadtest/k6/m2-orders.js`, `loadtest/k6/m2_common.js`, `loadtest/m2_run.sh`.
- Dùng lại / viết mới vì: dùng lại `Bulk` (đơn, lịch sử, hàng, vận đơn), `exportEnv` (xuất thật qua RunHandler), `SnapshotHandler`, `ExplainAsApp`, k6 `m2_common.js`. Viết mới `BulkStock` (biến thể, sổ tồn, bản chụp lịch sử bằng INSERT … SELECT generate_series) vì chưa có hàm dựng tồn cỡ lớn (`bulkVariants` chỉ 1 dòng sổ mỗi biến thể, nằm trong test).

## Soát thiết kế

Chỉ test, tệp dựng dữ liệu thử và k6; không mã chạy thật.
- 5.x (khớp kiến trúc): không áp dụng ngoài: dữ liệu dựng bằng role chủ bảng trong `tenancy.WithTenant` (như reportseed hiện có, RLS áp cả cho chủ bảng); mọi câu đo chạy bằng `crm_app` qua đường thật (`Interactive.Run`, `RunHandler`). Không tạo gói chung mới.
- 6.x (đồng thời): k6 giai đoạn B chạy song song tạo đơn và báo cáo nặng; đo số phiên `crm-report` qua `pg_stat_activity`. Test Go chạy tuần tự (không `t.Parallel`: đo thời gian trên máy rảnh, như `perf-test`). Test thời gian chỉ dùng nhãn `perf`, không là tiêu chí đúng/sai của ci.
- Tiền, quyền, hàng đợi: không đổi.

## Quyết định thay chủ shop

- **QĐ-243-1 (chỗ đặt test):** kế hoạch ghi `tests/perf/reports_perf_test.go`; làm ở `internal/modules/reporting/reports_perf_test.go` (nhãn `perf`) vì cần dựng câu SQL động chưa xuất của gói (`export_perf_test.go`) và dùng lại `exportEnv` (xuất thật qua `RunHandler`). Phương án khác: thư mục `tests/perf` buộc xuất thêm ký hiệu SQL ra mã chạy thật. Dễ đảo ngược.
- **QĐ-243-2 (quy mô đo trên máy này):** quy mô đủ (730.000 đơn, 18 triệu dòng chụp) không chạy trên máy Mac (luật 26/11, RAM): đo 10% và 30% ở đây, thêm `REPORT_PERF_SCALE` và nối bể từ xa `CRM_CI_LOADTEST=reports|reportsload` (workflow, `remote-test.sh`) để đo quy mô đủ. Số đo ghi kèm quy mô, nêu rõ chưa phải quy mô đủ. Phương án khác: bỏ qua quy mô đủ (mất bằng chứng của ngưỡng).
- **QĐ-243-3 (xuất danh sách chi tiết):** lỗi bình phương theo số dòng sửa ngay trong task (kế hoạch Step 2: "sửa câu SQL"): xuất đọc bằng một câu thay vì từng trang con trỏ. Phương án khác: giữ từng trang và đổi sang keyset không đếm tổng (cần sửa thêm `drilldownSQL`, rủi ro cho màn xem).
- **QĐ-243-4 (tổng quan):** gộp ba ô cùng tập vào một lần quét (placed/active/cancelled) và bỏ DISTINCT ON ở tập hiện tại; không thêm bảng tổng hợp (ADR-20), không thêm chỉ mục (kế hoạch đã đi bằng chỉ mục). Chưa chắc tổng quan dưới 2 s ở quy mô đủ (ước 2–2,6 s): nếu bể từ xa cho thấy vượt thì theo kế hoạch dừng và báo chủ shop theo "Xem lại khi" của ADR-20, không tự thêm bảng tổng hợp.
- **QĐ-243-5 (giai đoạn A, B của k6):** dùng lại bộ M2 (`m2_run.sh` với `M2_PHASE=reports`, `seedperf` 730.000 đơn, `m2-orders.js` cho tạo đơn) thay vì viết bộ dựng thứ hai; dữ liệu đơn của `seedperf` (đơn đã kết thúc, 8 triệu dòng M2) khác `reportseed.Bulk`, nên số của k6 và số của Go không so trực tiếp.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| `BulkStock` dựng đúng số biến thể, dòng sổ, số dư = tổng sổ, ngày chụp, dòng chụp | `TestBulkStock` | `go test -race -count=1 -run '^(TestBulkStock\|TestBulk)$' ./internal/testkit/reportseed/` | ok |
| Xuất danh sách chi tiết hơn một trang (450 đơn > 200): đúng tập, đúng thứ tự như đi hết các trang `Drilldown` | `TestExport_DrilldownBeyondOnePage` | `go test -race -count=1 -run '^(TestExport_DrilldownBeyondOnePage\|TestExport_DrilldownPlaced\|TestExport_Truncated)$' ./internal/modules/reporting/` | ok (3 test) |
| Tổng quan gộp ba ô giữ đúng số: mọi ô = orderSet = câu đếm độc lập; phạm vi Page, không phạm vi | `TestDashboard_NineOrders` | `go test -race -count=1 -run 'Dashboard\|OrderSet\|Drill\|Export\|Orders\|Interactive\|Runs' ./internal/modules/reporting/` | ok 139,9 s |
| Kế hoạch không Seq Scan sau khi sửa (100.000 đơn) | `TestDashboard_ExplainNoSeqScan`, `TestOrderSet_ExplainNoSeqScan` | như trên, sau khi gộp main | ok |
| (1) p95 20 lần mỗi báo cáo, kỳ 31 ngày, dưới 2 s | `TestReportsPerf/p95_kỳ_31_ngày` | `REPORT_PERF_SCALE=0.3 go test -tags perf -count=1 -run '^TestReportsPerf$' -v ./internal/modules/reporting/` | 30%: tổng quan 778 ms (trước sửa 1.110–1.198 ms), lớn nhất còn lại hãng 394 ms; PASS. Quy mô đủ: chưa đo |
| (2) không Seq Scan sáu bảng lớn, 53 câu | `TestReportsPerf/kế_hoạch_không_Seq_Scan` | như trên | PASS (53/53 `Seq Scan bảng lớn: []`), 30% và 10% |
| (3) kỳ 366 ngày ghi giờ; quá hạn ra chạy nền | `TestReportsPerf/kỳ_366_ngày` | như trên | 30%: tổng quan 6,5 s, lớn nhất còn lại bán chạy SKU 2,5 s; không câu nào quá 30 s |
| (4) xuất 200.000 dòng dưới 60 s, bộ nhớ dưới 100 MB | `TestReportsPerf/xuất_200.000_dòng` | như trên | 30%: 200.000 dòng (cắt đúng), 8,9 s, tăng 57 MB. Trước sửa ở 10%: > 75 s không ra tệp; sau sửa 0,74 s |
| (5) chụp tồn một ngày dưới 10 s | `TestReportsPerf/chụp_tồn_một_ngày` | như trên | 30% (15.000 biến thể): 165 ms; đúng ngày 2026-11-28 |
| Cổng kiểm cả bộ (đã gộp main) | ci-task | chạy ci-task một lượt từ xa | CI-TASK XANH, github run 46160394233 (static + 6 phần test, ALL vì đổi testkit); lượt đầu đỏ jscpd (trùng chụp tồn) → tách `runSnapshotJob` |
| Cú pháp k6, shell, workflow | `k6 inspect`, `bash -n`, `yaml.safe_load` | `k6 inspect loadtest/k6/reports.js; bash -n loadtest/m2_run.sh scripts/ci/remote-test.sh` | ok |
| Quy mô đủ; giai đoạn A, B của k6 | chưa chạy | `CRM_CI_LOADTEST=reports` / `reportsload` | chờ bể từ xa (xem Việc phát hiện thêm) |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Test đo nằm ở `internal/modules/reporting/` không phải `tests/perf/` (QĐ-243-1); `reportseed.Bulk` giữ nguyên (ít dòng lịch sử, hàng, vận đơn hơn ước của kế hoạch, ghi ở `bao-cao-m6.md`), thêm `BulkStock` cho tồn.
- Sửa mã chạy thật (Step 2 của kế hoạch cho phép): xuất chi tiết một câu, tổng quan gộp ba ô, tập hiện tại không DISTINCT ON.
- Số đo ở 10% và 30%, chưa quy mô đủ; nối bể từ xa `reports`, `reportsload` (workflow `test-remote.yml`, `remote-test.sh`) ngoài danh sách Files của kế hoạch.
- `m2-orders.js` đổi một dòng (gốc SĐT của kịch bản `phaseB` để không trùng giai đoạn A) và xuất `create` cho `reports.js`.

## Việc phát hiện thêm

- Đo quy mô đủ và giai đoạn A, B của k6 còn thiếu: chạy `CRM_CI_RUNNER=github CRM_CI_STATIC=false CRM_CI_LOADTEST=reports scripts/ci/remote-test.sh <commit> <base> <tệp gói rỗng>` rồi `reportsload`, điền vào `docs/do-luong/bao-cao-m6.md` (mục "Quy mô đủ", "Giai đoạn A, B"). Hạn job 60 phút của workflow: nếu dựng dữ liệu quy mô đủ quá hạn thì dùng `reports:0.5`.
- Tổng quan có thể vượt 2 s ở quy mô đủ (ước 2–2,6 s): xem QĐ-243-4. Nếu vượt thì dừng, báo chủ shop (ADR-20 "Xem lại khi").
- `reportseed.Bulk`: 1/8 đơn nằm mãi ở `new`, nên ô "chờ xác nhận" của dữ liệu đo lớn hơn thật nhiều; có thể chỉnh phân bố khi cần đo ô đó.
- Báo cáo `Drilldown` từng trang (màn xem) vẫn chạy lại cả tập mỗi trang (`count(*) OVER ()` chỉ ở trang đầu nhưng tập dựng lại): không vi phạm ngưỡng ở 30% (xem `TestReportsPerf`: trang đầu của câu chi tiết 21–33 ms), chưa sửa.


## Reviewer

Kết luận: ĐẠT. Không có phát hiện ảnh hưởng tính đúng. Đã soi streamDrill (thứ tự, giới hạn, đóng rows, lỗi không bọc), bỏ DISTINCT ON ở tập hiện tại (khóa duy nhất của shipments_v), gộp ba ô (điều kiện khớp metricRules, coalesce). Ghi chú không bắt buộc: siết glob `reports:0.*` trong remote-test.sh; `count(*) OVER ()` thừa ở xuất (chi phí nhỏ).
