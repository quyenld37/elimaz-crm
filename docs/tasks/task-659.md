# Task 659 — UI ux-2911 SỬA Website + Khuyến mãi (check-ui)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (chỉ console: CSS màn, thuộc tính placeholder, một class mới).
- Gói phụ thuộc ngược (go list): không áp dụng (không đổi Go).
- Operation OpenAPI bị chạm, oasdiff: không có.
- Chỗ dùng trên màn hình: /website/hang-tren-web, bo-phoi, banner, nhan-don-web; /ma-giam-gia (danh sách, tao, tao-dot, :id); /khuyen-mai/chien-dich (moi, :id). Hàm `termFields` (CouponForm.tsx) dùng ở CreatePages (tao, tao-dot) và CouponDetail: thêm tham số placeholder tùy chọn, mọi chỗ gọi cũ vẫn đúng.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: vitest các thư mục màn đổi, tsc, eslint, prettier, check-ui 15 route. Không Playwright, không tests/e2e.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: việc thuần console (không Go); dùng lại TextField (có sẵn prop placeholder), token CSS có sẵn.
- Dùng lại / viết mới vì: dùng lại; chỉ thêm `web-intake.css` (màn Nhận đơn web chưa có tệp CSS riêng). Không sửa `console/src/ui/` (của Task 654) và `styles.css`.

## Soát thiết kế

Mục 5.1–5.12 và 6.1–6.13: không áp dụng: task chỉ đổi CSS và chữ gợi ý ở màn hình, không chạm database, tiền, quyền, hàng đợi, API.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| 0 lỗi tràn/cuộn ngang/chữ tràn/thiếu gợi ý ở 15 route | check-ui | `CRM_QA_PORT=5169 npm run check-ui -- --route … --widths 1512,1280,390 --profiles thuong,kho` | Trước 1.648 lỗi, sau 34 (chỉ "soát"); bảng ở trên |
| Ô mã giảm giá có gợi ý ví dụ | CouponList.test.tsx "mọi ô số có chữ gợi ý ví dụ thật" | `npx vitest run src/screens/ma-giam-gia src/screens/web-campaigns src/screens/web-looks` | 11 file, 198 qua |
| Ô chiến dịch có gợi ý | CampaignEditor.test.tsx "ô tên và phần trăm có chữ gợi ý…" | như trên | qua |
| Ô Bộ phối có gợi ý | LookEditor.test.tsx (thêm 3 expect placeholder) | như trên | qua |
| Không hồi quy màn đổi | vitest 9 thư mục màn | `npx vitest run src/screens/{web-carriers,web-looks,web-banners,web-intake,ma-giam-gia,web-campaigns,flash-sales,birthday-gifts,service-keys}` | 34 file, 456 qua (trước khi thêm 3 ca) |
| Kiểu, lint, định dạng | tsc, eslint, prettier | `npx tsc --noEmit`; `npx eslint src/screens/<màn đổi>`; `npx prettier --check` | sạch |

Bảng lỗi check-ui (15 route của task, 1512/1280/390 × thuong, kho; trước = ui-2911 b95b2e38, sau = nhánh này):

| Route | Trước | Sau |
|---|---|---|
| /website/hang-tren-web | Chữ tràn khung 1.442, Tràn mép phải 6, Cuộn ngang cả trang 2 | 0 |
| /website/bo-phoi | Ô thiếu gợi ý 24, Tràn mép phải 18, Cuộn ngang 3 | 0 |
| /website/banner | Tràn mép phải 9 | 0 |
| /website/nhan-don-web | Tràn mép phải 3, Cuộn ngang 1 | 0 |
| /ma-giam-gia/tao | Ô thiếu gợi ý 30 | 0 |
| /ma-giam-gia/tao-dot | Ô thiếu gợi ý 18 | 0 |
| /ma-giam-gia/:id | Ô thiếu gợi ý 12, Tràn mép phải 6, Cuộn ngang 3 | 0 (còn 4 "khung cuộn ngang (soát)") |
| /ma-giam-gia | Bị che 2 | 0 (còn 6 "soát") |
| /khuyen-mai/chien-dich/moi | Ô thiếu gợi ý 18, Tràn mép phải 4, Cuộn ngang 1 | 0 |
| /khuyen-mai/chien-dich/:id | Ô thiếu gợi ý 12 | 0 |
| khoa-dich-vu, chien-dich, flash-sale, flash-sale/:id, qua-sinh-nhat | chỉ "soát" (bảng/tab cuộn trong khung) | không đổi, chỉ "soát" |
| Tổng | 90 lượt, 62 có lỗi, 1.648 lỗi | 90 lượt, 24 có lỗi, 34 lỗi (toàn bộ là "Khung cuộn ngang bên trong (soát)": bảng, tab, mục lục Cài đặt do khung/ui, của Task 654) |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

Không có. Ghi chú: khung `/ma-giam-gia/:id` đẩy trang rộng vì `PageHeader` (ui/, của Task 654) là lưới cột auto; ở đây ép bằng CSS của màn (`.c-detail .ui-ph`, `.ui-crumb li`, `h1`) thay vì sửa ui/. Khi 654 vào ui-2911 có thể bỏ ba luật đó.

## Quyết định thay chủ shop

- Ép lưới `.stack`, `.stack-sm` về `minmax(0,1fr)` bằng CSS riêng của từng màn (web-carriers, web-looks, web-campaigns, web-intake mới). Vì: gốc lỗi là cột lưới auto theo chữ dài nhất; sửa ở `styles.css` toàn cục ảnh hưởng mọi màn và là việc khung. Phương án khác: sửa `.stack` toàn cục (để task khung/654).
- Số thứ tự `.ord` (hãng trên web, bộ phối) thành hình viên thuốc co giãn `min-width:24px` + `padding`, bo `--r-card`, thay cho hình tròn cố định 24px (số 4 chữ số tràn).
- Cột mã trong danh sách mã giảm giá cắt "…" và có `title` đủ mã.

## Việc phát hiện thêm

- `.stack`/`.stack-sm`/`.field` trong `styles.css` nên có `grid-template-columns: minmax(0,1fr)` để mọi màn hết tràn do tên dài (cho task khung/654, không làm ở đây).

## Reviewer

Kết luận: ĐẠT (reviewer, lượt 1, không có phát hiện phải sửa). Reviewer đã đọc hết các tệp màn liệt kê dưới đây. CI từ xa: ci-task với CRM_BASE_BRANCH=ui-2911 → CI-TASK XANH (run 46962075197, cổng tĩnh 11 phút, không gói Go nào đổi). Lượt ci-task đầu so với main bị dừng vì hết giờ nền (tập test lớn do ui-2911 khác main), bỏ.

Tệp màn reviewer cần đọc hết: console/src/screens/{web-carriers/web-carriers.css, web-looks/{LookForm.tsx,web-looks.css,LookEditor.test.tsx}, web-banners/web-banners.css, web-intake/{WebIntake.tsx,web-intake.css}, ma-giam-gia/{CouponForm.tsx,CouponDetail.tsx,CouponList.tsx,CouponList.test.tsx,ma-giam-gia.css}, web-campaigns/{CampaignEditor.tsx,CampaignEditor.test.tsx,web-campaigns.css}}.

E2E viết sẵn, chưa chạy: không có (không Playwright theo luật 28/11).
