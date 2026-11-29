# Task 582 — Tự gửi hãng C: việc nền giữ đơn, lô, gửi

Kế hoạch: `../../docs/superpowers/plans/2026-11-29-crm-tu-gui-hang-de-xuat.md` (bản 2 đã chốt; mục 1, 3 "Kiểm lại", 4, 5 "test luồng", 6 (dòng in_doubt, hãng từ chối), 7, 9 "Task C"; mở rộng M3, không có trong tệp PLAN). Nền: Task 580 (cài đặt), Task 581 (bộ chấm). Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi:
  - `fulfillment.DispatchFacts` (Task 581): thêm trường `AccountID`, `Service` (tài khoản và dịch vụ sẽ gửi, `loadAccountFacts` điền). Chỉ thêm trường; chỗ dựng kiểu bằng tên trường (test 581) không phải sửa.
  - Thêm mới `fulfillment` (`auto_dispatch_run.go`, `auto_dispatch_batch.go`): `AutoDispatchScheduleName`, `AutoDispatchKind`, `NewAutoDispatchCommand`, `AutoDispatchCommand` (commands.Handler, phương thức `Run`), `AutoDispatchSummary`, trạng thái `AutoDispatchExcluded/Review/Queued/ShadowSent/Sent/Done`, mã lý do `AutoDispatchReason*`, `BatchBound` (thuần: mốc lô theo khung giờ, giờ chốt), `AutoDispatchRecord`, `AutoDispatchDecisionRow`, `ReadAutoDispatch`, `ListAutoDispatchDecisions` (đọc cho Task 583, 585 và test).
  - Thêm mới `order` (`dispatch_signals.go`): `ReadStockHeld` (chỉ đọc: mọi dòng đơn còn giữ hàng `held`, qua `inventory.ReservationStatesByItems`).
  - `wire.go`: `CommandHandlers`, `Schedules` gom thêm vùng `autoDispatch` (tệp mới `area_autodispatch.go`: chỉ nối khi có database và hãng có adapter; không đổi chữ ký).
  - Tài liệu: `docs/adr/0046-thu-tu-khoa.md` nhóm 8 thêm `auto_dispatch_orders`. Mã sinh: `internal/modules/fulfillment/internal/store/auto_dispatch_run.sql.go` mới, mọi `internal/**/store/models.go` (sqlc gom model của mọi bảng).
- Gói phụ thuộc ngược (`go list`): `fulfillment` ← `cash`, `conversation`, `httpapi`, `httpapi/web`, `cmd/crm`, `adapters/carrier/*`, `testkit/shiptest`, `testkit/codtest`, `wiring/webcache`; `order` ← `fulfillment`, `cash`, `conversation`, `httpapi`, `internal/queries/*`, `cmd/crm`. Chỉ thêm ký hiệu/trường: không gói nào phải sửa.
- Operation OpenAPI: không chạm (danh sách "Cần duyệt" là Task 583, báo cáo bóng Task 585).
- Chỗ dùng trên màn hình: không.
- Câu sqlc, bảng, pha migration: migration `0548_fulfillment_auto_dispatch_run.sql` pha mở rộng: bảng `fulfillment.auto_dispatch_orders` (trạng thái tự gửi của từng đơn, một dòng mỗi đơn) và `fulfillment.auto_dispatch_decisions` (nhật ký quyết định, chỉ ghi thêm: GRANT SELECT, INSERT), RLS theo tenant. 0547 (Task 581) là số lớn nhất trên main và mọi nhánh task-* → 0548. Câu sqlc mới `queries/fulfillment/auto_dispatch_run.sql`. ADR-46 nhóm 8 thêm `auto_dispatch_orders` (sau `ord.orders` nhóm 7, trước `carrier_accounts`).
- Lịch, lệnh mới: lịch theo tenant `fulfillment.auto_dispatch` (60 s) chạy lệnh cùng tên; gọi `Service.Ship` có sẵn (ghi lệnh `fulfillment.create_shipment` như nhân viên bấm Gửi) và `Service.Resend` có sẵn; không có đường gửi hãng mới.
- Test sẽ chạy: `-run` các test mới ở `fulfillment` (`TestBatchBound`, `TestBatchBoundProperty`, `TestAutoDispatch*`; `order.ReadStockHeld` được kiểm trong `TestAutoDispatchStockShort` trên dữ liệu thật) và test Task 581 bị chạm (`TestLoadDispatchFacts*`); ci-task chạy cả gói `fulfillment`, `order` (vùng rủi ro cao) và gói phụ thuộc, `tests/arch`.

