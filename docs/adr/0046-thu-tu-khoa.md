# ADR-46 — Bảng thứ tự khóa

Trạng thái: đã duyệt (spec 07-adr ADR-46, 18/11/2026)
Ngày: 18/11/2026
Kiểm bằng: retry_test, txusage_test (Task 4); review của mỗi task có migration. M2 (Task M2-32): hai đường song song
không deadlock — `order`: `TestCreateCoupon_NoDeadlockWithCancel` (nhóm 7 → 10 → 11), `TestEdit_NoDeadlock`,
`TestEdit_CouponSwapNoDeadlock`, `TestCancelReturn_ExchangeRaceNoDeadlock`, `TestExpireDrafts_ManyOrdersNoDeadlock`;
`customer`: `TestMergeVsForOrderNoDeadlock`, `TestFindOrCreateForOrderVsAddIdentityNoDeadlock` (nhóm 5);
`inventory`: `TestReserve_NoDeadlockOnCrossOrder`, `TestCore_NoDeadlockOnCrossOrder` (nhóm 11, biến thể tăng dần)

Tệp này là **chỗ duy nhất** giữ bảng thứ tự khóa của ADR-46 điểm 4. Các điểm 1–3 (một helper `db.RetryTx`, bên gọi
nhận `ErrRetryLater`, hàm trong transaction chạy lại được), điểm 5 (READ COMMITTED) và điểm 6 (`lock_timeout`,
`statement_timeout` theo transaction) đọc ở spec `docs/crm/specs/2026-11-10-crm-rieng/07-adr.md`, ADR-46; không chép
lại ở đây.

## Phạm vi

Áp cho mọi dòng **đã có** bị khóa trong transaction: `SELECT … FOR UPDATE` hoặc `FOR SHARE`, `UPDATE`, `DELETE`,
`INSERT … ON CONFLICT DO UPDATE` chạm dòng đã có. Dòng mới chèn không tính (chưa transaction nào khác thấy nó). Một
transaction chạm nhiều bảng thì khóa theo thứ tự nhóm dưới đây, nhóm có số nhỏ trước; trong một nhóm theo thứ tự
bảng ghi trong ô.

## Bảng thứ tự khóa

