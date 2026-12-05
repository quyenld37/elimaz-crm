# Task 671 — Zalo: adapter kênh Zalo OA

Kế hoạch: giao việc `../../docs/giao-viec-zalo-oa-0412.md` (chủ shop OK 04/12: "Làm luôn"), mục "Các task" số 1. Loại
việc (quy trình mục 3): A. Dựa trên Task 670 (trang xác thực tên miền) và Task 672 (phần gọi HTTP chung, tách ra vì
jscpd báo 9 đoạn trùng với adapter Facebook ở lượt ci đầu); hai nhánh đó gộp vào nhánh này trước khi commit.

Adapter `internal/adapters/zalo` hiện thực `channel.MessagingAdapter` (+ `ProfileFetcher`, `HistoryFetcher`) và các chỗ
lõi để một kênh thứ hai chạy được: migration nhận kênh `zalo` và tuyến `zalo_oa`; khách mới từ Zalo có danh tính
`zalo_uid` (phạm vi mã OA), tên tạm "Khách Zalo"; echo tin CRM gửi khớp theo `ZALO_APP_ID`; chính sách gửi có mốc hết
miễn phí `FreeUntil` (API: `sendPolicy.freeUntil`, trường tùy chọn mới); không canh "webhook im lặng" cho OA Zalo. Kết
nối OA (OAuth v4 + PKCE, lưu và làm mới token) là Task 673; màn hình là Task 674.

Nguồn sự thật về API: docs.zaloplatforms.com/docs/OA (bộ tài liệu đang hoạt động; trang developers.zalo.me chỉ còn menu).

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): chỉ thêm, không đổi ký hiệu cũ.
  - `channel.SendPolicy.FreeUntil` (trường mới); `sendPolicyOut` (`internal/httpapi/conversation_detail.go`) ghi ra
    `freeUntil`. Lượt ci đầu thêm giá trị enum `paid` vào `SendMode`: oasdiff coi là phá vỡ (response-property-enum-
    value-added, 4 operation hội thoại) nên đổi sang trường tùy chọn, không cần duyệt.
  - `config.ZaloConfig` thêm `Enabled`, `AppID`, `AppSecret`, `OASecretKey`, `OAuthRedirectURL` (Task 673 đọc),
    `OpenAPIBaseURL`, `OAuthBaseURL`.
  - Gói mới `internal/adapters/zalo`: `Channel`, `New`, `Options`, `Client`, `APIError`, `Classify`, `Reason`, `Sign`,
    `Key`, `RouteKind`, `SignatureHeader`, `Adapter`.
  - `customer.FindOrCreateByIdentity` nhận thêm loại `zalo_uid` (2 chỗ gọi: inbound `customerFor`, `send/private_reply.go`
    — chỗ thứ hai vẫn chỉ gửi `fb_psid`).
  - Hàm không xuất ra ngoài: `inbound.NewHandler` (app id theo nguồn), `customerFor`, `identityLabel` (mới),
    `channel.runSilence`.
- Gói phụ thuộc ngược (go list): `internal/modules/channel` (nhiều gói M4 nhập), `internal/modules/customer`,
  `internal/modules/conversation/...`, `internal/platform/config` (109 tệp), `internal/httpapi/gen`, `cmd/crm`.
- Operation OpenAPI bị chạm, oasdiff: schema `SendPolicy` thêm thuộc tính tùy chọn `freeUntil` (phía trả về, không phá
  vỡ): `getConversation`, `assignConversation`, `claimConversation`, `setConversationStatus`. Không thêm, bớt operation.
- Chỗ dùng trên màn hình: `console/src/api/types.gen.ts` sinh lại (thêm `freeUntil`). Màn hình chưa vẽ gì: Task 674
  (mockup trước).
- Câu sqlc, bảng, pha migration: `migrations/0751_channel_zalo.sql`, pha mở rộng: nới CHECK `channel_accounts.channel`
  thêm `zalo`; thay thân `platform.put_tenant_route` (bản 0412) chỉ thêm loại `zalo_oa`. Không câu sqlc mới.
