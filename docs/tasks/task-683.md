# Task 683 — Kiểu nhìn mới CRM: Kiểu 1 + màu nhấn Chàm

Yêu cầu: `docs/yeu-cau/2026-12-12-xu-ly-don-tai-cho.md` phần 1 (ca 19), mockup `docs/mockups/ux-1212/` (`kieu-1.css` + `mau-cham.css`), chủ shop chốt 12/12/2026. Loại việc (quy trình mục 3): A (giao diện, chỉ đổi token màu, bo góc).

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (không chạm Go)
- Gói phụ thuộc ngược (go list): không áp dụng (chỉ CSS và tài liệu)
- Operation OpenAPI bị chạm, oasdiff: không có
- Chỗ dùng trên màn hình: mọi màn (biến `:root` trong `console/src/styles.css`: --accent*, --surface*, --rule, --edge, --ink, --title, --label, --muted, --name, --band, --tint, --kpi-1, --kpi-3, --r, --r-box, --r-card, --shadow, --scrim); `.side` nền xám; `.nav-a:hover`, `.nav-s` đang chọn/hover; ô tích theo --accent; `ui/ui.css` `.ui-btn-primary` viền Chàm, khung xương dùng --surface-strong; 2 bóng ở `screens/inbox/conversation/conversation.css`; `DESIGN.md` bản 2; chú thích thang bo góc ở `console/qa/check-ui.ts`
- Câu sqlc, bảng, pha migration: không có
- Test sẽ chạy: `cd console && npx vitest run` (toàn bộ, vì token dùng chung), `npx tsc --noEmit`, `npx eslint` các tệp đổi, `npm run check-ui` trước/sau

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: màu đã gom ở biến `:root` (grep mã hex trong `console/src`: chỉ còn biến; 2 rgba lẻ ở conversation.css đã đổi theo)
- Dùng lại / viết mới vì: dùng lại biến có sẵn (--accent đã có từ 10/12), chỉ đổi giá trị; không thêm biến, lớp hay component

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

- 5.1–5.10: không áp dụng: task chỉ đổi CSS và tài liệu, không dữ liệu, không module Go, không đường ghi, không gọi ra ngoài.
- 5.11: không thêm thư viện (font, công cụ giữ nguyên).
- 5.12: theo `DESIGN.md` và quy trình giao diện; màu chỉ ở biến `:root`.
- 6.1–6.12: không áp dụng: không chạm database, hàng đợi, tiền, tồn, dữ liệu cá nhân.
- 6.13: không áp dụng: không đổi quyền; nút vẫn ẩn/hiện theo quyền như cũ.

## Giao diện

Chỉ khi task chạm `console/src` (ngoài test, mã sinh); không chạm thì ghi "không áp dụng". Quy trình:
`docs/quy-trinh-giao-dien.md`, skill `impeccable`.

- Loại: M (mockup docs/mockups/ux-1212/ Kiểu 1 + mau-cham.css, chủ shop chốt 12/12/2026)
- Việc chính: Nhân viên làm việc cả ngày trên CRM; màu chỉ chỉ chỗ đang làm (Chàm) và trạng thái (đỏ/vàng/xanh lá)
- Bớt: bỏ họ màu nâu be của web; menu đang chọn chỉ còn viên trắng chữ Chàm; không thêm màu mới ngoài Chàm
- Ảnh trước/sau: docs/tasks/anh-683/ (truoc-*, sau-* ở 1512 và 390)
- check-ui: /don, /warehouse/pack, /bao-cao/tong-quan, /khach, /bo-component × 1512,390 × thuong: TỔNG 5 lỗi (trước) → TỔNG 5 lỗi (sau), cùng 5 lỗi cũ (tab cuộn ngang 390, mục lục cài đặt, toast che ở bo-component)
- impeccable: critique hai lượt độc lập (A soát mắt, B detector + tương phản). Detector 0 lỗi. Đã sửa: --muted 4,47→5,0 : 1 trên xám nhạt, --edge 2,97→3,4 : 1, tab đang chọn Chàm (F1), menu đang chọn viên trắng như mockup (F4), bo 14px lẻ → --r-card (F7). Chủ shop giao tự quyết (12/12 "xử lý như nào cho đẹp"): F2 bỏ vạch bốn màu ở ô số, F3 biểu đồ và thanh theo kênh theo thang Chàm, F5 chip Việc cần làm bỏ nền/viền đỏ (chỉ chữ "quá hạn" đỏ), F6 nền chat và tin mình theo tông trung tính/Chàm. Để lại: --up trùng --success (chỉ dọn mã, không đổi hình). check-ui /bao-cao/tong-quan, /inbox × 1512,390: 0 lỗi

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Ca 19: mọi màn theo Kiểu 1 + Chàm, không vỡ | toàn bộ unit console | `cd console && npx vitest run` | 255 tệp, 3063 test qua |
| Không lỗi kiểu | tsc | `cd console && npx tsc --noEmit` | không lỗi |
| Không vỡ giao diện | check-ui | `npm run check-ui -- --route … --widths 1512,390 --profiles thuong` | TỔNG 5 → 5 (lỗi cũ) |
| Tương phản AA | tính tay WCAG | python (ghi trong mục Giao diện) | trắng/Chàm 6,3; muted/xám 5,0; edge/trắng 3,4 |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- Tổng quan sửa trong `reports.css` (không trùng tệp Task 682 đang sửa: Dashboard.tsx, test, testkit).
- Biến thừa: --up/--up-soft trùng --success (dọn sau).
- `chan-bar` (reports.css) chỉ tô màu riêng 4 đoạn đầu; kênh thứ 5 trở đi trùng màu đoạn 1 (có từ trước task).
- `--kpi-4` (#dcdafb) trên nền `--surface` rất nhạt; số liệu vẫn có ở `chan-list` nên không mất thông tin.

## Reviewer

Kết luận: ĐẠT (agent `reviewer`, Sonnet, 12/12/2026, trên `git diff --cached`; ci-task XANH run 48953818246).

- Không phát hiện nào ảnh hưởng tính đúng: chỉ đổi biến màu, bo góc và vài quy tắc CSS; không chạm dữ liệu, quyền, tiền, logic.
- Mục Ảnh hưởng khớp mã: Go, OpenAPI, sqlc không đổi; danh sách biến `:root` khớp diff; `--space-ms` có định nghĩa.
- Ghi chú thấp (không sửa): `chan-bar` kênh thứ 5 trùng màu; `--kpi-4` nhạt (đã ghi ở Việc phát hiện thêm); ca 19 dẫn bằng chứng là toàn bộ unit console + check-ui + ảnh trước/sau; `--r` 2→8px lan ra mọi chỗ dùng, đúng ý ca 19.
