# Task 704 — Giao diện console bằng shadcn/ui, mockup và code một bản

Yêu cầu: `docs/yeu-cau/2026-12-16-giao-dien-shadcn.md` (chủ shop OK 16/12). Loại việc: lớn, giao diện, một task nhiều
chặng trên nhánh `ui/shadcn-1612`.

## Các ca (chép từ tệp yêu cầu)

| #   | Loại          | Tình huống                                                                           | Kết quả mong muốn                                                                                             |
| --- | ------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| 1   | Thường        | Ô chọn bất kỳ, ví dụ "Tất cả nền tảng / Facebook / Zalo OA" ở Hộp chat               | Danh sách mở ra kiểu shadcn theo màu CRM, không còn menu của hệ điều hành; dùng được phím mũi tên, Enter, Esc |
| 2   | Thường        | Nhóm nút kỳ "Hôm nay · Hôm qua · 7 ngày · Tháng này · Tùy chọn" ở Tổng quan, Báo cáo | Ô đang chọn đúng như mockup 16/12: nền chàm nhạt, chữ chàm đậm, **một** viền ngoài, không viền đôi            |
| 3   | Khó           | Ô ngày sinh trong popup "Thêm khách", popup đang cuộn                                | Lịch nổi lên trên popup, không bị cắt, không làm popup cuộn                                                   |
| 4   | Thường        | 10 màn mockup 16/12 và các màn CTV (ux-ctv)                                          | Ảnh code 1512 và 390 cạnh ảnh mockup, cùng dữ liệu: khớp bố cục, màu, chữ, góc bo, font, logo                 |
| 5   | Khó           | Dữ liệu khó (tên 120 ký tự, 0 / 1 / 200 dòng, số tiền lớn), bề ngang 390, 1280, 1512 | Không tràn, không cuộn ngang, không che (check-ui không tăng lỗi so với trước)                                |
| 6   | Lỗi / bị chặn | Một lần sửa code làm đổi hình một màn đã chốt                                        | Test so ảnh báo đỏ, không gộp được cho tới khi chủ shop duyệt ảnh mới                                         |
| 7   | Lỗi / bị chặn | Viết `<select>` gốc, màu, cỡ chữ, góc bo ngoài theme, hoặc tệp CSS riêng trong màn   | Lint chặn                                                                                                     |
| 8   | Thường        | Mọi chức năng đang chạy                                                              | Vẫn chạy như cũ: test giao diện hiện có xanh, e2e chạy lại một lần cuối mỗi chặng                             |
| 9   | Thường        | Ý tưởng giao diện mới sau task này                                                   | Làm thẳng trong code, dữ liệu giả, tự chụp ảnh gửi chủ shop; ảnh chốt thành ảnh chuẩn                         |

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (chỉ `console/`, tài liệu).
- Gói phụ thuộc ngược (go list): không áp dụng (không chạm Go).
- Operation OpenAPI bị chạm, oasdiff: không có.
- Chỗ dùng trên màn hình: 31 component `console/src/ui` (giữ tên export và props); 343 tệp màn dùng chúng qua `../../ui`.
  Màn đổi trực tiếp ở chặng 2: những màn dùng lớp `ui-*` viết tay (CodAdjustmentDialog, OrderList, SystemTokenForm,
  CampaignEditor, CouponForm, RequestDetail, Balances, ExportCustomersDialog, JobsPage). Test màn đổi cách thao tác ô
  chọn (Radix Select): 29 tệp, qua `src/ui/selectTestkit.ts`.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: `cd console && npx vitest run` (toàn bộ, 275 tệp), `npx tsc --noEmit`, `npx eslint .`, `npm run check-ui`
  (/bo-component và các màn ở chặng 4), `scripts/agent/ci-task.sh`.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (console/src/shared, ui);
  `qa/fakeApi.ts`, `qa/hardData.ts`, `qa/check-ui.ts`, `qa/mockup-shot.ts` dùng lại cho ảnh chuẩn.
- Dùng lại / viết mới vì: giữ nguyên tên, props của mọi component `ui/` (thay ruột). Viết mới: `ui/cn.ts` (hàm `cn` của
  shadcn), `ui/fieldStyles.ts` (lớp chung của ô nhập, danh sách nổi), `ui/selectTestkit.ts` (thao tác ô chọn Radix trong
  test), `qa/shot.ts` (chụp route với API giả, khác check-ui ở chỗ chụp cả trang và bấm trước khi chụp). Xóa
  `ui/useFloating.ts` (thay bằng Radix Popover), `ui/ActionMenu.css`.