| Thứ tự | Nhóm (module) | Bảng, theo thứ tự | Mốc thêm |
|---|---|---|---|
| 1 | `platform`: quản trị tenant | `platform.tenants` → `platform.tenant_routes` → `platform.websites` → `platform.website_settings` | spec; WS-1 (0852): `websites`, chưa đường nào khóa dòng của nó; WS-4 (0855): lưu cài đặt chỉ khóa dòng `website_settings` của một website |
| 2 | `identity` | `identity.users` → `identity.roles` → `identity.role_permissions` → `identity.user_role_grants` → `identity.staff_access` → `identity.user_credentials` → `identity.user_second_factors` → `identity.user_devices` → `identity.user_sessions` → `identity.service_keys` | spec; `identity.role_permissions`: M0 Task 7; M5 (Task M5-00 viết trước, M5-06 tạo ở 0501): `service_keys`; PQ-3 (0833, ADR-50): `staff_access` thay `user_role_grants` (chỉ lần chuyển người cũ còn đọc bảng đó, không khóa); PQ-7 (ADR-53): tạo `user_credentials`, `user_devices`, `user_sessions`; `user_second_factors` giữ chỗ cho bước hai, chưa tạo |
| 3 | `channel` | `channel.channel_accounts` → `channel.send_buckets` → `channel.oauth_sessions` | spec; M4 (Task M2-33 viết khung, M4-03 = Task 143 đã đối chiếu 25/11, khớp; M4-05 = Task 145 tạo cả ba bảng ở migration 0401): `send_buckets`, `oauth_sessions`. `AcquireSendToken` chỉ đọc `channel_accounts` (không khóa) rồi ghi `send_buckets` trong transaction riêng; đổi cài đặt Page khóa một dòng `channel_accounts` |
| 4 | `catalog` | `catalog.imports` → `catalog.sellers` → `catalog.categories` → `catalog.attributes` → `catalog.attribute_values` → `catalog.tags` → `catalog.brands` → `catalog.products` → `catalog.product_attribute_values` → `catalog.product_tags` → `catalog.product_images` → `catalog.variants` → `catalog.barcode_counters` | spec; M1 (Task M1-25 viết trước): `sellers`, `variants`, `barcode_counters` M1-27; `categories`, `attributes`, `attribute_values`, `tags`, `product_attribute_values`, `product_tags` M1-34; `product_images` M1-44; `imports` M1-47; `brands` (0925): gắn thương hiệu cho mẫu lấy `FOR KEY SHARE` dòng thương hiệu trước khi khóa mẫu |
| 4a | `pos` | `pos.shifts` → `pos.returns` | Bán tại quầy PR Q-2 (migration 0886). Mọi lệnh ghi của quầy khóa dòng ca (`FOR UPDATE`) trước tiên, rồi mới tới khách, đơn, tiền, tồn. `pos.shift_expenses` và `pos.sales` (Q-3, migration 0889) chỉ chèn nên không khóa. Lệnh bán ghi phiếu thu (nhóm 9) sau khi giữ hàng (nhóm 11): không trái thứ tự, vì `cash.RecordPayment` chỉ khóa lại đơn vừa tạo trong cùng transaction rồi chèn phiếu, không khóa dòng có sẵn nào của nhóm 9. `pos.returns` (Q-4, migration 0891): đổi hàng khóa dòng phiếu trả ngay sau dòng ca để trừ tiền một lần. Lệnh trả khóa đơn (7), phiếu, mở và chi nghĩa vụ hoàn (9), rồi mới nhập kho (11), cuối cùng chèn `pos.returns` |
| 5 | `customer` | `customer.customers` → `customer.customer_identities` → `customer.customer_deleted_identities` → `customer.customer_addresses` → `customer.customer_bank_accounts` → `customer.customer_tag_links` → `customer.customer_tag_rules` → `customer.customer_merges` → `customer.customer_imports` → `customer.feedback` → `customer.birthday_profiles` → `customer.levels` | spec; M2 (Task M2-02 viết trước, M2-03 tạo): `customer_addresses`, `customer_tag_links`, `customer_tag_rules`, `customer_merges`, `customer_imports`; M5 (Task 450 viết trước, M5-43 tạo ở 0523, M5-56 ở 0525): `feedback`, `birthday_profiles`; Task 570 (0545, ADR-49): `customer_deleted_identities` (xóa, khôi phục, dọn khách: khóa nhóm khách theo id tăng dần → danh tính → danh tính đã cất → `birthday_profiles`); TD-2 (0883): `levels` (tính hạng khóa khách trước, ghi `level_id` lấy `FOR KEY SHARE` dòng hạng qua khóa ngoại; sửa hạng, bấm tính lại khóa mọi dòng hạng theo `position` bằng `FOR NO KEY UPDATE`, không khóa khách); 0916: `customer_bank_accounts` (tài khoản nhận tiền hoàn: lưu, và ghi đã trả bằng chuyển khoản, đều khóa hồ sơ gốc của khách trước; lần chi sau đó mới khóa đơn nhóm 7 và nghĩa vụ hoàn nhóm 9) |
| 6 | `conversation` | `conversation.tags` → `conversation.reply_templates` → `conversation.page_settings` → `conversation.posts` → `conversation.conversations` → `conversation.conversation_tag_links` → `conversation.conversation_assignments` → `conversation.reminders` → `conversation.live_sessions` → `conversation.live_comment_claims` → `conversation.messages` → `conversation.message_revisions` → `conversation.automation_rules` → `conversation.automation_runs` → `conversation.call_logs` → `conversation.care_waits` → `conversation.care_tasks` → `conversation.care_results` → `conversation.care_viewers` → `conversation.presence` → `conversation.outgoing_media` → `conversation.delivery_audits` | spec; M4 (Task M2-33 viết khung, M4-03 = Task 143 đã đối chiếu 25/11, khớp): `tags`, `reply_templates`, `page_settings`, `posts`, `conversation_tag_links`, `conversation_assignments`, `reminders`, `live_comment_claims`, `message_revisions`, `automation_rules`, `call_logs`, `presence`; M7 (Task 260 viết trước, Task 266 tạo ở 0708): `delivery_audits`; HC-5 (0841): `outgoing_media`; Chăm sóc khách (0872): `care_tasks`, `care_results`, `care_viewers`, sau khách (nhóm 5), nhiều việc khóa theo id; đợt 2 (0875): `care_waits`, khóa trước `care_tasks` (lượt chờ hàng, Bỏ chờ); Task 607 (0745): `conversation.erased_customers` chỉ chèn, không khóa (dấu dọn dữ liệu khách; việc dọn khóa `conversations` SKIP LOCKED, ADR-49 mục 6) |
| 7 | `order` (schema `ord`) | `ord.orders` → `ord.order_items` → `ord.order_duplicate_links` → `ord.order_status_history` → `ord.returns` → `ord.return_items` → `ord.traffic_sources` → `ord.order_settings` → `ord.order_requests` → `ord.order_request_messages` → `ord.order_request_files` → `ord.order_request_events` → `ord.web_intake` → `ord.fallback_imports` → `ord.fallback_import_rows` | spec; `ord.order_status_history`: M1 (Task M1-25 viết trước, M1-30 tạo; chỉ chèn). Mã đơn lấy từ sequence `ord.order_code_seq`, không khóa dòng; M2 (Task M2-02 viết trước, M2-05 tạo): `order_duplicate_links`, `traffic_sources`, `order_settings`; `returns`, `return_items` M2-05. Mã phiếu trả lấy từ sequence `ord.return_code_seq`, không khóa dòng; M5 (Task M5-00 viết trước, M5-12 tạo ở 0504): `order_requests`; `order_request_messages`, `order_request_files` chỉ chèn, không khóa; Task 486 (0528): `order_request_events` (lịch sử trạng thái) chỉ chèn, không khóa; M5 (Task 450 viết trước, M5-44 tạo ở 0524): `web_intake` (một dòng mỗi tenant; tạo đơn web chỉ đọc không khóa); M7 (Task 260 viết trước, Task 268 tạo ở 0710, C17): `fallback_imports`, `fallback_import_rows` — transaction tạo từng đơn của lô nhập dự phòng chỉ chèn dòng mới vào `fallback_import_rows`, không khóa `fallback_imports`; bộ đếm của `fallback_imports` sửa trong transaction riêng ở đầu và cuối lô; Task 607 (0745): `ord.erased_customers` chỉ chèn, không khóa (việc dọn dữ liệu khách khóa `orders` SKIP LOCKED, ADR-49 mục 6) |
| 8 | `fulfillment` | `fulfillment.auto_dispatch_orders` → `fulfillment.carrier_accounts` → `fulfillment.shipments` → `fulfillment.shipment_events` → `fulfillment.callback_tasks` → `fulfillment.address_change_requests` → `fulfillment.shipment_anomalies` → `fulfillment.label_batches` → `fulfillment.shipping_quotes` → `fulfillment.carrier_locations` → `fulfillment.channel_carrier_settings` → `fulfillment.customer_fee_rules` → `fulfillment.order_shipping_drafts` → `fulfillment.unmatched_carrier_events` | spec; `channel_carrier_settings` có một dòng mỗi website (WS-2, 0854): đường khóa nhiều dòng (tắt hãng trên web) khóa theo `website_id` tăng dần; `carrier_accounts`, `shipment_events`: M1 (Task M1-25 viết trước, M1-31 tạo); M3 (Task M2-33 viết khung, M3-01 tạo ở migration 0300, M3-04 đối chiếu 20/11): `callback_tasks`, `address_change_requests`, `shipment_anomalies`, `label_batches`, `shipping_quotes`, `carrier_locations`. `shipment_events` chỉ chèn, không khóa. Đường bắt đầu từ vận đơn mà đổi đơn (nhóm 7) luôn `order.Lock` trước rồi mới khóa `shipments`; M5 (Task M5-00 viết trước, M5-15 tạo ở 0506): `channel_carrier_settings` (nếu M5-15 chọn khóa `platform.settings` thay bảng mới thì bảng này không tạo, khóa thuộc nhóm 12c); M7 (Task 260 viết trước, Task 265 tạo ở 0707): `unmatched_carrier_events` (ghi trong transaction của việc vào, sau mọi bảng `fulfillment` khác); tự gửi hãng (Task 582, 0548): `auto_dispatch_orders` chỉ việc nền `fulfillment.auto_dispatch` khóa, sau `ord.orders` (nhóm 7, `order.LockSnapshot`) và trước mọi bảng nhóm 8 khác (Ship, Resend khóa tiếp `carrier_accounts`, `shipments`); `auto_dispatch_decisions` chỉ chèn, không khóa; Task 584 (0550): `auto_dispatch_failures` rồi `auto_dispatch_breakers` khóa sau `auto_dispatch_orders`, trước `carrier_accounts` (bước theo dõi ghi cầu dao trước khi Resend; bước chấm và nhận lượt thử ghi cầu dao trong transaction riêng chỉ một bảng); Task 607 (0745): `fulfillment.erased_customers` chỉ chèn, không khóa (việc dọn dữ liệu khách khóa `shipments` SKIP LOCKED, ADR-49 mục 6); Task 624 (0748): `fulfillment.address_fee_estimates` chỉ chèn và cập nhật có điều kiện dòng của chính lần ước tính (không khóa dòng khác, không khóa `shipments`; dọn bằng SKIP LOCKED); Cài đặt CD-2 (0818): `customer_fee_rules` (bảng phí ship báo khách) chỉ sửa một mình trong transaction của thêm, sửa, xóa dòng phí (khóa đúng dòng đó `FOR UPDATE`); hỏi phí lúc lên đơn chỉ đọc, không khóa; Cài đặt CD-3 (0822): `fulfillment.print_template_versions` chỉ chèn, không khóa (hai người cùng lưu: `ON CONFLICT DO NOTHING` trên `(tenant_id, kind, version)`, người sau nhận 409); PR 11 Đơn hàng (0853): `order_shipping_drafts` ghi sau nhóm 10, 11 khi tạo, sửa đơn; không tạo vòng khóa vì mỗi đơn một dòng, chỉ ghi khi đang khóa hay vừa chèn đơn đó |
| 9 | `cash` | `cash.cod_statements` → `cash.cod_statement_lines` → `cash.cod_transfers` → `cash.cod_ledger_entries` → `cash.cod_open_holdings` → `cash.cod_open_remainders` → `cash.payments` → `cash.refund_obligations` → `cash.exchange_credit_skips` → `cash.reconcile_runs` → `cash.payment_provider_accounts` → `cash.payment_attempts` → `cash.bank_transactions` | spec; `cash.cod_ledger_entries`: M1 (Task M1-25 viết trước, M1-32 tạo); M3 (Task M2-33 viết khung, M3-02 tạo ở migration 0303, M3-04 đối chiếu 20/11): `cod_statements`, `cod_statement_lines`, `payments`, `refund_obligations`, `reconcile_runs` (khác `inventory.reconcile_runs` ở nhóm 11). `cod_ledger_entries` chỉ chèn, không khóa; `cod_open_holdings` (Task M3-48, migration 0332): số dư hãng đang giữ theo vận đơn, chỉ trigger chèn dòng sổ ngăn `carrier_holding` khóa, ghi, ngay sau dòng sổ cùng vận đơn, khi bên ghi đã giữ khóa tư vấn `cash.cod:<shipment>`; `exchange_credit_skips` (Task 614, migration 0333): dấu gửi không cấn trừ của vận đơn, chỉ chèn (ON CONFLICT DO NOTHING) và đọc dưới khóa đơn thay thế (nhóm 7) đã giữ, không khóa thêm; từ Task 613 (migration 0608) trigger chèn bút toán `remitted` của `cod_transfers` cũng khóa dòng số dư của cùng vận đơn (bật cờ `has_remitted`) ngay sau bút toán, trước dòng sổ của nó, cùng khóa tư vấn `cash.cod:<shipment>` (chỉ một vận đơn, không thứ tự chéo mới); `cod_open_remainders` (Task 627, migration 0609): bản sao các dòng số dư có `has_remitted`, chỉ trigger AFTER ROW của `cod_open_holdings` khóa, ghi (xóa theo khóa ngoại CASCADE) ngay sau dòng số dư cùng vận đơn, trong cùng câu lệnh, dưới khóa tư vấn `cash.cod:<shipment>`; `payment_provider_accounts` (TT-3, migration 0899): lệnh thêm ghi tuyến webhook (nhóm 1) rồi chèn, lệnh sửa và ghi khóa chỉ khóa một dòng đó; công tắc thanh toán (nhóm 12c) đọc bảng này không khóa; `payment_attempts` (TT-4, migration 0904): mọi lệnh ghi đều khóa đơn của lượt (nhóm 7) trước rồi mới khóa lượt, nên lượt không bao giờ là chỗ hai transaction chờ nhau: tạo đơn web, sửa đơn ghi lượt sau tồn (nhóm 11) của chính đơn đang giữ khóa vẫn an toàn; lịch `cash.expire_attempts` khóa cả lô đơn theo id (`SKIP LOCKED`), rồi lượt, rồi mã giảm giá, tồn; `bank_transactions` (TT-5, migration 0908): `Ingest` chèn dòng giao dịch **trước** khi khóa đơn (nhóm 7) và lượt; dòng mới chèn không tính là khóa, còn bản trùng mã chờ ở khóa duy nhất khi chưa giữ khóa nào. Vì vậy mỗi transaction chỉ ghi **một** giao dịch (TT-6 hỏi lại nhiều giao dịch thì mở nhiều transaction); lệnh xử lý giao dịch có sẵn (TT-7) khóa đơn, lượt trước rồi mới khóa giao dịch |
| 10 | `promotion` | `promotion.coupon_batches` → `promotion.coupons` → `promotion.coupon_customer_uses` → `promotion.coupon_redemptions` → `promotion.web_campaigns` → `promotion.web_campaign_targets` → `promotion.birthday_settings` → `promotion.birthday_runs` → `promotion.birthday_gifts` → `promotion.flash_sales` → `promotion.flash_sale_items` → `promotion.flash_sale_claims` → `promotion.point_accounts` → `promotion.point_entries` | spec; M2 (Task M2-02 viết trước, M2-06 tạo; C16): `coupon_batches`, `coupons`, `coupon_customer_uses`, `coupon_redemptions`; M5 (Task M5-00 đối chiếu 21/11, M5-16 tạo ở 0507): `flash_sales`, `flash_sale_items`, `flash_sale_claims`; lô mã của M5 ghi bằng `INSERT … ON CONFLICT DO NOTHING`, không khóa dòng lô có sẵn; M5 (Task 450 viết trước, M5-40 tạo ở 0520, M5-56 ở 0526): `web_campaigns`, `web_campaign_targets` (chỉ chèn/xóa theo chiến dịch đã khóa), `birthday_settings`, `birthday_runs`; `birthday_gifts` (M5-56 ở 0526, Task 468: chỉ chèn, dưới khóa tư vấn của lượt phát); Tích điểm TD-3 (0884): `point_accounts` (cả nhóm hồ sơ, theo `customer_id` tăng dần, sau khi đã khóa khách ở nhóm 5), `point_entries` chỉ chèn, không khóa; TD-5 (0890): dòng `point_entries` có `order_id` lấy `FOR KEY SHARE` dòng `ord.orders` (nhóm 7) qua khóa ngoại, nên đường ghi điểm theo đơn phải giữ đơn (`FOR UPDATE` hay `FOR KEY SHARE`) trước `point_accounts`; consumer `promotion_points` khóa khách (nhóm 5) → giữ đơn `FOR KEY SHARE` (`order.Hold`) → `point_accounts`; đường tiêu điểm của đơn (sửa, hủy, hãng hoàn, mở lại) không khóa khách, chỉ khóa đơn rồi `point_accounts` |
| 11 | `inventory` | `inventory.warehouses` → `inventory.suppliers` → `inventory.stock_documents` → `inventory.stock_document_lines` → `inventory.stock_document_revisions` → `inventory.legacy_returns` → `inventory.stocktakes` → `inventory.stocktake_lines` → `inventory.count_imports` → `inventory.variant_costs` → `inventory.stock_balances` → `inventory.stock_reservations` → `inventory.flash_sale_units` → `inventory.reconcile_runs` | spec; M1 (Task M1-25 viết trước): `warehouses` M1-28; `suppliers`, `stock_documents`, `stock_document_lines` M1-29; `stocktakes`, `stocktake_lines` M1-35; `reconcile_runs` M1-36 (khác `cash.reconcile_runs` của M3); `flash_sale_units`: M5 (M5-16 tạo ở 0507; M5-00 đối chiếu 21/11, không đổi vị trí); M7 (Task 260 chèn, không viết lại dòng; C12, C2-14): `legacy_returns` ngay sau `stock_document_lines` (Task 264, 0706), `count_imports` ngay sau `stocktake_lines` (Task 263, 0705); SP-2 (0808): `variant_costs` (Giá vốn) ngay trước `stock_balances`, theo `variant_id` tăng dần; người ghi đầu tiên là KHO-2 (ghi sổ phiếu nhập); KHO-5 (0815): `stock_document_revisions` ngay sau `stock_document_lines` (chỉ chèn) |
| 12 | `affiliate` | `affiliate.terms_versions` → `affiliate.payout_runs` → `affiliate.affiliates` → `affiliate.affiliate_suspensions` → `affiliate.affiliate_codes` → `affiliate.affiliate_payout_profiles` → `affiliate.affiliate_links` → `affiliate.commission_rules` → `affiliate.change_requests` → `affiliate.affiliate_attributions` → `affiliate.commissions` → `affiliate.payouts` → `affiliate.payout_items` | spec; Task 282–301 (migration 0800): các bảng còn lại. Mọi đường đổi tiền khóa dòng `affiliates` của CTV trước (nhiều CTV: `id` tăng dần); CTV-8 (0861): `change_requests` khóa sau CTV, trước ghi nhận; từ chối, hủy chỉ khóa dòng đề nghị. `affiliate_suspensions` (0865): chỉ ghi sau khi đã khóa dòng CTV. Chỉ chèn, không khóa: `affiliate.terms_acceptances`, `affiliate.affiliate_clicks`, `affiliate.affiliate_transfers`, `affiliate.affiliate_ledger_entries`, `affiliate.reconcile_runs` |
| 12a | `reporting` | `reporting.report_runs` → `reporting.stock_snapshot_days` → `reporting.stock_daily_snapshots` → `reporting.saved_ledgers` → `reporting.launch_runs` → `reporting.launch_steps` → `reporting.launch_checkpoints` → `reporting.watch_days` | M1 (Task M1-25 giữ chỗ); M6 Task 02 (= Task 225; Q19, R4; ba bảng tạo ở Task M6-03 = 226, migration 0601). M7 (Task 260 viết trước; Task 270 tạo `launch_runs`, `launch_steps`, `launch_checkpoints` ở 0712, Task 271 `watch_days` ở 0713) thêm cuối nhóm; việc M7 khóa cả `reporting` và `platform.files` khóa 12a trước 12b (R4). Đường chạm cả lần chạy báo cáo và dòng tệp có sẵn (dọn tệp xuất hết hạn) khóa `report_runs` (12a) trước, `files` (12b) sau; không đường nào khóa `files` rồi mới khóa `report_runs`. Dòng `files` mới chèn (đăng ký tệp xuất) không tính (ADR-46 điểm 4). Hai bảng chụp tồn chỉ ghi thêm, không khóa dòng có sẵn. `saved_ledgers` (Sổ kế toán việc 3, migration 0882) cũng chỉ ghi thêm, đứng ngay sau hai bảng chụp tồn (bốn bảng M7 giữ cuối nhóm) |
| 12b | `platform`: tệp | `platform.files` → `platform.file_variants` | M1 (Task M1-25 viết trước, M1-41 tạo `files`, M1-43 ghi `file_variants`) |
| 12c | `platform`: cấu hình | `platform.settings` | M3 (Task M2-33 viết khung, M3-04 tạo ở migration 0304 và đối chiếu 20/11; chỉ sửa một mình trong transaction của `PUT` cài đặt, kể cả `PUT /api/v1/fulfillment-settings`; đọc không khóa) |
| 12d | `content` | `content.home_banner_sets` → `content.home_banners` → `content.look_sets` → `content.looks` → `content.look_items` | M5 (Task 453 chèn nhóm, tạo hai bảng banner ở migration 0521; bộ phối ở Task 454). Từ WS-2 (0854) mỗi website một dòng `home_banner_sets`, `look_sets`: một lần lưu chỉ khóa dòng của một website. Lưu banner khóa `home_banner_sets` rồi thay `home_banners`; chỉ đọc `platform.files` qua `files.Status`, không khóa 12b. Lưu bộ phối (Task 454, migration 0522) khóa `look_sets`, xóa `looks` (xóa dây chuyền `look_items`) rồi chèn `looks`, `look_items`; không chạm bảng banner |
| 12e | `invoice` | `invoice.entities` → `invoice.names` → `invoice.variant_names` → `invoice.invoices` → `invoice.invoice_lines` → `invoice.invoice_events` → `invoice.order_buyers` | Hóa đơn điện tử (plan `docs/plan/ky-thuat/hoa-don-dien-tu-may-chu.md`). PR HD-1 chèn nhóm và tạo `invoice.entities` ở migration 0894 (mỗi shop một dòng; lưu pháp nhân, bấm kiểm kết nối khóa dòng đó `FOR UPDATE` rồi ghi lệnh `invoice.check` vào `platform.jobs`, nhóm 13; lệnh kiểm ghi kết quả bằng một câu `UPDATE` có điều kiện `credential_updated_at`, trong transaction đổi trạng thái lệnh). PR HD-3 (migration 0902) tạo `invoice.invoices`, `invoice.invoice_lines`, `invoice.invoice_events`, `invoice.order_buyers`: lệnh dựng lại, xóa nhiều hóa đơn khóa các dòng `invoice.invoices` theo `id` tăng dần `FOR UPDATE` rồi mới xóa, chèn dòng hàng và lịch sử; lưu thông tin xuất hóa đơn của đơn khóa hóa đơn bán của đơn trước rồi mới ghi `invoice.order_buyers`; consumer `order.delivered` chỉ chèn (`ON CONFLICT DO NOTHING`), đọc `invoice.entities`, `invoice.names`, `invoice.variant_names` không khóa. PR HD-2 (migration 0898) thêm `invoice.names`, `invoice.variant_names`: sửa, tắt tên khóa dòng tên `FOR UPDATE` rồi mới xóa các dòng ghép của tên; ghép sản phẩm giữ dòng tên `FOR SHARE` (thấy tên còn bật) rồi mới chèn, sửa dòng ghép, nên không ghép lọt vào tên đang bị tắt; hủy ghép chỉ xóa dòng ghép. Hai đường này không chạm `invoice.entities`. `invoice.fake_documents` (sổ của hãng giả, 0894) chỉ chèn sau `pg_advisory_xact_lock` theo shop để cấp số; chỉ sửa cột `tax_auth_code` của đúng một dòng, không nằm chung transaction với bảng nghiệp vụ nào. Đường của `invoice` chỉ đọc đơn, hàng qua phần công khai của `order`, `catalog`, không khóa nhóm 5, 7 PR HD-4 (phát hành, không thêm bảng): bấm Phát hành, Cập nhật thông tin đọc `invoice.entities` không khóa, khóa các dòng `invoice.invoices` theo `id` tăng dần `FOR UPDATE` (cùng câu với dựng lại, xóa) rồi mới đổi sang `issuing`, chèn lịch sử và ghi lệnh `invoice.issue`, `invoice.lookup` vào `platform.jobs` (nhóm 13); hai người bấm cùng lúc xếp hàng ở khóa dòng, người sau thấy hóa đơn không còn là nháp. Lệnh gọi hãng ngoài transaction; ghi kết quả bằng một câu `UPDATE invoice.invoices` có điều kiện trạng thái và lần phát hành, rồi chèn lịch sử, trong transaction đổi trạng thái lệnh (`OnDone`, `OnTerminal`) hoặc một transaction ngắn riêng. Hãng không nhận tài khoản: transaction ngắn sửa `invoice.entities` (một câu `UPDATE` có điều kiện `credential_updated_at`) trước, `invoice.invoices` sau, lệnh cảnh báo `invoice.auth_alert` vào `platform.jobs` cuối cùng.  Lịch `invoice.poll` khóa các dòng `invoice.invoices` nó chọn bằng `FOR UPDATE SKIP LOCKED` (đọc `entities` trước, không chờ dòng nào) rồi mới chèn lệnh; lệnh `invoice.lookup` xong mà hãng chưa có: khóa dòng `invoice.invoices` trước, rồi mới đọc hoặc chèn lệnh phát hành ở `platform.jobs` (nhóm 13) và sửa hóa đơn. Đường đưa hóa đơn sang `issuing` (`Service.Issue`, consumer `order.delivered` khi shop bật tự phát hành) lấy `FOR SHARE` trên dòng `invoice.entities` (`ShareEntity`) trước mọi dòng hóa đơn và giữ tới hết transaction; consumer lấy khóa theo đơn trước đó (khóa theo đơn → `entities` → `invoices`); không đường nào giữ `FOR SHARE` rồi sửa dòng pháp nhân. Lệnh lưu pháp nhân (`FOR UPDATE`) vì vậy chờ các lệnh phát hành đang chạy rồi mới xét. Lưu pháp nhân mà đổi hãng hay mã số thuế: sau khi khóa dòng `invoice.entities` thì đọc (không khóa) xem còn hóa đơn `issuing` không, còn thì từ chối; vẫn là `entities` trước `invoices`. Consumer `order.delivered` khi tự phát hành: chèn hóa đơn, đổi chính dòng vừa chèn sang `issuing`, ghi lệnh |
| 13 | `platform`: dấu "đã xong", luôn cuối transaction | `platform.data_deletion_requests` → `platform.idempotency_keys` → `platform.jobs` | spec; `platform.jobs`: M0 Task 11 (migration 0007; `OnTerminal` của hàng đợi chạy trước câu đổi trạng thái `jobs`); `data_deletion_requests`: M4 (Task M2-33 viết khung, M4-03 = Task 143 đã đối chiếu 25/11, khớp; đứng đầu nhóm vì transaction xử lý yêu cầu xóa chạm `channel.oauth_sessions` (nhóm 3) trước rồi mới đánh dấu yêu cầu xong, phần C mục 7c) |