- Test sẽ chạy: `internal/adapters/zalo` (mới: `TestContract`, `TestSplit_*`, `TestVerifySignature`, `TestSendPolicy`,
  `TestSend_*`, `TestFetchProfile`, `TestFetchHistory`, `TestHealthCheck`); `internal/platform/config`
  (`TestLoad_ZaloChannel` mới); `internal/modules/customer` (`TestFindOrCreateByIdentityZalo` mới);
  `internal/modules/channel` (`TestSilence` thêm ca "Zalo OA"); `internal/modules/conversation/internal/inbound`
  (`TestZaloInbound` mới, `env_test.go` thêm tùy chọn `withZalo`); gói phụ thuộc theo ci-task.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `urlerr.Strip` (bỏ URL khỏi lỗi mạng),
  `observability.ScrubMessage`, `metrics.Registry`, `logging.Secret`, `channeltest.RunContract` (bộ contract chung),
  `testkit.ChannelAccount`. Không có client HTTP chung cho adapter kênh (mỗi adapter tự có, theo luật (n)).
- Dùng lại / viết mới vì: client Zalo dùng `internal/platform/outcall` (Task 672: gửi một lần, phân biệt chưa gửi/có
  thể đã gửi, dựng yêu cầu JSON, che token, nhãn lỗi, mặc định đồng hồ/log/http) và `channel.Allow`, `Deny`,
  `OutcomeOf`; phần còn lại viết mới theo khuôn client Graph của Facebook (`facebook/client.go`: hạn 10 s,
  phân biệt chưa gửi/có thể đã gửi bằng `httptrace`, không tự gửi lại). Không gộp với Facebook: khác vỏ trả lời
  (`{error, message, data}` so với `{error:{code}}`), khác cách gửi token (header `access_token` so với Bearer +
  `appsecret_proof`), khác bảng mã lỗi, và hai adapter đổi theo hai bên khác nhau (luật "cùng lý do thay đổi"). jscpd
  không còn đoạn trùng mới (chạy `jscpd … --fail-on-new-clones=0 .` trên cả repo).
- Ghép echo tới trước kết quả gửi: dùng sẵn `DeleteUnmatchedEcho` (Q23): tin OA gửi qua API mang `EchoAppID` =
  `ZALO_APP_ID` nên thành `own_echo_unmatched` và được gộp khi lệnh gửi ghi mã.

## Soát thiết kế

- 5.1 Chủ dữ liệu: tài khoản kênh, tuyến — channel; tin, hội thoại — conversation; danh tính — customer. Không bảng mới.
- 5.2, 5.3: không ghi bảng module khác; conversation gọi `customer.Writer.FindOrCreateByIdentity` (public API).
- 5.4, 5.5: giữ nguyên đường vào của M4 (một tx cho mỗi sự kiện); không thêm sự kiện nội bộ.
- 5.6 Gọi ra ngoài: gửi tin đi qua lệnh `command.fb.send_message` có sẵn (adapter Zalo chỉ hiện thực `Send`); không chắc
  đã gửi (lỗi mạng sau khi ghi, -200, 5xx) → `unknown` → `in_doubt`, không tự gửi lại.
- 5.7 Tenant: tuyến `zalo_oa` qua `platform.put_tenant_route` (SECURITY DEFINER sẵn có); không bảng mới.
- 5.8: `net/http` chỉ ở adapter; module channel chỉ thêm hằng `channelZalo` và một điều kiện.
- 5.9: không đường ghi API mới.
- 5.10: không Valkey.
- 5.11: không thư viện mới (chỉ thư viện chuẩn).
- 5.12: theo adapter Facebook và kênh giả (cấu trúc tệp, contract test).
- 6.1, 6.2 Đồng thời, gửi lại: sự kiện webhook chống trùng bằng `DedupeKey` `zalo:<loại>:<mã tin>`; lịch sử dùng cùng khóa
  với webhook nên tin đã về không ghi lại; tin chèn `ON CONFLICT` theo mã ngoài như Facebook.
