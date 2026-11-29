# Task 266 — Đối chiếu tin nhắn khi chạy chỉ xem (T2) và báo cáo T2

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m7-dang-nhap-khoi-dong.md` (Task 266 = M7-21). Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): chỉ THÊM, không đổi ký hiệu cũ. Mới: `conversation.{DeliveryAuditSchedule, DeliveryAuditKind, T2AlertKind, GetT2Report, T2Report, T2Day, ErrT2RangeTooLong, ErrT2BadRange}`, `metrics.{DailyP95, DailyCount, DayP95, DayCount, ErrBadDayRange}`, `channel.EnqueueBackfill` (hàm xuất mới cạnh `EnqueueCommentPoll`, đọc lại lệnh `command.fb.backfill` có sẵn; không đổi lệnh). Đổi chữ ký có chủ đích: `send.Env` thêm trường `Metrics` (thêm trường, mọi chỗ dựng `SendEnv{...}` dùng tên trường nên không gãy; 2 chỗ httpapi truyền `h.d.Metrics`: `handlers_send.go` `sendEnv`, `handlers_comment_actions.go`). `deps.Parts` không đổi.
- Gói phụ thuộc ngược (go list): `conversation` (gốc) nhập thêm `internal/t2`; `httpapi` nhập `conversation`, `metrics` (đã nhập); `cmd/crm` không đổi (lấy lệnh, lịch qua `conversation.CommandHandlers/JobHandlers/Schedules` đã có).
- Operation OpenAPI bị chạm, oasdiff: `getT2Report` (đã có hợp đồng ở Task 260, chỉ thay thân hàm 501 bằng thật; không đổi `openapi.yaml`, oasdiff = 0). Xóa dòng `getT2Report` khỏi `tests/arch/testdata/m7_pending.txt`.
- Chỗ dùng trên màn hình: không (màn T2 thuộc task màn hình để sau); API chỉ cho nhân viên có `conversation.t2.read` ở Page.
- Câu sqlc, bảng, pha migration: bảng mới `conversation.delivery_audits` (migration 0708, pha mở rộng: CREATE TABLE, index, RLS, GRANT); `queries/conversation/delivery_audits.sql` (6 câu); `queries/platform/metrics.sql` thêm 2 câu đọc theo ngày. Thứ tự khóa nhóm 6, bảng cuối nhóm: lệnh chỉ khóa 1 dòng audit của mình trong OnDone (`GetDeliveryAuditForUpdate`), không khóa bảng khác sau nó.
- Test sẽ chạy: gói `internal/modules/conversation/internal/t2` (mới, `-race`), `internal/platform/metrics` (`TestDaily*`), `internal/httpapi` (`TestGetT2Report*`, `TestM7Contract_StatusCodes`, snapshot lỗi), `internal/modules/conversation/internal/send` (test đếm gửi bị chặn), `internal/modules/conversation` (`TestWiring`) và `cmd/crm` (`TestWireM4_Frame`: lệnh, lịch của M4 thêm đối chiếu tin nhắn; test cũ cập nhật kỳ vọng, không nới). Cả gói chạy ở ci-task từ xa.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` + đọc mã: lệnh chỉ đọc có Execute ngoài tx + OnDone → mẫu `history.fetchHistory` (conversation) và `channel.readCommand`; đọc token trong tx ngắn → `channel.CredentialsFor`; lệnh cảnh báo → `alertjobs.Notify` (mẫu `channel.accountAlert`); lịch theo tenant → `schedules.Schedule` + `queue.Handler` như `history.pollJob`; phân vị histogram → `metrics.QuantileFromHist` (đã có; plan gọi `P95FromHist` nhưng tên thật là `QuantileFromHist`); lịch sử đổi chế độ gửi → `identity.ListEntityAudit`; quyền theo Page → `access.Require`; thân hỏi bù lại → `channel.BackfillKind` của M4 + `channel.EnqueueBackfill` (nếu chưa có hàm xếp lệnh thì xếp bằng `queue.Enqueue` cùng payload của M4).
- Dùng lại / viết mới vì: viết mới `t2` (khung giờ, lệnh đối chiếu, báo cáo): chưa có gì tương đương. Không gộp với `channel.silence/backfill` vì khác mục đích (hỏi bù theo im lặng so với đối chiếu để đo mất tin) và lý do thay đổi.

