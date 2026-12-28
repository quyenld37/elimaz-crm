# Threat model M3 — vận chuyển, hãng giao hàng, tiền COD

Bản đầu viết ở Task M3-00 (số toàn cục 91, 20/11/2026), trước khi có mã M3, theo mẫu `docs/threat-model-m2.md`. Đây là
bước 2 của "Cách làm việc ở mỗi mốc" (spec 08). Task M3-49 (140, 29/11/2026) đối chiếu với mã: cột "Test" chỉ ghi test có
thật (kiểm bằng `grep -rE "^func <Tên>\(" --include='*_test.go'`), cột "Cách xử lý" sửa theo điều mã đang làm.

Chỉ phủ phần mới của M3; ranh giới của M0 (Access, `ingest`, tiến trình → PostgreSQL), M1 (kho tệp, Excel, hãng giả lát
mỏng), M2 (đơn, khách, phiếu trả) ở `docs/threat-model-m{0,1,2}.md`. Phần nền chung đã làm ở Task 90 (M2-33):
`fieldcrypt`, `webhooks.RoutedSource` + đường `/hooks/{source}/{routeKey}`, `tenancy.PutRoute`, `commands.Abandon`,
`ResolveInDoubt` tôn trọng `AutoRetryNotSent() == false`.

Nguồn: kế hoạch `../../docs/superpowers/plans/2026-11-18-crm-m3-van-chuyen.md` (Global Constraints, Review Focus,
Q-8, Q-20, Q-33…), spec `04-kien-truc.md` mục 3, 5.2, 5.3, 7, 8, 11; ADR-23, 24, 29, 41, 46. Cột "Task" ghi số nội bộ
M3 (số toàn cục = 91 + NN). Tên test đã đối chiếu với mã ở Task 140 (29/11/2026).

STRIDE: **S** giả danh, **T** sửa trộm, **R** chối bỏ, **I** lộ thông tin, **D** làm ngừng dịch vụ, **E** nâng quyền.

## Sơ đồ dữ liệu (phần mới)

```
 (1) Nhân viên ──(Access)──▶ api ── WriteTx ──────────────────────────────────────────────┐
     Kết nối vận chuyển:     │  lưu khóa API hãng: fieldcrypt.Seal (AAD tenant+bảng+cột+dòng) │
     khóa API, kho lấy hàng  │  ──▶ fulfillment.carrier_accounts.credential_enc (bytea)      ▼
     Gửi hãng, hủy, đổi hãng │  ──▶ commands.Enqueue (payload chỉ mã bản ghi)           PostgreSQL
                             ▼                                                       fulfillment, cash,
 (2) worker ── Execute (ngoài transaction) ── fieldcrypt.Open ──▶ adapter hãng ──HTTPS──▶ API hãng
        ▲          OnDone (transaction) ◀── kết quả (mã vận đơn, phí, trạng thái) ◀─────────┘
        │
 (3) API hãng ──webhook──▶ ingest /hooks/<hãng>/<route_key>
                             tenant_routes(kind='carrier_account', route_key) → tenant
                             chỉ ghi việc "tra lại" ──▶ worker tra bằng API có xác thực ──▶ áp kết quả
                                                       (ApplyTracking: vận đơn → order → inventory)
 (4) Kế toán ──(Access)──▶ api: createUpload ──▶ kho tệp (bucket riêng tư, sha256)
                                ──▶ worker: đọc tệp có giới hạn (xlsx.Read / encoding/csv) ──▶ cash.cod_statement_lines
                                ──▶ khớp, chốt (version) ──▶ sổ COD hai vế
 (5) events shipment.status_changed ──▶ worker consumer cash ──▶ cash.cod_transfers + cod_ledger_entries
                                         (fulfillment không gọi cash)
 (6) worker ── tải nhãn PDF từ máy chủ hãng (chỉ host khai trong adapter) ──▶ kho tệp ──▶ nhân viên kho tải
```

