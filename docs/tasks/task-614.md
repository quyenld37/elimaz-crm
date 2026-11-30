# Task 614 — báo động nhầm Gửi không cấn trừ

Kế hoạch: task sửa sau Task 524 (`docs/tasks/task-524.md`, mục "Việc phát hiện thêm" dòng 1), giao qua ghi chú điều
phối M6 (`../../docs/superpowers/plans/2026-11-18-crm-m6-bao-cao.md`); không có mục riêng trong tệp kế hoạch. Điều kiện
"M1–M5 đóng" của M6-00 được chủ shop miễn 27/11. Loại việc (quy trình mục 3): A (tiền).

Vấn đề: nhân viên tích "Gửi không cấn trừ" (`skipExchangeCredit`, Task 524) khi consumer `cash_refunds` chỉ chậm (chưa
chết). Khi consumer chạy tới `order.created` của đơn đổi, đơn đã có vận đơn → `ErrCODLockedByShipment` bọc
`queue.ErrPermanent` → việc dead + cảnh báo dead, dù đây là lựa chọn có chủ ý và tiền vẫn đúng (phần món trả thành
nghĩa vụ hoàn exchange khi kho nhận). Sửa: ghi dấu "bỏ qua có chủ ý" gắn với vận đơn; consumer gặp vận đơn hiện hành
có dấu thì xong êm; không dấu (đường gửi khác, lỗi) vẫn dead + cảnh báo như cũ. Luật chặn gửi hãng (`CreditPending`)
không đổi.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): chỉ thêm `cash.RecordExchangeCreditSkip(ctx, tx, orderID,
  shipmentID, actorID) (bool, error)` (1 chỗ gọi: `httpapi/handlers_shipment.go` nhánh `skip`); bên trong
  `refunds.RecordSkip`. `cash.ExchangeCreditPending` (1 chỗ gọi + 2 test) không đổi chữ ký, không đổi luật.
  `refunds.Consumer.applyCredit`, `creditReplacement` (không xuất) đổi hành vi ca "đã gửi hãng".
- Gói phụ thuộc ngược (go list): `cash` ← `cmd/crm`, `internal/httpapi`, `internal/testkit/codtest`. `cash` là vùng
  rủi ro cao → ci-task chạy cả bộ `cash`.
- Operation OpenAPI bị chạm, oasdiff: không đổi hợp đồng (`createShipment` giữ thân, mã lỗi như Task 524).
- Chỗ dùng trên màn hình: không đổi (ô "Gửi không cấn trừ" của `ShippingPanel` giữ nguyên).
- Câu sqlc, bảng, pha migration: bảng mới `cash.exchange_credit_skips` (migration `0333_cash_exchange_credit_skips.sql`,
  dải M3 của cash; đã kiểm số trống ở main và mọi nhánh, worktree task-*: 0332 là số cuối của dải 03xx). Pha mở rộng
  (chỉ thêm bảng, RLS, quyền SELECT, INSERT cho crm_app). Câu mới trong `queries/cash/exchange.sql`:
  `InsertExchangeCreditSkip` (ON CONFLICT DO NOTHING), `ExchangeCreditSkipped`. `docs/views.md`: dòng khóa ngoại mới.
- Test sẽ chạy: `go test -race -run` các test mới/sửa ở `internal/modules/cash` (exchange_skip_test,
  exchange_credit_test `TestExchangeCredit_ShippedBeforeConsumer`), `internal/httpapi`
  (`TestCreateShipmentAPI_ExchangeCreditPending`); cả gói ở ci-task.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (không có gì về cấn
  trừ); trong cash: `refunds.CreditPending`, `creditDue`, `applyCredit`, `ErrCODLockedByShipment`; audit
  `identity.audit_logs` (đã có cờ `skipExchangeCredit` nhưng là bảng của identity, cash không đọc); `order.LockSnapshot`
  (`CurrentShipmentID`).
- Dùng lại / viết mới vì: `RecordSkip` dùng lại `CreditPending` (ghi dấu chỉ khi đơn thật sự còn phải cấn trừ, cùng
  luật); consumer dùng `snap.CurrentShipmentID` đã có. Bảng mới vì không có chỗ nào của cash ghi được "nhân viên chọn
  gửi không cấn trừ cho vận đơn này" (audit thuộc identity; phiếu thu số 0 sẽ làm sai tổng và luật phiếu).

## Soát thiết kế

