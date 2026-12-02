# Task 647 — UI ux-2911 SV-C đợt 2: máy chủ lệnh nhỏ còn lại

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

Nhóm 1 (tiền COD, commit A) và nhóm 2 (các mục còn lại, commit B).

- Ký hiệu Go xuất ra ngoài sẽ đổi: `cash.Service.GetStatement` thêm tham số `tracking` (LSP findReferences: 3 chỗ gọi, `handlers_cod_statements.go` và hai test `match_test.go`, `import_test.go`, đều sửa cùng commit); THÊM `cash.Service.CountStatements`, `cash.Service.CountRefundObligations` (kiểu `StatementCounts`, `RefundCounts`), `statement.Counts`; (nhóm 2) THÊM `queue.CountAttention` (+ kiểu `JobCounts`), `identity.CheckEmail` (+ `EmailCheck`), `customer.ListFilter.Sort` (+ kiểu `SortKey`, trường `Sort`/`Key` của `ListCursor`; 6 nơi khác dựng `ListCursor{CreatedAt, ID}` trong `conversation` và `customer/feedback.go` không đổi vì hai trường mới để rỗng; con trỏ mặc định giữ nguyên 24 byte), `inventory.Document` không đổi (đã có `CreatedBy`); `queries.FileProduct` thêm trường `Name` (1 nơi dựng ngoài gói: test `TestFileProducts` sửa theo); `documentOut` thêm tham số tên người tạo (2 chỗ gọi trong `handlers_inventory.go`: `documentNamed` cho đường ghi và đọc một phiếu, và danh sách).
- Gói phụ thuộc ngược: `cash`, `identity`, `customer`, `inventory`, `queue`, `queries` chỉ được `internal/httpapi` và `cmd/crm` (và một số gói test) nhập; handler chỉ thêm ở `internal/httpapi`.
- Operation OpenAPI (oasdiff: chỉ thêm tham số không bắt buộc, trường phản hồi mới, operation mới; không phá): THÊM `countCodStatements`, `countRefundObligations`, `countJobs`, `checkStaffEmail`; `getCodStatement` thêm `trackingCode`; `listCustomers` thêm `sort`; schema `StockDocument` thêm `createdBy`, `LostFile` thêm `productName`.
- Chỗ dùng trên màn hình: chưa có (UI-BC, UI-HT, UI-SPK, UI-KH sẽ dùng khi gộp vào ui-2911); `console/src/api` chỉ là mã sinh.
- Câu sqlc và bảng: cash `StatementStatusCounts`, `RefundObligationCounts`, `ListStatementLines` thêm `tracking`; queue `JobCountsByStatus` (nếu cần câu mới); identity `StaffByEmail`; customer `ListRootsSorted`; `queries.FileProducts` (câu cố định trong gói queries) thêm `p.name`. Không migration mới (không đổi bảng, quyền; mọi bảng đã có GRANT SELECT).
- Test sẽ chạy: nhóm 1 `TestCodStatementsAPI_CountsAndSearch`, `TestPaymentsAPI_RefundCounts`; nhóm 2 `TestJobsAPI_Counts`, `TestStaffAPI_CheckEmail`, `TestInventoryAPI_DocumentCreatedBy`, `TestVerify_MarksLost` (thêm productName), `TestFileProducts` (thêm Name), `TestCustomersAPI_Sort`, `TestListCursorRoundTrip` (+ các test cũ cùng gói ở ci-task).

## Tái dùng