Dữ liệu nhạy cảm mới: khóa API, mật khẩu, token của tài khoản hãng (bí mật); địa chỉ, SĐT, tên người nhận gửi sang hãng
và địa chỉ mới của yêu cầu đổi địa chỉ (dữ liệu cá nhân); tệp bảng kê (có tên, SĐT khách của hãng); số tiền COD.

## (1) Nhân viên → `api`: tài khoản hãng, gửi hãng, hủy, đổi địa chỉ

| STRIDE | Mối đe dọa | Cách xử lý | Task | Test |
|---|---|---|---|---|
| S | Gửi đơn của người bán A bằng tài khoản hãng của người bán B | `shipments` có `seller_id`; khóa ngoại ghép `(tenant_id, seller_id, carrier_account_id)` và `(tenant_id, seller_id, order_id)`: database từ chối; mọi câu đọc có `seller_id` | 1, 48 | `TestSchemaM3_SellerMustMatch` (1), `TestShipment_AccountOfOtherSeller` (12), `TestM3TwoSellers` (e2e, 48) |
| I, T | Nhân viên đọc hay sửa vận đơn, việc gọi lại, việc cần xem, yêu cầu đổi địa chỉ, lô nhãn, sổ COD của người bán khác bằng mã (lỗ tìm thấy ở Task 527: các route vận đơn chỉ kiểm phạm vi kho) | Mọi route theo mã kiểm `fulfillment.CheckSeller` với người bán của API (hôm nay người bán mặc định) trước khi đọc, ghi; đường theo mã đơn kiểm `order.Get(seller, …)`; người bán khác → cùng 404 như mã lạ; ba danh sách vận hành (đơn kẹt, cần xem, việc gọi lại) và số đếm lọc `seller_id` | 527 | `TestCheckSeller`, `TestShipmentRoutes_OtherSellerNotFound`, `TestShipmentLists_OtherSellerHidden`, `TestM3TwoSellers` (e2e) |
| I, T | Nhân viên đọc hay ghi tiền của người bán khác: bảng kê COD, lệch đối soát, quá hạn chưa có tiền, phát hiện đối chiếu, nghĩa vụ hoàn, phiếu thu của đơn; nhập bảng kê bằng tài khoản hãng của người bán khác; phiếu nhặt hàng, giữ hàng quá hạn của người bán khác (lỗ tìm thấy ở Task 527/531: các đường của cash chỉ kiểm quyền cash) | Đường theo mã kiểm `cash.CheckSeller` (bảng kê theo tài khoản hãng, tài khoản hãng, nghĩa vụ hoàn theo đơn) hay `order.Get(seller, …)` (phiếu của đơn), phiếu nhặt hàng kiểm từng vận đơn (`fulfillment.CheckSeller`) với người bán của API; khác → cùng 404 như mã lạ; danh sách bảng kê, lệch đối soát, quá hạn, nghĩa vụ hoàn, giữ hàng quá hạn lọc người bán trong SQL; phát hiện đối chiếu ẩn phát hiện gắn vận đơn của người bán khác (phát hiện cấp tenant vẫn hiện, QĐ-531-2) | 531 | `TestCheckSeller` (cash), `TestCashRoutes_OtherSellerNotFound`, `TestCashLists_OtherSellerHidden`, `TestAgedReservations_OtherSellerHidden`, `TestShipmentRoutes_OtherSellerNotFound` (phiếu nhặt hàng), `TestImport_DuplicateRejected` (140: 409 không lộ mã bảng kê người bán khác) |
| I, T | Nhân viên chỉ được giao một kho đọc hay sửa địa chỉ, SĐT lấy hàng của kho khác (nghi vấn ở Task 531: `GET /inventory/warehouses/{id}/pickup` không gọi `canAt`) | Không phải lỗ (rà ở Task 536): GET và PUT đòi `fulfillment.settings.manage` là quyền ScopeShop, guard chỉ cho grant phạm vi `all` qua (grant theo kho không hiệu lực), nên người qua guard có quyền toàn shop; tenant khác → 404 do RLS; địa chỉ lấy hàng chỉ dựng `Account` gửi hãng (`fulfillment.Service.account`), không route nào khác trả về. Các đường đọc theo kho khác (tồn, phiếu, giữ hàng quá hạn, báo cáo tồn, hàng hoàn cũ) đều `canAt` hoặc lọc kho đọc được | 536 | `TestWarehousePickupAPI_ScopeAndTenant` |
| E | Nhân viên kho X gửi hãng, in nhãn, nhận hàng hoàn của kho Y (leo quyền sang kho khác) | Lệnh gửi hãng truyền `Authorize` kiểm `fulfillment.ship` (`ScopeByTarget`) trên kho của đơn; tài khoản hãng phải cùng kho với đơn, khác → `ErrAccountUnavailable`; in nhãn, đóng gói, đọc lô nhãn kiểm quyền theo kho của vận đơn. Ngoài phạm vi: gửi hãng, in nhãn, đóng gói, đọc lô → 404; "Gửi lại" → 403 | 4, 12, 16 | `TestShip_Refusals`, `TestShipment_AccountOfOtherWarehouse` (12), `TestLabelBatchAPI` (16), `TestCreateShipmentAPI_ResendResolve` (gửi lại kho khác 403) |
| E | Nhân viên không có quyền sửa tay trạng thái, đảo "Thành công", giao một phần | Quyền riêng `fulfillment.correct`, `fulfillment.manual_status`; mọi route khai quyền có trong danh sách quyền (luật kiến trúc: route không công khai mà không có quyền hợp lệ thì đỏ); hợp đồng M3 khớp đường, quyền | 4, 26, 27 | `TestRoutesPublicSetAndPermissions`, `TestM3Contract_Operations` (tests/arch), `TestShipmentCorrectionAPI` (27) |
| T | Bấm "Gửi hãng" hai lần, hai người gửi cùng lúc → hai vận đơn | `UNIQUE (tenant_id, order_id) WHERE status <> 'cancelled'` của M1; `Idempotency-Key`; `order.Lock` trước khóa vận đơn | 12 | `TestCreateShipmentAPI_Parallel` (50 yêu cầu song song), `TestCreateShipmentAPI_VC03`, `TestSchemaM3_OneActiveShipmentPerOrder` (12) |
| T | Đổi COD, địa chỉ của đơn đã gửi mà hãng không biết | `ErrLockedByShipment` của M2; đổi địa chỉ chỉ qua yêu cầu tới hãng, đơn chỉ đổi khi hãng nhận | 17 | `TestEdit_LockedByShipment`, `TestApplyAddressChange` (order), `TestAddress_DH15CarrierAccepts`, `TestAddress_CarrierRejects` (17) |
| R | Nhân viên chối đã gửi hãng, đã hủy, đã sửa tay trạng thái | Audit trong cùng transaction (tên trường, không giá trị cá nhân, không khóa API); lịch sử vận đơn `shipment_events` chỉ ghi thêm | 9, 12, 14, 27 | `TestCarrierAccountsAPI_VC01`, `TestCarrierAccountsAPI_Refusals` (9) |
| I | Khóa API lộ qua API đọc, log, dấu vết, audit, `jobs.result` | Chỉ lưu `credential_enc` (`fieldcrypt`, AES-256-GCM, AAD gắn dòng); API trả `hasCredentials: true`, không bao giờ trả khóa; kiểu `fulfillment.Credentials` có `LogValue()` → `[Redacted]`; audit chỉ ghi tên trường `credentials` | 3, 9 | `TestCredentialsRedacted` (3), `TestCarrierAccountsAPI_VC01` (9: API, log, dấu vết, việc nền, audit không có khóa) |
| I | Bản mã khóa API chép sang dòng hay shop khác vẫn giải được | AAD `{TenantID, Table: "fulfillment.carrier_accounts", Column: "credential_enc", RowID}`; `Open` sai AAD → `fieldcrypt.ErrDecrypt`, fulfillment trả `ErrCredentialsUnreadable` (không lộ khóa) | 9 | `TestAccounts_CopiedCiphertext`, `TestAccounts_TamperedCiphertext` (9), `TestOpenWrongAADFails` (fieldcrypt) |
| I | Đoán mã vận đơn, mã tài khoản hãng của shop khác | RLS; mã lạ hay của tenant/kho khác → 404 | 4, 12 | `TestApply_OtherTenantNotFound` (8), `TestSchemaM3_ViewsTenantIsolation` (1), `TestWarehousePickupAPI_ScopeAndTenant` (536) |