- Dò trùng (jscpd, CI 17/12 lượt 49861265419 báo 79 đoạn mới): 76 đoạn nằm trong mã component shadcn chép bằng
  `npx shadcn add` (`console/src/components/ui`, các hàm bọc cùng khuôn) → thêm thư mục này vào `ignore` của
  `.jscpd.json` như mã sinh (giữ gần bản gốc để lấy bản mới của shadcn; không gộp). 3 đoạn thật đã gộp: phần mở Vite + API
  giả + Chromium của `qa/shot.ts` và `qa/mockup-shot.ts` → `qa/qaPage.ts`; hai ca hủy 2 vận đơn của
  `OrderList.test.tsx` → `cancelTwoWith`; hai lần mở menu "Hủy / đổi hãng" của `ShipmentCard.test.tsx` → `menuText`.

## Soát thiết kế

Các mục 5.1–5.12, 6.1–6.13 của `docs/quy-trinh-lam-viec.md` nói về Go, database, transaction, hàng đợi: không áp dụng
(task chỉ đổi giao diện console, không đổi máy chủ, API, dữ liệu). Phần áp dụng: hành vi màn giữ nguyên (ca 8), mọi đổi
hành vi ghi ở "Đổi hành vi cần OK".

## Giao diện

- Loại: M (mockup `docs/mockups/ux-1612/`, `docs/mockups/ux-ctv/`, chủ shop chốt 16/12) cho chặng 4; chặng 0–3 là thay
  ruột component, không đổi bố cục màn.
- Việc chính: nhân viên dùng mọi màn như cũ; ô chọn, lịch, menu thành lớp nổi Radix theo màu CRM.
- Bớt: CSS tay `ui/ui.css` (2.771 dòng) thay bằng lớp Tailwind trong component; class chết đã xóa (48 lớp).
- Ảnh trước/sau: chặng 4.
- check-ui: chặng 4 (đo trước khi sửa từng màn).
- impeccable: chặng 4.

## Tiến độ (cho phiên sau)

Cập nhật 17/12. Đợt 1 đã commit 18e6eee3 (chưa push); đợt 1b (đưa mã shadcn về bản gốc) commit kế tiếp.

- Chặng 0 xong: xóa `screens/don/CountLabel.tsx`, `shared/ActCell.tsx`, 48 lớp CSS chết.
- Chặng 1 xong và làm lại theo shadcn (chủ shop OK 16/12): `npx shadcn init -t vite -b radix -p nova` (components.json,
  style radix-nova, css `src/theme.css`), alias `@` → `src` (tsconfig, vite). `src/theme.css` nạp `tailwindcss`
  (có preflight), `tw-animate-css`, `shadcn/tailwind.css`; tên màu chuẩn shadcn nối vào màu CRM ở `@theme inline`
  (primary = chàm, accent = nền rê chuột xám, muted-foreground = chữ phụ…); cỡ chữ sm = 14, thêm `small` = 13, `md` = 16;
  góc bo chỉ 4/8/12/16; font Mulish (heading) + font hệ thống (sans), đã bỏ font Geist mà shadcn tự thêm.
- **Mã gốc shadcn không sửa** (luật CLAUDE.md 16/12, đợt 1b 17/12): `src/components/ui` đúng byte như
  `npx shadcn@4.24.1 add <tên> --overwrite` ghi ra (kiểm: chạy lại lệnh, `diff` không khác); prettier bỏ qua thư mục
  này. Mã gốc nhập `cn` từ gói `cn` (nhóm shadcn, thay clsx + tailwind-merge); vite và tsconfig trỏ `cn` về
  `src/ui/cn.ts` (`createCn` của `cn/config`, báo thang chữ/góc bo/bóng riêng). Phần khác bản gốc theo DESIGN.md nằm ở
  lớp bọc `src/ui`: Button (cao 40/32, nút xóa đỏ đặc, nút viền đỏ là outline + màu đỏ, nút chữ chàm đậm), Select qua
  `SEL_TRIGGER/SEL_CONTENT/SEL_ITEM` của `fieldStyles.ts` (ô 40, danh sách ≤ 260px, mục 32), Switch (36×20, tắt xám
  đậm), Checkbox (chọn một phần: nền chàm, gạch ngang vẽ bằng `before:`), Badge (tông chip, chấm đầu), Progress (đưa
  giá trị về phần trăm, màu thanh qua `*:data-[slot=progress-indicator]`). Riêng nền mờ Dialog/Sheet (mã gốc không nhận
  lớp) chỉnh ở `theme.css` theo `data-slot`. Lớp nổi để z-50 như bản gốc (các lớp của màn đều dưới 50). Sonner gốc dùng
  `next-themes` (giữ gói); lớp bọc toast sau này truyền `theme="light"`.
- `npx shadcn add` đã lấy 39 component vào `src/components/ui` (select, popover, dialog, alert-dialog, sheet, drawer,
  dropdown-menu, calendar, table, tabs, checkbox, radio-group, switch, toggle-group, toggle, button-group, input,
  input-group, textarea, field, label, badge, card, item, avatar, aspect-ratio, progress, alert, sonner, empty, skeleton,
  spinner, pagination, breadcrumb, tooltip, command, separator, scroll-area). eslint nới vài luật kiểu viết cho
  `src/components/ui/**`.
