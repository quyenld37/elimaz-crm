# Task 703 — Kênh Pancake: adapter, kênh, lệnh nối page, Hộp chat chọn nền tảng

Kế hoạch: không có trong kế hoạch M0–M6; chủ shop chốt 15/12/2026 (mọi kênh chat đi qua Pancake), bàn giao ở
`docs/tasks/pancake-1612-ban-giao.md`, yêu cầu media `docs/yeu-cau/2026-12-16-pancake-media-ra.md` (phần chiều ra chưa
làm). Loại việc (quy trình mục 3): lớn, API ngoài, chạm vùng rủi ro (migration, openapi).

Phần mã dựng đêm 15–16/12 từ một phiên mở ở thư mục gốc (hook CRM, reviewer không chạy). Task này đưa nguyên phần đó qua
cổng kiểm, reviewer opus rồi commit; không thêm tính năng.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): chỉ **thêm**, không đổi hay xóa ký hiệu xuất ra ngoài nào.
  Mới: gói `internal/adapters/pancake` (Key, RouteKind, Channel, New, Adapter, Options, Client, NewClient, APIError,
  SentState, Classify, Platform, WebhookIPs, DefaultBaseURL; Channel có Key, Features, ClassifyError, Lookup,
  HealthCheck, SendPolicy, Backfill, FetchProfile, Send, Challenge, VerifySignature, Split); `channel.ChannelPancake`,
  `channel.TokenPancakePage`, `channel.PancakePollSchedule`, `channel.RefuseBlocked` (2 chỗ dùng: zalo, pancake);
  `outcall.RetryAfter` (2 chỗ dùng: zalo/client.go thay hàm riêng `retryAfter` đã xóa, pancake/client.go);
  `query.Attachment.URL`; `gen.ChatAttachment.URL` (mã sinh). Hàm riêng `zalo.retryAfter` xóa, mọi chỗ gọi đã đổi.
- Gói phụ thuộc ngược (go list): `internal/adapters/pancake` chỉ được `cmd/crm` nhập (wire_m4.go, pancake_connect.go);
  `internal/modules/channel` (đổi connect, credentials, health, outcome, token) được mọi adapter, conversation, httpapi,
  cmd/crm nhập — ci-task chọn gói theo `affected.py`; `internal/platform/outcall` (thêm hàm) được các adapter nhập;
  `conversation/internal/inbound`, `conversation/internal/query` (đổi mục đính kèm) được conversation, httpapi nhập.
- Operation OpenAPI bị chạm, oasdiff: không thêm, không đổi operation. Schema `ChatAttachment` thêm trường tùy chọn `url`
  (đọc ra, chỉ khi `status: link`), mô tả `status` thêm giá trị `link`: thay đổi mở rộng, oasdiff không báo phá vỡ
  (cổng oasdiff trong ci-task).
- Chỗ dùng trên màn hình: Hộp chat (`console/src/screens/inbox`): ô chọn nền tảng `PlatformSelect.tsx` + `platform.ts`
  (lọc Page theo nền tảng, mặc định Facebook, lưu trên máy), nhãn kênh theo nền tảng gốc (`inboxRules.ts`), cột
  `PageColumn.tsx`; khung giữa `ConversationView.tsx` + thanh nhãn nhanh `TagBar.tsx` (≤ 10 nhãn; dùng chung hook
  `tagWrite.ts` với `side-panel/TagPicker.tsx`); `AttachmentView.tsx` hiện ảnh, nhãn dán, video từ link (chỉ https), lỗi
  → "đã hết hạn · Mở trên Pancake"; khung phải `side-panel/SidePanel.tsx` 2 tab Thông tin / Tạo đơn.
- Câu sqlc, bảng, pha migration: không câu sqlc mới. Migration `0754_channel_pancake.sql`, pha **mở rộng**: nới ba CHECK
  (`channel_accounts.channel` thêm 'pancake', `token_kind` thêm 'pancake_page', `put_tenant_route` thêm loại
  'pancake_page'; thân hàm giữ từng dòng của 0751). Mục đính kèm trong cột jsonb `conversation.messages.attachments` thêm
  giá trị `status: link` và khóa `url` (không đổi lược đồ). **Số 0754 trùng** với `0754_order_settings_daily_target.sql`
  của nhánh `ui-1612-tong-quan` (Task 700): xem Việc phát hiện thêm.