## (2) `worker` → API hãng

| STRIDE | Mối đe dọa | Cách xử lý | Task | Test |
|---|---|---|---|---|
| T | Máy chết sau khi hãng đã tạo vận đơn → tạo lần hai | Lệnh `commands` với mã nội bộ là mã tham chiếu; không chắc đã gửi → `in_doubt`, tra hãng theo mã nội bộ; `AutoRetryNotSent = false` cho lệnh tạo (hãng nói chưa có → `dead confirmed_not_sent`, người bấm "Gửi lại") | 12 | `TestShip_TimeoutAfterCreate`, `TestShip_ConfirmedNotSentThenResend`, `TestShipment_InDoubtRetryLooksUpFirst` (12), `TestM3Chaos_CreateInDoubt` (e2e) |
| T | Lệnh tạo thất bại khi đơn đang `cancel_requested` (Task 431) để đơn kẹt | `OnTerminal` → `Writer.DetachShipment` (đã nhận `cancel_requested`, hủy đơn) | 12 | `TestShip_CancelRequestedNotSent`, `TestShip_CancelRequestedRejected`, `TestShip_CancelRequestedResolvedNotCreated` (12) |
| D | Hãng chậm hay treo giữ worker, chiếm kết nối database | Gọi ngoài transaction; hạn giờ client 10–20 s; `Retry-After` của hãng; ngân sách tra bù 200 vận đơn/tài khoản/10 phút | 3, 11 | `carriertest.Run` ca `timeout_after_create` (`TestContractFake`, `TestContractVTP`, 3), `TestTrack_CarrierHangs`, `TestTrack_RateLimited` (11), `TestPoll_BudgetPerAccount` (11) |
| I | Gửi dữ liệu khách thừa sang hãng, hoặc ghi địa chỉ, SĐT vào `jobs.result`, log | Payload việc chỉ mang mã; `CreateRequest` chỉ có trường hãng cần; kết quả lệnh tạo chỉ có mã hãng, phí (kiểu `createResult`), lệnh tra chỉ mã, trạng thái, giờ, số tiền; adapter không ghi SĐT, địa chỉ vào log, chuỗi lỗi | 3, 12 | `TestTrack_ResultHasNoPersonalData` (11), `TestAddress_DH15CarrierAccepts` (17: payload không có địa chỉ), `TestNoPersonalDataInLogsOrErrors` (vtp) |
| E | SSRF qua URL nhãn do hãng trả (hãng hay kẻ giả hãng trả URL trỏ vào mạng nội bộ) | Hãng không trả URL nhãn: adapter tự dựng URL tải từ máy in khai cứng theo môi trường của tài khoản (`printURL`); không theo chuyển hướng (3xx → lỗi vĩnh viễn `vtp_label_redirect`, máy đích không nhận lời gọi); thân không phải PDF, quá 20 MB → lỗi vĩnh viễn | 16 | `TestLabelsDownloadGuards`, `TestPrintHostByEnvironment` (vtp, 16) |
| S | Tài khoản hãng bị thu hồi quyền mà vẫn gửi, hoặc tự đổi sang tài khoản khác | Lỗi xác thực → tài khoản `auth_failed`, báo "không sẵn sàng"; không tự chọn tài khoản khác | 9, 12 | `TestShip_AccountUnavailable` (12), `TestAccounts_AuthRevoked` (9: không tự đổi sang tài khoản active khác), `TestTrack_AuthRevoked` (11) |

