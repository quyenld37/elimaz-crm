# Task 662 — Hộp chat 390 + sự kiện lỗi (lượt 2 check-ui)

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không áp dụng, task chỉ sửa console (TypeScript/CSS); không đụng Go.
- Gói phụ thuộc ngược (go list): không áp dụng (không đổi Go).
- Operation OpenAPI bị chạm, oasdiff: không có; không đổi hợp đồng, `console/src/api` giữ nguyên.
- Chỗ dùng trên màn hình: `ChannelBanners` (dùng ở `InboxPage`, mọi bề ngang; từ 2 tài khoản cùng tình trạng gom một băng, 1 tài khoản giữ băng cũ), `InboxTopBar` (chip chỉ còn "Chưa trả lời N" ở <760 px, nhãn đầy đủ không đổi ở ≥760 px và cho trình đọc màn hình), `ErrorsPage` (nút "Chép mã và nội dung" chỉ dựng khi khối nội dung lỗi mở). Không đụng `console/src/ui/` (của Task 661).
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: vitest `src/screens/inbox`, `src/screens/errors`; tsc; eslint; prettier; `npm run check-ui` cho `/inbox`, `/he-thong/su-kien-loi` ở 1512,1280,390 × thuong,kho (cổng 5172). Không Playwright e2e.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: danh mục Go không liên quan (task chỉ console). Trong `console/src/ui` đã có `Button` (dùng cho "Xem danh sách", "Mở Kênh kết nối") và `Banner/Notice`; `Banner` dành cho tình trạng cả hệ thống nền xám đậm, băng `.bnr` của Hộp chat là kiểu riêng đã duyệt (mockup hop-chat.html "Giữ, nằm dưới thanh trên"), nên giữ `.bnr`.
- Dùng lại / viết mới vì: dùng lại `.bnr`, `Button`, `accountNoun/channelName/degradedReason`; viết mới `GroupedBanner` nội bộ trong `ChannelBanners.tsx` vì chỉ Hộp chat dùng; không thêm thành phần vào `ui/`.

## Soát thiết kế

5.1–5.12 và 6.1–6.13: không áp dụng: task chỉ đổi cách bày băng và thanh trên của màn hình, không đổi database, tiền, quyền, hàng đợi, API, đồng thời. Điểm đáng nói duy nhất: quyền "Mở Kênh kết nối" giữ nguyên điều kiện `canManage` (băng gom không cho người không có quyền thấy nút); danh sách mở ra vẫn ghi đủ tên và lý do từng tài khoản (không mất thông tin).

## Quyết định thay chủ shop

- QĐ-662-a: ngưỡng gom = từ 2 tài khoản cùng tình trạng (mất kết nối, hoặc chỉ xem), mỗi tình trạng một băng. 1 tài khoản giữ băng cũ (đủ ngắn, giữ nguyên câu chữ đã duyệt). Áp dụng mọi bề ngang vì cùng một thành phần; mockup hop-chat.html chỉ vẽ băng đơn, không vẽ nhiều tài khoản, nên chọn theo đề bài. Phương án khác: gom chỉ ở 390 (bị bỏ vì hai cách vẽ cho cùng dữ liệu làm khó test và khó hiểu).
- QĐ-662-b: băng gom có nút "Xem danh sách"/"Ẩn danh sách" (mở/đóng tại chỗ) + "Mở Kênh kết nối" (nếu có quyền); danh sách ghi "Page <tên>" + lý do + câu CRM chưa gửi được. Băng chỉ-xem gom không có nút Mở Kênh kết nối, đúng như băng chỉ-xem đơn lẻ hiện tại.
- QĐ-662-c: ở <760 px chip thanh trên rút còn "Chưa trả lời N", tên màn không bị bóp (flex none) để đọc đủ "Hộp chat". Mockup chỉ vẽ thanh trên desktop, không có bản 390. Chữ "Khách" ở 390 ẩn kiểu chỉ-cho-trình-đọc (clip 1 px, không `display:none`) nên tên truy cập "Khách chưa trả lời N" không đổi cả trong trình duyệt thật (reviewer vòng 1 chỉ ra `display:none` làm rơi chữ này; đã sửa). jsdom không áp CSS nên test không bắt được; kiểm bằng ảnh check-ui 390. Phương án khác: bỏ chip khỏi thanh trên ở 390 (bị bỏ vì mất lối vào danh sách nhắc lại).
- QĐ-662-d: `/he-thong/su-kien-loi` "bị che 2 nút": là nút "Chép mã và nội dung" nằm trong `<details>` đang đóng (nút không hiện, không bấm được; bộ kiểm vẫn thấy nó có khung nên báo bị chữ của hàng khác đè). Không sửa bộ kiểm; sửa gốc: chỉ dựng khối đủ chữ và nút khi `<details>` mở (state theo sự kiện toggle). Kết quả: 0 lỗi "Bị che" ở hồ sơ thuong. Test cũ khẳng định `<p>` luôn có trong DOM đã sửa thành: đóng thì chưa có, bấm summary thì có đủ chữ và nút.

