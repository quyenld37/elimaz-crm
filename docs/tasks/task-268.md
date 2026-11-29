# Task 268 — Bảng tính đơn dự phòng và nhập lại

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m7-dang-nhap-khoi-dong.md` (Task 268 = M7-23; 06 mục 6). Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): thêm mới ở `order`: `FallbackImportPurposeKey`, `FallbackImportPurpose`, `BuildFallbackTemplate`, `FallbackTemplateName`, `FallbackOrderHeader`, `FallbackTemplateRows`, `FallbackSheet{Orders,SKUs,Guide}`, `FallbackImportFile`, `PrepareFallbackImport`, `CreateFallbackImport`, `GetFallbackImport`, `FallbackImport`, `FallbackImportRow`, `FallbackImport{Queued,Running,Done,Failed}`, `FallbackRow{Created,Duplicate,Error}`, `FallbackErr*` (mã lỗi dòng), `WarningFallback*`, `MaxFallbackImport{Bytes,Rows}`, `FallbackImportExistsError`, `ErrFallbackImportExists`, `FallbackImportKind`, `FallbackImportCommands`, `FallbackImporter`, `NewFallbackImporter`, `SourceKeyFallback`, `AuditRecord`, `AuditFunc`, trường mới `CreateInput.AllowInactiveSource`; `SourceByKey` đã có (Task M2, `settings_defaults.go`) — chỉ dùng (mọi chỗ dựng `CreateInput` dùng tên trường nên không gãy; giá trị 0 = hành vi cũ). Đổi khung Task 260: `FallbackImportJobs` (1 chỗ gọi `cmd/crm/wire_m7.go:27`) → `FallbackImportCommands`; `FallbackImportDeps` bỏ `Queue`, thêm `Writer`, `Audit` (1 chỗ dùng, cùng dòng); `RegisterFallbackPurpose` giữ chữ ký (1 chỗ gọi `cmd/crm/main.go:668`). `httpapi`: thêm `RecordOrderAudit` (cmd/crm truyền vào như `RecordFulfillmentAudit`; ghi qua `recordAudit` có sẵn); test: helper `invAPIEnv.uploadXlsx` mới, `uploadCount` của `handlers_inventory_count_test.go` gọi nó (gỡ mã lặp jscpd). `cmd/crm`: `m7Parts` thêm `Commands`; `wireM7` nhận thêm sổ sự kiện, bus; `newCommands` nhận thêm `m7Parts` (1 chỗ gọi `main.go:323`).
- Gói phụ thuộc ngược (go list): `order` được nhập bởi `cmd/crm`, `internal/httpapi`, `internal/httpapi/web`, `cash` (+ `cash/internal/refunds`), `conversation` (+ `internal/live`), `fulfillment`, `testkit/{codtest,flashbuytest,shiptest}`, `internal/wiring/webcache`, `tools/loadkit` — chỉ thêm ký hiệu và một trường có giá trị 0 mặc định, nên chỉ `cmd/crm`, `httpapi` thật sự đổi; test mục đích tệp của `internal/platform/files`, `internal/modules/conversation` thêm mục đích mới.
- Operation OpenAPI bị chạm, oasdiff: `getFallbackTemplate`, `createFallbackImport`, `getFallbackImport` — hợp đồng đã có từ Task 260, không sửa `openapi.yaml` (oasdiff không đổi); thay thân handler 501 ở `handlers_order_fallback.go`, xóa 3 dòng khỏi `tests/arch/testdata/m7_pending.txt`. Mã `import_exists` và `existingId` đã có trong `x-error-codes`, `Error` và `console/src/app/errors.ts` (Task 260).
- Chỗ dùng trên màn hình: chưa có (màn bảng tính dự phòng là Task 274, để sau).
- Câu sqlc, bảng, pha migration: migration mới `0710_order_fallback_imports.sql` pha mở rộng: hai bảng mới `ord.fallback_imports`, `ord.fallback_import_rows` (RLS, unique và khóa ngoại ghép `tenant_id`), một dòng `platform.file_purposes` `order_fallback_import`/`private`. Câu mới `queries/ord/fallback.sql`: biến thể bán được của người bán (mẫu), tra SKU, nguồn theo key, chèn nguồn hệ thống, ghi/đọc/bắt đầu/kết thúc bản nhập, chèn/đọc dòng kết quả. Câu sửa `queries/ord/sources.sql`: không. Bảng chạm: `ord.traffic_sources` (đọc, chèn dòng `key = 'fallback'`), `ord.fallback_imports`, `ord.fallback_import_rows`, đọc `catalog.variants_v`, `ord.orders` (mã đơn của dòng kết quả); qua `order.Create`: như tạo đơn tay.
- Đổi lỗi sang HTTP: `errors_order.go` thêm nhánh chi tiết `import_exists` (409, `existingId`) gọi từ `detailedError` (`errors.go`); dòng mới ở `errors_snapshot_test.go`.
- Mã sinh: `make gen` sinh `internal/modules/order/internal/store/fallback.sql.go`, cập nhật `models.go` các gói store.
- Commit 2 (mô hình đe dọa B6): thêm `order.FallbackFileRetention`, `order.FallbackFilesCleanup` (mới, 1 chỗ dùng `cmd/crm/wire_m7.go`), câu sqlc `FallbackImportFilesToExpire` (chỉ đọc `ord.fallback_imports`), trường `m7Parts.Cleanups` (1 chỗ dùng `cmd/crm/main.go:313`, `RegisterTenantCleanup`); ghi `platform.files.deleted_at` qua public API `files.MarkDeleted`.
- Test sẽ chạy: `go test -race -run` các test mới ở `internal/modules/order` (`fallback_template_test.go`, `fallback_import_test.go`), `internal/httpapi` (`handlers_order_fallback_test.go`, `errors_snapshot_test.go`, `TestM7Contract_StatusCodes`), `internal/platform/files` (`TestPurposes_GoMatchesTable`), `internal/modules/conversation` (mục đích tệp); `go build`, `go vet` `cmd/crm`. Cả gói order (vùng rủi ro cao) ở ci-task.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` mục `xlsx` (`Write`, `Sheet.Lists`, `Read`, `Limits`, `CellError`, `Sanitize`), `files` (`ReadContent`, `RegisterPurpose`, `Purpose`), `commands` (`Handler`, `Outcome`, `StatusNotSent`), `queue` (`Enqueue`, `TerminalHook`), `tenancy.WithTenant`; tìm "Import" (customer `importer_job.go` — lệnh nhiều transaction, tự dừng theo ngân sách; inventory `count_import.go` — băm SHA-256 nội dung, chuẩn bị ngoài transaction), "AuditFunc" (fulfillment `area_address.go` + `httpapi.RecordFulfillmentAudit`), "NormalizePhone" (customer), `order.Writer.Create`, `AddNote`, `ActiveSource`, `store.OrderByIdempotencyKey`.
- Dùng lại / viết mới vì: dùng lại `xlsx.Write` (không thêm thư viện), `files.ReadContent` + `xlsx.Read`, `customer.NormalizePhone` (SĐT Việt Nam), `order.Writer.Create` (khóa nghiệp vụ, giữ hàng, khách), `AddNote`, `store.OrderByIdempotencyKey` (tìm đơn đã có khi khóa đã dùng mà nội dung khác), mẫu lệnh nhiều lượt của customer import (ngân sách 20 s, not_sent tự hẹn lượt sau). Viết mới: kiểu `order.AuditRecord`/`AuditFunc` (cùng hình với fulfillment nhưng thuộc module order — order không được nhập fulfillment hay identity, boundaries_test); bảng bản nhập riêng của order (bản nhập của customer, inventory khác chủ, khác lý do thay đổi). Dùng lại `SourceByKey` có sẵn (`settings_defaults.go`).

