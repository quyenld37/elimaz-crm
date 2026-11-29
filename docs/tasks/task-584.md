# Task 584 — Tự gửi hãng E: cầu dao, đơn rơi, đối soát 07:00

Kế hoạch: `../../docs/superpowers/plans/2026-11-29-crm-tu-gui-hang-de-xuat.md` (bản 2 đã chốt; mục 5 "test luồng: hãng lỗi 3 lần → cầu dao", 6 "Khi có sự cố", 9 "Task E"; mở rộng M3, không có trong tệp PLAN). Nền: Task 580 (cài đặt, nút tắt), 581 (bộ chấm), 582 (việc nền). Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi:
  - `fulfillment.AutoDispatchSummary` (Task 582): thêm trường `Paused` (đơn chờ vì nút tắt theo hãng/kênh hay cầu dao), `Separated` (đơn lỗi lặp lại đã tách sang Cần duyệt), `Dropped` (đơn rơi). Chỉ thêm trường; chỗ dùng: `auto_dispatch_run_test.go` (đọc theo tên trường), `Execute` (JSON kết quả lệnh). Không gói nào khác dùng.
  - Thêm mới trong `fulfillment` (tệp `auto_dispatch_watch.go`): hằng lý do `AutoDispatchReasonAutoFailed`, `AutoDispatchReasonInDoubt`; cầu dao `BreakerThreshold`, `BreakerOpenFor`, `BreakerEventOpened`, `BreakerEventRecovered`, kiểu `BreakerState`, hàm thuần `BreakerAllows`, `BreakerOnFailure`, `BreakerOnSuccess`, `ReadAutoDispatchBreakers` (đọc cho màn/test); đơn rơi `NextBatchAfter` (thuần); cảnh báo `AutoDispatchAlert` (payload), `AutoDispatchAlertDropped`, `AutoDispatchAlertReviewRate`, `AutoDispatchAlertReconcile`, `AutoDispatchAlertKindName`, `AutoDispatchAlertKind`, `NewAutoDispatchAlertCommand`, `AutoDispatchAlertText` (thuần); đối soát `AutoDispatchReconcileScheduleName`, `AutoDispatchReconcile`, `NewAutoDispatchReconcileCommand`. Không xuất: `sentStep` (khóa đơn + dòng sent + ghi cầu dao, dùng chung cho `followOne` và `inDoubtOne`), `adRun.resend` (tách từ `followOne`, không đổi hành vi), `followSignal`, `gate`, `signal`, `fail`, `watch`, `dropped`.
  - Test của Task 582 (`auto_dispatch_run_test.go`): `quoteFake` thêm đếm số lần gọi; `autoEnv` thêm `reconcile`, `runRaw`; tách `drawBatchSettings`, `wiredModule`, `scheduledCommand`, `rejectsNoTenant`, `stagesSetIs` (so tập nhật ký: decided_at theo đồng hồ database có lúc lùi) để test mới dùng chung (jscpd); `TestAutoDispatchCarrierOutcomes` đổi kỳ vọng (mục "Test bị xóa hoặc tắt").
  - `wire.go` không đổi chữ ký; `area_autodispatch.go` thêm lệnh + lịch đối soát (cùng điều kiện nối với lịch tự gửi).
  - `cmd/crm/main.go` (`alertSchedules`): đăng ký thêm `fulfillment.NewAutoDispatchAlertCommand(alerter, logger)` cùng các lệnh cảnh báo khác.
  - Tài liệu: ADR-46 nhóm 8 thêm `auto_dispatch_failures`, `auto_dispatch_breakers` (sau `auto_dispatch_orders`, trước `carrier_accounts`); `docs/RUNBOOK.md` mục "Tự gửi hãng" (cảnh báo, việc phải làm, nút tắt).
