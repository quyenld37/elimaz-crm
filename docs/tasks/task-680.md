# Task 680 — Hộp chat: khung Lên đơn vỡ trong cột phải

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A — lỗi vỡ chủ shop gửi ảnh (05/12, qua phiên điều phối): Hộp chat › Hội thoại ~1512px, cột phải mở "Lên đơn": khối Tiền lệch phải tràn cột, ô nhập bị cắt, ba nút lưu tràn mép phải, chữ "Đóng" lơ lửng. Phiên điều phối giao thêm (cùng khung): nhãn khối Tiền đặt trên, bảng sản phẩm hết cuộn ngang. Không làm vị trí thanh lưu và việc giao diện khác (chủ shop dặn dừng UI/UX trừ lỗi nghiêm trọng).

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không (không chạm Go).
- Gói phụ thuộc ngược (go list): không áp dụng.
- Operation OpenAPI bị chạm, oasdiff: không.
- Chỗ dùng trên màn hình: chỉ `console/src/screens/inbox/side-panel/side-panel.css` (mọi luật gói trong `.side`, chỉ khung Lên đơn/Hoàn tất đơn nháp trong cột phải Hộp chat). Màn Lên đơn đầy đủ (`/don/moi`), `ui.css`, `len-don.css`, `styles.css` không đổi.
- Câu sqlc, bảng, pha migration: không.
- Test sẽ chạy: vitest `src/screens/inbox/side-panel`, `src/screens/len-don`; check-ui nhóm `inbox`; ảnh khung Lên đơn (script chụp tạm, không commit) ở 1512, 1440, 1280, chưa có món và có món.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: lưới `.cols` (`styles.css`), dạng thẻ của `DataTable` trên điện thoại (`ui.css`, `.ui-dt-cards` dưới 760px, vai `data-ph`), `.sum-r` (`len-don.css`).
- Dùng lại / viết mới vì: dạng thẻ của bảng chỉ bật theo bề ngang cửa sổ (`@media`), không theo bề ngang khung; cột phải ~300px ở máy tính cần đúng các luật đó nên chép phần cần dùng vào `.side .ltbl` (ghi chú trỏ về `ui.css`). Không đổi `ui.css` sang `@container` vì sẽ đổi mọi bảng nằm trong khung hẹp trên máy tính (ngoài phạm vi lỗi vỡ).

## Soát thiết kế

Không áp dụng: chỉ CSS của một khung màn hình; không chạm database, tiền, quyền, hàng đợi, đồng thời.

## Giao diện

