# Task 715 — Làm lại giao diện CRM bước 1: 3 hướng kiểu dáng

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A. Yêu cầu: `docs/yeu-cau/2026-12-18-lam-lai-giao-dien.md` bước 1

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (không chạm mã Go).
- Gói phụ thuộc ngược (go list): không có.
- Operation OpenAPI bị chạm, oasdiff: không có (trang mẫu không gọi API, chỉ dữ liệu giả trong `console/src/mau1812/data.ts`).
- Chỗ dùng trên màn hình: không màn thật nào đổi. Thêm điểm vào riêng `console/mau-1812.html` → `src/mau1812/main.tsx` (chỉ Vite dev; `vite build` vẫn chỉ dựng `index.html`). Không sửa `src/theme.css`, `styles.css`, `src/components/ui/**`; theme 3 hướng nằm trong `src/mau1812/mau.css`.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: `src/mau1812/MauApp.test.tsx` (47 ca: 3 hướng × 3 màn × 4 trạng thái, Chat, luồng danh sách – chi tiết bấm/↓/Esc, sửa hàng loạt, tham số lạ, bộ màu) và `qa/` (sửa `qaPage.ts`: tách `startDevServer` dùng chung với `mau1812-shot.ts`); `npx tsc --noEmit`, `npx eslint` cho tệp mới; ảnh chụp trên GitHub Actions (workflow mới `mau-giao-dien.yml`, không phải test). Phụ thuộc mới: 4 gói phông (dòng trong `docs/phu-thuoc.md`).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `qa/hardData.ts` (chuỗi dài không dấu cách), `qa/fakeApi.ts`, `qa/shot.ts`, `qa/mockup-shot.ts`, `src/ui/*` (lớp bọc cũ), `src/components/ui/*` (shadcn Radix).
- Dùng lại / viết mới vì: dùng lại component shadcn có sẵn trong `src/components/ui` (bản Radix, style radix-nova; không cần `npx shadcn add` thêm vì đủ cả: table, tabs, badge, checkbox, select, card, empty, field, input-group, skeleton, switch, alert, avatar, tooltip, kbd) và `HARD_NAME_60` của `hardData.ts`. Không dùng `src/ui/*` (lớp bọc của kiểu cũ, sẽ làm lại) và `fakeApi.ts` (trang mẫu không qua API). Công cụ chụp viết mới `qa/mau1812-shot.ts` vì `shot.ts`/`mockup-shot.ts` mở app thật với API giả và chờ `main.main`; trang mẫu là điểm vào riêng không có API.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