Mã nhóm đã cấp (R4, A2-4): `12a` `reporting` (M1 giữ chỗ, M6 điền ở Task 225, M7 dùng), `12b` `platform` tệp (M1), `12c`
`platform.settings` (M3; dòng do Task M2-33 chèn), `12d` `content` (M5, Task 453), `12e` `invoice` (Hóa đơn điện tử, PR HD-1), `4a` `pos` (Bán tại quầy, PR Q-2; thứ tự 4 → 4a → 5).
Thứ tự 12 → 12a → 12b → 12c → 12d → 12e → 13; mã kế tiếp chưa dùng là `12f`. Trong
`inventory.stock_balances`: theo `(variant_id, warehouse_id)` tăng dần. Đường bắt đầu từ nhóm sau mà phải sửa nhóm
trước (sự kiện vận đơn đổi đơn và tồn) khóa dòng nhóm trước trước (luật đi kèm dưới đây).

## Luật đi kèm (chép nguyên ADR-46 điểm 4)

- **Trong cùng một bảng:** theo khóa chính tăng dần (`… ORDER BY id FOR UPDATE`). Bảng có khóa chính ghép thì theo
  thứ tự các cột của khóa; với `stock_balances` trong một kho, đây chính là luật `variant_id` tăng dần của 04 mục 5.5.
