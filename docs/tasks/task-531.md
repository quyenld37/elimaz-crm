# Task 531 — Lọc người bán ở các danh sách tiền (cash) và đường đọc M3

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m5-website-flash-sale.md` (task điều phối giao, không có trong tệp PLAN; số toàn cục 531; nguồn: QĐ-527-3 ở `docs/tasks/task-527.md`); nền: kế hoạch M3 `../../docs/superpowers/plans/2026-11-18-crm-m3-van-chuyen.md` (Task M3-29–M3-32, M3-48). Loại việc (quy trình mục 3): B (lỗ bảo mật tìm thấy: test đỏ trước, rồi sửa)

## Chẩn đoán

API chạy với người bán mặc định (spec 04 mục 14 bước 0, QĐ-527-1). Task 527 chặn route vận đơn; các đường của module
cash không kiểm người bán: danh sách bảng kê, chi tiết bảng kê, lệch đối soát, quá hạn chưa có tiền, phát hiện đối
chiếu, nghĩa vụ hoàn, phiếu của đơn đọc được tiền của người bán khác; nhập bảng kê bằng tài khoản hãng của người bán
khác, chốt bảng kê, ghi phiếu thu, chi/miễn hoàn của người bán khác cũng không bị chặn (QĐ-527-3 ghi "nhập bảng kê đã
chặn" — rà lại mã: `statement.Import` chỉ đọc `carrier_accounts_v` theo mã, không so người bán).

Rà các đường M3 khác (vận chuyển, kho; mọi `handlers_*.go` ngoài cash): thêm hai lỗ cùng loại 527 — phiếu nhặt hàng
(`GET /picking-list?shipmentIds=`: vận đơn theo mã chỉ kiểm phạm vi kho, lộ mã đơn, SKU, tiền thu hộ) và giữ hàng quá hạn
(`GET /inventory/aged-reservations`: trả mã, số đơn của người bán khác). Đã lọc sẵn: báo giá, tài khoản hãng của đơn,
phiếu trả, đóng gói, báo cáo tồn/hãng, mọi route vận đơn (527). Không có chiều người bán theo thiết kế: cài đặt vận
chuyển, kho, địa giới, phiếu kho, kiểm kê, hàng hoàn cũ (theo kho). Tài khoản hãng và cài đặt hãng cho website: xem
QĐ-531-4.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences / grep): thêm `cash.CheckSeller`, kiểu `cash.ScopeKind`, 3 hằng
  `cash.ScopeStatement`, `cash.ScopeCarrierAccount`, `cash.ScopeRefundObligation` (mới). Thêm tham số `seller uuid.UUID`
  (sau `tx`) vào `Service.ListDiscrepancies` (chỗ gọi: `handlers_cod_statements.go`, `statement/match_test.go:300`),
  `Service.ListOverdue` (`handlers_cod_statements.go`, `match_test.go:483`), `Service.ListRefundObligations`
  (`handlers_payments.go`, `refunds_test.go:51, 136`), `Service.ListReconcileFindings` (`handlers_cod_adjust.go`,
  `reconcile/nightly_test.go:71, 351`); thêm trường bắt buộc `SellerID` vào `cash.StatementListFilter`
  (= `statement.ListFilter`; chỗ dựng: `handlers_cod_statements.go`, 4 chỗ `import_test.go:607–618`). Gói con nội bộ
  `lists.Discrepancies`, `lists.OverdueList` thêm tham số seller (chỉ cash gọi). httpapi (`seller_scope.go`): helper
  riêng mới `asDefaultSeller` (527 `sellerOwns` chuyển sang dùng nó, không đổi hành vi), `cashSellerOwns` (gọi ở
  `GetCodStatement`), `cashSellerWrite` (refusableWrite + cashSellerOwns: `ImportCodStatement` theo tài khoản hãng,
  `ConfirmCodStatement`, `PayRefundObligation`, `WaiveRefundObligation`), `listSeller` (người bán mặc định; tenant chưa có
  người bán → uuid.Nil, danh sách rỗng như trước — `TestReconcileFindingsAPI` gọi khi tenant chưa có người bán),
  `sellerRead` (catalogRead + listSeller: `ListCodStatements`, `ListCodDiscrepancies`, `ListCodOverdue`,
  `ListReconcileFindings`, `ListRefundObligations`); `sellerOrder` (527) gọi thêm ở `RecordPayment`, `ListOrderPayments`.
  `handlers_labels.go`: hàm riêng `pickingFor` tách từ `GetPickingList` (gocognit > 20 khi thêm kiểm người bán).
  Kho: thêm trường bắt buộc `SellerID` vào `inventory.AgedPage` (chỗ dựng: `handlers_inventory_aged.go`; test:
  helper `invEnv.aged` + 3 ca lỗi `aged_test.go:222–224` (lỗi trước khi đọc), `aged_explain_test.go` 5 ca qua một chỗ
  gọi); `GetPickingList` gọi `sellerShipment` (527) cho từng mã vận đơn. Test: hàm `uploadCSV` tách từ
  `m3Env.uploadStatement` (dùng chung với test mới), trường `files` của `sellerEnv`; `sellerCall`, `expectNotFound`,
  `scalar` tách từ `TestShipmentRoutes_OtherSellerNotFound`/`snapshot` của 527 (jscpd: test mới cùng khuôn).
- Gói phụ thuộc ngược (go list): nhập `internal/modules/cash`: cmd/crm, internal/httpapi, internal/testkit/codtest và
  test của các gói cash — chỉ httpapi và test cash gọi các hàm đổi chữ ký. `inventory.AgedPage`: chỉ httpapi và test
  inventory dựng.
- Operation OpenAPI bị chạm, oasdiff: không đổi hợp đồng (người bán khác → 404 như mã lạ đã có trong mô tả; danh
  sách chỉ ít dòng hơn). Hành vi đổi ở: listCodStatements, getCodStatement, importCodStatement, confirmCodStatement,
  listCodDiscrepancies, listCodOverdue, listReconcileFindings, listRefundObligations, payRefundObligation,
  waiveRefundObligation, recordPayment, listOrderPayments, getPickingList, listAgedReservations.
- Chỗ dùng trên màn hình: không đổi console (cùng hợp đồng); hôm nay chỉ một người bán thật nên dữ liệu thật không đổi.
- Câu sqlc, bảng, pha migration: tệp mới `queries/cash/seller_scope.sql` (3 câu đọc người bán theo khóa chính); thêm
  điều kiện người bán vào `ListStatements`, `ListDiscrepancies` (cả ba nhánh), `ListOverdue`, `ListRefundObligations`,
  `ListRunFindings` (phát hiện gắn vận đơn của người bán khác bị ẩn; phát hiện cấp tenant, không vận đơn, vẫn hiện —
  QĐ-531-2), `AgedReservations` (queries/inventory/aged.sql: người bán của số dư mà dòng giữ, câu con theo khóa chính
  của `stock_balances`). Không migration, không bảng mới.
- Test kế hoạch truy vấn: `TestM3ListPlans_Large` (cash) đổi tham số theo câu (thêm seller); `TestAgedReservations_Plan`
  (inventory): dữ liệu mẫu thêm người bán thứ hai 10.000 biến thể có số dư (với 100 dòng số dư, planner quét cả bảng
  nhỏ cho câu con — Seq Scan; số dư thật lớn hơn nhiều; ca kiểm không đổi).
- Test sẽ chạy: mới `TestCashRoutes_OtherSellerNotFound`, `TestCashLists_OtherSellerHidden` (internal/httpapi),
  `TestCheckSeller` (cash), `TestAgedReservations_OtherSellerHidden` (httpapi), thêm 2 ca phiếu nhặt hàng vào
  `TestShipmentRoutes_OtherSellerNotFound` (+1 đối chứng 200); sửa và chạy lại các test cash, inventory có chỗ gọi đổi;
  ci-task theo gói đổi (cash, inventory là vùng rủi ro cao: cả bộ hai vùng).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (không có hàm người bán
  chung); `fulfillment.CheckSeller`, `httpapi.sellerOrder`, `sellerShipmentCOD`, `catalog.DefaultSeller` (Task 527).
- Dùng lại / viết mới vì: dùng lại `catalog.DefaultSeller`, `sellerOrder` (đường theo mã đơn), mẫu `CheckSeller` của
  527. Viết `cash.CheckSeller` riêng trong cash vì đối tượng (bảng kê, nghĩa vụ hoàn) là bảng của cash, câu SQL phải
  nằm trong module sở hữu (luật Go 7, 8); không gộp với `fulfillment.CheckSeller` (khác module, khác sentinel, khác lý
  do thay đổi). Tài khoản hãng của lần nhập kiểm qua `cash.CheckSeller` (cash đã đọc `carrier_accounts_v` cho nhập
  bảng kê) thay vì thêm loại vào fulfillment để sentinel 404 là của cash (`carrier_account_not_found` như cũ).

## Soát thiết kế

- 5.1 (đúng module): SQL người bán trong `queries/cash`, hàm công khai ở cash; httpapi chỉ lấy người bán mặc định.
- 5.2 (quyền): người bán là trục thứ hai cạnh quyền `cash.*`; khác → cùng 404 như mã lạ; danh sách lọc trong SQL.
- 5.3 (tenant): mọi câu trong tx tenant (RLS); `seller_id` đọc qua view công bố `carrier_accounts_v`, `shipments_v`,
  `orders_v` (cash đã đọc các view này).
- 5.4 (lỗi): sentinel có sẵn `ErrStatementNotFound`, `ErrCarrierAccountNotFound`, `ErrObligationNotFound`,
  `ErrOrderNotFound`; không mã lỗi mới, không đổi errors*.go.
- 5.5 (hiệu năng): điều kiện người bán đi theo khóa chính (câu con vô hướng ở chỗ chưa nối bảng có seller, như 527
  tránh Hash Join quét bảng lớn); `TestM3ListPlans_Large` giữ "không Seq Scan".
- 5.6–5.9, 5.11: không áp dụng: không bảng, migration, thư viện, lệnh nền, cấu hình mới.
- 5.10: không áp dụng: không đổi giới hạn tốc độ.
- 5.12: test theo mẫu `seller_scope_test.go` (527).
- 6.1 (transaction): kiểm người bán trong cùng tx với thao tác, trước khóa; `seller_id` của tài khoản hãng, đơn không
  đổi nên không có khe giữa kiểm và khóa.
- 6.2 (gửi lại): 404 là lỗi nghiệp vụ → không lưu khóa chống trùng (refusableWrite / isCashRefusal / lỗi refund đã có).
- 6.3 (RetryTx): helper không giữ biến ngoài.
- 6.4–6.11, 6.13: không áp dụng: không thêm khóa, tiền, hàng chờ, gọi ra ngoài, đồng hồ.
- 6.12 (dữ liệu cá nhân): không log gì mới.

## Quyết định thay chủ shop

- QĐ-531-1: làm ở lớp API với người bán mặc định như QĐ-527-1 (không RLS theo người bán, không cột seller mới trên
  bảng cash). Danh sách: tham số seller bắt buộc trong hàm của cash, lọc trong SQL. Phương án khác: thêm cột
  `seller_id` vào `cod_statements`, `refund_obligations` (migration, khóa ngoại ghép) — để bước 2 (tài khoản người bán).
- QĐ-531-2: "Phát hiện đối chiếu" đêm chạy cho cả tenant: phát hiện gắn vận đơn chỉ hiện cho người bán của vận đơn;
  phát hiện không gắn vận đơn (tổng sổ cả tenant `ledger_nonzero`, `skipped`…) vẫn hiện — đó là kiểm toàn vẹn sổ của
  shop vận hành tenant, ẩn đi sẽ giấu cảnh báo khỏi người duy nhất xử lý. Phương án khác: ẩn hết phát hiện không vận
  đơn (mất cảnh báo) hay chạy đối chiếu theo người bán (đổi lệnh nền, ngoài phạm vi).
- QĐ-531-4: tài khoản hãng (`/carrier-accounts`: danh sách, sửa, khóa API, kiểm kết nối, đồng bộ địa giới) và cài đặt
  hãng cho website (`/web-carriers`) giữ nguyên, không lọc người bán: đây là cấu hình cấp shop mà hợp đồng chủ ý cho
  chủ shop quản cho mọi người bán (`createCarrierAccount` nhận `sellerId`; spec 04 mục 14 bước 1: nhân viên ELIMAZ vận
  hành cả hàng đối tác; website là một cửa hàng chung); không trả khóa API ra ngoài. Đổi ở đây là đổi hợp đồng.
  Phương án khác: chỉ cho tài khoản của người bán mặc định (bỏ `sellerId`) — để bước 2 (cổng người bán, phạm vi người
  bán ADR-18), ghi ở Việc phát hiện thêm.
- QĐ-531-3: đường ghi của cash (nhập, chốt bảng kê, ghi phiếu, chi/miễn hoàn) cũng chặn người bán khác (404) dù tên
  task nói "đường đọc": cùng lỗ, cùng cách sửa, một dòng mỗi handler. Phương án khác: để task sau (bỏ ngỏ lỗ ghi tiền).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Test đỏ trước khi sửa: người bán khác đọc/ghi được tiền, danh sách lộ dòng | `TestCashRoutes_OtherSellerNotFound`, `TestCashLists_OtherSellerHidden`, `TestAgedReservations_OtherSellerHidden`, 2 ca phiếu nhặt hàng của `TestShipmentRoutes_OtherSellerNotFound` (httpapi) | cùng lệnh go test -run ở dòng dưới, chạy trước khi sửa mã | `GET /api/v1/cod-statements/… của người bán khác = 200`, `POST …/confirm … = 200`, `POST /api/v1/cod-statements … = 202`, `…/waive … = 200`, `tiền của người bán khác đổi: trước confirmed:1\|matched:1\|open:0:1… sau confirmed:1\|confirmed:2\|waived:0:2…`, `/api/v1/cod/discrepancies có … NGOAI2 của người bán khác`; `giữ hàng quá hạn có đơn … của người bán khác`; `GET /api/v1/picking-list?shipmentIds=… của người bán khác = 200` |
| 7 route tiền theo mã (đọc bảng kê, chốt, nhập bằng tài khoản hãng của người bán khác, phiếu của đơn: đọc, ghi; chi hoàn, miễn hoàn) → 404 `not_found`, tiền và audit không đổi; đối chứng 2 GET của người bán mặc định → 200 | `TestCashRoutes_OtherSellerNotFound` | `go test -count=1 -run '^(TestAgedAPI_Scope\|TestAgedAPI_Settings\|TestAgedReservations_OtherSellerHidden\|TestCashLists_OtherSellerHidden\|TestCashRoutes_OtherSellerNotFound\|TestCodAdjustAPI\|TestCodStatementConfirmAPI\|TestCodStatementsAPI\|TestLabelBatchAPI\|TestPackingAPI\|TestPaymentsAPI_Record\|TestPaymentsAPI_RefundObligations\|TestPickingListAPI\|TestReconcileFindingsAPI\|TestShipmentLists_OtherSellerHidden\|TestShipmentRoutes_OtherSellerNotFound)$' ./internal/httpapi/` | `ok elimaz.com.vn/crm/internal/httpapi 3.412s` |
| Danh sách bảng kê, lệch đối soát (dòng ngoài hệ thống, phần còn mở), quá hạn, phát hiện đối chiếu, nghĩa vụ hoàn chỉ có tiền người bán mặc định; phát hiện cấp tenant vẫn hiện (QĐ-531-2) | `TestCashLists_OtherSellerHidden` | như trên | ok |
| Phiếu nhặt hàng: mã của người bán khác (riêng hay lẫn với mã của mình) → 404; của mình → 200 | `TestShipmentRoutes_OtherSellerNotFound` (thêm 2 ca + 1 đối chứng) | như trên | ok |
| Giữ hàng quá hạn chỉ có đơn của người bán mặc định | `TestAgedReservations_OtherSellerHidden` | như trên | ok |
| Test cũ của các route chạm vẫn xanh (nhập/chốt bảng kê, lệch, quá hạn, đối chiếu khi chưa có người bán, phiếu thu, nghĩa vụ hoàn, giữ hàng quá hạn, phiếu nhặt) | `TestCodStatementsAPI`, `TestCodStatementConfirmAPI`, `TestReconcileFindingsAPI`, `TestPaymentsAPI_Record`, `TestPaymentsAPI_RefundObligations`, `TestAgedAPI_Scope`, `TestAgedAPI_Settings`, `TestPickingListAPI`, `TestPackingAPI`, `TestLabelBatchAPI`, `TestCodAdjustAPI` | như trên | ok (ci-task lượt 1 đỏ `TestReconcileFindingsAPI: chưa chạy: 404` → thêm `listSeller`) |
| `cash.CheckSeller`: 3 loại, người bán mình nil, người bán khác / mã lạ → sentinel của loại, loại lạ → lỗi khác | `TestCheckSeller` (cash) | `go test -count=1 -run '^TestCheckSeller$' ./internal/modules/cash/` | `ok elimaz.com.vn/crm/internal/modules/cash 1.128s` |
| Hàm cash đổi chữ ký vẫn đúng (bảng kê, quá hạn, đối chiếu, nghĩa vụ hoàn) | `TestListStatements`, `TestListOverdue`, `TestNightly_*`, `TestMatch*`, `TestConfirm*` (statement, reconcile); `TestRefund_CancelledDepositTI09`, `TestRefundsConsumer_*`, `TestExchangeCredit_*` (cash) | `go test -count=1 -run '^(TestListStatements\|TestListOverdue\|TestNightly_.*\|TestMatch.*\|TestDiscrep.*\|TestConfirm.*)$' ./internal/modules/cash/internal/statement/ ./internal/modules/cash/internal/reconcile/` | `ok …/cash/internal/statement 4.614s`, `ok …/cash/internal/reconcile 4.321s` |
| Giữ hàng quá hạn: kế hoạch không Seq Scan khi lọc người bán; ca cũ đúng | `TestAgedReservations_Plan`, `TestAged*` (inventory) | `go test -count=1 -run '^TestAged' ./internal/modules/inventory/` | `ok elimaz.com.vn/crm/internal/modules/inventory 7.721s`; trước khi thêm người bán thứ hai vào dữ liệu mẫu: `kế hoạch có Seq Scan: [Limit Sort Bitmap Heap Scan BitmapOr … Result Seq Scan]` |
| Cổng tĩnh + test gói đổi và phụ thuộc (ALL theo điểm tách), gồm `TestM3ListPlans_Large` (cash) | ci-task | ci-task (bể github) | `REMOTE-TEST XANH …/actions/runs/46169694523`, `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh 9d0be8e9…)`; lượt 1–3 đỏ: gocognit `GetPickingList`, 8 đoạn trùng jscpd, `TestReconcileFindingsAPI` 404 (tenant chưa có người bán), nolintlint/revive — đã sửa |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Không gộp main trước reviewer: nhánh tách từ task-527, ghi chú điều phối "không merge main cho tới khi 527 vào main";
  lúc review (29/11) 527 (a658fd08) chưa có trên main. Điều phối gộp sau.
- Thay đổi cấu trúc nhỏ (tách `asDefaultSeller`, `pickingFor`, helper test `expectNotFound`/`scalar`/`uploadCSV`) cùng
  commit với hành vi: chỉ để qua jscpd, gocognit cho mã mới của task, không dời tệp, không đổi tên.

## Việc phát hiện thêm

- Bước 2 (tài khoản người bán): tài khoản hãng, cài đặt hãng cho website, sự kiện hãng không khớp
  (`/carrier-events/unmatched`, có `carrier_account_id`), dòng phiếu kho, kiểm kê theo biến thể của mọi người bán cần
  phạm vi người bán (QĐ-531-4); hôm nay là cấu hình/vận hành cấp shop.
- Chống trùng bảng kê theo `(tenant, carrier_key, file_sha256)` (`cod_statements_file_key`): nhập đúng tệp mà người bán
  khác đã nhập qua tài khoản cùng hãng trả 409 `statement_duplicate` kèm mã bảng kê của người bán kia (GET mã đó → 404).
  Cần đúng từng byte tệp; bước 0 không xảy ra (mỗi tài khoản hãng một bảng kê riêng). Sửa gốc: khóa theo tài khoản hãng
  (migration) hoặc che mã khi bảng kê trùng của người bán khác — để bước 2 (hook bảo mật nêu sau commit f397e276).
- `GET /warehouses/{id}/pickup` đọc qua `catalogRead` không kiểm phạm vi kho (agent rà phát hiện, không thuộc chiều
  người bán, chưa kiểm sâu) — để điều phối xem.

## Reviewer

Kết luận: ĐẠT (lượt 1). Không có phát hiện về tính đúng hay an toàn. Reviewer xác nhận: mọi route `cod-statements*`,
`cod/*`, `refund-obligations*`, `orders/{id}/payments` đều kiểm người bán (527 hoặc 531); không còn chỗ gọi chữ ký cũ;
mã lạ và người bán khác cùng sentinel; SQL chỉ đọc view công bố. Ghi chú không bắt buộc (giữ nguyên): `ListOrderPayments`
với đơn không có trong tenant trả 404 (đã thế từ trước qua `OrderForPayment`; giờ thêm người bán); nhánh
`remitted_then_returned` của lệch đối soát chưa có dữ liệu mẫu trong test httpapi (cùng điều kiện với nhánh
`open_remainder` đã có test).

## Gộp vào main

Gộp `task-531` (ec57b5fd) vào main 6ab86ac0 (đã có Task 527 và Task 524 5b0922cf), 29/11.

Xung đột (6 tệp), cùng một gốc: Task 524 (main) thêm bộ lọc theo đơn cho `GET /refund-obligations` (`RefundFilter{Status,
OrderID}`), Task 531 (nhánh) thêm lọc người bán cho cùng câu và hàm. Giữ đủ cả hai:
- `queries/cash/refunds.sql` `ListRefundObligations`: điều kiện người bán của 531 + trạng thái + `order_id` của 524;
  tham số theo thứ tự `seller_id, status, order_id, before, lim`.
- `internal/modules/cash/internal/store/refunds.sql.go`: không sửa tay, sinh lại bằng `make gen` (Params có `SellerID`,
  `Status`, `OrderID`, `Before`, `Lim`).
- `cash.ListRefundObligations(ctx, tx, seller uuid.UUID, f RefundFilter, before, limit)`: chữ ký gộp; doc nêu ADR-29.
- `handlers_payments.go`: `sellerRead` (531) + dựng `RefundFilter` từ `status`, `orderId` (524).
- `refunds_test.go`: hai chỗ xung đột + helper `listObligations` của 524 (không xung đột chữ nhưng gãy build) truyền
  `e.seller`.
- `m3_plans_test.go`: hai ca kế hoạch `listRefundObligations` (mọi đơn, theo đơn) nhận đủ 5 tham số, người bán `seed.Own()`.
Hệ quả: lỗ "refund-obligations chưa lọc người bán" ghi ở Task 527 (gộp) được 531 đóng cả cho bộ lọc theo đơn của 524.

Bằng chứng: `go build ./...` qua; `go vet` cash, httpapi, inventory, cmd/crm, tests/arch, mọi `internal/modules/...`,
testkit, tests, tools qua; `make gen` không còn chênh. Test từ xa: `CRM_CI_POOL_SLOTS=vps=0 CRM_CI_LABEL=integrate-main-531
scripts/ci/merge-test.sh 6ea4ec71 HEAD` (gói: cmd/crm, internal/httpapi, internal/modules/cash/..., internal/modules/inventory,
tests/arch; -race: httpapi, cash/..., inventory) → `REMOTE-TEST XANH https://github.com/quyenld37/elimaz-crm/actions/runs/46191807991`,
`MERGE-TEST XANH (github)` (cổng tĩnh + 6 phần test xanh, 54 phút máy). Không có test chập chờn.

Reviewer (gộp): ĐẠT lượt 1, không có phát hiện về tính đúng. Xác nhận: hai bên giữ đủ (lọc người bán 531 + lọc đơn 524);
thứ tự tham số `$1..$5` khớp hai ca `m3_plans_test`; chỉ còn 3 chỗ gọi `ListRefundObligations` (handler, service, test)
đều theo chữ ký mới; 40 tệp stage trùng `git diff main...task-531`.