## (3) API hãng → `ingest` → worker (webhook)

| STRIDE | Mối đe dọa | Cách xử lý | Task | Test |
|---|---|---|---|---|
| S | Giả mạo webhook hãng: người ngoài biết mã vận đơn gửi "đã giao" | Webhook chỉ là tín hiệu: handler chỉ ghi việc tra lại; trạng thái chỉ đổi theo kết quả tra bằng API có xác thực; chữ ký (nếu hãng có) kiểm bằng bí mật theo hãng trong biến môi trường | 10, 11 | `TestWebhookRouted_SignalOnly` (10), `TestTrack_WebhookOnlySignals`, `TestRefresh_ForgedSignal` (11) |
| S | Webhook không mang mã shop; kẻ gửi khai `tenant_id` | Tìm shop bằng `route_key` 32 ký tự ngẫu nhiên trong URL (`tenant_routes`, `tenancy.PutRoute`); không tin trường nào của thân; khóa sai mẫu → 404 không chạm database; khóa đúng mẫu mà không có tuyến → ingest vẫn 200 (không cho biết khóa có hay không), việc tách đếm `inbound_unrouted`, không việc vào; gói tới `/hooks/{source}` không khóa → ingest nhận nhưng việc tách `dead`, không tới shop nào | 9, 10 | `TestRoutedBadKeyIs404WithoutDatabase` (90), `TestWebhookRouted_SignalOnly` (10) |
| S | Nguồn hãng không ký payload mà `VerifySignature` trả `true` vô điều kiện | Nguồn không có chữ ký phải ghi rõ trong adapter và chỉ dựa vào route key + tra lại; contract test kiểm nguồn có chữ ký từ chối chữ ký sai | 3, 10 | `carriertest.Run` ca Webhook (`TestContractFake`, `TestContractVTP`, 3), `TestVerifyWebhook` (vtp) |
| T | Hai tài khoản trùng mã vận đơn → ghép nhầm đơn | Mọi lần tra đi theo `(carrier_account_id, tracking_code)`; trùng trong cùng hãng → "Cần xem" `tracking_conflict` | 1, 10, 32 | `TestSignal_SameTrackingTwoAccounts` (10), `TestSchemaM3_TrackingUniquePerCarrier` (1), `TestAttachTrackingCode_TakenByOther` (12) |
| T | Tin lặp, sai thứ tự, tin về trước kết quả tạo | Máy trạng thái thuần Go, khóa dedupe theo hãng/tài khoản; tin chưa khớp được giữ và khớp sau | 7, 8, 10 | `TestDecide_ShuffledJourney` (rapid, 7), `TestApply_PickupDeliverDuplicateLate`, `TestApply_PropertyShuffledBatches` (8), `TestWebhookRouted_EarlyAndRevoked` (10) |
| D | Dồn hàng nghìn webhook (thật hay giả) làm nghẽn | `ingest` không chạm database nghiệp vụ; trùng gộp theo khóa dedupe; giới hạn thân của M0; tra bù gộp theo vận đơn | 10, 48 | `loadtest/k6/carrier_webhooks.js` qua `loadtest/carrier_run.sh` (48, bài đo tải, không phải test Go), `TestConcurrentSameBodyOneRowOneJob`, `TestInFlightLimit` (webhooks) |
| I | `shipment_events.raw` giữ địa chỉ, SĐT người nhận do hãng gửi | Chỉ giữ trạng thái, thời điểm, mã; trạng thái con, lý do qua `logging.ScrubText` (cả ở vận đơn, việc gọi lại) | 8, 10 | `TestApply_RawHasNoPhone` (8) |