## Soát thiết kế

- 5.1 Chủ dữ liệu: bản nhập và dòng kết quả thuộc `order` (schema `ord`, ADR-46 nhóm 7 đã khai `fallback_imports → fallback_import_rows` cuối nhóm).
- 5.2 Không ghi bảng module khác: chỉ ghi `ord.*`; khách, tồn qua `order.Create` (public API customer, inventory như mọi đơn); tệp qua `files.ReadContent`; audit qua hàm tiêm (identity ghi ở `httpapi.RecordOrderAudit`).
- 5.3 Đọc module khác qua view: SKU, biến thể trên `catalog.variants_v`.
- 5.4 Nguyên tử: mỗi đơn = một transaction (`order.Create` + `AddNote` + audit + dòng kết quả); một đơn lỗi không lùi đơn khác (kế hoạch). Bắt đầu lô (running, nguồn, cảnh báo) và kết thúc lô (bộ đếm, done) là hai transaction riêng.
- 5.5 Sau commit: bản nhập chạy bằng lệnh `order.fallback_import` ghi cùng transaction tạo bản nhập (`Enqueue`).
- 5.6 Gọi ra ngoài: không gọi dịch vụ ngoài; lệnh `commands` chỉ để chạy ngoài transaction (đọc kho tệp, nhiều transaction), `LeaseRetry` + `AutoRetryNotSent` vì chạy lại an toàn (khóa nghiệp vụ đơn, `ON CONFLICT DO NOTHING` dòng kết quả, bỏ qua Mã dòng đã có kết quả).
- 5.7 Ngữ cảnh shop: hai bảng có `tenant_id`, RLS, unique `(tenant_id, id)`, khóa ngoại ghép (files, fallback_imports, orders); mọi câu trong `tenancy.WithTenant` / `WriteTx`.
- 5.8 Không biết HTTP: module không nhập `net/http`; handler mỏng.
- 5.9 Chống trùng, quyền: `createFallbackImport` có `IdempotencyKey`, cả ba có `x-permission: order.fallback.import` (Task 260); cùng tệp (sha256) → 409 `import_exists`.
- 5.10 PostgreSQL là nguồn sự thật: không Valkey.
- 5.11 Thư viện: không thêm.
- 5.12 Module mẫu: sentinel + kiểu lỗi trong `order/errors.go`, đổi HTTP ở `errors_order.go`, test `_test` trên PostgreSQL thật, `t.Parallel()`.
- 6.1 Đồng thời: tạo bản nhập: unique `(tenant_id, file_sha256)` + `ON CONFLICT DO NOTHING` rồi đọc bản cũ; nguồn hệ thống: `ON CONFLICT DO NOTHING` (bắt cả unique key lẫn tên), chèn không ra dòng thì đọc lại theo key, rồi thử tên kế; dòng kết quả `ON CONFLICT (tenant_id, import_id, row_code) DO NOTHING`; bắt đầu lô `UPDATE … WHERE status IN ('queued','running')`, kết thúc `WHERE status = 'running'`.
- 6.2 Gửi lại: middleware chống trùng; cùng tệp → 409; mỗi đơn khóa nghiệp vụ `uuidv5(ns, tenant ‖ Mã dòng)` của `order.Create` (Replayed/ErrDuplicateOrder → `duplicate`).
- 6.3 Thứ tự khóa: transaction đơn theo `order.Create` (nhóm 5 → 7 → 11), chèn `ord.fallback_import_rows` cuối, không khóa hay sửa `ord.fallback_imports` (khóa ngoại chỉ lấy KEY SHARE, không chặn UPDATE thường của lô); `fallback_imports` chỉ sửa ở transaction đầu và cuối lô (C17). Test đơn tay song song không deadlock.
- 6.4 Lỗi tạm: `tenancy.WithTenant` chạy lại transaction (RetryTx); lỗi database trong lệnh → not_sent, thử lại sau 30 s.
- 6.5 Cách ly: READ COMMITTED + câu có điều kiện.
- 6.6 Việc nền lỗi: 60 lượt, not_sent có hẹn; hết lượt/dead → TerminalHook đặt `failed`. Payload hỏng → rejected.
- 6.7 429: không áp dụng (không gọi ngoài).
- 6.8 Chết giữa chừng: hết giữ chỗ → chạy lại (LeaseRetry); Mã dòng đã có dòng kết quả bị bỏ qua; đơn đã tạo mà chưa có dòng kết quả không thể xảy ra (cùng transaction). Test hủy ctx giữa hai đơn.
- 6.9 Treo: mỗi lượt Execute dừng sau 20 s ngân sách (hạn 30 s), hẹn lượt sau 1 s.
- 6.10 Tiền: `int64` đồng; giá, giảm, phí ship đọc là số nguyên ≥ 0; tổng do `order.Create` tính (pricing).
- 6.11 Quy luật: không thêm rapid (không quy luật tiền/tồn mới; không bán vượt giữ bởi `order.Create`); test tranh chiếc cuối.
- 6.12 Dữ liệu cá nhân: tệp ở bucket private; payload lệnh chỉ `importId`; dòng kết quả chỉ Mã dòng, số dòng, mã lỗi; `last_error` chỉ mã lý do; audit không chép SĐT, địa chỉ (AuditFields của đơn như tạo đơn tay). Test kiểm payload, dòng kết quả không có SĐT/tên/địa chỉ thử.
- 6.13 Quyền: `order.fallback.import` (owner, manager) ở API; tenant khác → 404.

