# Task 661 — ui/DataTable + bảng tràn (lượt 2 check-ui)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A. Miễn điều kiện M1–M5 đóng (điều phối M6 27/11). Nhánh gốc ui-2911 (đã bằng 47a9f8a0, không có gì để gộp).

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không áp dụng (chỉ console, không đụng Go). Ký hiệu TS: `DataColumn` thêm trường tùy chọn `kind` (không bắt buộc, 74 tệp màn dùng `DataTable` vẫn biên dịch nguyên); không đổi chữ ký nào khác.
- Gói phụ thuộc ngược (go list): không áp dụng.
- Operation OpenAPI bị chạm, oasdiff: không có.
- Chỗ dùng trên màn hình: `ui/DataTable` (74 tệp màn; mọi bảng đổi cách xử lý chữ dài), `ui/ui.css` (`.ui-money` nowrap, `.ui-ph`/`.ui-crumb`/h1 bẻ tên dài, `.ui-dt-*`), màn sửa riêng: don (OrderDetail, don.css), dispatch-review, errors, reports, inventory (DocumentEdit thêm lớp `doc-info`), gỡ vá tạm ở cod, flash-sales, ma-giam-gia, don, reports.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: `npx vitest run src/ui src/screens qa` (2777 + 22 test), `npx tsc --noEmit`, eslint, prettier; `check-ui --all --widths 1512,1280,390 --profiles thuong,kho` (cổng 5171). Không Playwright e2e.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` chỉ có mã Go, không có mục console; đã đọc `console/src/ui/index.ts` và tìm `truncate`, `clamp2`, `ellip-2`, `wrap-any` trong `console/src`.
- Dùng lại / viết mới vì: dùng lại `truncate` có sẵn của `DataColumn` (giữ nghĩa "một dòng, cắt …") và `align: "right"`; thêm `kind` là khái niệm mới (chữ/tiền/số/ngày) vì cột cần tự khai báo để tiền-số không bị cắt. `.clamp2` của styles.css không dùng lại được trong `ui/` (ui.css không phụ thuộc styles.css), nên viết `.ui-dt-text`.

## Soát thiết kế

Chỉ đổi giao diện console (CSS và một thành phần React không có trạng thái chung). 5.1–5.12 và 6.1–6.13: không áp dụng: không database, tiền (chỉ cách hiển thị), quyền, hàng đợi, lệnh ra ngoài, đồng thời. Điểm giao diện đã soát:
- Chữ đủ vẫn đọc được không cần rê chuột: CSS chỉ cắt hiển thị (nội dung đủ trong DOM; trình đọc màn hình đọc đủ); `title` chỉ là phần thêm. Cột `truncate` có ô là chuỗi (hay thẻ bọc chuỗi) cắt "…" một dòng như cũ, tên đủ ở màn chi tiết của từng màn; ô là component nhiều phần (vd. BestSellers, DiscountsReport) nay bẻ chữ trong bề ngang tối đa thay vì cắt một dòng (QĐ-661-2).
- Bảng ảo (`virtual`) buộc chữ một dòng vì mọi dòng phải cao đúng `rowHeight`.
- Ô nhiều phần (nút, ô nhập, chip, nhiều dòng) không kẹp dòng (khỏi cắt mất nút); chỉ giới hạn bề ngang.

## Quyết định thay chủ shop

- QĐ-661-1: cột chữ mặc định kẹp 2 dòng (không khai gì cũng được, cả 74 màn tự hết tràn); độ rộng tối đa của cột chữ tính từ bề ngang khung bảng (container query `cqw`): các cột chữ chia nhau phần còn lại sau khi trừ 130px mỗi cột tiền/số/khác, trong khoảng 120–360px. Phương án khác: số cố định 360px cho mọi cột (bị loại: 4 cột chữ × 360 vẫn rộng hơn 1512px, đúng ca `/bao-cao/ton-kho`).
- QĐ-661-2: ô chỉ có chữ (chuỗi, số, một thẻ chỉ bọc chuỗi như liên kết tên) mới kẹp dòng; ô nhiều phần chỉ giới hạn bề ngang và cho bẻ chữ, vì kẹp dòng sẽ cắt mất hàng dưới của ô nhiều dòng. Hệ quả: chữ dài nằm trong ô nhiều phần phải tự kẹp bằng lớp của màn (đã có `clamp2`, `ellip-2` ở các màn đang dùng).
- QĐ-661-3: tiền/số/ngày (`kind` money, number, date, hay `align: "right"` có sẵn) luôn một dòng, không cắt; không bọc `<div>`.
- QĐ-661-4: khung hẹp (≤640px) giảm đệm ngang ô từ 10 xuống 6px để bảng phụ ít phải cuộn; phương án khác (ẩn cột) cần quyết định từng màn nên không làm.
- QĐ-661-5: chặn "Bị che" giả của `/he-thong/su-kien-loi`: nút "Chép mã và nội dung" nằm trong `<details>` đóng vẫn có khung nên bộ kiểm báo bị che; đặt `display:none` cho phần mở rộng khi đóng (CSS của màn), không sửa bộ kiểm.
- QĐ-661-6: dòng "Tạo … bởi …" ở đầu `/don/:id` kẹp 2 dòng; ảnh món trong bảng dòng sản phẩm 40px (trước 56px) để bảng vừa khung 464px ở 1280.
- QĐ-661-7: Segmented ở `.rp`, `.cod`: bản vá `overflow-x:auto` gỡ vì `ui/Segmented` (Task 654) đã co và cắt "…" trên điện thoại; `.o-cus .ui-money`, `.c-detail .ui-ph*`, `.fs .ui-ph h1` gỡ vì gốc đã sửa trong `ui/`. `dl.grid-f > .field` (inventory.css) đổi thành `dl.grid-f.doc-info > .field`, lớp `doc-info` thêm ở DocumentEdit.

## Bằng chứng

Lệnh bộ kiểm: `cd console && CRM_QA_PORT=5171 npm run check-ui -- --all --widths 1512,1280,390 --profiles thuong,kho` (522 lượt, API giả). Mốc trước: báo cáo check-ui trên `47a9f8a0`; sau: cùng lệnh trên cây làm việc cuối (font thật, `node_modules` chép riêng). Không có route nào tăng lỗi loại nào (so từng route × bề ngang × hồ sơ × loại).

| Loại lỗi (tổng 522 lượt) | Trước | Sau |
|---|---|---|
| Cuộn ngang cả trang | 2 | 0 |
| Tràn mép phải | 2 | 0 |
| Chữ tràn khung / Chữ bị cắt không có … | 0 | 0 |
| Ô thiếu chữ gợi ý, màu, cỡ chữ, bo góc ngoài token | 0 | 0 |
| Bị che | 6 | 2 (hộp `/inbox` 390 kho, không thuộc task) |
| Khung cuộn ngang bên trong (soát) | 226 | 175 (@1512+1280: 82 → 36; @390: 144 → 139) |
| Tổng | 236 | 177 lượt-lỗi (128 lượt có lỗi, trước 180) |

Theo route (số lỗi cộng cả hồ sơ thuong và kho; "khung cuộn" tách theo bề ngang):

| Route | Cuộn ngang cả trang | Tràn mép | Khung cuộn @1512/1280 | Khung cuộn @390 |
|---|---|---|---|---|
| /bao-cao/ton-kho | 2→0 | 2→0 | 0→0 | 4→4 |
| /ops/dispatch-review | 0→0 | 0→0 | 2→0 | 4→4 |
| /live/thieu-dia-chi | 0→0 | 0→0 | 2→2 | 2→2 |
| /settings/templates | 0→0 | 0→0 | 2→0 | 3→2 |
| /bao-cao/ban-chay | 0→0 | 0→0 | 2→0 | 4→4 |
| /kho/phieu | 0→0 | 0→0 | 2→0 | 1→0 |
| /settings/auto-dispatch | 0→0 | 0→0 | 2→0 | 1→1 |
| /don/:id | 0→0 | 0→0 | 6→4 | 4→4 |
| /cod/statements | 0→0 | 0→0 | 3→2 | 2→2 |
| /refund-obligations | 0→0 | 0→0 | 3→3 | 4→4 |
| /bo-component | 0→0 | 0→0 | 2→0 | 2→2 |

Còn "khung cuộn ngang bên trong" ở 1512/1280 (36 lượt) gần hết ở hồ sơ `kho` (200 dòng, số 15 chữ số trong 4–5 cột tiền): cột tiền/số không bao giờ bị cắt nên bảng rộng hơn khung và cuộn trong khung; trang không cuộn. Ở dữ liệu thường còn 4 lượt (bảng phụ cuộn 2–50px: `/don/:id` bảng "Phiếu trả" 487/464 ở 1280, `/cod/statements` 498/474, `/refund-obligations` 544/474): chỉ để soát. Bảng chính của `/don/:id` (Sản phẩm) vừa khung ở dữ liệu thường 1512 và 1280.

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Cột chữ kẹp 2 dòng; `truncate` một dòng; tiền/số/ngày không bọc, không cắt; hai biến `--dt-nt`, `--dt-nf` đúng | `DataTable.test.tsx` "kiểu cột (Task 661)…" | `npx vitest run src/ui/DataTable.test.tsx` | 32 test qua |
| Ô nhiều phần không bị kẹp; liên kết chỉ bọc chuỗi là ô chữ | `DataTable.test.tsx` "ô nhiều phần…" | như trên | qua |
| Chữ đủ vẫn trong DOM (không phụ thuộc rê chuột) | cùng test kiểu cột: `cells[0].textContent` chứa tên đủ | như trên | qua |
| Gỡ vá tạm không làm vỡ màn | vitest cả `src/ui`, `src/screens`, `qa` | `npx vitest run src/ui src/screens`; `npx vitest run qa` | 233 tệp/2777 test qua; 3 tệp/22 test qua |
| Kiểu, lint, định dạng | tsc, eslint, prettier | `npx tsc --noEmit`; `npx eslint src/ui src/screens/don src/screens/errors src/screens/inventory/DocumentEdit.tsx`; `npx prettier --check` các tệp đổi | không lỗi |
| Hết cuộn ngang cả trang, tràn mép, chữ tràn ở mọi route | check-ui --all | lệnh ở đầu mục | 0 / 0 / 0 (trước 2 / 2 / 0) |

E2E viết sẵn, chưa chạy: không có (chủ shop 28/11: không Playwright cho CRM).

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (lượt 1; lượt đầu báo CẦN SỬA chỉ vì tôi quên stage, sau đó stage đủ 14 tệp rồi review lại).
Tệp đã đọc: DataTable.tsx (dòng 120–515 và diff), ui.css (các đoạn đổi, .ui-seg), PagedReport.tsx, StockReport.tsx 60–74, task-661.md, diff đủ 14 tệp; OrderDetail.tsx, DocumentEdit.tsx chỉ đổi một lớp (đọc diff + grep), don.css đọc thêm 355–395.
Ghi chú không chặn: ô component nhiều phần có `truncate` nay bẻ chữ (đã sửa mô tả ở mục Soát thiết kế); bảng ảo có ô nhiều phần sau này có thể vượt `rowHeight` (hiện chưa có).
ci-task từ xa XANH: GitHub Actions run 46989161817 (static + 6 phần test). Tiến trình ci-task bị dừng vì hết 10 phút nền nên không in dòng CI-TASK; nhánh tạm `ci/task-661` còn trên GitHub (xóa cần OK push của chủ shop).