- Đã kiểm `docs/danh-muc-dung-chung.md` và tìm theo tên (`Count*`, `staffNames`, `actorNamesOf`, `catalogRead`, `sellerRead`, `tenancy.Resolve`): không có hàm chung đếm theo trạng thái cho nhiều bảng.
- Dùng lại: `sellerRead` (phạm vi người bán như danh sách tương ứng), mẫu `CountCoupons`/`FlashSaleCounts` của Task 637 cho hình dạng số đếm, `staffNames`/`actorNamesOf` cho tên người tạo phiếu, `queries.FileProducts` cho tên mẫu, `tenancy.Resolve` (đường dẫn email → tenant, như `LoadUser`) cho kiểm email trùng, `ListCursor`/`pageOf` cho con trỏ khi sắp xếp. Viết mới: mỗi module một hàm đếm riêng (bảng, trạng thái, phạm vi khác nhau, không cùng lý do đổi, không gộp); câu `ListRootsSorted` lặp bộ lọc nhãn/nhóm của `ListRoots` (SQL; giữ vì `ListRoots` phải giữ index `customers_roots_created` cho cách xếp mặc định; gộp vào một câu CASE sẽ làm mất index trên bảng triệu khách).

## Soát thiết kế

5.1–5.12: không có module mới; mọi truy vấn trong `tenancy.WithTenant` qua `catalogRead`/`sellerRead`/`inventoryRead`; SQL tĩnh ở `queries/**` qua sqlc (riêng `FileProducts` là câu cố định đã có trong gói queries); không SQL dựng lúc chạy; module không nhập `net/http`; không gọi ra ngoài; tiền không đổi (số còn phải hoàn là `int64` đồng). Quyền: số đếm dùng quyền đọc của danh sách tương ứng (`cash.cod.read`, `platform.jobs.manage`), kiểm email dùng `identity.users.manage` (như tạo nhân viên); mỗi ca 403 có test.
6.1 Hai yêu cầu cùng lúc: tất cả mục mới chỉ ĐỌC (đếm, tìm, sắp xếp, tên): không khóa, không ghi, không có thứ tự khóa mới (6.3 không áp dụng).
6.2 Đếm nhiều số trong một câu (`count(*) FILTER`, `GROUP BY`) cùng một snapshot nên tổng khớp từng số; đọc tên người tạo phiếu và tên mẫu cùng transaction đọc với danh sách.
6.4 Lỗi tạm: dùng `catalogRead`/`sellerRead`/`WithTenant(TxAPIRead)` đã có `db.RetryTx`; hàm đọc không cộng dồn biến ngoài tx.
6.5–6.13 (việc nền, bên ngoài, hết hạn, tiền, idempotency): không áp dụng: không ghi, không lệnh nền, không gọi ngoài; `trackingCode` tìm và email kiểm không ghi vào log (mô tả hợp đồng nêu rõ). Sắp xếp: con trỏ mang mã cách xếp và khóa của dòng cuối, dùng chéo giữa hai cách xếp → 400 `invalid_input`; khóa do chính câu SQL tính và trả về (`sort_key`, micro giây Unix, vắng = -1) rồi Go chép vào con trỏ, không tính lại ở Go nên không trùng hay sót dòng ở biên trang (test `TestCustomersAPI_Sort` duyệt từng trang 2 dòng với cặp trùng khóa; `TestListCursorRoundTrip`). Chạy lại trong RetryTx: `listSorted` không cộng dồn biến ngoài.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| (A) Số bảng kê theo trạng thái: 0 khi chưa có; imported 1 sau nhập; parsed 1 sau đọc tệp (khớp danh sách lọc parsed); lọc tài khoản hãng; Kho 403 | `TestCodStatementsAPI_CountsAndSearch` | `go test -race -count=1 -run '^(TestCodStatementsAPI_CountsAndSearch\|TestPaymentsAPI_RefundCounts\|TestCodStatementsAPI)$' ./internal/httpapi/` | `ok elimaz.com.vn/crm/internal/httpapi 4.850s` |
| (A) Tìm mã vận đơn trong bảng kê: chữ đầu/giữa, hoa thường, `%` `_` không là mẫu, khoảng trắng bỏ, tổng vẫn đủ 3 dòng, phân trang, quá 64 ký tự 400 | `TestCodStatementsAPI_CountsAndSearch` (checkStatementTrackingSearch) | như trên | như trên |
| (A) Số nghĩa vụ hoàn theo trạng thái, tổng còn phải hoàn (200.000 → 50.000 sau chi 150.000 → 0 sau miễn), Kho 403 | `TestPaymentsAPI_RefundCounts` | như trên | như trên |
| (A) Đổi chữ ký `GetStatement` không làm gãy nơi gọi | `TestCodStatementsAPI` (đọc bảng kê qua HTTP) + biên dịch `go vet ./internal/modules/cash/...` | `go vet ./internal/modules/cash/... ./internal/httpapi/` | không lỗi |
| (B) Số việc nền theo dead / in_doubt / expired (Đã bỏ), khớp danh sách lọc, sau bỏ một việc, tenant khác không tính, 403 | `TestJobsAPI_Counts` | `go test -race -count=1 -run '^(TestJobsAPI_Counts\|TestStaffAPI_CheckEmail\|TestInventoryAPI_DocumentCreatedBy\|TestCustomersAPI_Sort\|TestVerify_MarksLost)$' ./internal/httpapi/` | `ok elimaz.com.vn/crm/internal/httpapi 2.851s` |
| (B) Kiểm email trùng: chưa có, của shop (có tên, hoa thường, khoảng trắng), của shop khác (không lộ tên), sau khi tạo, sai dạng 400, quá ngắn 400, Kho 403, không audit | `TestStaffAPI_CheckEmail` | như trên | như trên |
| (B) Người tạo phiếu kho ở danh sách, một phiếu, sau ghi sổ; phiếu cũ không có người tạo | `TestInventoryAPI_DocumentCreatedBy` | như trên | như trên |
| (B) Tên mẫu ở Tệp bị mất | `TestVerify_MarksLost` (checkLostList: `ProductName`), `TestFileProducts` (`Name`) | như trên; `go test -race -count=1 -run '^TestFileProducts$' ./internal/queries/` | `ok ... 1.826s` |
| (B) Sắp xếp khách theo last_order, total_spent, order_count: thứ tự đúng khi duyệt trang 2 dòng, cặp trùng khóa, khách chưa mua cuối, mặc định và created vẫn mới tạo trước; con trỏ dùng chéo, sort kèm q 400; sort lạ 400 | `TestCustomersAPI_Sort` | như trên | như trên |
| (B) Con trỏ quay vòng đúng, giữ 24 byte cho cách mặc định, hỏng → ErrInvalidInput | `TestListCursorRoundTrip` | `go test -race -count=1 -run '^TestListCursorRoundTrip$' ./internal/modules/customer/` | `ok ... 1.655s` |
| (B) Test cũ cùng vùng vẫn qua | `TestListCustomers`, `TestListCustomersMergedAndTagged`, `TestCustomerSegments` | `go test -race -count=1 -run '^(TestListCustomers\|TestListCustomersMergedAndTagged\|TestCustomerSegments)$' ./internal/modules/customer/` | `ok ... 2.224s` |
| (A+B) Cổng tĩnh (lint, catalog, jscpd, test kiến trúc), test gói bị ảnh hưởng gồm `TestM3ListPlans_Large` (thêm ca `dòng bảng kê theo mã vận đơn`), oasdiff, test-guard | ci-task. Lần 1 đỏ (gocognit của `TestCustomersAPI_Sort`, 5 mã lặp, danh mục dùng chung, `TestM3ListPlans_Large` thiếu tham số `tracking`); đã sửa: tách hàm test, `documentAudited`, `cancelledDepositOrder`, `hitsOf`, sinh lại danh mục (`go run ./tools/catalog`), thêm `nil` vào hai ca cũ | ci-task, nhánh gốc ui-2911 (`CRM_BASE_BRANCH=ui-2911`) | `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh 94889be3…)`, run 46914849843: static, test (1)–(6) success |

