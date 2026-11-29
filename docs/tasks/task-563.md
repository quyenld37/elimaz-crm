# Task 563 — M1 Kênh kết nối + Hộp chat sang ui/

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (task chỉ chạm `console/`). Ký hiệu TS xuất ra: `useStartFacebookOAuth`, `TEXT_BAD_AUTHORIZE_URL`, `HEALTH_WAIT_MS` (ChannelsPage.tsx), `TEXT_NO_CODE` (FacebookCallback.tsx), `ConfirmDialog`/`DeleteDialog` (settingsKit.tsx) — giữ tên và chữ ký, chỉ đổi phần vẽ.
- Gói phụ thuộc ngược (go list): không áp dụng (không đổi Go).
- Operation OpenAPI bị chạm, oasdiff: không đổi hợp đồng. Dùng trường có sẵn của Task 561: `FacebookPageOption.pictureUrl/category/connectedElsewhere`, `ChannelAccount.pictureUrl`.
- Chỗ dùng trên màn hình: `/settings/channels` (ChannelsPage), `/settings/channels/facebook/callback` (FacebookCallback, SystemTokenForm), cài đặt Page/nhãn/mẫu/bài (kenh/*), Hộp chat `/inbox` (inbox/*: danh sách, bộ lọc, khung hội thoại, khung bên phải). `ConfirmDialog` của settingsKit dùng bởi PageSettings, Tags, Templates.
- Câu sqlc, bảng, pha migration: không áp dụng.
- Test sẽ chạy: vitest các tệp `src/screens/kenh/**`, `src/screens/inbox/**`, `src/ui/**` (không đổi), `src/lint-guard.test.ts`; `tsc --noEmit`; eslint các tệp sửa. Không Playwright (chủ shop 28/11): so ảnh 1512/390 với mockup làm ở lượt Playwright cuối.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (Go, không liên quan); `console/src/ui/index.ts`: Button, Dialog, FormDialog, Drawer, Notice, ActionMenu, Avatar, StatusChip, EmptyState/PageState, SearchField, Segmented, TextField, Select, Combobox/MultiSelect, FilterBar, Switch.
- Dùng lại / viết mới vì: dùng lại toàn bộ thành phần `ui/`; không thêm thành phần mới vào `ui/` (chỉ thêm hai prop nhỏ, QĐ-563-5). Chỉ viết mới các khối riêng của màn (thẻ Page trong hộp chọn, dòng Page gọn) vì chỉ Kênh kết nối dùng.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

5.x/6.x (database, tiền, quyền, hàng đợi, khóa, đồng thời): không áp dụng: task chỉ đổi giao diện console, không đổi API, quyền, khóa chống trùng hay ghi dữ liệu mới. Giữ nguyên: mọi thao tác ghi đi qua `useWriteAction` (khóa chống trùng mỗi lần bấm), mã system user chỉ ở ô mật khẩu và biến cục bộ, tắt chỉ xem vẫn qua hộp xác nhận (QĐ-563-3).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| HV1: "Kết nối bằng mã system user" chỉ trong nút ⋯; nút chính đổi chữ "Đang mở Facebook…", khóa bấm lại | `ChannelsPage.test.tsx` "HV1…", "lúc đang mở Facebook…"; `SystemTokenForm.test.tsx` (mở qua ⋯) | `npx vitest run src/screens/kenh` | 88 passed (7 tệp) |
| HV2: hộp chọn Page mở ngay khi quay về, khung xương; quá 15 s báo chậm + Thử lại; lỗi báo đầu trang Thử lại/Đóng | `FacebookCallback.test.tsx` "HV2…", "phiên hết hạn…", "không trả code…" | như trên | passed |
| HV3: dòng Page gọn (ảnh/chữ tắt, tên, trạng thái, tóm tắt, Chi tiết); công tắc, kiểm tra, ngắt, webhook trong Chi tiết; Page lỗi giữ Kết nối lại; thẻ Page trong hộp chọn (ảnh, loại, ID, lý do, sắp xếp, tìm từ 6 Page, chọn sẵn khi 1 Page, 0 Page, connectedElsewhere); thanh "Đã nối … · Bật gửi thật" | `ChannelsPage.test.tsx`, `FacebookCallback.test.tsx` | như trên | passed |
| HV4: hộp thành tấm trượt từ đáy trên điện thoại, thẻ cao 56 px | Dialog của `src/ui` (Task 568, CSS dưới 760 px) + `.pg-card` min-height 56 trong `kenh.css` | — | so ảnh 390 ở lượt Playwright cuối |
| HV6: ô tìm + nút Lọc (đếm), 4 nhãn lọc nhanh, âm báo lên thanh trên, ô trống phân biệt chưa nối Page / chưa có tin | `InboxPage.test.tsx` 3 test "HV6…" + sửa các test cũ | `npx vitest run src/screens/inbox` | 149 passed (21 tệp) |
| Màn chỉ dùng ui/: bỏ 32 tệp khỏi `eslint-legacy-ui.json` | lint (luật no-restricted-syntax) | `npx eslint src/screens/kenh src/screens/inbox src/ui` | 0 lỗi |
| Thành phần ui mới: `Notice.secondaryAction`, `Button href/target/download` | `Notice.test.tsx`, `Button.test.tsx` | `npx vitest run src/ui` | passed |
| Toàn bộ vùng đổi | — | `npx vitest run src/lint-guard.test.ts src/ui src/app src/screens/kenh src/screens/inbox src/shell` + `npx tsc --noEmit` | 58 tệp, 595 test passed; tsc sạch |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(task 563 không có trong tệp PLAN; làm theo bảng task rà UI 29/11 bản 2, dòng M1.)

## Quyết định thay chủ shop

- QĐ-563-1: "Thử lại" khi Facebook chậm/lỗi = bắt đầu đăng nhập Facebook lại (mã `code` chỉ dùng được một lần, không thể gọi lại exchange). Phương án khác: gọi lại exchange (sẽ lỗi oauth_state_invalid).
- QĐ-563-2: thanh "Đã nối … · đang chỉ xem" truyền qua `location.state` của lần chuyển trang, xóa khỏi lịch sử ngay (tải lại không hiện lại). Phương án khác: tham số URL (hiện lại khi tải lại).
- QĐ-563-3: "Bật gửi thật" ở thanh đó mở đúng hộp xác nhận cũ (không bỏ bước hỏi); tắt chỉ xem vẫn qua hộp xác nhận.
- QĐ-563-4: nhãn lọc nhanh là nút bật/tắt độc lập (không loại trừ nhau); "Tất cả" sáng khi cả ba (Chưa đọc, Của tôi, Chưa trả lời) tắt. Phương án khác: chọn một (mất tổ hợp Chưa đọc + Của tôi).
- QĐ-563-5: thêm vào `src/ui` hai khả năng nhỏ mockup cần: `Notice.secondaryAction` (Thử lại + Đóng) và `Button href/target/download` (liên kết ngoài tel:, tệp, tab mới). Phương án khác: làm bản riêng trong màn (trái luật màn chỉ dùng ui/).
- QĐ-563-6: nút Lưu của từng khối cài đặt vẫn là primary (mỗi khối có nút riêng, như trước), không đổi thành secondary.
- QĐ-563-7: "Page đã nối ở CRM khác" lấy từ `connectedElsewhere` của Task 561; thẻ tắt, ghi lý do ngay trong danh sách.
- QĐ-563-8: ghi chú "danh sách hết hạn sau 30 phút" bỏ khỏi hộp (mockup: chỉ báo khi đã hết hạn; lỗi oauth_state_invalid khi bấm Kết nối đã có câu riêng).

- QĐ-563-9 (review bổ sung): nhãn "Đang mở Facebook…", "Đang kết nối…" chỉ hiện bằng chữ cho trình đọc màn hình và vòng quay (đúng Button loading của ui/, giữ bề rộng); không sửa thành phần chung để hiện chữ. Phương án khác: đổi Button loading hiện cả chữ (ảnh hưởng mọi màn).

## E2E viết sẵn, chưa chạy

Không có Playwright (chủ shop 28/11). So ảnh 1512/390 với mockup `docs/mockups/ux-2911/index.html` làm ở lượt Playwright cuối.

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (reviewer, 29/11, sau khi gộp main; không có phát hiện phải sửa). Ghi chú: chỉ thêm prop `Notice.secondaryAction` và `Button href/target/download` vào ui/ (QĐ-563-5). ci-task XANH trên github (run 46250109733) trước khi gộp main; vitest vùng đổi 467 passed sau gộp.

### Review bổ sung (29/11, đọc ChannelsPage, FacebookCallback, Filters, InboxPage và các tệp inbox/)

Kết luận lượt đầu: CẦN SỬA, 4 phát hiện, đã sửa:
1. `Filters.tsx`: ô tìm bị dựng lại (mất focus) khi URL cập nhật chậm hơn lần gõ → chỉ dựng lại khi `value.q` đổi so với lần thấy trước và khác chữ đã gửi. Test `HV6: gõ vào ô tìm…` (InboxPage.test.tsx).
2. `FacebookCallback.tsx`: Thử lại hỏng thì im lặng → hiện `oauth.message` ở đầu trang, nút đổi thành "Đang mở Facebook…" khi đang chạy. Test `Thử lại ở trang lỗi…`.
3. Lỗi kết nối gắn nhầm tên Page vừa chọn lại → ghi tên Page lúc lỗi (`failedName`). Test `lỗi kết nối giữ tên Page lúc lỗi…`.
4. Nhãn loading bị ẩn: tên truy cập vốn đã đúng (children đổi chữ), xem QĐ-563-9; không đổi.
Vitest kenh + inbox 240/240, tsc, eslint sạch.

Reviewer sau sửa (29/11): ĐẠT, không phát hiện phải sửa. ci-task XANH trên github (run 46260580916; lần trước đỏ jscpd do test lặp, đã tách `connectElimaz`). Ghi chú không bắt buộc (không sửa): gõ hai lần rất nhanh mà URL trễ qua hai lần gửi thì ô có thể dựng lại với chữ cũ (hẹp hơn trước); một khung hình tên Page cũ khi lỗi lần hai trên Page khác.

## Gộp vào main

Gộp `task-563` vào `main` (30/11, phiên gộp tuần tự, sau Task 564). Xung đột 4 tệp console, không có tệp Go hay mã sinh đổi:

- `console/eslint-legacy-ui.json`: main đã bỏ `inventory/Balances`, `khach/*`, `len-don/*`; nhánh bỏ `inbox/*` (23 tệp) và `kenh/*` (9 tệp). Giữ phần bỏ của cả hai bên.
- `console/src/screens/inbox/InboxPage.tsx`: main (Task 592) chuyển số đếm sang `useConversationCounts()` và `useNow` dùng chung; nhánh chuyển màn sang `ui/` (PageHeader, Switch, ErrorState…) nên bỏ `errorMessage`, thêm `CHANNELS_PATH`. Gộp: import api của main (không `countConversations`), `unwrap` riêng, `CHANNELS_PATH` + `useConversationCounts`; thân màn của nhánh dùng `counts.data` không đổi.
- `console/src/ui/Button.tsx`: hai bên cùng thêm `href`; lấy bản nhánh (bao bản main: thêm `target="_blank"` có rel an toàn, `download`; vẫn `!blocked` thì là nút khóa).
- `console/src/ui/Button.test.tsx`: giữ cả hai test `href` (main: khóa thì là nút; nhánh: target/rel/download).

Bằng chứng trên máy: `npx tsc --noEmit`, `npx eslint src/screens/inbox src/screens/kenh src/ui/Button.tsx src/ui/Button.test.tsx` sạch; `npx vitest run src/ui/Button.test.tsx src/screens/inbox` 23 tệp, 162 ca qua. Merge-test (`integrate-main-563`, cổng tĩnh + `./tests/arch`): xem dưới.

Merge-test: `MERGE-TEST XANH (github)`, run 46287844771 (static success 19 phút 11 giây, test `./tests/arch` success). Không có test chập chờn.

### Reviewer (gộp)

Kết luận: ĐẠT (reviewer, 30/11). Không có phát hiện phải sửa; ghi chú duy nhất là điền kết quả merge-test (đã điền ở trên).