- **Dòng khách khóa bằng `FOR NO KEY UPDATE`** (Task 172, TD-5): chèn dòng có `customer_id` (sổ điểm, lượt mã, đơn) lấy
  `FOR KEY SHARE` dòng khách qua khóa ngoại. Đường sửa, hủy, mở lại đơn, hãng hoàn, nháp hết hạn không khóa khách trước,
  nên lấy khóa này sau khi đã giữ đơn, mã, `point_accounts` (nhóm 7, 10): ngược thứ tự với đường tạo đơn (khách →
  `point_accounts`). Hai khóa này không chặn nhau thì không có vòng chờ; `FOR UPDATE` thì có. Chỉ gộp, hoàn tác gộp, xóa và
  khôi phục khách (`LockCustomers`) còn dùng `FOR UPDATE`, và các đường đó không được chờ khóa nào ở nhóm sau. Xóa hoặc
  gộp nhóm nhiều hồ sơ (giữ `FOR UPDATE` theo `ORDER BY id`) vẫn có thể khóa chéo với lệnh trừ điểm qua hai hồ sơ của nhóm
  đó; chấp nhận vì `RetryTx` chạy lại, dữ liệu không sai. Kiểm bằng `TestRedeem_LockOrder`, `TestRedeem_LockOrderGroup`.
