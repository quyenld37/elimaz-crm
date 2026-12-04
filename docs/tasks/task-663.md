# Task 663 — Nền giao diện theo DESIGN.md ux-0312 (token, chip 6 tông, thanh trên, khung trang, bảng điện thoại)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A. Nhánh ui-2911. Chủ shop chốt 03/12: mockup ux-0312 (3 màn mẫu) và H1–H5, tông vàng "cần chú ý", chip bình thường nền nhạt, bỏ "Lên đơn" khỏi thanh trên

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không áp dụng (chỉ console). TS: `Tone` thêm `attention`; `DataColumn` thêm trường tùy chọn `phone`; `PageHeader` thêm prop tùy chọn `status`, `meta`; thêm `Stack`, `TOP_CRUMB_ID`, `DateInput`, `DateTimeInput`, `dmyToIso`, `isoToDmy`, `validTime`, `deletedStatusOptions`, `maskDmy` (xuất ở `ui/index.ts` hay từ `ui/DateInput.ts`). Prop tùy chọn mới: `DataColumn.grow`, `SegmentedProps.tone`, `StatTileProps.attention`, `hideLabel` (FieldShell, Combobox, Select), `DateFieldProps.onInvalidChange`. Ký hiệu mới ngoài ui: `reports/PhoneFilters.tsx` `useIsPhone`, `qa/routes.ts` `SHELL_ROUTES`. Chữ ký bắt buộc đổi: `inbox/ConversationList.tsx` `ConversationListProps` và `inbox/ConversationRow.tsx` `ConversationRowProps` bỏ `meId`, `accountName` (bố cục Hộp chat mới bỏ nhãn "Của tôi/Phụ trách"); mọi chỗ gọi đã sửa, tsc sạch. `statusTone`: ngoài QĐ-663-1, `active` của coupon, carrierAccount, channelAccount, webCampaign đổi từ success sang current (bản B: xanh lá chỉ cho "xong"). `DateFields` chuyển từ ô ngày gốc sang ô chữ dd/mm/yyyy (`DateInput`): chạm AuditLog, PeriodPicker, StatusPanel, ManualStatusDialog, listEditor, ExportCustomersDialog.
- Gói phụ thuộc ngược (go list): không áp dụng.
- Operation OpenAPI bị chạm, oasdiff: không có.
- Chỗ dùng trên màn hình: mọi màn (khung `shell/Layout.tsx`: thanh trên; `ui/PageHeader` ~80 màn; `ui/DataTable` 74 tệp: thẻ trên điện thoại; `StatusChip` qua `statusTone`; token và màu trong `styles.css`, `ui/ui.css`); trang Bộ component.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: `npx vitest run` (toàn bộ console, vì đổi khung chung), `npx tsc --noEmit`, eslint các thư mục đổi; check-ui /don, /don/:id, /kho/ton, /nhan-vien ở 1512, 390. Không Playwright e2e.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` chỉ có Go; đọc `console/src/ui/index.ts`, `PageHeader`, `DataTable`, `statusTone`, `NavCount`, `#top-slot` (mẫu ô cắm thanh trên của Hộp chat).
- Dùng lại / viết mới vì: dùng lại PageHeader (thêm portal lên `#top-crumb`, theo mẫu `#top-slot`), DataTable (thêm vai trò ô trên điện thoại, CSS), statusTone (thêm tông). Viết mới `Stack` vì chưa có thành phần xếp dọc theo thang khoảng cách (114 chỗ `marginTop` tay trong màn sẽ chuyển sang ở các task nhóm).
- jscpd (ci-task từ xa run 47252959156, 04/12) báo 4 đoạn trùng mới, cả 4 đã gộp: (1) ô "Trạng thái: Đang dùng / Đã xóa · n" ở `khach/CustomerList.tsx` và `products/ProductList.tsx` → hàm mới `ui/deletedStatus.ts` `deletedStatusOptions` (+ test), hai màn cùng lý do đổi (một kiểu ô lọc thùng rác); (2) `ui/DateFields.tsx` DateField/DateTimeField trùng khối thuộc tính ô → hàm nội bộ `ctlProps`; (3) `reports/OrdersSummary.tsx` hai ô Thành công/Hoàn lặp ở hai cơ sở ngày → `outcomeTiles`; (4) `don/OrderDetail.tsx` `ItemName` giống cấu trúc `birthday-gifts/BirthdayParts.tsx` `Who` (~0,83) → không gộp (khác lớp CSS, khác cách cắt: một dòng "…" vs hai dòng, khác module, khác lý do đổi), bỏ hàm `ItemName`, viết thẳng trong ô của cột.