- `src/ui` đã dựng trên shadcn: Button/Spinner, ActionMenu (DropdownMenu), Select, Segmented (ToggleGroup), Checkbox/
  RadioGroup/Switch, Tabs, StatusChip/Count/RemovableChip (Badge), StatTile (Card), Avatar, Progress, Notice/Banner
  (Alert), PageState (Empty, Skeleton), Pager (Pagination), PageHeader (Breadcrumb), Dialog/Drawer (Dialog, Sheet),
  Field và các ô nhập (InputGroup).
- Đợt 2 (17/12, chủ shop: bỏ chặng 3–5, làm trọn 2 màn trước để xem: Danh sách đơn, popup Thêm khách): Combobox/
  MultiSelect = Combobox của shadcn (Base UI; lọc không dấu ở lớp bọc, tô sẵn mục đầu, nút × của thẻ có tên đọc được);
  DateInput/Calendar = Popover + Calendar của shadcn (react-day-picker, tuần từ T2, nút Xóa/Hôm nay bằng Button);
  DataTable = Table của shadcn (tắt khung cuộn riêng của Table để tiêu đề còn dính đầu).
- Thông báo nhanh = Sonner của shadcn (giữ luật 5 giây / Hoàn tác 10 giây / lỗi không tự tắt / tối đa 3; nội dung
  thông báo vẽ bằng Button shadcn, role status/alert như cũ).
- Menu trái = Sidebar của shadcn (chủ shop chọn 17/12): cột 240px từ 768px, tấm trượt (Sheet) dưới 768px; mục có màn con
  = Collapsible; số đếm giữ nguyên. Không dùng SidebarInset (là <main>, thanh trên phải ở ngoài <main>). CSS cũ của menu
  trong styles.css đã xóa; thanh trên, thanh 4 mục dưới đáy đổi mốc 999px → 767px cho khớp Sidebar.
- Đợt 4 (17/12): hết `<select>` gốc trong màn (40 chỗ, 22 tệp) → `ui/Select` (Select shadcn; trên 7 lựa chọn là
  Combobox). `ui/Select` thêm: `searchable={false}`; mục giá trị "" là lựa chọn thật (vd "Mọi Page"); ô có tìm có dòng
  chữ gợi ý để bỏ lọc. `WarehouseSelect` (ô gốc) bỏ, Phiếu kho dùng `WarehouseField`. FileDrop: nút trên ảnh = Button,
  thanh tải = Progress. Hàm test `selectTestkit` hiểu Combobox (Base UI).
- Đợt 5 (17/12): `ui/Input`, `ui/Textarea` (Input, Textarea của shadcn, nhận đủ thuộc tính ô gốc) thay 115 ô
  `<input>`/`<textarea>` trong màn; luật `.input`/`.select-wrap` gốc trong styles.css bỏ (lớp `input` giữ làm mốc cho luật
  theo ngữ cảnh). 21 ô tích → `ui/Checkbox` (nhãn, mô tả nhận JSX), 4 công tắc → `ui/Switch` (thêm `ariaLabel`), 7 nhóm
  ô chọn một → `ui/RadioGroup` (thêm `hideLegend`, `autoFocusFirst`, nhãn JSX). Đường dẫn đầu trang: bỏ dấu "/" CSS cũ
  chèn thêm, điện thoại hiện đúng "‹ mục cha". Còn: 4 ô chọn một dạng thẻ (chọn Page Facebook, dòng báo phí, màu nền
  banner, hồ sơ giữ lại khi gộp) và 89 nút tự viết.
- Đợt 6 (17/12): hết `<button>` tự viết trong màn (89 nút): `ShadButton` (Button gốc shadcn xuất qua `src/ui`, chỉnh qua
  props variant/size/className, chủ shop 17/12): 37 nút biểu tượng `variant="outline" size="icon"`, 4 nút liên kết
  `variant="link"`, 41 nút có kiểu riêng `variant="ghost"` + lớp đặt lại cỡ (inline-block, giữ lớp cũ làm mốc); 5 nút
  bật/tắt → `ShadToggle` (Toggle shadcn), 2 nhóm chọn một → `Segmented`. Bỏ luật `.ibtn`, `.toggle` gốc. Ô chọn một dạng
  thẻ (dòng báo phí, chọn Page, màu nền banner, hồ sơ đại diện, vai trò) → `ShadRadioGroup`/`ShadRadioGroupItem`; chọn hãng
  → `ui/RadioGroup`. Còn tự viết: 5 ô chọn tệp `<input type="file">` ẩn sau nút (shadcn không có ô chọn tệp).