- Gói phụ thuộc ngược (`go list`): `fulfillment` ← `cash`, `conversation`, `httpapi`, `httpapi/web`, `cmd/crm`, `adapters/carrier/*`, `testkit/shiptest`, `testkit/codtest`, `wiring/webcache` (như Task 582). Chỉ thêm ký hiệu, trường: không gói nào phải sửa ngoài `cmd/crm` (nối lệnh cảnh báo).
- Operation OpenAPI, oasdiff: không chạm. Nút tắt toàn shop / theo hãng / theo kênh đã có ở `updateAutoDispatchSettings` (Task 580: `enabled`, `carriers`, `channels`, kèm nhật ký đổi); task này chỉ đổi ý nghĩa ở việc nền (tắt theo hãng/kênh → đơn đứng chờ, không LOẠI).
- Chỗ dùng trên màn hình: không (cảnh báo qua Telegram; màn Tự gửi hãng của Task 580 không đổi).
- Câu sqlc, bảng, pha migration: migration mới `0550_fulfillment_auto_dispatch_watch.sql` pha mở rộng (CREATE TABLE, RLS, GRANT): `fulfillment.auto_dispatch_breakers` (cầu dao theo hãng, một dòng mỗi hãng), `fulfillment.auto_dispatch_failures` (đếm lỗi lạ theo đơn). Số: 0548 là số lớn nhất của task-582/584/585, 0549 đã giữ ở task-583 → 0550 (kiểm lại mọi nhánh task-* trước khi commit). Câu sqlc mới trong `queries/fulfillment/auto_dispatch_watch.sql` (cầu dao, đếm lỗi, đơn rơi, tỷ lệ cần duyệt, đối soát, đơn in_doubt); câu cũ `AutoDispatchSentRows` thêm cột `carrier_key` (của vận đơn) và `channel` (của đơn, nối `ord.orders_v`); chỉ thêm cột, chỗ dùng `adRun.follow`, `followOne`. Mã sinh: `internal/modules/fulfillment/internal/store/*`, mọi `internal/**/store/models.go`.
- Lịch, lệnh mới: lịch theo tenant `fulfillment.auto_dispatch_reconcile` (3.600 s; từ 07:00 giờ Việt Nam ghi một lệnh cảnh báo đối soát mỗi ngày); lệnh `fulfillment.auto_dispatch_alert` (gửi Telegram qua Alerter của worker, như `fulfillment.stuck_alert`).
- Test sẽ chạy: `-run` các test mới ở `fulfillment` (`TestBreaker*`, `TestNextBatchAfter*`, `TestAutoDispatchAlertText`, `TestAutoDispatchBreaker*`, `TestAutoDispatchPause*`, `TestAutoDispatchSeparate*`, `TestAutoDispatchDropped*`, `TestAutoDispatchReviewRate*`, `TestAutoDispatchReconcile*`, `TestAutoDispatchAlertCommand`) và test Task 582 bị chạm (`TestAutoDispatch*`); `cmd/crm` build. ci-task chạy cả gói `fulfillment` và gói phụ thuộc, `tests/arch`.

## Tái dùng

- Đã kiểm `docs/danh-muc-dung-chung.md` (observability: `Alerter`, chống lặp theo `platform.alert_events`, luật "gửi cảnh báo từ lệnh, không trong RetryTx") và tìm theo việc: mẫu cảnh báo của fulfillment (`Notifier`, `notifyNormal`, `NewStuckAlertCommand` + lịch theo tenant `fulfillment.stuck` ghi lệnh cảnh báo có `DedupeKey` theo ngày; `enqueueAuthAlert`), `schedules.Schedule` PerTenant, `commands.CommandKind`, `BatchBound`/`vietnamZone` (Task 582), `lockOrder`/`lockState`/`r.log`/`r.upsert` (Task 582), `QuoteErr*` (phân loại lỗi báo phí có sẵn), `tenancy.WithTenant`, `testkit` + `autoEnv` của Task 582, hãng giả `fake` (ModeFailBeforeCreate, ModeTimeoutAfterCreate).
- Dùng lại: toàn bộ các mảnh trên; `notifyNormal` cho lệnh cảnh báo mới; khung `autoEnv` cho test.
- Viết mới: cầu dao (không có sẵn ở CRM: `platform` không có circuit breaker; `observability` chỉ cảnh báo, không chặn), vì trạng thái phải sống qua các lượt và tiến trình nên lưu ở bảng; đếm lỗi lạ theo đơn (Task 582 chỉ đếm `Failed` theo lượt); `NextBatchAfter` (BatchBound chỉ trả lô hiện tại, đơn rơi cần lô đầu tiên sau lúc vào hàng); câu đối soát (khác `lists` đơn kẹt: đơn kẹt theo vận đơn mọi nguồn, đối soát theo đơn tự gửi trong ngày).