- **Tạo phiếu đổi hàng khóa khách trước đơn gốc** (30/12/2026): đơn thay thế khóa khách (`FindOrCreateForOrder`) trong lúc
  đơn gốc đã khóa `FOR UPDATE`, nên `order.Writer.CreateReturn` loại `exchange` gọi `customer.LockRoot` cho khách của đơn gốc
  trước khi khóa đơn đó; không thì chờ ngược với consumer `promotion_points` (khách → `order.Hold`). Phiếu khách trả, nhận
  hàng, đóng, hủy phiếu không khóa khách, chỉ lấy `FOR KEY SHARE` qua khóa ngoại. Đường mới nào vừa khóa một đơn có sẵn vừa
  tạo đơn cho khách cũng phải khóa khách trước. Kiểm bằng `TestCreateReturn_ExchangeLockOrderWithPoints`.
- **Sửa nhiều dòng một lần:** `UPDATE … WHERE id = ANY($1)` không bảo đảm thứ tự lấy khóa. Phải khóa trước bằng
  `SELECT … WHERE id = ANY($1) ORDER BY id FOR UPDATE` rồi mới sửa, hoặc chạy từng câu theo khóa tăng dần (như câu trừ
  có điều kiện cho từng biến thể khi tạo đơn).
- **Bắt đầu từ dòng ở nhóm sau:** đường nào khởi đầu từ một dòng ở nhóm sau mà phải sửa dòng ở nhóm trước (sự kiện
  vận đơn đổi trạng thái đơn; đơn nháp hết hạn nhả suất và trừ lại `flash_sale_claims`) thì khóa dòng nhóm trước
  trước (`SELECT … FROM orders WHERE id = $1 FOR UPDATE`), rồi mới khóa dòng nhóm sau.
- **Tin vào:** tìm hoặc ghi khách (nhóm 5) trước, rồi mới cập nhật hội thoại (nhóm 6).
- **Xoay vòng người phụ trách (M4, Task 160):** chạy trong tx của tin vào sau khi dòng `conversation.conversations`
  mới đã chèn, rồi khóa `conversation.page_settings` của Page — ngược thứ tự bảng của nhóm 6, được phép vì dòng hội
  thoại vừa chèn chưa đường nào khác chờ được (trừ lần chèn trùng luồng, vốn không giữ `page_settings`) và không đường
  nào giữ `page_settings` rồi chờ `conversations` (lưu cài đặt Page chỉ khóa `page_settings`). Đường mới nào giữ
  `page_settings` rồi khóa hội thoại phải xem lại ngoại lệ này. Gắn nhãn: `tags` (FOR SHARE) → `conversation_tag_links`.
- **Dọn hội thoại theo hạn giữ (M4, Task 164) — đã bỏ ở Task 713** (chủ shop 17/12: không xóa dữ liệu; ghi lại
  cho lịch sử): khóa trước mọi hội thoại của lô (`FOR UPDATE`, `id` tăng dần), rồi
  xóa `message_revisions`, `messages`, rồi xóa trong một câu các hội thoại đã khóa còn rỗng kèm
  `conversation_tag_links`, `conversation_assignments` (sau `messages` — ngược thứ tự bảng của nhóm 6, được phép vì đó
  chỉ là dòng của hội thoại đang giữ khóa: đường nào thêm nhãn, phân công cũng chờ khóa hội thoại), cuối cùng
  `platform.files` (12b, `id` tăng dần).
- **Khách trước hội thoại (C11, M4):** mọi đường của M4 khóa khách (nhóm 5) trước hội thoại (nhóm 6), kể cả đường chốt
  đơn từ comment live (khách gốc → hội thoại theo `id` tăng dần → đơn).
- **Đăng nhập (PQ-7, ADR-53):** các transaction rời, băm mật khẩu ở giữa, không giữ khóa nào lúc băm. (1) Tính trước một lần thử: chỉ
  khóa **một** dòng, `user_devices` (máy quen) hoặc `user_credentials` (còn lại); chờ khóa tối đa 100 ms, không chạy lại. (2) Tạo phiên:
  `users` (`FOR NO KEY UPDATE`) → `user_credentials` (chỉ đường thường; đường máy quen chỉ đọc) → `user_devices` → `user_sessions` → chèn
  dòng mới. Nhiều dòng trong một bảng thì theo `id` tăng dần. Bước `user_sessions` khóa **chung một lượt** phiên thừa của người đó và phiên cũ
  mà trình duyệt đang mang, phiên này có thể của người khác cùng shop; không khóa dòng `users` của người kia. Khóa tài khoản, đặt lại mật khẩu (PQ-8)
  đi cùng thứ tự, bắt đầu bằng `users` `FOR UPDATE`, nên không chen vào giữa bước 2 được. Ghi `last_seen_at` là transaction riêng, một dòng
  `user_sessions`.