## Soát thiết kế

5.1–5.12, 6.1–6.13: không áp dụng: chỉ giao diện console (CSS, thành phần không trạng thái chung), không database, tiền, quyền, hàng đợi, đồng thời. Điểm giao diện đã soát: đường dẫn vẫn đọc được bằng trình đọc màn hình (nav "Đường dẫn" chuyển chỗ, không mất); điện thoại vẫn có "‹ mục cha" để quay lại; chọn nhiều trên điện thoại vẫn bằng giữ lâu (Task 646) khi ô chọn ẩn trong thẻ.

## Quyết định thay chủ shop

- QĐ-663-1: tông vàng (attention) gán cho: đơn chờ khách, đang hoàn, yêu cầu hủy; vận đơn đang hoàn, yêu cầu hủy; kênh `degraded`; tin `in_doubt`. Việc phải làm ngay (chờ duyệt giảm giá, hết hàng, giao thất bại, lỗi) giữ đỏ.
- QĐ-663-2: đường dẫn của PageHeader lên thanh trên (laptop); điện thoại chỉ hiện "‹ mục cha". Màn không có đường dẫn thì thanh trên hiện "nhóm / màn" của menu.
- QĐ-663-3: bảng thường thành thẻ dưới 760px; bảng ảo giữ dạng bảng cuộn ngang (dòng cao cố định). Trên điện thoại hàng tiêu đề cột ẩn (không sắp xếp theo cột, không ô "chọn tất cả"; chọn nhiều bằng giữ lâu, Task 646); dòng tổng (`footer`) không ẩn mà thành thẻ cuối (ô cột tiêu đề, thường "Tổng", đứng đầu; ô khác "nhãn · giá trị") — reviewer lượt 1 phát hiện bản trước ẩn mất tổng của Báo cáo hãng, Báo cáo giảm giá.
- QĐ-663-5: ô ngày dd/mm/yyyy hiểu dấu "/" người dùng tự gõ ("1/3/2026" → 01/03/2026); ô Xuất danh sách khách khóa nút Xuất khi ô ngày đang sai (tệp có tên, SĐT khách không được xuất rộng hơn ngày đang hiện). Màn chỉ đọc (Nhật ký, khoảng ngày báo cáo) giữ cách cũ: ô sai báo lỗi khi rời ô.
- QĐ-663-4: ô tìm ⌘K chuyển từ menu trái lên thanh trên (mockup ux-0312); điện thoại là biểu tượng.

## Giao diện