## Soát thiết kế

- 5.1–5.3: bảng mới trong schema `fulfillment` (module sở hữu tự gửi); đơn đọc qua `ord.orders_v` và `order.LockSnapshot`; không ghi bảng module khác.
- 5.4–5.6: cảnh báo Telegram gửi từ lệnh riêng (`fulfillment.auto_dispatch_alert`, ghi trong transaction như outbox, Alerter chống lặp theo key); không gọi mạng trong transaction. Cầu dao không gọi hãng: chỉ chặn việc nền gọi báo phí, Ship, Resend khi hãng đang lỗi; thử lại 1 đơn khi hết 10 phút.
- 5.7: bảng mới có `tenant_id`, RLS + FORCE (`platform.enable_tenant_rls`), mọi câu trong `tenancy.WithTenant`, role `crm_app`, SQL tĩnh qua sqlc.
- 5.8, 5.9: không API mới (nút tắt dùng PUT cài đặt có sẵn: quyền, khóa chống trùng, version, nhật ký). 5.10, 5.11: không Valkey, không thư viện mới. 5.12: mẫu module, test PostgreSQL thật, rapid cho hàm thuần (cầu dao, lô kế tiếp).
- 6.1 (đồng thời): trạng thái cầu dao đổi dưới khóa dòng (`FOR UPDATE` sau `INSERT … ON CONFLICT DO NOTHING`), tính trạng thái mới bằng hàm thuần; nhận lượt thử (half-open) bằng UPDATE có điều kiện (`probe_at` rỗng hay quá hạn) nên hai lượt cùng lúc chỉ một lượt được thử. Đếm lỗi theo đơn: `INSERT … ON CONFLICT DO UPDATE failures = failures + 1 RETURNING` dưới khóa đơn và dòng trạng thái; tách khi ≥ 3 kiểm trạng thái hiện tại dưới khóa.
- 6.1 (đếm đúng một lần): mỗi tín hiệu hãng (gửi lại, chưa nhận lần hai, không rõ đã tạo, đã nhận) đếm cùng transaction với lần đổi trạng thái của đơn (state/resent/reason `in_doubt`), nên lượt sau không đếm lại.
- 6.2: thân `WithTenant` gán lại biến kết quả; lệnh cảnh báo ghi trong tx (outbox), gửi ở lệnh riêng.
- 6.3 (khóa): `ord.orders` → `auto_dispatch_orders` → `auto_dispatch_failures` → `auto_dispatch_breakers` → (Resend) `carrier_accounts` → `shipments`. Bước theo dõi ghi cầu dao TRƯỚC khi gọi Resend. Ở bước chấm và nhận lượt thử, cầu dao ghi trong transaction riêng chỉ có một bảng. ADR-46 cập nhật.
- 6.4, 6.6: lệnh của lịch có hạn một kỳ, chạy lại an toàn (mọi bước tính từ database). Lệnh cảnh báo có `DedupeKey` theo lần mở cầu dao / giờ / 2 giờ / ngày, Notify lỗi → not_sent tự gửi lại; Alerter chống lặp theo key.
- 6.5 (mốc giờ): `opened_at`, `open_until` ghi khi lỗi thứ 3 xảy ra; đóng khi một tín hiệu thành công về. Đơn rơi tính từ lô đầu tiên sau lúc vào hàng (không từ lúc vào hàng: đơn vào hàng 19:50 chờ lô 08:00 sáng mai không phải rơi).
- 6.7 (thiếu dữ liệu): giữ QĐ-TG-5: báo phí lỗi tạm vẫn CHẶN "Không đủ dữ liệu" (582); cầu dao chỉ làm số đơn bị chặn vì hãng lỗi dừng ở 3 rồi các đơn khác đứng chờ.
- 6.8 (chạy bóng): cầu dao, đơn rơi, tỷ lệ cần duyệt chạy cả khi bóng (đo được trong tuần thử); đối soát chỉ đếm đơn gửi thật.
- 6.9 (tắt): tắt toàn shop → không làm gì (582); tắt theo hãng/kênh (khóa có trong cài đặt mà false) → đơn đứng chờ, không LOẠI, bật lại đi tiếp; hãng/kênh không có trong cài đặt → LOẠI như cũ. Đơn đứng chờ không bị tính là rơi. Bước theo dõi cũng không gửi lại vận đơn của hãng/kênh đang tắt.
- 6.10: không tiền. 6.11: rapid cho cầu dao (không bao giờ mở khi < 3 lỗi liên tiếp; thành công luôn đóng; khi mở thì chặn tới hết hạn; mỗi lần nửa mở chỉ một lượt thử) và `NextBatchAfter` (> t, là một mốc của BatchBound).
- 6.12: văn bản cảnh báo chỉ có số đếm, tên hãng, mã lỗi (không mã đơn, SĐT, địa chỉ); bảng mới không có dữ liệu cá nhân.
- 6.13: không áp dụng (không API mới).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Cầu dao thuần: 3 lỗi liên tiếp mới mở 10 phút; thành công giữa chừng về 0; mở thì chặn; hết hạn → nửa mở cho thử; đã có lượt thử thì chờ (quá 10 phút thì thử lại); thử lỗi → mở lại, giữ lúc mở đầu, không báo lại; thành công → đóng, báo "hoạt động lại" | `TestBreakerOpens`, `TestBreakerProbeAndRecover` | `go test -race -count=1 -run '^(TestBatchBound|TestBatchBoundProperty|TestAutoDispatch.*|TestBreaker.*|TestNextBatchAfter.*|TestLoadDispatchFacts.*|TestEvaluateDispatch.*|TestDispatchRulesProperty)$' ./internal/modules/fulfillment/` | `ok … fulfillment 4.099s` (sau gộp main) |
| Quy luật cầu dao trên chuỗi ngẫu nhiên (rapid): không chặn khi < 3 lỗi, báo mở đúng lỗi thứ 3, báo đóng chỉ sau khi đã mở, một lượt thử mỗi lần nửa mở | `TestBreakerProperty` | như trên | ok |
| Lô kế tiếp sau lúc vào hàng (7 ca: giữa kỳ, đúng mốc, trước giờ làm, sau lô cuối, bỏ Chủ nhật, giờ chốt lệch kỳ, sau giờ chốt) + quy luật so với dò từng phút của BatchBound (rapid) | `TestNextBatchAfter`, `TestNextBatchAfterProperty` | như trên | ok |
| Văn bản cảnh báo 5 loại tiếng Việt, chỉ số đếm/tên hãng/mã lỗi; số 0, loại lạ → rỗng | `TestAutoDispatchAlertText` | như trên | ok |
| Lệnh cảnh báo: gửi theo key; rỗng → done không gửi; payload hỏng/thiếu key/thiếu tenant → rejected; thiếu Alerter → rejected; Telegram lỗi → not_sent | `TestAutoDispatchAlertCommand` | như trên | ok |
| Cầu dao ở bước chấm: báo phí quá hạn → 2 đơn Cần duyệt (thiếu dữ liệu), lỗi 3 mở → 2 đơn đứng chờ, không gọi hãng; 1 cảnh báo mở; nửa mở thử lỗi → mở lại tới 10:26, không thêm Cần duyệt, không báo lại; thử được → đóng, 2 đơn vào hàng, cảnh báo "hoạt động lại"; câu SQL xem cầu dao của RUNBOOK chạy bằng crm_app | `TestAutoDispatchBreakerQuote` | như trên | ok |
| Cầu dao ở bước gửi: 3 vận đơn hãng chắc chưa nhận → gửi lại + mở; gửi lại vẫn lỗi khi nửa mở → mở tiếp (6 lỗi, tới 11:08), 3 đơn Cần duyệt `carrier_not_sent`; lô 11:00 khi mở → 2 đơn ở lại lô; nửa mở → đúng 1 đơn gửi thử, đơn kia chờ; hãng nhận → đóng, đơn còn lại gửi | `TestAutoDispatchBreakerShip` | như trên | ok |
| Không rõ đã tạo: đếm vào cầu dao một lần (reason in_doubt, vẫn sent, lượt sau không đếm lại), nhật ký `send:in_doubt`, không gửi lại | `TestAutoDispatchBreakerInDoubt`; `TestAutoDispatchCarrierOutcomes` (582, sửa kỳ vọng) | như trên | ok |
| Nút tắt ở bước theo dõi: vận đơn hãng chắc chưa nhận không được gửi lại khi tắt kênh hay tắt hãng (không lệnh tạo mới); bật lại → gửi lại | `TestAutoDispatchPauseResend` | `go test -race -count=1 -run '^(TestAutoDispatchPauseResend\|TestAutoDispatchPause\|TestAutoDispatchBreakerShip\|TestAutoDispatchCarrierOutcomes\|TestAutoDispatchFlow)$' ./internal/modules/fulfillment/` | ok (sau review lượt 2) |
| Nút tắt theo hãng/kênh: tắt hãng → đơn chờ chấm, không gọi hãng; tắt kênh / hãng khi đơn trong lô → ở lại lô; bật lại → gửi; hãng không có trong cài đặt → LOẠI như cũ | `TestAutoDispatchPause` | như trên | ok |
| Đơn lỗi lạ (dữ liệu hỏng) ở bước chấm và trong lô: đơn khác vẫn đi; lỗi thứ 3 → tách Cần duyệt `auto_failed` (giữ mốc vào hàng), nhật ký `evaluate:review` / `recheck:review`; lượt sau không đếm lỗi nữa; cảnh báo đơn rơi nêu đơn đã tách | `TestAutoDispatchSeparate` | như trên | ok |
| Đơn rơi: chờ lô quá 60 phút từ lô lẽ ra nhận (18:00 → rơi lúc 20:30; 19:50 chờ sáng mai → không), đã gửi quá 60 phút chưa có mã; 1 cảnh báo mỗi giờ; tắt hãng → không tính đơn chờ lô | `TestAutoDispatchDropped` | như trên | ok |
| Tỷ lệ Cần duyệt: 3/3 (dưới 10 lần) không báo; 3/10, 4/11 không; 5/12 (42%) báo; cùng khung 2 giờ không báo lại | `TestAutoDispatchReviewRate` | như trên | ok |
| Đối soát 07:00: chưa gửi đơn nào → không báo; trước 07:00 → không; 07:05 → khớp 1, chưa có mã 1, vận đơn hủy 1, đơn hủy (không còn mang vận đơn) 1, hãng chưa cập nhật 1 (tổng 5); 08:05 không báo lại | `TestAutoDispatchReconcile` | như trên | ok |
| Nối: lịch đối soát theo tenant 3.600 s + lệnh; lệnh không tenant → rejected; lệnh cảnh báo nối ở `cmd/crm` | `TestAutoDispatchReconcileWiring`; build `cmd/crm` | như trên; `go build ./... && go vet ./internal/modules/fulfillment/ ./cmd/crm/` | ok; build/vet sạch |
| Test của Task 582 không vỡ (luồng, bóng, Cần duyệt, stale, hai lô song song, hãng từ chối, H1, nối, Ship từ chối) | `TestAutoDispatch*` (582) | như trên | ok |
| Không chập chờn | các test luồng mới | `go test -race -count=2 -run '^(TestAutoDispatchBreaker.*\|TestAutoDispatchPause\|TestAutoDispatchSeparate\|TestAutoDispatchDropped\|TestAutoDispatchReviewRate\|TestAutoDispatchReconcile.*\|TestAutoDispatchCarrierOutcomes)$' ./internal/modules/fulfillment/` | `ok … 4.564s` |
| Gộp main: mã sinh, build | — | `make gen` (console/src/api xung đột → lấy bản main rồi sinh lại); `go build ./...` | gen rc=0, `console/src/api` và `openapi/` khớp main, build sạch |
| Số migration | — | `git ls-tree` mọi nhánh `task-*` và `main`, tìm `055x` | chỉ task-584 có 0550 |
| Sửa cổng tĩnh lượt trước (gci ở `auto_dispatch_watch_test.go`; gocognit 21 ở `factsForEvaluate` → tách `quoteFacts`; jscpd → tách `autoEnv.stages`) | `TestAutoDispatch*`, `TestBreaker*`, `TestNextBatchAfter*` | `go test -race -count=1 -run '^(TestAutoDispatch.*\|TestBreaker.*\|TestNextBatchAfter.*)$' ./internal/modules/fulfillment/`; `jscpd --config .jscpd.json --similarity internal/modules/fulfillment` | `ok … fulfillment 5.624s`; 0 đoạn trùng có `auto_dispatch` |
| Cổng kiểm của task | cả bộ | `scripts/agent/ci-task.sh` (từ xa, github, run 46283960209) | `static: success`, 6 phần test `success`; `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh cdc3f295…)` |