- 6.3–6.5: không khóa mới.
- 6.6–6.8: lỗi tạm theo lịch thử lại có sẵn của lệnh; `-32`/429 → `not_sent` kèm chờ (Retry-After, tối thiểu 60 s).
- 6.9: mỗi lời gọi Zalo hạn 10 s.
- 6.10: không tiền.
- 6.11: không vùng rủi ro cao (không chạm `tenancy`, `queue`, `commands`, `webhooks`).
- 6.12 Dữ liệu cá nhân: chữ tin, mã khách không vào log; client chỉ ghi nhãn đường dẫn (không query `data` chứa mã
  khách), mã lỗi; lỗi đã bỏ token (`redactToken`) và qua `ScrubMessage`. Hồ sơ khách: không đọc `shared_info` (SĐT, địa
  chỉ) ở task này.
- 6.13 Quyền: không đổi.
- Chữ ký webhook: theo tài liệu `mac = sha256(appId + data + timeStamp + OAsecretKey)`. Chưa xác nhận từ tài liệu: mã hóa
  đầu ra, tiền tố `mac=`, `timeStamp` là trường `timestamp` của thân. Adapter nhận hex (hoa/thường) hoặc base64 của
  cùng một băm, có hay không tiền tố — không nới độ an toàn (vẫn cần đúng bí mật). Chốt bằng tin thật trên crm-thu
  (xem "Khác kế hoạch").

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Adapter qua bộ contract chung (tách, chống trùng, loại lạ, chữ ký, cửa sổ, gửi 4 kết quả, phân lớp lỗi) | `TestContract` | `go test ./internal/adapters/zalo/` | `ok elimaz.com.vn/crm/internal/adapters/zalo 0.473s` |
| Tin khách, tin OA (API → app CRM; OA Manager → rỗng), đã nhận, đã xem, cảm xúc; follow vào Skipped; gói hỏng lỗi | `TestSplit_UserSend`, `TestSplit_OASend`, `TestSplit_Bad` | như trên | như trên |
| Chữ ký hex/base64/`mac=`; sai bí mật, sai timestamp, thiếu header, chưa có OA Secret Key → sai | `TestVerifySignature` | như trên | như trên |
| < 48 giờ standard tới 7 ngày + FreeUntil 48 giờ; 48 giờ–7 ngày standard, không FreeUntil; ≥ 7 ngày, chưa nhắn → window_closed; chỉ xem, chặn, comment → từ chối | `TestSendPolicy` | như trên | như trên |
| Thân tin chữ, tin ảnh đúng mẫu; lệnh sai không gọi Zalo; token hỏng → no_permission + lỗi auth | `TestSend_Body`, `TestSend_Rejected` | như trên | như trên |
| Hồ sơ, lịch sử (≤ 10 tin, theo giờ, src 0/1), kiểm sức khỏe | `TestFetchProfile`, `TestFetchHistory`, `TestHealthCheck` | như trên | như trên |
| Cấu hình Zalo bật theo vai trò, biến bắt buộc, sai dạng | `TestLoad_ZaloChannel` | `go test ./internal/platform/config/` | `ok elimaz.com.vn/crm/internal/platform/config 0.366s` |
| Khách nhắn OA → hội thoại, khách `zalo_uid` "Khách Zalo"; tin CRM qua API → own_echo_unmatched; tin OA Manager → page_external; giao lại không thêm | `TestZaloInbound` | `scripts/agent/ci-task.sh` (PostgreSQL thật, từ xa) | XANH, run 47362085813 (lần 1 đỏ: test đọc nhầm bảng `customer.identities`, sửa `customer.customer_identities`) |
| Danh tính zalo_uid tìm-hoặc-tạo, khác fb_psid cùng mã | `TestFindOrCreateByIdentityZalo` | như trên | XANH, run 47362085813 |
| OA Zalo không bị cảnh báo im lặng | `TestSilence/Zalo_OA,_20:00,_40_phút` | như trên | XANH, run 47362085813 |
| Cổng kiểm của task | — | ci-task (từ xa) | `CI-TASK XANH (từ xa trên blacksmith, so với điểm tách nhánh 19a6b027…)`, run 47362085813; sau khi gộp task-670, task-672 (a7ce9c1d) vào nhánh: XANH run 47366428116. Lượt trước đỏ: lint, jscpd 9 đoạn trùng (→ Task 672), oasdiff enum `paid` (→ `freeUntil`), catalog-check |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Giao việc ghi "Backfill/FetchHistory qua v2.0/oa/conversation và listrecentchat". `Backfill` trả rỗng: Zalo không có
  API đọc sự kiện theo mốc thời gian cho cả OA (`listrecentchat` chỉ trả tin cuối mỗi hội thoại, không có mốc, tối đa 10).
  `FetchHistory` dùng `v2.0/oa/conversation`.