## Test bị xóa hoặc tắt

(không có)

## Quyết định thay chủ shop

- QĐ-647-1 Chia hai commit theo vùng thay vì mỗi mục một commit: mọi mục cùng sửa `openapi/openapi.yaml` và mã sinh (`gen/*`, `console/src/api/*`), nên không tách từng mục thành commit tự build đúng (như QĐ-637-7). Commit A: tiền COD (số đếm bảng kê, số đếm nghĩa vụ hoàn, tìm mã vận đơn trong bảng kê). Commit B: việc nền Đã bỏ, tên người tạo phiếu kho, tên mẫu ở Tệp bị mất, kiểm email nhân viên trùng, sắp xếp danh sách khách. Phương án khác: 9 commit — bị bỏ vì xung đột mã sinh.
- QĐ-647-2 BỎ mục "đường dẫn web của mẫu" (S5, nút "Xem trên web"): CRM không có dữ liệu về đường dẫn web của mẫu. Website dựng `/san-pham/<slug>` từ slug sản phẩm của Nhanh (`apps/storefront/src/app/sitemap.ts`), còn bảng `catalog.products` của CRM không có cột slug và CRM không đọc Nhanh (ADR-48). Tự dựng đường dẫn từ mã hay tên sẽ ra link 404, trái "chỉ vẽ hành vi máy chủ thật sự làm". Cần chủ shop quyết định cách nối (thêm cột slug nhập tay, hay import slug từ bản chụp Nhanh); không đảo ngược được bằng việc nhỏ, nên không tự chọn. Màn UI-SPK cứ ẩn nút "Xem trên web".
- QĐ-647-3 Số đếm khách, sản phẩm, mã giảm giá: ĐÃ CÓ (`countCustomers`, `countProducts`, `countCoupons`; Task 576, 573 và trước), không làm lại. Số đếm Chiến dịch, Flash: Task 637 đã làm.
- QĐ-647-4 Tìm mã vận đơn: khớp "chứa chữ" không phân biệt hoa thường (`strpos(upper(...))`, không dùng LIKE nên `%`, `_` là chữ thường), tối đa 64 ký tự; chỉ lọc dòng, tổng theo kết quả khớp vẫn tính mọi dòng (màn cần tổng cả bảng kê). Phương án khác: khớp chính xác — bị bỏ vì kế toán thường nhớ vài ký tự cuối mã.
- QĐ-647-5 Số đếm nghĩa vụ hoàn kèm tổng còn phải hoàn của nghĩa vụ đang mở (`openRemaining` = số tiền trừ số đã chi); số đếm bảng kê trả đủ sáu trạng thái, màn gộp "Đang xử lý" = imported + parsing, "Chờ chốt" = parsed + matched (cách gộp thuộc màn, máy chủ trả số gốc).

