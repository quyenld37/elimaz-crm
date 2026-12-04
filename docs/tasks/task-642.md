# Task 642 — UI ux-2911 UI-LK: Live + Kênh L1–L14, HV1–HV4

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không có (chỉ console TypeScript, không đụng Go).
- Gói phụ thuộc ngược: không áp dụng (không đổi Go).
- Operation OpenAPI bị chạm: không đổi hợp đồng. Màn dùng thêm `endLiveSessionManually` (đã có trong console/src/api).
- Chỗ dùng trên màn hình: console/src/screens/live (LivePage, SessionPicker, LiveCommentList, ClaimPanel, PendingDraftsPage, live.css) và kenh (đợt sau). `useTodaySessions/useSelectedSession/useNow/usePages` export từ LivePage, dùng bởi PendingDraftsPage: giữ chữ ký.
- Ký hiệu TS thêm: `ClaimPanel` (nextComment, onOpenNext, tùy chọn), `LostAccessBar`/`isLostAccess` (ChannelsPage, dùng ở PageSettingsPage), `useDirtyTitles`/`useGuardedNavigate` (settingsKit), `AutomationForms` prop `active`; không vỡ chỗ gọi nào.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: vitest các tệp test của screens/live và screens/kenh đã sửa, `npx tsc --noEmit`, eslint tệp đổi. Không Playwright.

## Tái dùng

- Đã kiểm: console/src/ui/index.ts (Select, ActionMenu, Notice, StatTile(s), confirm, Dialog, EmptyState, ErrorState, ForbiddenState).
- Dùng lại toàn bộ thành phần ui/. Không thêm gì vào ui/ (chỉ T0). Thiếu gì ghi ở Việc phát hiện thêm.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

5.x/6.x: không áp dụng — chỉ giao diện console, không đổi database, tiền, quyền máy chủ, hàng đợi. Quyền hiển thị giữ như cũ (live.operate, order.create/update, inventory.read).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| L1–L7 Live: ô chọn phiên, thẻ số, nút comment mới, ⋯ phiên (thêm/kết thúc), "kế tiếp ›", thẻ Khách đã trả lời, hỏi trước Nhắc tất cả | `liveRules` (recentCount, nextUnhandled), `LiveCommentList.test.tsx`, `PendingDraftsPage.test.tsx`, `useLiveComments.test.ts`, test L4 kết thúc phiên | `npx vitest run src/screens/live src/screens/kenh` | 12 tệp, 137 test qua |
| L8 thanh đỏ Page mất quyền, Kết nối lại | `ChannelsPage.test.tsx` "L8: Page mất quyền…" | cùng lệnh | qua |
| L9–L10 ô chọn Page, 3 thẻ, danh sách khối + khung sửa, chấm Chưa lưu, hỏi khi rời | `AutomationForms.test.tsx` (24 test, mở khối qua danh sách; hỏi "Bỏ thay đổi?" khi bấm thẻ) | cùng lệnh | qua |
| L11 chip trả lời nhanh có ×, Enter/nút thêm | `AutomationForms.test.tsx` "Tin chào: nút trả lời nhanh" (4 test) | cùng lệnh | qua |
| L12 Nhãn: bảng + hộp nhỏ | `TemplatesPage.test.tsx` mục "Nhãn" (5 test) | cùng lệnh | qua |
| L13–L14 Mẫu: bảng, tìm, lọc, khung phải, chèn biến chỗ con trỏ | `TemplatesPage.test.tsx` (gồm "L13 ô tìm", "L14 chip biến") | cùng lệnh | qua |
| L10 một khung sửa mỗi lần (sửa theo reviewer) | `AutomationForms.test.tsx` "L10: một khung sửa mỗi lần" | cùng lệnh | qua |
| Kiểu và lint | — | `npx tsc --noEmit`; `npx eslint <tệp đổi>` | không lỗi |

## Test bị xóa hoặc tắt

(không có)

## Quyết định thay chủ shop

- QĐ-642-a: L5 chỉ nhảy trong danh sách đang lọc (đúng mockup), không tự nhảy sau khi chốt; phương án khác (tự nhảy) bỏ vì dễ chốt nhầm, đổi sau chỉ là một dòng.
- QĐ-642-b: L14 bảng biến đổi thành chip bấm để chèn; mô tả từng biến giữ ở tooltip và dòng chữ nhỏ dưới chip.
- QĐ-642-c: các khối trong khung sửa L10 vẫn dựng (ẩn) khi đổi khối, để ô đang sửa và dấu Chưa lưu không mất.
- QĐ-642-d: luồng Facebook HV1–HV4 chỉ đổi phần màn Kênh (thanh đỏ L8); FacebookCallback giữ nguyên vì đã khớp.

## Khác kế hoạch

Không chạy Playwright/e2e (luật đợt này). Tệp màn hình reviewer cần đọc: console/src/screens/live/{LivePage,SessionPicker,LiveCommentList,ClaimPanel,PendingDraftsPage}.tsx, liveRules.ts, live.css; console/src/screens/kenh/{ChannelsPage,PageSettingsPage,AutomationForms,settingsKit,TagsPage,TemplatesPage}.tsx, kenh.css.

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (lượt 2). Lượt 1 CẦN SỬA: khi chọn khối Xoay vòng/Live/Nguồn đơn thì bốn khối quy tắc vẫn hiện (prop `active`); đã sửa, thêm test "L10: một khung sửa mỗi lần". Tệp reviewer đã đọc: live/{LivePage,SessionPicker,LiveCommentList,ClaimPanel,PendingDraftsPage}.tsx, liveRules.ts; kenh/{PageSettingsPage,AutomationForms,settingsKit,TemplatesPage,TagsPage}.tsx; đọc qua diff: ChannelsPage.tsx, live.css, kenh.css, tệp test. Ghi chú không bắt buộc: bấm mẫu khác khi khung sửa chưa lưu thì mất thay đổi (có từ trước task); hộp Nhắc tất cả đếm cả đơn máy chủ có thể bỏ qua.
