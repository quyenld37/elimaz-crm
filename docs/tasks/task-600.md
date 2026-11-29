# Task 600 — Khách + Khuyến mãi + Flash: khớp mockup, ui/, xóa/khôi phục khách — tiếp

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có, task chỉ sửa console (TypeScript). Ký hiệu TS xuất ra đổi: `Pick` (web-campaigns/CampaignList.tsx, 2 chỗ dùng: birthday-gifts BatchList, CustomersTab) giữ chữ ký; hàm thuần mới trong `couponRules.ts`, `campaignRules.ts`, `flashRules.ts` (chỉ thêm).
- Gói phụ thuộc ngược (go list): không áp dụng (không đổi Go). Gói TS: screens/khach, ma-giam-gia, web-campaigns, flash-sales; birthday-gifts nhập `Pick` và `MoreBar`.
- Operation OpenAPI bị chạm, oasdiff: không đổi hợp đồng; dùng lại listCoupons, countCoupons, listWebCampaigns, listFlashSales, listCustomers (+ deleted), deleteCustomer, restoreCustomer đã có.
- Chỗ dùng trên màn hình: /khach, /khach/da-xoa, /ma-giam-gia(+/:id), /khuyen-mai/chien-dich, /khuyen-mai/flash-sale.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: vitest các tệp test của bốn thư mục màn (chạy từng tệp), `npx tsc --noEmit`, `npx eslint` các tệp sửa. Không Playwright, không e2e (luật chủ shop).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `console/src/ui/index.ts` (ActionMenu, Tabs, Progress, Select, TextField, Checkbox, RadioGroup, SaveBar, PageHeader, FormDialog, useConflict, useUnsavedGuard, confirmDelete), `screens/khach/DeletedCustomers.tsx` (Task 573; Xóa, Đã xóa, Khôi phục khách đã có, QĐ-595-2), `docs/danh-muc-dung-chung.md` (phần Go, không liên quan).
- Dùng lại / viết mới vì: dùng hết thành phần có sẵn của ui/; không thêm thành phần mới trừ khi mockup đòi mà ui/ thiếu (khi đó thêm vào ui/ kèm test).

## Soát thiết kế

Task chỉ đổi màn hình console (không database, tiền, quyền, hàng đợi, migration): mục 5.1–5.12 và 6.1–6.13 không áp dụng, trừ: 6 (đồng thời) áp dụng ở chỗ màn: khóa thao tác khi một lần ghi đang chạy, PATCH chỉ trường đổi, gửi `version`/`revision` của bản đã chụp (sửa ở ui/useConflict). Quyền: nút Xóa/Khôi phục khách chỉ hiện khi `customer.delete` (như 573), lỗi 403/409 có trạng thái riêng.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Mã: nhãn mặc định Đang chạy, cột Còn, menu ⋯, Tạo đợt khóa khi job chạy | CouponList.test, couponRules.test `remainingText` | `npx vitest run src/screens/ma-giam-gia` | 70 qua |
| Chiến dịch: nhãn mặc định, tiến độ + Còn, ⋯, lỗi tải thêm, 409 useConflict, Hủy dở | CampaignList.test, CampaignEditor.test, campaignRules.test | `npx vitest run src/screens/web-campaigns` | qua |
| Flash: nhãn mặc định, Progress, Còn, 403, hộp sửa đợt chụp version, Thêm suất món mới | FlashSaleList.test, FlashSaleEditor.test | `npx vitest run src/screens/flash-sales` | 78 qua |
| Khách: cột Nhãn, Khôi phục khóa theo dòng, identity_taken có liên kết, đếm lỗi báo nhẹ | CustomerList.test, customerRules.test `segmentChips` | `npx vitest run src/screens/khach` | qua |
| Tổng 5 thư mục (gồm birthday-gifts dùng Pick) | — | `npx vitest run` 5 thư mục; `npx tsc --noEmit`; `npx eslint` 5 thư mục | 347 test qua; tsc, eslint sạch |

## Test bị xóa hoặc tắt

(không có test bị xóa/tắt/nới; một số đổi cách truy vấn vì giao diện đổi: aria-pressed → Tabs, link Sửa/Mở → menu ⋯, nút Lưu của chi tiết mã chỉ bật khi có sửa nên 3 test đổi tên trước khi Lưu)

## Quyết định thay chủ shop

- QĐ-600-1: nhãn lọc mặc định đúng mockup (Đang chạy / Đang áp dụng / Đang mở); "Tất cả" giữ ở cuối để xem hết (mockup không vẽ). Giữ cột chip trạng thái và cột giờ (mockup không nói).
- QĐ-600-2: thanh tiến độ Chiến dịch = thời gian đã trôi (không có lượt dùng); Flash = đã bán/suất; cột "Còn" mới ở cả ba.
- QĐ-600-3: cột Nhãn của Khách suy từ số liệu + ngưỡng (API không trả nhãn); muốn nhãn thật (VIP, sỉ) cần thêm trường ở máy chủ.
- QĐ-600-4: menu ⋯ chỉ chứa việc không ghi dữ liệu (xem, sao chép) ở Mã; Chiến dịch giữ đúng rowActions.
- QĐ-600-5: Xóa / Đã xóa / Khôi phục khách đã có từ 573; thêm liên kết khi identity_taken.
- QĐ-600-7: sau review: nhãn mặc định không còn tính là "bộ lọc" khi shop chưa có mã nào (Mã); 409 của Chiến dịch tải bản mới thì xóa lỗi cũ; xóa hàm Field chết. Chip "Hay hoàn" ở cột Nhãn suy từ tỷ lệ hoàn ≥20% còn tab Hay hoàn lọc theo nhãn quy tắc: hai nguồn có thể lệch.
- QĐ-600-6: chưa chuyển (ui/ thiếu hoặc không khớp): ô datetime-local, thẻ KPI, SaveBar nhiều nút (Chiến dịch, MergeView, TagRule), FileDrop theo đuôi, Pick (Select ui/ thành ô tìm khi >7 mục, vỡ test birthday-gifts), chip có nút ×. Đề xuất thêm vào ui/: DateTimeField, thẻ KPI, Progress định dạng nghìn.

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (reviewer, 30/11, ba lượt). Lượt 1 (khach + ma-giam-gia): CẦN SỬA 1 lỗi (nhãn mặc định làm mất empty state "Chưa có mã"), đã sửa + test. Lượt 2 (web-campaigns + flash-sales + Pick): ĐẠT, ghi chú save.reset() sau 409 và hàm Field chết, đã xử lý. Lượt 3: ĐẠT trên phần sửa.
Tệp reviewer đã đọc hết: khach (25 tệp diff đã stage, kể cả test), ma-giam-gia (CouponDetail, CouponList và toàn diff), web-campaigns (CampaignEditor, CampaignList, campaignRules), flash-sales (FlashSaleEditor, FlashSaleList, FlashDialogs), ui/useConflict.ts; test đọc theo diff + đoạn liên quan.
CI-TASK XANH từ xa (github, run 46288036239) trước các sửa sau review; sửa sau review chạy lại vitest 4 thư mục, tsc, eslint, prettier: sạch.