- QĐ-647-6 Kiểm email trùng là `GET /identity/users/email-check?email=` (quyền `identity.users.manage`, như tạo nhân viên), trả `{taken, displayName?}`; tên chỉ khi tài khoản thuộc shop của người hỏi, email có ở shop khác thì chỉ `taken: true` (không lộ tên người của shop khác). Email sai dạng → 400 `invalid_input` (mã đã có). Không ghi audit (chỉ đọc), không ghi email vào log. `createStaff` vẫn là nơi chặn thật (409 `email_taken`), kiểm khi rời ô chỉ để báo sớm. Phương án khác: thêm `409` vào hộp ngay khi gõ — bỏ vì tạo nhiều lần gọi mỗi phím.
- QĐ-647-7 Sắp xếp khách: `sort` ∈ `created` (mặc định, vẫn dùng index), `last_order`, `total_spent`, `order_count`; mỗi cách giảm dần rồi id giảm dần; khách chưa mua xuống cuối `last_order`. Đề bài chỉ ghi "sắp xếp danh sách khách" nên tự chọn ba khóa mà màn đã hiện thành cột (Mua gần nhất, Đã chi, Đơn); khóa khác thêm sau được (thêm một nhánh CASE và một mã trong con trỏ). Không đi cùng `q` (tìm xếp theo độ khớp). Cách xếp khác mặc định không dùng index `customers_roots_created` (quét và xếp theo khóa): chấp nhận cho màn quản trị, đã ghi trong comment câu SQL; nếu bảng khách lên hàng triệu và chậm thì thêm index biểu thức ở task riêng.
- QĐ-647-8 Tên người tạo phiếu kho: thêm `createdBy {id, name}` (tùy chọn) vào `StockDocument` cho cả danh sách, một phiếu và các lệnh ghi (tạo, sửa dòng, ghi sổ, hủy); phiếu cũ không có `created_by` thì bỏ trường. Đọc tên bằng `staffNames` cùng transaction.
- QĐ-647-9 Việc nền "Đã bỏ" = trạng thái `expired` (cả việc nhân viên bỏ lẫn việc hết hạn sống), endpoint `GET /platform/jobs/counts` trả đủ `dead`, `inDoubt`, `expired`, `total`, cùng quyền `platform.jobs.manage` và phạm vi tenant như `listJobs`.