- Đợt 7 (chủ shop báo nút "Lên đơn" chữ đen nền chàm, nút "? Hướng dẫn" xấu): lỗi do tích hợp, không do shadcn. Luật thẻ
  `a { color }`, `h1–h3`, `body`, `p` trong `styles.css` nằm ngoài `@layer` nên thắng lớp Tailwind của component shadcn
  (nút có `to` là thẻ `<a>`); đưa vào `@layer base`. Nút Hướng dẫn dùng biểu tượng `CircleHelp` của lucide. Mọi biểu tượng
  gõ bằng ký tự (☰ ‹ › ✕ × ⋯ ▾ ✓ ⌕ ▲▼ ⧉ ↗ + −) trên nút, ô, bảng đổi sang icon lucide (bộ icon của shadcn); nút xóa chữ
  tìm, nút đóng hộp thoại, nút quay lại hội thoại đổi từ thẻ tự viết sang Button shadcn. Giữ: ký tự trong câu chữ
  ("Cài đặt › Vai trò"), dấu ▲▼ trong số liệu báo cáo, chữ i/✓/! trong huy hiệu của Notice (mockup). Test đổi tên nút
  theo (bỏ ký tự khỏi tên đọc được).
- Đợt 8 (chủ shop 17/12: "rà soát và thay thế hết bằng component shadcn"): khung `.card` (112 chỗ) → `ui/Card` (Card
  shadcn); mọi `<label>` trong màn (80) → `ui/Label` (Label shadcn); ô chữ cái đầu → `AvatarMark` (Avatar shadcn); chip,
  tag → `Chip`, `Tag` (Badge shadcn); khung trống tự viết → `EmptyState`/`EmptyNote` (Empty shadcn), cả trang 404 và
  "Không có quyền"; thanh tiến độ, thanh so sánh → `Bar` (Progress shadcn); `<details>` → Collapsible shadcn; tab tự
  viết → `ui/Tabs` (Tabs shadcn, thêm cỡ sm); nhóm nút chọn của Cài đặt kênh → `Segmented`; phím tắt → Kbd shadcn (mới
  cài `npx shadcn add kbd`); icon menu tự vẽ → lucide; ui `Button` dựng thẳng trên `Button` shadcn (asChild cho liên
  kết); nút còn tự viết trong ui (xóa chip, khoảng ngày nhanh, sắp xếp cột, ô số tổng quan, nút của Notice/Banner) →
  Button shadcn; ô ngày dùng Input shadcn. Thanh "Đang gửi" của vận đơn đổi từ đoạn 40% đứng yên sang đoạn chạy qua
  lại (đang chạy chưa biết phần trăm).
  Cùng đợt: 8 danh sách gợi ý (tìm khách, sản phẩm, xã/phường, nhà cung cấp, nhãn, mẫu trả lời, tài khoản kênh, mã
  hàng phiếu kho) → `SuggestList`/`SuggestOption` (ItemGroup/Item shadcn), bàn phím giữ nguyên. Còn tự viết: 5 ô chọn
  tệp (shadcn không có); thanh tỷ lệ theo kênh nhiều đoạn (biểu đồ, không phải thanh tiến độ).
- Việc kế tiếp (chủ shop 17/12, phiên mới, chưa làm): chuyển 44 tệp CSS (~12.400 dòng) sang lớp Tailwind; lớp cũ còn giữ
  làm mốc (`input`, `ibtn`, `toggle`, `lnk`, lớp riêng của nút) sẽ bỏ khi chuyển.
- Còn chưa chuyển: WorkPanel, Guide, BulkBar, FilterBar, SaveBar, Steps, FileDrop; lý do nút khóa giữ chữ cạnh nút (luật
  CRM; đổi sang Tooltip là đổi hành vi, cần chủ shop OK). Sau đó thay các màn theo lô (chủ shop 17/12: 100% component mới).
- Test: 3215/3215 xanh (17/12). Môi
  trường test (`src/test-setup.ts`): polyfill jsdom cho Radix; `fireEvent.click` phát đủ pointerdown → mousedown →
  pointerup → mouseup → click như trình duyệt (bỏ qua khi test tự phát chạm trước). Hàm test chung
  `src/ui/selectTestkit.ts`: changeValue, findOption, optionsOf, optionNames, optionValues, selectedValue, pickOption,
  isChecked, isMixed.
- Sửa lỗi thật tìm thấy khi đổi: khung lọc Hộp chat tự đóng khi bấm mục của ô chọn nổi (useCloseOnOutside nay coi lớp
  nổi Radix là trong khung); lớp `.block` của article.css trùng tiện ích `block` của Tailwind (đổi `.art-block`).
- Lệnh kiểm: `cd console && npx vitest run && npx tsc --noEmit && npx eslint .`; ảnh: `node qa/shot.ts --route
/bo-component --widths 1512,390 --out <thư mục>`.
- Sau đợt 2: chụp soát mắt, ci-task, commit, rồi chặng 3.

## Đổi hành vi cần OK

1. Ô chọn (mọi màn qua `ui/Select`): danh sách nổi của CRM thay menu hệ điều hành (ca 1, chủ shop đã yêu cầu).
2. Chip trạng thái, ô số, tab theo mockup ux-1612 (nền nhạt theo tông, số đếm của tab là viên xám) thay kiểu cũ có viền.
3. Menu "⋯" (DropdownMenu của Radix): mở bằng chuột thì focus vào khung menu, ↓ mới tới mục đầu (trước: focus mục đầu
   ngay); menu nổi ra ngoài khung.