- Loại: M (mockup docs/mockups/ux-0312/, chủ shop chốt 03/12)
- Việc chính: nền chung cho mọi màn
- Bớt: thanh trên bỏ tiêu đề lặp và nút Lên đơn
- Ảnh trước/sau: scratchpad audit/ → banb-all/
- check-ui: TỔNG: 174 lượt … → TỔNG: 352 lượt, 89 lượt có lỗi, 98 lỗi
- design-critic: Đạt, có lỗi nhỏ (lượt 6, 04/12: 0 Nặng, 0 Vừa sau khi sửa ô Người phụ trách, 8 Nhẹ; 10 điểm chủ shop giao tự chốt đã làm)

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Không còn "Lên đơn" ở thanh trên; thanh trên không lặp tiêu đề, có đường dẫn | `Layout.test.tsx` "thanh trên ux-0312" (2 ca), "màn cài đặt có mục lục…" | `npx vitest run src/shell` | qua |
| Ô tìm ở thanh trên mở hộp tìm | `Layout.test.tsx` "ô tìm ở thanh trên mở hộp tìm" | như trên | qua |
| Đường dẫn lên ô #top-crumb; chip và dòng mô tả trong đầu trang | `ui/Layout.test.tsx` "ux-0312: có ô #top-crumb…" | `npx vitest run src/ui` | qua |
| Thẻ điện thoại: vai trò ô mặc định, khai `phone`, bảng ảo không đổi | `DataTable.test.tsx` "thẻ trên điện thoại" (3 ca) | như trên | qua |
| Sáu tông, ánh xạ vàng | `statusTone.test.ts` (5 ca) | như trên | qua |
| Stack theo thang | `Stack.test.tsx` | như trên | qua |
| Toàn bộ console | — | `npx vitest run`; `npx tsc --noEmit`; `npx eslint src/ui src/shell src/screens/bo-component` | 253 tệp, 3016 test qua; tsc, eslint sạch |
| Toàn bộ console sau bản B + 10 điểm (04/12, trước commit) | — | `cd console && npx tsc --noEmit -p . && npx eslint . && npx vitest run` | TSC-OK; ESLINT-OK (0 lỗi, 1 cảnh báo cũ `react-hooks/incompatible-library` ở `inbox/ConversationList.tsx`); Test Files 253 passed (253), Tests 3028 passed (3028) |
| Không đoạn trùng mới (jscpd) sau khi gộp 4 chỗ | `ui/deletedStatus.test.ts` (2 ca) + vitest các thư mục đổi | `npx vitest run src/ui src/screens/khach src/screens/products src/screens/don src/screens/reports` | Test Files 72 passed (72), Tests 910 passed (910) |
| Cổng task đủ (cổng tĩnh gồm jscpd, console-check; test Go gói bị chạm) | — | `scripts/agent/ci-task.sh` (từ xa, blacksmith) | lượt 1 run 47252959156: test xanh, static đỏ ở jscpd (4 đoạn trùng mới); lượt 2 sau khi gộp run 47254501901: `REMOTE-TEST XANH`, `CI-TASK XANH` (static, test 1, test 2 success) |
| Sửa theo reviewer lượt 1: chân bảng thành thẻ; ô ngày hiểu "/"; Xuất khách khóa khi ngày sai; e2e health đúng lớp chip | `DataTable.test.tsx` "dòng tổng (footer) có vai trò thẻ…"; `ui/DateInput.test.ts` `maskDmy` (4 ca); `CustomerList.test.tsx` "ô ngày gõ dở/sai → nút Xuất khóa…"; `e2e/health.spec.ts` (`.ui-chip-off`, `.ui-chip-current`; chưa chạy e2e) | `npx vitest run src/ui src/screens/khach/CustomerList.test.tsx`; tsc; eslint | Tests 331 passed (331) và 29 passed (29); TSC-OK; ESLINT-OK |
| Toàn bộ console sau sửa theo reviewer | — | `cd console && npx vitest run` | Test Files 255 passed (255), Tests 3036 passed (3036) |
| Nhìn thật | check-ui | `npm run check-ui -- --route /don --route /don/:id --route /kho/ton --route /nhan-vien --widths 1512,390 --profiles thuong` | 8 lượt; chỉ còn 2 mục "khung cuộn (soát)"; ảnh: thanh trên đường dẫn + ô tìm, chip nền nhạt, bảng /don thành thẻ ở 390 |

## Test bị xóa hoặc tắt

Hành vi bị bỏ theo mockup đã chốt (ux-0312, Hộp chat bố cục mới C-a, C-d, Báo cáo 4 ô) nên test của hành vi đó bỏ theo:
- Xóa `inbox/ConversationList.test.tsx` "comment chưa đọc được tên bài → 'Bài trên <tên Page>'" (dòng hội thoại mới không hiện tên Page, C-a).
- Bỏ khẳng định "Chưa nhận", "Phụ trách", "Của tôi" (`ConversationList.test.tsx`) và "đã đọc hết" (`InboxPage.test.tsx`): nhãn phụ trách và dòng "đã đọc hết" bỏ khỏi danh sách (C-a, C-d).
- Xóa `shell/Layout.test.tsx` "không có quyền lên đơn → không có nút": nút "Lên đơn" bỏ khỏi thanh trên (H1–H5), không còn nút để kiểm; thay bằng "thanh trên ux-0312" khẳng định không có link Lên đơn.
- Bỏ khẳng định ô "Hủy" (`reports/OrdersSummary.test.tsx`): Báo cáo đơn còn 4 ô (Đơn lên, Doanh số, Thành công, Hoàn), ô Hủy trùng ý với bảng bên dưới.
- Nới e2e `toBeVisible` → `toBeAttached` (chữ chỉ còn cho trình đọc màn hình, `sr-only`, vẫn trong DOM): `e2e/stocktake.phone.spec.ts:271`, `:377` "Đã lưu" (`Stocktake.tsx:300`, trạng thái bình thường không lặp chữ ở mọi dòng); `e2e/staff.spec.ts:209` "Không tự sửa quyền hay khóa chính mình" (đã nói ở dòng mô tả đầu trang). Cùng tệp: câu dài "Quản lý · Kho …: quyền quản trị chỉ hiệu lực…" trên danh sách thay bằng chip ngắn "Có quyền chưa dùng được" (câu đủ ở trang Sửa quyền, spec vẫn kiểm).