## (4) Kế toán → tệp bảng kê → kho tệp → worker → `cash`

| STRIDE | Mối đe dọa | Cách xử lý | Task | Test |
|---|---|---|---|---|
| T | Sửa trộm số tiền bảng kê (sửa tệp sau khi nhập, sửa dòng trước khi chốt) | Tệp băm sha256 lúc nhập, lưu bucket riêng tư; `crm_app` không có quyền sửa `file_sha256` và cột số tiền của dòng bảng kê (chỉ cột kết quả khớp); người nhập và người chốt ghi audit; chốt mang `version` | 31, 32 | `TestSchemaM3Cash_Constraints` (30), `TestCodStatementsAPI` (31), `TestCodStatementConfirmAPI` (32) |
| T | Cùng bảng kê nhập hai lần; một vận đơn có trong hai bảng kê | Unique `(tenant_id, carrier_key, file_sha256)`: cùng nội dung (kể cả tên khác, tài khoản khác cùng hãng) → `DuplicateStatementError`; dòng khớp vận đơn đã trả ở bảng kê khác → `duplicate`, không ghi tiền; mỗi dòng ghi tiền đúng một lần (khóa `idempotency_key` của bút toán) | 31, 32 | `TestImport_DuplicateRejected` (31), `TestConfirm_Duplicate`, `TestConfirm_ParallelStatementsNoDeadlock` (32), `TestConfirm_DuplicateBeforeDelivered` (140) |
| T | Hai kế toán chốt cùng lúc → ghi trùng tiền | Khóa dòng bảng kê rồi so `version`; người sau 409 | 32 | `TestConfirm_Concurrent` (32), `TestM3Chaos_TwoAccountantsConfirm` (e2e) |
| R | Chối bỏ thao tác tiền (nhập, chốt, điều chỉnh, đóng nghĩa vụ hoàn "không hoàn") | Audit mọi thao tác `cash` (người làm, giờ, lý do) trong cùng transaction; sổ chỉ ghi thêm (trigger chặn `UPDATE`/`DELETE`); sửa sai bằng bút toán đảo có lý do | 2, 30, 32, 33 | `TestLedgerIsAppendOnly` (M1), `TestM3AppendOnly` (2), `TestCodAdjustAPI`, `TestPaymentsAPI_RefundObligations` (33: audit điều chỉnh, chi, miễn hoàn) |
| T | Phần mềm ghi bút toán lệch hai vế | Constraint trigger kiểm cân lúc commit (M1), mở rộng cho loại mới | 2 | `TestTI10_DatabaseRejectsBadTransfer`, `TestCODLedgerM3Property` (2), `TestDatabaseRejectsUnbalancedTransfer` (M1) |
| D | Tệp `.xlsx` độc (bom zip, hàng triệu dòng, ô khổng lồ, công thức) làm tê liệt worker | `xlsx.ReadRows` với `Limits` (cỡ tệp, giải nén, số dòng); ô công thức lấy giá trị đã tính sẵn trong tệp, không tính lại; CSV qua `encoding/csv` có trần dòng, cột, ký tự; tệp quá cỡ tải lên bị từ chối trước khi đọc; lỗi → `parse_failed` | 31 | `TestImport_ZipBombFailsFast`, `TestImport_FormatErrorsFailStatement` (50.001 dòng), `TestImport_XlsxFormulaUsesCachedValue` (31) |
| I | Tệp bảng kê chứa tên, SĐT khách lọt vào database, log | Dòng bảng kê chỉ giữ mã vận đơn và số tiền; tệp gốc ở bucket riêng tư, tải qua URL ký có hạn; giữ 400 ngày | 31 | `TestImport_PersonalDataNotStored` (31) |
| E | Nhân viên kho, bán hàng xem hay chốt tiền | Nhập, chốt bảng kê, điều chỉnh, ghi hoàn chỉ ở Chủ và Kế toán; miễn hoàn (`cash.refunds.waive`) chỉ Chủ; Quản lý chỉ đọc sổ COD (`cash.cod.read`) và ghi phiếu thu; Bán hàng chỉ ghi phiếu thu (`cash.payments.record`); Kho chỉ ghi phiếu thu trên đơn (đi kèm Sửa đơn hàng, từ 28/12/2026), không có quyền `cash.*` khác | 4 | `TestDefaultRoles_Content`, `TestEnsureDefaultRoles_M3` (identity, 4), `TestCodStatementsAPI` (Kho 403) |

