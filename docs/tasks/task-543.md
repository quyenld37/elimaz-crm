# Task 543 — Facebook: lấy quyền Page (tasks) từ me/accounts, không từ node Page

Kế hoạch: lỗi thật ngoài tệp PLAN (Task 181, bài thử Meta thật trên bản thử), nền là kế hoạch M4 `../../docs/superpowers/plans/2026-11-18-crm-m4-chat-facebook-live.md` (Task 149 kết nối Page, Task 145 contract adapter). Loại việc (quy trình mục 3): A (sửa lỗi).

Lỗi: `facebook.PageToken` gọi `GET /{page-id}?fields=access_token,name,tasks`; trường `tasks` không có trên node Page (Graph trả `(#100) Tried accessing nonexisting field (tasks)`), lỗi 100 bị xếp permanent → `refused` → 422 `page_not_accessible`. `tasks` chỉ có trên cạnh `me/accounts`.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): `facebook.(*Channel).PageToken` (chữ ký giữ nguyên, đổi cách gọi Graph; gọi qua interface `channel.Connector` ở `channel.FetchPageToken` — 1 chỗ, và `fetch_test.go` — 1 chỗ); `facebook.(*Channel).ListPages` (chữ ký giữ, tách vòng đọc `me/accounts` thành hàm riêng dùng chung với PageToken; gọi ở `channel.ExchangeCode` — 1 chỗ, `fetch_test.go` — 1 chỗ). Mới: `channel.ErrConnectRequestInvalid` (sentinel), `channeltest.ConnectHarness` (interface tùy chọn của bộ contract), `channeltest.ErrConnectRequestInvalid` (lỗi giả, lớp permanent trong `ConnectorAdapter.ClassifyError`). Máy giả `fakegraph`: node Page hỏi `tasks` → lỗi 100 như Graph thật; `me/accounts` theo trang (`limit`, `after`). Không đổi kiểu xuất nào khác.
- Gói phụ thuộc ngược (go list): fakegraph ← adapters/facebook, testkit/fbtest, testkit/livetest, tools/fakegraph, channeltest, cmd/crm (qua facebook) và test của conversation/*, channel, httpapi, tests/e2e (channel_silence, live_flow — không đi đường kết nối Page). channel (sentinel mới) ← httpapi.
- Operation OpenAPI bị chạm, oasdiff: không đổi hợp đồng. `connectFacebookPage`, `exchangeFacebookOAuth` vẫn trả mã cũ; lỗi tích hợp mới (Meta báo CRM gọi sai) không có dòng ánh xạ → 500 `internal` (mã đã có trong x-error-codes), log một lần ở mép HTTP.
- Chỗ dùng trên màn hình: không đổi (màn hình nối Page đã có câu cho `internal`).
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: `go test -run` các test sửa/thêm ở `internal/adapters/facebook` (TestContract/connect, TestConnector, TestPageToken_*), `internal/testkit/fakegraph` (TestServer_PageTokenWithTasks đổi thành TestServer_PageNodeHasNoTasks, TestServer_MeAccountsPaging), `internal/modules/channel` (TestConnector_Classify, thêm ca lỗi tích hợp), `internal/httpapi` (TestChannelConnect_Page, ca lỗi tích hợp → 500). Cả gói do ci-task chạy.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` chỉ có `internal/platform/*` — không có gì về Graph. Tìm "me/accounts", "paging", "cursors" trong `internal/adapters/facebook`: vòng phân trang `me/accounts` đã có trong `ListPages`; phân trang comment live ở `live_poll.go` (cạnh khác, kiểu trả khác).
- Dùng lại / viết mới vì: dùng lại vòng `me/accounts` của `ListPages` bằng cách tách thành `eachAccount` (một nguồn cho ListPages và PageToken, dừng sớm khi thấy Page); dùng lại `pageReply.info()` để đọc quyền; dùng lại `GraphError`/`asGraphError`. Máy giả: dùng lại kiểu phân trang `after`/`limit` như `liveCommentsPage`. Sentinel mới nằm ở channel (chủ của lỗi kết nối).

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

- 5.1–5.4, 5.7, 5.9, 5.10: không áp dụng — không có bảng, transaction hay đường ghi mới; đường ghi `connectFacebookPage` giữ nguyên (gọi Meta ngoài transaction rồi `WriteTx`).
- 5.5, 5.6: gọi Meta lúc nối Page vẫn là đọc đồng bộ ngoài transaction (như Task 149), không phải lệnh ra ngoài; chỉ đọc nên gọi lại an toàn.
- 5.8: channel không nhập `net/http`; phân loại lỗi Graph nằm ở adapter, channel chỉ thấy sentinel.
- 5.11: không thêm thư viện.
- 5.12: theo mẫu bộ nối `internal/adapters/<tên>` hiện thực interface do module khai; sentinel đặt trong module sinh ra.
- 6.1–6.11: không áp dụng — không chạm database, hàng đợi, tiền, tồn.
- 6.12 (dữ liệu nhạy cảm): token người dùng, system user, token Page không vào log hay lỗi: lỗi Graph đã qua `redactToken`/`scrub`; lỗi tích hợp mới bọc `GraphError` (đã che) — có test kiểm thông điệp lỗi không chứa token. Câu `Error()` của sentinel không có dữ liệu.
- 6.13 (quyền): Page không có trong `me/accounts` của token → `ErrPageNotAccessible` (mặc định từ chối); thiếu MESSAGING hay MODERATE → từ chối như cũ. Tenant khác: tuyến webhook vẫn chặn Page của shop khác (`ErrPageConnectedElsewhere`, test sẵn có ở httpapi chạy lại).

## Quyết định thay chủ shop

- **QĐ-543-1 — nguồn quyền:** `PageToken` đọc `me/accounts?fields=id,tasks` (theo trang, `limit=100`, tối đa 10 trang như ListPages), lọc đúng mã Page; không thấy → `ErrPageNotAccessible` (không gọi node Page). Thấy rồi mới đọc `{page-id}?fields=access_token,name`. Áp cho cả token người dùng và token system user: tài liệu Meta về system user hướng dẫn lấy token Page bằng `GET /me/accounts` với token system user (trả các Page đã gán cho system user, kèm `tasks`). Khác: chỉ dùng `me/accounts?fields=…,access_token` (một nguồn, bỏ node Page) — đúng nhưng lệch yêu cầu của task; hoặc `/{page-id}/roles`/`assigned_users` (cần quyền khác, không hợp với system user). Chưa kiểm được bằng token system user thật trên máy này (ngoài máy): ghi "chờ server thử của hệ mới" — bài thử Meta thật (Task 181) chạy lại cả hai cách nối.
- **QĐ-543-2 — lỗi 100:** lỗi Graph mã 100 lúc liệt kê Page hay lấy token Page, trừ phụ mã 33 (đối tượng không có hoặc thiếu quyền — từ chối thật), là lỗi tích hợp của CRM (sai trường, sai tham số): adapter bọc `channel.ErrConnectRequestInvalid`; channel trả lỗi đó nguyên vẹn (không thành `page_not_accessible`, `oauth_state_invalid` hay `retry_later`); HTTP không ánh xạ → 500 `internal` và log một lần ở mép (để kỹ thuật thấy, có fbtrace_id). Đổi mã mã đăng nhập (`oauth/access_token`) giữ nguyên: mã 100 ở đó là mã đăng nhập sai/hết hạn → `oauth_state_invalid`. Lỗi 190/102 (token), 10/200–299 (quyền) giữ như cũ là từ chối. Ngoại lệ (reviewer vòng 1): ở bước `me/accounts` của `PageToken`, mã 100 "nonexisting field (accounts)" nghĩa là token không phải token người dùng hay system user (dán nhầm token Page vào ô mã system user) → `ErrPageNotAccessible` (422), không phải lỗi tích hợp; Graph không có phụ mã riêng nên đọc thông điệp (`notUserToken`). Khác: thêm mã HTTP riêng `channel_request_invalid` 502 — cần đổi openapi, console; để lại nếu chủ shop muốn câu riêng.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| (3) Máy Graph giả đúng hợp đồng thật: node Page hỏi `tasks` → lỗi 100; không hỏi thì có access_token, name, không có tasks | `TestServer_PageNodeHasNoTasks` (thay `TestServer_PageTokenWithTasks` — test cũ khẳng định hợp đồng sai) | `go test -count=1 -run '^(TestServer_PageNodeHasNoTasks\|TestServer_MeAccountsPaging)$' ./internal/testkit/fakegraph/` | trước sửa máy giả: FAIL `hỏi tasks trên node Page: {Status:200 …}`; sau: `ok … fakegraph 0.495s` |
| (3) me/accounts chia trang (limit, after, next) và có tasks | `TestServer_MeAccountsPaging` | như trên | trước: FAIL (5 Page một trang); sau: ok |
| (3) Ca contract mới trong `channeltest.RunContract` (luật 8, `ConnectHarness`), đỏ trước khi sửa adapter | `TestContract/connect` | `connect.go` bản HEAD + máy giả mới: `go test -count=1 -run '^(TestContract\|TestConnector)$' ./internal/adapters/facebook/` | FAIL `PageToken(1000111) = … mã 100/0 OAuthException: (#100) Tried accessing nonexisting field (tasks) on node type (Page)` — đúng lỗi bài thử Meta thật; sau sửa: `ok … facebook 1.561s` |
| (1) Quyền từ me/accounts lọc đúng Page, có phân trang (Page thứ 105, trang hai); node Page chỉ hỏi `access_token,name`; Page không có trong me/accounts → ErrPageNotAccessible, không gọi node Page | `TestPageToken_TasksFromAccounts`, `TestConnector` | `go test -race -count=1 -run '^(TestContract\|TestConnector\|TestPageToken_TasksFromAccounts\|TestPageToken_IntegrationErrors)$' ./internal/adapters/facebook/` | `ok … facebook 1.561s` |
| (2) Lỗi 100 (không phụ mã 33) → ErrConnectRequestInvalid; 100/33, 200, 190 vẫn là từ chối; lỗi không lộ token; ListPages cũng phân biệt | `TestPageToken_IntegrationErrors` (5 ca + ListPages) | như trên | ok |
| (2) Token Page dán vào ô mã system user → ErrPageNotAccessible, không phải lỗi tích hợp (sửa sau reviewer vòng 1) | `TestPageToken_IntegrationErrors` (ca token Page, máy giả trả 100 accounts như Graph thật) | `go test -race -count=1 -run '^(TestContract\|TestConnector\|TestPageToken_TasksFromAccounts\|TestPageToken_IntegrationErrors)$' ./internal/adapters/facebook/` | `ok … facebook 1.640s` |
| (2) channel giữ lỗi tích hợp nguyên vẹn (không page_not_accessible, oauth_state_invalid, retry_later) | `TestConnector_Classify` (thêm 2 ca) | `go test -race -count=1 -run '^TestConnector_Classify$' ./internal/modules/channel/` | `ok … channel 1.539s` |
| (2) HTTP: lỗi tích hợp → 500 internal; ca cũ (thiếu MODERATE, không thấy Page, system user không quản trị → 422 page_not_accessible; Page shop khác 409) giữ | `TestChannelConnect_Page` | `go test -count=1 -run '^TestChannelConnect_Page$' ./internal/httpapi/` | `ok … httpapi 3.503s` |
| Cổng tĩnh + toàn bộ test (đổi testkit → ALL) | ci-task | `ci-task.sh` (cổng kiểm của task) | `REMOTE-TEST XANH …/runs/46223660368` (lượt 1), sau sửa reviewer: `REMOTE-TEST XANH https://github.com/quyenld37/elimaz-crm/actions/runs/46224469805`, `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh 18bd26ab…)`; static success, test (1)–(6) success |
| (4) Rà chỗ khác hỏi `tasks` trên node Page | grep `tasks` trong `internal/`, `tools/`, `docs/meta` | `grep -rn "name,tasks" …` | chỉ còn `me/accounts` (ListPages, PageToken); `health.go` hỏi `id,name`; sửa dòng `business_management` trong `docs/meta/app-review.md` |

## Test bị xóa hoặc tắt

- `TestServer_PageTokenWithTasks` (`internal/testkit/fakegraph/server_test.go`) — xóa: test khẳng định node Page trả `tasks`, trái hợp đồng thật của Graph (bài thử Meta Task 181, Graph Explorer v27). Thay bằng `TestServer_PageNodeHasNoTasks` (khẳng định điều ngược lại) và `TestServer_MeAccountsPaging`.

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- Bài thử Meta thật (Task 181) cần chạy lại cả hai cách nối (đăng nhập Facebook và mã system user) trên bản thử sau khi gộp: chờ server thử của hệ mới. Nếu `me/accounts` bằng token system user không trả `tasks` cho Page thuộc Business, nguồn thay thế là `/{system-user-id}/assigned_pages?fields=tasks` (ghi ở QĐ-543-1).
- `PageToken` khi Meta trả Page nhưng không có `access_token` vẫn trả `ErrNoToken` → 503 retry_later (hành vi cũ, không đổi trong task này).

## Reviewer

Kết luận: ĐẠT (vòng 2).

- Vòng 1: CẦN SỬA — (a) dán nhầm token Page vào ô mã system user: me/accounts trả mã 100 "nonexisting field (accounts)" bị xếp lỗi tích hợp (500) thay vì 422 page_not_accessible; (b) mục "Test bị xóa hoặc tắt" thiếu `TestServer_PageTokenWithTasks`. Đã sửa: `notUserToken` trong `PageToken` + ca token Page trong `TestPageToken_IntegrationErrors`; ghi mục test bị xóa, ngoại lệ ở QĐ-543-2; ci-task chạy lại XANH (run 46224469805).
- Vòng 2: ĐẠT — hai phát hiện đã sửa đúng; không lộ token (lỗi qua `redactToken`/`scrub`), cách cũ đã bỏ hẳn, không test bị nới. Ghi chú không bắt buộc: tên test trong mục Ảnh hưởng chưa khớp (đã sửa), thêm `channeltest.ErrConnectRequestInvalid` vào Ảnh hưởng (đã thêm); `notUserToken` dựa vào câu chữ của Graph — Meta đổi câu thì ca đó về 500 internal (thấy được, không cấp quyền nhầm), bài thử Meta thật sẽ kiểm lại.
