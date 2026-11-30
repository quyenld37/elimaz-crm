# Task 619 — Webhook hãng theo ứng dụng (/hooks/<hãng>)

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m3-van-chuyen.md` (CS-30/11-1, phục vụ SPX Task 129/130). Loại việc (quy trình mục 3): A

**Bối cảnh.** Tài liệu SPX 4.1–4.7: SPX không có API đăng ký webhook; URL gắn vào app-id khi cấp app-id/app-secret
→ một URL cho cả ứng dụng (`/hooks/spx`), không có khóa tuyến theo tài khoản. Hiện worker chỉ tách gói ở
`/hooks/<hãng>/<route_key>`; gói ở `/hooks/<hãng>` thành việc tách dead (`fulfillment.ErrNoRouteKey`).

## Quyết định thay chủ shop

- **QĐ-619-1 — Gói không khóa tuyến đi về MỘT tài khoản do cấu hình chỉ định.** Hãng khai `AppWebhook() bool`
  (interface tùy chọn `fulfillment.AppWebhookAdapter`, SPX bật ở Task 130). Worker đọc
  `CARRIER_<KEY>_APP_ROUTE_KEY` (khóa tuyến 32 ký tự của tài khoản hãng nhận webhook chung, xem ở URL webhook của
  tài khoản trên màn Kết nối vận chuyển). Gói ở `/hooks/<hãng>` được tách y như gói ở `/hooks/<hãng>/<khóa đó>`:
  tenant tìm qua `platform.tenant_routes` của đúng khóa đó, handler vào tìm tài khoản theo khóa, kiểm cùng hãng, kiểm
  chưa thu hồi, tìm vận đơn **chỉ trong tài khoản đó**. Lý do: một deployment = một bộ app-id (bí mật kiểm chữ ký cũng
  theo hãng của deployment, `CARRIER_<KEY>_WEBHOOK_SECRET`); tenant do người vận hành chỉ, không do nội dung gói (thân
  gói không tin được, B10) → không có đường nào để gói chọn tenant khác; dùng lại nguyên đường đã kiểm (dedupe, thứ
  tự, VC10, unmatched, revoked). Dễ đảo ngược: bỏ biến là về như cũ.
  Phương án khác đã cân: (a) tìm theo mã vận đơn trong mọi tài khoản của hãng có cờ — bước tách chạy không tenant, cần
  chỉ mục toàn cục mã vận đơn → tenant (bảng/tuyến mới cho mỗi vận đơn, migration, đổi đường tạo vận đơn), và để nội
  dung gói chọn tenant là đúng thứ phải tránh; (b) cờ "nhận webhook chung" trên `carrier_accounts` + tuyến
  `carrier_app:<hãng>` trong `tenant_routes` (unique giữ "một app một tài khoản") — đúng hơn về vận hành (bật trên màn
  hình) nhưng cần migration, API, màn; để sau nếu chủ shop muốn bật/tắt trên màn.
- **QĐ-619-2 — Hãng có khai nhưng chưa đặt biến → việc tách dead với `fulfillment.ErrNoAppRoute`** (không bỏ qua
  im lặng). Ingest vẫn kiểm chữ ký, lưu, trả 200; việc dead có cảnh báo `dead:webhook.split` → người vận hành biết
  thiếu cấu hình. Gói đã dead chưa chạy lại được (API retry chỉ cho việc có tenant; việc tách không tenant), nhưng
  không mất trạng thái vì vận đơn vẫn được tra định kỳ 10 phút (webhook chỉ là tín hiệu, B10). Phương án khác: đếm
  Skipped — mất tín hiệu mà không ai biết thiếu cấu hình; lỗi tạm để tự thử lại — 8 lượt rồi cũng dead, chỉ chậm cảnh
  báo.
- **QĐ-619-3 — Mã vận đơn không thuộc tài khoản được chỉ:** giữ đúng luật đã có của handler vào (Task 265): mã không
  phải mã CRM và tài khoản không có vận đơn chờ mã → ghi "ngoài hệ thống" (unmatched), việc xong, không lỗi; mã CRM
  chưa thấy → thử lại tới lượt cuối rồi unmatched. Không đổi luật để webhook chung khác webhook theo tài khoản.
- **QĐ-619-4 — Nhiều tài khoản SPX dưới một app-id trong cùng shop** (nhiều `user_id`): chưa hỗ trợ — tín hiệu của
  tài khoản không được chỉ thành "ngoài hệ thống". Ghi vào Việc phát hiện thêm.
- Không đổi spec/ADR: 04 mục 5.2/11 nói "route `/hooks/<kênh>` dùng chung handler"; khóa tuyến theo tài khoản là Q-8
  của kế hoạch M3, vẫn giữ nguyên cho mọi hãng.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): `carrier.WebhookSources` thêm tham số `appRoute func(key) string`
  — 2 chỗ gọi (`cmd/crm/wire_m3.go:90`, `internal/adapters/carrier/webhook_test.go:75`). Thêm mới:
  `fulfillment.AppWebhookAdapter`, `fulfillment.IsAppWebhook`, `fulfillment.ErrNoAppRoute`, `fulfillment.SplitAppSignals`,
  `carrier.AppWebhookSource`, `config.Config.CarrierAppRouteKeys`. `carrier.WebhookSource` giữ nguyên (tests/e2e dùng 3
  chỗ, không đổi).
- Gói phụ thuộc ngược (go list): `internal/adapters/carrier` ← chỉ `cmd/crm` (và tests/e2e); `fulfillment` (thêm ký
  hiệu, không đổi ký hiệu cũ); `config` (thêm trường).
- Operation OpenAPI bị chạm, oasdiff: không có.
- Chỗ dùng trên màn hình: không có (URL webhook trên màn giữ `/hooks/<hãng>/<route_key>`).
- Câu sqlc, bảng, pha migration: không có.
- Tài liệu: `docs/RUNBOOK.md` (mục "Đăng ký webhook ở trang hãng": hãng gắn một URL cho cả ứng dụng),
  `docs/danh-muc-dung-chung.md` (sinh lại bằng `make catalog`). Test: `webhook_test.go` tách `newHookEnvWith(t,
  hookOpts)` để dựng nguồn theo ứng dụng; `newHookEnv` giữ hành vi cũ.
- Test sẽ chạy: `internal/modules/fulfillment` -run `TestSplitAppSignals`; `internal/adapters/carrier` -run
  `TestWebhookApp_`, `TestWebhookRouted_`; `internal/platform/config` -run `TestLoadCarrierAppRouteKeys`,
  `TestLoadCarrierWebhookSecrets`; `cmd/crm` build/vet. Cả gói ở ci-task.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `docs/danh-muc-dung-chung.md` (webhooks.RoutedSource,
  fulfillment.SplitSignals, tenancy.ResolveTx); grep `AppWebhook`, `route_key`, `ErrNoRouteKey`.
- Dùng lại / viết mới vì: dùng lại nguyên `fulfillment.SplitSignals` (SplitAppSignals chỉ kiểm cờ + khóa rồi gọi nó),
  handler vào `inbound.Handler` không đổi, `webhookSource` mở rộng thêm một trường. Viết mới duy nhất bước kiểm cờ và
  đọc biến môi trường (theo mẫu `carrierWebhookSecrets`).

## Soát thiết kế

- 5.1–5.3: không có dữ liệu mới, không bảng mới; cấu hình ở `config`.
- 5.4–5.6: không áp dụng (không giao dịch nghiệp vụ mới, không gọi ra ngoài; handler vào vẫn chỉ ghi lệnh tra, B10).
- 5.7: tenant chỉ ra từ `tenant_routes` theo khóa do cấu hình chỉ; handler vào chạy trong ngữ cảnh tenant của việc;
  vận đơn tìm theo `carrier_account_id` của đúng tài khoản. Nội dung gói không quyết định tenant.
- 5.8: fulfillment không nhập `net/http` (thêm hàm thuần). 5.9: không có đường ghi HTTP mới. 5.10, 5.11: không áp dụng.
- 5.12: theo mẫu nguồn webhook hãng của Task M3-10.
- 6.1–6.2: chống trùng tầng 1 như cũ (`routeKey:eventKey`), cùng gói đến qua cả hai đường cũng chỉ một việc vào.
- 6.3–6.5, 6.7, 6.9–6.11: không áp dụng (không khóa mới, không tiền).
- 6.6: chưa đặt biến → việc tách dead ngay (lỗi vĩnh viễn) có cảnh báo; tra định kỳ bù tín hiệu mất.
- 6.8: không đổi.
- 6.12: khóa tuyến không vào log (LogValue chỉ in số hãng đã cấu hình).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Hãng khai + có khóa → tách y như đường có khóa; khai mà chưa đặt → ErrNoAppRoute; không khai → ErrNoRouteKey | `TestSplitAppSignals` | `go test -race -count=1 -run '^(TestSplitAppSignals\|TestSplitSignals\|TestSplitSignals_Errors)$' ./internal/modules/fulfillment/` | `ok elimaz.com.vn/crm/internal/modules/fulfillment 1.658s` |
| Gói /hooks/fake không khóa → đúng tài khoản/tenant A, một lệnh tra, trạng thái không đổi; chữ ký sai → 401, 0 bản nhận; mã vận đơn của tenant B → B 0 việc vào, 0 lệnh tra, A ghi unmatched, 0 việc dead; gửi lại qua /hooks/fake/<khóa A> chống trùng; đường có khóa của B vẫn chạy | `TestWebhookApp_RoutesToConfiguredAccount` | `go test -race -count=1 -v -run '^(TestWebhookApp_RoutesToConfiguredAccount\|TestWebhookApp_RouteUnset\|TestWebhookRouted_SignalOnly\|TestWebhookRouted_EarlyAndRevoked)$' ./internal/adapters/carrier/` | `--- PASS: TestWebhookApp_RoutesToConfiguredAccount (1.26s)` |
| Khai mà chưa đặt biến → ingest 200, việc tách dead, 0 việc vào | `TestWebhookApp_RouteUnset` | như trên | `--- PASS: TestWebhookApp_RouteUnset (0.40s)` |
| Hãng không khai: /hooks/fake không khóa → việc tách dead như cũ; đường có khóa như cũ | `TestWebhookRouted_SignalOnly`, `TestWebhookRouted_EarlyAndRevoked` | như trên | `--- PASS` cả hai; `ok elimaz.com.vn/crm/internal/adapters/carrier 4.015s` |
| Biến CARRIER_<KEY>_APP_ROUTE_KEY: chỉ worker đọc, đúng mẫu 32 ký tự, sai → lỗi nêu tên biến không in giá trị, LogValue không lộ | `TestLoadCarrierAppRouteKeys` | `go test -count=1 -run '^(TestLoadCarrierAppRouteKeys\|TestLoadCarrierWebhookSecrets)$' ./internal/platform/config/` | `ok elimaz.com.vn/crm/internal/platform/config 0.210s` |
| Cổng tĩnh + test gói đổi và gói phụ thuộc (sau gộp main 5a228d58) | ci-task | `ci-task.sh` (lần 1 đỏ: revive chú thích `IsAppWebhook`, jscpd khối chữ ký sai lặp ở hai test → sửa: chú thích, hàm `rejectsBadSignature`; lần 2 xanh) | `REMOTE-TEST XANH https://github.com/quyenld37/elimaz-crm/actions/runs/46364961857`; `CI-TASK XANH (từ xa trên github, so với điểm tách nhánh 5a228d58…)` |

