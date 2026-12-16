# Task 695 — Danh sách các lần kiểm kho (listStocktakes) cho màn Kiểm kho

Kế hoạch: không có trong kế hoạch; yêu cầu `docs/yeu-cau/2026-12-16-kho-khach-may-chu.md` ca 1–5 (chủ shop OK 16/12), mockup `docs/mockups/ux-1612/` Kiểm kho. Loại việc (quy trình mục 3): B (thêm đường đọc, không migration)

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): chỉ thêm `inventory.StocktakeSummary`, `inventory.StocktakeFilter`, `inventory.ListStocktakes` (mới, 0 chỗ tham chiếu cũ); không sửa ký hiệu có sẵn
- Gói phụ thuộc ngược (go list): `internal/httpapi` (handler mới; `ListStockDocuments` chuyển sang dùng `invListPage` chung, hành vi giữ nguyên, test cũ `TestInventoryAPI_WarehouseScope` giữ); gói khác không đổi
- Operation OpenAPI bị chạm, oasdiff: thêm `listStocktakes` (GET `/api/v1/inventory/stocktakes`) và schema `StocktakeSummary`, `StocktakeSummaryPage`; chỉ thêm, không phá
- Chỗ dùng trên màn hình: `console/src/screens/inventory/Stocktake.tsx` (khung "Các lần kiểm gần đây" của `StocktakeStart`)
- Câu sqlc, bảng, pha migration: câu mới `ListStocktakes` (`queries/inventory/stocktakes.sql`) đọc `inventory.stocktakes`, `inventory.stocktake_lines`; không migration
- Test sẽ chạy: `TestStocktakeAPI_List` (`internal/httpapi`), `Stocktake.test.tsx`; bộ vùng rủi ro `internal/modules/inventory` theo cổng kiểm của task

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: mẫu `ListDocuments` / `ListStockDocuments` (lọc kho đọc được, con trỏ id), `readableWarehouses`, `canAt`, `actorNamesOf`, `pgUUID`, `fromPgUUID`
- Dùng lại / viết mới vì: jscpd báo 3 đoạn trùng với danh sách phiếu kho (cùng mục đích, cùng lý do đổi: phạm vi kho và trang con trỏ) nên gộp thành `invListScope`, `invListPage` (httpapi) và `checkLimit`, `pageOf` (inventory), hai danh sách cùng dùng; dùng lại các hàm trên; viết mới chỉ câu SQL gộp dòng đếm và hàm đổi kiểu (phiếu kho và lần kiểm là hai bảng khác nhau, khác lý do đổi, nên không gộp với `ListDocuments`)

## Soát thiết kế

- 5.1–5.12: theo đúng mẫu đường đọc (module `inventory` không nhập net/http; handler chỉ kiểm quyền theo kho rồi gọi module; SQL tĩnh qua sqlc; RLS qua `inventoryRead` trong `tenancy.WithTenant`; lỗi bọc một lần). Không thêm gói, cấu hình hay interface.
- 6.1–6.13: không áp dụng phần ghi: đường chỉ đọc trong transaction chỉ đọc, không khóa, không gửi ra ngoài. `coalesce` cho phiên chưa có dòng đếm (bẫy count/sum NULL), có ca test phiên chưa đếm.

## Giao diện

- Loại: M (mockup `docs/mockups/ux-1612/src/kho-kiem.html`, chủ shop chốt 16/12)
- Việc chính: Nhân viên vào màn này để bắt đầu kiểm một kho và xem lại các lần kiểm cũ chênh bao nhiêu
- Bớt: ngày và người kiểm gộp dưới mã lần kiểm (bảng không cuộn ngang trong khung phải); bỏ giá trị chênh (cần giá vốn, xem Việc phát hiện thêm)
- Ảnh trước/sau: `/private/tmp/claude-501/s/087473376743/scratchpad/ui/sau/` (trước) → `/private/tmp/claude-501/s/087473376743/scratchpad/ui/t695/` (sau)
- check-ui: TỔNG: 4 lượt, 0 lỗi (trước) → TỔNG: 4 lượt, 0 lỗi (sau; lần đầu 2 lỗi cuộn ngang, đã sửa)
- impeccable: critique cả màn ở commit c92770ff (0 lỗi nặng còn lại); khung mới chỉ dùng DataTable, StatusChip có sẵn

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Ca 1: mới nhất trước; phiên đã ghi sổ 2 mã đếm, chênh +2, 1 mã chênh, người mở, giờ ghi sổ | TestStocktakeAPI_List | cổng kiểm của task (GitHub) | xem mục Reviewer |
| Ca 2: phiên mở sổ không vào danh sách | TestStocktakeAPI_List | như trên | như trên |
| Ca 3: phiên chưa đếm ra 0, không NULL | TestStocktakeAPI_List | như trên | như trên |
| Ca 4: chỉ kho được xem; lọc kho không quyền 403; tenant khác rỗng | TestStocktakeAPI_List | như trên | như trên |
| Ca 5: trang 2 phiên + con trỏ, trang sau 1 phiên | TestStocktakeAPI_List | như trên | như trên |
| Màn: dòng lần kiểm, chữ chênh, danh sách trống | "Các lần kiểm gần đây (Task 695)" trong `Stocktake.test.tsx` | `npx vitest run src/screens/inventory/Stocktake` | 35 passed |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Gộp mã dùng chung (đổi cấu trúc của `ListDocuments`/`ListStockDocuments`) nằm cùng commit với đường mới vì hàm chung chỉ có lý do khi có người dùng thứ hai; hành vi danh sách phiếu kho không đổi, test cũ giữ nguyên.

## Việc phát hiện thêm

- Giá trị chênh của lần kiểm (mockup "−780k") cần giá vốn từng mã; chưa có nguồn giá vốn ổn định ở kho, để việc riêng.

## Reviewer

Kết luận: ĐẠT (agent reviewer, Opus, 16/12, lượt 2)

- Lượt 1 CẦN SỬA: Ca 4 chỉ kiểm người kho w2 ra 0 (đúng cả khi bộ lọc hỏng). Đã sửa: người chỉ có quyền w1 thấy đúng 3 phiên w1; lọc `warehouseId=w1` ra 3, w2 ra 0.
- Lượt 2 ĐẠT: phần gộp `invListScope`, `invListPage`, `checkLimit`, `pageOf` giữ nguyên hành vi `ListStockDocuments` (403, phạm vi rỗng, tên người tạo, chạy lại transaction gán lại biến).
- CI: lượt 1 đỏ chỉ ở jscpd (3 đoạn trùng, đã gộp; test xanh). Lượt 2 chạy sau khi sửa; jscpd và golangci-lint hai gói sạch ở máy.