## Tái dùng

- Đã kiểm `docs/danh-muc-dung-chung.md` và tìm theo tên/việc: `schedules.Schedule` + lệnh `commands` của lịch (mẫu `pollCommand`, `track_poll.go`: lệnh của lịch ghi việc trong transaction của chính nó, `Lookup` not_sent vì chạy lại an toàn), `Service.Ship` (đường gửi hãng có sẵn: khóa đơn, tài khoản, vận đơn creating, lệnh tạo), `Service.Resend` (gửi lại khi chắc chưa tạo), `order.Writer.Confirm` (xác nhận đơn web `new`), `order.LockSnapshot`, `LoadDispatchFacts`/`EvaluateDispatch`/`RecheckDispatch`/`DispatchQuoteFrom` (Task 581), `LoadAutoDispatch` (Task 580), `Service.ResolveAccount` + `LocationMap` + `QuoteNow` + `QuoteParcel` (báo phí ngoài transaction như `QuoteForWeb`), `inventory.ReservationStatesByItems` (qua order), `tenancy.WithTenant` (RetryTx), `testkit.OpenStaff`, `shiptest`, hãng giả `fake`.
- Viết mới: vòng chạy tự gửi (chưa có), hàm thuần `BatchBound` (khung giờ, giờ chốt theo giờ Việt Nam; `vietnamZone` của order/httpapi là hàm không xuất của gói khác), hai bảng trạng thái + nhật ký (Task 581 chỉ trả quyết định, không lưu).

## Soát thiết kế