- 5.1 chủ dữ liệu: dấu bỏ qua là dữ liệu tiền của `cash` (bảng `cash.exchange_credit_skips`), luật đặt trong
  `cash/internal/refunds`.
- 5.2 không ghi bảng module khác: httpapi gọi public API `cash.RecordExchangeCreditSkip`; cash chỉ ghi bảng của nó.
- 5.3 đọc qua view: đọc phiếu đổi qua `ord.returns_v`, vận đơn hiện hành qua `order.LockSnapshot`; khóa ngoại tới
  `ord.orders`, `ord.returns`, `fulfillment.shipments` ghi vào `docs/views.md` (ADR-27 mục 4).
- 5.4 nguyên tử: dấu ghi trong cùng transaction của `createShipment`, sau `Ship` (vận đơn có, đơn đã khóa); tx lùi thì
  dấu lùi theo.
- 5.5 việc sau commit: consumer `cash_refunds` đọc dấu dưới khóa đơn; không thêm việc nền.
- 5.6 gọi ra ngoài: không đổi.
- 5.7 tenant: bảng có `tenant_id`, RLS `platform.enable_tenant_rls`; câu chạy trong WriteTx / tx consumer có tenant.
- 5.8 HTTP mỏng: handler chỉ gọi `cash.RecordExchangeCreditSkip`; không mã lỗi mới.
- 5.9 đường ghi: `createShipment` có Idempotency-Key; gửi lại cùng khóa trả kết quả đã lưu (không chạy lại). Chạy lại
  của RetryTx: chèn ON CONFLICT DO NOTHING theo khóa (tenant, vận đơn) → đúng một dấu.
- 5.10 Valkey: không áp dụng. 5.11 thư viện: không thêm. 5.12 module mẫu: sentinel, sqlc, test PostgreSQL thật.
- 6.1 đồng thời: gửi hãng và consumer cùng khóa đơn (ADR-46 nhóm 7) → nối tiếp. Consumer trước: có phiếu cấn trừ, lúc
  gửi `CreditPending` false → không ghi dấu (COD sau cấn trừ). Gửi trước: dấu ghi cùng vận đơn; consumer sau thấy vận
  đơn hiện hành có dấu → xong êm. Test song song N gửi có cờ + N giao order.created: consumer không lỗi lần nào; mỗi kết
  cục đúng một trong hai (cấn trừ và COD 2.951, không dấu; hoặc không phiếu, COD đủ, đúng một dấu).
- 6.2 gửi lại: cùng khóa → idempotency trả kết quả cũ, một vận đơn, một dấu (test httpapi).
- 6.3 thứ tự khóa: không thêm khóa (đọc/chèn bảng mới dưới khóa đơn đã giữ).
- 6.4 lỗi tạm: hàm không giữ biến ngoài; chèn chạy lại được.
- 6.5 cách ly: READ COMMITTED + khóa dòng đơn; dấu commit cùng vận đơn nên consumer thấy cả hai hoặc không cái nào.
- 6.6 việc nền lỗi: vận đơn KHÔNG có dấu (đường khác ghi vận đơn, ví dụ tự gửi khi tắt luật D7) vẫn dead + cảnh báo như
  cũ; vận đơn có dấu bị gỡ (hủy) thì dấu không còn áp (so theo vận đơn hiện hành) → consumer cấn trừ bình thường.
- 6.7, 6.8, 6.9: không áp dụng (không gọi ngoài, không treo mới).
- 6.10 tiền: không ghi tiền mới; đường tiền như Task 116/524 (không cấn trừ → nghĩa vụ exchange đủ tiền hoàn khi kho
  nhận). Bảng dấu chỉ ghi thêm (không UPDATE, DELETE).