## Quyết định thay chủ shop

- QĐ-268-1 (làm task dù ghi chú điều phối 28/11 xếp 266–268 "để sau"): phiên này được giao đích danh Task 268 ngày 29/11 (nhánh task-266, task-267 cũng đã có); việc chỉ trên máy, commit cục bộ, không gộp main — điều phối viên quyết gộp. Phương án khác: dừng và hỏi (mất một đêm).
- QĐ-268-2 (việc nền là lệnh `commands`, không phải việc transactional của khung): kế hoạch đòi đọc tệp ngoài transaction và mỗi đơn một transaction; `queue.Handler` transactional chạy cả lần trong một transaction. Theo mẫu `customer.import` (ModeCommand, LeaseRetry, tự dừng theo ngân sách). Đổi khung Task 260: `FallbackImportJobs` → `FallbackImportCommands`, `m7Parts.Commands` nối vào `newCommands`. Phương án khác: một việc transactional cho mỗi đơn (300 việc, khó gom kết quả, khó đảm bảo "chạy lại giống một lần").
- QĐ-268-3 (audit): order không được nhập identity (boundaries_test) → hàm tiêm `order.AuditFunc`, cmd/crm truyền `httpapi.RecordOrderAudit` (như fulfillment). Mỗi đơn ghi `order.create` (actor là nhân viên tạo bản nhập), nguồn hệ thống mới ghi `traffic_source.system_created`, tạo bản nhập ghi `order.fallback_import.create`.
- QĐ-268-4 (giá, COD): CRM tính tiền theo giá hiện hành của biến thể (`order.Create`); "Giá bán" của tệp chỉ dùng kiểm giảm dòng ≤ giá × số lượng; "Thu hộ (COD)" không ghi đè (COD = tổng đơn CRM). Giá hay COD trên tệp khác CRM → ghi vào ghi chú nội bộ của đơn để nhân viên soát. Phương án khác: lấy giá tệp (đổi luật tiền của M2, cần chủ shop).
- QĐ-268-5 (địa chỉ): ghép Địa chỉ, Phường/Xã, Quận/Huyện, Tỉnh/Thành thành dòng địa chỉ; không tự dò mã tỉnh/xã (đơn ý định `new`, nhân viên chọn tỉnh/xã khi chốt như đơn thiếu địa chỉ). Dễ thêm dò mã sau.
- QĐ-268-6 (khách): tên người nhận + SĐT, `PhoneIsCustomers = true` (như nhân viên lên đơn tay bấm "Số này là của khách"); SĐT thuộc nhóm khác → luật A-01 của M2 (khách mới, cảnh báo, không tự gộp).
- QĐ-268-7 (người bán): đơn của người bán mặc định, kho chính; trang "Mã hàng" chỉ liệt kê biến thể bán được (`sellable`) của người bán mặc định.
- QĐ-268-8 (cột bắt buộc): tiêu đề phải có Mã dòng, Tên người nhận, SĐT, Địa chỉ, Mã hàng (SKU), Số lượng; các cột khác tùy. Dòng có dữ liệu mà không Mã dòng → dòng kết quả lỗi `missing_row_code` (rowCode "(dòng N)"), không mất im lặng. Mã dòng lặp ở nhiều dòng = một đơn nhiều dòng hàng (thông tin người nhận lấy từ dòng đầu). Đơn không dòng nào có SKU → bỏ qua, không tính.
- QĐ-268-9 (khóa đã dùng, nội dung khác): đơn đã nhập rồi bị nhân viên sửa (`ErrDuplicateOrder`) vẫn là `duplicate` kèm đơn đó — không bao giờ tạo đơn thứ hai cho một Mã dòng.
- QĐ-268-10 (mã lỗi dòng): `invalid_phone`, `missing_name`, `missing_address`, `missing_row_code`, `unknown_sku`, `not_sellable`, `out_of_stock`, `invalid_qty`, `invalid_amount`, `line_discount_exceeds`, `invalid_channel`, `order_rejected` (lỗi khác của `order.Create`). Kênh trống = `manual`.