- 5.1–5.3 (module, ranh giới): mã ở `fulfillment` (sở hữu tự gửi, vận đơn); đọc/ghi đơn chỉ qua public API của `order` (`Get`, `LockSnapshot`, `Writer.Confirm`, `ReadStockHeld` mới); câu chọn đơn ứng viên đọc `ord.orders_v` (fulfillment được gọi order). Không nhập `customer`, `inventory`.
- 5.4–5.6 (gọi ngoài): báo phí gọi hãng NGOÀI transaction (đọc tài khoản trong tx ngắn, đóng tx, `QuoteNow` hạn 5 s); tạo vận đơn không gọi hãng trực tiếp: `Service.Ship` ghi lệnh `fulfillment.create_shipment` trong transaction (outbox), lệnh có sẵn gọi hãng, `in_doubt` → tra theo mã CRM, không tự gửi lại (Q-5). Chỉ khi vận đơn đã `not_sent` (chắc chắn chưa tạo) việc nền gọi `Resend` một lần (đề xuất mục 1 "chắc chắn chưa có thì gửi lại 1 lần").
- 5.7 (database): mọi câu trong `tenancy.WithTenant` (RLS), role `crm_app`; SQL tĩnh qua sqlc; bảng mới có `tenant_id`, RLS, FORCE.
- 5.8 HTTP: không áp dụng (không API). 5.9 đường ghi: không có đường ghi HTTP mới; việc nền ghi bằng tác nhân `system`.
- 5.10, 5.11: không Valkey, không thư viện mới. 5.12: theo mẫu module (sqlc, test PostgreSQL thật, rapid cho hàm thuần).
- 6.1 (đúng một lần): mỗi bước ghi một transaction: khóa đơn (`order.LockSnapshot`, nhóm 7) → khóa dòng `auto_dispatch_orders` (FOR UPDATE) → kiểm trạng thái và `version` đơn dưới khóa → ghi. Hai lô chạy cùng lúc trên một đơn: lô sau thấy trạng thái đã `sent` → bỏ; `Ship` còn chặn thêm bằng `ErrShipmentExists`. Test hai lần chạy song song → đúng một vận đơn.
- 6.2 (RetryTx chạy lại): thân `WithTenant` gán lại mọi biến kết quả; không gửi gì ra ngoài trong thân (lệnh tạo nằm trong outbox của chính tx).
- 6.3 (thứ tự khóa ADR-46): `ord.orders` (7) → `fulfillment.auto_dispatch_orders` → `carrier_accounts` (FOR SHARE, trong Ship) → `shipments` (8). Đường duy nhất khóa bảng mới là việc nền này.
- 6.4 (hàng đợi): lệnh của lịch có `DedupeKey` theo kỳ (schedules), hết hạn sau một kỳ chờ; lệnh `in_doubt` → `Lookup` not_sent (mọi bước idempotent nhờ trạng thái trong database) → chạy lại.
- 6.5 (mốc thời gian): `sent_at` ghi khi Ship đã ghi lệnh trong cùng tx; `done` chỉ khi vận đơn có mã hãng/đã qua creating.
- 6.6 (giữ đơn): giữ tính từ `created_at` của đơn; chỉ chấm khi đã qua `HoldMinutesFor`. Đơn hủy, đổi trạng thái trong lúc giữ → không còn là ứng viên. Version đơn đổi giữa lúc chấm và lúc ghi → không ghi, chấm lại lượt sau; đổi giữa lúc vào lô và lúc gửi → `stale`, xóa khỏi lô, chấm lại.
- 6.7 (thiếu dữ liệu): báo phí lỗi tạm, không có adapter, đọc hàng giữ lỗi → dữ kiện nil → bộ chấm CHẶN "Không đủ dữ liệu" (QĐ-TG-5).
- 6.8 (chạy thử bóng): `Shadow` → cùng đường tới bước gửi, thay bằng trạng thái `shadow_sent`; không xác nhận, không Ship.
- 6.9 (tắt): `Enabled = false` → lệnh không làm gì; đơn vẫn chờ, bật lại thì đi tiếp (ứng viên lùi tối đa 7 ngày).
- 6.10 tiền: không tính tiền mới (bộ chấm 581). 6.11 test quy luật: rapid cho `BatchBound` (mốc ≤ now, trong khung giờ, đúng bội số chu kỳ, không vượt giờ chốt).
- 6.12 dữ liệu cá nhân: nhật ký quyết định chỉ lưu kết quả luật của 581 (mã, số đếm, số tiền — không SĐT, địa chỉ, ghi chú); không log dữ liệu đơn; kết quả lệnh chỉ là số đếm.
- 6.13: không áp dụng (không API).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Lô theo khung giờ 08:00–20:00, chu kỳ 30 phút, Chủ nhật, giờ chốt (không vượt giờ chốt, sáng hôm sau) | `TestBatchBound` (12 ca) | `go test -race -count=1 -run '^(TestBatchBound\|TestBatchBoundProperty\|TestAutoDispatch.*\|TestLoadDispatchFacts\|TestLoadDispatchFactsWebChoice\|TestAutoDispatchSaveLoadLog)$' ./internal/modules/fulfillment/` | `ok … fulfillment 3.396s` (sau gộp main) |
| Quy luật mốc lô: ≤ now, cùng ngày, trong khung, bội số chu kỳ hay đúng giờ chốt, đơn vào hàng trước kỳ hiện tại tới hạn | `TestBatchBoundProperty` (rapid 200 lượt) | như trên | ok |
| Giữ đơn 45 phút (đơn 20 phút chưa chấm); chấm sạch → queued; lô của kỳ chỉ lấy đơn vào hàng trước mốc; lô sau: kiểm lại, xác nhận đơn web `new`, `Service.Ship` → sent, vận đơn gắn đơn; lệnh tạo có sẵn gửi hãng → done; nhật ký 4 bước; tắt → không làm gì, đơn vẫn chờ | `TestAutoDispatchFlow` | như trên | ok |
| Chạy thử bóng: shadow_sent, không xác nhận, không vận đơn, nhật ký `shadow=true`, không chấm lại | `TestAutoDispatchShadow` | như trên | ok |
| Có luật chặn (D3) → review kèm kết quả luật; báo phí lỗi tạm → A3 "thiếu dữ liệu" → review; đơn hủy trong lúc giữ không được chấm; review không bị chấm lại khi đơn đổi | `TestAutoDispatchReview` | như trên | ok |
| Sửa đơn / hủy đơn khi đang trong lô → stale (bỏ khỏi lô), lượt sau chấm lại theo version mới; đơn hủy không còn là ứng viên | `TestAutoDispatchStaleInBatch` | như trên | ok |
| Bốn lượt chạy cùng lúc trên một đơn trong lô → đúng 1 vận đơn, 1 lần gửi trong nhật ký | `TestAutoDispatchConcurrentBatches` | như trên | ok |
| Đếm lệnh tạo có đối chứng: luồng gửi ghi đúng 1 lệnh `fulfillment.create_shipment` | `TestAutoDispatchFlow` (`createJobs`) | như trên | ok |
| Hãng từ chối → review `carrier_rejected`; hãng chắc chưa nhận → `Resend` một lần, lần hai → review `carrier_not_sent`; không rõ đã tạo (in_doubt, vận đơn `unknown`) → giữ sent, không gửi lại, 1 vận đơn | `TestAutoDispatchCarrierOutcomes` | như trên | ok |
| Ship từ chối lúc gửi (tài khoản đổi sang nhập tay sau khi vào lô): savepoint lùi xác nhận và vận đơn (đơn vẫn `new`, không `confirmed_at`, 0 vận đơn, 0 lệnh tạo), review `ship_refused`, nhật ký `send:ship_refused`, lượt sau không thử lại | `TestAutoDispatchShipRefused` | `go test -race -count=1 -run '^(TestBatchBound\|TestBatchBoundProperty\|TestAutoDispatch.*)$' ./internal/modules/fulfillment/` | `ok … fulfillment 2.731s` (sau review lượt 1) |
| H1 kiểm lại: hàng giữ bị nhả trong lúc chờ lô → review, không gửi; `order.ReadStockHeld` đúng/sai | `TestAutoDispatchStockShort` | như trên | ok |
| Nối module: lịch + lệnh 60 s theo tenant khi có hãng, `Check` không trùng; mặc định TẮT → `disabled`; lệnh không tenant → rejected | `TestAutoDispatchWiring` | `go test -race -count=1 -run '^(TestAutoDispatchWiring\|TestAutoDispatchStockShort)$' ./internal/modules/fulfillment/` | `ok … fulfillment 2.156s` |
| Dữ kiện Task 581 sau khi thêm `AccountID`, `Service` | `TestLoadDispatchFacts`, `TestLoadDispatchFactsWebChoice`, `TestEvaluateDispatch*`, `TestDispatchRulesProperty` | `go test -race -count=1 -run '^(TestLoadDispatchFacts\|TestLoadDispatchFactsWebChoice\|TestEvaluateDispatch.*\|TestDispatchRulesProperty)$' ./internal/modules/fulfillment/` | `ok … fulfillment 2.078s` |
| Gộp main: mã sinh, build, vet | — | `make gen; go build ./...; go vet ./internal/modules/fulfillment/ ./internal/modules/order/` | gen rc=0, build/vet sạch; `console/src/api` khớp main |
| Cổng tĩnh sau khi sửa lượt ci-task đầu (gocognit `evaluateOne` → tách `factsForEvaluate`/`recordEvaluation`; gosec G602 test; nolintlint; jscpd: dùng lại `tsPtr`, bỏ `optTime`, gộp đọc dữ kiện + H1 vào `readFacts`) | — | `make jscpd` | `Found 0 clones.` |
| Cổng kiểm của task (cổng tĩnh + test gói đổi, phụ thuộc, vùng rủi ro cao order) | cả bộ | ci-task (từ xa, run 46264752328; sau review lượt 1: run 46266300170) | `static: success`, `test (1)…(6): success`; `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh c38c5c31…)` |

