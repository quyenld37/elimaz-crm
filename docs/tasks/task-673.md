# Task 673 — Zalo: kết nối OA bằng OAuth v4 + PKCE, lưu và làm mới token

Kế hoạch: giao việc `../../docs/giao-viec-zalo-oa-0412.md` (chủ shop OK 04/12: "Làm luôn"), mục "Các task" số 2. Loại
việc (quy trình mục 3): A. Dựa trên Task 670, 672, 671 (nhánh này đã gộp task-671 1144c568, gồm cả 670, 672; thứ
tự gộp vào `main`: 670 → 672 → 671 → 673).

Luồng: màn hình gọi `startZaloOAuth` (state hạn 15 phút, gắn người gọi) → trình duyệt mở trang xin quyền của Zalo
(`oauth.zaloapp.com/v4/oa/permission`, có `code_challenge`) → Zalo quay về Callback Url trên ingest
(`/hooks/zalo/oauth`, host không basic auth, cùng tiền tố đã xác thực tên miền) → ingest chuyển trình duyệt (302) về
màn Kênh kèm `code`, `oa_id`, `state` → màn hình gọi `connectZaloOA`: đổi mã (kèm `code_verifier`, header `secret_key`),
đọc OA, nối OA. Token: access 25 giờ, refresh 3 tháng **dùng một lần**; làm mới chỉ qua một lệnh cho mỗi thế hệ token.
Nút "Kết nối Zalo OA" và trang nhận `code` trên màn Kênh là Task 674 (mockup trước); trước khi có màn hình, nối thử
bằng gọi API trực tiếp trên crm-thu.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences):
  - Thêm (channel): `OATokens`, `OAConnector`, `OALogin`, `ConnectOAInput`, `Writer.ConnectOA`, `OAAuthorizeURL`,
    `ExchangeOACode`, `UseOAuthStart`, `StoreOATokens`, `TokenZaloOA`, `TokenRefreshSchedule`, `TokenRefreshKind`,
    `ErrNoRefreshToken`.
  - Đổi hành vi: `StoreCredentials` nhận thêm loại `zalo_oa` (chỗ gọi: `Writer.Connect`, `StoreOATokens`, test);
    `ClearCredentials` xóa cả refresh token và hai mốc (chỗ gọi: hook lệnh unsubscribe, `ReportAuthFailure`… và mới:
    `Writer.Disconnect` với OA Zalo); `Writer.Disconnect` với kênh `zalo` xóa token ngay, không ghi lệnh hủy đăng ký;
    `routeKind` nhận `zalo` → `zalo_oa`; `record` bỏ ghi lệnh khi kind rỗng.
  - `CommandHandlers`, `JobHandlers`, `Schedules` của channel thêm lệnh `command.zalo.refresh_token` và lịch
    `channel.token_refresh` (30 phút, theo tenant) — `checkM4Unique` ở `cmd/crm` kiểm không trùng tên.
  - Adapter `zalo`: thêm `Verifier`, `AuthorizeURL`, `ExchangeCode`, `RefreshToken`, `OAInfo`, `RegisterOAuthCallback`,
    `CallbackPath`.
  - `config.ZaloConfig`: api cần thêm `ZALO_OAUTH_REDIRECT_URL`; ingest đọc `ZALO_OAUTH_CONSOLE_URL` (tùy chọn).
  - Gộp phần trùng với Facebook (jscpd lượt ci đầu báo 10 đoạn): channel `adapterWith[T]` (thay thân `connector`,
    dùng cho `oaConnector`), `connectKind` (kiểm đầu vào chung của `Connect`, `ConnectOA`), `putRoute` (ghi tuyến,
    đổi `ErrRouteTaken` → `ErrPageConnectedElsewhere`); httpapi `startOAuth`, `oauthStartID` (dùng cho
    `StartFacebookOAuth`, `ExchangeFacebookOAuth` và hai đường Zalo; hành vi Facebook giữ nguyên, test Facebook có sẵn
    không sửa); `refreshCommand.Execute` dùng `accountOf` có sẵn. Test: `newCCBase` (httpapi), `newConnEnvFor`
    (channel), `startStateAt` tách từ env có sẵn.
  - Test liệt kê thứ tự lệnh, lịch: `TestWiringCommands` (channel), `TestWireM4_Frame` (`cmd/crm`) thêm lệnh
    `command.zalo.refresh_token` và lịch `channel.token_refresh`.