## Phụ thuộc task để sau

- Màn bảng tính dự phòng (Task 274): chưa vẽ; API đủ cho màn.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Mẫu 3 trang; 300 Mã dòng khác nhau dạng `DP-<yymmdd>-<8 base32>`; tên `=HYPERLINK("x")` ở trang "Mã hàng" là văn bản `'=HYPERLINK("x")`, không công thức; biến thể ngừng bán không vào mẫu; tên tệp theo ngày giờ VN | `TestFallbackTemplate_ThreeSheetsCodesAndSanitizedNames` | `go test -race -count=1 -run '^TestFallbackTemplate_ThreeSheetsCodesAndSanitizedNames$' ./internal/modules/order/` | `ok … 2.090s` (lần đầu đỏ vì trang ẩn `_lists` của danh sách chọn Kênh; test sửa để chỉ xét trang hiện) |
| Tệp 5 đơn → tổng 4, created 2, failed 2 (đơn 5 thiếu SKU bỏ qua); đơn 1 hai dòng, `new`, giữ hàng (held 2/2); `[invalid_phone]`, `[unknown_sku]`; đơn 3 lỗi giữa, đơn 4 vẫn tạo (HT04); nguồn `fallback`; ghi chú nội bộ; đơn 4 `needsTrackingCode`; payload lệnh chỉ `importId`; dòng kết quả, bản nhập, payload, audit không có SĐT/tên/địa chỉ thử | `TestFallbackImport_FiveOrders` | `go test -race -count=1 -run '^(TestFallbackTemplate_…|TestFallbackImport_FiveOrders|_RowChecks|_SameFileAndCopiedOrders|_LastUnitAndNotSellable|_RerunAfterCrash|_SystemSourceCreatedOnce|_SystemSourceNameTaken|_SystemSourceRenamedInactive|_NoDeadlockWithManualOrders)$' ./internal/modules/order/` (đủ tên, sau gộp main và sau khi sửa cổng tĩnh) | `ok … 18.324s` |
| Kiểm từng đơn: số lượng 0/100, phí âm, giảm dòng > giá × SL, kênh lạ, thiếu tên, thiếu địa chỉ, dòng có SKU mà không Mã dòng; đơn hợp lệ ghi chú chênh COD và giá | `TestFallbackImport_RowChecks` | như trên | `ok` |
| Nhập lại cùng tệp → `FallbackImportExistsError` (bản cũ); chép đơn 1 và 4 sang tệp khác → duplicate 2, không đơn mới, held giữ 2; đơn đã sửa sau khi nhập vẫn duplicate (QĐ-268-9) | `TestFallbackImport_SameFileAndCopiedOrders` | như trên | `ok` |
| Hai đơn tranh chiếc cuối (tồn 1) → 1 tạo, 1 `out_of_stock` kèm `variant_id` (DH08); biến thể ngừng bán → `not_sellable` | `TestFallbackImport_LastUnitAndNotSellable` | như trên | `ok` |
| Chết sau đơn 1 (lỗi ở móc afterOrder), chạy lại → 2 đơn, kết quả như chạy một lần; chạy lại bản đã xong không tạo thêm; ngân sách nhỏ → not_sent từng lượt rồi xong cùng kết quả | `TestFallbackImport_RerunAfterCrash` | như trên | `ok` |
| Nguồn "Dự phòng" D4-1: (1) tạo đúng một, lô sau không thêm, 1 audit; (2) trùng tên nhân viên → "Dự phòng (hệ thống)", có cả hai → "(hệ thống 2)", dòng nhân viên giữ key rỗng; (3)+(4) đổi tên + tắt → lô sau dùng đúng dòng, `warnings = {fallback_source_inactive}`, nguồn giữ tắt | `TestFallbackImport_SystemSourceCreatedOnce`, `TestFallbackImport_SystemSourceNameTaken`, `TestFallbackImport_SystemSourceRenamedInactive` | như trên | `ok` |
| C17: 10 vòng × lô 100 đơn song song 20 đơn tay cùng 5 SĐT → không lỗi, `pg_stat_database.deadlocks` không đổi; trong lúc lô chạy `FOR NO KEY UPDATE NOWAIT` dòng bản nhập không bị chặn | `TestFallbackImport_NoDeadlockWithManualOrders` | `go test -race -count=1 -run '^TestFallbackImport_NoDeadlockWithManualOrders$' ./internal/modules/order/` | `ok … 20.565s`; kiểm ngược: tạm đổi sang `FOR UPDATE NOWAIT` → đỏ `could not obtain lock on row in relation "fallback_imports" (SQLSTATE 55P03)`, rồi đổi lại |
| API: mẫu 200 `.xlsx`, `Content-Disposition` `don-du-phong-<yyyymmdd>.xlsx`; tạo 202 queued + 1 lệnh + audit `order.fallback_import.create`; cùng tệp → 409 `import_exists`, `existingId`, thân đúng 3 trường; đọc 200; tenant khác 404; tệp thiếu cột → 400 `invalid_input` | `TestFallbackAPI_TemplateImportAndConflict` | `go test -race -count=1 -run '^(TestFallbackAPI_TemplateImportAndConflict|TestM7Contract_StatusCodes|TestDomainErrorSnapshot.*)$' ./internal/httpapi/` | `ok … 2.586s` |
| Ba operation không còn 501 (xóa khỏi `m7_pending.txt`); bảng lỗi `order.ErrFallbackImportExists` → 409 `import_exists` | `TestM7Contract_StatusCodes`, `TestDomainErrorSnapshot*` | như trên | `ok` |
| Mục đích tệp R5: `platform.file_purposes` có `order_fallback_import` (`private`), khớp sổ Go | `TestPurposes_GoMatchesTable`; test mục đích của conversation | `go test -race -count=1 -run '^TestPurposes_GoMatchesTable$' ./internal/platform/files/`; `go test -count=1 -run Purpose ./internal/modules/conversation/` | `ok … 2.065s`; `ok … 0.787s` |
| Build, vet sau gộp main | — | `go build ./... && go vet ./cmd/crm/ ./internal/modules/order/ ./internal/httpapi/ ./internal/platform/files/ ./internal/modules/conversation/` | không lỗi |
| Cổng tĩnh + test gói bị ảnh hưởng (race: cmd/crm, httpapi, conversation, order + gói con, files; thường: mọi gói phụ thuộc vì có migration mới) | ci-task | `scripts/agent/ci-task.sh` (lần 3) | `REMOTE-TEST XANH https://github.com/quyenld37/elimaz-crm/actions/runs/46198070932`; `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh 40df17fc…)`; static + test (1)–(6) success |

