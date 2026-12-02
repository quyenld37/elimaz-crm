# Task 647 — UI ux-2911 SV-C đợt 2: máy chủ lệnh nhỏ còn lại

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

Nhóm 1 (tiền COD, commit A) và nhóm 2 (các mục còn lại, commit B).

- Ký hiệu Go xuất ra ngoài sẽ đổi: `cash.Service.GetStatement` thêm tham số `tracking` (LSP findReferences: 3 chỗ gọi, `handlers_cod_statements.go` và hai test `match_test.go`, `import_test.go`, đều sửa cùng commit); THÊM `cash.Service.CountStatements`, `cash.Service.CountRefundObligations` (kiểu `StatementCounts`, `RefundCounts`), `statement.Counts`; (nhóm 2) THÊM `queue.CountAttention` (+ kiểu `JobCounts`), `identity.CheckEmail`, `customer.ListFilter.Sort` (+ kiểu `SortKey`, trường `Key`/`Keyed` của `ListCursor`), `inventory.Document` không đổi (đã có `CreatedBy`); `queries.FileProduct` thêm trường `Name` (1 nơi dựng ngoài gói: test `TestFileProducts` sửa theo); `documentOut` thêm tham số tên người tạo (6 chỗ gọi trong `handlers_inventory.go`).
- Gói phụ thuộc ngược: `cash`, `identity`, `customer`, `inventory`, `queue`, `queries` chỉ được `internal/httpapi` và `cmd/crm` (và một số gói test) nhập; handler chỉ thêm ở `internal/httpapi`.
- Operation OpenAPI (oasdiff: chỉ thêm tham số không bắt buộc, trường phản hồi mới, operation mới; không phá): THÊM `countCodStatements`, `countRefundObligations`, `countJobs`, `checkStaffEmail`; `getCodStatement` thêm `trackingCode`; `listCustomers` thêm `sort`; schema `StockDocument` thêm `createdBy`, `LostFile` thêm `productName`.
- Chỗ dùng trên màn hình: chưa có (UI-BC, UI-HT, UI-SPK, UI-KH sẽ dùng khi gộp vào ui-2911); `console/src/api` chỉ là mã sinh.
- Câu sqlc và bảng: cash `StatementStatusCounts`, `RefundObligationCounts`, `ListStatementLines` thêm `tracking`; queue `JobCountsByStatus` (nếu cần câu mới); identity `StaffByEmail`; customer `ListRootsSorted`; `queries.FileProducts` (câu cố định trong gói queries) thêm `p.name`. Không migration mới (không đổi bảng, quyền; mọi bảng đã có GRANT SELECT).
- Test sẽ chạy: nhóm 1 `TestCodStatementsAPI_CountsAndSearch`, `TestPaymentsAPI_RefundCounts`; nhóm 2 `TestJobsAPI_Counts`, `TestStaffAPI_CheckEmail`, `TestStockDocumentsAPI_CreatedBy`, `TestFilesAPI_LostProductName` (hoặc mở rộng test sẵn có), `TestFileProducts`, `TestCustomersAPI_Sort`, `TestListSortedKeyset` (+ các test cũ cùng gói ở ci-task).

## Tái dùng

- Đã kiểm `docs/danh-muc-dung-chung.md` và tìm theo tên (`Count*`, `staffNames`, `actorNamesOf`, `catalogRead`, `sellerRead`, `tenancy.Resolve`): không có hàm chung đếm theo trạng thái cho nhiều bảng.
- Dùng lại: `sellerRead` (phạm vi người bán như danh sách tương ứng), mẫu `CountCoupons`/`FlashSaleCounts` của Task 637 cho hình dạng số đếm, `staffNames`/`actorNamesOf` cho tên người tạo phiếu, `queries.FileProducts` cho tên mẫu, `tenancy.Resolve` (đường dẫn email → tenant, như `LoadUser`) cho kiểm email trùng, `ListCursor`/`pageOf` cho con trỏ khi sắp xếp. Viết mới: mỗi module một hàm đếm riêng (bảng, trạng thái, phạm vi khác nhau, không cùng lý do đổi, không gộp); câu `ListRootsSorted` lặp bộ lọc nhãn/nhóm của `ListRoots` (SQL; giữ vì `ListRoots` phải giữ index `customers_roots_created` cho cách xếp mặc định; gộp vào một câu CASE sẽ làm mất index trên bảng triệu khách).