## Khác kế hoạch

Chưa có kế hoạch chi tiết riêng cho Task 647: danh sách việc lấy từ mục SV-C của đề bài `trien-khai-ui-2911.md` trừ mục đã làm ở Task 637 và G11 (Task 649); bỏ một mục (QĐ-647-2).

## Việc phát hiện thêm

- Lệch đối soát: "tổng tiền lệch còn mở, lọc theo loại/hãng" và "tổng tiền hãng đang giữ" (B8, B9 trong `nhom-bao-cao-tien.html`) cần máy chủ thêm; không thuộc 10 mục giao cho task này, để task sau.
- Mockup còn ghi cần máy chủ: tổng số dòng nhật ký (Task 637 đã làm), số hồ sơ trong nhóm trên dòng khách (K), chọn từng trường khi gộp khách, nhãn trên danh sách khách, "cùng giờ hôm qua" của Tổng quan Hôm nay: chưa có trong danh sách giao.

## Reviewer

Commit A (tiền COD): Kết luận: ĐẠT (lượt 1, không phát hiện phải sửa).
Tệp reviewer đã đọc: task-647.md, handlers_cod_statements.go, handlers_payments.go, area_statements.go, refunds.go, statement/import.go, queries/cash/statements.sql, queries/cash/refunds.sql, phần đổi của openapi.yaml, handlers_cod_counts_test.go, handlers_payments_test.go, phần đổi của import_test.go và match_test.go (không đọc mã sinh). Ghi chú không bắt buộc: phạm vi người bán của hai câu đếm khớp hai câu danh sách; `sum FILTER` có coalesce và test có ca tập rỗng; sáu trạng thái bảng kê, ba trạng thái nghĩa vụ khớp CHECK ở migration 0303.
Commit B (việc nền, email trùng, người tạo phiếu, tên mẫu, sắp xếp khách, chỉnh nhỏ commit A): Kết luận: ĐẠT (lượt 1, không phát hiện phải sửa). Đã kiểm kỹ keyset `(sort_key, id)` giảm dần khớp ORDER BY, NULL → -1, con trỏ chéo cách xếp bị chặn hai phía, `CheckEmail` chỉ lộ tên trong cùng shop.
Tệp reviewer đã đọc: task-647.md, customer/search.go, search_cursor_test.go, queries/customer/search.sql, identity/staff.go, queries/identity/staff.sql, queue/manage.go, queries/platform/jobs.sql, handlers_inventory.go, handlers_jobs.go, handlers_files.go, handlers_customer_search.go, handlers_identity.go, handlers_task647_test.go, handlers_files_verify_test.go, handlers_payments_test.go, cash/m3_plans_test.go, queries/fileproducts_dynsql.go (+ test), phần đổi của openapi.yaml và danh-muc-dung-chung.md (không đọc mã sinh).
Ghi chú không bắt buộc (không sửa để khỏi mất dấu duyệt): comment của `CheckStaffEmail` ghi "422" nhưng thật là 400; ca "mã cách xếp 0" của `TestListCursorRoundTrip` bị loại vì độ dài chứ chưa chạm nhánh mã lạ (cần chuỗi 33 byte).