- Gói phụ thuộc ngược (go list): `internal/modules/channel` (conversation, httpapi, cmd/crm, e2e), `internal/adapters/zalo`
  (cmd/crm, test inbound), `internal/platform/config`, `internal/httpapi`.
- Operation OpenAPI bị chạm, oasdiff: thêm `startZaloOAuth` (POST `/api/v1/channels/zalo/oauth/start`) và `connectZaloOA`
  (POST `/api/v1/channels/zalo/oauth/connect`), cả hai `x-permission: channel.manage`, có `IdempotencyKey`; schema mới
  `ZaloOAuthStart`, `ConnectZaloOARequest`. Không đổi operation cũ. Lỗi dùng mã có sẵn của vùng channel
  (`oauth_state_invalid`, `page_not_accessible`, `page_connected_elsewhere`, `retry_later`), không thêm mã.
- Chỗ dùng trên màn hình: chưa (Task 674). `console/src/api` sinh lại có hai operation mới.
- Câu sqlc, bảng, pha migration: `migrations/0752_channel_zalo_tokens.sql`, pha mở rộng: thêm 4 cột NULL
  (`refresh_enc`, `refresh_kid`, `access_expires_at`, `refresh_expires_at`), nới CHECK `token_kind` thêm `zalo_oa`, chỉ mục
  một phần theo `access_expires_at`, GRANT UPDATE 4 cột. Câu sqlc mới `SetRefreshToken`, `GetRefreshToken`,
  `ListTokenRefreshDue`; sửa `ClearCredentials` (xóa thêm 4 cột).
- Test sẽ chạy: `internal/modules/channel` (mới `TestConnectOA`, `TestTokenRefresh`, `TestTokenRefreshRejected`; toàn bộ
  test cũ vì `Disconnect`, `ClearCredentials`, `StoreCredentials` đổi); `internal/adapters/zalo` (mới `TestAuthorizeURL`,
  `TestExchangeAndRefresh`, `TestOAInfo`, `TestOAuthCallback`); `internal/httpapi` (mới `TestChannelConnect_ZaloOA`);
  `internal/platform/config` (`TestLoad_ZaloChannel` thêm ca); gói phụ thuộc theo ci-task.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: dùng lại phiên đăng nhập của Facebook
  (`channel.StartOAuth`, `CheckOAuthState`, bảng `channel.oauth_sessions`: state 32 byte, chỉ lưu băm, hạn 15 phút, gắn
  người gọi), `StoreCredentials` (access token ở `credential_enc` như token Page), `fieldcrypt` (refresh token, AAD theo
  dòng và cột), bộ chạy lệnh `commands` (một lệnh chỉ một tiến trình chạy, lease, `OnDone` trong tx), `scheduleJob`,
  `enqueueKeyed`, `lockFor`, `degradeAuth`, `outcall.Exchange` (Task 672) cho lời gọi token.
- Dùng lại / viết mới vì:
  - PKCE: `code_verifier` = base64url(HMAC-SHA256(ZALO_APP_SECRET, "zalo-pkce:" + state)), 43 ký tự. Suy từ state nên
    không thêm cột lưu verifier (migration 0401 không cấp sửa cột của dòng start); người chặn được URL quay về (có
    state, code) không tính được verifier khi không có bí mật app.
  - Không dùng `SaveOAuthPages`/`OAuthUserToken` (bước chọn Page): một lần xin quyền của Zalo là đúng một OA. Viết
    `UseOAuthStart` (đánh dấu state đã dùng, một lần thắng) dùng câu `UseOAuthStart` có sẵn.
  - Kết quả lệnh làm mới (cặp token mới) cần đi từ `Execute` sang `OnDone` mà không nằm ở dạng chữ thường trong
    `platform.jobs.result`: mã hóa bằng `fieldcrypt` với AAD (tenant, `platform.jobs`, `result`, mã việc).

## Soát thiết kế