## E2E viết sẵn, chưa chạy

(không có — e2e Go của tự gửi là Task 586)

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- In_doubt: đề xuất mục 1 ghi "chắc chắn chưa có thì gửi lại 1 lần". Lệnh tạo có sẵn không tự gửi lại (Q-5); việc nền chỉ gửi lại khi vận đơn đã `not_sent` (lệnh tạo hay lần tra lại đã xác nhận chưa có) — QĐ-582-4.
- Nhãn in theo lô cho kho, cầu dao theo hãng, đơn rơi, đối soát 07:00: không làm ở đây (Task 584 E và màn D/F); mốc `batch_at` lưu sẵn trên đơn và nhật ký để các task đó dùng.
- `order.ReadStockHeld` kiểm trong test của fulfillment (`TestAutoDispatchStockShort`, dữ liệu thật) thay vì test riêng của gói order (cần dựng đơn có giữ hàng; bộ dựng của fulfillment đã có).

## Quyết định thay chủ shop

- **QĐ-582-1 Một lệnh theo lịch 60 s mỗi tenant** (mẫu `fulfillment.poll`), ba bước mỗi lượt: theo dõi → chấm → lô. Lô không có bảng riêng: mốc lô = `BatchBound` (kỳ hiện tại của khung giờ, giờ Việt Nam); đơn vào hàng trước mốc là của lô đó, lượt sau trong cùng kỳ gửi nốt đơn lỗi. Phương án khác: bảng lô + lịch theo phút làm việc (phức tạp hơn, không thêm an toàn vì khóa theo đơn đã đủ).
- **QĐ-582-2 Giữ tính từ lúc tạo đơn** (`created_at`); đơn đã trả trước đủ (P1) giữ `PrepaidHoldMinutes`. Chỉ xét đơn tạo trong 7 ngày gần nhất (tắt lâu rồi bật lại không quét đơn cũ). Tối đa 20 đơn chấm, 30 đơn gửi, 50 đơn theo dõi mỗi lượt; báo phí 5 s mỗi đơn.
- **QĐ-582-3 Gửi = xác nhận đơn web `new` (tác nhân `system`) rồi `Service.Ship`** bằng tài khoản/dịch vụ của dữ kiện (lựa chọn web hay tài khoản mặc định của kho), trong savepoint: Ship hay xác nhận từ chối (địa chỉ chưa khớp, tài khoản không dùng được…) → lùi, đơn sang "Cần duyệt" lý do `ship_refused`. Không có đường gửi hãng mới.
- **QĐ-582-4 In_doubt**: giữ nguyên luật lệnh tạo (tra theo mã CRM, không tự gửi lại; việc "Không rõ đã gửi" cho người); việc nền không đụng vận đơn `pending`/`unknown`. Vận đơn `not_sent` (chắc chưa tạo) → `Resend` đúng một lần; lần hai → "Cần duyệt" `carrier_not_sent`. Hãng từ chối (vận đơn hủy `create_rejected`) → "Cần duyệt" `carrier_rejected`.
- **QĐ-582-5 "Cần duyệt" là trạng thái cuối của việc nền** (không chấm lại khi đơn đổi): nhân viên xử lý ở danh sách Task 583. LOẠI chấm lại khi version đơn đổi; đổi cài đặt (bật hãng) không tự chấm lại đơn đã LOẠI — đơn đó đi tay như cũ.
- **QĐ-582-6 Chạy bóng đi cùng đường tới bước gửi** (kể cả kiểm lại ở lô, để đo đúng giờ lô) rồi ghi `shadow_sent`; nhật ký mỗi dòng ghi `shadow`. Task 585 so với hành động thật của nhân viên.
- **QĐ-582-7 Nhật ký quyết định** là bảng chỉ ghi thêm (evaluate/recheck/send), `decided_at` = `clock_timestamp()` để giữ thứ tự trong cùng transaction; lưu kết quả luật của 581 (không dữ liệu cá nhân).

