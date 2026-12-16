# Task 696 — Tổng số cái và giá trị mỗi phiếu kho ở danh sách

Kế hoạch: không có trong kế hoạch; yêu cầu `docs/yeu-cau/2026-12-16-kho-khach-may-chu.md` ca 6–8 (chủ shop OK 16/12), mockup `docs/mockups/ux-1612/src/kho-phieu.html` (cột Số cái, Giá trị). Loại việc (quy trình mục 3): B (thêm trường vào đường đọc, không migration)

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): `inventory.Document` thêm hai trường `TotalUnits *int32`, `TotalValue *int64` (chỉ `ListDocuments` điền); chỗ dựng `Document` đều dùng tên trường (`documentOf`), không chỗ nào so cả struct; `inventory.ListDocuments` giữ chữ ký, 3 chỗ gọi (`handlers_inventory.go`, `documents_test.go`, `documents_bounds_test.go`)
- Gói phụ thuộc ngược (go list): `internal/httpapi` (`documentOut` điền hai trường khi có); `cmd/crm`, `order`, `promotion`, `testkit/shiptest`, `testkit/shoptest`, `wiring/webcache`, `tools/loadkit` nhập `inventory` nhưng không dùng `ListDocuments`/`Document`; build cả repo qua
- Operation OpenAPI bị chạm, oasdiff: schema `StockDocument` thêm `totalUnits` (int32), `totalValue` (Money), không bắt buộc, chỉ ở danh sách (`listStockDocuments`); `getStockDocument` và các đường ghi không đổi (không có hai trường). Chỉ thêm, không phá
- Chỗ dùng trên màn hình: `console/src/screens/inventory/DocumentList.tsx` (cột Số cái, Giá trị; điện thoại ẩn Giá trị như mockup)
- Câu sqlc, bảng, pha migration: câu mới `ListDocumentTotals` (`queries/inventory/documents.sql`) đọc `inventory.stock_document_lines`; `ListDocuments`, `GetDocument` giữ nguyên (GetDocument đổi kiểu sang `ListDocumentsRow`, thêm cột sẽ hỏng); không migration
- Test sẽ chạy: `TestInventoryAPI_ListDocumentTotals` (mới), `TestInventoryAPI_WarehouseScope`, `TestListDocuments`, `TestListDocuments_LimitBounds`; `DocumentList.test.tsx`; bộ vùng rủi ro `internal/modules/inventory` theo cổng kiểm của task

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: mẫu gộp dòng của `ListStocktakes` (Task 695), `documentOf`, `pageOf`; màn: `formatMoney`, `groupDigits` (`console/src/ui`), dấu trừ U+2212 như `signedDelta`
- Dùng lại / viết mới vì: dùng lại `formatMoney`, `groupDigits`, `DataTable` kind number/money; viết mới câu SQL gộp (một câu cho cả trang theo danh sách id, không N lần) và hàm nhỏ `units` ở màn (số dương không có dấu "+" nên không dùng `signedDelta`). jscpd sạch (0 đoạn trùng mới)

## Soát thiết kế

- 5.1–5.12: đường đọc có sẵn, thêm một câu sqlc tĩnh trong cùng transaction chỉ đọc (`inventoryRead`, RLS theo tenant); module không nhập net/http; lỗi bọc một lần (`đọc tổng phiếu: %w`). Không thêm gói, cấu hình, interface.
- 6.1–6.13: không áp dụng phần ghi: chỉ đọc, không khóa, không gửi ra ngoài. Hàm chạy trong RetryTx gán lại mọi biến mỗi lượt (`totals`, `byID`, `out` tạo mới). Tiền tính bằng numeric rồi mới ép bigint, chỉ khi trong 0…9007199254740991 (tránh tràn: 500 dòng × 1.000.000 cái × trần giá vượt bigint); sum trên tập rỗng: phiếu không dòng không có trong kết quả, Go điền 0 (ca 8 có test).
- Hiệu năng: `stock_document_lines` không có chỉ mục bắt đầu bằng `document_id` (câu `ListDocumentLines` có sẵn cũng vậy); một câu cho cả trang 50 phiếu. Ghi ở Việc phát hiện thêm.

## Giao diện

