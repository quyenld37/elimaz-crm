# Task 656 — UI ux-2911 SỬA Hộp chat + Kênh + Live (check-ui)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không áp dụng — chỉ sửa console (TSX/CSS); không đổi Go. Ký hiệu TS: `NumField` thêm prop tùy chọn `placeholder` (không ai phải đổi); `PresenceBar` đổi cách vẽ (1 chỗ dùng: ConversationView); `lostNames` mới, nội bộ ChannelsPage.
- Gói phụ thuộc ngược (go list): không áp dụng (không đổi Go).
- Operation OpenAPI bị chạm, oasdiff: không có.
- Chỗ dùng trên màn hình: /inbox, /inbox/:conversationId (đầu hội thoại, bong bóng, ô soạn, dải báo kênh, form nhắc việc, hộp kết quả cuộc gọi), /settings/inbox, /settings/pages/:pageId, /settings/templates, /settings/tags, /settings/channels (+callback), /live (ClaimPanel, SessionPicker), /live/thieu-dia-chi.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: vitest `src/screens/inbox`, `kenh`, `live` (302 test), tsc, eslint, prettier, `npm run check-ui` (cổng 5166) 10 route × 1512/1280/390 × thuong,kho. Không Playwright e2e.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: danh mục Go không liên quan; ở console dùng lại biến `--r-card`, `--r-box`, `.ellip`, `Combobox/Select placeholder` của ui/.
- Dùng lại / viết mới vì: dùng lại token và lớp có sẵn; chỉ thêm 3 lớp CSS nhỏ cục bộ (`.pres-more`, `.lb-name`, `.bnr`/`.cmp .box` min-width) vì chưa có lớp tương đương trong màn.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

Không áp dụng cho 5.1–5.12 và 6.1–6.13: task chỉ sửa giao diện console (chữ gợi ý, CSS bố cục, cắt danh sách dài); không chạm database, tiền, quyền, hàng đợi, API hay migration. Màn hình: không đổi hành vi máy chủ; ca dữ liệu khó (200 dòng, tên 120 ký tự) kiểm bằng check-ui.

Điều kiện miễn M1–M5 đóng của M6-00: theo ghi chú điều phối (chủ shop 27/11).

## Quyết định thay chủ shop

- QĐ-656-1: dải "ai đang xem" ở đầu hội thoại chỉ hiện 3 người đầu + "+N người khác" (title ghi đủ tên). Vì: 200 người làm trang rộng 162.968px. Khác: cuộn ngang dải (rối), ẩn bằng overflow (mất thông tin).
- QĐ-656-2: thanh đỏ "Page mất quyền" ghi tối đa 3 tên (mỗi tên cắt 40 ký tự) + "và N Page khác"; đủ tên ở các dòng Page. Vì: 200 tên làm Notice (ui) rộng 1000px+.
- QĐ-656-3: bo bong bóng chat 16px → `--r-card` (14px); tên khách ở đầu hội thoại 15px → 16px (token có sẵn). Khác: thêm token mới (cấm).
- QĐ-656-4: không sửa `console/src/ui/` (Notice, ui-notice-acts), thanh trên 390, mục lục Cài đặt, menu tài khoản: thuộc Task 654; còn 56 lỗi chỉ ở 390 từ các phần đó (xem bảng).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Ô thiếu chữ gợi ý = 0, tràn mép phải/chữ tràn/ngoài token = 0 ở phần của màn | check-ui 10 route | `CRM_QA_PORT=5166 npm run check-ui -- --route … --widths 1512,1280,390 --profiles thuong,kho` | trước: 60 lượt, 42 lỗi lượt, 1804 lỗi; sau: 28 lượt, 56 lỗi, toàn bộ là thanh trên 390 (`button.ibtn` Tìm mọi thứ/Tài khoản), `ui-notice-acts`, `nav.settings-toc`, `ui-tabs`, `ui-btn` bị đè, + "Khung cuộn ngang bên trong (soát)" |
| Dải người xem gom +N | ConversationView.test "nhiều người cùng xem" | `npx vitest run src/screens/inbox src/screens/kenh src/screens/live` | 34 file, 302 test qua |
| Thanh Page mất quyền gọn | ChannelsPage.test "nhiều Page mất quyền" | cùng lệnh | qua |
| Kiểu, lint, định dạng | — | `npx tsc --noEmit`; `npx eslint src/screens/{inbox,kenh,live}`; `npx prettier --check …` | 0 lỗi (1 cảnh báo cũ useVirtualizer) |

Bảng trước/sau theo loại × route (trước → sau): /inbox/:conversationId Tràn mép phải 413→4, Bo góc 12→0, Cỡ chữ 6→0, Chữ tràn 3→0; /settings/inbox Ô thiếu chữ gợi ý 1245→0, Tràn mép phải 8→1; /settings/channels Tràn mép 17→1; /settings/templates Ô thiếu 3→0, Tràn 5→1; /settings/tags, /pages/:pageId Tràn 5→1; /inbox Chữ tràn 3→0, Tràn 6→4; /live, /live/thieu-dia-chi chỉ "soát" (không đổi). Dòng "Cuộn ngang cả trang" còn 1/route ở 390 do khung (654).

### E2E viết sẵn, chưa chạy
Không có (chủ shop 28/11: không Playwright).

### Tệp màn đã đổi (reviewer phải đọc hết)
inbox/inbox.css, inbox/conversation/conversation.css, inbox/conversation/PresenceBar.tsx, inbox/side-panel/CallResultDialog.tsx, inbox/side-panel/ReminderForm.tsx, kenh/AutomationForms.tsx, kenh/PageSettingsPage.tsx, kenh/SystemTokenForm.tsx, kenh/TagsPage.tsx, kenh/TemplatesPage.tsx, kenh/settingsKit.tsx, kenh/ChannelsPage.tsx, kenh/PostPicker.tsx, kenh/kenh.css, live/ClaimPanel.tsx, live/SessionPicker.tsx, cùng ConversationView.test.tsx, ChannelsPage.test.tsx.

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (reviewer đọc hết 18 tệp màn đã đổi: inbox.css, conversation.css, PresenceBar.tsx, ConversationView.test.tsx, CallResultDialog, ReminderForm, AutomationForms, PageSettingsPage, SystemTokenForm, TagsPage, TemplatesPage, settingsKit, ChannelsPage(+test), PostPicker, kenh.css, ClaimPanel, SessionPicker). Không phát hiện ảnh hưởng tính đúng. Ghi chú: NumField có mặc định "VD: 3", nếu dùng cho trường khác thì truyền placeholder.

CI: ci-task chạy từ xa (GitHub, run 46959550592, tree 9fdf0709) xanh: static + test 1–6; lần chạy đầu không có máy nhận (hạ tầng). Tiến trình local ci-task bị dừng ở giới hạn 10 phút nền sau khi run đã chạy; kết quả lấy từ gh run.