## E2E viết sẵn, chưa chạy

(không có — e2e Go của tự gửi là Task 586; đủ ca nằm ở test gói `fulfillment`)

## Test bị xóa hoặc tắt

(không có). Sửa kỳ vọng một test của Task 582: `TestAutoDispatchCarrierOutcomes` — đơn có vận đơn "không rõ đã tạo" giờ mang reason `in_doubt` và thêm dòng nhật ký `send:in_doubt` (hành vi mới của task này: đếm vào cầu dao đúng một lần); đồng thời câu so nhật ký của đơn đó đổi từ `stagesAre` (có thứ tự) sang `stagesSetIs` (so tập, bỏ thứ tự) — nới vì `decided_at` theo đồng hồ database của máy test chung có lúc lùi vài trăm ms (`testkit.DrainDue`), hai lượt ghi sát nhau có thể đảo thứ tự (đã gặp 1/6 lần chạy); các kiểm khác giữ nguyên (vẫn sent, không gửi lại, 1 vận đơn).

## Khác kế hoạch

- "Nút tắt" không thêm API: đã có từ Task 580 (`enabled`, `carriers`, `channels` trong PUT cài đặt, nhật ký đổi). Task này đổi ý nghĩa ở việc nền cho đúng đề xuất mục 6 ("đơn vẫn xếp hàng, bật lại thì đi tiếp"): trước đây tắt hãng làm đơn bị LOẠI (đi tay vĩnh viễn, QĐ-582-5).
- Nhãn in theo lô: không làm ở đây (cần màn chọn lô ở kho — Task 583/585); mốc `batch_at` đã có trên đơn và nhật ký.
- "Trạng thái hãng" trong đối soát lấy từ trạng thái đã đồng bộ (lịch `fulfillment.poll`, webhook), không gọi hãng lúc 07:00: nhóm "hãng chưa cập nhật 12 giờ" bắt vận đơn mà đồng bộ không chạy.

