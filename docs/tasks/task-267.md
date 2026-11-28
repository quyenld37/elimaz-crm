# Task 267 — Mở gửi từng Page cùng lúc bật tự động; không bắn tự động ngược

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m7-dang-nhap-khoi-dong.md` (Task 267 = M7-22). Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: `channel.ChannelAccount` thêm trường `LiveSince *time.Time` (thêm, không đổi chỗ dùng; mọi chỗ dựng bằng `accountFrom` nên tự có). `channel.Writer.SetSendMode` (chữ ký giữ; chuyển `enabled` → `ErrUseGoLive`, về `read_only` đặt `live_since` NULL; tham chiếu: `handlers_channel.go`, `accounts_test.go`, `connect_test.go`). Thêm mới: `channel.LockedAccount` (bọc `lockAccount` có sẵn, cho `UpdateAutomationRule` khóa tài khoản nhóm 3 trước quy tắc nhóm 6), `channel.Writer.SwitchSendMode`, `channel.ErrModeMismatch`, `channel.ErrUseGoLive`; `conversation.Writer.GoLivePage`, `.BackToReadOnly`, `conversation.GoLiveResult`, `ErrOldToolNotConfirmed`, `ErrRuleNotConfigured`, `ErrPageReadOnly`; `automation.OutcomeSkippedBeforeLive`. `conversation.Writer.UpdateAutomationRule` thêm cổng `ErrPageReadOnly` (bật trên Page `read_only`).
- Gói phụ thuộc ngược: `channel` ← `conversation`, `httpapi`, `cmd/crm`, `reporting` (đọc view); `conversation` ← `httpapi`.
- Operation OpenAPI: `goLivePage`, `pageBackToReadOnly` (đã có từ Task 260, không đổi hợp đồng); `setChannelSendMode` và `updateAutomationRule` đã mô tả sẵn 409 `use_go_live`, `page_read_only` ở Task 260 (mã đã có trong `x-error-codes`). Không đổi `openapi.yaml` → oasdiff không chênh (kiểm lại bằng `make gen`).
- Chỗ dùng trên màn hình: không đổi màn hình ở task này (màn mở gửi thuộc task màn sau). Console đã có câu tiếng Việt của các mã lỗi (Task 260).
- Câu sqlc, bảng, pha migration: migration `0709_channel_live_since.sql` (pha MỞ RỘNG: thêm cột `live_since`, thêm giá trị CHECK `skipped_before_live` — nới CHECK bằng DROP/ADD constraint cùng tên, không thu hẹp tập giá trị; `GRANT UPDATE (live_since)`; `CREATE OR REPLACE VIEW channel.channel_accounts_v` thêm cột cuối). Câu sqlc: bốn câu đọc tài khoản thêm cột `live_since`; `SetSendMode` đặt `live_since = NULL`; câu mới `SwitchSendMode` (UPDATE có điều kiện `send_mode = from`). Câu của `conversation`: khóa quy tắc theo `kind = ANY`, bật, tắt mọi quy tắc đang bật của Page.
- Test sẽ chạy: `internal/modules/conversation` (`golive_test.go`, `golive_property_test.go`), `internal/modules/channel` (`golive_test.go`, `TestWriter_SetSendMode`), `internal/modules/conversation/internal/automation` (cổng `skipped_before_live`, test M4 CH11/CH12), `internal/httpapi` (`handlers_channel_golive_test.go`, `TestChannelAPI_SetSendMode`, `m7_launch_contract_test`), `viewsdoc_test`, `tests/arch` (m7_pending bớt 2 dòng).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `identity.RecordAudit`, `access.Require` (quyền theo Page), `assign.Signal`, `enqueueSendModeAlert` (cảnh báo bật gửi), `automation.SaveRule`/`ListRules` (đường quy tắc M4), `refusableWrite`/`channelChange` (HTTP). Không có sẵn cái nào bật gửi cùng lúc bật quy tắc.
- Dùng lại / viết mới vì: dùng lại toàn bộ đường audit, báo hiệu, cảnh báo, khóa, câu lỗi của M4; chỉ viết mới `SwitchSendMode` (cạnh `SetSendMode`, kế hoạch Q-X1 cấm đổi chữ ký hàm M4) và `GoLivePage`/`BackToReadOnly` (hai thao tác điều phối hai module: channel nhóm 3 rồi conversation nhóm 6).

## Soát thiết kế

5.1–5.12 (khớp kiến trúc):
- Ranh giới module: `conversation` gọi `channel` qua hàm công khai (`channel.Writer.SwitchSendMode`); `channel` không nhập `conversation`. Cổng `live_since` đọc từ `channel.ChannelAccount` có sẵn trong `Trigger`, không join bảng của module khác.
- Một lệnh nguyên tử: mở gửi + bật quy tắc + audit trong MỘT transaction của handler (`refusableWrite`, `Idempotency-Key` bắt buộc ở hợp đồng). Việc không cần nguyên tử (cảnh báo bật gửi) ghi bằng `Enqueue` trong tx (lệnh), không gọi Telegram trong tx.
- Không gọi mạng ngoài; không tác động ra ngoài trực tiếp.
- Mã sinh: không sửa tay; `queries/**` rồi `make gen`. Migration chỉ mở rộng (pha 1).
- Lỗi: sentinel trong module, đổi HTTP ở `errors_channel.go`/`errors_conversation.go`, mã đã khai ở `x-error-codes`.
6.1–6.13 (đồng thời):
- Khóa theo ADR-46: nhóm 3 `channel.channel_accounts` (qua `SwitchSendMode`, `LockAccount` FOR UPDATE) rồi nhóm 6 `conversation.automation_rules` `ORDER BY id FOR UPDATE`. `BackToReadOnly` cùng thứ tự. Test hai đường song song không deadlock (mở gửi song song với lùi).
- Chống chạy hai lần: `SwitchSendMode` là UPDATE có điều kiện `send_mode = from` (0 dòng → `ErrModeMismatch`); 50 yêu cầu cùng khóa idempotency → 1 lần mở, các yêu cầu khác khác khóa → `mode_mismatch`, quy tắc không bật thêm.
- Không bắn ngược: cổng `automation.Run` so `t.OccurredAt` với `account.live_since` (`skipped_before_live`), dòng `automation_runs` vẫn UNIQUE nên sự kiện đã bỏ qua không bao giờ chạy lại. `live_since` đọc trong cùng tx của sự kiện (tài khoản đọc cùng transaction với Run); mở gửi commit sau thì sự kiện trước đó vẫn thấy `read_only` → `skipped_read_only`.
- `RetryTx`: hàm trong tx gán lại mọi biến kết quả, không cộng dồn; `now` do bên gọi truyền.
- Tập rỗng: `ruleKinds` rỗng được phép (chỉ mở gửi, 0 quy tắc); `Enabled` trả mảng rỗng, không nil.
- Thời gian: mọi so sánh dùng `now` truyền vào/`OccurredAt`, một đồng hồ; test không so `now()` database với `time.Now()`.
- Quyền: `channel.golive` theo Page, `access.Require`; không có quyền trên Page → `ErrNotFound` (HTTP 404, mẫu PQ04 của module), thiếu hẳn quyền → 403 từ guard.
- Log/audit không chứa nội dung tin, PSID, tên khách: audit chỉ chứa `ruleKinds`, cờ, lý do lùi (lý do là chữ nhân viên gõ, không phải dữ liệu khách).

## Quyết định thay chủ shop

- `GoLivePage`/`BackToReadOnly` là phương thức của `conversation.Writer` (mang `RequestID`, `Realtime` cho audit, báo hiệu), không phải hàm trần như bản vẽ Interfaces: cùng mẫu mọi đường ghi của module; đổi lại chỉ là chỗ đặt.
- Người có `channel.golive` ở Page P1 gọi cho P2 → 404 `not_found` (guard cho qua vì có quyền ở shop; `access.Require` của module từ chối, mẫu PQ04 "không lộ sự tồn tại"), không phải 403 như dòng kế hoạch; người không có `channel.golive` ở đâu cả vẫn 403 từ guard. Vẫn là từ chối, không đổi gì; phương án 403 cần đổi mẫu cả module.

## Phụ thuộc task để sau

- Task 269 (báo cáo sẵn sàng) sẽ đọc `live_since` của view khi có task đó; task này chỉ cung cấp cột.

## Bằng chứng

Lệnh chung: `go test -race -count=1 -run '^(<tên>)$' <gói>` (chạy cục bộ từng test lẻ; cả gói chạy ở ci-task).

| Tiêu chí | Test | Lệnh (gói) | Kết quả |
|---|---|---|---|
| Bật quy tắc khi Page `read_only` → `page_read_only`; tắt vẫn được | `TestUpdateAutomationRule_PageReadOnly` (conversation), `TestGoLiveAPI_SendModeAndRuleGuards` (httpapi) | `./internal/modules/conversation/`, `./internal/httpapi/` | ok |
| `setChannelSendMode` sang `enabled` → 409 `use_go_live`; về `read_only` → 200, `live_since` NULL, không lệnh cảnh báo | `TestChannelAPI_SetSendMode`, `TestWriter_SetSendMode` | `./internal/httpapi/`, `./internal/modules/channel/` | ok |
| `goLivePage` `oldToolAutomationsOff=false` → 422, không đổi; `true` → Page `enabled`, `live_since`=now, R1, R2 bật, 1 audit `channel.go_live` | `TestGoLivePage`, `TestGoLiveAPI_Flow` | `./internal/modules/conversation/`, `./internal/httpapi/` | ok |
| `goLivePage` lần hai → `mode_mismatch`, quy tắc không bật thêm (tổng `version` quy tắc không đổi); cùng khóa → phát lại | `TestGoLivePage` (đoạn lần hai), `TestGoLiveAPI_Flow` | như trên | ok |
| 30 yêu cầu mở/lùi song song: có yêu cầu thắng, không deadlock (khóa nhóm 3 rồi 6), trạng thái nhất quán; 20 `SwitchSendMode` song song → 1 thắng, 1 lệnh cảnh báo | `TestGoLivePage_ConcurrentNoDeadlock`, `TestSwitchSendMode_Concurrent` | `./internal/modules/conversation/`, `./internal/modules/channel/` | ok |
| `ruleKinds` có `follow_up` chưa cấu hình → 422 `rule_not_configured`, Page vẫn `read_only` | `TestGoLivePage_RuleNotConfigured`, `TestGoLiveAPI_Flow` | như trên | ok |
| `pageBackToReadOnly` → quy tắc tắt, `read_only`, `live_since` NULL; Page không `enabled` → `mode_mismatch` | `TestBackToReadOnly`, `TestGoLiveAPI_Flow` | như trên | ok |
| Quyền theo Page: người có `channel.golive` ở Page khác bị từ chối | `TestGoLivePage_Permission`, `TestGoLiveAPI_Flow` ("Page khác" → 404, "không có quyền" → 403) | như trên | ok |
| Comment trước `live_since` (kể cả hỏi bù sau mở gửi) → `skipped_before_live`, 0 lệnh; sau `live_since` → đúng 1 lệnh dù giao hai lần; `live_since` NULL không chặn | `TestGate_SkippedBeforeLive` | `./internal/modules/conversation/internal/automation/` | ok |
| Khách nhắn lần đầu trong T2 rồi nhắn tiếp sau mở gửi → 0 tin chào; tin đầu tới trễ trước `live_since` → bỏ qua; khách mới sau → 1 tin chào | `TestGate_GreetingBeforeLive` | như trên | ok |
| Thuộc tính (rapid, 100 lượt): mỗi sự kiện ≤ 1 lệnh, 0 với sự kiện trước `live_since`, kể cả giao khi chỉ xem rồi mở gửi | `TestProperty_NoAutomationBeforeLive` | như trên | ok |
| Mã lỗi `use_go_live`, `mode_mismatch`, `page_read_only`, `old_tool_not_confirmed`, `rule_not_configured` đúng mã HTTP | dòng thêm ở `errors_snapshot_test.go`, các test HTTP trên | `./internal/httpapi/` | ok |
| `live_since` là cột cuối của `channel.channel_accounts_v`, khớp `docs/views.md` và database | `TestM7Contract_ViewsDoc` (đổi từ "chưa có" sang "là cột cuối"), `TestViewsDocMatchesDatabase` | `./tests/arch/` | ok |
| `goLivePage`, `pageBackToReadOnly` hết 501; không còn trong `m7_pending.txt` | `TestM7Contract_StatusCodes`, `TestM7Contract_PendingList` | `./internal/httpapi/`, `./tests/arch/` | ok |

Cổng ci-task (từ xa, github, điểm tách `main` 6ab86ac0; migration 0709 có `DROP` nên chạy TOÀN BỘ test): lần 3 XANH, https://github.com/quyenld37/elimaz-crm/actions/runs/46194771166 (static, 6 phần test, đều success). Hai lần đầu đỏ và đã sửa: lint (biến toàn cục test, dạng comment revive), jscpd (6 → 2 → 0 bản sao), ba test httpapi cũ (`TestAutomationRulesAPI`, `TestGreetingRuleAPI`, `TestFollowUpsAPI_RuleNeedsTemplate` bật quy tắc trên Page chỉ xem: nay mở Page trước, đúng hành vi M7); `TestBestSellers_ExplainNoSeqScan` đỏ một lần ở lần đầu, xanh ở lần sau (không liên quan thay đổi).

## Test bị xóa hoặc tắt

(không có; ba test httpapi trên chỉ thêm bước mở Page; `TestChannelAPI_SetSendMode`, `TestWriter_SetSendMode`, `TestConnect_Reconnect` đổi theo hành vi M7 (bật gửi qua SetSendMode → `ErrUseGoLive`): ca "SetSendMode sang enabled thành công" thay bằng ca từ chối đúng kế hoạch, không bỏ ca nào khác; `TestM7Contract_ViewsDoc` đổi từ cấm `live_since` sang đòi `live_since` là cột cuối.)

## Khác kế hoạch

- Thuộc tính rapid đặt ở `internal/modules/conversation/internal/automation/golive_gate_test.go` (cần máy Meta giả và worker của gói automation), không ở `conversation/golive_property_test.go`. Không tạo `channel/golive.go`: `SwitchSendMode` nằm trong `sendmode.go` cạnh `SetSendMode`; `automation/golive.go` thêm cho việc khóa, bật, tắt quy tắc theo loại. Handler `setChannelSendMode` không đổi mã (`ErrUseGoLive` đổi sang HTTP ở `errors_channel.go`).
- CHECK `outcome` mở rộng bằng DROP + ADD cùng tên trong một câu ALTER (mẫu 0300, 0303).
- Người ở Page khác nhận 404 không phải 403 (xem Quyết định thay chủ shop).

## Việc phát hiện thêm

- Màn Kênh (`console/src/screens/kenh/ChannelsPage.tsx`) còn nút gọi `setChannelSendMode` sang `enabled`: từ nay máy chủ trả 409 `use_go_live` (console đã có câu tiếng Việt "Bật gửi tin ở mục Mở gửi Page"). Màn Mở gửi Page thuộc task màn sau; chưa sửa ở đây (ngoài phạm vi: chủ shop chỉ giao màn 10 và 13 ở đợt này).
- Task 269 (báo cáo sẵn sàng): `live_since` giờ có trong `channel.channel_accounts_v`; mục "live_since/mở gửi" của báo cáo sẵn sàng đổi từ `warn` "chưa có nguồn" sang luật thật khi task 269 vào.

## Reviewer

Kết luận: ĐẠT (agent reviewer, lần 1, trên phần đã stage sau khi gộp main và ci-task xanh). Không có phát hiện phải sửa. Ghi chú không bắt buộc đã nhận: bổ sung `channel.LockedAccount` vào mục Ảnh hưởng (đã làm). Reviewer xác nhận: thứ tự khóa đúng ADR-46 ở GoLivePage, BackToReadOnly, UpdateAutomationRule; cổng `live_since` đặt đúng sau `skipped_read_only`, mọi trigger có OccurredAt thật; không còn nơi nào bật gửi qua SetSendMode.