4. Công tắc bật màu chàm (mockup ux-ctv), trước là màu mực.
5. Bấm nền hộp thoại: Radix bản này đóng hộp khi cú bấm xong (pointerdown rồi click), trước đóng ngay lúc nhấn xuống.
6. Lịch chọn ngày (Calendar shadcn): bấm lại ngày đang chọn vẫn là chọn ngày đó (không bỏ chọn); tên thứ T2…CN, tiêu
   đề "Tháng 12, 2026" như lịch cũ.
7. Menu trái (Sidebar shadcn, chủ shop OK 17/12 "Dùng Sidebar shadcn"): cột menu hiện từ 768px (trước 1000px); dưới
   768px là menu trượt và thanh 4 mục dưới đáy như cũ. Màn 768–999px có nội dung hẹp hơn khoảng 240px.
8. Kho › Đóng gói (chủ shop OK 17/12 "Sửa đi"): chọn bằng chạm (giữ lâu, rồi chạm thêm) chỉ chọn, không mở khung đơn;
   trước đó chọn đúng một đơn là khung mở phủ kín điện thoại, không chọn thêm được để in nhãn hàng loạt. Chuột như cũ:
   tích một ô thì mở đơn đó ở khung (Task 690).

## Bằng chứng

| Tiêu chí                                                             | Test                                                                                                                               | Lệnh                                                                                                                 | Kết quả                                                                                                                |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Chặng 0: xóa không vỡ                                                | toàn bộ vitest                                                                                                                     | `npx vitest run`                                                                                                     | 274 tệp, 3213 test xanh (16/12)                                                                                        |
| Ca 1: ô chọn là danh sách CRM, không menu hệ điều hành; ↑↓ Enter Esc | `src/ui/Fields.test.tsx` "ca 1 (Task 704)…", "ô chọn có nhãn…", "chọn lại mục 'chưa chọn'…"; `src/screens/inbox/platform.test.tsx` | `npx vitest run src/ui/Fields.test.tsx src/screens/inbox/platform.test.tsx`                                          | xanh (17/12)                                                                                                           |
| Ca 2: nhóm nút kỳ một viền, đoạn chọn nền chàm nhạt                  | `src/ui/Choice.test.tsx` "Segmented…"; ảnh `/bo-component` 1512 (ToggleGroup shadcn)                                               | `npx vitest run src/ui/Choice.test.tsx`; `node qa/shot.ts --route /bo-component`                                     | xanh; ảnh soát mắt: một viền ngoài, không viền trong                                                                   |
| Ca 8: chức năng như cũ                                               | toàn bộ test console                                                                                                               | `npx vitest run`                                                                                                     | 274 tệp, 3215/3215 xanh (17/12, sau khi dựng lại trên shadcn)                                                          |
| tsc, eslint, prettier                                                | —                                                                                                                                  | `npx tsc --noEmit`, `npx eslint .`, `npx prettier --check .`                                                         | xanh (17/12)                                                                                                           |
| Cổng task (lint, mã sinh, dò trùng, test)                            | ci-task                                                                                                                            | chạy từ xa trên GitHub                                                                                               | XANH, run 49866995763 (17/12)                                                                                          |
| Test trình duyệt (Playwright, API giả) không hỏng thêm so với main  | toàn bộ `console/e2e` (Chromium + WebKit)                                                                                          | `CRM_E2E_PORT=5149 npx playwright test`; cùng lệnh trên bản main 180dd524 (Chromium)                                 | 251 qua / 31 hỏng; cả 31 hỏng giống hệt trên main 180dd524 (40 hỏng), không ca mới (17/12)                               |
| Đổi hành vi 8: chạm chọn nhiều ở Đóng gói không mở khung; chuột vẫn mở | `ShipmentsToPackPage.test.tsx` "giữ lâu đơn đầu chỉ chọn…"; e2e `warehouse.spec.ts` "Đóng gói: chọn 5 dòng…" 390, 360 | `npx vitest run src/screens/warehouse/`; ci-task kèm e2e trên GitHub | 40/40 qua; e2e xem dòng ci-task |
| E2E sửa theo màn đã đổi có chủ đích (Tồn kho, Lên đơn, Phiếu kho, Mẫu, Ảnh, Bài viết, Đóng gói, Kiểm kho) | `console/e2e` 282 ca | ci-task với CRM_CI_E2E=1 (GitHub) | run 50076086864: 279/282, 3 ca Đóng gói (đã sửa ở đợt này) |
| Đợt 1b: mã shadcn đúng bản gốc                                       | chạy lại CLI, so thư mục                                                                                                           | `ls src/components/ui \| sed 's/\.tsx$//' \| xargs npx shadcn@4.24.1 add --overwrite -y` rồi `diff -r` với bản trước | không khác byte nào (17/12)                                                                                            |
| Đợt 1b: giao diện không đổi                                          | ảnh `/bo-component` 1512, 390, hộp "Hộp có form" mở                                                                                | `node qa/shot.ts --route /bo-component --widths 1512,390`                                                            | soát mắt: giống bản 18e6eee3, trừ ô "chọn một phần" (nay gạch ngang, nền chàm) và nút phân trang về 32px như ui.css cũ |