### Commit 2 (mô hình đe dọa M7 B6, `docs/threat-model-m7.md` dòng 148–149: hai test "(thêm)" giao cho Task 268, phát hiện sau commit 1)

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Tệp đơn dự phòng không nằm lại mãi: giữ `FallbackFileRetention` (30 ngày) từ lúc lô kết thúc; trước hạn lượt dọn không chạm; sau hạn `files.MarkDeleted` đúng 1 tệp; lượt sau không đánh dấu lại; tệp của lô queued không bị chạm | `TestFallbackImport_FileExpiresAfterRetention` | `go test -race -count=1 -run '^(TestFallbackTemplate_ThreeSheetsCodesAndSanitizedNames|TestFallbackImport_.*)$' ./internal/modules/order/` | `ok … 18.745s` (mọi test của task) |
| Mẫu: trang "Đơn" chỉ có Mã dòng, mọi ô khác trống; không trang nào chứa tên, SĐT, địa chỉ của khách và đơn đã có trong tenant | `TestFallbackTemplate_ThreeSheetsCodesAndSanitizedNames` (thêm khách + đơn "Khách Mẫu Thử" trước khi dựng mẫu; `checkOrderSheet`, `sheetWith`) | như trên | `ok` |
| Nối dọn: `m7Parts.Cleanups` → `cleanup.RegisterTenantCleanup` (lịch `platform.cleanup_tenant`) | build | `go build -o /dev/null ./cmd/crm/ && go vet ./cmd/crm/` | không lỗi |
| Cổng tĩnh + test gói bị ảnh hưởng | ci-task | `scripts/agent/ci-task.sh` (lần 5; lần 4 đỏ gocognit của test mẫu → tách `checkOrderSheet`) | `REMOTE-TEST XANH https://github.com/quyenld37/elimaz-crm/actions/runs/46200132388`; `CI-TASK XANH` |