## Soát thiết kế

5.1–5.12: không có module mới; mọi truy vấn trong `tenancy.WithTenant` qua `catalogRead`/`sellerRead`/`inventoryRead`; SQL tĩnh ở `queries/**` qua sqlc (riêng `FileProducts` là câu cố định đã có trong gói queries); không SQL dựng lúc chạy; module không nhập `net/http`; không gọi ra ngoài; tiền không đổi (số còn phải hoàn là `int64` đồng). Quyền: số đếm dùng quyền đọc của danh sách tương ứng (`cash.cod.read`, `platform.jobs.manage`), kiểm email dùng `identity.users.manage` (như tạo nhân viên); mỗi ca 403 có test.
6.1 Hai yêu cầu cùng lúc: tất cả mục mới chỉ ĐỌC (đếm, tìm, sắp xếp, tên): không khóa, không ghi, không có thứ tự khóa mới (6.3 không áp dụng).
6.2 Đếm nhiều số trong một câu (`count(*) FILTER`, `GROUP BY`) cùng một snapshot nên tổng khớp từng số; đọc tên người tạo phiếu và tên mẫu cùng transaction đọc với danh sách.
6.4 Lỗi tạm: dùng `catalogRead`/`sellerRead`/`WithTenant(TxAPIRead)` đã có `db.RetryTx`; hàm đọc không cộng dồn biến ngoài tx.
6.5–6.13 (việc nền, bên ngoài, hết hạn, tiền, idempotency): không áp dụng: không ghi, không lệnh nền, không gọi ngoài; `trackingCode` tìm và email kiểm không ghi vào log (mô tả hợp đồng nêu rõ). Sắp xếp: con trỏ mang cả khóa sắp xếp, trộn con trỏ giữa hai cách xếp → 400 `invalid_input`; khóa sắp xếp tính cùng một biểu thức ở SQL và Go (micro giây Unix, vắng = -1) nên không trùng hay sót dòng ở biên trang (test `TestListSortedKeyset`).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| (A) Số bảng kê theo trạng thái: 0 khi chưa có; imported 1 sau nhập; parsed 1 sau đọc tệp (khớp danh sách lọc parsed); lọc tài khoản hãng; Kho 403 | `TestCodStatementsAPI_CountsAndSearch` | `go test -race -count=1 -run '^(TestCodStatementsAPI_CountsAndSearch\|TestPaymentsAPI_RefundCounts\|TestCodStatementsAPI)$' ./internal/httpapi/` | `ok elimaz.com.vn/crm/internal/httpapi 4.850s` |
| (A) Tìm mã vận đơn trong bảng kê: chữ đầu/giữa, hoa thường, `%` `_` không là mẫu, khoảng trắng bỏ, tổng vẫn đủ 3 dòng, phân trang, quá 64 ký tự 400 | `TestCodStatementsAPI_CountsAndSearch` (checkStatementTrackingSearch) | như trên | như trên |
| (A) Số nghĩa vụ hoàn theo trạng thái, tổng còn phải hoàn (200.000 → 50.000 sau chi 150.000 → 0 sau miễn), Kho 403 | `TestPaymentsAPI_RefundCounts` | như trên | như trên |
| (A) Đổi chữ ký `GetStatement` không làm gãy nơi gọi | `TestCodStatementsAPI` (đọc bảng kê qua HTTP) + biên dịch `go vet ./internal/modules/cash/...` | `go vet ./internal/modules/cash/... ./internal/httpapi/` | không lỗi |

## Test bị xóa hoặc tắt

(không có)

## Quyết định thay chủ shop