## Test bị xóa hoặc tắt

- `console/src/ui/useFloating.test.ts`: tệp test bị xóa cùng `useFloating.ts` (thay bằng Radix Popover, không còn nơi dùng).
- `console/src/ui/Calendar.test.tsx` ca "lưới 6 tuần bắt đầu thứ Hai; cộng ngày qua tháng": bỏ cùng hàm `monthGrid`, `addDays` của lịch tự viết (lưới ngày nay do Calendar của shadcn/react-day-picker vẽ); thay bằng ca "tuần bắt đầu thứ Hai, tiêu đề tháng tiếng Việt" kiểm trên lịch thật.
- `console/src/screens/inbox/ChannelBanners.test.tsx`: tệp test bị xóa cùng `ChannelBanners.tsx` (chủ shop 17/12: bỏ băng
  đỏ, kết nối lại ngay trong ô chọn nền tảng). Ca mất kết nối, có/không quyền channel.manage, chỉ xem không báo nay ở
  `InboxPage.test.tsx` ("Page mất kết nối (HV08…)") trên ô chọn nền tảng.
- `console/src/screens/inbox/side-panel/AssigneeControl.test.tsx`: tệp test bị xóa cùng `AssigneeControl.tsx` (chủ shop
  17/12: bỏ nút Nhận, người phụ trách là viên ở đầu khung chat). Đủ các ca cũ (chưa ai nhận, của tôi ghi bạn, quyền
  theo Page, giao gửi userId + expectedVersion, tìm nhân viên, bỏ nhận gửi null) chuyển sang
  `conversation/AssigneePill.test.tsx`.

## Khác kế hoạch

- 16/12 (chủ shop): chặng 2 làm sai yêu cầu: agent chỉ cài Tailwind + Radix rồi tự viết kiểu, **không dùng component
  shadcn**. Chủ shop chốt: dùng component có sẵn của shadcn/ui (`npx shadcn add …`) cho mọi chỗ shadcn có; chỉ tự viết
  phần shadcn không có, và tự viết thì lắp từ component shadcn. Không dùng Native Select (ca 1). Bảng đổi ở mục "Kế hoạch
  shadcn" dưới; chờ chủ shop OK rồi mới làm (phiên mới).

## Kế hoạch shadcn (chủ shop OK 16/12)

| Component CRM (`src/ui`)                              | Component shadcn                                                                                              |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Button, IconButton, Spinner                           | Button, Spinner                                                                                               |
| ActionMenu, RowActions                                | Dropdown Menu, Button Group                                                                                   |
| StatusChip, Count, RemovableChip                      | Badge                                                                                                         |
| StatTile, StatTiles, InfoList                         | Card, Item                                                                                                    |
| Avatar, ProductThumb                                  | Avatar, Aspect Ratio                                                                                          |
| Progress, RateBar                                     | Progress                                                                                                      |
| Notice, Banner                                        | Alert                                                                                                         |
| toast                                                 | Sonner (Toast)                                                                                                |
| PageState (rỗng, lỗi, khung xương)                    | Empty, Skeleton                                                                                               |
| Dialog, FormDialog, dialogHost                        | Dialog, Alert Dialog; điện thoại: Drawer                                                                      |
| Drawer, WorkPanel, Guide                              | Sheet                                                                                                         |
| Field, TextField, MoneyField, PhoneField, SearchField | Field, Label, Input, Input Group, Textarea                                                                    |
| Select                                                | Select                                                                                                        |
| Combobox, MultiSelect                                 | Combobox (Popover + Command)                                                                                  |
| Checkbox, RadioGroup, Switch                          | Checkbox, Radio Group, Switch                                                                                 |
| Segmented                                             | Toggle Group                                                                                                  |
| DateInput, DateField, DateRange, Calendar             | Date Picker, Calendar                                                                                         |
| DataTable                                             | Data Table (Table)                                                                                            |
| Pager                                                 | Pagination                                                                                                    |
| Tabs                                                  | Tabs                                                                                                          |
| PageHeader (đường dẫn)                                | Breadcrumb                                                                                                    |
| shell/Layout menu trái                                | Sidebar                                                                                                       |
| Tooltip lý do nút khóa                                | Tooltip                                                                                                       |
| Tự viết (shadcn không có), lắp từ component shadcn    | FilterBar, SaveBar, BulkBar, BulkResult, Steps, FileDrop/ImageUpload (xem Attachment của shadcn trước), Stack |