- Loại: N (lỗi vỡ trong màn có sẵn; không đổi bố cục đã duyệt, không đổi hành vi).
- Việc chính: Nhân viên đang chat bấm "Lên đơn" để lên đơn cho khách ngay trong cột phải; thấy ngay: tìm khách/thêm món, khối Tiền, nút lưu — tất cả trong cột.
- Bớt: không áp dụng (lỗi vỡ; các gợi ý bớt chữ của design-critic — Phím tắt, câu giải thích dài, khung trùng đơn — chờ chủ shop, không làm).
- Ảnh trước/sau (thư mục scratchpad của phiên `/private/tmp/claude-501/-Users-luongducquyen-Documents-Th-i-trang-apps-crm--worktrees-ui-2911/7253be94-8f91-4a5b-a6c1-a83387c48789/scratchpad/`): trước `lendon/` (1512-trong, 1280-co-mon: khối Tiền, nút tràn, "Đóng" lơ lửng); sau `lendon-sau3/` (1512/1440/1280 `-trong`, `-khung`, `-khung-giua`, `1512-sp`). Đo bằng script: không phần tử nào của khối Lên đơn vượt mép phải cột (trước: `div.ld.cols` rộng 444 trong cột 300).
- check-ui: TỔNG 12 lượt, 0 lỗi (trước) → TỔNG 12 lượt, 0 lỗi (sau); nhóm `inbox`, 1512, 1280, 390, hồ sơ thuong, kho (check-ui không bấm "Lên đơn" nên không bắt được lỗi này; đo riêng bằng script như trên).
- design-critic: Đạt, có lỗi nhỏ (lượt 3; 0 Nặng, 0 Vừa). Lượt 1: Đạt, có lỗi nhỏ, 2 Vừa (nhãn khối Tiền xuống 2–3 dòng, ô lệch → sửa; thanh lưu không sát đáy → có từ trước, chưa làm) + Nặng có từ trước (bảng sản phẩm cuộn ngang → sửa theo phiên điều phối). Lượt 2: 1 Vừa (thẻ khách dồn cột chữ ~100px → sửa), Nhẹ (ô Giảm dòng, nút × → sửa). Lượt 3 còn Nhẹ: ảnh `khung-dau` chụp từ bản trước lần sửa cuối (ô Giảm dòng ở `1512-sp`, `*-khung-giua` đã đúng); tên sản phẩm trong thẻ còn chung cột với nút ×; chữ "Đổi khách" lùi 8px — không làm (chủ shop dặn dừng UI ngoài lỗi vỡ).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Khung Lên đơn không phần tử nào vượt mép phải cột ở 1512, 1440, 1280, cả lúc mới mở và sau khi thêm món | script chụp tạm `console/qa/tam-len-don.ts` (không commit) | `node qa/tam-len-don.ts <thư mục> 1512,1440,1280` | trước: 40+ phần tử vượt (cột `div.ld.cols` 444px, ô Tiền, thanh lưu); sau: 0 phần tử vượt ở cả ba bề ngang |
| Không vỡ chỗ khác của Hộp chat | check-ui nhóm inbox | `CRM_QA_PORT=4293 npm run check-ui -- --group inbox --widths 1512,1280,390 --profiles thuong,kho` | `TỔNG: 12 lượt …, 0 lượt có lỗi, 0 lỗi` |
| Test màn | vitest side-panel, len-don | `npx vitest run src/screens/inbox/side-panel src/screens/len-don`; `npx prettier --check` tệp CSS | `Test Files 11 passed (11)`, `Tests 358 passed (358)`; Prettier sạch |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- Thanh lưu của khung Lên đơn không sát đáy cột phải, nội dung lộ bên dưới, có lúc che bộ "− 2 +" (có từ trước; phiên điều phối: chưa làm).
- Nhẹ còn lại (design-critic lượt 3): tên sản phẩm trong thẻ dùng chung cột với nút ×; chữ "Đổi khách" lùi 8px; bề ngang nút "Lưu và xác nhận".
- design-critic đề xuất (chờ chủ shop): ẩn khối Phím tắt trong cột phải; rút câu giải thích dài; khung "Có thể trùng đơn" tông vàng và gọn; thẻ khách lồng thẻ; ô "Nguồn đơn" cắt chữ không "…".

## Reviewer

Kết luận: ĐẠT (lượt 1, 05/12/2026). Không phát hiện ảnh hưởng tính đúng.

- Đã đối chiếu: mọi luật mới bắt đầu bằng `.side`; nút "Lên đơn cho khách này" (con trực tiếp của `.sec-order`) và "Lưu và xác nhận" khi thiếu quyền (trong `.act`) vẫn rộng 100%, "Đóng" và nút trong OrderForm thôi bị kéo; `.ld cols`, `.ltbl` chỉ có ở OrderForm, `/don/moi` không trong `.side`; vai `data-ph` khớp (sp title, các cột khác row, cột × không nhãn → góc phải); nút ×, bộ − ô +, ô Giảm dòng không bị ẩn, không bị cắt.
- Ghi chú không chặn: hai luật cùng bộ chọn `:not([data-label])` có thể gộp; `align-items` center thay baseline, lưới 2 cột (đủ vì bảng không có badge/⋯); dòng lỗi tồn (`.ltbl tr.is-err td`) chỉ tô nền từng ô, không cả thẻ (chữ đỏ "Có thể bán" vẫn báo).
