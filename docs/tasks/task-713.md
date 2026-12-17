# Task 713 — Bỏ dọn dữ liệu kinh doanh (chủ shop chọn B, 17/12)

Kế hoạch: không thuộc kế hoạch mốc; việc vừa, vùng rủi ro (chạm `migrations`-không, `queries/` có). Yêu cầu:
`docs/yeu-cau/2026-12-17-bo-don-du-lieu.md` (chủ shop OK 17/12/2026 trong phiên điều phối, "Chọn B"). Loại việc: vừa.

Bảng 9 hàm của lịch `platform.cleanup_tenant` trước task (đọc từ `cmd/crm/main.go` dòng 315):

| # | Hàm | Việc | Task này |
|---|---|---|---|
| 1 | `schedules.NewCleanup` (idempotency_keys) | khóa chống bấm trùng hết hạn | giữ |
| 2 | `fulfillment` `quotesCleanups` | báo phí ship quá 7 ngày | giữ |
| 3 | `fulfillment` `addressCleanups` | xem trước phí đổi địa chỉ quá 1 ngày | giữ |
| 4 | `catalog.PurgeDeleted` | mẫu đã xóa quá 30 ngày: đặt `purged_at` | **gỡ, xóa** |
| 5 | `inventory.PurgeDeletedSuppliers` | nhà cung cấp đã xóa: xóa SĐT, ghi chú | **gỡ, xóa** |
| 6 | `customer.PurgeDeleted` | khách đã xóa: "Khách đã xóa", bỏ ngày sinh, địa chỉ, danh tính đã cất, ghi chú, góp ý | **gỡ, xóa** |
| 7 | `conversation`/`order`/`fulfillment` `.EraseCustomers` | che dữ liệu khách ở chat, đơn, vận đơn, tệp | **gỡ, xóa** |
| 8 | `affiliate.CleanupClicks` | xóa lượt bấm CTV quá 90 ngày (bước lỗi phân quyền) | **gỡ, xóa** |
| 9 | `order.FallbackFilesCleanup` | tệp Excel nhập đơn dự phòng sau 30 ngày | giữ |

