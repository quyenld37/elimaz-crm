# Task 683 — Câu Lợi nhuận gộp đọc qua view (sửa luật schema)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không đổi ký hiệu xuất; chỉ thân hàm `profitSQL` và hằng mới `profitBranch` (không xuất) trong `internal/modules/reporting/dashboard_dynsql.go`.
- Gói phụ thuộc ngược (go list): không đổi.
- Operation OpenAPI bị chạm, oasdiff: không.
- Chỗ dùng trên màn hình: không (kết quả giống hệt).
- Câu sqlc, bảng, pha migration: một câu SQL động `profitSQL`: đổi `ord.order_items` thành view `ord.order_items_v` và `catalog.variants` thành `catalog.variants_v` (cùng cách `bestsellers_dynsql.go`); không migration.
- Test sẽ chạy: `TestSQLUsageProductCode` (tests/arch), `TestDashboard_Profit`, `TestDashboard_ExplainNoSeqScan`, `TestReportsDashboard` (httpapi).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: tìm cách `bestsellers_dynsql.go` đọc `order_items_v`, `variants_v`.
- Dùng lại / viết mới vì: dùng lại đúng các view đã công bố; không viết mới.

## Soát thiết kế

5.x: sửa vi phạm luật ranh giới module (reporting không nhắc bảng gốc của order, catalog) do test kiến trúc `TestSQLUsageProductCode` bắt trên CI; 6.x: không áp dụng (chỉ đọc, nội dung câu không đổi). 

## Giao diện

Chỉ khi task chạm `console/src` (ngoài test, mã sinh); không chạm thì ghi "không áp dụng". Quy trình:
`docs/quy-trinh-giao-dien.md`, skill `impeccable`.

- không áp dụng (không chạm console/src)
- không áp dụng (không chạm console/src)
- không áp dụng (không chạm console/src)
- không áp dụng (không chạm console/src)
- không áp dụng (không chạm console/src)
- không áp dụng (không chạm console/src)

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Luật schema của SQL động | `TestSQLUsageProductCode` | `go test -count=1 -run TestSQLUsageProductCode ./tests/arch/` | ok (trước: FAIL "module reporting nhắc schema ord, catalog" ở dashboard_dynsql.go:238) |
| Số liệu lợi nhuận không đổi | `TestDashboard_Profit`, `TestDashboard_NineOrders`, `TestDashboard_Previous` | `go test -count=1 -run 'TestDashboard_Profit|TestDashboard_NineOrders|TestDashboard_Previous' ./internal/modules/reporting/` | ok 36,2 s |
| Không quét toàn bảng (100.000 đơn), kể cả phép nối thêm `products` của `variants_v` | `TestDashboard_ExplainNoSeqScan` (có câu `"lợi nhuận": profitSQL`) | `go test -count=1 -run TestDashboard_ExplainNoSeqScan ./internal/modules/reporting/` | ok (PASS) |
| API | `TestReportsDashboard_Profit` và các ca còn lại | `go test -count=1 -run TestReportsDashboard ./internal/httpapi/` | ok 2,3 s |
| Lint | golangci-lint | `golangci-lint run ./internal/modules/reporting/...` | 0 issues |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: CHƯA REVIEW