- Test sẽ chạy: theo `affected.py` của ci-task (gói đổi chạy -race): `internal/adapters/pancake`, `internal/adapters/zalo`,
  `internal/modules/channel/...`, `internal/modules/conversation/...`, `internal/httpapi`, `internal/platform/outcall`,
  `cmd/crm` và gói nhập chúng; console `npm test`, tsc, eslint trong cổng tĩnh.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (outcall: Do, JSONRequest,
  Redact; logging.Secret; channel.Deny/Allow; commands in_doubt), mẫu adapter `internal/adapters/zalo` và `facebook`.
- Dùng lại / viết mới vì: client Pancake dùng `outcall` (gọi, che token), `logging.Secret` cho token, mã hóa token qua
  `channel.StoreCredentials`, tuyến webhook qua `platform.put_tenant_route`, hỏi bù qua lệnh `channel.backfill` có sẵn
  (`BackfillKind`, `enqueueKeyed`, `perAccount`). Đoạn trùng jscpd giữa Pancake và Zalo đã gộp: `outcall.RetryAfter`,
  `channel.RefuseBlocked`; console: hook `tagWrite.ts` cho TagBar + TagPicker, helper `openInbox` trong platform.test.
  Viết mới phần đặc thù Pancake (định dạng tin, upload_contents, reply_comment) vì không adapter nào có.

## Soát thiết kế

5.1 Dữ liệu mới thuộc module channel (tài khoản, token, lịch hỏi) và conversation (mục đính kèm link): đúng chủ.
5.2 Không ghi bảng module khác: adapter chỉ trả sự kiện; channel ghi bảng của channel; inbound ghi messages của conversation.
5.3 Không đọc thẳng bảng module khác: inbound đọc tài khoản qua `channel.Account`.
5.4 Nguyên tử: Connect ghi tuyến → tài khoản → token → audit trong một tx của bên gọi (thứ tự ADR-46 như cũ).
5.5 Việc sau commit: gửi tin, hỏi bù, tải tệp đi qua `commands` (lệnh có trạng thái), không gọi trong tx.
5.6 Gọi ra ngoài: Send trả `in_doubt` khi không chắc đã gửi (`SentState` MaybeSent), không tự gửi lại; đọc (Backfill,
   FetchProfile, HealthCheck) là đọc, chạy lại an toàn.
5.7 Ngữ cảnh shop: `keepLink`, poll, Connect chạy trong `tenancy.WithTenant`/tx tenant; không bảng mới.
5.8 Module không nhập `net/http`: `internal/modules/channel`, `conversation` không nhập; adapter nằm ở `internal/adapters`.
5.9 Đường ghi mới: không có đường HTTP ghi mới (lệnh `crm pancake-connect` chạy một lần ở máy chủ, đường Connect có sẵn).
5.10 Không dùng Valkey cho quyết định.
5.11 Không thư viện mới (chỉ thư viện chuẩn và gói nội bộ).
5.12 Theo mẫu adapter `cfaccess`/`zalo`: adapter + `commands`, lỗi `APIError` + `Classify`.
6.1 Đồng thời: lệnh hỏi bù khóa theo kỳ 15 s (`pancake-poll:<id>:<kỳ>`) qua `enqueueKeyed`; tin trùng bị chống trùng
   theo mã tin ở conversation; `keepLink` ghép chỉ khi mục còn pending (`errNotPending` → không làm gì).