- `FetchProfile` chưa ghép khách theo `shared_info.phone`: ghép theo SĐT cần quyết định cách gộp hồ sơ (module customer),
  để task riêng (xem "Việc phát hiện thêm").
- Chưa xác nhận từ tài liệu (chốt bằng sự kiện thật trên crm-thu sau Task 673): công thức chữ ký (mã hóa, tiền tố),
  chiều sender/recipient của `user_seen_message` (adapter coi sender là OA như `user_received_message`; sai chiều thì
  tuyến không khớp và sự kiện bị bỏ, không hại), tên sự kiện gif (`user_send_gif` không có trong danh sách).

## Việc phát hiện thêm

- Ảnh, tệp khách gửi qua Zalo: adapter chưa hiện thực `AttachmentDownloader` (chưa có danh sách máy chủ tệp chính thức
  của Zalo để chặn SSRF). Tin vẫn vào CRM, tệp ở trạng thái chưa tải. Cần task riêng (tách bộ tải an toàn của Facebook
  sang `internal/platform` hoặc làm bản cho Zalo với danh sách máy chủ chốt bằng tin thật).
- Ghép khách Zalo với khách có sẵn theo SĐT khách chia sẻ (`shared_info.phone`).
- Phần quà sinh nhật trên web (`apps/storefront-*/src/server/birthday/send.ts`) tự làm mới mã Zalo; chuyển sang CRM là
  việc riêng (theo giao việc).
- Danh tính `zalo_uid` do chat tạo vẫn gỡ được bằng tay (`identity.go:115` chỉ chặn `fb_psid`, `web_account`); gỡ thì
  tin sau tạo khách mới. Cân nhắc chặn như `fb_psid` khi phạm vi khác rỗng.
- **Chữ ký webhook Zalo đã xác nhận với yêu cầu thật có ký** (crm-thu 04/12 17:19:50Z, nút Kiểm tra của Zalo, không còn
  lớp trả 200 tạm): gateway ghi `status=200`, user-agent `ZaloWebhook`, có `x-zevent-signature`; hai POST không ký lúc
  17:19:32Z, 17:19:35Z nhận 401 `bad_signature`. Dạng header (đọc từ `platform.webhook_deliveries.headers`, chỉ độ dài
  và bộ ký tự, không đọc giá trị): `mac=` + 64 ký tự hex thường, tức `mac=` + hex(sha256(appId + thân + timestamp +
  OA Secret Key)). Có thể thu hẹp `VerifySignature` về đúng dạng này (task riêng; hiện nhận cả hex hoa và base64).
  Ingest không ghi dạng nào khớp vào log.
- Thân yêu cầu Kiểm tra là `user_send_text` (281 byte); `webhook.split` xong một lượt, không sinh việc `inbound.zalo`
  (sự kiện thử bị bỏ qua, không tạo hội thoại).

## Reviewer

Kết luận: ĐẠT

## Kết luận: ĐẠT

Reviewer đọc `git diff --cached` (45 tệp), không có phát hiện phải sửa. Ảnh hưởng và bảng bằng chứng khớp mã thật;
migration 0751 chỉ ở pha mở rộng (không DROP/RENAME/SET NOT NULL), thân `put_tenant_route` khớp 0412 và chỉ thêm
`zalo_oa`. Không có test bị bỏ qua. Ghi chú: reviewer không tự chạy test (kết quả XANH lấy từ bảng bằng chứng, ci-task
blacksmith run 47366428116); chưa đọc test cho ca `FetchHistory` tin OA thành echo `page_external`; `VerifySignature`
nhận nhiều dạng mã hóa chờ chốt bằng tin thật (đã ghi ở "Khác kế hoạch").