Đợt 1 đã gộp vào main thành d79a6221 (đã deploy). **Đợt 2** (chủ shop 17/12 tối, nguyên văn "ko xóa nhé, dữ liệu vận
hành mà lại mang đi xóa ko được, xử lý nốt đi"): gỡ hẳn lịch `conversation.retention` (Task 164, xóa tin chat, lịch sử
sửa, ghi nhận chốt live, tệp đính kèm, ảnh đại diện, hội thoại rỗng quá `CONVERSATION_RETENTION_MONTHS` = 24 tháng).
Ca 8, 9 của tệp yêu cầu.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences / grep cả test): xóa `catalog.PurgeDeleted` (2 chỗ: `cmd/crm/softdelete.go`, test), `customer.PurgeDeleted` (2), `inventory.PurgeDeletedSuppliers` (2), `conversation.EraseCustomers` + `history.EraseCustomers` (3), `order.EraseCustomers` (2), `fulfillment.EraseCustomers` (2), `affiliate.CleanupClicks` (1: `main.go`), gói `datadeletion`: `CustomerErasure`, `ErasureAudit`, `WithErasure`, `TenantOf`, `EraseEach`, `MarkFilesDeleted`, `ErasureBatch`, `ErasedText` (chỉ các hàm dọn trên và test của chúng dùng), gói `testkit/erasuretest` (chỉ test erasure dùng). `cmd/crm`: `softDeleteCleanups`, `customerErasers`, `auditErasure`. Phần còn lại của `datadeletion` (registry, spool, status: lịch `platform.data_deletion` của Meta) giữ nguyên. Hàm riêng `attachmentFiles`, `appendFile` của `history` dời từ `erasure.go` sang `retention.go` (lịch hạn giữ 24 tháng vẫn dùng).
- Gói phụ thuộc ngược (go list / grep import): `cmd/crm`, `tests/arch` (`sellerfilter_test.go` bỏ 4 ngoại lệ của `queries/ord/erasure.sql`); không gói nào khác nhập ký hiệu bị xóa (`go build ./...`, `go vet ./...` sạch).
- Operation OpenAPI bị chạm, oasdiff: không (không đổi `openapi.yaml`; `make gen` không đổi `console/src/api`).
- Chỗ dùng trên màn hình: 3 câu chữ màn Khách nói "quá hạn thì xóa hẳn" / "máy chủ dọn đi" (`CustomerList.tsx`, `CustomerProfile.tsx` hai chỗ, chú thích `DeletedCustomers.tsx`) sửa thành "không khôi phục được nữa". Màn "Đã xóa" tính hạn theo `deleted_at` (`RestoreUntil`), không đọc `purged_at`: không đổi.
- Câu sqlc, bảng, pha migration: xóa câu `PurgeExpiredProducts`, `ListSellerIDs` (catalog), `PurgeExpiredSuppliers` (inventory), `ListExpiredDeletedRoots`, `CountGroupMembers`, `LockGroupsNoWait`, `PurgeGroupMembers`, `WipeGroupAddresses`, `DeleteGroupBirthdays`, `WipeGroupNotes`, `WipeGroupFeedback` (customer), `DeleteOldClicks` (affiliate), cả tệp `queries/{conversation,ord,fulfillment,platform}/erasure.sql` (và tệp sinh `erasure.sql.go` tương ứng). Không migration: cột `purged_at`, bảng `*.erased_customers`, trigger cờ `app.erasure` ở lại, không ai ghi; câu đọc `purged_at IS NULL` (Đã xóa, khôi phục) vẫn đúng.
- Đợt 2, ký hiệu: xóa `conversation.RetentionSchedule` (2 chỗ: `wiring_test.go`; `cmd/crm/wire_m4_test.go` dùng chuỗi), `history.RetentionSchedule`, `RetentionKind`, `NewRetentionHandler` (chỉ `history.Parts` và `retention_test.go`), cùng hàm riêng `retentionSchedule`, `sweep`, `deleteMessages`, `markFiles`, `attachmentFiles`, `appendFile` và hằng `retentionContinueDedupPrefix`. Giữ `retentionCutoff` (lệnh đọc lịch sử `insertHistory` còn dùng làm bộ lọc lúc nhập, ca 9) và cấu hình `ConversationRetentionMonths` (chỉ sửa chú thích).
- Đợt 2, câu sqlc: xóa cả tệp `queries/conversation/retention.sql` (`EnableRetention`, `ExpiredMessageBatch`, `ExpiredEmptyConversations`, `DeleteRevisionsOfMessages`, `DeleteClaimsOfMessages`, `DeleteExpiredMessages`, `DeleteEmptyConversations`, `ReferencedFiles`, `DisableRetention`: chỉ `retention.go` dùng) và tệp sinh `retention.sql.go`. Giữ `LockConversationsForReminders` (ở `reminders.sql`, hẹn gọi lại còn dùng). Không migration: trigger cờ `app.retention` ở lại (`schema_test.go` vẫn kiểm trigger của database).
- Đợt 2, chữ: `docs/meta/app-review.md` (bản nháp chính sách quyền riêng tư bỏ câu "Hội thoại được giữ tối đa 24 tháng"), ADR-46 (mục khóa của việc dọn ghi "đã bỏ ở Task 713"), chú thích gói `history`, `config.go`. Không màn hình nào nói "tự xóa sau 24 tháng" (grep `console/src`).
- Đợt 2, test sẽ chạy: `TestWiring` (`internal/modules/conversation`), `TestWireM4_Frame` (`cmd/crm`), `ci-task.sh` từ xa (test gói đổi + phụ thuộc), e2e từ xa (`e2e=true`).
- Test sẽ chạy: `tests/e2e` `TestWorkerRoleRunsSchedules` (mở rộng, ca 1–6); `go test` các gói `customer`, `catalog`, `inventory`, `affiliate`, `conversation/...`, `order`, `fulfillment`, `platform/datadeletion`, `platform/schedules`, `cmd/crm`, `tests/arch`; `console` vitest `src/screens/khach`; `scripts/agent/ci-task.sh`.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: task chỉ xóa mã; `docs/danh-muc-dung-chung.md` sinh lại (`make catalog`) bỏ 12 dòng của `datadeletion` erasure.
- Dùng lại / viết mới vì: không viết hàm mới. Test e2e dùng lại `buildBinary`, `startRole`, `stopWorker` có sẵn; hai hàm phụ `seedBusinessData`, `checkBusinessDataKept` chỉ test này dùng.

## Soát thiết kế

- 5.1–5.3: không áp dụng: không thêm dữ liệu, không ghi/đọc bảng module khác (xóa bớt đường ghi chéo của `EraseCustomers`).
- 5.4, 5.5: lịch dọn chung vẫn chạy mọi hàm còn lại trong một transaction mỗi tenant như cũ.
- 5.6: không áp dụng: không gọi ra ngoài.
- 5.7: hàm dọn còn lại vẫn chạy trong `WithTenant` (không đổi). Test e2e ghi/đọc bằng chủ bảng trong transaction có `set_config('app.tenant_id', …, true)`.
- 5.8–5.11: không áp dụng (không HTTP, không đường ghi, không Valkey, không thư viện).
- 5.12: theo mẫu: chuyển sang cách mới thì xóa cách cũ, không bọc điều kiện (CLAUDE.md bước 4).
- 6.1–6.5: không áp dụng: không thêm câu khóa; bỏ các câu `SKIP LOCKED` của hàm dọn đã xóa, không còn đường khóa nào của chúng với khôi phục/gộp.
- 6.6: lượt `platform.cleanup_tenant` hết lỗi phân quyền (bước `DeleteOldClicks`), việc thành `done` (ca 6).
- 6.7–6.11: không áp dụng.
- 6.12: dữ liệu cá nhân không còn bị xóa tự động (quyết định của chủ shop; NĐ 13/2023 xóa tay); không có log mới.
- 6.13: không áp dụng: không đổi quyền.
- Đợt 2: 5.x, 6.1–6.5 không áp dụng (chỉ bỏ một lịch và các câu khóa, xóa của nó; không thêm đường khóa). 6.12: tin chat, ảnh đại diện (dữ liệu cá nhân) nay giữ mãi theo quyết định chủ shop; khách yêu cầu xóa thì xóa tay (NĐ 13/2023, như đợt 1).