- Hai đường chính đã khớp bảng: lượt mua flash sale của ADR-40 khóa `flash_sale_claims` (10) → `flash_sale_units`
  bằng `SKIP LOCKED` (11) → tạo đơn (dòng mới) → `idempotency_keys` (13); tạo đơn bán thường tạo đơn (dòng mới) →
  `coupons` (10) → `stock_balances` (11) → `idempotency_keys` (13).
- Đơn web (Task 193, `order.Writer.CreateFromWeb`): báo giá lại không khóa → đường tạo đơn bán thường trong một
  savepoint (khách (5) → đơn mới (7) → `coupons` (10) → `stock_balances` (11)) → ghi cột web lên đơn, dòng vừa chèn →
  danh tính `web_account` (khóa lại dòng khách đã giữ ở nhóm 5, không chờ mới) → `idempotency_keys` (13).
- **Giá vốn lúc giao xong (BC-1, 0814):** đường giao (`Consume`, `ConsumeByItems`, `ConsumePartial`) chỉ **đọc**
  `inventory.variant_costs`, không khóa, trong câu đổi dòng giữ hàng, tức sau khi đã khóa `stock_balances`. Không khóa
  (kể cả `FOR SHARE`) vì đơn giao thẳng từ held khóa số dư ở bước đi giao trước, khóa Giá vốn sau đó là ngược thứ tự
  với phiếu nhập và gây deadlock. Số đọc được vẫn đúng: đường đổi Giá vốn giữ khóa số dư mọi kho của mã tới lúc commit,
  nên ai đang giữ một số dư của mã thì Giá vốn đã commit của mã đó không đổi. Đường mới nào sửa `variant_costs` phải
  khóa số dư mọi kho của mã như vậy. Kiểm bằng `TestIssueCost_ConcurrentReceipt`.
- **Sửa, xóa phiếu đã ghi sổ (KHO-5, 0815)** và ghi sổ phiếu nhập: `stock_documents` → `stock_document_lines` →
  `stock_document_revisions` → `variant_costs` → `stock_balances` **ở mọi kho** của các mã, theo (`variant_id`,
  `warehouse_id`). Câu `EnsureAndLockBalances` chèn dòng số dư còn thiếu và khóa dòng đã có trong **một lượt** theo khóa.
  Không tách thành chèn hết rồi mới khóa: transaction khác sẽ chờ dòng vừa chèn trong khi giữ dòng mình cần. Bù trừ kiểm
  kho (`EnsureStocktakeBalances`) theo cùng luật.
- **Bảng mới** được xếp vào bảng này trong cùng commit với migration tạo ra nó. Review của task có migration kiểm việc
  này.

## Khóa tư vấn (advisory)

- `identity` tên vai trò (M1 Task M1-56): tạo vai trò và sửa vai trò lấy `pg_advisory_xact_lock` theo tenant
  (`queries/identity/roles.sql` `LockRoleNames`) **trước mọi khóa dòng**, rồi mới khóa `identity.roles`. Chỉ hai đường
  này lấy khóa đó, nên không tạo vòng chờ với đường khóa dòng.
- `catalog` áp bản nhập Excel (M1 Task M1-47b): việc `catalog.import.apply` lấy `pg_advisory_xact_lock` theo (tenant,
  người bán) (`queries/catalog/imports.sql` `LockImportApplySeller`) **trước mọi khóa dòng**, rồi khóa `catalog.imports`
  → danh mục (chia sẻ, id tăng dần) → mẫu có sẵn của plan (id tăng dần, `LockProductsByIDs`) → biến thể. Chỉ đường này
  lấy khóa đó: hai lần áp của cùng người bán chạy lần lượt, lần sau kiểm lại trên dữ liệu lần trước vừa ghi.
- `cash` sổ COD theo vận đơn (M3 Task M3-29): đường ghi chọn bút toán theo số dư hiện tại của một vận đơn (consumer
  `cash` theo `shipment.status_changed`; chốt bảng kê M3-32, điều chỉnh M3-33 khi làm phải lấy cùng khóa) lấy
  `pg_advisory_xact_lock` theo vận đơn (`queries/cash/cod.sql` `LockShipmentCOD`, khóa `cash.cod:<shipment>`) **trước
  mọi khóa dòng của nhóm 9**, rồi mới đọc số dư và chèn bút toán (`cod_transfers`, `cod_ledger_entries` chỉ chèn). Hai
  đường cùng vận đơn chạy lần lượt; đường nhiều vận đơn lấy khóa theo mã vận đơn tăng dần. Chốt bảng kê (M3-32,
  Task 123): đường HTTP chỉ đổi trạng thái bảng kê theo version; consumer `cash_statements` ghi tiền theo lô ≤ 200 dòng
  có vận đơn mỗi transaction (`statement.PostBatch`): khóa tư vấn các vận đơn của lô theo mã tăng dần → khóa
  `cod_statements` (tăng version) → khóa `cod_statement_lines` của lô theo `line_no` → chèn bút toán. Lô nhỏ để số khóa
  tư vấn mỗi transaction không vượt bảng khóa (`max_locks_per_transaction` × `max_connections`).
- `promotion` lượt phát quà sinh nhật (M5 Task 468): `promotion.Writer.RunBirthdayGifts` (lịch `promotion.birthday_run`
  và "Tạo mã ngay") lấy `pg_try_advisory_xact_lock` theo tenant (`queries/promotion/birthday.sql` `TryBirthdayRunLock`,
  khóa `promotion.birthday_run:<tenant>`) **trước mọi khóa dòng**; không lấy được → `ErrRunInProgress` ngay (không chờ),
  nên không tạo vòng chờ. Sau đó: đọc cài đặt không khóa → chèn `birthday_runs` → mỗi nhóm hạn một savepoint
  (`EnsureWebBatch`: `coupon_batches` → `coupons`, rồi chèn `birthday_gifts`) → cập nhật dòng lượt vừa chèn.

- `customer` tìm-hoặc-tạo theo danh tính kênh (M4 Task 152, 05 mục 1): `customer.Writer.FindOrCreateByIdentity` lấy
  `pg_advisory_xact_lock` theo (tenant, loại, phạm vi, giá trị) (`queries/customer/channel_identity.sql`
  `LockChannelIdentity`, khóa `customer.channel_identity:<tenant>:<loại>:<phạm vi>:<giá trị>`) **trước mọi khóa dòng
  của nhóm 5**; bên gọi (đường tin vào, comment của M4) không giữ dòng nào từ nhóm 5 trở về sau trước khi gọi. Hai đường
  lấy khóa đó: đường này (tin nhắn và comment đầu tiên của cùng một người chạy lần lượt, ra một hồ sơ) và
  `customer.Writer.AttachChannelIdentity` (M4 Task 158, OnDone của lệnh nhắn riêng gắn PSID người nhận cho hồ sơ có
  sẵn: khóa tư vấn → khóa dòng khách, sau `NoteBlockedUntil` nhóm 3, trước hội thoại, tin nhóm 6). Sau đó: đọc chủ danh
  tính không khóa → (chưa có) tạo khách, danh tính là dòng mới.