## E2E viết sẵn, chưa chạy

(không có — kế hoạch không có e2e cho task này)

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Việc nền là lệnh `commands` (QĐ-268-2) thay cho `queue.Handler` của khung Task 260: `FallbackImportJobs` → `FallbackImportCommands`, `FallbackImportDeps` bỏ `Queue`, thêm `Writer`, `Audit`; `m7Parts.Commands`; `wireM7` nhận sổ sự kiện và bus; `newCommands` nhận phần M7.
- `SourceByKey` đã có (`settings_defaults.go`, trả mã) — dùng lại, không viết hàm mới; trạng thái bật đọc bằng `TrafficSourceActive`.
- Test C17 khóa dòng bản nhập bằng `FOR NO KEY UPDATE NOWAIT` thay cho `FOR UPDATE NOWAIT` của kế hoạch: khóa ngoại `fallback_import_rows → fallback_imports` lấy `FOR KEY SHARE` trên dòng cha (xung đột với `FOR UPDATE`, không xung đột với `FOR NO KEY UPDATE` — khóa mà câu `UPDATE` bộ đếm thật sự lấy). Đã kiểm ngược (đỏ 55P03 với `FOR UPDATE`). Giữ khóa ngoại vì toàn vẹn dữ liệu.
- Thêm cột `variant_id` (biến thể thiếu hàng), `needs_tracking_code` (hợp đồng `needsTrackingCode`), `created_at` vào `ord.fallback_import_rows`; CHECK `(outcome = 'error') = (order_id IS NULL)`.
- Mã lỗi thêm ngoài kế hoạch: `missing_name`, `missing_address`, `missing_row_code`, `invalid_cell` (ô công thức, quá dài), `order_rejected` (QĐ-268-10); `warnings` thêm `file_unreadable`, `import_abandoned` khi lô failed.
- Thứ tự viết: test và mã viết trong cùng lượt; không có lần chạy "đỏ vì chưa có mã" riêng (các lần đỏ thật: trang ẩn `_lists`, hai ca sai của test `SameFile…`, `Rerun…` rồi sửa test).
- ci-task lần 1 bị dừng ở hạn 10 phút của lệnh nền trên máy (lỗi của tôi khi gọi, lượt từ xa bị hủy theo); lượt đó có 3 test EXPLAIN của `reporting` hết giờ câu lệnh khi nạp dữ liệu lớn (Task 243), chạy riêng trên máy thì qua (`TestCarriersExplainNoSeqScan` ok 24 s) → coi là runner quá tải; chạy lại ci-task.
- ci-task lần 2 đỏ ở cổng tĩnh, đã sửa: `ListFallbackImportRows` thiếu điều kiện người bán trên `ord.orders` (TestSellerFilterProductCode, ADR-29) → thêm `o.seller_id = @seller_id` (người bán mặc định); savepoint tự mở bằng `tx.Begin` (TestTxUsageProductCode) → `db.Savepoint`; gocognit > 20 ở `Execute`, `begin`, `checkFallbackOrder` và ba test → tách hàm (`load`, `process`, `loadRunTables`, `checkFallbackHead`; test nguồn tách thành ba test; `checkNoRecipientData`, `deadlockRound`, `manualOrder`); wrapcheck ở helper test; 4 mã lặp jscpd → `db.NullUUID`, `orderEnv.get`, `recordAudit`, helper `uploadXlsx` dùng chung với `uploadCount`.
- Commit 2 (mô hình đe dọa B6): hạn giữ tệp tính từ `finished_at` của lô (30 ngày, `FallbackFileRetention`) thay cho cột/`expires_at` trên tệp mà mô hình đề xuất — migration 0710 đã commit (không sửa), `files` chưa có hàm đặt hạn cho tệp đã có; câu mới `FallbackImportFilesToExpire`, hàm dọn `order.FallbackFilesCleanup` (đánh dấu xóa qua `files.MarkDeleted`, đối tượng trên kho do việc dọn của files), nối ở `wire_m7.go` (`m7Parts.Cleanups`) và `main.go` (`RegisterTenantCleanup`). Lô `failed` cũng hết hạn như `done`. Không phân trang (vài lô mỗi sự cố).

