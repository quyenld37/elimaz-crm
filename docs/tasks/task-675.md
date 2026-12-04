# Task 675 — Zalo: màn Kênh và Hộp chat theo mockup zalo-0412

Kế hoạch: giao việc `../../docs/giao-viec-zalo-oa-0412.md` mục "Các task" số 4; mockup `docs/mockups/zalo-0412/`
(Task 674), chủ shop chốt cả mục 04/12 ("chốt", qua phiên điều phối). Loại việc (quy trình mục 3): A.

**Nền và phụ thuộc:** nhánh này cắt từ `ui-2911` (giao diện bản B, thành phần `console/src/ui/`; crm-thu đang chạy bản
này) và đã gộp các task backend Zalo 670 → 672 → 671 → 673 (6c8df8ea, a7ce9c1d, 1144c568, c57a1cb3). **Phụ thuộc:
`ui-2911` phải vào `main` trước** rồi task này mới gộp vào `main` (theo phiên điều phối 04/12: không tự gộp ui-2911,
không push). Trên crm-thu bản này chạy dưới dạng image `crm:thu` (8999e21f + phần màn hình của task này khi commit).

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có (chỉ console).
- Gói phụ thuộc ngược (go list): không có.
- Operation OpenAPI bị chạm, oasdiff: không có; màn hình dùng `startZaloOAuth`, `connectZaloOA` (Task 673),
  `sendPolicy.freeUntil` (Task 671), `ChannelAccount.channel`.
- Chỗ dùng trên màn hình:
  - `screens/kenh/ChannelsPage.tsx`: nút "Kết nối Zalo OA" (máy tính; điện thoại trong ⋯), `useStartZaloOAuth` (chỉ mở
    `https://oauth.zaloapp.com/…`), `useZaloReturn` (quay về đúng `/settings/channels` với `code`, `oa_id`, `state` →
    gọi `connectZaloOA` đúng một lần, xóa tham số; `error` → câu báo), dòng: bỏ chip "Đang hoạt động" (chỉ chip khi có
    vấn đề), "Kết nối lại" của OA mở Zalo; Chi tiết: "OA ID", "Nhận tin", "Gửi tin" (luật 48 giờ/7 ngày);
    `LostAccessBar`: chỉ OA mất quyền → "Zalo OA mất quyền", nút mở Zalo. `kenhRules.ts`: `isZaloAuthorizeUrl`,
    `zaloReturn`, `channelIcon`/`channelKind` cho zalo. `kenh.css`: ẩn nút Zalo trên điện thoại.
  - Hộp chat: `inboxRules.ts` (`channelBadge` "Z", `channelName` "Zalo", `accountNoun` "Zalo OA"); `ConversationRow`
    (huy hiệu "Z" thay dấu loại tin cho hội thoại của OA Zalo), `ConversationList`/`InboxPage` (truyền tập OA Zalo);
    `PageColumn` "Mọi Page" → "Mọi kênh"; `ConversationView` dòng phụ "Zalo · <OA> · người phụ trách";
    `MessageBubble.outWho` (Zalo: page_external → "Gửi từ OA Manager", own_echo_unmatched → "Gửi qua Zalo (ngoài CRM)");
    `conversationRules.ts` (`zaloWindow`: "Miễn phí thêm …" / "Quá 48 giờ: có tính phí · gửi được tới …";
    `composerPolicy`: Zalo quá 7 ngày → câu riêng + `oaManager`); `Composer.tsx` (dùng `zaloWindow` cho chữ đồng hồ,
    nút "Trả lời trong OA Manager" mở oa.zalo.me ở tab mới); `inbox.css` (`.bd-z`).
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: `npx vitest run src/screens/kenh src/screens/inbox` (mới: 6 test Zalo trong `ChannelsPage.test.tsx`,
  2 trong `conversationRules.test.ts`, 1 trong `inboxRules.test.ts`; sửa: `ChannelsPage.test.tsx` bỏ đòi chip
  "Đang hoạt động", `InboxPage.test.tsx` "Mọi Page" → "Mọi kênh"), `npx tsc --noEmit`, `npx eslint`, ci-task.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `Button` (`href`, `target="_blank"`), `Notice`,
  `ActionMenu`, `StatusChip` của `ui/`; `useWriteAction` (khóa chống trùng), `shortTime` (giờ Việt Nam),
  `remaining` có sẵn; mẫu `useStartFacebookOAuth`, `isFacebookAuthorizeUrl`.