## (5) `events` → consumer `cash` (sổ COD theo sự kiện vận đơn)

| STRIDE | Mối đe dọa | Cách xử lý | Task | Test |
|---|---|---|---|---|
| T | Sự kiện chạy lặp ghi tiền hai lần | Khóa `idempotency_key` theo vận đơn và bước (`expected:<vận đơn>`, `<loại>:<vận đơn>:<seq>`) duy nhất; khóa `evt:<sự kiện>:<loại>` của M1 vẫn chặn ghi lặp; `cash.Post` trả `created=false` | 29 | `TestConsumerIsIdempotent`, `TestPostings_VC08DeliveredReplayed`, `TestPostings_M1KeysAndBadCollected` (29) |
| T | Vận đơn không hiện hành ghi tiền cho đơn | Fulfillment bỏ qua tin của vận đơn không hiện hành (`orders.current_shipment_id`): chỉ ghi lịch sử, mở `not_current_moved` khi hàng đi; trạng thái không đổi nên không phát `shipment.status_changed`, cash không ghi gì | 8, 29 | `TestApply_LateEventsOfReplacedShipment` (8), `TestDecide_PlanCases` (7) |
| T | Hãng đảo "đã giao" khi tiền đã về shop → tự trừ tiền sai | Không tự động: cash giữ số dư, mở phát hiện đối chiếu `remitted_then_returned` và gửi cảnh báo; kế toán điều chỉnh có xem trước và token; nhân viên sửa tay trạng thái bị chặn (`ErrCorrectionBlocked`) | 27, 33 | `TestPostings_ReversalAfterRemit` (29), `TestAdjust_TI08ReverseRemitted` (33), `TestCorrection_BlockedByRemittance` (27) |