## Soát thiết kế

5.1–5.12 (khớp kiến trúc): bảng thuộc module conversation, đọc kênh qua `channel` công khai (`Account`, `CredentialsFor`, `Registry.Get`, adapter), không nhập `net/http`; không gọi Nhanh; lỗi sentinel `ErrT2RangeTooLong`, `ErrT2BadRange` bọc một lần, đổi sang HTTP ở `errors_conversation.go` (400 `range_too_long`, `bad_date`; mã đã có trong `x-error-codes`); log chỉ ở mép (lệnh), không log token, nội dung tin, PSID; cảnh báo chỉ mã Page, số đếm, khung giờ. Không thêm thư viện.
6.1–6.13 (đúng khi chạy đồng thời): (a) lịch chạy hai lần/giờ: `INSERT … ON CONFLICT DO NOTHING RETURNING id`, chỉ dòng mới mới `Enqueue` (DedupeKey = auditID) → 1 dòng, 1 lệnh; (b) `Execute` chạy ngoài tx, gọi Meta chỉ đọc (Q20), lỗi → `not_sent`/`rejected` đúng lớp (`ClassifyError`), `AutoRetryNotSent = true`, hạn 6 giờ → `expired` → `OnTerminal` đặt audit `failed` (`FailDeliveryAudit` có điều kiện `status = 'pending'`); (c) `OnDone` chạy trong `db.RetryTx` có thể chạy lại: không cộng dồn, ghi `FinishDeliveryAudit` có điều kiện pending (lần 2 0 dòng thì không ghi lại lệnh, cảnh báo; DedupeKey cố định `t2-backfill:<audit>` và `t2-alert:<audit>`); (d) không gọi `Alerter` trong transaction (C21): chỉ `Enqueue` lệnh `conversation.t2_alert`, lệnh đó gọi `Alerter` ngoài tx; (e) `sum`/`max` tập rỗng: `coalesce`, ca test ngày không có số liệu; (f) không dùng đồng hồ database so với đồng hồ máy: khung tính từ `d.Now`; (g) RLS: mọi câu chạm bảng `conversation.*` trong `tenancy.WithTenant`; bảng `platform.metrics_minute` không RLS (chỉ số toàn hệ thống, không dữ liệu khách); (h) khóa: một dòng audit, không khóa nhiều bảng; (i) mốc "đã xong" `finished_at` ghi lúc `OnDone` thật sự xong; (j) tiền: không áp dụng; (k) phân trang: không áp dụng (≤ 31 ngày × 24 dòng).

## Bằng chứng