- QĐ-647-1 Chia hai commit theo vùng thay vì mỗi mục một commit: mọi mục cùng sửa `openapi/openapi.yaml` và mã sinh (`gen/*`, `console/src/api/*`), nên không tách từng mục thành commit tự build đúng (như QĐ-637-7). Commit A: tiền COD (số đếm bảng kê, số đếm nghĩa vụ hoàn, tìm mã vận đơn trong bảng kê). Commit B: việc nền Đã bỏ, tên người tạo phiếu kho, tên mẫu ở Tệp bị mất, kiểm email nhân viên trùng, sắp xếp danh sách khách. Phương án khác: 9 commit — bị bỏ vì xung đột mã sinh.
- QĐ-647-2 BỎ mục "đường dẫn web của mẫu" (S5, nút "Xem trên web"): CRM không có dữ liệu về đường dẫn web của mẫu. Website dựng `/san-pham/<slug>` từ slug sản phẩm của Nhanh (`apps/storefront/src/app/sitemap.ts`), còn bảng `catalog.products` của CRM không có cột slug và CRM không đọc Nhanh (ADR-48). Tự dựng đường dẫn từ mã hay tên sẽ ra link 404, trái "chỉ vẽ hành vi máy chủ thật sự làm". Cần chủ shop quyết định cách nối (thêm cột slug nhập tay, hay import slug từ bản chụp Nhanh); không đảo ngược được bằng việc nhỏ, nên không tự chọn. Màn UI-SPK cứ ẩn nút "Xem trên web".
- QĐ-647-3 Số đếm khách, sản phẩm, mã giảm giá: ĐÃ CÓ (`countCustomers`, `countProducts`, `countCoupons`; Task 576, 573 và trước), không làm lại. Số đếm Chiến dịch, Flash: Task 637 đã làm.
- QĐ-647-4 Tìm mã vận đơn: khớp "chứa chữ" không phân biệt hoa thường (`strpos(upper(...))`, không dùng LIKE nên `%`, `_` là chữ thường), tối đa 64 ký tự; chỉ lọc dòng, tổng theo kết quả khớp vẫn tính mọi dòng (màn cần tổng cả bảng kê). Phương án khác: khớp chính xác — bị bỏ vì kế toán thường nhớ vài ký tự cuối mã.
- QĐ-647-5 Số đếm nghĩa vụ hoàn kèm tổng còn phải hoàn của nghĩa vụ đang mở (`openRemaining` = số tiền trừ số đã chi); số đếm bảng kê trả đủ sáu trạng thái, màn gộp "Đang xử lý" = imported + parsing, "Chờ chốt" = parsed + matched (cách gộp thuộc màn, máy chủ trả số gốc).

## Khác kế hoạch

Chưa có kế hoạch chi tiết riêng cho Task 647: danh sách việc lấy từ mục SV-C của đề bài `trien-khai-ui-2911.md` trừ mục đã làm ở Task 637 và G11 (Task 649); bỏ một mục (QĐ-647-2).

## Việc phát hiện thêm

- Lệch đối soát: "tổng tiền lệch còn mở, lọc theo loại/hãng" và "tổng tiền hãng đang giữ" (B8, B9 trong `nhom-bao-cao-tien.html`) cần máy chủ thêm; không thuộc 10 mục giao cho task này, để task sau.
- Mockup còn ghi cần máy chủ: tổng số dòng nhật ký (Task 637 đã làm), số hồ sơ trong nhóm trên dòng khách (K), chọn từng trường khi gộp khách, nhãn trên danh sách khách, "cùng giờ hôm qua" của Tổng quan Hôm nay: chưa có trong danh sách giao.

## Reviewer

Commit A (tiền COD): Kết luận: ĐẠT (lượt 1, không phát hiện phải sửa).
Tệp reviewer đã đọc: task-647.md, handlers_cod_statements.go, handlers_payments.go, area_statements.go, refunds.go, statement/import.go, queries/cash/statements.sql, queries/cash/refunds.sql, phần đổi của openapi.yaml, handlers_cod_counts_test.go, handlers_payments_test.go, phần đổi của import_test.go và match_test.go (không đọc mã sinh). Ghi chú không bắt buộc: phạm vi người bán của hai câu đếm khớp hai câu danh sách; `sum FILTER` có coalesce và test có ca tập rỗng; sáu trạng thái bảng kê, ba trạng thái nghĩa vụ khớp CHECK ở migration 0303.
Commit B: CHƯA REVIEW.