## Quyết định thay chủ shop

- **QĐ-584-1 Cầu dao lưu ở bảng** `fulfillment.auto_dispatch_breakers` (một dòng mỗi hãng): lượt chạy là việc riêng mỗi phút, có thể ở tiến trình khác, nên trạng thái phải ở database. Phương án khác: trong bộ nhớ tiến trình (mất khi khởi động lại, hai worker lệch nhau).
- **QĐ-584-2 Tín hiệu lỗi của hãng**: báo phí `timeout` (quá hạn, mạng, 5xx), `rate_limited` (429), `auth` (khóa sai); vận đơn hãng chắc chưa nhận (`not_sent`, cả lần gửi lại); vận đơn "không rõ đã tạo" (`unknown`, đếm một lần). Thành công: báo phí có phí hay hãng từ chối tuyến (hãng đã trả lời); vận đơn hãng đã nhận hay từ chối tạo. Không tính: địa chỉ chưa khớp danh mục (không gọi hãng), vận đơn bị hủy trước khi hãng nhận. Phương án khác: chỉ đếm lỗi tạo vận đơn (bỏ sót lúc hãng sập mà đơn còn ở bước báo phí).
- **QĐ-584-3 Báo phí lỗi khi cầu dao còn đóng vẫn CHẶN "Không đủ dữ liệu"** (giữ QĐ-TG-5); lỗi làm cầu dao mở (lỗi thứ 3, lượt thử lỗi) thì đơn đứng chờ, không vào Cần duyệt. Nhờ vậy một đợt hãng sập chỉ đẩy tối đa 2 đơn vào Cần duyệt. Phương án khác: mọi đơn gặp lỗi báo phí đều chờ (một đơn lỗi riêng sẽ quay vòng mãi).
- **QĐ-584-4 Nửa mở thử đúng một đơn** (nhận lượt bằng UPDATE có điều kiện); lượt thử không có kết quả sau 10 phút thì cho lượt khác thử. Bước gửi lại của bước theo dõi cũng qua cầu dao (không gửi lại khi hãng đang lỗi); chạy bóng không qua cầu dao ở bước lô (không gọi hãng). Lượt thử đã nhận mà không ra tín hiệu (đơn đổi trong lúc ghi, Ship từ chối nghiệp vụ, địa chỉ chưa khớp danh mục) thì `probe_at` giữ tới 10 phút rồi lượt khác thử: cầu dao mở thêm tối đa 10 phút, tự lành. Lỗi làm cầu dao mở ở bước theo dõi vẫn gửi lại đơn đó (đã qua cầu dao trước khi ghi lỗi).
- **QĐ-584-5 Cảnh báo cầu dao**: một tin khi mở (từ đóng) và một tin khi đóng lại; mở lại sau lượt thử lỗi không báo thêm (tránh tin mỗi 10 phút).
- **QĐ-584-6 Tắt theo hãng/kênh = tạm dừng** khi khóa có trong cài đặt mà false (đơn đứng chờ, không gọi hãng); khóa không có trong cài đặt → LOẠI như cũ. Tắt toàn shop giữ như 582.
- **QĐ-584-7 Tách đơn lỗi lạ sau 3 lần** (bảng `auto_dispatch_failures`, đếm dưới khóa đơn): đơn sang Cần duyệt `auto_failed`, giữ mốc và vận đơn đã có. Lỗi nghiệp vụ không tính (đã có đường riêng: ship_refused, review). Lượt hết hạn (ctx hủy) không đếm.
- **QĐ-584-8 Đơn rơi** tính từ lô đầu tiên lẽ ra đã nhận đơn (`NextBatchAfter`) cộng 60 phút, không từ lúc vào hàng (đơn vào hàng 19:50 chờ lô 08:00 sáng mai là bình thường); khi có hãng/kênh đang tắt tạm thì không tính đơn chờ lô (cố ý chờ). Một cảnh báo mỗi giờ (giờ Việt Nam).
- **QĐ-584-9 Tỷ lệ Cần duyệt**: tính trên số lần chấm (gồm cả đơn tách vì lỗi lạ ở bước chấm — đơn đó thật sự vào Cần duyệt) (bước evaluate, kết quả dispatch/review; LOẠI không tính) trong 2 giờ theo đồng hồ database, cần tối thiểu 10 lần chấm để tránh báo nhầm lúc ít đơn; > 40% thì báo, mỗi khung 2 giờ một tin. Chạy cả khi chạy bóng (đo được trong tuần thử).
- **QĐ-584-10 Đối soát 07:00** là lịch riêng mỗi giờ, từ 07:00 ghi một tin mỗi ngày (DedupeKey theo ngày); cửa sổ [07:00 hôm qua, 07:00 hôm nay) theo `sent_at`; chỉ đơn gửi thật (chạy bóng do Task 585 báo); không có đơn gửi thì không báo; chạy cả khi tự gửi tắt. "Hãng chưa cập nhật": vận đơn có mã, chưa kết thúc, lần cập nhật cuối (sự kiện hãng, lần tra, hay lúc gửi) cũ hơn 12 giờ trước mốc 07:00.
- **QĐ-584-12 Ghi "thành công" vào cầu dao chỉ khi bản đọc đầu lượt có lỗi** (bớt một transaction mỗi đơn lúc bình thường). Hai lượt chạy chồng nhau (lịch có chống trùng theo kỳ, hiếm) có thể bỏ sót một lần về 0. Phương án khác: luôn khóa dòng cầu dao mỗi lần báo phí, theo dõi.
- **QĐ-584-11 Mọi cảnh báo mức `normal`** qua Alerter chung (cùng mức các cảnh báo M3); chủ shop đổi người nhận ở cấu hình Telegram.

