# Task 608 — transaction READ ONLY thật cho đường đọc

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m6-bao-cao.md` (việc sau của Task 597, QĐ-597-6, `docs/tasks/task-597.md`; brief điều phối M6 27/11 "TASK 608"). Loại việc (quy trình mục 3): A. Điều kiện "M1–M5 đóng" của M6 được chủ shop miễn 27/11.

Yêu cầu (brief): nền tảng thêm transaction READ ONLY thật (`db.TxOptions` → `BEGIN … READ ONLY`) và dùng cho các đường đọc (`readAsDefaultSeller`, các route GET); test chứng minh câu ghi trong tx chỉ đọc bị PostgreSQL từ chối; không đổi hành vi các route ghi; đo không chậm hơn.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): `db.TxOptions` thêm trường `ReadOnly bool` (chỉ thêm, giá trị không = như cũ; mọi literal có tên trường nên không gãy chỗ nào); thêm biến `db.TxAPIRead` (mới, chưa ai dùng). Không đổi chữ ký hàm nào. `db.RetryTx`/`runOnce` truyền `pgx.TxOptions{AccessMode: pgx.ReadOnly}` khi `ReadOnly`.
- Gói phụ thuộc ngược (go list): 44 gói nhập `internal/platform/db` (mọi module); chỉ build/test lại vì kiểu thêm trường. Hành vi chỉ đổi ở `internal/httpapi`: bốn helper đọc `catalogRead` (handlers_catalog.go), `inventoryRead` (handlers_inventory.go), `readAsDefaultSeller` (handlers_catalog.go; qua đó cả `campaignRead`, `sellerRead`, `scopedListRead`, `readOrders`, `bestSellerExtras`) và các handler GET mở `tenancy.WithTenant` trực tiếp: `GetBanners`, `GetLooks`, `GetFile`, `ListLostFiles`, `ListStaff`, `roles` (listRoles), `ListJobs`, `GetPresence`, `GetLaunchReadiness`, `getReportRun`, `listReportRuns`, `ListServiceKeys`; thêm hai POST xem trước tự ghi "không ghi gì" `PreviewBanners`, `PreviewLooks`. ~150 chỗ gọi helper, rà bằng script (enclosing func → method trong openapi.yaml): mọi chỗ là GET, trừ `ExchangeFacebookOAuth`, `ConnectFacebookPage` (POST) dùng `inventoryRead` chỉ cho bước đọc `channel.CheckOAuthState`/`OAuthUserToken` (chỉ SELECT) trước khi gọi Meta — bước ghi của chúng đi `refusableWrite`/`channelChange`, không đổi.
- GIỮ đọc-ghi (có ghi ẩn trong đường GET): `reportRunFile` (`reporting.FileLink` ghi audit tải tệp, exports.go) — không đổi. Đường ghi `WriteTx`/`refusableWrite` (idempotency.go) không đổi.
- Operation OpenAPI bị chạm, oasdiff: không đổi hợp đồng. Lỗi mới có thể có: câu ghi lỡ chạy trong tx chỉ đọc → SQLSTATE 25006, không phải lỗi tạm thời → 500 như mọi lỗi lạ (không thêm mã lỗi).
- Chỗ dùng trên màn hình: không.
- Câu sqlc, bảng, pha migration: không.
- Test sẽ chạy: `go test -race -count=1 -run '^TestRetryTxReadOnly' ./internal/platform/db/`; `go test -race -count=1 -run '^TestReadHelpersRunReadOnly$' ./internal/httpapi/`; đo `BenchmarkRetryTxReadOnly` (db). Cả gói `internal/platform/db`, `internal/httpapi` (vùng rủi ro cao `platform/db`) và gói phụ thuộc chạy ở ci-task — bộ test httpapi chạy mọi route GET qua tx chỉ đọc nên lộ mọi câu ghi ẩn (25006 → 500).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` mục `db` (`RetryTx`, `TxOptions`, `TxAPI`…), `tenancy.WithTenant`; tìm "ReadOnly", "read only", "AccessMode" trong `internal/`: chưa có.
- Dùng lại / viết mới vì: dùng lại `RetryTx`/`WithTenant` và `pgx.TxOptions.AccessMode` của pgx (đã có trong ADR-44), chỉ thêm một trường cờ và một bộ `TxAPIRead` cạnh `TxAPI`. Không viết helper mới ở httpapi: đổi bộ giới hạn ở đúng các helper đọc sẵn có.