- Dùng lại / viết mới vì: `useStartFacebookOAuth`, `useStartZaloOAuth` dùng chung `useStartOAuth` (gọi start, kiểm máy
  của địa chỉ, chuyển tab); jscpd lượt 1 báo trùng nên gộp. Không thêm thành phần `ui/` mới.

## Soát thiết kế

- 5.x, 6.x phía máy chủ: không áp dụng (chỉ màn hình).
- Luật màn hình: chỉ gọi API qua client sinh; ghi có `Idempotency-Key` (`useWriteAction`); quay về từ Zalo chạy đúng một
  lần (cờ `useRef`, StrictMode), chỉ ở `/settings/channels` (trang quay về của Facebook cũng dựng `ChannelsPage` với
  `code`, `state` của Facebook — lượt test đầu bắt được); chỉ mở địa chỉ xin quyền khi đúng `https://oauth.zaloapp.com`;
  màn chỉ vẽ hành vi máy chủ làm (OA mới chỉ xem; cửa sổ theo `sendPolicy`; quá 7 ngày máy chủ từ chối window_closed).

## Giao diện

- Loại: M (mockup `docs/mockups/zalo-0412/`, chủ shop chốt 04/12; sửa sau soát: chữ huy hiệu 11px, bỏ chip lặp).
- Việc chính: nối OA Zalo một lần ở màn Kênh; trả lời khách Zalo ở Hộp chat và biết ngay tin miễn phí, có tính phí hay
  phải trả lời ở OA Manager.
- Bớt: dòng cửa sổ dùng đúng chỗ đồng hồ có sẵn trên hàng tab của ô soạn (không thêm khung); bỏ chip "Đang hoạt động" ở
  mọi dòng; nút Zalo là nút phụ, điện thoại vào ⋯.
- Ảnh trước/sau: check-ui chụp `/settings/channels`, `/inbox` ở 1512 và 390, hồ sơ thường và khó (thư mục tạm của phiên).
- check-ui: `TỔNG: 8 lượt (route × bề ngang × hồ sơ), 2 lượt có lỗi, 2 lỗi` — cả hai là "Khung cuộn ngang bên trong
  (soát)" của mục lục cài đặt `nav.settings-toc` ở 390 (thành phần có sẵn của ui-2911, không do task này).
- design-critic: chưa chạy (phiên này không có agent design-critic); ghi vào "Việc phát hiện thêm".

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Nút Kết nối Zalo OA → startZaloOAuth (có khóa chống trùng) → mở trang xin quyền cùng tab | `Kết nối Zalo OA > bấm Kết nối Zalo OA …` | `npx vitest run src/screens/kenh/ChannelsPage.test.tsx` | `Tests 30 passed (30)` |
| Địa chỉ lạ → không mở, báo lỗi | `… không phải oauth.zaloapp.com …` | như trên | như trên |
| Quay về (code, oa_id, state) → connectZaloOA đúng một lần, thanh Đã nối … · đang chỉ xem | `quay về từ Zalo …` | như trên | như trên |
| Zalo báo lỗi → câu báo, không gọi API | `Zalo báo lỗi …` | như trên | như trên |
| Dòng OA: tóm tắt Zalo OA; Chi tiết OA ID, luật 48 giờ | `dòng OA Zalo …` | như trên | như trên |
| OA mất quyền: "1 Zalo OA mất quyền", Kết nối lại mở Zalo | `OA Zalo mất quyền …` | như trên | như trên |
| Dòng bình thường không còn chip "Đang hoạt động" | `dòng Page gọn (HV3) …` (sửa) | như trên | như trên |
| Cửa sổ Zalo: miễn phí thêm / có tính phí kèm mốc giờ Việt Nam; Facebook, không cho gửi → null | `cửa sổ gửi Zalo > trong 48 giờ …` | `npx vitest run src/screens/inbox src/screens/kenh` | `Tests 269 passed (269)` (trước khi thêm test mất quyền) |
| Quá 7 ngày: khóa, câu Zalo, lối OA Manager; lý do khác giữ câu cũ | `cửa sổ gửi Zalo > quá 7 ngày …` | như trên | như trên |
| Huy hiệu Z, tên Zalo, Zalo OA | `Zalo: huy hiệu Z …` | như trên | như trên |
| "Mọi kênh" ở ô lọc | `InboxPage.test.tsx` (sửa chữ) | như trên | như trên |
| Kiểu, lint, định dạng | — | `npx tsc --noEmit`, `npx eslint src/screens/inbox src/screens/kenh`, `npx prettier --check src` | không lỗi (1 cảnh báo có sẵn `react-hooks/incompatible-library` ở `ConversationList.tsx` từ trước) |
| Cổng kiểm của task | — | ci-task (từ xa; toàn bộ test vì nhánh mang migration 0751 có `DROP CONSTRAINT`) | `CI-TASK XANH (từ xa trên blacksmith, so với điểm tách nhánh 19a6b027…)`, run 47375554525. Lượt 1 (run 47373773289): test (1), (2) xanh, cổng tĩnh đỏ ở jscpd (`useStartFacebookOAuth`/`useStartZaloOAuth` trùng) → gộp thành `useStartOAuth` |