## Giao diện

- Loại: N (chỉ sửa 3 câu chữ cho đúng hành vi máy chủ mới; không đổi bố cục, màu, component)
- Việc chính: câu "quá hạn thì xóa hẳn" / "máy chủ dọn đi" → "không khôi phục được nữa" ở màn Khách.
- Bớt: không áp dụng
- Ảnh trước/sau: không áp dụng (chỉ đổi chữ)
- check-ui: không áp dụng (chỉ đổi chữ)
- impeccable: không áp dụng (chỉ đổi chữ)

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Ca 1–6 đỏ trước khi sửa | `TestWorkerRoleRunsSchedules` | `go test -count=1 -run 'TestWorkerRoleRunsSchedules$' ./tests/e2e/` | `FAIL ... worker không chạy lịch dọn: timeout: context already done` (việc cleanup_tenant không thành done) |
| Ca 1–6 xanh sau khi sửa | `TestWorkerRoleRunsSchedules` | như trên | `ok elimaz.com.vn/crm/tests/e2e 8.166s` |
| Ca 7 | `TestDeleteCustomer_TenantExpired`, `TestRestoreProduct_Expired`, `TestSupplierSoftDelete_TenantExpired` | `ci-task.sh` (từ xa, toàn bộ test vì đổi testkit; run 50081920481) | `test (1)…(6): success` |
| Gói đổi | toàn bộ test Go | `ci-task.sh` (từ xa, toàn bộ test vì đổi testkit; run 50081920481) | `REMOTE-TEST XANH` |
| Câu chữ màn Khách | vitest `src/screens/khach` | `npx vitest run src/screens/khach` | `9 passed (9), 109 passed (109)` |
| Ca 8 đỏ trước khi gỡ | `TestWiring` (`internal/modules/conversation`) | `go test -count=1 -run 'TestWiring$' ./internal/modules/conversation/` | `FAIL: TestWiring … lịch [... {Name:conversation.retention ...} ...], việc 7` |
| Ca 8 xanh sau khi gỡ | `TestWiring`; `TestWireM4_Frame` (`cmd/crm`) | như trên; `go test -count=1 -run 'TestWireM4_Frame$' ./cmd/crm/` | `ok … conversation 0.477s`; `ok … cmd/crm 0.786s` |
| Đợt 2: gói đổi, cổng tĩnh | gói đổi + phụ thuộc | `ci-task.sh` (từ xa) | `static: success`, `test (1)…(6): success`; `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh d79a6221…)` (run 50092969133) |
| Đợt 2: e2e | `tests/e2e` | test-remote `e2e=true` | `e2e: success, 6 phút 36 giây`; `REMOTE-TEST XANH` (run 50092958369, cùng tree 2c7f0065) |
| Cổng task (đợt 1) | `scripts/agent/ci-task.sh` | như trên | `static: success`; `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh 91338ac6…)`. Lần chạy đầu (run 50077070654) đỏ ở jscpd (đoạn mở transaction lặp trong test e2e, đã gộp thành `inTenantA`) và test-guard (đã ghi lý do) |

## Test bị xóa hoặc tắt

