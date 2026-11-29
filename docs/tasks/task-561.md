# Task 561 — U2 Page Facebook: ảnh, loại Page, cờ đã nối CRM khác (rà UI 29/11)

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m5-website-flash-sale.md` (U2 không có trong tệp kế hoạch: rà UI 29/11, bảng đề xuất dòng U2; mockup `docs/mockups/ux-2911/index.html` mục 1, Bước 3 và Bước 4–5, chủ shop đã duyệt). Loại việc (quy trình mục 3): A

Phạm vi: máy chủ trả thêm cho mỗi Page trong danh sách chọn (exchange) ảnh đại diện (`pictureUrl`), loại Page (`category`), cờ đã nối với shop khác (`connectedElsewhere`); tài khoản kênh đã nối có `pictureUrl`. Màn hình vẽ thẻ Page là việc của M1 (không làm ở đây).

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (thêm trường, không đổi tên/chữ ký; đếm bằng grep tên kiểu): `channel.PageInfo` + `PictureURL`, `Category` (24 chỗ dùng; dựng bằng tên trường nên không gãy); `channel.ChannelAccount` + `PictureURL`; `channel.ConnectInput` + `PictureURL` (7 chỗ); hàm mới `channel.PagesConnectedElsewhere`; hàm mới `tenancy.RouteOwners`; `channeltest.FakePage` + `PictureURL`, `Category` (8 chỗ); `fakegraph.Page` + `PictureURL`, `Category` (15 chỗ). `oauthPage(p)` (đổi kiểu trực tiếp) đổi sang dựng tường minh vì PageInfo có thêm trường (ảnh, loại không lưu vào phiên).
- Gói phụ thuộc ngược (go list): 19 gói nhập `internal/modules/channel` (thêm trường không làm gãy); `tenancy` chỉ thêm hàm.
- Operation OpenAPI bị chạm, oasdiff: `exchangeFacebookOAuth` (schema `FacebookPageOption` thêm `pictureUrl`, `category` tùy chọn, `connectedElsewhere` bắt buộc ở câu trả lời — không phá vỡ); mọi operation trả `ChannelAccount` (list, connect, đổi chế độ…) thêm `pictureUrl` tùy chọn.
- Chỗ dùng trên màn hình: `console/src/screens/kenh/FacebookCallback.tsx` (+ test) dùng `FacebookPageOption`; chỉ mã sinh `console/src/api/**` đổi, fixture test thêm `connectedElsewhere` nếu tsc đòi. Vẽ ảnh/loại/cờ: M1.
- Câu sqlc, bảng, pha migration: `queries/channel/accounts.sql` (GetAccount, LockAccount, GetAccountByExternal, ListAccounts thêm cột `picture_url`; UpsertAccount ghi `picture_url`); `queries/platform/tenant_routes.sql` thêm `ListTenantRouteOwners` (chỉ đọc, bảng không RLS). Migration `0544_channel_page_picture.sql` pha MỞ RỘNG: một cột NULL `channel.channel_accounts.picture_url text` có CHECK độ dài ≤ 2048, GRANT UPDATE cột; view `channel_accounts_v` không đổi (module khác không cần ảnh).
- Test sẽ chạy (khớp mã): `internal/testkit/fakegraph` TestServer_AccountsPictureCategory (mới); `internal/adapters/facebook` TestListPages_PictureCategory (mới, gồm mọi ca URL ảnh bị bỏ), TestPageToken_TasksFromAccounts (sửa: fields node Page thêm picture); `internal/platform/tenancy` TestRouteOwners (mới); `internal/modules/channel` TestConnect_Picture, TestPagesConnectedElsewhere (mới); `internal/httpapi` TestChannelConnect_ExchangeConnectedElsewhere (mới), TestChannelConnect_Exchange, TestChannelConnect_Page (sửa: thêm kiểm ảnh, loại, cờ); console FacebookCallback.test.tsx (fixture thêm connectedElsewhere) + tsc. Tệp mã đổi ngoài các tệp trên: `internal/httpapi/handlers_channel.go` (channelAccountOut thêm pictureUrl), `handlers_channel_connect.go` (exchange, connect), `internal/modules/channel/{types,accounts,connect,oauth,adapter}.go`, `channeltest/connector.go`; `docs/danh-muc-dung-chung.md` sinh lại (make catalog).

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` mục tenancy (Resolve, ResolveTx, PutRoute), grep "tenant_routes", "picture", "avatar", "AttachmentHosts", "checkURL".
- Dùng lại / viết mới vì: dùng lại `downloader.checkURL` của adapter (chỉ https, không user:pass, không IP, tên máy thuộc `AttachmentHosts` = fbcdn.net, fbsbx.com, facebook.com) để kiểm URL ảnh; dùng lại `eachAccount` (me/accounts theo trang). `tenancy.RouteOwners` viết mới vì `ResolveTx` một khóa mỗi câu, danh sách tới 1 000 Page cần một câu `= ANY(...)`; giống `ResolveTx` về việc (đọc tuyến) nên đặt cạnh nó trong `routes.go`. Ảnh đại diện khách (Task 155) tải về kho tệp qua lệnh nền: không dùng cho ảnh Page (xem Quyết định QĐ-561-1).

## Soát thiết kế

Khớp kiến trúc (5.x):
- 5.1 Chủ dữ liệu: ảnh Page thuộc module channel (bảng `channel.channel_accounts`); tuyến webhook thuộc platform/tenancy, chỉ đọc qua hàm của tenancy.
- 5.2 Không ghi bảng module khác: chỉ ghi `channel.channel_accounts` qua Writer.Connect sẵn có.
- 5.3 Đọc module khác qua view: `platform.tenant_routes` đọc qua `tenancy.RouteOwners` (public API của tenancy, như ResolveTx), không qua store của channel.
- 5.4 Nguyên tử: ảnh ghi cùng câu UpsertAccount trong tx của Connect.
- 5.5 Việc sau commit: không áp dụng (không thêm sự kiện, lệnh).
- 5.6 Gọi ra ngoài: chỉ là trường thêm vào hai lời gọi đọc sẵn có (me/accounts, {page-id}) ngoài transaction; không lệnh gửi mới.
- 5.7 Ngữ cảnh shop: `PagesConnectedElsewhere` chạy trong tx tenant của handler (refusableWrite); bảng tenant_routes không RLS, so `tenant_id` với tenant người gọi. Cột mới trên bảng có RLS sẵn.
- 5.8 Nghiệp vụ không biết HTTP: module channel không nhập net/http; kiểm URL ở adapter.
- 5.9 Đường ghi: không thêm đường ghi; exchange, connect đã có khóa chống trùng và quyền.
- 5.10 Valkey: không áp dụng.
- 5.11 Thư viện: không thêm.
- 5.12 Theo module mẫu: migration theo mẫu 0709 (cột NULL + GRANT UPDATE cột).

Đúng khi chạy đồng thời (6.x):
- 6.1 Hai yêu cầu cùng lúc: UpsertAccount sẵn ON CONFLICT; cờ connectedElsewhere chỉ là gợi ý lúc đọc — Connect vẫn chặn bằng put_tenant_route (23505 → 409), nên đua giữa đọc cờ và nối không sai.
- 6.2 Gửi lại: không đổi (idempotency sẵn có của exchange, connect).
- 6.3 Thứ tự khóa: RouteOwners chỉ SELECT, không khóa; Connect giữ thứ tự ADR-46 (tuyến nhóm 1 → tài khoản nhóm 3).
- 6.4, 6.5: không đổi (refusableWrite/WriteTx sẵn có).
- 6.6–6.8: không áp dụng (không việc nền mới).
- 6.9: một câu SELECT ANY trên khóa chính (kind, external_key), ≤ 1 000 khóa.
- 6.10 Tiền: không áp dụng.
- 6.11 Quy luật: không vùng tiền/tồn; tenancy là vùng rủi ro cao nhưng chỉ thêm hàm đọc, test trên PostgreSQL thật.
- 6.12 Dữ liệu cá nhân: URL ảnh Page (CDN công khai của Meta, không token) không phải dữ liệu cá nhân khách; không log. Kiểm URL không có `access_token`, không có thông tin đăng nhập, chỉ tên máy Meta, ≤ 2048 ký tự; sai → bỏ ảnh.
- 6.13 Quyền: exchange, connect, list tài khoản giữ quyền cũ (channel.manage, conversation.read); cờ connectedElsewhere không lộ shop nào giữ Page (chỉ true/false), đúng thông tin đã lộ qua 409 page_connected_elsewhere.

## Quyết định thay chủ shop

- **QĐ-561-1 — Ảnh Page lưu URL CDN của Meta, không tải về kho tệp.** Lấy `picture.width(128).height(128){url}` (me/accounts cho danh sách chọn; `{page-id}` lúc nối cho tài khoản), adapter chỉ nhận URL https thuộc máy của Meta (`AttachmentHosts`), không có user:pass, không có tham số `access_token`, ≤ 2048 ký tự; sai → không có ảnh (màn hình vẽ chữ viết tắt). Lưu vào cột `picture_url`, làm mới mỗi lần nối lại. Vì sao: URL CDN không chứa token, ảnh 128 px nhỏ; tải về kho tệp cần mục đích tệp mới, lệnh nền, dọn tệp, đường phục vụ ảnh riêng — quá phạm vi "việc nhỏ ở bộ nối" mockup ghi. Phương án khác: tải về bucket private như ảnh khách (Task 155) — dễ chuyển sau vì chỉ đổi nguồn của `pictureUrl`. Hệ quả: URL CDN có hạn (vài tuần) → ảnh có thể hỏng tới lần nối lại; màn hình M1 phải có ảnh dự phòng khi ảnh lỗi (ghi ở Việc phát hiện thêm).
- **QĐ-561-2 — "Đã nối CRM khác" = Page đã là tuyến webhook của shop khác trên CRM này** (`platform.tenant_routes`, đúng điều kiện Connect trả 409 `page_connected_elsewhere`). Không hỏi Meta Page có đăng ký app khác (cần token từng Page, N lời gọi). Tuyến giữ cả sau khi shop kia ngắt (giữ tin tới sau), nên cờ vẫn true — khớp với Connect vẫn từ chối.
- **QĐ-561-3 — Loại Page trả nguyên chuỗi `category` của Meta** (tiếng Anh, vd "Clothing (Brand)"); không tự dịch.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Máy giả Graph trả category, picture{data{url}} chỉ khi fields hỏi (me/accounts và node Page) | `TestServer_AccountsPictureCategory` | `go test -count=1 -run '^(TestServer_AccountsPictureCategory\|TestServer_PageNodeHasNoTasks\|TestServer_MeAccountsPaging)$' ./internal/testkit/fakegraph/` | `ok … fakegraph 0.497s` |
| Adapter hỏi `id,name,tasks,category,picture.width(128).height(128){url}`; trả ảnh, loại; bỏ ảnh http, máy lạ, IP, user:pass, có access_token, > 2048, URL hỏng, tên máy chỉ trùng đuôi chuỗi (`notfbcdn.net`); PageToken đọc ảnh trên node Page | `TestListPages_PictureCategory`, `TestPageToken_TasksFromAccounts` (fields node mới) | `go test -count=1 -run '^(TestListPages_PictureCategory\|TestPageToken_TasksFromAccounts\|TestPageToken_IntegrationErrors)$' ./internal/adapters/facebook/` | `ok … facebook 0.490s` |
| Một câu đọc tenant nhiều khóa; khóa chưa tuyến, khác loại không có; rỗng → map rỗng | `TestRouteOwners` | `go test -count=1 -run '^TestRouteOwners$' ./internal/platform/tenancy/` | `ok … tenancy 0.730s` |
| Cờ nối nơi khác: chỉ Page có tuyến của shop khác; kênh lạ → ErrNoConnector | `TestPagesConnectedElsewhere` | `go test -count=1 -run '^(TestConnect_Picture\|TestPagesConnectedElsewhere\|TestConnect_NewPage\|TestConnect_Reconnect)$' ./internal/modules/channel/` | `ok … channel 2.400s` |
| Ảnh lưu lúc nối, đổi khi nối lại, nối lại không ảnh → NULL | `TestConnect_Picture` | như trên | như trên |
| exchange trả pictureUrl, category, connectedElsewhere (false khi Page không ảnh/chưa nối); Page của shop B → true, của chính shop → false; connect trả pictureUrl; không lộ token | `TestChannelConnect_Exchange`, `TestChannelConnect_ExchangeConnectedElsewhere`, `TestChannelConnect_Page` | `go test -count=1 -run '^(TestChannelConnect_Exchange\|TestChannelConnect_ExchangeConnectedElsewhere\|TestChannelConnect_Page)$' ./internal/httpapi/` | đỏ trước khi sửa handler (`connectedElsewhere = map[1001:false 1002:false]`, Page 1 thiếu pictureUrl); sau: `ok … httpapi 1.456s` |
| Màn hình còn đúng với hợp đồng mới (mock có connectedElsewhere) | `FacebookCallback.test.tsx` (6 ca) | `cd console && npx tsc --noEmit && npx vitest run src/screens/kenh/FacebookCallback.test.tsx` | tsc sạch; `Tests 6 passed (6)` |
| Cổng tĩnh + test ALL (đổi testkit) | ci-task | `ci-task.sh` (cổng kiểm của task) | lần 1 đỏ cổng tĩnh (nolintlint, wrapcheck ở test, prettier fixture) — đã sửa; lần 2: `REMOTE-TEST XANH https://github.com/quyenld37/elimaz-crm/actions/runs/46229380749`, `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh fef3c14e…)` |

Ghi chú: lượt ci-task đầu bị dừng ở máy vì hạn 10 phút của lệnh nền, run từ xa 46228079411 vẫn chạy hết (6 phần test xanh, cổng tĩnh đỏ ba lỗi trên).

## E2E viết sẵn, chưa chạy

(không có: kế hoạch không có e2e cho U2; đủ ca ở test gói adapter, channel, httpapi)

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

- U2 không có mục trong tệp kế hoạch M5; phạm vi lấy từ bảng đề xuất rà UI 29/11 (dòng U2) và mockup ux-2911 mục 1.
- Fixture `console/src/screens/kenh/FacebookCallback.test.tsx` thêm `connectedElsewhere: false` cho khớp hợp đồng mới (mock khớp máy chủ thật); màn hình không đổi.

## Việc phát hiện thêm

- Ảnh Page trên tài khoản kênh chỉ làm mới khi nối lại; URL CDN của Meta có hạn (tham số `oe`, vài tuần). Có thể làm mới trong kiểm sức khỏe định kỳ (`HealthCheck` đã đọc `{page-id}`, thêm trường `picture`) — việc riêng, chạm lịch sức khỏe.
- M1 (màn Kênh kết nối): thẻ Page vẽ `pictureUrl` với `referrerPolicy="no-referrer"`, ảnh lỗi/không có → chữ viết tắt; `connectedElsewhere` → thẻ xếp dưới, không chọn được, câu "Đang nối với một CRM khác."; `category` hiện nguyên chuỗi.

## Reviewer

Kết luận: ĐẠT (agent reviewer, lần 1, trên phần đã stage 45 tệp sau khi gộp main — main không có gì mới).

- Phát hiện phải sửa: không có.
- Đã kiểm: URL ảnh kiểm ở adapter (≤ 2048, đọc được, không access_token, `checkURL`: https, không user:pass, không IP, máy thuộc AttachmentHosts; `notfbcdn.net` bị loại); CHECK độ dài ở database; quyền cột `picture_url`; cờ connectedElsewhere chỉ true/false; nối lại không ảnh → NULL; mã sinh không sửa tay; không test bị tắt/nới.
- Ghi chú không bắt buộc: `pictureURL` ở httpapi trùng tên với phương thức adapter (khác gói, khác việc) — giữ.