- `promotion` tặng mã cho nhóm khách (Chăm sóc khách đợt 2): lấy `pg_advisory_xact_lock` theo tenant
  (`queries/promotion/care.sql` `LockCareGifts`, khóa `promotion.care_gift:<tenant>`) **trước mọi khóa dòng**, để hai lần tặng
  cùng lúc nối tiếp nhau và lần sau thấy mã lần trước đã tạo. Sau đó chỉ chèn: `coupon_batches` → `coupons` → `care_tasks`.
- `cash` ghép hai mã của một giao dịch ngân hàng (TT-6, migration 0909): `cash.Ingest` lấy `pg_advisory_xact_lock` theo
  (tài khoản nhận, số tiền) (`queries/cash/bank_transactions.sql` `LockBankTxnMatch`, khóa
  `cash.bank_txn:<tài khoản>:<số tiền>`) **trước mọi khóa dòng**, mỗi transaction đúng một khóa (mỗi transaction chỉ ghi
  một giao dịch). Webhook và lần hỏi lại của cùng một khoản tiền mang hai mã khác nhau nên phải lần lượt đi qua bước ghép.
  Sau khóa: đọc dòng đã mang mã → không có thì đọc **không khóa** dòng của đường kia cùng khoản tiền (`TwinCandidate`) và
  ghi `twin_txn_id` lên nó (`SetBankTransactionTwin`, khóa đúng một dòng `cash.bank_transactions`); ghép được thì **dừng,
  không khóa gì thêm**. Riêng dòng đang bị giữ vì nghi trùng (`possible_duplicate`, chưa có phiếu thu) nay được đường kia
  báo với một mã riêng: khóa đơn (nhóm 7) → lượt → ghi phiếu thu → **rồi mới** ghi lên dòng giao dịch, đúng thứ tự đơn trước
  giao dịch. Không ghép được: đọc không khóa xem đường kia còn dòng chưa ghép cùng mã chuyển khoản không
  (`PossibleBankTransactionTwin`), chèn dòng mới; có thì dừng (lý do `possible_duplicate`, không khóa đơn, lượt), không có
  mới khóa đơn (nhóm 7), lượt như TT-5. Đường xử lý tay một dòng `possible_duplicate` (TT-7) phải lấy khóa tư vấn này trước,
  để không gắn tay cùng lúc với lần tự ghi. Mọi lệnh xử lý tay của TT-7 (`internal/modules/cash/bank_resolve.go`
  `lockReviewTxn`: gắn, ghi dòng nghi trùng, đóng dòng, chuyển sang COD, khôi phục đơn) đều lấy khóa tư vấn này trước, rồi
  đơn (nhóm 7), rồi **dòng giao dịch** để kiểm lại `version`, `state`, `payment_id`, sau đó mới tới lượt, phiếu thu, khoản
  phải hoàn. Dòng giao dịch vì thế bị khóa sớm hơn chỗ của nó trong bảng nhóm 9; không thành vòng vì mọi đường chạm một dòng
  giao dịch (`Ingest`, các lệnh này) đã xếp hàng ở khóa tư vấn cùng (tài khoản, số tiền), và mọi đường chạm lượt, phiếu thu,
  khoản phải hoàn của một đơn đã xếp hàng ở khóa đơn. Tự đóng dòng chuyển thiếu khi đơn đủ tiền (migration 0912,
  `internal/modules/cash/bank_autoclose.go` `closeUnderpaid`, gọi từ `applyTotals`, `ReopenOrder`, `SyncAttempt` và consumer
  `cash_refunds` qua `closeSettled`; dòng chờ hoàn khách của chính đơn cũng vậy: `closeRefunded`, gọi từ `payRefund`, `WaiveRefund` và consumer đó, khóa
  sau `cash.refund_obligations`): đường làm đơn đủ tiền (báo có, gắn tay, ghi dòng nghi trùng, phiếu thu tay, sửa
  tiền trả trước, chi hoàn, mở lại đơn, sửa đơn rẻ đi, consumer tính lại sau `order.updated`, `payment.received`) đang giữ khóa
  đơn (nhóm 7) thì `UPDATE` các dòng `review/underpaid` **của chính đơn đó** (`CloseUnderpaidOfOrder`). Gửi hãng cũng đi đường này
  (`CloseUnderpaidShipped` trong móc `fulfillment.Deps.OnShipped`: đơn đã khóa, vận đơn đã ghi, rồi mới tới dòng chuyển thiếu của
  đơn và lượt đang chờ). Có đường tới đây sau khi đã khóa
  lượt, phiếu thu, mã giảm giá, tồn (nhóm 9, 10, 11), tức dòng giao dịch bị khóa trễ hơn chỗ của nó; không thành vòng vì dòng
  chuyển thiếu luôn có `order_id`, mọi lệnh xử lý tay chạm nó đều đã giữ khóa đúng đơn đó trước, còn `SetBankTransactionTwin`
  giữ dòng mà không chờ khóa nào khác. Đường này không lấy khóa tư vấn của dòng bị đóng (khác số tiền với giao dịch đang ghi):
  lệnh xử lý tay tới sau thấy `version` đã tăng → `ErrBankTxnChanged`. Lịch `cash.poll_bank`, hỏi trước khi đóng lượt
  quá hạn, Kiểm tra lại, Tải giao dịch đều gọi nhà cung cấp **ngoài** transaction rồi ghi từng giao dịch trong transaction
  riêng qua `Ingest`. Lệnh kiểm kết nối `cash.check_provider`: bấm kiểm khóa dòng `payment_provider_accounts` `FOR UPDATE`
  rồi ghi lệnh vào `platform.jobs` (nhóm 13); kết quả ghi trong transaction đổi trạng thái lệnh: khóa lại đúng dòng tài khoản đó `FOR UPDATE` (`LockProviderHealth`) rồi
  một câu `UPDATE` có điều kiện `version`. Lịch `cash.check_providers` (tự kiểm kết nối, migration 0914) gọi nhà cung cấp
  ngoài transaction, rồi mỗi lần ghi (kết quả kiểm, mốc đã cảnh báo, mốc tải bù) là một transaction ngắn chỉ chạm một dòng
  `payment_provider_accounts`; tải bù đi qua Tải giao dịch (`Ingest`, mỗi giao dịch một transaction), không giữ khóa tài khoản.
- `fulfillment` thêm dòng phí ship báo khách (Cài đặt CD-2): lấy `pg_advisory_xact_lock` theo tenant
  (`queries/fulfillment/fee_rules.sql` `LockFeeRuleLimit`) trước mọi khóa dòng, để hai người cùng thêm không vượt trần
  100 dòng. Sửa, xóa không lấy khóa này; không đường nào khác lấy, nên không khóa chéo.
- `affiliate` (Task 289, 293): duyệt và kích hoạt lại CTV lấy `pg_advisory_xact_lock` theo tenant
  (`queries/affiliate/affiliates.sql` `LockActivation`) **trước mọi khóa dòng** rồi đếm số CTV đang hoạt động (giới hạn
  giai đoạn thử). Xử lý đơn lấy khóa theo đơn (`LockOrder`) trước mọi khóa dòng nhóm 12: sự kiện đơn, nhân viên đổi ghi
  nhận và lượt duyệt hoa hồng của cùng một đơn chạy lần lượt. Từ CTV-7 khóa đó theo **đơn gốc ngoài cùng** của chuỗi đơn
  đổi (`lockOrders`), vì xét đơn đổi cần đơn gốc. `ApproveDue` lấy khóa của mọi đơn đến hạn theo mã đơn gốc tăng dần, rồi
  khóa một lần mọi CTV dính tới chúng theo `id` tăng dần (`lockAffiliates`); không đường nào khóa thêm đơn khi đã giữ
  dòng CTV. Duyệt hồ sơ nhận tiền (`Writer.VerifyProfile`, CTV-9) lấy `pg_advisory_xact_lock` theo tenant
  (`queries/affiliate/identity.sql` `LockIdentity`) trước khi khóa dòng CTV, để hai hồ sơ cùng CCCD duyệt song song không
  cùng qua. Không đường nào giữ hai trong ba khóa này. Duyệt đề nghị (`Writer.DecideRequest`, CTV-8) khóa theo đơn
  (`lockOrders`) → CTV → dòng `change_requests` → ghi nhận; đề nghị cộng số dư không có khóa đơn; tạo đề nghị chỉ chèn dòng
  mới sau khi đã khóa đơn, CTV.