Xóa theo quyết định chủ shop (hàm được test không còn):
- `cmd/crm/softdelete_test.go`: `TestSoftDeleteCleanups_AllModules`, `TestSoftDeleteCleanups_EraseSameRun`.
- `internal/modules/customer/erasure_test.go`: `TestPurgeDeleted_WipesNotesFeedbackAudit`; `softdelete_test.go`: `TestPurgeDeleted_SkipsGroupWithLockedMember`.
- `internal/modules/conversation/internal/history/erasure_test.go`: `TestEraseCustomers_Conversation`, `TestEraseCustomers_ConversationLockedWaits`.
- `internal/modules/order/erasure_test.go`: `TestEraseCustomers_Orders`, `TestEraseCustomers_OrdersWaitOpenAndLocked` (hàm phụ `exec` dùng chung dời sang `env_test.go`).
- `internal/modules/fulfillment/erasure_test.go`: `TestEraseCustomers_Shipments`, `TestEraseCustomers_ShipmentsSharedLabelKept`, `TestEraseCustomers_ShipmentsWaitOpenAndLocked`.
- `internal/platform/datadeletion/erasure_test.go` (test của `EraseEach`).
Đợt 2: `internal/modules/conversation/internal/history/retention_test.go` (`TestRetention`, `TestRetention_Avatars`, `TestRetention_LiveClaims`, `TestRetention_Continues`, `TestRetention_OutsideHours`, `TestRetention_RevisionsNeedFlag`): lịch được test không còn. `internal/modules/conversation/wiring_test.go`, `cmd/crm/wire_m4_test.go`: bỏ `conversation.retention` khỏi danh sách lịch mong đợi, thêm câu kiểm không còn lịch đó.
Thu hẹp (bỏ câu kiểm của hàm dọn đã xóa: số dòng dọn lần 1, lần 2, mốc `purged_at`; giữ phần khôi phục quá hạn, thêm một câu kiểm dòng còn nguyên):
- `internal/modules/customer/softdelete_test.go`: `TestDeleteCustomer_TenantExpiredPurge` → `TestDeleteCustomer_TenantExpired`.
- `internal/modules/catalog/softdelete_test.go`: `TestRestoreProduct_ExpiredAndPurge` → `TestRestoreProduct_Expired`.
- `internal/modules/inventory/suppliers_softdelete_test.go`: `TestSupplierSoftDelete_TenantExpiredPurge` → `TestSupplierSoftDelete_TenantExpired` (số câu kiểm 35 → 32: bỏ 2 câu đếm dòng dọn, câu "đã dọn còn SĐT", câu khôi phục lần hai sau dọn; thêm câu "quá hạn còn SĐT, ghi chú").

## Khác kế hoạch

- Tệp task do phiên trước đọc ra không có trong worktree; bảng 9 hàm ở đầu tệp này đọc lại từ mã.
- ADR-49 mục 5, 6 viết lại theo quyết định mới (tài liệu).

## Việc phát hiện thêm

- (Đợt 1) Lịch `conversation.retention` vẫn xóa chat quá 24 tháng → chủ shop quyết bỏ, làm ở đợt 2.
- (Đợt 2) Bộ lọc lúc nhập lịch sử (không nhập tin cũ hơn 24 tháng) chưa có test riêng từ Task 164; giữ nguyên hành vi, không thêm test vì không đổi.
- (Đợt 2) Chính sách quyền riêng tư đã đăng ở website (ngoài CRM) và spec Q17 (`docs/crm/specs/…`) có thể còn câu "giữ tối đa 24 tháng": cần phiên điều phối hoặc chủ shop sửa.
- Trong lúc chạy test, PostgreSQL dev chung (`crm-postgres-1`, cổng 5442) bị tắt bởi phiên khác; task dùng database riêng `COMPOSE_PROJECT=crm-t713 CRM_PG_PORT=5472`.

## Reviewer

Kết luận: ĐẠT (đợt 2; agent reviewer, model opus, 17/12/2026; soát 13/13 tệp đã stage).
- Không còn đường mã nào xóa tin, hội thoại, tệp theo hạn ngày; 9 câu sqlc bị xóa chỉ `retention.go` dùng; không xóa nhầm `LockConversationsForReminders`; `retentionCutoff` chỉ còn làm bộ lọc của lệnh đọc lịch sử.
- Phát hiện phải sửa: không có.
- Ghi chú không bắt buộc: chỉ `wiring_test.go` có vòng kiểm riêng "không còn lịch"; `wire_m4_test.go` chặn bằng phép so cả danh sách. Lúc deploy, việc `task.conversation.retention` còn chờ (nếu có) sẽ thành `dead` "no handler" một lần, không mất dữ liệu.

Đợt 1: ĐẠT (agent reviewer, model opus, 17/12/2026; soát 15/15 tệp OCR chọn và phần đổi của các test).
- Không còn đường mã nào xóa hay ẩn danh dữ liệu kinh doanh theo hạn ngày; không xóa nhầm thứ phải giữ (`DeleteParkedIdentities`, `attachmentFiles`/`appendFile`, `orderEnv.exec`, `mods.M3/M7.Cleanups`).
- Phát hiện phải sửa: không có.
- Ghi chú không bắt buộc (không sửa, không ảnh hưởng tính đúng): ca 1 ghi "còn SĐT, ghi chú" nhưng dữ liệu test e2e chỉ có tên, ngày sinh (kiểm `purged_at IS NULL` đã đủ chứng minh hàm dọn không chạy); thời gian chạy e2e lệch giữa hai lần chạy (8,2 s / 7,1 s).
