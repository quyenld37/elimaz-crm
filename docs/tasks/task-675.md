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
    `LostAccessBar`: chỉ OA mất kết nối → "Zalo OA <tên> mất kết nối. Tin gửi cho khách Zalo đang chờ.", nút mở Zalo;
    `degradedFor` (chip, tiêu đề dòng OA mất quyền: "Mất kết nối", "Zalo OA mất kết nối."). `PageAvatar.tsx`: prop
    `channel` tùy chọn → huy hiệu "Z"/"f" ở góc ảnh (chỉ ChannelsPage truyền; nơi khác không đổi). `kenhRules.ts`:
    `isZaloAuthorizeUrl`, `zaloReturn`, `channelIcon`/`channelKind` cho zalo. `kenh.css`: ẩn nút Zalo trên điện thoại;
    `.pg-av-wrap`, `.pg-ch` (huy hiệu); tên dòng cắt "…" cùng hàng chip; `@media (max-width: 759px)` chip xuống dòng.
  - Hộp chat: `inboxRules.ts` (`channelBadge` "Z", `channelName` "Zalo", `accountNoun` "Zalo OA"); `ConversationRow`
    (huy hiệu "Z" thay dấu loại tin cho hội thoại của OA Zalo), `ConversationList`/`InboxPage` (truyền tập OA Zalo);
    `PageColumn` "Mọi Page" → "Mọi kênh"; `ConversationView` dòng phụ "Zalo · <OA> · người phụ trách";
    `MessageBubble.outWho` (Zalo: page_external → "Gửi từ OA Manager", own_echo_unmatched → "Gửi qua Zalo (ngoài CRM)");
    `conversationRules.ts` (`zaloWindow`: "Miễn phí thêm …" / "Quá 48 giờ: có tính phí · gửi được tới …";
    `composerPolicy`: Zalo quá 7 ngày → câu riêng + `oaManager`); `Composer.tsx` (Zalo: đồng hồ trên hàng tab để trống,
    dòng cửa sổ `<p className="zwin">` dưới tab; quá 7 ngày bỏ ô gõ, khung `.zclosed` với câu và nút "Trả lời trong OA
    Manager" mở oa.zalo.me ở tab mới); `MessageBubble.OutBody` (Zalo: dòng meta tin ngoài CRM bỏ "không biết người
    gửi"; Facebook giữ); `conversation.css` (`.zwin`, `.zwin.is-paid`, `.zclosed`, `.box-act`); `inbox.css` (`.bd-z`).
  - Thành phần dùng chung `src/ui/Display.tsx` `initials` (chữ viết tắt của `Avatar`): bỏ từ không bắt đầu bằng chữ hay
    số (dấu "—", "(fb)", emoji); không còn từ nào → "?". Nơi gọi `Avatar` (grep): `shell/Layout.tsx:246` (ô người dùng,
    tên tài khoản hoặc email), `screens/khach/CustomerList.tsx:151` (tên khách), `screens/kenh/PageAvatar.tsx` (tên
    Page/OA), `screens/bo-component/ComponentGallery.tsx` (mẫu). Nhận định: chấp nhận được, là sửa lỗi cho mọi màn —
    trước đây "Mai (fb)" ra "M(", "Elimaz fashion — Đầm" ra "—Đ"; tên bình thường (bắt đầu bằng chữ) không đổi. Ca biên:
    tên chỉ gồm một từ toàn ký hiệu trước ra ký hiệu, nay ra "?". Test ghim ở Khách và Layout (bảng bằng chứng).
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: `npx vitest run src/screens/kenh src/screens/inbox` (mới: 6 test Zalo trong `ChannelsPage.test.tsx`,
  2 trong `conversationRules.test.ts`, 1 trong `inboxRules.test.ts`, 2 trong `Composer.test.tsx`, 2 trong
  `MessageBubble.test.tsx`, 1 trong `CustomerList.test.tsx`, 1 trong `Layout.test.tsx`, 4 ca `initials`
  trong `Display.test.tsx`; sửa: `ChannelsPage.test.tsx` bỏ đòi chip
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
- Bớt: dòng cửa sổ là một dòng chữ dưới tab của ô soạn (không thêm khung); bỏ chip "Đang hoạt động" ở
  mọi dòng; nút Zalo là nút phụ, điện thoại vào ⋯.
- Ảnh trước/sau: check-ui chụp `/settings/channels`, `/inbox` ở 1512 và 390, hồ sơ thường và khó (thư mục tạm của phiên).
- check-ui: `TỔNG: 8 lượt (route × bề ngang × hồ sơ), 2 lượt có lỗi, 2 lỗi` — cả hai là "Khung cuộn ngang bên trong
  (soát)" của mục lục cài đặt `nav.settings-toc` ở 390 (thành phần có sẵn của ui-2911, không do task này).
- design-critic: **Đạt** (0 Nặng, 0 Vừa, 0 Nhẹ) sau ba vòng (04/12, soát sau commit 8ced0047 theo yêu cầu phiên điều
  phối). Agent `design-critic` chỉ có ở worktree ui-2911 nên gọi agent chung theo đúng chỉ dẫn của tệp agent đó, chấm
  theo `DESIGN.md` và mockup zalo-0412. Ảnh lấy từ kịch bản chụp tạm (đã xóa), dữ liệu khó: OA tên 120 ký tự, OA mất kết
  nối, ba mức cửa sổ (dưới 48 giờ, 48 giờ–7 ngày, quá 7 ngày), tin gửi từ OA Manager; bề ngang 1512 và 390.
  - Vòng 1: Chưa đạt, 19 lỗi (9 Nặng, 5 Vừa, 5 Nhẹ). Sửa trong task:
    1. Dòng cửa sổ Zalo thành hàng riêng dưới tab, căn trái, chữ thường. Lý do: tab "Trả lời" gãy chữ ở 390.
    2. Quá 7 ngày: bỏ ô gõ; thay bằng khung trung tính và nút OA Manager trên dòng riêng.
    3. Câu chữ "Miễn phí thêm N giờ".
    4. Dòng có tính phí: màu vàng, không đậm.
    5. Tin gửi từ OA Manager bỏ nhãn "không biết người gửi".
    6. Tên dài cắt "…" trên cùng hàng với chip.
    7. Zalo mất quyền gọi thống nhất là "Mất kết nối": chip ghi "Mất kết nối"; băng ghi "… mất kết nối. Tin gửi cho khách Zalo đang chờ.".
    8. Huy hiệu "f" / "Z" trên ảnh tài khoản.
    9. Chữ viết tắt bỏ từ bắt đầu bằng ký hiệu (hàm dùng chung `initials` trong `ui/Display.tsx`; ảnh hưởng nêu ở mục
       Ảnh hưởng, điều phối viên chọn giữ thay đổi sau reviewer lượt 2).

    Các lỗi còn lại để nguyên vì thuộc bản B đã chốt 03/12 hoặc chưa có API; danh sách ở "Cần chủ shop quyết" bên dưới.
  - Vòng 2: Chưa đạt, 1 Nặng mới: ở 390, tên ngắn bị cắt vì hai chip ép chung hàng. Sửa: chip xuống dòng trên điện thoại.
  - Vòng 3: Đạt.
- check-ui sau sửa: `TỔNG: 8 lượt (route × bề ngang × hồ sơ), 2 lượt có lỗi, 2 lỗi`. Vẫn chỉ là hai chỗ "Khung cuộn
  ngang bên trong" của mục lục cài đặt, có từ trước.
- Cần chủ shop quyết (critic nêu, chưa tự đổi):
  - Nút "Kết nối lại" đặt trong băng đỏ màn Kênh (theo mockup) hay trên dòng (theo bản B).
  - Băng báo ở Hộp chat trên điện thoại là một dòng cắt "…" (bản B).
  - Tin gửi ngoài CRM: bọc khung, nhãn trên bong bóng (bản B), hay một dòng meta dưới bong bóng (mockup mục 8).
  - Màu bong bóng tin gửi đi: bản B nền đậm, mockup Zalo nền be.
  - Dòng phụ chưa có "số tin tuần này" (chưa có API).
  - OA mất kết nối vẫn hiện chip "Đang gửi thật". Đúng dữ liệu máy chủ: send_mode không đổi khi degraded, giống Page Facebook.
  - Lỗi #13–#19 của vòng 1 thuộc bản B: dòng phụ đầu hội thoại; nút quay lại và nút (i) có viền trên điện thoại; nút "…" có viền; ô soạn ghi "Ảnh"; cột danh sách; thanh trên.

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
| Sửa sau design-critic: dòng miễn phí dưới tab; quá 7 ngày không ô gõ, có nút OA Manager; OA "mất kết nối" | `Composer: hội thoại Zalo` (2 test mới), `cửa sổ gửi Zalo` (sửa chữ), `OA Zalo mất quyền …` (sửa chữ) | `npx vitest run src/screens/inbox src/screens/kenh src/ui`; `npx tsc --noEmit`; `npx eslint src/screens src/ui`; `npx prettier --check src` | `Tests 576 passed (576)`; tsc, prettier sạch; eslint 0 lỗi (1 cảnh báo có sẵn); ci-task lần sửa: `CI-TASK XANH (từ xa trên blacksmith …)`, run 47383166737 sau sửa reviewer lượt 2 (cổng tĩnh xanh; chỉ đổi console, tài liệu nên không chạy test Go). Lượt giữa (run 47382095579) đỏ ở jscpd: hai test MessageBubble trùng → gộp thành it.each |
| Cổng kiểm của task | — | ci-task (từ xa; toàn bộ test vì nhánh mang migration 0751 có `DROP CONSTRAINT`) | `CI-TASK XANH (từ xa trên blacksmith, so với điểm tách nhánh 19a6b027…)`, run 47375554525. Lượt 1 (run 47373773289): test (1), (2) xanh, cổng tĩnh đỏ ở jscpd (`useStartFacebookOAuth`/`useStartZaloOAuth` trùng) → gộp thành `useStartOAuth` |

| Tin OA Manager (Zalo) không ghi "không biết người gửi"; Facebook vẫn ghi | `MessageBubble > tin ngoài CRM, kênh zalo / facebook: ẩn 'không biết người gửi' …` (it.each, 2 ca) | như dòng trên | như dòng trên |
| `initials` bỏ từ bắt đầu bằng ký hiệu, ở hàm và ở hai màn khác dùng `Avatar` | `Display.test.tsx` `initials(...)` (4 ca mới: "Elimaz fashion — Đầm" → FĐ, "Mai (fb)" → M, "😀 Lan" → L, "— —" → ?); `CustomerList.test.tsx` "ảnh chữ viết tắt: 'Mai (fb)' → M …"; `Layout.test.tsx` "ảnh ô người dùng: chữ đầu của email …" | `npx vitest run src/screens/inbox src/screens/kenh src/ui src/shell/Layout.test.tsx src/screens/khach/CustomerList.test.tsx` | `Tests 645 passed (645)` |
| Chip xuống dòng trên điện thoại, tên dài cắt "…" | không test được trong jsdom (không có bố cục); bằng chứng là ảnh check-ui 390 và design-critic vòng 3 "Đạt" | check-ui `--widths 1512,390` | xem mục Giao diện |

## Test bị xóa hoặc tắt

(không xóa, không tắt test nào.) Sửa kỳ vọng theo hành vi mới đã chốt:
- `ChannelsPage.test.tsx` dòng Page: từ đòi có chip "Đang hoạt động" sang đòi không có (mockup đã chốt).
- `ChannelsPage.test.tsx` "OA Zalo mất quyền …": chữ "1 Zalo OA mất quyền" → "Zalo OA Elimaz fashion mất kết nối.",
  "Tin gửi cho khách Zalo đang chờ.", chip "Mất kết nối" (soát design-critic: một tên gọi cho trạng thái mất quyền).
- `conversationRules.test.ts` cửa sổ Zalo: "Miễn phí thêm 47 giờ" (chữ mới).

## Khác kế hoạch

- Chi tiết OA không ghi giờ làm mới mã kế tiếp (mockup ghi "lần tới trước 05/12 04:00"): API chưa trả
  `access_expires_at`; ghi "mã truy cập CRM tự làm mới".

## Việc phát hiện thêm


- API trả mốc hết hạn mã truy cập của OA để màn Chi tiết ghi giờ làm mới kế tiếp như mockup.
- (Tùy chọn, cho production) ingest bật kênh Zalo chỉ với `ZALO_APP_ID`, thiếu `ZALO_OA_SECRET_KEY` thì từ chối mọi
  webhook (401, không đường không chữ ký) thay vì không khởi động. Trên crm-thu 04/12 đã tránh bằng tách tệp env theo
  dịch vụ (`zalo.env` cho api, worker; `zalo-ingest.env` cho ingest): OA Secret Key có thể chỉ hiện sau khi OA cấp quyền
  cho app, nên phải nối OA trước khi có khóa ký webhook.
- Yêu cầu kiểm của Zalo khi lưu Webhook URL (nút "Kiểm tra", 04/12 16:16Z, log gateway crm-thu): POST, user-agent
  `ZaloWebhook`, có `X-ZEvent-Signature`, thân 281 byte — Zalo ký cả yêu cầu kiểm, cần OA Secret Key để trả 200.
- App Zalo phải được kích hoạt (điền SĐT, email liên hệ, bật app) trước khi nối OA: trang xin quyền trả -14029 "The
  application is not approved" khi app "Chưa kích hoạt" (thử 04/12 ~16:3xZ, chưa cấp code).
- Webhook Zalo trên crm-thu (05/12): Kiểm tra qua, Cập nhật lưu được, sau đó OA Secret Key mới hiện ở trang Webhook (khóa
  chỉ hiện sau khi lưu URL; để lưu, gateway crm-thu tạm trả 200 cho POST /hooks/zalo, gỡ ngay khi ingest có khóa).
- Sự kiện webhook bật được: user_send_location/image/link/text/sticker/gif/audio, user_received_message,
  user_seen_message, follow. **Không giữ được** (tắt lại sau khi tải lại trang, thử 3 cách): unfollow, user_submit_info,
  oa_send_* (text/image/list/gif/file/sticker), user_send_video, user_send_file, user_reacted_message,
  oa_reacted_message. Thiếu oa_send_* thì tin nhân viên gửi từ OA Manager không về CRM, và tin CRM gửi "không rõ" không
  đối chiếu được (Lookup của Zalo dựa vào oa_send_*). Cần tìm vì sao Zalo không lưu (có thể cần quyền hay gói OA).
- Sự kiện bật sẵn ngoài ý muốn: user_feedback, change_oa_daily_quota, change_oa_template_tags, change_template_quality,
  change_template_quota, event_journey_time_out, event_journey_acknowledged. Đã soát mã: ingest trả 200 sau khi kiểm chữ
  ký và lưu, tách sự kiện chạy sau ở worker; loại lạ vào `Skipped` (`zalo/split.go`). Riêng thân có trường trùng tên mà
  khác kiểu (vd `message` là chuỗi) thì `json.Unmarshal` lỗi → việc tách của bản nhận lỗi vĩnh viễn (`queue.ErrPermanent`,
  `webhooks/split.go`; Zalo vẫn nhận 200). Nên đọc `event_name` trước, chỉ giải đủ thân cho loại đã xử lý (task backend riêng).
- Zalo báo IP máy chủ 13.140.64.56 (Singapore) ngoài Việt Nam, khuyên dùng IP Việt Nam để webhook và API trả đủ trường.
  Cần xét khi lên production.
- **Chữ ký webhook Zalo đã xác nhận với yêu cầu thật có ký** (crm-thu 04/12 17:19:50Z, nút Kiểm tra của Zalo, không còn
  lớp trả 200 tạm): gateway ghi `status=200`, user-agent `ZaloWebhook`, có `x-zevent-signature`; hai POST không ký lúc
  17:19:32Z, 17:19:35Z nhận 401 `bad_signature`. Dạng header (đọc từ `platform.webhook_deliveries.headers`, chỉ độ dài
  và bộ ký tự, không đọc giá trị): `mac=` + 64 ký tự hex thường, tức `mac=` + hex(sha256(appId + thân + timestamp +
  OA Secret Key)). Có thể thu hẹp `VerifySignature` về đúng dạng này (task riêng; hiện nhận cả hex hoa và base64).
  Ingest không ghi dạng nào khớp vào log.
- Thân yêu cầu Kiểm tra là `user_send_text` (281 byte); `webhook.split` xong một lượt, không sinh việc `inbound.zalo`
  (sự kiện thử bị bỏ qua, không tạo hội thoại).
- **IP ngoài Việt Nam và dữ liệu người dùng Zalo** (crm-thu 04/12, máy chủ 13.140.64.56 ở Singapore):
  - Đã đo: `GET v2.0/oa/listrecentchat` (offset 0, count 5) bằng token OA đã lưu (giải mã được, Zalo nhận yêu cầu) trả
    `HTTP 200, mã -501: Personal information is limited due to IP address not inside Vietnam` (~17:24Z; chương trình
    chẩn đoán tạm chỉ đọc, môi trường của worker, chỉ in lỗi; đã xóa chương trình và tệp env tạm).
  - Đã đo: webhook giao tin thật tới máy chủ Singapore. 04/12 17:26:15Z chủ shop nhắn từ một tài khoản Zalo không phải
    quản trị: 3 POST `ZaloWebhook` có chữ ký (268, 284, 280 byte; `user_send_text` và 2 `user_received_message`), cả
    3 nhận 200; 3 `webhook.split` xong, 2 `inbound.zalo` xong, không lỗi; tạo 1 hội thoại inbox đang mở (1 chưa đọc),
    1 khách mới, 1 tin vào (origin customer).
  - Đã đo: đọc hồ sơ khách (`v3.0/oa/user/detail`) bị từ chối: lệnh `command.fb.fetch_profile` của hội thoại này `dead`
    sau 1 lượt, `rejected: profile_denied`; khách mang tên tạm "Khách Zalo …", không ảnh. Mã lỗi Zalo không được lưu
    (chỉ nhãn profile_denied), nên nguyên nhân IP là khả năng cao nhưng chưa xác nhận.
  - Đoán, chưa xác nhận: 7 sự kiện không giữ bật được (xem trên) có liên quan tới IP.
  - Thông báo chính thức của Zalo (developers.zalo.me, bài post-7594) chỉ nói các trường thông tin người dùng "có thể bị
    ảnh hưởng" khi gọi từ IP ngoài Việt Nam.
  - Đã đo: gửi tin (`v3.0/oa/message/cs`) từ máy chủ Singapore được. 05/12 chủ shop bảo bật gửi (go-live OA lúc
    02:54:34Z, không bật quy tắc tự động); trả lời từ Hộp chat cho hội thoại thử: tạo 02:55:11.42Z, `send_status = sent`
    lúc 02:55:11.81Z, không lỗi.
  - Hướng xử lý nếu cần tên, ảnh khách (hay nếu gửi tin cũng bị chặn) (chờ chủ shop quyết, có chi phí, đổi nơi đặt CRM): trạm chuyển tiếp có IP
    Việt Nam cho webhook và lời gọi Open API, hoặc đặt máy chủ tại Việt Nam. Chưa làm.
- Lệnh đọc hồ sơ khách Zalo chạy dưới kind `command.fb.fetch_profile` (`conversation/internal/inbound/profile.go:30`,
  dùng chung cho mọi kênh): tên gây hiểu nhầm trong log, cảnh báo (`dead:command.fb.fetch_profile` cho tin Zalo). Đổi
  tên phải tính tới lệnh đang chờ mang tên cũ; task riêng.

## Reviewer

## Kết luận: ĐẠT

Lượt 3 (phiên commit, 05/12): ĐẠT, không có phát hiện phải sửa; ba phát hiện lượt 2 đã sửa đúng với code. Ghi chú: test `Layout.test.tsx` chỉ ghim hành vi hiện có (email một từ ra "L" cả trước lẫn sau), không bắt hồi quy của bộ lọc mới.

Lượt 2 (phiên commit, 04/12): CẦN SỬA, 3 phát hiện, đã sửa:
1. `initials()` đổi hành vi ở mọi màn dùng `Avatar` mà Ảnh hưởng không nêu → giữ thay đổi (điều phối viên chọn), nêu 4
   nơi gọi và nhận định trong Ảnh hưởng; thêm test ghim ở `CustomerList.test.tsx`, `Layout.test.tsx` và 4 ca của hàm.
2. Tiêu chí tin OA Manager thiếu test hiển thị → thêm test 2 ca `MessageBubble.test.tsx` (Zalo không ghi, Facebook vẫn ghi).
3. Mục Ảnh hưởng cũ so với code → cập nhật (Composer `zwin`/`zclosed`, `MessageBubble.OutBody`, `degradedFor`,
   `PageAvatar` prop `channel`, CSS mới); mục "Test bị xóa hoặc tắt" ghi các kỳ vọng đổi chữ.

Lượt 1 (commit 8ced0047): ĐẠT; ghi chú 1–3 vẫn đúng, ghi chú 4 (design-critic chưa chạy) đã xong — xem mục Giao diện.
