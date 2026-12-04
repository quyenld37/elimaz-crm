# Task 654 — UI ux-2911 SỬA khung + ui/ (check-ui)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không có (chỉ console). Ký hiệu TS mới: `countLabel` (console/src/shell/NavCount.tsx), dùng 1 chỗ (NavCountChip).
- Gói phụ thuộc ngược (go list): không áp dụng, không đụng Go.
- Operation OpenAPI bị chạm, oasdiff: không.
- Chỗ dùng trên màn hình: khung (thanh trên, menu trái, tab bar, mục lục Cài đặt) ở mọi màn; `.ui-seg-b` (Segmented) ở mọi màn có Segmented (báo cáo, đối soát…); trang /bo-component (GalleryTables bọc BulkBar).
- Câu sqlc, bảng, pha migration: không.
- Test sẽ chạy: vitest `src/shell`, `src/ui`, `src/screens/bo-component`; tsc; eslint; prettier; check-ui --all ở 390 (hai hồ sơ thuong, kho).

## Tái dùng

- Đã kiểm: `ui/` (Segmented, BulkBar, Display Count) và `shell/NavCount`; không có hàm cắt "99+" sẵn.
- Dùng lại / viết mới vì: `countLabel` mới, một dòng, chỉ chip menu (Count của ui/ là chip khác, giữ nguyên).

## Soát thiết kế

5.x, 6.x: không áp dụng: task chỉ đổi CSS/TSX console (không database, tiền, quyền, hàng đợi, khóa).

## Quyết định thay chủ shop

- QĐ-654-1: ở < 760 px thanh trên theo mockup man-chinh (☰, tên màn, tìm): ẩn chữ ELIMAZ và nút tài khoản (menu trượt đã có tên/tài khoản), nút "Lên đơn" thu thành "+" 44 px (vẫn có tên "Lên đơn" cho trình đọc). Phương án khác: ẩn hẳn Lên đơn (mất lối vào nhanh).
- QĐ-654-2: mục lục Cài đặt ở < 760 px xếp nhiều dòng (chip bọc) thay vì một hàng cuộn 930 px.
- QĐ-654-2b: ở 760–999 px (tablet) mục lục Cài đặt giữ hàng cuộn ngang như cũ (reviewer vòng 1 phát hiện, đã đo ở 768 px: chỉ còn mục 'soát'); mục đang chọn ở < 760 px có viền để phân biệt với các chip khác.
- QĐ-654-3: số đếm menu > 99 hiện "99+", câu cho trình đọc vẫn nói số thật; tên mục cắt "…" một dòng.
- QĐ-654-4: "Ô thiếu chữ gợi ý" do màn không truyền `placeholder` (TextField đã có prop): để task màn sửa, không bịa chữ gợi ý chung trong ui/.

## Bằng chứng

Số trong bảng = số lượt (route × hồ sơ thuong+kho) có loại lỗi đó ở 390 px, đo `CRM_QA_PORT=5164 npm run check-ui -- --all --widths 390 --profiles thuong,kho` (174 lượt). "Trước" = báo cáo b95b2e38 của rà soát; "Sau" = sau Task 654.

| Loại lỗi (390) | Trước | Sau |
|---|---|---|
| Cuộn ngang cả trang | 33 | 4 (cả 4: CSS của màn, xem dưới) |
| Tràn mép phải | 52 | 5 |
| Chữ tràn khung | 9 | 0 |
| Bị che | 3 | 1 (/inbox, của Task 621) |
| Ngoài token (cỡ chữ, bo góc, màu) | 10 | 10 (của màn, không thuộc 654) |
| Ô thiếu chữ gợi ý | 36 | 36 (màn không truyền placeholder, QĐ-654-4) |

Ở 1512 + 1280 (348 lượt): Cuộn ngang cả trang 55 → 12, Tràn mép phải 58 → 14, Chữ tràn khung 14 → 0; các loại còn lại không đổi.

Còn lại của màn khác (không sửa ở 654): `div.sum-r` của /don/:id (len-don.css), `div.stk-panel` của /kho/kiem-kho và /kho/mo-so (stocktake.css), khối "Tìm khách để gộp" của /khach/:id/gop, nút "Bỏ bài…" của /settings/inbox, mock trong /inbox.

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Thanh trên 390 không tràn (inbox 470 px → hết) | check-ui /inbox 390 | check-ui --all --widths 390 | /inbox thuong: hết "Cuộn ngang cả trang" |
| Mục lục Cài đặt bọc dòng, không còn khung cuộn 930 px | check-ui /settings/* 390 | như trên | không còn dòng nav.settings-toc |
| Số đếm menu > 99 → "99+", câu cho trình đọc nói số thật | Layout.test.tsx "số đếm rất lớn hiện 99+" | cd console && npx vitest run src/shell | 6 file, 77+1 test qua |
| Không hồi quy ui/, gallery, kênh, khóa dịch vụ | vitest | npx vitest run src/shell src/ui src/screens/bo-component src/screens/kenh src/screens/service-keys | 41 file, 477 test qua |
| Kiểu, lint, định dạng | tsc, eslint, prettier | npx tsc --noEmit; npx eslint src/shell src/ui src/screens/bo-component; npx prettier --check | sạch |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- Các lỗi 390 còn lại ở bảng trên thuộc CSS/màn của task màn tương ứng (len-don.css, stocktake.css, MergeView, hộp chat).
- Màn truyền thiếu `placeholder` cho TextField (36 lượt): task màn sửa.

## Reviewer

Kết luận: ĐẠT (vòng 2). Vòng 1: CẦN SỬA (mục lục Cài đặt 760–999 px mất hàng cuộn ngang) — đã sửa, QĐ-654-2b, đo 768 px chỉ còn mục "soát". Vòng 2: không còn phát hiện ảnh hưởng tính đúng.

Tệp reviewer đã đọc: docs/tasks/task-654.md, console/src/shell/Layout.tsx, NavCount.tsx, Layout.test.tsx (phần thêm), console/src/styles.css (các khối đổi, .top, .settings-toc, @media 999/759), console/src/ui/ui.css (.ui-btn, .ui-seg, .ui-notice, .ui-bulk, .ui-gallery-bulk), console/src/screens/bo-component/GalleryTables.tsx, ui/Button.tsx, inbox.css (.top-slot), shell/SettingsHub.tsx.

Đo 768 px (bổ sung bảng bằng chứng): check-ui --route /settings/tags --widths 390,768: 390 sạch; 768 chỉ "Khung cuộn ngang bên trong (soát)" của nav.settings-toc.