## Test bị xóa hoặc tắt

(không có; một dòng `ChannelsPage.test.tsx` đổi từ đòi có chip "Đang hoạt động" sang đòi không có — theo mockup đã chốt)

## Khác kế hoạch

- Dòng cửa sổ gửi nằm ở chỗ đồng hồ có sẵn trên hàng tab ô soạn (bên phải "Trả lời / Ghi chú nội bộ"), không phải dòng
  riêng dưới tab như mockup: cùng chữ, cùng màu; giữ một chỗ cho thông tin thời gian (đồng hồ "Còn … để trả lời" của
  Facebook ở đúng chỗ này).
- Chi tiết OA không ghi giờ làm mới mã kế tiếp (mockup ghi "lần tới trước 05/12 04:00"): API chưa trả
  `access_expires_at`; ghi "mã truy cập CRM tự làm mới".

## Việc phát hiện thêm

- Chạy agent `design-critic` trên ảnh sau (phiên này không có agent đó).
- API trả mốc hết hạn mã truy cập của OA để màn Chi tiết ghi giờ làm mới kế tiếp như mockup.
- (Tùy chọn, cho production) ingest bật kênh Zalo chỉ với `ZALO_APP_ID`, thiếu `ZALO_OA_SECRET_KEY` thì từ chối mọi
  webhook (401, không đường không chữ ký) thay vì không khởi động. Trên crm-thu 04/12 đã tránh bằng tách tệp env theo
  dịch vụ (`zalo.env` cho api, worker; `zalo-ingest.env` cho ingest): OA Secret Key có thể chỉ hiện sau khi OA cấp quyền
  cho app, nên phải nối OA trước khi có khóa ký webhook.
- Yêu cầu kiểm của Zalo khi lưu Webhook URL (nút "Kiểm tra", 04/12 16:16Z, log gateway crm-thu): POST, user-agent
  `ZaloWebhook`, có `X-ZEvent-Signature`, thân 281 byte — Zalo ký cả yêu cầu kiểm, cần OA Secret Key để trả 200.
- App Zalo phải được kích hoạt (điền SĐT, email liên hệ, bật app) trước khi nối OA: trang xin quyền trả -14029 "The
  application is not approved" khi app "Chưa kích hoạt" (thử 04/12 ~16:3xZ, chưa cấp code).

## Reviewer

## Kết luận: ĐẠT

Reviewer (chỉ đọc `git diff --cached`, không chạy test): không có phát hiện phải sửa; mục Ảnh hưởng khớp thực tế; bảng bằng chứng khớp test.
Ghi chú không chặn:
1. `ZaloMark` trong `ConversationRow`, `outWho` của Zalo, nút "Trả lời trong OA Manager" và dòng phụ "Zalo" chưa có test hiển thị riêng (chỉ test hàm thuần).
2. `LostAccessBar`: khi vừa có Page vừa có OA mất quyền, khung đếm OA là "Page" và nút Kết nối lại mở Facebook; dòng OA vẫn có "Kết nối lại" riêng mở Zalo.
3. Lối quay về Zalo chỉ chạy ở `/settings/channels`, có cờ `useRef` chặn gọi hai lần.
4. Agent `design-critic` chưa chạy (đã ghi ở "Việc phát hiện thêm").
