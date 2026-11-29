# Task 140 — Đóng mốc M3 (M3-49)

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m3-van-chuyen.md`, mục "Task 140 (M3-49)" (giao việc của điều phối
viên 28/11 ghi đúng tệp này; `new-task.sh` điền nhầm kế hoạch M0). Loại việc (quy trình mục 3): A (đóng mốc).

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): **chữ ký không đổi**. Đổi nghĩa: `cash.DuplicateStatementError`
  (= `statement.DuplicateError`) có `StatementID = uuid.Nil` khi bảng kê trùng của người bán khác — 2 chỗ đọc:
  `internal/httpapi/errors.go` (bỏ `statementId` khỏi thân 409), `handlers_cod_statements.go` `isCashRefusal` (chỉ kiểm
  kiểu, không đọc mã). Hàm không xuất: `shipstate.fromCancelRequested` (thêm 2 cạnh; gọi qua `Decide`),
  `statement.Classify` (xuất, đổi thứ tự luật `duplicate`; gọi ở `ledger.verdict` cùng gói), `statement.visibleDuplicate`
  (mới), `fulfillment.applyRun.emitPartial` (thêm `Source`, `ActorID` vào `StatusChanged`; consumer `cash` đọc qua
  `stepActor`, `reversalReason` — giao một phần không đảo nên chỉ `stepActor` đổi kết quả).
  (Ghi chú thứ tự: phần sửa mã đến từ review độc lập giữa task; mục này điền lại sau khi viết test đỏ của T1–T4.)
- Gói phụ thuộc ngược (go list): `fulfillment/internal/shipstate` → `fulfillment` → `cash`, `order`(test), `httpapi`,
  `cmd/crm`, `tests/e2e`; `cash/internal/statement` → `cash` → `httpapi`, `cmd/crm`. Migration thu hẹp → ci-task chạy
  toàn bộ test (affected.py).
- Operation OpenAPI bị chạm, oasdiff: **không có**. Enum `CarrierAccountStatus` giữ `disabled` (QĐ-140-2).
- Chỗ dùng trên màn hình: không đổi (màn "Kết nối vận chuyển" không bao giờ nhận `disabled` từ máy chủ từ 0300; màn
  đối soát COD đọc `statementId` của 409 khi có — `statementId` đã là trường tùy chọn của `Error` trong hợp đồng).
- Câu sqlc, bảng, pha migration: `migrations/0308_contract_m3.sql` — pha **thu hẹp**: đổi dòng `disabled` còn sót sang
  `paused` (từng tenant), rồi CHECK `fulfillment.carrier_accounts.status` bỏ `disabled`. Không câu sqlc nào đổi; mã
  đường đổi trạng thái chỉ ghi `active`/`paused`/`revoked` (grep `'disabled'` trong `queries/fulfillment`, module: 0).
- Test sẽ chạy: `TestMigrate0308_ContractDisabled` (mới), `TestMigrateM1Data` (0300 trên dữ liệu M1, vẫn qua 0308);
  `TestDecide_Edges`, `TestCancel_PendingThenTrack` (T1), `TestConfirm_DuplicateBeforeDelivered` (T2),
  `TestImport_DuplicateRejected` (T3), `TestPartialDelivery_TD09` (T4); 12 test `TestMutM3_*` (đột biến còn sống);
  ci-task (gói fulfillment + gói phụ thuộc, migration thu hẹp → toàn bộ theo luật Task 473); mutation testing vùng cao
  M3 trên GitHub Actions (bộ chạy tạm, không commit — QĐ-140-1); e2e đóng mốc `CRM_CI_E2E=1 remote-test.sh … ALL`.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `testkit.MigrateBefore`, `testkit.CreateDatabase`,
  `testkit.InTenant`, `testkit.CheckSchemaRulesClean`, `shiptest.NewShop` (cùng bộ với `TestMigrateM1Data`); khối DO
  từng tenant của 0300 (mục 4) cho phần đổi dòng của 0308.
- Dùng lại / viết mới vì: dùng lại toàn bộ; không thêm hàm chung. Bộ chạy mutation từ xa (`tests/mutationrun`) dựng lại
  theo cách của Task 182 (QĐ-182-1), không commit.

## Soát thiết kế

- 5.1–5.3: bảng `fulfillment.carrier_accounts` của chính module fulfillment; migration không đọc bảng module khác.
- 5.7: RLS ép cả chủ bảng → khối DO đặt `app.tenant_id` cho từng tenant (như 0300), xóa lại cuối khối; test chạy trên
  dữ liệu có tenant thật.
- 5.4–5.6, 5.8–5.12: không áp dụng (không thêm đường ghi, lệnh ra ngoài, HTTP, thư viện).
- 6.1, 6.3 (khóa): migration chạy một mình lúc deploy; ALTER khóa riêng `carrier_accounts` (ADR-46 nhóm 8, bảng đầu
  nhóm). Bảng nhỏ (vài dòng mỗi shop), quét CHECK dưới khóa không đáng kể.
- 6.2: chạy lại không áp dụng (goose ghi phiên bản); UPDATE là idempotent.
- Pha thu hẹp (quy trình, migration): chỉ chạy khi không mã nào còn ghi giá trị cũ — `disabled` không được ghi từ 0300
  (đường đổi trạng thái nhận `active|paused|revoked`, seed M1 `EnsureCarrierAccount` không ghi status `disabled`); dòng
  còn sót được đổi trước khi đổi CHECK nên migration không hỏng (`TestMigrate0308_ContractDisabled`). Dòng
  `-- contract:` đứng ngay trên câu thu hẹp.
- Sửa T1–T4: 5.2 không ghi bảng module khác (T1 dùng `OnShipmentCancelRejected`, `OnShipmentEvent` của order như cạnh
  VC12 có sẵn; T4 chỉ thêm trường payload sự kiện). 6.1/6.3 khóa: T1 cùng thứ tự đơn → vận đơn → tồn của cạnh
  `cancel_requested + picked_up` (ADR-46); T2, T3 không thêm khóa (T3 chỉ đọc qua `fulfillment.carrier_accounts_v`,
  `cash.cod_statements` trong cùng tx, RLS). 6.2 chạy lại trong RetryTx: `visibleDuplicate` không giữ biến ngoài.
  6.5 tiền: T2 chỉ giảm số dòng được ghi tiền (dòng `duplicate` không có bút toán, vào "Lệch đối soát"); bút toán vẫn
  cân hai vế. 6.12: không thêm log.
- 6.4, 6.6–6.11, 6.13: không áp dụng (không câu SQL mới, quyền mới).

## Quyết định thay chủ shop

- **QĐ-140-1 Mutation testing chạy trên GitHub Actions bằng bộ chạy tạm, không commit** (như QĐ-182-1): mỗi nhóm tệp
  là một test Go `tests/mutationrun/gNN` gọi `gremlins unleash --config .gremlins.yaml --workers 4
  --timeout-coefficient 10 -E '/' [-E '^<tệp ngoài nhóm>\.go$' …] ./<gói>`, hạn 27 phút, luôn đỏ để log hiện; đẩy bằng
  `scripts/ci/remote-test.sh <tree> HEAD <tệp gói>` (`CRM_CI_STATIC=false`, cây dựng bằng chỉ mục git tạm). Gói lớn
  (`order`, `inventory`, `cash` gốc lượt 2) giới hạn `GOFLAGS=-run=<test của đúng tệp>` để vừa 27 phút; ghi rõ ở
  `docs/mutation.md` (dòng chỉ test ngoài mẫu `-run` mới phủ thành "không phủ", không tính vào hiệu quả). Phương án
  khác: `make mutation` trên Mac (cấm), thêm job gremlins vào workflow (việc công cụ, ngoài phạm vi).
- **QĐ-140-2 Pha thu hẹp 0308 chỉ đổi CHECK của database, giữ `disabled` trong enum `CarrierAccountStatus` của
  `openapi.yaml`.** Enum đó còn là kiểu của tham số lọc `?status=` của `listCarrierAccounts`: bỏ giá trị là thay đổi phá
  vỡ (oasdiff chặn, cần dòng `breaking-approved.yaml` có ngày chủ shop OK — không có). Không mã nào ghi `disabled` từ
  0300, nên lọc theo nó trả rỗng; màn hình (`webCarrierRules.ts`) vẫn coi `disabled` như "Tạm ngừng" vô hại. Migration
  đổi dòng còn sót sang `paused` (như 0300) trước khi đổi CHECK, nên không cần "test khởi động" riêng ngoài
  `TestMigrate0308_ContractDisabled`. Đảo ngược: migration mới thêm lại giá trị vào CHECK. Bỏ khỏi enum: task riêng có
  OK của chủ shop (Việc phát hiện thêm).
- **QĐ-140-3 Không thêm vùng M3 vào `HIGH_RISK_DIRS`** (tệp hook, chỉ chủ shop sửa; như QĐ-182-2). `cash`, `order`,
  `inventory`, `fulfillment/status.go` đã có; đề xuất thêm `fulfillment/internal/{shipstate,create,cancel,correction}`,
  `fulfillment/apply_*.go`, `platform/commands/manual.go` (Việc phát hiện thêm).
- **QĐ-140-4 Sửa bốn phát hiện của review độc lập trong task** (kế hoạch Step 3 "Sửa phát hiện về tính đúng"): T1 (thêm
  cạnh `cancel_requested` → `delivered`/`delivery_failed`: đổi bảng cạnh của kế hoạch Task 98 vì order đã nhận đường
  này từ Task 431 và spec VC12 "hãng lấy/giao trước khi kịp hủy" — không có cạnh thì vận đơn kẹt; đảo ngược: bỏ hai
  `case`), T2 (`duplicate` khi đã có `remitted` mà carrier_holding ≤ 0, thay "= 0" của kế hoạch Task 123 — không thì tiền
  ghi hai lần; đảo ngược: trả điều kiện cũ), T3 (409 không kèm mã bảng kê của người bán khác, ADR-29), T4 (sự kiện giao
  một phần mang nguồn/người ghi, đúng mục đích Task 524). Không sửa ở đây: N1 (phần hãng thật tạm dừng CS-21/11-1), T5
  (chưa adapter nào đi đường đó), T6 (cần quyết định thiết kế đảo tồn theo dòng; ca hiếm) — Việc phát hiện thêm.
- **QĐ-140-5 Điểm dừng C (Step 5) không làm được trên máy này:** staging, `FIELD_ENC_KEYS` thật, đăng ký webhook ở hãng,
  vận đơn thật ở môi trường thử, tệp đối soát thật, nhân viên chạy ca V, 7 đêm đối chiếu → ghi "chờ server thử của hệ
  mới" trong `docs/nghiem-thu/m3.md` (giao việc /goal 28/11), không chặn commit. Best/SPX (Task 127–130): chưa có tài
  liệu, khóa API — không làm. `make ci` toàn bộ: ci-task ở bể + lượt e2e đóng mốc `CRM_CI_E2E=1 … ALL`.
- **QĐ-140-6 Tệp đóng mốc:** `docs/nghiem-thu/m3.md` (theo tên kế hoạch M4 và giao việc), `docs/do-luong/cai-dat-agent-m3.md`.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Step 1: mutation vùng cao M3 ≥ 80% mỗi gói | gremlins lượt 1 (14 nhóm), lượt 2 (6 nhóm `cash` gốc theo tệp) | `remote-test.sh <tree> HEAD tests/mutationrun/gNN` (QĐ-140-1); run 46195798199…46195833964, 46198779783…46199020695 | mọi gói ≥ 80% lượt 1 (thấp nhất `cash/internal/reconcile` 84,75%); bảng `docs/mutation.md` "Lần chạy M3" |
| Đột biến còn sống: test hoặc lý do | 12 test `TestMutM3_*` (7 tệp `mut_m3*_test.go`) | mỗi test `go test -count=1 -run '^TestMutM3_' ./<gói>/` → `ok` ×6 gói; từng đột biến kiểm bằng `go test -overlay` → FAIL | giết 27 đột biến; lý do từng đột biến còn lại: `docs/mutation.md` |
| Step 2: 0308 thu hẹp, đổi dòng cũ trước | `TestMigrate0308_ContractDisabled` | `go test -count=1 -run '^TestMigrate0308_ContractDisabled$' ./internal/modules/fulfillment/` | đỏ trước migration ("tài khoản disabled sau 0308 = disabled, muốn paused"; ghi disabled không lỗi), sau: `ok`; `TestMigrateM1Data` `ok` |
| Step 2: RUNBOOK, threat model, ADR-23/24 | — | mọi tên test trong ba tài liệu và `docs/nghiem-thu/m3.md`, `docs/mutation.md` grep `^func <tên>(` | 0 tên thiếu; RUNBOOK mục "Vận chuyển và tiền COD" (8 khóa cảnh báo, không rõ đã tạo, thay khóa, xoay `FIELD_ENC_KEYS`, webhook, hãng ngừng API, `elimaz_v1`) |
| Step 3 T1: `cancel_requested` + giao | `TestDecide_Edges` (3 ca), `TestCancel_PendingThenTrack` ("hãng giao luôn") | `go test -count=1 -run '^TestDecide_Edges$' ./…/shipstate/`; `-run '^TestCancel_PendingThenTrack$' ./internal/modules/fulfillment/` | đỏ trước sửa (`invalid_edge`; "vận đơn = cancel_requested, muốn delivered"), sau `ok` |
| Step 3 T2: không ghi tiền hai lần | `TestConfirm_DuplicateBeforeDelivered` | `-run '^TestConfirm_DuplicateBeforeDelivered$' ./internal/modules/cash/internal/statement/` | đỏ trước ("bảng kê 2: amount_mismatch, mong duplicate"), sau `ok`; `TestConfirm_Duplicate`, `TestMatch_Classifies`, `TestConfirm_ManyBatches` `ok` |
| Step 3 T3: 409 không lộ mã người bán khác | `TestImport_DuplicateRejected` | `-run '^TestImport_DuplicateRejected$' ./internal/modules/cash/internal/statement/` | đỏ trước (trả mã bảng kê cũ), sau `ok` |
| Step 3 T4: tác nhân giao một phần | `TestPartialDelivery_TD09` | `-run '^TestPartialDelivery_TD09$' ./internal/modules/fulfillment/` | đỏ trước ("nguồn \"\" người 0000…"), sau `ok` |
| Step 3: review độc lập | agent mới, không xem lập luận | — | 40/40 ca có test; 1 nặng (phần hãng thật tạm dừng), 2 trung bình + 2 thấp đã sửa, 2 thấp ghi lại; `docs/nghiem-thu/m3.md` |
| Step 4: đo cài đặt agent | — | lệnh ghi trong tệp | `docs/do-luong/cai-dat-agent-m3.md` |
| Step 5 (Điểm dừng C) | — | — | chờ server thử của hệ mới (QĐ-140-5) |
| Cổng kiểm của task (thay `make ci`) | cổng tĩnh + toàn bộ test (migration thu hẹp → ALL) | `scripts/agent/ci-task.sh` | lần 1 đỏ cổng tĩnh (gofumpt 2 tệp test, 4 đoạn jscpd trong test mới — đã sửa; test 6 phần xanh), lần 2 `CI-TASK XANH` run 46204124354 (static + test 6 phần `success`) |

## E2E viết sẵn, chưa chạy

Không thêm e2e mới. E2E đóng mốc (mọi `tests/e2e`, gồm `TestM3FullFlow`, `TestM3TwoSellers`, `TestM3Chaos_*`,
`TestM3ReverseDelivered_*`, `TestMotDonDiTron_Script`) chạy một lần sau commit: `CRM_CI_E2E=1 … remote-test.sh HEAD
<merge-base> ALL ALL`; kết quả ghi ở `docs/nghiem-thu/m3.md`.

Đã chạy (29/11): lần 1 run 46205403884 đỏ 3 ca `TestReportsGolden*` (lỗi test, sửa ở Task 538); sau khi gộp `main`
(b5458687) lần 2 run 46220971237: job `e2e` `success` (`ok elimaz.com.vn/crm/tests/e2e 173.312s`, 0 FAIL), 6 phần test và
`static` `success`; `console-e2e` (Playwright) không tính. Nhánh tạm `ci/task-140` còn trên GitHub: lệnh chờ bị dừng ở hạn
10 phút nên không tự xóa, hook chặn `git push --delete` — điều phối viên xóa.

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Step 1: bộ chạy mutation tạm trên GitHub Actions thay `make mutation` (QĐ-140-1); gói lớn giới hạn `-run`.
- Step 2: 0308 giữ `disabled` trong enum OpenAPI (QĐ-140-2); `.gremlins.yaml` không đổi (QĐ-140-3).
- Step 3: sửa T1–T4 trong cùng task (QĐ-140-4); T1, T2 đổi bảng cạnh / luật khớp của kế hoạch Task 98, 123.
- Step 5 (Điểm dừng C): chờ server thử của hệ mới (QĐ-140-5).
- Một commit cho cả migration, test, sửa và tài liệu (không có thay đổi cấu trúc).

## Việc phát hiện thêm

- **N1 (review độc lập, nặng khi mở lại hãng thật):** adapter VTP chế độ API chưa có `Track`/`GetStatus`/tra theo mã
  (`internal/adapters/carrier/vtp/track.go` trả "chưa hỗ trợ"); trước khi nối `vtp.New` vào `carrier.All` và bỏ điều
  kiện `carrier.FakeOn` ở `cmd/crm/wire_m3.go` phải làm tra trạng thái (hoặc chỉ cho VTP chế độ `manual`). Kèm T5: đường
  tra theo mã dựng khóa sự kiện `lookup:<trạng thái thô>` (`refresh_status.go`) gộp hai lần cùng trạng thái A → B → A.
- **T6:** `inventory.ReverseConsumption` (đảo "đã giao") đảo mọi giữ hàng `consumed` của đơn, kể cả món khách đã trả và
  kho đã nhận (phiếu trả một phần giữ đơn `delivered`) → món đó cộng tồn lần nữa. Cần quyết định: chặn đảo khi đơn có
  phiếu trả đã nhận (vào "Cần xem"), hay đảo theo số còn ở khách.
- Thêm vùng cao M3 vào `HIGH_RISK_DIRS` (chủ shop sửa `lib.sh`): `internal/modules/fulfillment/internal/shipstate
  internal/modules/fulfillment/internal/create internal/modules/fulfillment/internal/cancel
  internal/modules/fulfillment/internal/correction internal/modules/fulfillment/apply_run.go
  internal/modules/fulfillment/apply_effects.go internal/modules/fulfillment/apply_public.go
  internal/platform/commands/manual.go`.
- Bỏ `disabled` khỏi enum `CarrierAccountStatus` (openapi, cả `webCarrierRules.ts`): cần dòng `breaking-approved.yaml`
  có OK của chủ shop (QĐ-140-2).
- Gremlins không đo được `cash/internal/{refunds,lists}`, `cash/area_statements*.go` (test nằm ở gói khác): đo bằng
  `--integration` khi có bể rảnh (vài giờ máy), hoặc thêm test đơn vị cho các gói đó.
- Việc để lại của kế hoạch (không đổi): nối `vtp.New` vào `carrier.All` (tạm dừng), câu 8–11 gửi VTP, kind anomaly
  `return_without_returning` (đang dùng `invalid_edge`), nén ảnh PNG mockup (Task 131).

## Reviewer

Kết luận: ĐẠT (vòng 1, trên bản đã gộp `main` 0bf67818, phần stage 29 tệp).

- Không có phát hiện phải sửa. Reviewer kiểm: chỗ đọc `DuplicateStatementError` (errors.go xử lý `uuid.Nil`,
  `isCashRefusal` chỉ kiểm kiểu, màn `ImportDialog.tsx` chỉ dùng `statementId` khi có); cạnh mới của `fromCancelRequested`
  khớp `cancel.LookStatus`; `emitPartial` chỉ được gọi từ `RecordPartialDelivery` (luôn nhân viên); 0308 có dòng
  `-- contract:`, tên ràng buộc khớp 0300, không mã nào ghi `disabled`; 12 test `TestMutM3_*` gọi mã thật; không test
  bị nới.
- Ghi chú không bắt buộc: (1) T2 đổi hành vi khi hãng chuyển tiền hai đợt trước tin "đã giao": đợt sau vào
  `duplicate` (Lệch đối soát), không ghi tiền — ghi cho kế toán ở `docs/nghiem-thu/m3.md` (commit e2e kế tiếp);
  (2) nhánh `uuid.Nil` của `errors.go` chưa có test HTTP riêng (module test phủ); mã 409 vẫn cho biết tệp đã được nhập
  — chấp nhận; (3) 0308 đổi dòng sót thay cho "test khởi động" của kế hoạch — QĐ-140-2.

## Gộp vào main

Phiên gộp tuần tự 29/11/2026, main `f6ae331a` + nhánh `task-140` (`f6d61b88`), `git merge --no-ff --no-commit`.

- `new-task.sh 140` tạo mẫu chưa theo dõi `docs/tasks/task-140.md` (trùng tệp của nhánh, chặn merge) → xóa mẫu rồi gộp; tệp task lấy nguyên bản của nhánh.
- Xung đột duy nhất: `docs/RUNBOOK.md` — main thêm mục "Báo cáo và tệp xuất Excel (M6; Task M6-21)", nhánh thêm mục "Vận chuyển và tiền COD (M3; Task M3-49)" cùng chỗ (sau "Yêu cầu xóa dữ liệu của Meta"). Giải: giữ cả hai mục (M6 rồi M3), chỉ bỏ dấu xung đột. `docs/mutation.md` tự gộp (khối M3 nằm giữa M4 và M5, khối M5, M6 của main còn đủ). Mã Go, `errors.go` tự gộp không xung đột; không có mã sinh, `*pending*.txt`, main.go bị chạm.
- Migration `0308_contract_m3.sql` số nhỏ hơn migration đã áp (tới 0742): migrator chạy `goose.WithAllowOutofOrder(true)` (`internal/platform/db/migrate.go`, `internal/testkit/migrate.go`); không migration sau nào đổi `carrier_accounts_status_check` (grep: chỉ 0118, 0300, 0308).
- Máy: `go build ./...`, `go vet` trên httpapi, cash/..., fulfillment/..., inventory, order — qua.
- Từ xa: `CRM_CI_POOL_SLOTS=vps=0 CRM_CI_LABEL=integrate-main-140 scripts/ci/merge-test.sh e6b53be9 HEAD <29 gói> <8 gói -race>` (gói: cmd/crm, internal/httpapi, internal/platform/db, tests/arch, cash/..., fulfillment/..., inventory, order; -race: httpapi, cash statement/reconcile/postings, fulfillment, shipstate, inventory, order) → run 46225206119, static + test (1–6) success, `MERGE-TEST XANH (github)`, 58 phút máy. Không chập chờn.
- Reviewer phần gộp (29/11): **ĐẠT**, không phát hiện phải sửa. RUNBOOK giữ đủ mục M6 (main) và M3 (nhánh), không còn dấu xung đột; mutation.md đủ khối M3–M6; 0308 không xung đột với migration sau (chỉ 0118, 0300, 0308 chạm `carrier_accounts_status_check`/`disabled`, không mã nào ghi `disabled`); tệp Go tự gộp giống hệt bản nhánh, main không sửa sau điểm tách; `visibleDuplicate` dùng câu seller-scope của Task 531 có trên main.