## Soát thiết kế

- 5.1–5.6, 5.8, 5.10, 5.11 không áp dụng: không thêm dữ liệu, không đổi đường ghi, không gọi ngoài, không thư viện mới. 5.7 vẫn trong `tenancy.WithTenant` (set_config được phép trong tx chỉ đọc). 5.9 đường ghi giữ nguyên `WriteTx` có khóa chống trùng. 5.12 theo mẫu `db`: test trên PostgreSQL thật.
- 6.1–6.3, 6.6–6.8, 6.10, 6.11 không áp dụng: chỉ đọc. 6.4 `RetryTx` giữ nguyên: 25006 không phải lỗi tạm, không chạy lại (test). 6.5 mức cách ly giữ READ COMMITTED, chỉ thêm `READ ONLY` vào cùng câu `BEGIN` (pgx gửi `begin isolation level read committed read only`, không thêm lượt đi về). 6.9 giới hạn thời gian giống `TxAPI` (1 s khóa, 5 s câu). 6.12 không chạm dữ liệu cá nhân. 6.13 quyền không đổi; thêm lớp phòng thủ: đường đọc lỡ có câu ghi thì database từ chối thay vì ghi.
- `ReadOnly` không kế thừa từ `DefaultTx` của pool (khác các trường thời gian): một pool đặt mặc định chỉ đọc sẽ không có cách tắt cho đường ghi; muốn chỉ đọc phải ghi rõ ở bên gọi.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| `TxOptions.ReadOnly`/`TxAPIRead` mở tx READ ONLY thật: `transaction_read_only = on`, READ COMMITTED, lock 1s/statement 5s, `app.tenant_id` vẫn đặt; INSERT bị PostgreSQL từ chối 25006; không chạy lại (fn gọi 1 lần, không ErrRetryLater); 0 dòng ghi; TxAPI ngay sau trên cùng kết nối vẫn ghi được (`off`) | `TestRetryTxReadOnlyRejectsWrites` | `go test -race -count=1 -run '^(TestRetryTxReadOnlyRejectsWrites\|TestRetryTxReadOnlyRejectsUpdateDeleteLock\|TestRetryTxReadOnlyNotInheritedFromPool\|TestRetryTxUsesPoolDefaultsSettingsAndReadCommitted)$' ./internal/platform/db/` | `ok elimaz.com.vn/crm/internal/platform/db 2.659s` |
| UPDATE, DELETE, `SELECT … FOR UPDATE` trong tx chỉ đọc → 25006, bảng không đổi (2 dòng, tổng 0) | `TestRetryTxReadOnlyRejectsUpdateDeleteLock` | như trên | qua |
| ReadOnly không kế thừa từ DefaultTx của pool; bên gọi đặt thì chỉ đọc | `TestRetryTxReadOnlyNotInheritedFromPool` (2 ca con) | như trên | qua (2 ca con: pool chỉ đọc + tx thường → off; pool thường + tx ReadOnly → on) |
| Helper đọc của httpapi (`catalogRead`, `inventoryRead`, `readAsDefaultSeller`, `sellerRead`, `campaignRead`) chạy tx chỉ đọc có app.tenant_id; câu ghi → 25006, 0 dòng | `TestReadHelpersRunReadOnly` (5 ca con) | `go test -race -count=1 -run '^TestReadHelpersRunReadOnly$' ./internal/httpapi/` | Trước khi đổi helper: ĐỎ (`transaction_read_only = "off"`, ghi được 1 thẻ, 23505 thay vì 25006). Sau: `ok elimaz.com.vn/crm/internal/httpapi 2.347s` |
| Route ghi không đổi hành vi; mọi route GET không có câu ghi ẩn | cả gói `internal/httpapi`, `internal/platform/db` (-race) + gói phụ thuộc | ci-task (bể GitHub) | `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh 30187ebc…)`; `REMOTE-TEST XANH https://github.com/quyenld37/elimaz-crm/actions/runs/46345494732` — static success, test (1)–(6) success (race: httpapi, platform/db; plain: các gói phụ thuộc). Sau lượt này chỉ sửa chú thích `tx.go` (bỏ "NOTIFY", theo reviewer; đã thử: `BEGIN READ ONLY; NOTIFY …; SELECT pg_notify(…)` chạy được), build + vet gói db qua |
| Đo không chậm hơn | `BenchmarkRetryTxReadOnly` (SELECT 1 trong một tx, 1 kết nối, PostgreSQL chung 5600) | `db.test -test.run '^$' -test.bench RetryTxReadOnly -test.benchtime=3000x` × 5 vòng xen kẽ | ns/op TxAPI: 1326259, 1101107, 898466, 1040283, 883752 (TB ≈ 1,05 ms); TxAPIRead: 954448, 927625, 839009, 1079264, 926540 (TB ≈ 0,95 ms). Không chậm hơn (READ ONLY đi cùng câu BEGIN) |