## Việc phát hiện thêm

- (Reviewer) Bản nhập `failed` (`import_abandoned`, `file_unreadable`) không nhập lại được cùng tệp: unique `(tenant_id, file_sha256)` trả 409 `import_exists`. Nhân viên phải sửa một ô để đổi mã băm (vẫn an toàn: khóa theo Mã dòng chặn trùng đơn). Màn Task 274 nên hướng dẫn, hoặc một task sau cho phép nhập lại khi bản cũ `failed`.
- (Reviewer) Mã dòng do nhân viên tự gõ (vd "1", "2") ở hai ngày khác nhau trùng khóa → đơn sau thành `duplicate` của đơn cũ, không tạo. Đúng thiết kế kế hoạch; trang "Hướng dẫn" của mẫu đã dặn không tự đặt mã. Cần nói rõ khi hướng dẫn nhân viên (sổ tay Task 276).
- (Reviewer commit 2) `files.MarkDeleted` chỉ đặt `deleted_at`; xóa đối tượng thật trên kho phụ thuộc việc dọn Q16 của `files` (chung với tệp xuất M6, lịch sử hội thoại) — reviewer chưa thấy câu dọn đối tượng nào; mục tiêu "tệp không nằm lại trên kho" chỉ đủ khi Q16 chạy thật. Việc nền tảng, ngoài Task 268.
- (Reviewer commit 2) `FallbackFilesCleanup` đọc lại mọi lô đã kết thúc mỗi lượt dọn (5 phút/tenant); không đáng kể với vài lô, nếu nhiều thì lọc tệp đã xóa ngay trong câu.
- (Reviewer) `OnTerminal` đặt `failed` cả khi lệnh thành `in_doubt`; với `LeaseRetry` và Execute không trả lỗi ngoài móc test, trường hợp này hiện không xảy ra.