## Bằng chứng

Trước/sau của check-ui (route × bề ngang × hồ sơ thuong,kho; "soát" = Khung cuộn ngang bên trong, không chặn):

| Route | Loại lỗi | Trước | Sau |
|---|---|---|---|
| /inbox (390, kho) | Bị che | 2 | 0 |
| /inbox (1512, 1280, 390 thuong; 1512, 1280 kho) | mọi loại | 0 | 0 |
| /he-thong/su-kien-loi (1512, 1280, thuong) | Bị che | 4 | 0 |
| /he-thong/su-kien-loi (mọi khổ) | Khung cuộn ngang bên trong (soát) | 6 | 6 (bảng cuộn trong khung, chấp nhận; không thuộc điều kiện xong) |
| Tổng | | 12 lượt, 7 lượt có lỗi, 10 lỗi | 12 lượt, 4 lượt có lỗi, 4 lỗi (đều "soát") |

Không còn "Cuộn ngang cả trang", "Tràn mép phải", "Chữ tràn khung", "Ô thiếu chữ gợi ý", "ngoài token" ở hai route. Ảnh trước (390, kho): bốn mươi mấy băng đỏ xếp kín màn, tiêu đề "Hộp c…" (báo cáo check-ui 47a9f8a0, ghi ở side-session-notes); ảnh sau: `scratchpad/after/inbox-390-kho.png` (một băng "67 tài khoản mất kết nối…" + một băng "34 tài khoản đang ở chế độ chỉ xem", tiêu đề "Hộp chat" đọc đủ, chip "Chưa trả lời 99+").

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| 1 tài khoản giữ băng riêng | ChannelBanners.test "1 tài khoản mất kết nối…" | `npx vitest run src/screens/inbox src/screens/errors` | 181 passed |
| 3 tài khoản → một băng, danh sách đủ tên, lý do | "3 tài khoản mất kết nối → MỘT băng…" | như trên | passed |
| 12 tài khoản tên dài, không quyền không có nút Mở | "12 tài khoản tên dài…" | như trên | passed |
| chỉ xem gom, cùng lúc hai băng | "2 tài khoản chỉ xem…" | như trên | passed |
| nút chép chỉ khi mở khối nội dung lỗi | ErrorsPage.test "nội dung dài 300 ký tự…" | như trên | passed |
| tên truy cập chip không đổi | InboxPage.test C1/C8, FollowUps.test CH16 | như trên | passed |
| bố cục 3 khổ, 2 hồ sơ | check-ui | `CRM_QA_PORT=5172 npm run check-ui -- --route /inbox --route /he-thong/su-kien-loi --widths 1512,1280,390 --profiles thuong,kho` | 4 lỗi, đều "soát" |
| ci-task | cổng tĩnh + test gói bị ảnh hưởng | ci-task một lượt (bể github; lượt đầu đỏ vì lint `non-nullable-type-assertion-style` ở 2 tệp test, đã sửa, chạy lại một lần) | CI-TASK XANH, run 46981925371 |
| kiểu | tsc, eslint, prettier | `npx tsc --noEmit`, `npx eslint src/screens/inbox src/screens/errors`, `npx prettier --check` | 0 lỗi (1 cảnh báo cũ useVirtualizer) |

E2E viết sẵn, chưa chạy: không có (chủ shop 28/11: không Playwright cho CRM).

Ghi chú: phiên làm xong code trước khi điền các mục Ảnh hưởng/Tái dùng (nhầm thứ tự quy trình); nội dung điền theo đúng phần đã làm.

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (vòng 2). Vòng 1 CẦN SỬA: `display:none` ở chữ "Khách" của chip làm rơi tên truy cập trong trình duyệt thật; đã đổi sang kiểu chỉ-cho-trình-đọc (clip 1 px), vòng 2 ĐẠT, không phát hiện phải sửa. Ghi nhận: câu gom "N tài khoản…" là chữ mới (QĐ-662-a/b), chủ shop nên xem lại; test không kiểm được CSS (jsdom), tên truy cập 390 dựa vào ảnh check-ui.

Tệp reviewer đã đọc: docs/tasks/task-662.md; console/src/screens/inbox/{inbox.css (dòng 1-100 + grep), InboxTopBar.tsx, ChannelBanners.tsx, ChannelBanners.test.tsx}; console/src/screens/errors/{ErrorsPage.tsx, ErrorsPage.test.tsx}; .claude/rules/console.md.