## Khác kế hoạch

- Phạm vi mở rộng (chủ shop 03–04/12, OK "OK, commit + đưa lên" 04/12): ngoài nền chung, bản "dịu hơn" B áp cho cả 88 màn (`console/src/screens/**`, 281 tệp) và 10 điểm chủ shop giao tự chốt (Hộp chat bố cục mới, "Đã xóa" thành ô lọc, Báo cáo 4 ô, ô ngày dd/mm/yyyy, menu "Chờ duyệt gửi"…). Thêm vào `ui/`: `DateInput`, `DateTimeInput` (+ `dmyToIso`, `isoToDmy`, `validTime`, `dateTestkit.ts`); `Choice`, `Combobox`, `Field`, `Fields`, `Tabs`, `Display`, `DateFields` đổi nhỏ (kèm test). Lint (`eslint.config.js` + `lint-guard.test.ts`) chặn khoảng cách viết tay trong `style`. 4 spec Playwright (`e2e/health`, `inbox`, `staff`, `stocktake.phone`) và `qa/routes` sửa theo chữ, bố cục mới (không chạy e2e: chỉ đổi UI theo luật CRM, e2e chạy khi gộp mốc).
- Tài liệu quy trình đi cùng: `DESIGN.md`, `docs/quy-trinh-giao-dien.md(.html)`, mục `## Giao diện` trong `docs/tasks/_mau.md`, mockup `docs/mockups/ux-0312/**`, 2 dòng `CLAUDE.md`.
- KHÔNG nằm trong commit này: `scripts/agent/task-check.sh` (cổng mục "Giao diện"), `.claude/agents/design-critic.md`, `.claude/skills/lam-giao-dien/SKILL.md` — hook `guard-bash.sh` chặn phiên agent stage cấu hình quy trình ("chỉ chủ shop đổi"); để nguyên trong worktree, chủ shop tự commit.

## Việc phát hiện thêm

- Từ reviewer Task 663 lượt 2 (không chặn): chân bảng dùng cột khai `phone: "title"` làm tiêu đề (Báo cáo hãng, giảm giá đang hiện "Hãng / tài khoản · Tổng"); gộp `reports/PhoneFilters.tsx` `useIsPhone` với `inventory/m7Parts.tsx` `usePhone` vào `ui/`; sửa chú thích cũ `inventory/stocktake.css` (StatTile đã có `attention`), `app/menu.ts:82`; `e2e/health.spec.ts:120-123,165` dò `group` không có thật; nút lịch của `DateInput` không đưa con trỏ vào ô `aria-hidden`.

- Từng màn còn lỗi riêng (khoảng cách tay, thanh lọc, chip "Nháp" đứng lẻ ở /don, dòng Tồn kho cao, chip đen "Đang gửi hãng" ở chi tiết đơn, ô số tông đỏ…): làm ở các task theo nhóm màn sau task này.

## Reviewer

Kết luận: ĐẠT (lượt 2, 04/12/2026).

- Lượt 1 (CẦN SỬA, 5 phát hiện): e2e health dò `.ui-chip-danger` sai lớp; chân bảng (dòng Tổng) bị ẩn trên điện thoại; ô ngày gõ "1/3/2026" ra sai và Xuất khách vẫn cho xuất khi ô ngày sai; mục "Test bị xóa hoặc tắt" ghi thiếu; mục Ảnh hưởng ghi thiếu chữ ký đổi. Cả 5 đã sửa (xem QĐ-663-3, QĐ-663-5, bảng bằng chứng).
- Lượt 2: ĐẠT, không còn phát hiện ảnh hưởng tính đúng. Ghi chú không chặn (chưa làm, đưa vào Việc phát hiện thêm): ô "Tổng" ở bảng tự khai `phone: "title"` hiện kèm nhãn cột; `useIsPhone` trùng `usePhone`; chú thích cũ ở `stocktake.css`, `app/menu.ts:82`; dò `group` cũ ở `health.spec.ts:120-123,165`; nút lịch có thể đưa con trỏ vào ô `aria-hidden`.