- 6.11 quy luật: bất biến "đã gửi hãng mà chưa cấn trừ ⇒ có dấu bỏ qua có chủ ý, hoặc báo động" có test.
- 6.12 dữ liệu cá nhân: chỉ mã đơn, phiếu, vận đơn, người dùng; không log thêm.
- 6.13 quyền: dấu chỉ ghi qua `createShipment` (quyền `fulfillment.ship` như Task 524); không đường đọc API mới.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Tái hiện báo động nhầm: gửi có cờ bỏ qua trước khi consumer chạy → consumer trả lỗi vĩnh viễn (dead + cảnh báo) | `TestExchangeCreditSkip_SlowConsumer` khi tạm tắt nhánh `errSkippedByStaff` của `creditReplacement` | `go test -count=1 -run '^(TestExchangeCreditSkip_SlowConsumer\|TestExchangeCreditSkip_ConcurrentShipAndCredit)$' ./internal/modules/cash/` | `FAIL … consumer tới sau khi gửi có chủ ý: … cash: đơn đã gửi hãng, không ghi phiếu làm đổi COD: permanent` (đã khôi phục mã) |
| Sau sửa: consumer tới sau xong êm (giao 2 lần), không phiếu, COD đủ 180.000, đúng một dấu (đúng vận đơn, phiếu đổi, người gửi); kho nhận → nghĩa vụ exchange 177.049 | `TestExchangeCreditSkip_SlowConsumer` | `go test -race -count=1 -run '^(TestExchangeCreditSkip_.*\|TestExchangeCredit_.*\|TestExchangeCreditPending_.*)$' ./internal/modules/cash/` | `ok elimaz.com.vn/crm/internal/modules/cash 5.214s` |
| Vẫn chặn đúng: vận đơn KHÔNG dấu → `ErrCODLockedByShipment` + `ErrPermanent` (báo động như cũ); luật `ExchangeCreditPending` không đổi | `TestExchangeCredit_ShippedBeforeConsumer`, `TestExchangeCreditPending_Rules`, `TestExchangeCreditPending_SettledOrCancelled` (không sửa assertion) | như trên | ok |
| Dấu chỉ ghi khi đơn thật sự còn phải cấn trừ (đã cấn trừ, đơn thường → không dấu); ghi lại cùng vận đơn → một dấu | `TestExchangeCreditSkip_OnlyWhenPending` | như trên | ok |
| Đua lúc CRM chậm: 4 lần gửi có cờ + 4 lần giao order.created song song → consumer không lỗi lần nào; một vận đơn; kết cục (1 phiếu, COD 2.951, 0 dấu) hoặc (0 phiếu, COD 180.000, 1 dấu) | `TestExchangeCreditSkip_ConcurrentShipAndCredit` | như trên | ok |
| Song song của Task 524 giữ nguyên (gom helper `raceShipAndCredit`) | `TestExchangeCreditPending_ConcurrentShipAndCredit` | như trên | ok |
| Bảng mới có trong thứ tự khóa ADR-46; không đoạn lặp mới; số câu kiểm không giảm | `TestLockOrder_M3TablesListed`, jscpd, test-guard (cổng tĩnh) | `scripts/agent/ci-task.sh` | lượt 1 đỏ (jscpd 4 đoạn, ADR-46 thiếu bảng), lượt 2 đỏ (test-guard: câu kiểm dời vào helper `e.t.Errorf` không được đếm) → sửa; lượt 3 `CI-TASK XANH` run 46346286727 (static + test 1–6 success, sau khi gộp main b973630e) |
| API: `skipExchangeCredit` → 202, audit có cờ, đúng một dấu gắn vận đơn trả về; gửi lại cùng Idempotency-Key → 202 cùng vận đơn, vẫn một dấu; 409 khi không cờ như cũ | `TestCreateShipmentAPI_ExchangeCreditPending` | `go test -race -count=1 -run '^(TestCreateShipmentAPI_ExchangeCreditPending\|TestCreateShipmentAPI_VC03)$' ./internal/httpapi/` | `ok elimaz.com.vn/crm/internal/httpapi 3.132s` |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Không có mục kế hoạch riêng; phạm vi theo brief điều phối ("báo động nhầm Gửi không cấn trừ", việc sau Task 524).
  Thêm: ADR-46 nhóm 9 ghi bảng mới (test `TestLockOrder_M3TablesListed`); gom helper `raceShipAndCredit` cho hai test
  song song và `notFoundIsNone` trong `pendingCredit` (jscpd).

## Quyết định thay chủ shop

- **QĐ-614-1 (cách nhận ra "bỏ qua có chủ ý"):** bảng dấu riêng của cash `cash.exchange_credit_skips` gắn vận đơn, ghi
  trong transaction của createShipment khi có cờ và đơn thật sự còn phải cấn trừ; consumer chỉ im lặng khi vận đơn
  HIỆN HÀNH có dấu. Vì sao: giữ báo động cho vận đơn không dấu (đường gửi khác bỏ qua kiểm), không đổi luật chặn tiền,
  không đọc audit của identity; đảo ngược dễ (bỏ câu đọc dấu thì về hành vi cũ; bảng chỉ thêm). Phương án khác: (a)
  consumer luôn bỏ qua êm ca "đã gửi hãng" — đơn giản nhưng mất báo động cho ca bất thường; (b) đọc cờ trong
  `identity.audit_logs` — vượt ranh giới module.
