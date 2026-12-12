# Task 684 — Gom mã trùng của Lợi nhuận gộp (jscpd)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không đổi ký hiệu xuất. Thêm hàm không xuất `activeSetSQL` dùng chung cho `dashboardHourSQL` (đổi thân, cùng kết quả) và `profitSQL`; `dashboardProfit` đọc bằng `QueryRow` thay `dashboardQuery`.
- Gói phụ thuộc ngược (go list): không đổi.
- Operation OpenAPI bị chạm, oasdiff: không.
- Chỗ dùng trên màn hình: không (chỉ đổi test `Dashboard.test.tsx`: hằng dùng chung `PREV`).
- Câu sqlc, bảng, pha migration: không; câu SQL của ô theo giờ và lợi nhuận không đổi nội dung.
- Test sẽ chạy: `TestDashboard_*` (reporting), `TestReportsDashboard*` (httpapi), `TestSQLUsageProductCode` (arch), jscpd, vitest của Dashboard.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: jscpd của CI báo 4 mã trùng mới do Task 682; trả lời bằng gom.
- Dùng lại / viết mới vì: gom hai hàm giống hệt (`dashboardHourSQL`, `profitSQL`) về một; hai khối test trùng gom bằng hằng/khai báo tách.

## Soát thiết kế

5.x/6.x: không áp dụng (gom mã trùng, không đổi hành vi, không đổi ranh giới module, chỉ đọc).

## Giao diện

Chỉ khi task chạm `console/src` (ngoài test, mã sinh); không chạm thì ghi "không áp dụng". Quy trình:
`docs/quy-trinh-giao-dien.md`, skill `impeccable`.

- không áp dụng (chỉ đổi test của màn, không đổi mã màn)
- không áp dụng (chỉ đổi test của màn, không đổi mã màn)
- không áp dụng (chỉ đổi test của màn, không đổi mã màn)
- không áp dụng (chỉ đổi test của màn, không đổi mã màn)
- không áp dụng (chỉ đổi test của màn, không đổi mã màn)
- không áp dụng (chỉ đổi test của màn, không đổi mã màn)

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Hết mã trùng mới | jscpd | `jscpd --config .jscpd.json --similarity --baseline jscpd-baseline.json --fail-on-new-clones=0 .` | Found 0 clones (trước: 4 mã trùng mới trên CI) |
| Số liệu không đổi (lợi nhuận, theo giờ, kỳ trước) | `TestDashboard_*` | `go test -count=1 -run TestDashboard ./internal/modules/reporting/` | ok 26,3 s |
| API | `TestReportsDashboard*` | `go test -count=1 -run 'TestReportsDashboard' ./internal/httpapi/` | ok 3,0 s |
| Luật schema | `TestSQLUsageProductCode` | `go test -count=1 -run TestSQLUsageProductCode ./tests/arch/` | ok |
| Test màn | `Dashboard.test.tsx` (42 ca) | `npx vitest run src/screens/reports/Dashboard.test.tsx` | 42 qua; tsc sạch |
| Lint | golangci-lint | `golangci-lint run ./internal/modules/reporting/... ./internal/httpapi/` | 0 issues |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: CHƯA REVIEW
