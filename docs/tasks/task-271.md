# Task 271 — Theo dõi sát 14 ngày và tiêu chí kết thúc

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m7-dang-nhap-khoi-dong.md` (Task 271 = M7-26). Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): chỉ THÊM, không đổi ký hiệu cũ. Gói `reporting`: `GetWatch`, `CloseWatch`, `RecordWatchDay`, `WatchDays` (tính ngày cần ghi), `WatchStatus` (hàm thuần: `consecutiveGreen`, `exitReady`), `WatchGreen` (hàm thuần), kiểu `Watch`, `WatchDay`, `WatchDeps`, `ErrExitNotMet`, `WatchSchedules()` nối vào `Schedules()`, `NewWatchHandler` nối vào `TxHandlers`, `NewWatchAlertCommand`. Gói `observability`: `TenantOpsSummary`, kiểu `OpsSummary`. 0 chỗ tham chiếu cũ bị đổi (khung `GetWatch`/`CloseWatch` của httpapi đổi thân hàm, 0 gọi ngoài ogen).
- Gói phụ thuộc ngược (go list): `reporting` được nhập bởi `internal/httpapi`, `cmd/crm`, `internal/testkit/reportseed`; `observability` được nhập bởi nhiều gói (chỉ thêm hàm). Gói mới nhập `observability` (đã nhập ở readiness.go) và `metrics` (đã nhập ở wiring.go); không nhập thêm module nào.
- Operation OpenAPI bị chạm, oasdiff: không đổi `openapi.yaml` (hợp đồng `getWatch`, `closeWatch`, mã `exit_not_met`, `not_decider` đã chốt ở Task 260, câu tiếng Việt đã có ở `console/src/app/errors.ts`). Hai operation hết trả 501: xóa `getWatch`, `closeWatch` khỏi `tests/arch/testdata/m7_pending.txt`.
- Chỗ dùng trên màn hình: chưa có (màn theo dõi 14 ngày thuộc Task 272, để sau).
- Câu sqlc, bảng, pha migration: `0713_reporting_watch.sql` (pha mở rộng: CREATE bảng `reporting.watch_days`, hai view công bố mới `fulfillment.unmatched_carrier_events_v`, `inventory.legacy_returns_v`, `conversation.delivery_audits_v`, GRANT; không thu hẹp). `inventory.reconcile_runs_v`, `cash.reconcile_runs_v` đã có (0122, 0303) nên không tạo lại. `queries/reporting/watch.sql`, `queries/platform/ops.sql` (câu đếm việc theo tenant). Ngoại lệ đọc view thêm vào `tests/arch/sqlusage_test.go`; dòng view mới vào `docs/views.md`. `reporting.watch_days` đã có trong ADR-46 nhóm 12a.
- Test sẽ chạy: `go test -race -run` các test mới `reporting` (`watch_test.go`, `watch_property_test.go`), `observability` (`tenantsummary_test.go`), `internal/httpapi` (route theo dõi, `errors_snapshot_test`), `tests/arch` (m7contract, sqlusage, viewsdoc) và `cmd/crm` (`TestWireM6`; hai test đếm cứng được cập nhật) chạy ở ci-task.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (db.RetryTx, tenancy.WithTenant, queue.Enqueue, commands.CommandKind, alertjobs.Notify, metrics.DailyP95, schedules.Schedule, observability.Alerter); mẫu lịch + việc: `reporting/snapshot.go`; mẫu lệnh cảnh báo sau commit: `cash/area_reconcile.go` (ReconcileAlertKind); mẫu đường ghi: `handlers_reporting_launch.go` (`launchWrite`, `refusableWrite`, `h.audit`); `lockForDecider` của `launch.go`.
- Dùng lại / viết mới vì: dùng lại cả các mẫu trên. Viết mới: `TenantOpsSummary` (đếm việc theo tenant; hàm `Summary` hiện có đếm cả hệ thống nên không dùng được), `WatchStatus` (luật 7 ngày liền, không nơi nào có). `alertjobs.Notify` dùng lại cho lệnh cảnh báo thay vì viết lại `notifyOutcome`.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

5.1 Đúng chủ dữ liệu: `reporting.watch_days` thuộc `reporting` (ADR-46 nhóm 12a, sau launch_*). 5.2 Chỉ ghi `reporting.watch_days` (và `launch_runs.watch_closed_*`, cột đã có ở 0712 với GRANT UPDATE); tồn kho, COD, đơn, hãng, tin nhắn chỉ đọc qua view. 5.3 View: dùng `inventory.reconcile_runs_v`, `cash.reconcile_runs_v` (đã có), thêm ba view ở schema module chủ (0713, ghi `docs/views.md`, ngoại lệ trong `sqlusage_test.go`); việc, cảnh báo của platform qua hàm công khai `observability.TenantOpsSummary`. 5.4 Việc nguyên tử: tính ngày + upsert + ghi lệnh cảnh báo trong một transaction. 5.5 Cảnh báo là lệnh `commands` ghi trong cùng transaction, worker gửi sau commit (mẫu cash). 5.6 Không gọi ngoài từ reporting; lệnh cảnh báo chỉ qua Alerter. 5.7 Bảng mới có RLS, unique `(tenant_id, id)`, `(tenant_id, day)`. 5.8 Module không biết HTTP. 5.9 `closeWatch` có Idempotency-Key và `x-permission` (đã có ở hợp đồng). 5.10 Postgres là nguồn sự thật. 5.11 Không thêm thư viện. 5.12 Theo mẫu `launch.go`, `snapshot.go`.

6.1 Đồng thời: upsert `ON CONFLICT (tenant_id, day)`, lịch chạy hai nơi vẫn một dòng; `closeWatch` khóa dòng `launch_runs` (FOR UPDATE) trước khi kiểm và ghi, đóng hai lần cùng lúc chỉ một lần ghi audit. 6.2 Gửi lại: lệnh cảnh báo DedupeKey `watch:<ngày>` nên tính lại cùng ngày không tạo cảnh báo thứ hai. 6.3 Hàm trong `db.RetryTx` có thể chạy lại: `RecordWatchDay` gán lại mọi biến, không cộng dồn. 6.4 Tiền: không đụng. 6.5 Thiếu số liệu (không có dòng đối chiếu) → NULL → không xanh (Q15), không giả đúng. 6.6 `sum`, `count` trên tập rỗng: `coalesce`, ca test rỗng. 6.7 Mốc thời gian: ngày tính theo giờ Việt Nam, [00:00, 24:00) cố định UTC+7; chỉ tính ngày đã kết thúc. 6.8 Dữ liệu cá nhân: bảng và cảnh báo chỉ có số đếm, mã ngày, mã tiêu chí. 6.9 Quyền: `closeWatch` chỉ người quyết của lượt live (kiểm trong hàm, không chỉ ở quyền chung). 6.10 Khóa nhiều bảng: `launch_runs` rồi `watch_days` (ADR-46 12a). 6.11–6.13 không áp dụng: không có Valkey, không có file, không có chạy lại ngoài tx.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| 16 ngày, ngày 9 đỏ: ngày 14 chưa đủ, ngày 16 đủ; đóng chưa đủ 409, người khác 403, đủ 200, đóng lại 409 | `TestWatchSixteenDays` | `go test -race -count=1 -run '^TestWatch' ./internal/modules/reporting/` | PASS (since=14 ready=false green=5; since=16 ready=true green=7) |
| in_doubt tạo ngày 3 còn mở → ngày 4 đỏ; ngày 3 xanh; việc shop khác không tính | `TestWatchInDoubtOverDay` | như trên | PASS |
| Thiếu dòng đối chiếu COD (hay tồn) → NULL, không xanh; COD lệch → đỏ | `TestWatchMissingCodIsNotGreen` | như trên | PASS |
| Tính lại cùng ngày: 1 dòng số mới nhất, 1 cảnh báo `watch:<ngày>` | `TestWatchRecomputeSameDay` | như trên | PASS |
| Cảnh báo không có dữ liệu khách (chỉ trường cho phép, văn bản có ngày + ĐỎ/XANH) | `TestWatchAlertPayloadHasNoCustomerData` | như trên | PASS |
| Chưa mở bán: Days rỗng, 404 khi đóng, ghi ngày bị từ chối | `TestWatchNoLiveRun` | như trên | PASS |
| Đóng 8 yêu cầu song song: 1 thành công, 7 `run_closed` | `TestWatchCloseConcurrent` | như trên | PASS |
| Lịch: ngày đến hạn 07:30, bù ngày, không tính lại, dừng khi đã đóng | `TestWatchDaysDue`, `TestWatchHandler` | như trên | PASS |
| Số đếm của ngày (tin thiếu, sự kiện hãng; ngày rỗng ra 0, p95 vắng) | `TestWatchCountsOfDay` | như trên | PASS |
| Thuộc tính rapid (100 lượt): exitReady ⇔ n ≥ 14 ∧ 7 ngày cuối liền xanh; green ⇔ tồn ∧ COD ∧ in_doubt = 0 | `TestWatchStatusProperty`, `TestWatchGreenProperty` | như trên | PASS |
| `TenantOpsSummary`: đúng shop, biên đúng 24 giờ, cảnh báo gấp toàn hệ thống | `TestTenantOpsSummary` | `go test -race -count=1 -run '^TestTenantOpsSummary$' ./internal/platform/observability/` | PASS |
| HTTP: quyền, 404, 403, 409 `exit_not_met`/`run_closed`, phát lại cùng khóa, audit 1 dòng | `TestWatchAPI_NoRun`, `TestWatchAPI_Close`, `TestWatchAPI_CloseReady` | `go test -race -count=1 -run '^(TestWatchAPI)' ./internal/httpapi/` | PASS |
| Bảng mã lỗi có `exit_not_met` | `TestDomainErrorSnapshot*` | `go test -count=1 -run Snapshot ./internal/httpapi/` | PASS |
| Nối lịch + việc, hết 501, view mới có dòng ở views.md, ngoại lệ đọc view | `TestWireM6`; `TestM7Contract*`, `TestViewsDocParses`, sqlusage | `go test -count=1 ./cmd/crm/`; `go test -count=1 -run 'M7Contract|ViewsDoc|SQLUsage|LockOrder|Migration|Schema' ./tests/arch/` | PASS |

| Cổng kiểm của task (lint, jscpd, test kiến trúc, test gói đổi + phụ thuộc) | ci-task từ xa | lệnh ci-task của quy trình (lần 1 đỏ lint, lần 2 đỏ jscpd, đã sửa; lần 3) | `REMOTE-TEST XANH` run 46221514531 (static và 6 phần test xanh; 46 phút máy github) |

## Test bị xóa hoặc tắt

(không có)

## Quyết định thay chủ shop

1. **Phạm vi:** đợt này điều phối ghi 271 trong nhóm "để đợt sau", nhưng chủ shop giao thẳng task này nên làm đủ phần máy chủ (bảng, lịch, cảnh báo, hai operation). Màn hình (Task 272) không làm.
2. **Đánh số ngày:** ngày giờ VN chứa điểm không quay lại là ngày 0 (không tính); ngày i = ngày 0 + i. `daysSinceOpen` = số ngày ĐÃ KẾT THÚC (hôm nay chưa tính). Tại ngày 14 nghĩa là ngày 1–14 đã xong. Cửa sổ 7 ngày = i−6..i. Khác: coi ngày mở bán là ngày 1 (lệch một ngày so với ví dụ "ngày 9, ngày 14, ngày 16" của kế hoạch).
3. **Lịch:** hạ tầng lịch chỉ có chu kỳ cố định (`Every`), không có giờ cố định, nên dùng chu kỳ 30 phút; việc chỉ tính ngày D từ 07:30 giờ VN (= 00:30 UTC) sáng hôm sau, bù tối đa 3 ngày mỗi lượt, ngày đã có dòng thì không tính lại (tính lại cùng ngày chỉ qua `RecordWatchDay`). Khác: lịch 24 giờ neo 00:30 UTC (đòi dòng `platform.schedules` chèn bằng migration, khó lùi).
4. **`in_doubt_over_24h`** = việc của shop đang `in_doubt` mà `finished_at` (lúc thành in_doubt) ≤ cuối ngày − 24 giờ, đo theo trạng thái lúc tính (07:30 sáng hôm sau). Việc đã giải quyết trước 07:30 không còn bị tính. Khác: bảng lịch sử trạng thái việc (không có, ngoài phạm vi). `dead_open` = việc `dead` của shop tạo trước cuối ngày; `urgent_alerts` = cảnh báo gấp toàn hệ thống trong ngày.
5. **Cảnh báo một lần mỗi ngày:** lệnh `reporting.watch_alert` DedupeKey `watch:<ngày>` ghi cùng transaction với upsert; tính lại cùng ngày cập nhật số nhưng không gửi lại (số mới nằm ở `watch_days`, màn hình đọc từ đó).
6. **Số đếm phụ (không ảnh hưởng xanh/đỏ):** `msg_missing` = tổng `missing` của các khung giờ `done` bắt đầu trong ngày; `unmatched_carrier_events` = số mã vận đơn ngoài hệ thống có `last_seen_at` trong ngày; `legacy_returns` = số kiện hoàn đơn cũ tạo trong ngày; `adjustments_since_opening` = số phiếu `adjust` (khác nhau) từ điểm không quay lại tới hết ngày (cộng dồn); `orders` = đơn tạo trong ngày; `inbox_p95_ms` NULL khi ngày không có mẫu.
7. **Ba view mới** (`fulfillment.unmatched_carrier_events_v`, `inventory.legacy_returns_v`, `conversation.delivery_audits_v`) vì reporting không được đọc bảng của module khác và M7-00 không công bố sẵn; hai view đối chiếu đã có nên không tạo lại. Khác: đọc thẳng bảng (trái luật ranh giới).
8. **`closeWatch`:** kiểm theo thứ tự chưa mở bán (404 `run_not_found`) → không phải người quyết (403 `not_decider`, trước mọi thứ khác) → đã đóng (409 `run_closed`) → chưa đủ (409 `exit_not_met`). Đóng lần hai khác khóa chống trùng là 409 `run_closed`, không phát lại. Ghi chú `note` của yêu cầu không lưu ở đâu (hợp đồng không có chỗ; audit không chứa văn bản tự do).
9. **Thứ tự test trước code:** hai bộ test (`watch_test.go`, `tenantsummary_test.go`, handler) viết trước khi có `watch.go`; lúc đó chưa biên dịch được (hàm chưa có) nên "thất bại" là lỗi biên dịch, chưa chạy ra đỏ từng ca.

## Phụ thuộc task để sau

- Màn theo dõi 14 ngày (Task 272) đọc `getWatch`/`closeWatch`; chưa có.
- Dữ liệu thật của `msg_missing`, `unmatched_carrier_events` chỉ có khi Task 265/266 chạy ở máy chủ thử; ở đây kiểm bằng dữ liệu dựng.

## Khác kế hoạch

- Lịch chạy mỗi 30 phút (tính ngày từ 07:30 VN = 00:30 UTC) thay cho "00:30 UTC" cố định, vì `schedules.Schedule` chỉ có chu kỳ (quyết định 3).
- `0713` tạo cả ba view (kế hoạch dự kiến chỉ có bảng vì M7-00 ghi đủ view) — quyết định 7.
- Sửa thêm hai test đếm cứng: `tests/arch/viewsdoc_test.go` (57 → 60 view) và `cmd/crm/wire_m6_test.go` (thêm việc, lịch `reporting.watch_day`).

## Việc phát hiện thêm

- `git merge main` trước review: main không có commit mới so với nhánh (HEAD = main fca32341), không có gì để gộp.
- Việc `reporting.watch_day` chạy mỗi 30 phút cho mọi tenant, mỗi lượt chỉ một câu đọc `launch_runs` khi chưa mở bán; chấp nhận được.

## Reviewer

Kết luận: ĐẠT (reviewer, trên 40 tệp đã stage; không có phát hiện phải sửa).

Ghi chú của reviewer, đã xử lý hoặc chấp nhận: (1) mục Ảnh hưởng ghi `WatchDays`, tên đúng trong mã là `WatchDaysDue`; ngoài ra còn xuất thêm `WatchKind`, `WatchHandler`, `WatchAlertPayload`, `WatchAlertText`, các hằng `Watch*`, và sửa `cmd/crm/main.go` (đăng ký `NewWatchAlertCommand`), `internal/httpapi/errors_reports.go` (dòng `ErrExitNotMet` → 409 `exit_not_met`), các `models.go` sinh bởi sqlc — chỉ thêm, không đổi nơi gọi cũ. (2) Đánh số ngày: ngày mở bán là ngày 0 (quyết định 2), Task 272 phải dùng cùng quy ước. (3) `TenantOpsSummary` đọc bằng kết nối riêng ngoài transaction: mỗi lượt giữ thêm một kết nối, rủi ro nhỏ. (4) `in_doubt` đo theo trạng thái lúc tính (quyết định 4).