6.2 Gửi lại: khóa lệnh gửi có sẵn của conversation; Pancake trả mã tin = mã trong danh sách tin (đã kiểm API thật).
6.3 Khóa: không thêm khóa nhiều bảng mới.
6.4 Lỗi tạm database: `keepLink` lỗi ghi → `not_sent` để lịch thử lại.
6.5 Mức cách ly: mặc định.
6.6 Việc nền lỗi: lịch thử lại của `commands`; `Classify` chia tạm/vĩnh viễn/hết quyền.
6.7 429: `outcall.RetryAfter` đọc Retry-After vào `APIError.RetryAfter`.
6.8 Tiến trình chết: lệnh gửi về `in_doubt`, hỏi bù chạy lại kỳ sau (cửa sổ 2 phút phủ 8 kỳ).
6.9 Treo: client có thời hạn theo `outcall`; ảnh gửi tải từ `FILES_PUBLIC_BASE_URL`, không theo chuyển hướng.
6.10 Tiền: không áp dụng: không chạm tiền.
6.11 Quy luật luôn đúng: không áp dụng: không chạm vùng tồn kho, tiền, đơn.
6.12 Dữ liệu cá nhân: token là `logging.Secret`, lỗi che token (`Redact`); không log nội dung tin, SĐT.
6.13 Quyền: lệnh nối page chạy ở máy chủ với `--staff-email` (quyền của nhân viên đó); webhook Pancake **tắt** mặc định
   (`Options.WebhookEnabled` false) vì Pancake không ký và IP lấy từ header giả được.

## Giao diện

- Loại: M (mockup `apps/crm/docs/mockups/ux-1612/` các trang `a-tao-don`, `b-thong-tin`, `c-chon-nen-tang`, chủ shop chốt
  16/12; tệp mockup nằm ở thư mục CRM chính, chưa commit — xem Việc phát hiện thêm).
- Việc chính: nhân viên vào Hộp chat để trả lời khách theo từng nền tảng (Facebook, TikTok… qua Pancake), gắn nhãn nhanh,
  xem thông tin khách và lên đơn ở khung phải.
- Bớt: khung phải gộp các khối thành 2 tab Thông tin / Tạo đơn thay vì xếp dọc một cột dài.
- Ảnh trước/sau: chưa chụp trong task này (phiên trước đã xem trên crm-thu); task này chỉ đưa phần đã dựng qua cổng kiểm.
- check-ui: chưa chạy trong task này (cần máy chủ và database chạy; giao cho lượt nghiệm thu giao diện của chủ shop).
- impeccable: chưa chạy trong task này (cùng lý do; ghi ở Việc phát hiện thêm).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Webhook Pancake tách tin, chữ HTML lấy `original_message`, bỏ tin của page, cảm xúc khách thả | `TestSplit`, `TestSplitHTMLFallback`, `TestSplitSkips`, `TestSplitReaction` (`internal/adapters/pancake`) | `CRM_CI_RUNNER=github scripts/agent/ci-task.sh` (toàn bộ test, run 49791954649) | test (1)–(6): success |
| Webhook tắt mặc định (không ký, IP giả được) | `TestVerifySource` | như trên | success |
| Chính sách gửi 24 giờ, chặn read_only/khách chặn | `TestSendPolicy` | như trên | success |
| Gửi chữ, ảnh (upload_contents), trả lời comment; ảnh chỉ từ kho CRM | `TestSend`, `TestSendCommentAndImage` | như trên | success |
| Hỏi bù hội thoại từ mốc | `TestBackfill` | như trên | success |
| Phân loại lỗi tạm/vĩnh viễn, nền tảng theo mã page | `TestClassify`, `TestPlatform` | như trên | success |
| Nối page Pancake (không lệnh subscribe), lịch poll chỉ cho page Pancake | `TestPancake_ConnectAndPoll`, `TestPancake_PollOnlyPancake` (`internal/modules/channel`) | như trên | success |
| Bộ kênh và lịch có pancake | `registry_test.go`, `wire_m4_test.go` (`cmd/crm`) | như trên | success |
| Tệp của kênh không bộ tải → mục `link` giữ URL | `TestInboundAttachment_LinkOnly` (`conversation/internal/inbound`) | như trên | success |
| Zalo sau khi dùng chung `outcall.RetryAfter`, `channel.RefuseBlocked` | test sẵn có của `internal/adapters/zalo` | như trên | success |
| Hộp chat: chọn nền tảng, mặc định, lọc Page; huy hiệu Pancake | `platform.test.tsx` (6 ca) | như trên, job static → console-check | console-check 238 giây, không đỏ |
| Ảnh/nhãn dán/video từ link, link hỏng → hết hạn, chỉ https | `AttachmentView.test.tsx` (2 ca) | như trên | không đỏ |
| Thanh nhãn nhanh ≤ 10, gắn/gỡ, người chỉ xem không thấy | `TagBar.test.tsx` (3 ca) | như trên | không đỏ |
| Khung phải 2 tab Thông tin / Tạo đơn | `SidePanel.test.tsx` ca "ux-1612: hai tab …" | như trên | không đỏ |
| Cổng tĩnh | build, vet, lint, gen-check, sqlc-vet, catalog-check, gitleaks, oasdiff, test-guard | như trên, job static | lượt 1: xanh, jscpd ĐỎ chỉ vì `ProductEdit.test.tsx` có sẵn trên main; lượt 2 sau khi áp bản vá của main: xem dòng dưới |
| Toàn bộ cổng kiểm, bản sẽ commit | toàn bộ test Go (6 phần) + console-check + mọi cổng tĩnh | `CRM_CI_RUNNER=github scripts/agent/ci-task.sh` (run 49796886334) | `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh f17c7fbb…)`; static: success, test (1)–(6): success |
| Mã sinh khớp nguồn | — | `make gen` tại máy, `git status` | không đổi tệp nào |

