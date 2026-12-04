# Task 621 — Hộp chat theo mockup đã duyệt (C1–C9)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (chỉ console TypeScript, không đổi Go).
- Gói phụ thuộc ngược (go list): không áp dụng (không đụng Go).
- Operation OpenAPI bị chạm, oasdiff: không đổi hợp đồng. Dùng nguyên listConversations, getConversation, listMessages, replyToComment, sendPrivateReply, hideComment, claimConversation, assignConversation, setConversationStatus, listFollowUps, getConversationCustomerCard, setCustomerDoNotContact.
- Chỗ dùng trên màn hình: `console/src/screens/inbox/**` (InboxPage, PageColumn, Filters, ConversationList/Row, FollowUps, conversation/*, side-panel/*); khung `console/src/shell/Layout.tsx` (ô cắm thanh trên `top-slot`, ẩn "Lên đơn" ở /inbox); `console/src/ui/ActionMenu.tsx` (thêm tùy chọn nút chữ, mục đang chọn). Không đụng DataTable, Dialog, ui.css.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: vitest các tệp trong screens/inbox, shell/Layout, ui/ActionMenu (-run lẻ); tsc, eslint tệp đổi; ci-task một lần. Không Playwright.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: ui/ (ActionMenu, Avatar, Count, Button, Select, FilterBar, Drawer, Dialog), shared/ không có gì liên quan. Có sẵn: shortTime, statusView, composerPolicy.
- Dùng lại ActionMenu (thêm hai tùy chọn nhỏ thay vì tạo menu thứ hai), Avatar, Count, FilterBar. Viết mới: PageSelect (ô chọn Page có số chưa đọc; ui chưa có popover chọn kèm huy hiệu), dải ngày và gom tin trong MessageList (logic của riêng hộp chat).

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

5 (khớp kiến trúc): không áp dụng: chỉ đổi giao diện console, không database, không tiền, không quyền mới (giữ nguyên canOnPage, hasPermission), không hàng đợi. 6 (đồng thời): không áp dụng: không ghi dữ liệu mới; mọi lần ghi vẫn qua useWriteAction giữ khóa Idempotency-Key; khi một lần ghi đang chạy nút tương ứng bị khóa (giữ như cũ).

## Bằng chứng

Lệnh chạy từ `console/`. Test chạy bằng vitest (không Playwright, theo luật chủ shop 28/11).

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| C1 bỏ tiêu đề to + câu mô tả; chuông thay công tắc | InboxPage.test "HV04, C1: âm báo là biểu tượng chuông…" | `npx vitest run src/screens/inbox` | qua (không còn heading "Hộp chat", nút "Âm báo tin mới" aria-pressed, lưu máy) |
| C1, C8 chip + chuông dựng vào thanh trên của khung | InboxPage.test "C1, C8: có ô #top-slot…"; FollowUps.test "CH16…" (chip "Khách chưa trả lời 2", bấm bật danh sách) | như trên | qua |
| C2 một ô chọn Page có số chưa đọc | InboxPage.test "danh sách tài khoản kênh…" (99+, FB, mở/chọn/đóng), "Page chỉ xem, Page mất kết nối…" | như trên | qua |
| C3 trạng thái "Đang mở ▾" mở menu 4 mục, gửi expectedVersion | ConversationView.test "C3…"; ActionMenu.test "Task 621: nút chữ…" | như trên | qua |
| C4 chữ nhỏ dưới comment, trả lời gõ ở ô soạn đáy, ✕ bỏ đích, nhắn riêng đã dùng / quá 7 ngày chữ gạch kèm lý do, Page chỉ xem | CommentActions.test (7 ca) | như trên | qua |
| C5 thanh trên không có "Lên đơn" ở /inbox, màn khác vẫn có; thẻ khách một nút "Lên đơn cho khách này" | Layout.test "C5 (Task 621)…"; OrderPanel.test (6 ca, nút mới); SidePanel.test "C6: thẻ khách, lên đơn…" | `npx vitest run src/shell src/screens/inbox` | qua |
| C6 Gọi điện, Ghi kết quả cuộc gọi, không liên hệ, hai hồ sơ trùng trong ⋯; Giao cho / Trả lại cạnh tiêu đề | CustomerCard.test (menu ⋯, Gọi điện khóa khi chưa có SĐT, đi tới màn gộp), CallResultDialog.test, AssigneeControl.test | như trên | qua |
| C7 ô soạn là con cuối của khung, sau khung tin cuộn riêng; mở hội thoại thì cuộn tới tin mới nhất; dải ngày, gom tin, giờ chỉ ở tin cuối nhóm | ConversationView.test "C7…" (2 ca), conversationRules.test "dayLabel", "placeMessages" | như trên | qua |
| C8 chip có số | FollowUps.test "CH16" | như trên | qua |
| C9 nút ⓘ gọi onInfo; tấm khách + scrim (CSS dưới 1100 px) | ConversationView.test "C-đầu…" (onInfo); phần CSS xem mục "Khác kế hoạch" | như trên | qua (phần CSS chưa chụp) |
| Dữ liệu cứng: tên 60 ký tự, 200 hội thoại, comment có bài, chưa có SĐT, Page chỉ xem, hết 24 giờ | ConversationList.test (200 hội thoại < 60 dòng DOM, tên 60 ký tự có `ellip`, comment có/không có tên bài), CustomerCard.test (60 ký tự, chưa có SĐT), Composer.test CH09 (hết 24 giờ), CommentActions.test (Page chỉ xem) | như trên | qua |
| Tổng | cả thư mục inbox + shell + ui + lint-guard | `npx vitest run src/screens/inbox src/shell src/ui src/lint-guard.test.ts` | 48 tệp, 474 test qua |
| Kiểu, lint | tsc, eslint | `npx tsc --noEmit`; `npx eslint src/screens/inbox src/ui src/shell` | 0 lỗi; 1 cảnh báo `react-hooks/incompatible-library` của `useVirtualizer` (cùng loại với bản `useWindowVirtualizer` cũ) |

E2E viết sẵn, chưa chạy: không có (chủ shop 28/11: không Playwright cho CRM).

Ảnh 1512×767, 1280, 390 so với mockup: CHƯA chụp (luật chủ shop 28/11, giao phiên Rà soát UI/UX sau khi gộp).

## Test bị xóa hoặc tắt

Không tắt test nào. Test viết lại theo mockup (đổi cách dùng đã duyệt C1–C9): ConversationList.test (dòng hai dòng chữ thay "Page · Tin nhắn", nhãn +n), inboxRules.test (bỏ `visibleTags`), CommentActions.test, CustomerCard.test (ô số 3 thay 4, menu ⋯), CallResultDialog.test (nút gọi → menu ⋯), AssigneeControl.test (bỏ "Nhận" ở khung phải, giữ ở đầu hội thoại), SidePanel.test, ConversationView.test (ô chọn trạng thái → nút menu). Xóa mã cũ: `side-panel/CallButton.tsx`, `visibleTags`, `assigneeText`, `tailText`.

## Quyết định thay chủ shop

- QĐ-621-a: chip "Khách chưa trả lời" lấy số từ cùng truy vấn `listFollowUps` (giờ mặc định 3, theo Page đang lọc) của danh sách nhắc lại: một lần tải, không thêm API. Số là số khách hiện đang trong danh sách 3 giờ; đổi "Im lặng quá" trong danh sách không đổi số trên chip. Phương án khác: thêm trường đếm vào API (trái "không đổi API").
- QĐ-621-b: mockup không vẽ dữ liệu mà API danh sách không có ("Bạn: …" ở đoạn tin cuối, "Chưa gửi được" đỏ trong dòng). Không bịa: dòng hội thoại chỉ ghi `lastSnippet`; tin lỗi hiện đỏ ngay trong hội thoại như cũ. Cần thêm trường vào `ConversationSummary` thì làm task API riêng.
- QĐ-621-c: nút "Cài đặt hộp chat" trên thanh trên của mockup không có trong bản hiện tại (màn Cài đặt đã ở menu Cài đặt) nên không thêm.
- QĐ-621-d: nhãn của hội thoại không còn hiện trên dòng danh sách (mockup 2 dòng); xem và sửa nhãn ở khung khách và lọc theo nhãn trong nút Lọc. Trạng thái khác "Đang mở" vẫn ghi chữ nhỏ ở cột phải của dòng.
- QĐ-621-e: "Nhận" chỉ còn một chỗ (đầu hội thoại); bỏ nút "Nhận" ở mục "Người phụ trách" của khung khách (mockup ghi "một chỗ").
- QĐ-621-f: màn rộng ≥1100 px: 3 cột 330 | 1fr | 300. 760–1099 px: 2 cột, thẻ khách là tấm trượt từ dưới mở bằng ⓘ; dưới 760: danh sách → hội thoại toàn màn, ẩn thanh dưới khi mở hội thoại. Mockup chỉ nói <760 là điện thoại; mốc 1100 chọn vì dưới đó cột giữa còn < 400 px.
- QĐ-621-g: "Lọc" giữ nút chữ của ui/FilterBar ("Lọc · n") thay biểu tượng phễu để không sửa FilterBar (Task 617 đang sửa ui/). "Bỏ lọc" vào khung Lọc đúng mockup.
- QĐ-621-h: Gọi điện trong menu ⋯ đi tới `tel:` bằng `window.location.href` (ActionMenu chưa có mục dạng liên kết); test chỉ kiểm mục dùng được / khóa kèm lý do "chưa có SĐT", không kiểm điều hướng.
- QĐ-621-i: ô soạn hội thoại comment: chưa chọn đích thì chỉ có tab "Ghi chú nội bộ" (như cũ); chọn "Trả lời công khai" / "Nhắn riêng" dưới comment thì hiện tab "Trả lời" và dòng "↳ … cho comment “…”". Nhắn riêng cũng gõ ở ô soạn đáy (mockup chỉ vẽ trả lời công khai; làm cùng cách cho thống nhất).

## Khác kế hoạch

- Thêm vào `ui/ActionMenu`: tùy chọn `triggerText` (nút chữ "Đang mở ▾") và `current` (mục đang chọn), CSS ở tệp riêng `ui/ActionMenu.css`; có test và một dòng mẫu trong trang "Bộ component". Không đụng DataTable, Dialog, ui.css.
- `shell/Layout.tsx`: thêm ô `#top-slot` trong thanh trên và ẩn "Lên đơn" ở /inbox (có điều kiện theo route).
- Danh sách `eslint-legacy-ui.json` đã rỗng trên main: không có gì để giảm; không tệp inbox nào dùng `<dialog>`, `<table>`, lớp `btn`.
- Thêm `ui/useCloseOnOutside.ts` (hook đóng khi bấm ra ngoài), dùng chung cho `ui/ActionMenu` và ô chọn Page (jscpd báo trùng 9 dòng ở lượt ci-task đầu; sửa rồi ci-task xanh, run 46839882407).
- Gộp `ui-2911` một lần trước review (fast-forward, không xung đột; sau gộp tsc + vitest inbox/shell/ui qua).
- Danh sách hội thoại chuyển từ `useWindowVirtualizer` sang `useVirtualizer` trong khung cuộn riêng của cột trái.
- Chưa chụp ảnh 1512 / 1280 / 390 so mockup: để phiên Rà soát UI/UX sau khi gộp (CSS responsive, tấm trượt, cuộn riêng từng cột chưa được kiểm bằng mắt; jsdom không đo bố cục).

## Việc phát hiện thêm

- Dòng hội thoại cần `ConversationSummary` có hướng tin cuối ("Bạn: …") và trạng thái gửi lỗi để vẽ đúng mockup; cần task API riêng (QĐ-621-b).
- Mockup `hop-chat-xem.html` và ảnh trong `docs/mockups/ux-2911/anh/` được chép nguyên vào git cùng task.

## Reviewer

Kết luận: ĐẠT (3 lượt song song, mỗi lượt đọc toàn tệp; không có phát hiện phải sửa).
- Nhóm 1 (InboxPage 288, InboxTopBar 75, PageColumn 141, Filters 188, ConversationList 90, ConversationRow 94, FollowUps 201, inboxRules 242, inbox.css 582, InboxPage.test 314, ConversationList.test 128, shell/Layout 352, ui/ActionMenu 119, ActionMenu.css, useCloseOnOutside; test khác qua diff): ĐẠT.
- Nhóm 2 (conversation/*: Composer 453, ConversationView 232, CommentActions 102, MessageList 128, MessageBubble 225, conversationRules 263, PresenceBar 38, index 27, conversation.css 600, 3 test; testkit và PostCard.test qua diff): ĐẠT.
- Nhóm 3 (side-panel/*: CustomerCard 235, AssigneeControl 217 đọc toàn tệp; OrderPanel, ReminderForm, SidePanel, TagPicker, các test qua diff có ngữ cảnh): ĐẠT.
Ghi chú không bắt buộc: chip "Khách chưa trả lời" có thể bị cắt bởi limit mặc định của API; bỏ dòng gợi ý Enter/Shift+Enter và câu "một tin riêng mỗi comment trong 7 ngày" ở ô nhắn riêng; CSS chưa chụp ảnh.
