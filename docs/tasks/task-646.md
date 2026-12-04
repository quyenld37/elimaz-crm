# Task 646 — UI ux-2911 T0-b: bổ sung ui/ theo phát hiện

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m6-bao-cao.md` (đợt UI/UX ux-2911, T0-b: bổ sung `console/src/ui/` theo phát hiện của các task màn 638–645; mockup nhánh `mockup/ux-2911-30-11`). Nhánh gốc `ui-2911`. Điều kiện "M1–M5 đóng" của M6 được miễn (chủ shop 27/11). Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (task không sửa Go).
- Gói phụ thuộc ngược (go list): không áp dụng (không sửa gói Go).
- Operation OpenAPI bị chạm, oasdiff: không có.
- Chỗ dùng trên màn hình (chỉ sửa `console/src/ui/` + trang Bộ component `screens/bo-component`; không sửa màn nào):
  - Gom phát hiện: `docs/tasks/task-638.md` (DataTable.onRowClick, khe `extra` của FilterBar, D5 nhấn lâu chọn nhiều), `task-639.md` (G9 BulkBar dính đáy màn hẹp), `task-640.md` (onRowClick, thanh tỷ lệ nhận/hoàn), `task-644.md`, `task-645.md` (onRowClick). 641 (scrollIntoView: `Form` của 634 đã có), 642, 643 (mục rỗng): không có thiếu sót ui/ mới.
  - `DataTable` (69 tệp màn dùng): thêm prop tùy chọn `onRowClick` và cử chỉ nhấn lâu khi có `selection`; không khai `onRowClick` thì dòng giữ nguyên (không tabIndex, không lớp mới). Nhấn lâu chỉ với chạm/bút (pointerType touch/pen), chuột không đổi.
  - `useLongPress` (mới, `ui/useLongPress.ts`): dùng trong DataTable và cho màn dạng thẻ trên điện thoại (danh sách đơn D5, Đóng gói G9).
  - `FilterBar` (8 tệp): prop tùy chọn `extra` đặt cạnh nút Lọc; không khai thì không đổi.
  - `BulkBar` (2 tệp): ở < 760 px thanh cố định ở đáy (trên tab bar), `phoneMain` nút đầu hiện thẳng, còn lại + Bỏ chọn vào ⋯; ≥ 760 px không đổi.
  - `RateBar` (mới, `ui/Display.tsx`) + `formatPercentBp` (`ui/fieldFormat.ts`).
  - Màn nên dùng (task màn làm sau, ghi ở Việc phát hiện thêm): onRowClick — don/OrderList, khach/CustomerList, ma-giam-gia/CouponList, web-campaigns/CampaignList, reports/*, cod/*; FilterBar.extra — Báo cáo (ô chọn kỳ), danh sách đơn; BulkBar phone — warehouse/pack (G9), don/OrderList (D5, `phoneMain={1}`); useLongPress — thẻ đơn điện thoại (D5), thẻ vận đơn Đóng gói (G9); RateBar — khach/CustomerList cột Nhận/hoàn, khach/CustomerProfile ô Thành công/hoàn, thẻ Khách trong Chi tiết đơn (D8).
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: vitest `src/ui/DataTable.test.tsx`, `src/ui/useLongPress.test.tsx`, `src/ui/Layout.test.tsx` (FilterBar, BulkBar), `src/ui/Display.test.tsx`, `src/ui/fieldFormat.test.ts`, `src/screens/bo-component/*.test.tsx`; `npx tsc --noEmit`; `npx eslint` tệp đổi; ci-task một lần (từ xa). Không Playwright.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` chỉ có Go; console đã đọc `src/ui/index.ts`, `Display.tsx` (`Progress`), `fieldFormat.ts`, `ActionMenu.tsx`, `DataTable.tsx`, `BulkBar.tsx`, `FilterBar.tsx`. Tìm "longpress|pointerdown|onRowClick|percent|Bp": chưa có gì trong ui/; `percentText`/`receiveReturnText` chỉ nằm trong màn khach của nhánh task-640 (chưa gộp).
- Dùng lại / viết mới vì: BulkBar dùng lại `ActionMenu` cho ⋯ trên điện thoại; RateBar dùng lại kiểu thanh `.ui-progress` (cùng cao, bo, nền) nhưng là thành phần riêng vì `Progress` là "đã dùng / hạn mức" một màu có ngưỡng cảnh báo, còn RateBar là hai phần nhận/hoàn với tỷ lệ máy chủ tính sẵn (bp, làm tròn xuống) — khác dữ liệu và lý do đổi. `formatPercentBp` viết mới trong ui/ để màn khách (640) bỏ bản riêng khi chuyển sang RateBar.

## Soát thiết kế

Mục 5.1–5.12 và 6.1–6.13 (database, tiền, quyền máy chủ, hàng đợi, khóa, transaction, gọi ra ngoài): không áp dụng — task chỉ sửa thành phần màn hình, không Go, không API.
Các câu liên quan giao diện:
1. `onRowClick`: không chạy khi bấm vào ô chọn, nút, liên kết, ô nhập, menu ⋯ trong dòng (kiểm `closest` phần tử tương tác trong dòng); không chạy khi bảng đang tải lại (`refreshing` khóa thao tác); không chạy khi người dùng vừa bôi đen chữ; Enter chỉ khi tiêu điểm ở chính dòng (Enter trên nút trong dòng giữ hành vi của nút).
2. Nhấn lâu: chỉ chạm/bút, 500 ms, dịch > 10 px hay nhả sớm thì hủy; sau nhấn lâu không phát sinh `click` mở chi tiết; khi đã có dòng chọn, chạm một dòng là bật/tắt chọn (không mở chi tiết); đang `refreshing` thì không chọn.
3. BulkBar điện thoại: nút khóa vẫn nói lý do (đi vào ⋯ với `disabledReason`); `busy` khóa cả ⋯; thanh cố định không che dòng cuối (khoảng đệm cùng cao).
4. RateBar: tỷ lệ lấy đúng số máy chủ trả (`returnRateBp`, làm tròn xuống theo hợp đồng — điều phối 27/11 "2/3 = 66,66%"), không tự tính lại; 0 đơn xong thì "—", không chia cho 0.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| onRowClick: bấm dòng mở; bấm ô chọn, nút ⋯, liên kết không mở | `DataTable: onRowClick (Task 646)` › "bấm dòng mở chi tiết; không bắt khi bấm ô chọn, nút ⋯, liên kết trong dòng" | `npx vitest run src/ui/DataTable.test.tsx` | `Tests 29 passed (29)` |
| onRowClick: Tab tới dòng, Enter mở; Enter trên nút trong dòng không mở | "bàn phím: dòng nhận Tab, Enter mở; Enter trên nút trong dòng không mở dòng" | như trên | qua |
| Không khai onRowClick thì dòng như cũ; đang tải lại không mở; đang bôi đen chữ không mở | "không khai onRowClick: …", "đang bôi đen chữ trong dòng thì không mở" | như trên | qua |
| D5 nhấn lâu chọn; click sau đó không mở; đang chọn thì chạm là bật/tắt, chuột vẫn mở; chuột/nhả sớm/kéo/đang tải lại không chọn; bảng không chọn nhiều thì không ảnh hưởng | `DataTable: nhấn lâu để chọn nhiều trên điện thoại (D5, Task 646)` (4 ca) | như trên | qua |
| useLongPress: 500 ms, chỉ chạm/bút, hủy khi nhả/kéo >10 px/cancel/rời, chặn click kế tiếp một lần, chặn menu ngữ cảnh, disabled, gỡ thẻ khi đang giữ | `src/ui/useLongPress.test.tsx` (5 ca) | `npx vitest run src/ui/useLongPress.test.tsx` | `Tests 5 passed` |
| FilterBar.extra nằm cùng hàng ô tìm + nút Lọc | `FilterBar` › "khe extra (ô chọn kỳ) nằm cùng hàng với ô tìm và nút Lọc" | `npx vitest run src/ui/Layout.test.tsx` | qua |
| BulkBar điện thoại G9/D5: phoneMain nút thẳng, còn lại + Bỏ chọn vào ⋯ (mục khóa nói lý do), đệm chống che, busy khóa ⋯ | `BulkBar` › "điện thoại (G9, D5): …", "phoneMain mặc định 2; phoneMain={1} …" | như trên | qua |
| RateBar: chữ theo mockup, hai phần theo bp máy chủ, Hay hoàn đỏ, chỉ thanh có tên, 0 đơn "—", chặn 0–100% | `RateBar (Task 646 …)` (3 ca) | `npx vitest run src/ui/Display.test.tsx` | qua |
| formatPercentBp không làm tròn lại (6666 → 66,66%) | `formatPercentBp (Task 646 …)` (8 ca) | `npx vitest run src/ui/fieldFormat.test.ts` | qua |
| Trang Bộ component có mục cho từng phần | `trang Bộ component: phần Task 646` | `npx vitest run src/screens/bo-component/` | qua |
| Toàn bộ ui/ + Bộ component không vỡ | cả thư mục | `npx vitest run src/ui/ src/screens/bo-component/` | `Test Files 25 passed (25)`, `Tests 286 passed (286)` |
| Luật lint màn, bộ kiểm qa | `src/lint-guard.test.ts`, `qa/*.test.ts` | `npx vitest run src/lint-guard.test.ts qa/` | `Tests 32 passed (32)` |
| Kiểu, lint | — | `npx tsc --noEmit`; `npx eslint src/ui/ src/screens/bo-component/` | không lỗi |
| Sau gộp ui-2911: ui/ + Bộ component + lint-guard | cả thư mục | `npx vitest run src/ui/ src/screens/bo-component/ src/lint-guard.test.ts` | `Test Files 26 passed (26)`, `Tests 296 passed (296)` |
| Cổng tĩnh (console-check: prettier, eslint, vitest, tsc; jscpd; test kiến trúc) | ci-task | `CRM_BASE_BRANCH=ui-2911` + ci-task | `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh d851fad1…)`, run 46897858149; test Go: không gói nào |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Test FilterBar/BulkBar thêm vào `src/ui/Layout.test.tsx` (nơi đã có test của hai thành phần), không tạo tệp riêng.
- Gộp `ui-2911` trước review (02/12 tối): fast-forward tới d851fad1 (Task 635, 638, 639), không chạm `ui/` hay Bộ component. Phát hiện ui/ của 638 (onRowClick, FilterBar.extra) và 639 (G9 BulkBar dính đáy) đã phủ ở task này.
- ci-task: một lượt dò nhầm nhánh gốc `main` (HEAD trùng đỉnh ui-2911 sau fast-forward) nên đã hủy, chạy lại với `CRM_BASE_BRANCH=ui-2911`. Lượt của phiên trước đỏ ở prettier 3 tệp, đã sửa.

## Quyết định thay chủ shop

- QĐ-646-1 RateBar hai phần: mockup vẽ thanh lẫn lộn (hàng 1 thanh đậm 82% = phần nhận; hàng "Hay hoàn" thanh đỏ 40% = phần hoàn). Chọn: một thanh hai phần — đậm là nhận, đỏ là hoàn — đọc được cả hai số; nhãn Hay hoàn (`alert`) tô chữ đỏ đậm như mockup. Độ dài lấy từ `returnRateBp` của máy chủ (làm tròn xuống, điều phối 27/11), không tự chia lại. Phương án khác: một màu đổi theo nhãn (dễ hiểu sai phần nào là gì). Đảo ngược: chỉ CSS `.ui-rate-*`.
- QĐ-646-2 Nhấn lâu (D5): 500 ms, chỉ ngón tay/bút, dịch > 10 px thì hủy (đang cuộn); nhấn lâu một dòng là chọn dòng đó; đang có dòng chọn thì chạm dòng là bật/tắt chọn (không mở chi tiết) — cách quen của danh sách trên điện thoại; chuột luôn mở chi tiết. Phương án khác: chỉ nhấn lâu, chạm vẫn mở (phải nhấn lâu từng dòng, chậm). Hook `useLongPress` xuất riêng cho màn dạng thẻ.
- QĐ-646-3 BulkBar điện thoại: thanh cố định cách đáy 64 px (tab bar 56 px + 8 px) + vùng an toàn, có khoảng đệm 72 px; `phoneMain` mặc định 2 (G9: In nhãn, Đã đóng gói), Đơn D5 truyền 1 ("Xác nhận n đơn"); còn lại và Bỏ chọn vào ⋯ mở lên trên. Phương án khác: `position: sticky` (không dính khi thanh đặt trên bảng). Nếu UI-HT (643) đổi chiều cao tab bar thì sửa con số 64 px trong ui.css.
- QĐ-646-4 onRowClick: bỏ qua bấm vào a, button, input, select, textarea, label, summary, role button/menuitem/checkbox, contenteditable trong dòng; Enter chỉ khi tiêu điểm ở chính dòng; không thêm Space (Space cuộn trang).

## Việc phát hiện thêm

Màn nên chuyển sang thành phần mới (việc của task màn, không làm ở đây):
- `DataTable.onRowClick`: don/OrderList (638), khach/CustomerList + Góp ý (640, bỏ liên kết kéo giãn), ma-giam-gia/CouponList và web-campaigns/CampaignList (645, bỏ onClick ở div bọc), reports/*, cod/* (644).
- `FilterBar.extra`: ô chọn kỳ của Báo cáo (644), danh sách đơn (638).
- `BulkBar` điện thoại: warehouse Đóng gói G9 (639, `phoneMain` 2), don/OrderList D5 (638, `phoneMain={1}`).
- `useLongPress`: thẻ đơn trên điện thoại D5 (638), thẻ vận đơn Đóng gói G9 (639) nếu dùng thẻ thay bảng.
- `RateBar` + `formatPercentBp`: khach/CustomerList cột "Nhận / hoàn", khach/CustomerProfile ô "Thành công / hoàn" (`showText={false}`), thẻ Khách trong Chi tiết đơn D8 (638); bỏ `percentText`/`receiveReturnText`/`.k-bar` riêng của màn khách.
- Đã xem `task-641..645.md`: không còn thiếu sót ui/ nào khác (641 scrollIntoView: `Form` của 634 đã cuộn tới ô lỗi).
- 643 (tab bar): nếu đổi chiều cao tab bar, BulkBar dùng con số 64 px trong `ui.css` (nên đưa chiều cao tab bar thành biến CSS chung).

## Reviewer

Kết luận: ĐẠT (reviewer opus, 02/12, một lượt, trên bản đã gộp ui-2911 d851fad1). Không có phát hiện ảnh hưởng tính đúng.

Tệp reviewer đã đọc: `console/src/ui/` DataTable.tsx, DataTable.test.tsx, useLongPress.ts, useLongPress.test.tsx, BulkBar.tsx, FilterBar.tsx, Layout.test.tsx, Display.tsx, Display.test.tsx (phần đổi), fieldFormat.ts, fieldFormat.test.ts (phần đổi), index.ts, ui.css (mọi khối đổi + luật liên quan), ActionMenu.tsx (đối chiếu); `console/src/screens/bo-component/` ComponentGallery.tsx, ComponentGallery.test.tsx, GalleryTables.tsx; tệp task.

Ghi chú không bắt buộc (không sửa trong task này):
1. Ba màn đang có `selection` đổi hành vi trên máy cảm ứng theo QĐ-646-2 (nhấn lâu chọn; đang chọn thì chạm là bật/tắt; `user-select: none` trong dòng): `don/OrderList.tsx`, `warehouse/ShipmentsToPackPage.tsx`, `birthday-gifts/TodoTab.tsx`. Chuột/màn rộng không đổi.
2. Chú thích của `normalizePhone` trong `fieldFormat.ts` bị đẩy lên trên chú thích `formatPercentBp` (chỉ chú thích, sửa khi chạm tệp lần sau).
3. Khoảng đệm 72 px của BulkBar điện thoại nằm ngay sau thanh (thường là đầu bảng): khi bắt đầu chọn, nội dung dịch xuống 72 px; con số 64 px giả định có tab bar (đã ghi ở Việc phát hiện thêm cho 643).
