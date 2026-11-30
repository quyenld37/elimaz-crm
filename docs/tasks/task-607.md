# Task 607 — dọn dữ liệu 30 ngày theo yêu cầu xóa của khách

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m6-bao-cao.md` (task ngoài tệp PLAN, giao trong brief điều phối
M6 30/11; nối tiếp "Việc phát hiện thêm" của Task 570). Loại việc (quy trình mục 3): A. Điều kiện "M1–M5 đóng" của M6
được chủ shop miễn 27/11 (ghi chú điều phối M6).

Nguồn: spec 04 dòng Audit log ("xóa dữ liệu khách theo yêu cầu không vướng bảng chỉ-ghi-thêm"), 09 H11 ("hồ sơ khách
tới khi khách yêu cầu xóa"), ADR-49 mục 5 (dọn sau 30 ngày), `docs/tasks/task-570.md` mục "Việc phát hiện thêm" (dọn
chưa xóa ghi chú, bản chụp SĐT/địa chỉ trên đơn, tin nhắn).

Hiện trạng (kiểm 30/11): luồng ghi nhận yêu cầu xóa của khách = nhân viên xóa khách (Task 570: `POST
/api/v1/customers/{id}/delete`, audit `customer.delete`, 30 ngày khôi phục được). Callback xóa dữ liệu của Meta
(`internal/platform/datadeletion`, Task 179) chỉ xóa phiên đăng nhập Facebook của nhân viên (Q30), không phải dữ liệu
khách. Dọn 30 ngày (`customer.PurgeDeleted`) mới xóa tên, ngày sinh, địa chỉ, danh tính, hồ sơ sinh nhật; còn ghi chú
khách, góp ý, hội thoại (tin, ảnh, lịch sử sửa, ghi chú cuộc gọi, hẹn gọi lại), bản chụp tên/SĐT/địa chỉ trên đơn và
vận đơn, ghi chú đơn, tin yêu cầu đổi trả, ảnh yêu cầu, nhật ký gọi lại của vận đơn, payload hãng.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences):
  - Mới: `datadeletion.CustomerErasure`, `datadeletion.ErasureAudit`, `datadeletion.WithErasure`,
    `datadeletion.ErasureBatch`, `datadeletion.ErasedText`, `datadeletion.TenantOf`, `datadeletion.EraseEach` (vòng
    chung "mỗi khách: dọn, audit" của ba module), `datadeletion.MarkFilesDeleted` (đánh dấu xóa tệp, dùng ở order,
    fulfillment) (gói nền tảng "xóa dữ liệu" có sẵn); `conversation.EraseCustomers`,
    `order.EraseCustomers`, `fulfillment.EraseCustomers` (cùng chữ ký `func(ctx, tx, now, audit) (int64, error)`).
  - Đổi hành vi, giữ chữ ký: `customer.PurgeDeleted` (thêm xóa nội dung ghi chú khách, góp ý gắn hồ sơ, audit
    `customer.purge` một dòng mỗi nhóm). Nơi gọi: chỉ `cmd/crm/softdelete.go` (`softDeleteCleanups`) và test
    `customer/softdelete_test.go`.
- Gói phụ thuộc ngược (go list): `internal/platform/datadeletion` ← `cmd/crm`, `internal/modules/channel` (không đổi
  ký hiệu cũ); `conversation`, `order`, `fulfillment` ← `internal/httpapi`, `cmd/crm`, `internal/wiring/*`, `tests/e2e`
  (chỉ thêm hàm, không ai gọi ngoài `cmd/crm`).
- Operation OpenAPI bị chạm, oasdiff: không (việc nền, không đường API mới).
- Chỗ dùng trên màn hình: không. Màn đọc ghi chú/đơn/hội thoại của khách đã dọn thấy nội dung thay bằng
  "Đã xóa theo yêu cầu của khách" hoặc rỗng (các trường đã cho phép rỗng).
- Câu sqlc, bảng, pha migration: migration `0745_customer_erasure.sql` (pha mở rộng; số sau 0743 vì định nghĩa lại
  `customer.customers_v`, xem QĐ-607-3): `customers_v` nối `purged_at`; index từng phần `customers_purged`; ba bảng dấu
  `conversation.erased_customers`, `ord.erased_customers`, `fulfillment.erased_customers` (RLS, PK ghép tenant);
  cờ `app.erasure` cho trigger chỉ-ghi-thêm (thay thân hàm: `customer_notes`, `order_notes`, `order_request_messages`,
  `call_logs`, `callback_task_logs`, `shipment_events` — chỉ nới cho UPDATE khi cờ bật); GRANT UPDATE cột
  (`customer_notes.body`, `feedback.body/name/contact`, `order_notes.body`, `order_requests.customer_note`,
  `order_request_messages.body`, `call_logs.note`, `callback_task_logs.note`, `shipment_events.raw`,
  `address_change_requests.new_address/note`). Câu mới: `queries/platform/erasure.sql`, `queries/customer/softdelete.sql`
  (thêm), `queries/conversation/erasure.sql`, `queries/ord/erasure.sql`, `queries/fulfillment/erasure.sql`.
  `queries/conversation/retention.sql` (thêm `DisableRetention`, tắt cờ sau khi dọn).
  `docs/views.md` (cột mới của view), ADR-49 mục 6 mới, ADR-46 thêm ba bảng dấu "chỉ chèn, không khóa" vào nhóm 6, 7,
  8 (không đổi thứ tự nhóm; khóa SKIP LOCKED, QĐ-607-6). Cấu trúc (không đổi hành vi): `history/retention.go`
  `deleteMessages` dùng hàm chung `attachmentFiles` mới (cùng việc đọc tệp đính kèm với việc dọn khách).
- Test sẽ chạy: mới `customer` (`TestPurgeDeleted_WipesNotesFeedbackAudit`), `conversation`
  (`erasure_test.go`), `order` (`erasure_test.go`), `fulfillment` (`erasure_test.go`), `datadeletion`
  (`erasure_test.go`), `cmd/crm` (`TestSoftDeleteCleanups_*`); có sẵn: `TestDeleteCustomer_TenantExpiredPurge`,
  `TestSchemaViewsAndRules` (customer), `TestM2Contract_ViewsDoc` (tests/arch), `TestMigration0605CustomersView`
  (reporting), test lược đồ trigger chỉ-ghi-thêm của từng module (`schema_test.go`); ci-task chạy gói đổi + vùng rủi ro
  cao (order, customer… đều bị chạm).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` mục `datadeletion`
  (Processor của Meta, Deleter theo băm người dùng app — không hợp: khách xác định bằng mã hồ sơ, không theo tenant
  chung), `schedules` (CleanupFunc, RegisterTenantCleanup), `events` (đã cân, không dùng: xem QĐ-607-2), `files`
  (`MarkDeleted`); trong conversation: việc dọn theo hạn giữ `internal/history/retention.go` (Task 164: cờ
  `app.retention`, `DeleteRevisionsOfMessages`, `DeleteClaimsOfMessages`, `markFiles`, `ReferencedFiles`).
- Dùng lại / viết mới vì: dùng lại `schedules.CleanupFunc` + `RegisterTenantCleanup` (lịch `platform.cleanup_tenant`,
  cùng transaction với `customer.PurgeDeleted`, chạy sau nó); trong conversation dùng lại nguyên cờ `app.retention`,
  `DeleteRevisionsOfMessages`, `DeleteClaimsOfMessages`, `markFiles` (tệp đính kèm, ảnh đại diện còn được dùng thì
  không xóa); `files.MarkDeleted` cho ảnh yêu cầu đổi trả, nhãn vận đơn. Viết mới ở `datadeletion`: `EraseEach`, `MarkFilesDeleted` (gom phần lặp của ba module, jscpd), kiểu
  `CustomerErasure`/`ErasureAudit` (một kiểu cho ba module, cmd/crm ghi audit vì order, fulfillment không được nhập
  identity) và `WithErasure` (bật/tắt cờ `app.erasure` một chỗ). Mỗi module tự viết câu xóa của bảng mình (logic
  nghiệp vụ ở lại module, lý do thay đổi khác nhau). Test: thêm `internal/testkit/erasure.go` (`Staff.ExecSQL`,
  `Staff.HoldLock`) và gói con `internal/testkit/erasuretest` (`Log` ghi lại audit của hàm dọn; gói con vì
  `datadeletion` → `files` → `identity`, testkit không được nhập module) dùng chung cho test của bốn gói (jscpd lượt
  ci-task đầu báo 11 đoạn lặp giữa các test); `cmd/crm` dùng lại `Staff.Conversation` có sẵn. Câu đặt khách "đã dọn"
  nằm trong test của từng module (testkit không được ghi `customer.customers`).

## Soát thiết kế

5.1 Chủ dữ liệu: bảng dấu nằm trong schema của module xóa (conversation, ord, fulfillment); cột view thuộc customer.
5.2 Không ghi bảng module khác: mỗi module tự xóa dữ liệu của mình; cmd/crm chỉ nối và ghi audit qua
`identity.RecordAudit`. 5.3 Đọc qua view: ba module đọc `customer.customers_v.purged_at` (cột mới), fulfillment đọc
`ord.orders_v` (customer_id, status). 5.4 Nguyên tử: mỗi khách, mỗi module = một lần chạy trong transaction của việc dọn
(xóa + dấu + audit cùng commit hoặc cùng lùi). 5.5 Không nguyên tử giữa các module: module chạy ở các hàm dọn kế tiếp,
dấu riêng; module nào chưa làm được (khóa bận, đơn còn mở) thì kỳ sau làm. 5.6 Gọi ra ngoài: không. 5.7 Tenant: hàm dọn
chạy trong WithTenant của từng tenant; bảng dấu có RLS, PK `(tenant_id, customer_id)`, khóa ngoại ghép tenant tới
`customer.customers`; test tenant khác không bị chạm. 5.8 Không nhập net/http. 5.9 Không có đường ghi API mới. 5.10
Valkey: không. 5.11 Không thư viện mới. 5.12 Theo mẫu: hàm dọn như `customer.PurgeDeleted`, `history.retention`.

6.1 Đồng thời: chọn khách chưa có dấu; khóa hội thoại/đơn/vận đơn của khách bằng `FOR UPDATE SKIP LOCKED` theo id tăng,
thiếu dòng (đang bị giữ) → bỏ khách này kỳ này, không ghi dấu. Dấu là PK: hai lượt chồng nhau chỉ một lượt chèn được
(`ON CONFLICT DO NOTHING` → 0 dòng → bỏ qua, không audit lần hai). 6.2 Chạy lại: có dấu thì không chọn lại; câu xóa có
điều kiện "còn dữ liệu" nên chạy lại cũng không đổi gì. 6.3 Thứ tự khóa: trong transaction dọn, customers (5) → hội
thoại (6) → đơn (7) → vận đơn (8) → files (12b) theo thứ tự hàm dọn; nhưng conversation đánh dấu files (12b) trước khi
order khóa đơn — chỉ an toàn vì mọi khóa nhóm 5–8 của việc dọn là SKIP LOCKED (không bao giờ chờ), còn chờ khóa files
khi đang giữ nhóm 6–8 đúng thứ tự ADR-46 (QĐ-607-6). Bảng chỉ-ghi-thêm (ghi chú, tin, nhật ký) không bị ai khóa dòng
ngoài việc dọn. 6.4 Lỗi tạm: lịch cleanup thử lại kỳ sau; hàm gán lại biến trong thân (RetryTx). 6.5 READ COMMITTED +
khóa dòng. 6.6 Việc dọn lỗi: cả tx của tenant lùi, kỳ 5 phút sau làm lại. 6.7, 6.8 không áp dụng. 6.9 Treo lâu: mỗi
lượt tối đa `ErasureBatch` khách mỗi module; index từng phần `customers_purged` cho câu chọn. 6.10 Tiền: không đổi cột
tiền nào (đơn, vận đơn, COD, sổ giữ nguyên số liệu) — test so tổng tiền trước/sau. 6.11 Quy luật: "sau dọn, không còn
SĐT, tên, địa chỉ, nội dung tin/ghi chú của khách đã dọn ở bảng nào; khách khác, tenant khác không đổi; tiền không
đổi" — test mỗi module. 6.12 Dữ liệu cá nhân: audit chỉ mang mã khách, tên vùng, số dòng; không giá trị. 6.13 Quyền:
không có đường API; cờ `app.erasure` chỉ nới trigger, quyền cột GRANT chỉ đúng cột cá nhân.

## Quyết định thay chủ shop

- QĐ-607-1: "Yêu cầu xóa của khách" = nhân viên xóa khách (Task 570); hết 30 ngày (không khôi phục) thì dọn sạch dữ
  liệu cá nhân ở mọi module. Không thêm cờ "xóa theo yêu cầu" riêng: khách bị xóa vì rác/thử sau 30 ngày cũng không cần
  giữ dữ liệu cá nhân, và ít đường hơn. Phương án khác: thêm lý do xóa trên API (đổi hợp đồng, màn hình, không cần).
- QĐ-607-2: Mỗi module một hàm dọn (`schedules.CleanupFunc`) đọc `customers_v.purged_at`, ghi dấu trong bảng riêng
  (đúng brief). Không dùng sự kiện `customer.purged`: sự kiện cần Seq là version của khách (dọn không tăng version),
  thêm consumer cho ba module; hàm dọn + dấu cho cùng tính chạy lại và tự bù khi module hỏng một kỳ.
- QĐ-607-3: Migration số 0745 (ngoài dải 06xx của M6): `customers_v` có bản mới nhất ở 0743, database dựng mới chạy
  06xx trước 0743 sẽ lỗi "cannot drop columns from view" (cùng lý do QĐ-570-9). Đã kiểm 0745 trống trên main, mọi nhánh
  `task-*` và mọi worktree.
- QĐ-607-4: Đơn, vận đơn giữ nguyên số tiền, trạng thái, mã, dòng hàng, tỉnh/xã (báo cáo theo vùng); chỉ xóa tên người
  nhận, SĐT, số nhà (trong `ship_address`/`ship_to`), `ship_phone`, ghi chú cho hãng, ghi chú đơn, ghi chú/tin/ảnh yêu
  cầu đổi trả, payload thô của hãng, yêu cầu đổi địa chỉ, ghi chú gọi lại. Trường bắt buộc có độ dài ≥ 1 thay bằng
  "Đã xóa theo yêu cầu của khách".
- QĐ-607-5: Đơn của khách còn mở (draft, new, confirmed, cancel_requested) thì order và fulfillment chưa dọn khách đó
  (kỳ sau thử lại) để không làm hỏng đơn đang giao/đổi địa chỉ; khi đơn kết thúc thì tự dọn. Phương án khác: dọn bất kể
  (có thể mất địa chỉ của đơn đang giao lại).
- QĐ-607-6: Khóa trong việc dọn đều `SKIP LOCKED` (giống QĐ-570-10): không bao giờ chờ khóa nhóm 5–8 nên không deadlock
  dù conversation đã khóa `platform.files` trước khi order khóa đơn trong cùng transaction.
- QĐ-607-7: Hội thoại của khách đã dọn: xóa hẳn tin, lịch sử sửa, ghi nhận chốt live, tệp đính kèm (như hạn giữ 24
  tháng); hội thoại không còn hẹn gọi lại/nhật ký gọi thì xóa luôn (khách nhắn lại → hội thoại mới), còn thì giữ vỏ,
  bỏ đoạn trích và ảnh đại diện; ghi chú cuộc gọi, hẹn gọi lại về rỗng (giữ kết quả gọi, giờ: số liệu nhân viên).
- QĐ-607-8: Tệp xuất (danh sách khách, báo cáo) không cần dọn: hạn giữ tối đa 24 giờ (khách) và 7 ngày (báo cáo), kho tự
  xóa theo tiền tố (Task 515), luôn ngắn hơn 30 ngày; kết quả báo cáo JSON hết hạn 24 giờ và bị bỏ (`reporting.cleanup`).
- QĐ-607-9: Audit: `customer.purge` (customer, một dòng mỗi nhóm) và `customer.erase` (một dòng mỗi khách mỗi module,
  `after = {area, số dòng}`), người làm `system`; không giá trị cá nhân.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Khách: dọn 30 ngày xóa nội dung ghi chú, góp ý (tên, liên hệ) của cả nhóm (hồ sơ con); giữ chủ đề/điểm; audit `customer.purge` một dòng mỗi nhóm, không giá trị; khách khác, tenant khác không đổi; chạy lại 0; ngoài cờ, ghi chú vẫn chỉ ghi thêm | `TestPurgeDeleted_WipesNotesFeedbackAudit` (đỏ trước khi code: 4 lỗi "chưa xóa", "audit 0 dòng") | `go test -count=1 -run '^(TestPurgeDeleted_WipesNotesFeedbackAudit\|TestDeleteCustomer_TenantExpiredPurge\|TestPurgeDeleted_SkipsGroupWithLockedMember)$' ./internal/modules/customer/` | `ok elimaz.com.vn/crm/internal/modules/customer 1.571s` |
| Chat: xóa tin, lịch sử sửa, tệp chỉ khách dùng, ảnh đại diện; hội thoại rỗng bị xóa, hội thoại có hẹn/nhật ký gọi giữ vỏ (bỏ đoạn trích); ghi chú hẹn, ghi chú cuộc gọi rỗng (giữ kết quả); tệp dùng chung với khách khác giữ; khách Y, tenant B không đổi; dấu + audit một lần; lần hai 0 | `TestEraseCustomers_Conversation` (bỏ câu `BlankCallNotes` thì đỏ: "ghi chú cuộc gọi của X còn: 1") | `go test -count=1 -run '^(TestEraseCustomers_Conversation\|TestEraseCustomers_ConversationLockedWaits\|TestRetention)$' ./internal/modules/conversation/internal/history/` | `ok …/conversation/internal/history 0.988s` |
| Chat: hội thoại đang bị giữ khóa → không chờ, không dấu; kỳ sau dọn | `TestEraseCustomers_ConversationLockedWaits` | như trên | ok |
| Việc dọn hạn giữ 24 tháng không đổi sau khi tách `attachmentFiles` | `TestRetention` | như trên | ok |
| Đơn: xóa tên/SĐT/số nhà (giữ tỉnh, xã), SĐT tra cứu, ghi chú hãng, ghi chú đơn, ghi chú + tin + ảnh yêu cầu; tiền, version, trạng thái giữ; đơn khách khác không đổi; dấu + audit một lần | `TestEraseCustomers_Orders` | `go test -count=1 -run '^(TestEraseCustomers_Orders\|TestEraseCustomers_OrdersWaitOpenAndLocked)$' ./internal/modules/order/` | `ok elimaz.com.vn/crm/internal/modules/order 1.053s` |
| Đơn còn mở → chưa dọn (QĐ-607-5); đơn bị giữ khóa → không chờ, không dấu; kỳ sau dọn | `TestEraseCustomers_OrdersWaitOpenAndLocked` | như trên | ok |
| Vận đơn: ship_to, ghi chú cho hãng (`options.note`, sửa sau review lượt 1), yêu cầu đổi địa chỉ (giữ tỉnh), ghi chú yêu cầu, payload hãng, ghi chú gọi lại, nhãn; tiền, trạng thái, mã giữ; vận đơn khách khác không đổi; dấu + audit một lần | `TestEraseCustomers_Shipments` | `go test -count=1 -run '^(TestEraseCustomers_Shipments\|TestEraseCustomers_ShipmentsWaitOpenAndLocked)$' ./internal/modules/fulfillment/` | `ok elimaz.com.vn/crm/internal/modules/fulfillment 1.688s` (sau sửa review) |
| Vận đơn: tệp nhãn của lô in dùng chung với vận đơn khách khác chưa dọn → giữ (cảnh báo của security-guidance sau commit đầu; commit sửa riêng); khách cuối của lô được dọn → tệp đánh dấu xóa (phát hiện reviewer commit 2 lượt 1) | `TestEraseCustomers_ShipmentsSharedLabelKept` | `go test -count=1 -run '^(TestEraseCustomers_Shipments\|TestEraseCustomers_ShipmentsSharedLabelKept\|TestEraseCustomers_ShipmentsWaitOpenAndLocked)$' ./internal/modules/fulfillment/` | câu cũ: `FAIL erasure_test.go:92: nhãn của khách khác bị xóa`; câu mới: `ok elimaz.com.vn/crm/internal/modules/fulfillment 1.415s`; sau sửa reviewer: `ok … fulfillment 1.437s`; ci-task `REMOTE-TEST XANH https://github.com/quyenld37/elimaz-crm/actions/runs/46350331539`, `CI-TASK XANH` |
| Vận đơn: đơn còn mở chờ; vận đơn bị giữ khóa → kỳ sau | `TestEraseCustomers_ShipmentsWaitOpenAndLocked` | như trên | ok |
| Phần chung: cờ `app.erasure` bật trong fn rồi tắt; `EraseEach` bỏ khách chưa xong, audit đúng tenant, dừng ở lỗi; `TenantOf` ngoài tenant lỗi | `TestErasureHelpers` | `go test -count=1 -run '^TestErasureHelpers$' ./internal/platform/datadeletion/` | `ok …/platform/datadeletion 0.771s` |
| Nối lịch: sáu hàm dọn trong `platform.cleanup_tenant`; một lượt (một tx, đúng thứ tự) dọn khách 31 ngày rồi xóa chat cùng lượt, ba dấu, ba audit `customer.erase` + một `customer.purge`; lượt hai không thêm | `TestSoftDeleteCleanups_AllModules`, `TestSoftDeleteCleanups_EraseSameRun` | `go test -count=1 -run '^(TestSoftDeleteCleanups_AllModules\|TestSoftDeleteCleanups_EraseSameRun)$' ./cmd/crm/` | `ok elimaz.com.vn/crm/cmd/crm 1.322s` |
| Trigger chỉ ghi thêm vẫn chặn khi cờ tắt (crm_app, chủ bảng) | `TestSchemaNotesAppendOnly`, `TestAddNoteAppendOnly` (customer), `TestRecordCallRefusals` (conversation), `TestSchemaAppendOnly`, `TestRequest_MessagesAppendOnly` (order), `TestSchemaM3_AppendOnly`, `TestSchemaM3_Rules` (fulfillment) | `go test -count=1 -run '^<tên>$'` từng gói | ok (customer 0.893s, conversation 0.823s, order 0.666s/0.821s, fulfillment 0.878s) |
| View `customers_v` nối `purged_at` (danh sách cột, docs/views.md) | `TestSchemaViewsAndRules`, `TestM2Contract_ViewsDoc` | `go test -count=1 -run '^TestSchemaViewsAndRules$' ./internal/modules/customer/`; `TestM2Contract_ViewsDoc` chạy ở ci-task (không chạy tests/arch trên Mac) | `ok … customer 1.221s` |
| Cổng tĩnh + test gói đổi, gói phụ thuộc, vùng rủi ro cao | ci-task | ci-task (cổng kiểm của task, chạy từ xa) | lượt 1 bị cắt (lệnh nền hết 10 phút khi chờ GitHub, không phải lỗi mã); lượt 2 `REMOTE-TEST ĐỎ https://github.com/quyenld37/elimaz-crm/actions/runs/46341528148`: test (1)–(6) xanh, cổng tĩnh đỏ (gofumpt, nolint thừa, jscpd 11 đoạn lặp ở test, `TestSellerFilterProductCode`) — đã sửa; lượt 3 `REMOTE-TEST ĐỎ https://github.com/quyenld37/elimaz-crm/actions/runs/46343318263`: `TestTestkitNoModules`, `TestTxUsageProductCode`, `TestCustomerWriter_OnlyCustomerModule` (helper testkit mới), `TestAffected_NewTableTestsItsUsersOnly` (cùng nguyên nhân: testkit kéo identity), 1 đoạn lặp, `TestFlashAdmission_LimitsPerSubject` (httpapi, giới hạn tốc độ, chập chờn: chạy lại `-count=3` trên máy `ok 0.746s`) — đã sửa; lượt 4 (toàn bộ test vì đổi testkit) `REMOTE-TEST XANH https://github.com/quyenld37/elimaz-crm/actions/runs/46344831304`; `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh 9dbca033…)`; static success 10 phút, test (1)–(6) success; lượt 5 (sau sửa review, trên bản đã gộp main b973630e) `REMOTE-TEST XANH https://github.com/quyenld37/elimaz-crm/actions/runs/46347229568`; `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh b973630e…)` |

## E2E viết sẵn, chưa chạy

(không có: task không có test e2e trong kế hoạch; đủ ca nằm ở test gói và cmd/crm)

## Test bị xóa hoặc tắt

Không xóa, không tắt, không nới test nào. Sửa vì hành vi mới (vẫn đòi bị chặn):
- `TestSchemaNotesAppendOnly` (customer/schema_test.go): UPDATE ghi chú bằng crm_app giờ bị chặn bởi trigger chỉ ghi
  thêm (crm_app có quyền cột `body` cho việc dọn) thay vì thiếu GRANT; vẫn đòi mã 42501, thông điệp "append-only";
  DELETE vẫn đòi "permission denied".
- `TestSchemaViewsAndRules`, `TestM2Contract_ViewsDoc`: danh sách cột `customers_v` nối `purged_at` (đúng 0745).
- `tests/arch/sellerfilter_test.go` (`TestSellerFilterProductCode`): thêm 4 dòng miễn điều kiện `seller_id` có lý do
  cho `queries/ord/erasure.sql` (`ErasureCandidates`, `CountCustomerOrders`, `LockCustomerOrders`, `EraseOrders`):
  việc dọn là việc hệ thống theo hồ sơ khách cấp tenant, phải chạm mọi đơn của khách ở mọi người bán (như
  `LockExpiredDrafts`). Luật vẫn áp cho mọi câu khác.
- `TestSoftDeleteCleanups_AllThreeModules` (cmd/crm) đổi tên thành `TestSoftDeleteCleanups_AllModules`, thêm ba hàm
  dọn của Task 607 vào danh sách đòi có.

## Khác kế hoạch

- Task không có trong tệp PLAN (giao qua brief điều phối M6). Migration số 0745 ngoài dải M6 (QĐ-607-3).
- Tách hàm `attachmentFiles` khỏi `history.deleteMessages` (đổi cấu trúc, không đổi hành vi, `TestRetention` xanh)
  nằm chung commit với hành vi mới: chỉ 15 dòng dời chỗ để không lặp mã.

## Việc phát hiện thêm

- Hội thoại còn giữ vỏ (vì có hẹn gọi lại/nhật ký gọi) vẫn gắn hồ sơ "Khách đã xóa": khách nhắn lại cùng PSID thì tin
  mới vào vỏ đó. Gắn lại sang khách mới: việc của conversation (đã ghi ở Task 570).
- Chưa dọn: `customer.customer_imports.errors` (dòng lỗi của tệp nhập có thể có SĐT, gắn tệp chứ không gắn khách),
  `ord.orders.cancel_note`, `ord.returns.reason`, `order_status_history.reason` (chữ nhân viên gõ, có thể chứa dữ liệu
  khách), `fulfillment.label_batches.file_id` (tệp nhãn gộp nhiều khách), `customer.legacy_customers` (chỉ mã Nhanh).
  Cần chủ shop chốt có coi là dữ liệu cá nhân không.
- Hội thoại giữ vỏ đã có dấu `conversation.erased_customers`: tin khách nhắn lại vào vỏ đó sau khi dọn không bị dọn
  lại (dấu chỉ ghi một lần). Chỉ xảy ra khi hội thoại còn hẹn gọi lại/nhật ký gọi; cần conversation tách hội thoại khỏi
  hồ sơ đã dọn (cùng việc ở dòng đầu).
- Website: nếu website lưu bản sao đơn (trang tra đơn) thì không nhận sự kiện khi đơn bị ẩn danh (dọn không tăng
  version đơn, không phát `order.updated`).

## Reviewer

Lượt 1 (30/11/2026): CẦN SỬA — `queries/fulfillment/erasure.sql` `EraseShipments` không xóa ghi chú cho hãng trên vận
đơn (`shipments.options->'note'`, nhân viên gõ qua `carrierOptionsIn`), trái QĐ-607-4. Đã sửa: `options = options -
'note'` cho mọi vận đơn đã khóa (cả khi `ship_to` rỗng; crm_app có sẵn quyền cột `options`), test gieo và kiểm
`options.note`. Ghi chú không bắt buộc cũng đã làm: audit `customer.purge` chỉ cho gốc thật sự vừa dọn (`purgedRoots`,
nhóm khôi phục chen giữa không nhận audit); bỏ cờ notes/feedback tính theo cả lượt (ghi tên phần đã xóa);
`testkit.HoldLock` đăng ký `t.Cleanup` (nhả khóa khi test hỏng giữa chừng); thêm dòng "Việc phát hiện thêm" về vỏ hội
thoại có dấu.

Lượt 2 (30/11/2026): ĐẠT — đọc lại toàn bộ `git diff --cached` (53 tệp); `EraseShipments` xóa `options.note` cho mọi
vận đơn đã khóa, test kiểm khách đã dọn 0 và khách khác còn; `purgedRoots`, `HoldLock` đúng. Ghi chú không bắt buộc: audit
`customer.purge` luôn ghi `notes`, `feedback` là true (liệt kê phần đã dọn, không phải số dòng) — chấp nhận.

Kết luận commit 1 (6b78ae4f): ĐẠT.

Commit 2 (sửa sau cảnh báo security-guidance khi commit 1): `LabelFilesOfShipments` chỉ trả nhãn không còn vận đơn
nào ngoài tập đang dọn dùng (tệp nhãn là tệp của cả lô in, `SetShipmentsLabel`), test
`TestEraseCustomers_ShipmentsSharedLabelKept`; ảnh yêu cầu đổi trả không cần (`UNIQUE (tenant_id, file_id)`), chat đã
có `ReferencedFiles`. ci-task commit 2: `REMOTE-TEST XANH https://github.com/quyenld37/elimaz-crm/actions/runs/46349223312`,
`CI-TASK XANH`.

Commit 2 lượt 1: CẦN SỬA — điều kiện `NOT EXISTS` mới làm tệp nhãn của lô nhiều khách không bao giờ bị xóa (vận đơn
của khách đã dọn trước vẫn trỏ tệp). Đã sửa: bỏ qua vận đơn của khách đã có dấu `fulfillment.erased_customers` (cùng
lượt cũng đúng vì dấu khách trước đã ghi trong tx); test thêm chiều "khách cuối của lô được dọn → tệp có deleted_at".

Commit 2 lượt 2: ĐẠT — kiểm ba ca (chỉ A dọn: giữ; dọn tiếp B: xóa; A và B cùng lượt: xóa nhờ dấu trong cùng tx).
Ghi chú không bắt buộc (không sửa): hai lượt dọn đồng thời của cùng tenant, mỗi lượt một khách của cùng lô, có thể
cùng giữ tệp mãi (lịch chạy mỗi tenant một việc nên khó xảy ra) — ghi ở đây cho chủ shop.

Kết luận: ĐẠT

## Gộp vào main

- Gốc nhánh: `b973630e`; main đã thêm 18 commit (Task 604, 605, 608, 610, 614…). Migration 0745 của nhánh không trùng số
  (main cao nhất 0744).
- Xung đột: chỉ `docs/adr/0046-thu-tu-khoa.md` (bảng thứ tự khóa). Giải: nhóm 6, 7, 8 lấy bản nhánh (thêm
  `conversation/ord/fulfillment.erased_customers`, Task 607), nhóm 9 lấy bản main (`cash.exchange_credit_skips`, Task 614).
  Hai bên sửa các dòng khác nhau nên giữ đủ phần của cả hai.
- Mã sinh (`models.go` của mọi gói store) tự gộp; `make gen` sau gộp không đổi tệp nào. `go build ./...` qua;
  `go vet` các gói chạm (cmd/crm, conversation, customer, fulfillment, order, platform/datadeletion, testkit, tests/arch) qua.
- Test từ xa: `testkit` đổi nên chạy `ALL`, `-race` cho các gói sửa trực tiếp — kết quả ghi dưới.
- Reviewer (bản gộp, `git diff --cached`): ĐẠT, không phát hiện phải sửa. Đã kiểm: 0745 không va chạm (main chỉ thêm
  0333; view `customers_v` 0745 giữ đủ 19 cột của 0743 + `purged_at`; sáu hàm trigger main không đổi); bảng
  `cash.exchange_credit_skips` (Task 614) không có dữ liệu cá nhân; việc dọn chạy qua lịch `platform.cleanup_tenant`,
  không qua transaction READ ONLY của Task 608; `ListCallbackCalls` (Task 604) đọc `callback_task_logs.note` đã được
  `EraseCallbackLogs` xóa trắng; `softDeleteCleanups()` 6 hàm, `customer.PurgeDeleted` đứng trước. Ghi chú ngoài phạm
  vi: 0333 vào main sau 0744 — kiểm cấu hình goose cho migration lùi số trước khi deploy (việc của Task 614).
- Merge-test cây `58b451c0` (gói `ALL`, `-race` cho cmd/crm, conversation, customer, fulfillment, order,
  platform/datadeletion, testkit, tests/arch): `REMOTE-TEST XANH https://github.com/quyenld37/elimaz-crm/actions/runs/46361400160`,
  `MERGE-TEST XANH (github)`, 79 phút máy. Không có test chập chờn.