Lệnh chung: `go test -race -count=1 -run '<tên>' <gói>` (PostgreSQL chung crm-shared, database thử riêng). Gói đầy đủ chạy ở `ci-task`.

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Khung 10–11: Meta 10 tin, CRM 8 → done, checked 10, missing 2; đúng 1 hỏi bù (since lùi 1 s), đúng 1 việc cảnh báo; OnDone không gọi Alerter; lịch chạy hai lần → 1 dòng, 1 lệnh; tin 09:59:59 và 11:00:00 không tính | `TestAuditOnDoneQueuesWorkNotAlert` (`t2/delivery_audit_test.go`) | `go test -race -count=1 ./internal/modules/conversation/internal/t2/` | ok (10,2 s, cả gói) |
| Việc cảnh báo chạy → đúng 1 cảnh báo normal `t2-missing:<mã Page>:2026-11-20T10:00:00Z`, không có nội dung tin, PSID, tên khách, token; hỏi bù chạy → CRM đủ mid-9, mid-10 | `TestAuditEndToEndMissing` | như trên | ok |
| Không thiếu tin → không hỏi bù, không cảnh báo | `TestAuditNothingMissing` | như trên | ok |
| Meta 500 → pending, run_at tương lai; quá hạn 6 giờ → expired, audit failed, không cảnh báo thiếu tin | `TestAuditMetaDownThenExpired` | như trên | ok |
| Token bị từ chối (190) → dead, audit failed | `TestAuditAuthFailureFailsWindow` | như trên | ok |
| 25.000 tin → truncated, checked 20.000, done, cảnh báo thường `t2-truncated` | `TestAuditTruncated` (adapter giả, xem Khác kế hoạch) | như trên | ok |
| Page ngắt kết nối không có khung; khung theo giờ tròn | `TestAuditSkipsInactivePage`, `TestWindow` | như trên | ok |
| `DailyP95`: ba phút dồn ngăn 300, 300, 1000 ms → p95 1000; ngày theo giờ Việt Nam; lọc nhãn, tên chỉ số; ngày rỗng → 0; ngăn cuối → +Inf; `DailyCount` | `TestDailyP95`, `TestDailyP95Overflow`, `TestDailyCount`, `TestDailyRangeInvalid` (`metrics/query_test.go`) | `go test -race -count=1 -run '^(TestDaily.*)$' ./internal/platform/metrics/` | ok |
| `T2Report` 10 ngày: ngày 3 missing 1 → không đạt; 7 ngày cuối đạt → Pass7Days; báo cáo 1–8 có ngày 3 → sai; chỉ 6 ngày → sai; thiếu 1 khung → ngày không đạt | `TestReportPass7Days` | gói t2 | ok |
| Khung failed không tính done; p95 ≥ 2.000 ms → không đạt; có tin mà không có số đo → không đạt; ngày không khung → 0, không lỗi | `TestReportDayRules` | gói t2 | ok |
| ReadOnlyAllDay đọc lịch sử đổi chế độ từ audit | `TestReportReadOnlyFromAudit` | gói t2 | ok |
| BlockedSends theo Page và ngày; khoảng sai, quá 31 ngày | `TestReportBlockedSends`, `TestReportRange` | gói t2 | ok |
| Gửi tin trên Page `read_only` → 409 `channel_read_only` (kiểm lại M4), `send_blocked_read_only` của Page tăng 1 mỗi lần; gửi được, lỗi khác không đếm | `TestSendReadOnly_MO03`, `TestSendReadOnlyCountsBlocked` (`send/message_test.go`) | `go test -race -count=1 -run '^(TestSendReadOnly_MO03|TestSendReadOnlyCountsBlocked)$' ./internal/modules/conversation/internal/send/` | ok |
| API: 200 báo cáo, 403 chỉ có conversation.read, 404 quyền ở Page khác / Page không có, 400 bad_date, 400 range_too_long; hợp đồng M7: operation đã làm không còn 501 | `TestGetT2ReportAPI`, `TestM7Contract_StatusCodes`, snapshot lỗi (`errors_snapshot_test.go`) | `go test -race -count=1 -run '^(TestGetT2ReportAPI\|TestM7Contract_StatusCodes)$' ./internal/httpapi/` | ok |
| Nối vào module: lệnh, lịch, việc đăng ký đúng (thêm `command.conversation.delivery_audit`, `conversation.t2_alert`, lịch mỗi giờ) | `TestWiring`, `TestWireM4_Frame` (`cmd/crm/wire_m4_test.go`) | `go test -race -count=1 -run Wiring ./internal/modules/conversation/` và `go test -race -count=1 -run TestWireM4 ./cmd/crm/` | ok |

## Test bị xóa hoặc tắt

(không có)

## Quyết định thay chủ shop