## Test bị xóa hoặc tắt

(không có)

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- QĐ-619-4: shop có nhiều tài khoản SPX (nhiều `user_id`) dưới một app-id → cần tìm tài khoản theo `user_id` (4.5)
  hoặc theo mã vận đơn trong các tài khoản SPX của đúng tenant đã chỉ. Chờ chủ shop cần.
- Chưa có công cụ chạy lại việc tách `webhook.split` đã dead (không tenant), và `last_error` của việc tách không nêu
  lý do (platform/webhooks không chép lỗi tách vì có thể trích thân). Cân nhắc khi cần.
- (Reviewer) `CARRIER_<KEY>_APP_ROUTE_KEY` đúng mẫu nhưng không còn tuyến (gõ nhầm, tài khoản xóa) → gói chỉ tăng
  `inbound_unrouted` của hãng đó, việc tách xong, không dead: thêm câu vào RUNBOOK hoặc kiểm khóa có tuyến lúc khởi
  động worker.
- Khi bật SPX: đặt `CARRIER_SPX_WEBHOOK_SECRET` (ingest) và `CARRIER_SPX_APP_ROUTE_KEY` (worker) trên server thử —
  chờ server thử của hệ mới (docker/compose chưa có hai biến này; Task 130 hoặc task triển khai thêm).