- 5.1 Chủ dữ liệu: token, tài khoản OA, lịch làm mới — channel; bảng `channel.channel_accounts` có sẵn.
- 5.2, 5.3: không ghi bảng module khác (tuyến qua `tenancy.PutRoute`, đọc người bán qua `catalog.DefaultSeller` ở lớp HTTP
  như Facebook).
- 5.4: nối OA (đánh dấu state, tuyến, tài khoản, token, audit, báo hiệu) trong một `WriteTx`.
- 5.6 Gọi ra ngoài: đổi mã, đọc OA ngoài transaction trước `WriteTx` (như Facebook); làm mới token là lệnh `commands`
  ghi bằng lịch trong tx, gọi Zalo ở `Execute` ngoài tx, ghi kết quả ở `OnDone` trong tx đổi lệnh sang done.
- 5.7: bảng có RLS sẵn; câu `ListTokenRefreshDue` chạy trong tx tenant của việc lịch.
- 5.8: module channel không nhập `net/http`; HTTP ở adapter và httpapi.
- 5.9: hai đường ghi có `x-permission: channel.manage` và `IdempotencyKey`.
- 5.11: chỉ thư viện chuẩn.
- 6.1 Đồng thời, **refresh token dùng một lần**: lịch ghi lệnh với khóa chống trùng `<tài khoản>:<mốc hết hạn access
  token hiện tại>` → mỗi thế hệ token tối đa một lệnh dù lịch chạy nhiều lần hay nhiều worker; bộ chạy lệnh giao một
  lệnh cho một worker (lease); `Execute` bỏ qua khi mốc hết hạn đã khác payload (thế hệ đã được làm mới); `OnDone` khóa
  dòng tài khoản (ADR-46 nhóm 3) trước khi ghi. Test `TestTokenRefresh` chạy hai worker cùng lúc, đòi Zalo bị gọi đúng
  một lần.
- 6.2 Gửi lại: `connectZaloOA` có `IdempotencyKey`; state chỉ dùng một lần (`UseOAuthStart` có điều kiện).
- 6.6–6.8 Lỗi, chết giữa chừng: lỗi mạng/không rõ khi làm mới → not_sent, tự chạy lại (gọi lại an toàn: nếu Zalo đã tiêu
  refresh token thì lần sau bị từ chối → degraded, cảnh báo gấp "cần kết nối lại", không có hậu quả kép); Zalo từ chối
  → done kèm cờ từ chối → `degradeAuth` (token_invalid, cảnh báo `channel-auth`). Lease hết hạn → in_doubt → `Lookup`
  trả not_sent (chạy lại an toàn như trên).
- 6.9: mỗi lời gọi Zalo hạn 10 s; lệnh làm mới theo `accountCommandKind` (hạn 30 s, sống 1 giờ).
- 6.12 Bí mật: access, refresh token mã hóa ở database; kết quả lệnh mã hóa; câu lỗi của Zalo bỏ refresh token, code,
  verifier; App Secret chỉ ở header `secret_key` và khóa HMAC, không log; câu trả lời API không có token (test).
- 6.13 Quyền: `channel.manage` (test: thiếu quyền → 403).
- 6.3–6.5, 6.10, 6.11: không khóa nhiều bảng mới, không tiền; không chạm vùng rủi ro cao (`commands`, `fieldcrypt`,
  `tenancy` chỉ được dùng, không sửa).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Địa chỉ xin quyền đúng tham số, code_challenge = base64url(sha256(verifier)), verifier 43 ký tự theo state | `TestAuthorizeURL` | `go test ./internal/adapters/zalo/` | `ok elimaz.com.vn/crm/internal/adapters/zalo 0.463s` |