- `invoice` lập hóa đơn của đơn (HD-3): consumer `order.delivered`, tạo tay (`draftOrder`) và lưu thông tin xuất hóa đơn
  của đơn (`PutOrderBuyer`) lấy `pg_advisory_xact_lock` theo (tenant, đơn) (`queries/invoice/invoices.sql`
  `LockOrderInvoice`, khóa `invoice.order:<tenant>:<đơn>`) **trước mọi khóa dòng** của nhóm 12e, nên nháp không mang
  người mua vừa bị sửa. Chỉ hai đường này lấy khóa đó và không đường nào giữ khóa dòng `invoice.*` trước khi lấy nó;
  dòng đơn (`ord.orders`) không bị khóa.
- `invoice` hóa đơn điều chỉnh (HD-5, `adjust.go`): consumer `order.returned`, `order.partially_returned`,
  `order.delivery_reversed` và `order.delivered` của đơn giao lại cũng lấy khóa theo (tenant, đơn) đó trước, rồi
  `invoice.entities` `FOR SHARE` (chỉ khi shop bật tự phát hành, như `Service.Issue`), rồi dòng hóa đơn bán của đơn
  `FOR UPDATE` (`LockAdjustOrigin`), rồi mới tới các hóa đơn điều chỉnh của nó (`LockPendingAdjusts`, theo `id` tăng
  dần), dòng hàng, lịch sử, `platform.jobs`. Hóa đơn điều chỉnh sinh sau hóa đơn gốc nên `id` (uuidv7) lớn hơn: khóa
  gốc trước, điều chỉnh sau vẫn là `id` tăng dần của `invoice.invoices`. Tạo lại (`Rebuild`) đọc hóa đơn gốc của các
  hóa đơn điều chỉnh trong lô (`AdjustOrigins`, không khóa) rồi khóa cả hai trong một câu theo `id` tăng dần; Xóa, Tạo
  lại hóa đơn bán khóa nó trước rồi mới khóa các hóa đơn điều chỉnh chờ của nó. Hai đường này không lấy khóa theo đơn
  (không cần: chúng không chèn hóa đơn), nên không có vòng chờ với consumer. Lệnh phát hành xong
  (`applyIssued`, `settleIssue`) đang giữ dòng hóa đơn gốc thì chuyển trạng thái các hóa đơn điều chỉnh chờ của nó
  (`PromoteAdjusts`, khóa theo `id` tăng dần).

## Luật cho mốc sau (Q-X4, C14)

- Thêm bảng vào nhóm có sẵn: **chèn** tên bảng vào đúng chỗ trong ô, không viết lại cả nhóm; ghi mốc và task ở cột
  "Mốc thêm".
- Nhóm mới đặt giữa hai nhóm dùng số kèm chữ (`12a`, `12b`…). Mỗi mã nhóm chỉ dùng một lần; mốc sau lấy chữ kế tiếp
  chưa dùng.
- Chỗ spec chưa nói: nhóm của mốc trước đứng trước, mốc sau xếp theo.
- Không chép lại hay ghi đè dòng đã có; không tạo tệp thứ tự khóa khác.

## Bảng M0 ngoài thứ tự nhóm

(a) **Chỉ chèn, không khóa dòng đã có:** `identity.audit_logs` (M0 Task 8), `platform.domain_events` (M0 Task 13),
`platform.webhook_deliveries` (M0 Task 14; `ON CONFLICT DO NOTHING`), `platform.alert_events` (M0 Task 19),
`platform.backup_runs` (M0 Task 19).

(b) **Chỉ sửa trong transaction riêng, không chung transaction với bảng nghiệp vụ:** `platform.schedules` (M0 Task 13;
Ticker khóa `schedules` rồi chỉ chèn `jobs`), `platform.metrics_minute` (M0 Task 10), `platform.process_heartbeats`
(M0 Task 10), `platform.error_events` (M0 Task 20), `platform.migration_checksums` (M0 Task 4; chỉ vai trò `migrate`,
dưới `pg_advisory_lock(727001)`).

(c) **Ngoại lệ đã biết:** hai đường `POST /api/v1/platform/jobs/{id}/retry` và `…/abandon` (M0 Task 12) sửa dòng
`platform.jobs` như dòng nghiệp vụ rồi mới `Claim.Complete` sửa `platform.idempotency_keys`. Không đường nào khóa
`idempotency_keys` rồi mới sửa dòng `jobs` đã có (bước ghi nhận khóa của Task 9 chạy trong transaction riêng), nên hai
thứ tự không gặp nhau.

(d) **Bảng M1 ngoài thứ tự nhóm** (Task M1-25 viết trước): `platform.file_sync_runs` (M1-45; chỉ `INSERT` bằng role
`crm_filesync`, không RLS), `platform.file_purposes` (M1-41; danh mục tĩnh, chỉ migration ghi, không RLS),
`inventory.stock_ledger` (M1-28; sổ chỉ ghi thêm, trigger chặn `UPDATE`/`DELETE`, không khóa dòng đã có).

(e) **Bảng M2 ngoài thứ tự nhóm** (Task M2-02 viết trước): chỉ chèn, không khóa dòng đã có — `customer.customer_notes`
(M2-03; trigger chặn `UPDATE`/`DELETE`), `ord.order_notes` (M2-05; chỉ ghi thêm); danh mục tĩnh không theo tenant,
chỉ migration ghi — `customer.admin_units` (M2-04), `customer.old_admin_units` và `customer.admin_unit_successors`
(0847, địa giới trước sáp nhập); chỉ sửa trong transaction riêng (đổi tên, màu nhãn), không chung
transaction với bảng khác — `customer.customer_tags` (M2-03; gắn nhãn cho khách khóa `customer_tag_links`, không khóa
`customer_tags`). Riêng Nhóm khách (0874) lưu tên nhãn và quy tắc trong một transaction, khóa `customer_tags` →
`customer_tag_rules` như `DeleteTag`, không chạm khách.

(f) **Bảng M3 ngoài thứ tự nhóm** (Task M2-33 viết khung, M3-04 đối chiếu 20/11 với migration 0300–0306): chỉ chèn,
không khóa dòng đã có — `fulfillment.callback_task_logs`, `cash.reconcile_findings`. Test `TestLockOrder_M3TablesListed`
đòi mọi bảng `CREATE TABLE` của `migrations/03*.sql` có tên trong tệp này.

(g) **Bảng PQ-7 ngoài thứ tự nhóm** (ADR-53): `identity.login_attempts` chỉ chèn, trigger chặn `UPDATE`/`DELETE`, không khóa dòng
đã có.

Bảng phiên bản của goose `platform.goose_db_version` (M0 Task 4) chỉ do goose ghi trong lần chạy migrate, dưới cùng
khóa advisory; không mã ứng dụng nào chạm.