## Việc phát hiện thêm

- Màn "Tự gửi hãng" (Task 580) chưa hiện trạng thái cầu dao: có `ReadAutoDispatchBreakers` sẵn để Task 583/585 thêm API/màn đọc.
- Khi thêm hãng/kênh thứ hai: câu chọn đơn chờ lô (`AutoDispatchDue`) và ứng viên chấm lấy 30/20 đơn cũ nhất, đơn của hãng đang tạm dừng có thể chiếm chỗ của hãng khác — cần lọc theo hãng trong câu SQL (hiện chỉ Viettel Post, kênh Website nên chưa xảy ra).

## Reviewer

Kết luận: ĐẠT (lượt 4, bản đã gộp main).

- Lượt 4 (sau khi sửa cổng tĩnh: tách `quoteFacts`, `autoEnv.stages`, gofmt; ci-task XANH run 46283960209): ĐẠT, không có phát hiện phải sửa. `quoteFacts` giữ nguyên hành vi mọi nhánh; `console/`, `openapi/`, mã sinh httpapi không chênh với main; `store/models.go` khớp migration. Ghi chú: main chưa có Task 582 (0548, `auto_dispatch_run.go`) — gộp task-584 sẽ mang cả 582; `stagesSetIs` sắp lại slice `want` của bên gọi (vô hại). Tệp đã đọc lượt 4: tệp task, `auto_dispatch_watch.go`, `auto_dispatch_watch_test.go` (hết), diff `auto_dispatch_run.go`, `auto_dispatch_run_test.go`, `auto_dispatch_watch_pure_test.go`, `area_autodispatch.go`, `wire.go`, `store/auto_dispatch_run.sql.go`, `models.go`, `order/dispatch_signals.go`, `queries/fulfillment/auto_dispatch_watch.sql`, `auto_dispatch_run.sql`, migration 0550, `cmd/crm/main.go`, ADR-46. Task không sửa tệp màn hình console.

- Lượt 1: CẦN SỬA — `return r.sum, r.watch(ctx)` phụ thuộc thứ tự tính → tách `err := r.watch(ctx)`.
- Lượt 2: CẦN SỬA — bước theo dõi chưa kiểm tắt theo kênh trước khi gửi lại (thêm cột `channel`, `TestAutoDispatchPauseResend`); RUNBOOK chỉ tới log không có (sửa); mục "Test bị xóa hoặc tắt" thiếu chỗ nới `stagesSetIs` (ghi thêm).
- Lượt 3: ĐẠT, không còn phát hiện. Ghi chú không bắt buộc: `fail` bỏ qua lỗi của transaction tách đơn (lượt sau đếm lại).
- Tệp reviewer đã đọc: `auto_dispatch_watch.go`, `auto_dispatch_run.go`, `auto_dispatch_watch_test.go`, `auto_dispatch_watch_pure_test.go`, `auto_dispatch_run_test.go`, `area_autodispatch.go`, `store/auto_dispatch_run.sql.go`, `cmd/crm/main.go`, `queries/fulfillment/auto_dispatch_watch.sql`, `auto_dispatch_run.sql`, migration 0550, ADR-46, RUNBOOK, tệp task, kế hoạch mục 5, 6, 9.