- **QĐ-266-1 (đọc lùi 1 giây):** adapter Facebook chỉ lấy tin SAU mốc `since` (`!At.After(since)`), nên đọc và hỏi bù từ `window_start − 1 s` (kế hoạch ghi `since: window_start`); nếu không, tin đúng hh:00:00 không bao giờ được đối chiếu hay hỏi bù. Lọc khung `[start, end)` làm ở phía CRM. Phương án khác: giữ đúng `window_start` (bỏ sót tin đúng giờ tròn).
- **QĐ-266-2 (lọc, không dừng sớm):** kế hoạch ghi "dừng khi `OccurredAt ≥ window_end`"; Backfill thật trả mọi sự kiện một lượt, thứ tự không bảo đảm, nên duyệt hết và bỏ sự kiện ngoài khung. Chặn ở 20.000 mã khác nhau.
- **QĐ-266-3 (ngày không có tin):** ngày không có số đo `webhook_to_signal_ms` vẫn đạt khi `checked = 0` (Meta cũng không có tin); có tin (`checked > 0`) mà không có số đo → không đạt (tránh đạt giả khi worker không ghi chỉ số). Phương án khác: không đạt mọi ngày thiếu số đo (khó đạt vào ngày vắng khách).
- **QĐ-266-4 (gửi bị chặn):** M4 không có chỉ số này; thêm counter `send_blocked_read_only` (nhãn mã tài khoản) ở 4 đường gửi của nhân viên (tin, trả lời comment, nhắn riêng, ẩn comment) qua `send.Env.Metrics`; đường tự động (quy tắc) đã tự bỏ qua ở `skipped_read_only` nên không đếm. Phương án khác: bảng đếm trong database (nặng, không cần cho 7 ngày thử).
- **QĐ-266-5 (p95 +Inf):** p95 rơi ngăn "lớn hơn 5000" → API ghi 5000 (JSON không có +Inf); `Pass` vẫn tính theo giá trị thật (+Inf không < 2.000).
- **QĐ-266-6 (lỗi Meta):** token, quyền, chính sách, lỗi vĩnh viễn → `rejected` (khung `failed`, không thử lại vô ích; sức khỏe Page do `channel.health` xử lý); lỗi khác và hết giờ → `not_sent` tới hạn 6 giờ.
- **QĐ-266-7 (ReadOnlyAllDay):** `identity.ListEntityAudit` không trả before/after, nên đảo ngược từ chế độ hiện tại: mỗi dòng `channel.send_mode_changed` là một lần đổi thật (hàm chỉ ghi audit khi đổi), nên chế độ lật qua lại. Task 267 dùng cùng hành động audit (kế hoạch). Giới hạn: 500 dòng audit mới nhất của Page.

## Khác kế hoạch

- Logic nằm ở `internal/modules/conversation/internal/t2` (phần mới như các phần khác của module); ba tệp gốc `delivery_audit.go`, `t2report.go`, `t2_alert.go` chỉ công bố lại. Plan gọi `P95FromHist`; hàm thật là `metrics.QuantileFromHist` (dùng lại, không viết trùng).
- Test cắt 20.000 dùng adapter giả `channeltest` thay máy Meta giả: adapter Facebook thật chỉ nhận trả lời Graph tối đa 4 MB và tối đa 10 trang × 25 hội thoại × 20 tin, nên không thể đạt 25.000 tin trong một lượt (xem Việc phát hiện thêm).
- `channel.EnqueueBackfill` thêm vào `channel/health.go` (plan: "dùng lại hàm của M4, M7-00 ghi tên"; M4 chỉ có hàm không xuất).
- Lịch sử đổi chế độ: dùng audit của M4 (`channel.send_mode_changed`); Task 267 (để sau) không cần đổi gì ở đây vì dùng cùng hành động audit.

## Phụ thuộc task để sau