- 5.1–5.10: không áp dụng: không chạm dữ liệu, module, transaction, API, database.
- 5.11: thêm 4 gói phông (OFL-1.1) cho trang mẫu, ghi dòng trong `docs/phu-thuoc.md`; workflow mới chỉ dùng action đã ghim sha (checkout, setup-node, cache như test-remote.yml; upload-artifact v4.6.2).
- 5.12: không áp dụng (không có module mới).
- 6.1–6.11, 6.13: không áp dụng: không database, hàng đợi, tiền thật, quyền.
- 6.12: dữ liệu giả bịa hoàn toàn (tên, SĐT che "•••", email giả); không dữ liệu khách thật.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| 3 hướng × 3 màn × 4 trạng thái dựng được, đúng khối lỗi/trống/đang tải (thêm Chat × 3 hướng) | `MauApp.test.tsx` (39 ca theo vòng lặp + 9 ca riêng) | `cd console && npx vitest run src/mau1812` | `Tests 48 passed (48)` |
| Chọn lẫn trạng thái: nút ghi "Xác nhận 1 đơn" (A, C), báo 2 đơn bị bỏ qua (A) | `đơn · thường có 3 đơn chọn sẵn…`, `C · đơn · thường: thanh chọn…` | như trên | xanh |
| Tham số URL lạ rơi về mặc định | `tham số lạ rơi về a · don · thuong` | như trên | xanh |
| Kiểu, lint | — | `npx tsc --noEmit`; `npx eslint src/mau1812 qa/mau1812-shot.ts` | không lỗi |
| Bản dựng app không đổi (trang mẫu không vào dist) | — | `npx vite build` | `dist/` chỉ có `index.html` + `assets` |
| Ảnh 1512×767 và 390×844 chụp trên GitHub Actions | workflow `mau-giao-dien.yml` | run 50213696221 (lần 1), 50214695357 (lần 2, sau sửa) | success, 66 ảnh mỗi lần; lần 2 ở `docs/mau-giao-dien/1812/anh/` (webp) |
| Tương phản chữ nhãn trạng thái ≥ 4,5:1 | — | tính theo công thức WCAG trên mã màu trong `mau.css` | trước 3,99–4,26 (5 màu), sau 4,80–4,90 |
| Tự soát impeccable critique | 2 agent con (xem ảnh + mã; `impeccable detect`) | — | detect: 0 lỗi (chỉ quét chữ); review: đã sửa mọi P1/P2 của bản mẫu, còn lại ghi trong trang so sánh |
| Thêm (18/12, sau chọn C + Navy): Chat, bảng sản phẩm, sửa hàng loạt; khung danh sách – chi tiết (`ListDetail.tsx`) cho Đơn, Sản phẩm, Khách | `C · sản phẩm, bảng rộng…`, `C · phím đã được ô chọn…` (phím Radix đã dùng, đang gõ: không đổi/đóng dòng), `C · sản phẩm, hl…`, `C · đơn và khách…`, `C · chat…` | `npx vitest run src/mau1812 qa` | `Tests 72 passed (72)` |
| Dò trùng (jscpd) sau khi tách `OrderStatus`, `startDevServer`, `RowOpen` | — | `jscpd --similarity --config <bản sao .jscpd.json bỏ dòng worktrees> console/src/mau1812 console/qa` (jscpd 5.4.3, như CI) | `Found 0 clones.` |
| Ảnh + video Navy trên GitHub | `qa/mau1812-shot.ts` | run 50236269641 | success: 32 ảnh, 3 video webm; trên máy đổi sang webp (`cwebp`), mp4 H.264 (`ffmpeg -c:v libx264 -crf 26`) ở `docs/mau-giao-dien/1812/anh/`, trang `demo.html` |
| Cổng kiểm task | — | `ci-task.sh` | run 50236869627 đỏ (jscpd so gần giống: 2 đoạn trùng mới, đã gộp bằng `RowOpen` và bảng bước video); run 50239588581 `CI-TASK XANH` (plan, static, test) |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Theme 3 hướng đặt trong `console/src/mau1812/mau.css`, không trong `src/theme.css` như brief gợi ý: sửa `theme.css` là đổi màn thật, trái phạm vi bước 1. Hướng được chọn sẽ chuyển vào `theme.css` ở bước 2–3.
- Không cần `npx shadcn add`: mọi component cần đã có sẵn bản Radix trong `src/components/ui`.
- Phạm vi nở thêm theo chủ shop trong chat 18/12: 3 vòng bộ màu (chốt Navy vàng), thêm màn Chat và Danh sách sản phẩm, luồng sửa hàng loạt, rồi luật "danh sách – chi tiết trong một trang" (ghi vào tệp yêu cầu) và demo bấm được cho Đơn, Sản phẩm, Khách. Vẫn chỉ là trang mẫu, không đổi màn thật.
- Đẩy nhánh tạm `ci/mau-1812` do phiên điều phối làm (hook chặn push của phiên task), chủ shop OK trong chat 18/12.

## Việc phát hiện thêm

- (Đã giải ở demo 18/12: điện thoại mở chi tiết phủ kín màn, có ← và ‹ ›.)
- Hộp chat trên điện thoại chưa có màn xem một cuộc chat (chỉ danh sách).
- Hồ sơ khách và form sản phẩm trong mẫu dùng chung một bộ dữ liệu cho mọi dòng (chỉ đổi tên, mã); khung thật sẽ đọc theo dòng.
- Chưa có hộp "Lưu · Bỏ · Ở lại" khi đổi dòng lúc form còn thay đổi chưa lưu (luật đã ghi, mẫu chưa vẽ).
- Mẫu chưa có ảnh sản phẩm thật (ô xám): bước 2 nên có ảnh mẫu để chủ shop thấy màu nền hợp ảnh không.
- Nút "Hủy thay đổi" mất trên điện thoại ở cả 3 hướng; khung đang tải trên điện thoại chưa theo hình thẻ.

## Reviewer

Lần 1 (Sonnet): CẦN SỬA. (1) `ListDetail` vẫn xử lý ↑ ↓ Esc khi ô chọn/hộp thoại Radix đã dùng phím, và Esc khi đang gõ: thêm `e.defaultPrevented || typing()` trước mọi phím, test `C · phím đã được ô chọn…` (đỏ trước, xanh sau). (2) Bảng bằng chứng lệch số ca: sửa thành 39 + 9 = 48. (3) "báo 2 đơn bỏ qua (A, B, C)" nhưng test chỉ phủ A: thu hẹp tiêu chí. Ghi chú không bắt buộc đã làm: email mẫu đổi sang `@example.com`. Phạm vi, `vite build`, refactor `qaPage.ts`, workflow, `?mo=`: đạt.