## Reviewer

Kết luận: **ĐẠT** (lượt 1, agent `reviewer`, trên phần đã stage sau khi gộp main 5a228d58).

- Phát hiện phải sửa: không có. Đã kiểm: không lỗ chéo tenant (khóa tuyến từ cấu hình worker, tenant qua
  `tenancy.ResolveTx`, vận đơn theo `carrier_account_id` của đúng tài khoản); hãng không khai giữ `ErrNoRouteKey`;
  ingest không đọc khóa; chống trùng giữa hai đường (`routeKey:eventKey`); khóa không vào log; không chạm
  `internal/adapters/carrier/spx/`.
- Ghi chú không bắt buộc: thêm `IsAppWebhook` vào mục Ảnh hưởng (đã thêm); khóa đúng mẫu mà không còn tuyến chỉ tăng
  `inbound_unrouted` (ghi vào Việc phát hiện thêm).
- Tệp reviewer đã đọc hết: `docs/tasks/task-619.md`, toàn bộ diff đã stage của `cmd/crm/wire_m3.go`, `docs/RUNBOOK.md`,
  `docs/danh-muc-dung-chung.md`, `internal/adapters/carrier/webhook.go`, `internal/adapters/carrier/webhook_app_test.go`,
  `internal/platform/config/carrier_secrets_test.go`, `internal/platform/config/config.go`; đọc hết
  `internal/modules/fulfillment/webhook_source.go`, `internal/platform/webhooks/split.go`; `webhook_test.go` (diff +
  dòng 100–259), `webhook_source_test.go` (phần thêm); `ingest.go`, `inbound.go` theo grep.