- Task 269: mục `conversation.t2_pass` trong báo cáo sẵn sàng (`internal/modules/reporting/readiness.go:121`) vẫn `warn` "chưa có nguồn" (Target "Task 266"); nguồn đã có nay: `conversation.GetT2Report(...).Pass7Days` của mọi Page. Đổi sang luật thật cần đọc qua view `conversation.*_v` (reporting không nhập conversation); để task riêng, ngoài phạm vi 266.
- Task 267 (mở gửi): `ReadOnlyAllDay` dựa vào audit `channel.send_mode_changed` của `SwitchSendMode`.

## E2E viết sẵn, chưa chạy

(không có; đủ ca ở test gói t2, send, httpapi)

## Việc phát hiện thêm

- Adapter Facebook `Backfill` chỉ đọc tối đa 10 trang × 25 hội thoại × 20 tin gần nhất mỗi hội thoại và thân trả lời Graph tối đa 4 MB: đối chiếu chỉ bao phủ tin nằm trong giới hạn đó. Không gây báo thiếu giả (tin ngoài giới hạn không vào `checked`), nhưng Page rất đông tin có thể được kiểm không đủ; cần đo trên Page thật ở đợt T2.
- `conversation.t2_pass` của Task 269 (xem trên).
- Chưa có màn hình T2 (task màn để sau); chưa có thông báo tự động "đạt 7 ngày" (không thuộc task).

## Reviewer

Kết luận: ĐẠT (reviewer, bản đã gộp main 6ab86ac0). Không có phát hiện phải sửa. Ghi chú không bắt buộc, đã cân nhắc và giữ:
- `alert.go` dùng `queue.NewQueue()` như `channel.enqueueAlert` (mẫu M4), không `d.Queue`; không sai vì queue không giữ trạng thái.
- `countBlocked` có thể đếm đôi khi `db.RetryTx` chạy lại tx gửi: sai số nhỏ của một counter đo, không ảnh hưởng tiêu chí T2.
- Giới hạn 500 dòng audit của `ListEntityAudit` cho `ReadOnlyAllDay` (QĐ-266-7), đã ghi.
Lần chạy `ci-task` cuối (run 46194460364): lint, test kiến trúc, test 6 phần xanh; jscpd đỏ do hai đoạn lặp trong test (đã sửa sau đó, kiểm lại bằng jscpd trên bản sao toàn bộ mã Go: 0 đoạn lặp mới).

## Gộp vào main

- Xung đột 2 tệp:
  - `internal/httpapi/errors_snapshot_test.go`: giữ cả 3 dòng Task 267 của main (`ErrPageReadOnly`, `ErrOldToolNotConfirmed`, `ErrRuleNotConfigured`) và 2 dòng T2 của nhánh (`ErrT2BadRange`, `ErrT2RangeTooLong`).
  - `tests/arch/testdata/m7_pending.txt`: bỏ `getT2Report` (nhánh đã làm, `handlers_conversation_t2.go`) và 5 dòng `goLivePage`, `pageBackToReadOnly`, `getFallbackTemplate`, `createFallbackImport`, `getFallbackImport` (main đã làm ở Task 267, 268).
- Migration 0708 chạy lệch thứ tự sau 0709–0711 đã có trên main; bộ migrate hỗ trợ (`TestMigrateAppliesOutOfOrderFile`).
- Bằng chứng: `go build ./...`, `go vet` các gói chạm: qua; `make gen` không chênh. Merge-test từ xa trên tree `e4e4bc8b` (gói: cmd/crm, internal/httpapi, conversation/..., channel/..., platform/metrics/..., tests/arch; -race cho httpapi, conversation, metrics, tests/arch): run 46202580044, `MERGE-TEST XANH (github)`, 51 phút máy. Không có test chập chờn.
- Reviewer (phần gộp): ĐẠT, không phát hiện phải sửa. Ghi chú: lịch đối chiếu T2 vẫn chạy cho Page đã mở gửi (đã duyệt trên nhánh, không do gộp).