## Test bị xóa hoặc tắt

(không có) — `wire_m4_test.go`, `registry_test.go` sửa bảng kỳ vọng để có thêm kênh `pancake` và lịch
`channel.pancake_poll`, không bớt ca nào.

## Khác kế hoạch

- `keepLink` áp cho mọi kênh không có `channel.AttachmentDownloader`, không chỉ Pancake: hiện chỉ Facebook có bộ tải, nên
  tệp của Zalo OA và fakechat cũng thành `link` (trước là `failed`, lý do `no_downloader`). Giữ vì Zalo nối thẳng sẽ gỡ
  (chủ shop 15/12) và hiện link vẫn hơn báo lỗi; chủ shop cần biết.

## Việc phát hiện thêm

- Migration 0754 trùng số với nhánh `ui-1612-tong-quan` (Task 700, `0754_order_settings_daily_target.sql`). Nhánh gộp
  sau phải đổi số. crm-thu đã chạy `0754_channel_pancake` (theo bàn giao): nếu đổi số Pancake thì phải xử lý bảng
  goose trên crm-thu. Phiên điều phối quyết.
- jscpd đỏ vì đoạn trùng `console/src/screens/products/ProductEdit.test.tsx` 490–495 / 721–726, có sẵn trên `main`.
  Phiên điều phối đã sửa trên main (commit e4f67eb9, helper `saveOnceBody`); task này áp đúng bản vá đó
  (`git apply`, cùng nội dung với main) để jscpd sạch. Tại máy: `make jscpd` → 0 đoạn trùng; `npx vitest run
  src/screens/products/ProductEdit.test.tsx` → 31 passed.
- Property test `TestClaimProperty_NeverOversellOneClaimPerComment` (gói `conversation/internal/live`) để lại tệp
  `testdata/rapid/…-20261216005821-63337.fail` lúc 00:58 16/12 (một lần chạy đỏ, có thể dưới tải). Không thuộc task;
  tệp đã dời ra ngoài repo, không commit. Cần một task soát (quy luật không bán vượt).
- Mockup hộp chat `docs/mockups/ux-1612/` (a-tao-don, b-thong-tin, c-chon-nen-tang, d-khach-quen, e-cai-dat, ảnh) chưa
  commit ở thư mục CRM chính.
- Giao diện chưa chạy check-ui và impeccable theo `docs/quy-trinh-giao-dien.md`.
- Còn lại của bàn giao: media chiều ra không lưu tệp (chờ chủ shop duyệt tệp yêu cầu), bật webhook khi có khóa theo tenant.

## Reviewer

Kết luận: Bỏ qua: chủ shop 16/12, chỉ test GitHub