- **QĐ-614-2 (số migration):** 0333 (dải 03xx của cash M3, nối sau 0332; Task 524 gốc là việc M3). Đã kiểm main, mọi
  nhánh và worktree task-*: không ai dùng 0333.

## Việc phát hiện thêm

- Tự gửi hãng (`fulfillment/auto_dispatch_run.go` `ship`) gọi `Service.Ship` không qua kiểm cấn trừ của
  createShipment; đơn đổi bị chặn nhờ luật D7 ("Đơn đổi hàng, trả hàng — làm theo luồng đổi"). Nếu chủ shop tắt D7,
  đơn đổi chưa cấn trừ có thể được tự gửi (khách trả đủ COD, tiền vẫn đúng qua nghĩa vụ exchange) và consumer sẽ báo
  động (vận đơn không dấu) — đúng là bất thường, nhưng nên cân nhắc cho tự gửi cũng kiểm `ExchangeCreditPending`.

## Reviewer

Kết luận: ĐẠT (lượt 1, trên bản đã gộp main b973630e).

- Không có phát hiện phải sửa. Reviewer đã đối chiếu consumer (`creditReplacement`, `receivedExchange`, `applyCredit`,
  `lockedByShipment`), `pendingCredit`/`notFoundIsNone` (giữ ba nhánh "không có → false"), `RecordSkip` (chỉ ghi khi
  còn phải cấn trừ và đúng vận đơn hiện hành; ON CONFLICT; Resend giữ mã vận đơn nên dấu vẫn áp), migration 0333 (chỉ
  thêm, RLS, SELECT/INSERT, khóa ngoại ghép tenant), ADR-46 (khóa KEY SHARE của khóa ngoại trên dòng đã khóa, không
  mở vòng chờ), 16 `models.go` chỉ là mã sinh, bảng bằng chứng từng dòng, test-guard (không câu kiểm nào bị bỏ).
- Ghi chú không bắt buộc (không sửa): đầu migration ghi "nhóm 7" (khóa đơn) còn ADR xếp bảng ở nhóm 9 — cả hai đúng;
  tách `pendingCredit` (cấu trúc) nằm cùng commit với thay đổi hành vi — giữ một commit vì phần tách chỉ để jscpd qua và
  đã được review cùng; đường tự gửi hãng không ghi dấu (đã ghi ở Việc phát hiện thêm).

## Gộp vào main

- Nhánh `task-614` (1 commit `3aafc73b`, tách từ `b973630e`) gộp vào main `e8055de0` (sau Task 608, 605, 604, 606, 609).
- Xung đột: không có. Tệp `docs/tasks/task-614.md` do `new-task.sh` tạo (chưa theo dõi) trùng tệp của nhánh: xóa bản
  scaffold, giữ bản của nhánh.
- Migration `0333_cash_exchange_credit_skips.sql`: main không có tệp số 0333, không trùng (migration ngoài thứ tự được
  phép).
- `make gen` trên bản gộp: không chênh (16 `models.go` khớp). `go build ./...`, `go vet ./internal/modules/cash/...
  ./internal/httpapi/`: qua.
- Test từ xa: `merge-test.sh` trên tree `76ba6b5d`, base HEAD, gói: cash, httpapi, cmd/crm, tests/arch, order,
  fulfillment, conversation, testkit/codtest; `-race`: cash, httpapi. Kết quả: `MERGE-TEST XANH (github)`, run 46356877011 (static, plan, test 1–6 success; 62 phút máy). Không có test chập chờn.
- Reviewer bản gộp: ĐẠT (lượt 1). Không phát hiện phải sửa. Đã so: phần stage = commit nhánh + toàn bộ phần main sau
  điểm tách (main không chạm tệp nào của 614); dấu `RecordExchangeCreditSkip` chỉ ghi trong `WriteTx` (đường POST),
  không chạy trong transaction READ ONLY của Task 608; Task 604/605 không chạm hàm của 614; migration 0333 và bảng
  `exchange_credit_skips` không trùng (goose bật `WithAllowOutofOrder`).