Cần thêm thư viện đi kèm shadcn (ghi `docs/phu-thuoc.md` khi cài): lucide-react, react-day-picker, sonner, cmdk,
vaul (Drawer), tw-animate-css; Tailwind và Radix giữ (shadcn dựng trên hai thứ này).

## Việc phát hiện thêm

- 17/12, khi gộp: test trình duyệt (`console/e2e`) của **main 180dd524 đã hỏng 40 ca** trước Task 704 (màn Sản phẩm, Tồn
  kho, Lên đơn, Đóng gói, Kiểm kho; nhiều ca từ màn chi tiết sản phẩm f17c7fbb). Task 704 sửa 31 ca hỏng do giao diện
  shadcn (menu Sidebar, ô chọn Radix, Checkbox/Switch, menu portal, ConfirmPopover, băng mất kết nối bỏ theo chủ shop)
  và 9 ca cũ nhờ khai API danh sách kho; còn 31 ca cũ chờ task riêng. Đã sửa luôn một lỗi thật: đầu hội thoại ở 360 px
  bóp mất dòng "… đang xem" (dòng phụ xuống hàng 3).
- Test Go `TestWorkerRoleRunsSchedules` (tests/e2e) hết giờ một lần ở run 50015474531; Task 704 không đổi mã Go.

- Tệp bỏ reviewer cho Task 704 đã có (phiên điều phối ghi 16/12 theo lời chủ shop "Bỏ reviewer"): commit được khi
  tệp mã đã stage đúng bản ci-task đã test xanh.
- 40 `<select>` gốc trong 22 tệp màn: chuyển sang `ui/Select` khi bật lint ca 7 (chặng 3).

## Reviewer

Kết luận: Bỏ qua: chủ shop 16/12 (phiên điều phối ghi dấu bỏ reviewer cho Task 704); ci-task xanh, run 49866995763

### Đợt 10 (17/12): chữ rê chuột, nút bị gỡ kiểu

- Thuộc tính `title` (81 chỗ trong màn, cộng Button/IconButton/ActionMenu/Chip/Count) → `ui/Tip` dựng trên Tooltip shadcn.
  Tip luôn giữ cùng cây phần tử (không chữ thì không mở) để React không dựng lại nút khi lý do khóa lúc có lúc không.
  Đổi hành vi: chữ hiện sau 300 ms rê chuột hoặc khi focus bàn phím, kiểu Tooltip thay khung vàng của trình duyệt;
  nút đang khóa không nhận rê chuột nên lý do khóa vẫn đọc ở dòng chữ dưới nút như trước.
  Test: `ui/tipTestkit` (`tipOf`, `findTip`, `waitTip`) thay `getByTitle`/`getAttribute("title")` ở 22 tệp test.
- 34 nút ShadButton mang lớp gỡ hết kiểu → biến thể shadcn đúng việc: nút chữ `link`, nút × `ghost` cỡ `icon-xs` có
  XIcon, ô tìm đầu trang `outline`, vùng bấm (ảnh, dòng chọn) `ghost` chỉ thêm `h-auto p-0`; ô lọc bật/tắt (màn Đơn,
  "Khách chưa trả lời", nhãn hội thoại) → `ui/ToggleChip` dựng trên Toggle shadcn. Ký tự × còn lại trong 13 tệp → XIcon.
- Chưa làm (cần chủ shop chọn): component trong `src/ui` còn tên lớp cũ (`card`, `chip-*`, `tag`, `ui-dt-*`, `ui-btn`…)
  làm móc cho khoảng 450 luật CSS của các màn; gỡ móc là viết lại các luật đó, tức phiên chuyển CSS sang Tailwind.

### Đợt 11 (17/12): hỏi xóa bằng Popover (chủ shop yêu cầu 17/12)

- `ui/ConfirmPopover` (Popover shadcn): `confirmDelete()` không phải gõ chữ, và hộp xóa nhãn, mẫu trả lời, bộ phối,
  hiện thành Popover cạnh nút vừa bấm (bấm ở menu ⋯ thì cạnh nút ⋯). Focus ở "Không xóa"; Esc, bấm ra ngoài = không xóa.
  Vẫn là hộp thoại: xóa lớn phải gõ chữ (HV22), xóa cần lý do (chiến dịch), và khi không tìm được nút đã bấm.
  Đổi hành vi: vị trí câu hỏi (giữa màn → cạnh nút). Vai `alertdialog` và tên giữ nguyên.

### Đợt 12 (17/12): Hộp chat theo mockup mới (Artifact "Hộp chat mới · mockup ux-1612", chủ shop OK 17/12)