## (6) Tệp nhãn và kho tệp

| STRIDE | Mối đe dọa | Cách xử lý | Task | Test |
|---|---|---|---|---|
| I | Nhãn (có địa chỉ, SĐT người nhận) tải được bởi người ngoài | Mục đích tệp `carrier_label` ở bucket riêng tư; URL ký ngắn hạn; tải cần `fulfillment.print` theo kho; lô nhãn dọn sau 30 ngày | 4, 16 | `TestLabelBatchAPI` (16: không quyền in 403, kho khác đọc lô 404) |
| D | PDF nhãn khổng lồ do hãng trả làm đầy đĩa | Giới hạn 20 MB khi tải; vượt → lỗi lô `too_large`, không lưu tệp | 16 | `TestLabelsDownloadGuards` (vtp), `TestLabels_BadFiles` (16) |

## Rủi ro còn mở (ghi lại, không chặn M3)

| Rủi ro | Vì sao chấp nhận / khi nào xử lý |
|---|---|
| Khóa API hãng thật chưa có. Adapter API Viettel Post (`internal/adapters/carrier/vtp`) đã viết và qua contract trên máy giả `vtptest`, nhưng chưa nối: `carrier.All` chỉ đăng ký khóa `vtp` dạng nhập tay (`manual.New(vtp.Key)`), BEST, SPX còn là khung trả `ErrNotSupported`; `wireM3` (`cmd/crm/wire_m3.go`) chỉ gọi `carrier.All` khi `carrier.FakeOn` (ngoài production, có `FAKECARRIER_URL`), production không có adapter nào, chỉ tài khoản nhập mã tay (`carrier.ManualKeys`) | Chờ chủ shop OK gọi hãng thật (Task 49, mục "Việc cần chủ shop"). Khi nối `vtp.New` phải rà lại các dòng (2), (3), (6) trên máy thử của hãng |
| Xoay khóa `FIELD_ENC_KEYS` chưa có mã hóa lại hàng loạt | Ngoài phạm vi M3; RUNBOOK ghi cách thay khóa từng tài khoản (Task 49) |
| `FindWebhookDelivery` (`queries/platform/webhooks.sql`) vẫn chỉ lọc `source`, `body_sha256`, không lọc `body_kind='event'` (Task 90 ghi, rà lại ở Task 140) | Va chạm sha256 giữa thân thô và sự kiện đã chuẩn hóa chỉ trên lý thuyết (cùng UNIQUE `(source, body_sha256)` của 0009); thêm điều kiện khi có task chạm câu này |
| Migration `0291` thêm `CHECK` có quét bảng dưới khóa ACCESS EXCLUSIVE (Task 90 ghi) | Bảng còn nhỏ trước ngày mở; RUNBOOK ghi khi deploy |