| Đổi mã, làm mới: form, header secret_key, expires_in chuỗi; Zalo từ chối → lỗi không lộ refresh token; thiếu token → lỗi | `TestExchangeAndRefresh` | như trên | như trên (lần đầu đỏ: câu lỗi của Zalo lặp lại refresh token — đã che) |
| OA đọc cả `oa_id`, `oaid` | `TestOAInfo` | như trên | như trên |
| Callback Url → 302 về màn Kênh chỉ với code, oa_id, state; giá trị lạ 400; chưa đặt → 404 | `TestOAuthCallback` | như trên | như trên |
| Cấu hình: api cần Callback Url; ingest đọc màn Kênh | `TestLoad_ZaloChannel` | `go test ./internal/platform/config/` | `ok elimaz.com.vn/crm/internal/platform/config 0.509s` |
| Nối OA: tài khoản zalo, token zalo_oa, tuyến zalo_oa, refresh mã hóa, không lệnh đăng ký; ngắt xóa token ngay | `TestConnectOA` | ci-task (PostgreSQL thật, từ xa) | XANH, run 47369717353 |
| Một lệnh mỗi thế hệ token; hai worker → Zalo bị gọi một lần; cặp mới lưu; kết quả lệnh không có token chữ thường | `TestTokenRefresh` | như trên | XANH, run 47369717353 |
| Zalo từ chối refresh → degraded token_invalid + một cảnh báo gấp | `TestTokenRefreshRejected` | như trên | XANH, run 47369717353 |
| API: quyền, state một lần, mã bị từ chối 400, OA khác 422, không token trong câu trả lời | `TestChannelConnect_ZaloOA` | như trên | XANH, run 47369717353 |
| Cổng kiểm của task | — | ci-task (từ xa, nhánh đã gộp task-671 1144c568) | `CI-TASK XANH (từ xa trên blacksmith, so với điểm tách nhánh 19a6b027…)`, run 47369717353. Lượt trước đỏ: (1) jscpd + danh sách lệnh/lịch; (2) `TestChannelConnect_*` 6 test: `startOAuth` gộp trả `*url.URL` nên lần ghi chống trùng lưu sai câu trả lời (authorizeUrl rỗng) → sửa: mỗi đường tự dựng câu trả lời |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- Lượt ci 1 đỏ: jscpd (luồng OAuth Zalo trùng Facebook → gộp như mục Ảnh hưởng), `TestWiringCommands`,
  `TestWireM4_Frame` (danh sách lệnh/lịch chưa có phần mới → cập nhật).

- Giao việc ghi Callback Url "xong thì chuyển trình duyệt về màn Kênh": ingest không giữ khóa mã hóa nên không tự đổi mã;
  ingest chỉ chuyển trình duyệt về `ZALO_OAUTH_CONSOLE_URL` kèm tham số, màn hình gọi `connectZaloOA` (cùng cách màn
  hình Facebook gọi exchange). Trang nhận ở màn Kênh là Task 674.
- `RefreshExpiresAt` tính 89 ngày (tài liệu: 3 tháng) để nhắc kết nối lại trước khi hết; chưa có lịch nhắc riêng
  (xem "Việc phát hiện thêm").
- Mã lỗi của endpoint OAuth không có trong bảng mã lỗi chính thức (tài liệu chỉ có lỗi Open API): mọi mã lỗi lạ của
  access_token xếp lớp permanent → làm mới bị coi là từ chối → degraded, cảnh báo. Chốt bằng lỗi thật nếu gặp.

## Việc phát hiện thêm

- Nhắc kết nối lại trước khi refresh token hết hạn 3 tháng (khi OA không có hoạt động làm mới vì lý do nào đó) — hiện chỉ
  có cảnh báo khi làm mới bị từ chối.
- Phần quà sinh nhật trên web (`apps/storefront-*/src/server/birthday/send.ts`) đang tự làm mới mã Zalo của app web;
  CRM là nơi duy nhất giữ mã OA của app "ELIMAZ CRM". Chuyển phần web sang CRM là việc riêng (theo giao việc).

## Reviewer

Kết luận: ## Kết luận: ĐẠT

Reviewer không có phát hiện phải sửa. Ghi chú không bắt buộc (đưa vào "Việc phát hiện thêm"):
- `OnDone` của lệnh làm mới token không kiểm thế hệ (`access_expires_at`): nếu kết nối lại OA đúng lúc lệnh cũ đang chạy, có thể ghi đè cặp token mới hoặc đặt `degraded`. Cửa sổ hẹp, hậu quả là phải kết nối lại.
- Sập tiến trình sau khi Zalo tiêu refresh token nhưng trước `OnDone` thì mất token, tài khoản `degraded` (đã nêu ở mục 6).