- Biểu tượng nền tảng là biểu tượng gốc (gói `simple-icons` 16.41.0, CC0, đường vẽ và màu thương hiệu chính thức:
  Facebook #0866FF, TikTok #000000, Zalo #0068FF, Instagram #FF0069, Shopee #EE4D2D), chủ shop 17/12 "không tự bịa".
  "Tất cả nền tảng" và "Khác" không có thương hiệu: icon lucide. Ghi `docs/phu-thuoc.md`.
- Ô chọn nền tảng: Select shadcn; nút có icon, tên đậm, "· n chưa đọc"; mục có icon, tên, chip "Mặc định", số chưa
  đọc bên phải; gạch ngăn sau "Tất cả nền tảng".
- Hàng lọc: ô tìm "Tìm tên, SĐT, nội dung" + nút phễu (Popover shadcn: Tài khoản kênh, Trạng thái, Người phụ trách,
  Nhãn, Bỏ lọc; số trên nút = số lọc đang bật). Bỏ menu tự viết `PageColumn`. Chip lọc nhanh: Mọi tin, Chưa đọc n,
  Của tôi, Tin nhắn, Bình luận, Chưa nhận (Tin nhắn / Bình luận thay ô "Loại").
- Dòng hội thoại: ảnh chữ 48px (2 chữ đầu, "Lan Phương" → "LP"), icon nền tảng góc dưới phải, nhãn có chấm màu (tối
  đa 3, "+n"), dòng đang mở vạch chàm trái + nền chàm nhạt. Viết bằng Tailwind, xóa 39 luật CSS cũ.
- Đầu khung chat: ảnh 40px có icon nền tảng; dòng phụ "<Nền tảng> · [Bình luận ·] <Page> · <người phụ trách>".
  Thanh nhãn nhanh: chip chấm màu. Ô soạn: "Trả lời từ <Page>", ô gõ nhiều dòng, hàng dưới Ảnh · Tin mẫu · Gửi (icon).
  Tab Thông tin / Tạo đơn chia đều bề ngang (`Tabs fill`).
- Đổi hành vi: (1) tài khoản kênh vào nút phễu; (2) ảnh đại diện 2 chữ ở mọi chỗ của Hộp chat; (3) dòng phụ ghi tên
  nền tảng thay "Messenger"/"Comment".
- Chủ shop 17/12 (trả lời báo cáo đợt 12): bỏ nút "Nhận"; khung Thông tin theo mockup; kết nối lại ngay trong ô chọn.
  - Đầu khung chat: viên người phụ trách `conversation/AssigneePill` (Popover + Command shadcn: Tôi nhận, Giao cho
    nhân viên của Page tìm bỏ dấu, Bỏ nhận; quyền như cũ: reply để nhận, assign để giao/bỏ). Bỏ nút "Nhận xử lý" và
    mục Người phụ trách ở khung phải (`AssigneeControl` xóa, các ca test chuyển sang `AssigneePill.test.tsx`).
  - Khung Thông tin: đầu thẻ ảnh 48px, tên, "Khách tiềm năng mới · <nền tảng>"; mục "Liên hệ" (SĐT, Địa chỉ mặc định
    từ hồ sơ, Mã khách, Người phụ trách; thiếu thì "Chưa có · Thêm" mở hồ sơ) và "Mua hàng" (4 dòng số cũ), hàng
    nhãn/giá trị hai cột; rồi Nhãn, Nhắc việc, Đơn gần đây.
  - Ô chọn nền tảng thành DropdownMenu shadcn (chọn một): nút ghi "Mất kết nối" khi nền tảng đang xem có tài khoản lỗi;
    cuối menu mục "Mất kết nối" từng tài khoản, bấm là đăng nhập Facebook/Zalo lại (cùng hàm của màn Kênh); không có
    channel.manage thì ghi "Nhờ quản trị kết nối lại.", khóa. Băng đỏ `ChannelBanners` bỏ (test của băng thay bằng ca
    trong InboxPage.test). `selectTestkit` đọc được menu chọn một (`menuitemradio`).
- Chủ shop 17/12 (lần 2): bỏ tab "Ghi chú nội bộ" ở ô soạn (màn gọn, ít chữ); ghi chú cũ vẫn hiện trong dòng tin, máy
  chủ giữ nguyên. Hội thoại comment chưa chọn comment: một câu chỉ cách trả lời dưới từng comment. Ô soạn bị khóa: câu lý
  do một dòng chữ nhỏ có ổ khóa (bỏ khung xám), ẩn "Trả lời từ …". Test CH07 đổi thành "không còn chỗ viết ghi chú".
- Sửa lỗi của đợt này: công cụ xóa CSS cũ để lại 5 khối hỏng (chú thích bị cắt thành bộ chọn) ở `inbox.css`,
  `conversation.css`; đã xóa các khối đó, CI trước đó dừng, chạy lại.
- Chưa làm, cần task riêng: gửi tệp và video. Máy chủ chỉ nhận chữ hoặc một ảnh `chat_outgoing`
  (`SendMessageRequest`); cần thêm mục đích tệp, sửa adapter Pancake/Facebook/Zalo, OpenAPI, gọi API thật trước.
- Ghi chú khách trong khung Thông tin (mockup có ô "Ghi chú"): chưa thêm, máy chủ chưa có ghi chú theo khách; ghi chú
  nội bộ vẫn là tab ở ô soạn (hiện trong dòng tin).