## Quyết định thay chủ shop

- QĐ-608-1 Phạm vi "các route GET": đổi sang `db.TxAPIRead` mọi transaction do lớp HTTP mở cho route GET (bốn helper đọc + 12 handler GET mở `WithTenant` trực tiếp) và hai POST xem trước không ghi (`PreviewBanners`, `PreviewLooks`). Route GET mà module tự mở transaction bên trong (nhận `*db.DB`) chưa đổi — xem "Việc phát hiện thêm". Phương án khác: ép chỉ đọc ở middleware cho mọi GET (không làm được: transaction mở trong handler/module, không ở middleware).
- QĐ-608-2 `reportRunFile` (GET tải tệp của lần chạy báo cáo) GIỮ transaction đọc-ghi vì `reporting.FileLink` ghi audit tải tệp — ghi audit khi tải tệp là hành vi đúng spec, không bỏ.
- QĐ-608-3 Câu ghi lỡ chạy trong tx chỉ đọc trả 25006 → 500 như lỗi lạ (không thêm mã lỗi API): đây là lỗi lập trình, không phải lỗi người dùng.
- QĐ-608-4 `ReadOnly` không kế thừa từ `DefaultTx` của pool (tránh khóa ngầm đường ghi).

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Helper `wantShow` (db_test.go) thêm cho test mới để không lặp vòng kiểm SHOW của `retry_test.go` (jscpd); `retry_test.go` giữ nguyên (test-guard đếm câu kiểm theo tệp).
- ci-task chạy 4 lượt: lượt 1 bị dừng ở giới hạn 10 phút của lệnh nền (run bị hủy), lượt 2 đỏ cổng tĩnh (gocognit, nolintlint, jscpd ở test mới; 6/6 phần test xanh), lượt 3 đỏ test-guard (đã trả retry_test.go về nguyên bản; 6/6 phần test xanh), lượt 4 là lượt cuối.

## Việc phát hiện thêm

- Các route GET mà handler gọi hàm module tự mở transaction (`tenancy.WithTenant(ctx, d, …, db.TxAPI)` bên trong module, vd `internal/httpapi/web/*.go`, các module nhận `*db.DB`) chưa chạy READ ONLY. Muốn phủ hết cần task riêng rà từng hàm đọc của module (đổi sang `db.TxAPIRead`).
- `reportRunFile` (GET tải tệp của lần chạy) ghi audit trong một GET: đúng nghiệp vụ, ghi lại để task sau không đổi nhầm sang chỉ đọc.

## Reviewer

Kết luận: ĐẠT (lượt 1, `git diff --cached` đủ 17 tệp). Không có phát hiện phải sửa. Reviewer đã rà ~140 chỗ gọi helper đọc theo hàm bao ngoài (mọi chỗ là GET, trừ ExchangeFacebookOAuth/ConnectFacebookPage chỉ SELECT ở bước đọc), các hàm module của 12 handler GET trực tiếp (không INSERT/UPDATE/audit/khóa dòng), `reportRunFile` giữ đọc-ghi đúng QĐ-608-2. Hai ghi chú không bắt buộc đã làm: (1) điền kết quả ci-task thật vào bảng bằng chứng; (2) chú thích `tx.go` sai về NOTIFY → đã sửa (thử thật trên PostgreSQL 5600: NOTIFY/pg_notify chạy được trong tx READ ONLY). 

Lượt 2 (sau khi sửa chú thích `tx.go` và điền kết quả ci-task): ĐẠT. Không có phát hiện phải sửa. Chú thích `TxOptions` đúng với hành vi PostgreSQL và với mã (`withDefaults` không động tới `ReadOnly`). 12 handler GET, 2 POST xem trước và 3 helper đọc khớp mục Ảnh hưởng. Bảng bằng chứng khớp test. Không có test nào bị xóa hay nới.