## Việc phát hiện thêm

- Danh sách "Cần duyệt" (Task 583) nên lọc đơn review đã được nhân viên gửi tay hay hủy (trạng thái tự gửi không tự đổi khi nhân viên xử lý ngoài việc nền).
- Task 584: cầu dao theo hãng nên đặt trước bước lô; đơn rơi đọc được từ `queued_at`/`sent_at`.

## Reviewer

Kết luận: ĐẠT (lượt 2).

- Lượt 1: CẦN SỬA — nhánh Ship/xác nhận bị từ chối (savepoint, `ship_refused`) chưa có test. Đã thêm `TestAutoDispatchShipRefused` (đơn vẫn `new`, không vận đơn, không lệnh tạo — câu đếm lệnh có đối chứng trong `TestAutoDispatchFlow`). Sửa luôn ghi chú không bắt buộc: `recordEvaluation` bỏ qua khi dòng `excluded` đã chấm đúng version này (hai lượt chấm cùng lúc không ghi nhật ký lặp). Mục Ảnh hưởng thêm `AutoDispatchSummary`, `Run`, `AutoDispatchReason*`.
- Lượt 2: ĐẠT, không còn phát hiện. Ảnh hưởng khớp; giải xung đột gộp main không chênh so với MERGE_HEAD.
- Ghi chú không bắt buộc (để Task 584): lỗi nghiệp vụ ngoài danh sách `shipRefused` hay đơn đọc dữ kiện lỗi mãi sẽ kẹt và bị đếm `Failed` mỗi lượt (đơn rơi); nhánh `shipment_cancelled` chưa có test riêng; `ReadStockHeld` dùng chữ `"held"`.
- Tệp reviewer đã đọc: `auto_dispatch_run.go`, `auto_dispatch_batch.go`, `area_autodispatch.go`, `wire.go`, `auto_dispatch_eval.go`, `auto_dispatch_facts.go`, `order/dispatch_signals.go`, migration 0548, `queries/fulfillment/auto_dispatch_run.sql`, mã sinh, `auto_dispatch_run_test.go`, ADR-46, tệp task.