## Reviewer

Commit 2 — Kết luận: ĐẠT (agent reviewer, phần đã stage sau ci-task xanh run 46200132388). Phát hiện phải sửa: không có. Ghi chú: (1) mục Ảnh hưởng thiếu ký hiệu của commit 2 — đã thêm; (2) chép kết luận — đây; (3) hàm dọn đọc lại mọi lô đã kết thúc mỗi lượt (không đáng kể với vài lô) và (4) xóa đối tượng thật trên kho phụ thuộc việc dọn Q16 của files — ghi ở "Việc phát hiện thêm"; (5) lô `failed` hết hạn không có ca test riêng (câu SQL đã gồm, quyết định đã ghi).

Commit 1 — Kết luận: ĐẠT (agent reviewer, trên phần đã stage sau ci-task xanh run 46198070932). Phát hiện phải sửa: không có. Ghi chú không bắt buộc: (1) các QĐ và lệch kế hoạch hợp lý (lệnh `commands`, giá CRM, `FOR NO KEY UPDATE` trong test C17 đã kiểm ngược); (2) bản nhập failed không nhập lại cùng tệp; (3) Mã dòng tự gõ trùng giữa các ngày; (4) tệp task: bỏ `SourceByKey` khỏi "viết mới", sửa `main.go:327` → 323 — đã sửa; (5) `OnTerminal` với `in_doubt` — (2), (3), (5) ghi ở "Việc phát hiện thêm".

## Gộp vào main

- Gộp `task-268` (6e123e3f) vào main 0bf67818 (sau Task 267, 536, 530). Trước khi merge: xóa tệp mẫu chưa theo dõi `docs/tasks/task-268.md` do `new-task.sh` tạo (bản thật nằm trên nhánh).
- Xung đột duy nhất: `tests/arch/testdata/m7_pending.txt` — main (Task 267) đã bỏ `goLivePage`, `pageBackToReadOnly`; nhánh bỏ `getFallbackTemplate`, `createFallbackImport`, `getFallbackImport`. Giải: bỏ cả năm dòng (cả năm operation đã có mã thật, có trong `openapi.yaml`). Các tệp chung khác (`main.go`, `wire_m7.go`, `errors*.go`, `errors_snapshot_test.go`, `models.go` sinh) tự gộp, không xung đột.
- Bằng chứng: `go build ./...` và `go vet ./cmd/crm ./internal/httpapi/... ./internal/modules/order/... ./tests/arch/...` → BUILD_VET_OK; `make gen` → không chênh với mã sinh đã gộp; `CRM_CI_POOL_SLOTS=vps=0 CRM_CI_LABEL=integrate-main-268 scripts/ci/merge-test.sh 96a8e373 HEAD` (gói: cmd/crm, internal/httpapi, modules/order, modules/conversation, platform/files, tests/arch; -race: httpapi, order, conversation, files) → run 46201354517, cổng tĩnh + 6 phần test success, `MERGE-TEST XANH (github)`, 44 phút máy. Không có test chập chờn.

Gộp vào main — Kết luận reviewer: ĐẠT (agent reviewer trên phần đã stage của merge). Phát hiện phải sửa: không có. Đã soát: pending list khớp handler thật (`handlers_channel_golive.go`, `handlers_order_fallback.go`); `main.go`/`wire_m7.go`/`modules.go` không mất đăng ký (`M7.Cleanups` → `RegisterTenantCleanup`, `CountImportJobs` của Task 263 còn); `errorMapping` đúng thứ tự, không trùng const với Task 267; snapshot lỗi có đủ hai bên; 0710 không trùng số (goose cho phép ngoài thứ tự). Ghi chú: sau tree 96a8e373 chỉ stage thêm tệp task này (tài liệu).