- Loại: M (mockup `docs/mockups/ux-1612/src/kho-phieu.html`, chủ shop chốt 16/12)
- Việc chính: Nhân viên kho nhìn danh sách để biết mỗi phiếu bao nhiêu cái, bao nhiêu tiền mà không mở từng phiếu
- Bớt: bỏ cột thao tác (mắt) của mockup như màn có sẵn (mã phiếu là liên kết); điện thoại ẩn Giá trị như mockup
- Ảnh trước/sau: `/private/tmp/claude-501/s/087473376743/scratchpad/ui/sau/` (trước) → `/private/tmp/claude-501/s/355736729597/scratchpad/ui/sau/` (sau; 1512 và 390, hồ sơ thuong, kho)
- check-ui: TỔNG: 4 lượt, 0 lỗi (trước, Task 695) → TỔNG: 4 lượt, 0 lỗi (sau)
- impeccable: critique phần đổi (16/12, một lượt): 0 lỗi nặng, 0 vừa. Cột số canh phải, không cắt ở hồ sơ số lớn (1.234.567.890); điện thoại thẻ giữ Số cái, ẩn Giá trị như mockup. Nhẹ, không sửa: mockup viết "₫", màn dùng `formatMoney` ("đ") như mọi màn — DESIGN.md thắng

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Ca 6: phiếu nhập 20, 18, 10 cái × 180.000 → 48 cái, 8.640.000 | TestInventoryAPI_ListDocumentTotals | cổng kiểm của task (GitHub run 49794177078 (lượt 1 ở worktree này), -race `internal/httpapi`, `internal/modules/inventory`) | REMOTE-TEST XANH; CI-TASK XANH |
| Ca 7: điều chỉnh +3, −5 → −2, không giá trị; phiếu xuất 2 dòng không giá → 2, không giá trị; thiếu giá một dòng, vượt trần tiền → không giá trị | TestInventoryAPI_ListDocumentTotals | như trên | XANH |
| Ca 8: nháp chưa có dòng → 0, không giá trị; một phiếu (getStockDocument) không kèm tổng | TestInventoryAPI_ListDocumentTotals | như trên | XANH |
| Màn: cột Số cái, Giá trị; −2 dấu trừ thật; không giá trị là — | "Task 696: cột Số cái (cộng có dấu) và Giá trị; không có giá trị là —" trong `DocumentList.test.tsx` | `npx vitest run src/screens/inventory` | 240 passed (20 tệp) |
| Màn: tsc, eslint, prettier | — | `npx tsc --noEmit`, `npx eslint src/screens/inventory`, `npx prettier --check src/screens/inventory` | sạch |
| Go: lint, trùng | — | `golangci-lint run ./internal/httpapi/... ./internal/modules/inventory/...`; `jscpd --config .jscpd.json --similarity --baseline jscpd-baseline.json --fail-on-new-clones=0 .` | 0 issues; 0 clones |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Hai bản cùng task (16/12): bản trong worktree này và bản agent con (`worktree-agent-acd6cc3610cbbaaf1`). So bằng `diff`: phần máy chủ tương đương về nghĩa. Giữ **bản agent con** cho mọi tệp của task vì (1) đúng mockup hơn: điện thoại vẫn hiện Số cái, chỉ ẩn Giá trị (bản ở đây ẩn cả hai); (2) test máy chủ thêm ca vượt trần tiền và kiểm chặt "không có totalValue"; test màn kiểm từng ô thay vì textContent; (3) SQL gọn hơn (một subquery thay ba lần lặp biểu thức); mô tả OpenAPI tách cho hai trường. Không ghép phần nào của bản ở đây. Mã sinh chạy lại bằng `make gen`. Dấu duyệt của agent con không dùng: review lại ở worktree này.
- Yêu cầu ghi "câu sqlc danh sách thêm gộp dòng"; làm bằng câu riêng `ListDocumentTotals` vì `GetDocument` đổi kiểu sang `ListDocumentsRow` (thêm cột vào `ListDocuments` phải đổi cả `GetDocument`). Kết quả API như yêu cầu.
- Giá trị âm (phiếu điều chỉnh có giá nhập, tổng âm) không trả `totalValue` (kiểu Money ≥ 0).

## Việc phát hiện thêm

- `inventory.stock_document_lines` thiếu chỉ mục `(tenant_id, document_id)`; `ListDocumentLines` và `ListDocumentTotals` lọc theo `document_id` nên quét cả bảng khi bảng lớn. Cần migration riêng thêm chỉ mục (chưa đo; ước nhỏ khi bảng còn ít dòng).

## Reviewer

Kết luận: ĐẠT (agent reviewer, Sonnet theo lời chủ shop 16/12, lượt 1)

- Không có phát hiện phải sửa. Đã soát: NULL (thiếu giá ra false, không NULL), tràn số (numeric rồi mới ép bigint, trong 0…trần Money; số cái tối đa 500 × 1.000.000 vừa int32), tập rỗng (phiếu không dòng → 0, không totalValue), tổng âm không trả totalValue; RLS cùng tx với ListDocuments; RetryTx tạo mới biến mỗi lượt; mã sinh khớp nguồn; test đỏ khi tính năng hỏng; màn dùng `ui/`, điện thoại ẩn Giá trị.
- Ghi chú: chỉ mục `(tenant_id, document_id)` đã ở Việc phát hiện thêm.
- CI: CI-TASK XANH lượt 1 (GitHub run 49794177078).
