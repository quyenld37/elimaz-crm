# Thanh toán trực tuyến, phần máy chủ (việc 7, 8): plan kỹ thuật

> **Cho phiên code:** mỗi mục "PR" là một nhánh và một pull request. Làm lần lượt, bước nào xong đánh dấu `- [x]`.
> Đọc trước: `luat-chung-3-module.md`. Tiến độ ghi ở `tien-do-cac-module-con-lai.md`. Tên hàm, số dòng lấy từ `main` ngày 30/12 (`3606befff`): trước khi code đọc lại, khác thì theo mã.

**Mục tiêu:** khách chuyển khoản theo mã QR thì CRM tự ghi tiền vào đúng đơn, đúng một lần; đơn chờ tiền không đi tiếp được; tiền về lệch luôn được ghi và có người xử lý.

**Cách làm:** không lập module mới, mọi thứ nằm trong `internal/modules/cash` (đã thuộc `HIGH_RISK_DIRS`, đã có chỗ `paymentsInbound()`). Ba bảng mới: tài khoản nhà cung cấp, lượt thanh toán, giao dịch ngân hàng. Giao dịch ngân hàng **ghi trước, quyết sau**: webhook và job tự hỏi lại cùng đổ về một hàm `Ingest`, hàm thuần `Decide` chọn việc phải làm. Tiền gắn được vào đơn thì luôn thành một dòng `cash.payments`; phần thừa, phần của đơn đã hủy do bộ tính khoản phải hoàn đang có (`cash/internal/refunds`) lo. Đơn chờ tiền là đơn `new` có `pending_reason = 'awaiting_payment'`. Nhà cung cấp đứng sau một giao diện, SePay là lớp nối đầu tiên.

**Công nghệ:** Go, pgx, sqlc, ogen, goose. Không thêm thư viện: chuỗi VietQR tự dựng bằng hàm thuần, ảnh QR do màn và web vẽ (`uqr` đã có). **Spec:** `docs/plan/thanh-toan-truc-tuyen.md`, `docs/luong-nhanh/thanh-toan-truc-tuyen.md`. **Làn:** B.

## Khác plan module (chủ shop duyệt cả bốn đề xuất 30/12/2026: "Duyệt, dựng màn")

| # | Plan module ghi | Mã đang chạy | Đề xuất |
|---|---|---|---|
| 1 | Khôi phục đơn: đơn về **Mới** | `Writer.Reopen` (`order/reopen.go:43`) đưa đơn về **Đã xác nhận** | Theo mã đang chạy. Đơn đã trả đủ thì Đã xác nhận là đúng bước kế |
| 2 | Tiền không khớp đơn nào → "Hoàn tiền khách" mở khoản phải hoàn | `cash.refund_obligations` bắt buộc có đơn | Giao dịch không có đơn: đánh dấu "Đã hoàn tay" ngay trên giao dịch, bắt nhập ghi chú. Có đơn thì khoản phải hoàn tự mở như plan |
| 3 | Khóa webhook hiện 4 ký tự cuối | Tài khoản SPX chỉ trả `hasCredentials` | Làm như SPX: ghi "Đã có khóa". Không trả lại ký tự nào của khóa |
| 4 | Quyền "Cổng thanh toán và Bank QR Code" | Dòng 480 `functions.tsv` đang `locked`, chưa có khóa quyền | Thêm khóa `payment.settings.manage`, mặc định chỉ chủ shop |

## Chỗ dễ sai, người soát xem kỹ

1. Một giao dịch ghi tiền hai lần (webhook gửi lại, webhook và job cùng lúc). `TestIngest_Duplicate`, `TestIngest_Concurrent` (TT-5).
2. Tiền về mà không ghi vào đâu: đơn đã hủy, đã gửi hãng, trả thừa, không khớp mã. `TestDecide` đủ bảng ca, `TestIngest_NeverDrops` (TT-5).
3. Đơn chưa trả tiền vẫn được xác nhận, gửi hãng. `TestConfirm_AwaitingPayment`, `TestLockShippable_AwaitingPayment`, `TestAutoDispatch_SkipsAwaitingPayment` (TT-2).
4. Hủy đơn quá hạn đúng lúc tiền về. `TestExpire_RaceWithIngest`, `TestExpire_ChecksProviderFirst` (TT-4, TT-6).
5. Form đơn cũ lưu lại làm mất tiền hệ thống đã ghi (`SetPrepaid` ghi số đích). `TestSetPrepaid_KeepsBankReceipts` (TT-5).
6. Webhook giả mạo, hoặc khóa của shop này dùng cho shop khác. `TestSePay_VerifyRouted`, `TestSePay_OtherTenant` (TT-5).
7. Khóa API, SĐT, số tài khoản, nội dung chuyển khoản lọt vào log, audit, lỗi trả về. `TestBankTxn_LogValue`, `TestProviderAccount_NeverReturnsSecret` (TT-3, TT-5).
8. Mã QR sai số tiền hoặc sai CRC: khách quét ra số khác. `TestVietQR_KnownSamples` (TT-4).
9. Số tiền QR lấy từ số web gửi thay vì `grandTotal` của CRM. `TestWebOrder_QRUsesServerTotal` (TT-4).

## Thứ tự và cổng chặn

| PR | Việc | Màn nào chờ | Cổng |
|---|---|---|---|
| TT-0 | Gọi SePay thật một lần | | **Chủ shop:** tài khoản ngân hàng, OK tạo tài khoản SePay |
| TT-1 | Người ghi tiền là "Hệ thống" | Việc 2 | Không |
| TT-2 | Đơn chờ thanh toán, lý do hủy quá hạn | Việc 2 | Không |
| TT-3 | Cài đặt và tài khoản nhà cung cấp | Việc 1 | Không |
| TT-4 | Lượt thanh toán, chuỗi VietQR, API cho web, hết hạn | Việc 2, 3; web | TT-1, TT-2, TT-3 |
| TT-5 | Giao dịch ngân hàng, webhook SePay | Việc 4, 5 | TT-4, **TT-0** |
| TT-6 | Gọi SePay: tra giao dịch, tự hỏi lại, kiểm tra kết nối | Việc 1, 2, 4 | TT-5, **TT-0** |
| TT-7 | Màn Xác nhận thanh toán và xử lý tiền lệch | Việc 4, 5 | TT-5 |
| TT-8 | Link thanh toán, Chuyển sang COD | Việc 2, 3 | TT-4 |

TT-1, TT-2, TT-3 không chờ nhau, không chờ TT-0. TT-5 và TT-6 chỉ viết sau TT-0: webhook thật khác tài liệu thì theo webhook thật.

---

## PR TT-0. Gọi SePay thật một lần

**Model:** Opus. Không đổi mã CRM. **Tệp:** tạo `docs/carriers/sepay.md`, `internal/adapters/sepay/testdata/*.json` (đã thay hết dữ liệu thật).

- [x] Chủ shop cho: ngân hàng, loại đăng ký kinh doanh, OK tạo tài khoản SePay. Mật khẩu và mã xác nhận do chủ shop tự nhập.
- [ ] Trỏ webhook về một địa chỉ thu tạm; chuyển thật 10.000đ theo QR tự dựng (tài khoản chính, mã trong nội dung). Chép nguyên văn header và thân. *(31/12: mới chép header và thân của giao dịch giả lập ở Test mode; chưa chuyển thật.)*
- [x] Trả lời bằng kết quả thật, ghi vào `sepay.md` (31/12, Test mode). Đã thấy thật: header và thân webhook, `id` giữ nguyên khi phát lại thủ công, câu trả lời `{"success": true}`, có sandbox. **Chưa kiểm:** công thức chữ ký, tự gửi lại khi lỗi, `id` có trùng giữa Test mode và Live, QR tự dựng có sinh webhook, ngân hàng đổi nội dung thế nào, API tra giao dịch, chuyển thiếu, độ trễ thật (mới đo một lần ở Test mode):
  - QR tự dựng theo chuẩn VietQR có sinh webhook không (tài liệu ghi QR tĩnh NAPAS của cổng thanh toán thì không).
  - Kiểu xác thực webhook (header nào), thân có những trường nào, `id` giao dịch có ổn định giữa các lần gửi lại.
  - Câu trả lời SePay đòi (`{"success": true}`?), hạn trả lời, lịch gửi lại.
  - Nội dung chuyển khoản bị ngân hàng đổi thế nào (thêm chữ, bỏ dấu cách, viết hoa).
  - Webhook có tài khoản và tên người chuyển không.
  - API tra giao dịch: địa chỉ, tham số ngày, giới hạn gọi.
  - Ngân hàng của shop có tài khoản ảo theo đơn không; SePay đếm giao dịch thế nào; có sandbox không.
  - Chuyển thiếu, chuyển sai nội dung: webhook ra sao.
  - Độ trễ từ lúc chuyển tới lúc webhook về (3 lần).
- [ ] SePay không nhận tài khoản của shop, hoặc QR tự dựng không sinh webhook: **dừng**, báo chủ shop kèm phương án (tài khoản ảo, payOS).

## PR TT-1. Người ghi tiền là "Hệ thống"

**Model:** Opus. **Tệp:** tạo `migrations/08xx_cash_payment_actor_type.sql`; sửa `queries/cash/payments.sql`, `internal/modules/cash/payments.go`, `internal/queries/order_timeline_dynsql.go`, `internal/httpapi/handlers_payments.go` và test.

```sql
ALTER TABLE cash.payments ADD COLUMN actor_type text NOT NULL DEFAULT 'staff'
  CHECK (actor_type IN ('staff','system'));
ALTER TABLE cash.payments ALTER COLUMN actor_id DROP NOT NULL;
ALTER TABLE cash.payments ADD CONSTRAINT payments_actor_check
  CHECK ((actor_type = 'staff') = (actor_id IS NOT NULL)) NOT VALID;  -- rồi VALIDATE
```

- `cash.Actor{Type, ID}` đã có `Type`; `InsertPayment` ghi thêm `actor_type`, `actor_id` NULL khi là hệ thống.
- `PaymentView.ActorID` thành con trỏ. `paymentOut`: hệ thống thì bỏ `actor` (hợp đồng `Payment.actor` đã là tùy chọn).
- `order_timeline_dynsql.go:74,80`: đọc `actor_id` có thể NULL, `actorType` lấy từ cột thay cho hằng `actorStaff`. Màn đã hiện "Hệ thống" khi không có `actor` (`timelineRules.ts:114`).
- `cash.payments_v`: nối `actor_type` vào cuối, cập nhật `docs/views.md`.

- [ ] **Bước 1: test thất bại.** `TestRecordPayment_SystemActor`, `TestPayments_ActorCheck` (staff thiếu id, system có id → lỗi), `TestOrderTimeline_SystemPayment` (không vỡ, `actorType = system`), `TestListOrderPayments_SystemHasNoActor`.
- [ ] **Bước 2:** sửa → `make gen` → `go build ./...`, `go vet` → `reviewer` (`model: opus`) ĐẠT → pull request → CI xanh → đánh ✅.

## PR TT-2. Đơn chờ thanh toán, lý do hủy quá hạn

**Model:** Opus. **Tệp:** tạo `migrations/08xx_ord_awaiting_payment.sql`; sửa `internal/modules/order/{confirm.go,cancel.go}`, `internal/state/` (hằng lý do chờ), `internal/modules/order/orderview/label.go`, `internal/queries/orders_dynsql.go` (~293), `internal/modules/fulfillment/area_create.go` (`lockShippable`), `internal/httpapi/errors_order.go`, `openapi/openapi.yaml`, `errors_snapshot_test.go` và test.

- Migration: nới CHECK `pending_reason` thêm `awaiting_payment`; nới `orders_cancel_reason_q18_check` thêm `payment_timeout` (bỏ, thêm `NOT VALID`, `VALIDATE`, như 0801).
- `SetPending` (`confirm.go:79`): nhận thêm `awaiting_payment`. Thêm `ClearPending` cho lý do này nếu chưa có hàm gỡ.
- `Confirm` (`confirm.go:33`): `awaiting_payment` → `ErrAwaitingPayment` (409 `awaiting_payment`).
- `lockShippable`: đơn có `pending_reason = 'awaiting_payment'` → cùng lỗi. `excludeReason` (`auto_dispatch_eval.go:233`) đã bỏ qua mọi lý do chờ ngoài `discount_approval`: chỉ thêm test.
- Nhãn danh sách: `awaiting_payment` (`orderview/label.go`), đếm ở `countOrders`. Thêm vào enum nhãn của OpenAPI; hợp đồng chỉ mở rộng.
- `validCancelReason` (`cancel.go:374`) nhận `payment_timeout` cho người hủy là hệ thống; `orderview.CancelKindOf` xếp vào `system` ("Hệ thống hủy").
- Hủy đơn đang chờ (khách, nhân viên): như cũ, không cần gỡ lý do chờ trước.

- [ ] **Bước 1: test thất bại.** `TestConfirm_AwaitingPayment`, `TestLockShippable_AwaitingPayment`, `TestAutoDispatch_SkipsAwaitingPayment`, `TestSetPending_AwaitingPayment_OnlyNew`, `TestCancel_PaymentTimeout_SystemOnly`, `TestCancelKindOf_PaymentTimeout`, `TestOrderLabel_AwaitingPayment`, `TestCountOrders_AwaitingPayment`.
- [ ] **Bước 2:** như TT-1.

## PR TT-3. Cài đặt và tài khoản nhà cung cấp

**Model:** Opus. **Tệp:** tạo `migrations/08xx_cash_payment_provider.sql`, `internal/modules/cash/{provider_accounts.go,pay_settings.go}` và test, `queries/cash/provider_accounts.sql`, `internal/httpapi/handlers_payment_settings.go` và test; sửa `internal/modules/cash/wire.go`, `cmd/crm/wire_m3.go` (thêm `Keys` vào `cash.Deps`), `internal/modules/identity/{permissions.go,roles.go,functions.tsv,permissions_test.go}`, `docs/quyen.md`, `openapi/openapi.yaml`, ADR-46, `console/src/shared/khung/perms.ts`.

```sql
CREATE TABLE cash.payment_provider_accounts (
  id uuid PRIMARY KEY DEFAULT uuidv7(), tenant_id uuid NOT NULL REFERENCES platform.tenants (id),
  provider text NOT NULL CHECK (provider IN ('sepay')),
  bank_bin text NOT NULL, bank_name text NOT NULL, account_number text NOT NULL, account_name text NOT NULL,
  api_key_enc bytea, api_key_kid text, webhook_key_enc bytea, webhook_key_kid text,
  route_key text NOT NULL,                      -- 32 chữ số và chữ, như carrier_accounts (0291)
  status text NOT NULL CHECK (status IN ('active','paused')),
  last_check_at timestamptz, last_check_result text, last_webhook_at timestamptz,
  version bigint NOT NULL DEFAULT 1, created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
  UNIQUE (tenant_id, id), UNIQUE (tenant_id, provider), UNIQUE (route_key));
SELECT platform.enable_tenant_rls('cash.payment_provider_accounts');
```

- Chép cách làm của `fulfillment/accounts.go`: `PutCredentials` (:340) dùng `Keyring.Seal` với AAD `{TenantID, Table, Column, RowID}`; view chỉ trả `hasApiKey`, `hasWebhookKey`, kết quả kiểm; `webhookUrl` (`/hooks/sepay/{routeKey}`) chỉ trả cho người có quyền quản lý. Đăng ký `platform.tenant_routes` cho `route_key`.
- Công tắc và hạn: `platform.settings`, khóa `payment.online`: `{webCheckoutEnabled bool, orderLinkEnabled bool, expiresMinutes int}`; mặc định tắt, tắt, 30; hạn từ 10 đến 120. Không bật được công tắc khi chưa có tài khoản `active` đủ hai khóa → 409 `payment_account_not_ready`.
- Một tenant một tài khoản mỗi nhà cung cấp (đợt này).
- Quyền mới `payment.settings.manage`: đủ 7 bước (`permissions.go`, mô tả ở `roles.go`, `docs/quyen.md`, `functions.tsv` dòng 480 đổi `locked` → `ready` kèm khóa, `permissions_test.go`, migration bù vai trò kiểu 0870, `perms.ts`). Mặc định không vai trò nào ngoài chủ shop.
- API (quyền `payment.settings.manage`): `getPaymentSettings`, `putPaymentSettings` (`/api/v1/settings/payment`); `listPaymentAccounts`, `createPaymentAccount`, `updatePaymentAccount`, `putPaymentAccountCredentials` (`/api/v1/payment-accounts`). Kiểm tra kết nối để TT-6.
- `GET /api/v1/web/site` (`WebSiteInfo`): nối thêm `payment {bankQrEnabled, expiresMinutes}`.
- Audit: chỉ ghi tên ô đổi; không ghi khóa, số tài khoản.

- [ ] **Bước 1: test thất bại.** `TestProviderAccount_NeverReturnsSecret`, `TestProviderAccount_SealRoundTrip`, `TestProviderAccount_OneProviderPerTenant`, `TestProviderAccount_OtherTenant`, `TestPaySettings_Defaults`, `TestPaySettings_EnableNeedsAccount`, `TestPaySettings_ExpiryRange`, `TestPaySettings_Conflict`, `TestWebSite_PaymentBlock`, `TestPermissionsDoc_MatchesCode` (đang có, phải xanh), `TestPaymentSettings_Forbidden`.
- [ ] **Bước 2:** như TT-1.

Khác plan, theo mã (migration 0899, 0900):

- Không có migration bù vai trò: quyền mặc định chỉ Chủ, `SyncDefaultRoles` tự thêm cho Chủ lúc migrate, như `invoice.settings.manage`.
- Chỉ lúc **bật** một công tắc mới đòi tài khoản đủ điều kiện; đang bật mà tài khoản tạm dừng thì vẫn tắt, đổi hạn được. `payment.bankQrEnabled` của `GET /api/v1/web/site` chỉ `true` khi công tắc web bật **và** tài khoản còn dùng được; website thấy thay đổi sau tối đa 60 giây (bộ đệm).
- Ô sai (kể cả hạn ngoài 10 đến 120) là 422 `invalid_input`; đã có tài khoản là 409 `already_exists`; tạo xong trả 201.
- Sửa tài khoản hay đổi khóa thì bỏ `last_check_at`, `last_check_result` cũ. Khóa không gửi thì giữ khóa đang lưu.
- `UNIQUE (tenant_id, route_key)` thay `UNIQUE (route_key)` (0900, luật schema); duy nhất giữa các shop nhờ khóa chính của `platform.tenant_routes`.
- Loại tuyến webhook là `payment_account`; `ResolveProviderKeys` mở khóa cho TT-5, TT-6.

## PR TT-4. Lượt thanh toán, chuỗi VietQR, API cho web, hết hạn

**Chủ shop chốt 30/12/2026 ("Tự tạo mã mới"):** sửa đơn web đang chờ chuyển khoản làm đổi số còn phải thu thì trong cùng giao dịch: hủy lượt cũ, tạo lượt mới cho số tiền mới (mã chuyển khoản mới), **giữ nguyên `expires_at` của lượt cũ**; đơn vẫn `awaiting_payment`. Tiền về theo mã cũ → Cần xử lý. Số còn phải thu về 0 → không tạo lượt, gỡ `awaiting_payment`. Test: `TestAttempt_ReissueOnTotalChange_KeepsExpiry`, `TestAttempt_OldCodeAfterReissue_GoesToReview`.

**Model:** Opus. **Tệp:** tạo `migrations/08xx_cash_payment_attempts.sql`, `internal/modules/cash/{attempts.go,attempt_expire.go,vietqr.go,transfer_code.go}` và test, `queries/cash/attempts.sql`, `internal/httpapi/handlers_web_payments.go` và test; sửa `internal/modules/order/web.go` (`CreateFromWeb`), `internal/httpapi/handlers_web_orders.go`, `internal/modules/cash/wire.go` (lịch), `openapi/openapi.yaml`, ADR-46.

```sql
CREATE TABLE cash.payment_attempts (
  id uuid PRIMARY KEY DEFAULT uuidv7(), tenant_id uuid NOT NULL, order_id uuid NOT NULL,
  account_id uuid NOT NULL, origin text NOT NULL CHECK (origin IN ('web_checkout','order_link')),
  amount bigint NOT NULL CHECK (amount > 0),
  transfer_code text NOT NULL,                  -- ELZ + 8 ký tự, không có 0 O 1 I
  link_token_sha256 bytea,                      -- chỉ origin = order_link (TT-8)
  status text NOT NULL CHECK (status IN ('pending','paid','expired','cancelled')),
  expires_at timestamptz NOT NULL, paid_at timestamptz, closed_at timestamptz,
  created_by uuid, created_at timestamptz NOT NULL, version bigint NOT NULL DEFAULT 1,
  UNIQUE (tenant_id, id), UNIQUE (tenant_id, transfer_code),
  FOREIGN KEY (tenant_id, order_id) REFERENCES ord.orders (tenant_id, id));
CREATE UNIQUE INDEX payment_attempts_one_pending ON cash.payment_attempts (tenant_id, order_id) WHERE status = 'pending';
```

```go
func BuildVietQR(bin, account string, amount int64, memo string) (string, error) // hàm thuần: EMVCo, CRC16-CCITT
func NewTransferCode(r io.Reader) string
func ExtractTransferCode(content string) (string, bool) // bỏ dấu cách, không phân biệt hoa thường
func (s *Service) OpenAttempt(ctx, tx, tenantID uuid.UUID, in OpenAttemptInput, a Actor) (AttemptView, error)
```

- `OpenAttempt`: số tiền = `grand_total − prepaid_total` đọc từ đơn đã khóa, không nhận số từ ngoài. Đơn đã có lượt `pending` còn hạn → trả lại lượt đó.
- `WebOrderRequest`: thêm tùy chọn `paymentMethod: cod | bank_qr`, mặc định `cod`. `bank_qr` mà công tắc tắt → 409 `payment_method_unavailable`. Trong **cùng giao dịch** tạo đơn: `SetPending(awaiting_payment)` và `OpenAttempt`. Web gửi trường mới chỉ sau khi PR này đã lên máy chủ (hợp đồng từ chối trường lạ).
- `WebOrderCreated`: thêm tùy chọn `payment {status, amount, transferCode, qrPayload, bankBin, bankName, accountNumber, accountName, expiresAt}`.
- API web mới, quyền `web.orders.read` (không thêm khóa quyền cho service key): `getWebOrderPayment` `GET /api/v1/web/orders/{externalRef}/payment` → cùng khối `payment`, thêm `paidAt`. `WebOrderView`, `WebOrderChange`: nối `paymentStatus`, `prepaidTotal`.
- Chi tiết đơn cho màn (`getOrder`): nối `paymentAttempt` (lượt mới nhất). Dòng danh sách (`OrderListItem`): nối `paymentExpiresAt` khi đang chờ.
- Hết hạn: lịch `cash.expire_attempts`, 30 giây, theo tenant, lô 200 (mẫu `order/drafts.go`). Mỗi lượt `pending` quá hạn, trong một giao dịch, khóa theo ADR-46 (đơn trước, cash sau):
  - `origin = web_checkout`: lượt → `expired`; đơn còn `new` + `awaiting_payment` và chưa có tiền → `Cancel(kind NULL, reason payment_timeout, Actor system)`. Đơn đã `partial` (chuyển thiếu) → hủy như trên; tiền đã trả vào khoản phải hoàn do bộ tính đang có lo.
  - `origin = order_link`: chỉ lượt → `expired`, không đụng đơn.
  - TT-6 chèn bước hỏi nhà cung cấp trước khi hủy; ở PR này để một điểm gọi `beforeExpire` trả "chưa có tiền".
- Realtime: mọi thay đổi lượt phát `order.changed` của đơn đó.

- [x] **Bước 1: test thất bại.** `TestVietQR_KnownSamples` (3 chuỗi mẫu từ TT-0, đúng CRC), `TestVietQR_RejectsBadInput`, `TestTransferCode_Alphabet`, `TestExtractTransferCode` (bảng ca: thêm chữ trước sau, mất dấu cách, viết thường, hai mã → lấy mã đầu, không có mã), `TestOpenAttempt_AmountFromOrder`, `TestOpenAttempt_ReusesPending`, `TestWebOrder_BankQR_HoldsOrder`, `TestWebOrder_BankQR_Disabled`, `TestWebOrder_QRUsesServerTotal`, `TestWebOrder_Idempotent_SameAttempt`, `TestGetWebOrderPayment_OtherKey`, `TestExpire_WebOrderCancelled_StockReleased`, `TestExpire_OrderLinkKeepsOrder`, `TestExpire_Rerun`, `TestAttempts_OtherTenant`.
- [x] **Bước 2:** như TT-1.

Khác plan, theo mã (migration 0904):

- `NewTransferCode` trả thêm `error` khi nguồn ngẫu nhiên hỏng. Mẫu của `TestVietQR_KnownSamples` lấy từ đặc tả NAPAS và thư viện công khai (nguồn ghi trong test), chưa đối chiếu với chuỗi quét thật của SePay (chờ TT-0).
- Lịch `cash.expire_attempts` là lệnh (`commands.Handler`), không phải việc trong một transaction như `order/drafts.go`: TT-6 gọi nhà cung cấp ở `Deps.BeforeExpire`, ngoài transaction, trước khi hủy. `nil` là đóng luôn.
- Số còn phải thu đổi vì sửa đơn (`updateOrder`) hay ghi phiếu thu (`RecordPayment`): `SyncAttempt` cấp lại lượt web. Lượt `order_link` thì chỉ hủy, nhân viên tạo lại (TT-8). Một lần lưu đổi cả hàng lẫn tiền chỉ cấp một mã mới.
- Thêm: đơn bị hủy trước hạn (khách, nhân viên, xóa) thì lượt đang chờ thành `cancelled` (consumer `cash_refunds`).
- Đơn không hủy được vì lỗi nghiệp vụ thì lượt giữ `pending`, kỳ sau thử lại.
- `getOrder.paymentAttempt` có thêm `serverNow`, để màn đếm ngược theo giờ máy chủ.
- Đơn web 0đ chọn `bank_qr`: không giữ chờ, không có lượt. Đơn flash sale chưa có `paymentMethod`, vẫn COD.

## PR TT-5. Giao dịch ngân hàng, webhook SePay

**Model:** Opus. Chờ TT-0. **Tệp:** tạo `migrations/08xx_cash_bank_transactions.sql`, `internal/modules/cash/{bank_txn.go,bank_decide.go,bank_ingest.go}` và test, `queries/cash/bank_transactions.sql`, `internal/adapters/sepay/{webhook.go,parse.go}` và test; sửa `internal/platform/webhooks/{source.go,ingest.go}` và test, `internal/modules/cash/{payments.go,prepaid.go,wire.go}`, `internal/modules/cash/internal/refunds/consumer.go`, `cmd/crm/main.go` (~620, 653), ADR-46.

```sql
CREATE TABLE cash.bank_transactions (
  id uuid PRIMARY KEY DEFAULT uuidv7(), tenant_id uuid NOT NULL, account_id uuid NOT NULL,
  provider text NOT NULL, provider_txn_id text NOT NULL,
  amount bigint NOT NULL CHECK (amount > 0), occurred_at timestamptz NOT NULL,
  content text NOT NULL, payer_account text NOT NULL DEFAULT '', payer_name text NOT NULL DEFAULT '', bank_ref text NOT NULL DEFAULT '',
  transfer_code text, attempt_id uuid, order_id uuid, payment_id uuid,
  state text NOT NULL CHECK (state IN ('matched','review','resolved')),
  review_reason text CHECK (review_reason IN ('order_cancelled','order_shipped','underpaid','overpaid','unmatched')),
  resolution text CHECK (resolution IN ('attached','order_restored','refund_opened','refunded_manually','not_order_money','waiting_more','to_cod')),
  resolved_by uuid, resolved_at timestamptz, resolve_note text NOT NULL DEFAULT '',
  source text NOT NULL CHECK (source IN ('webhook','poll','pull')),
  created_at timestamptz NOT NULL, version bigint NOT NULL DEFAULT 1,
  UNIQUE (tenant_id, id), UNIQUE (tenant_id, provider, provider_txn_id));
```

Chỉ ghi tiền **vào**; tiền ra bỏ qua, có đếm. `content`, `payer_account`, `payer_name` là dữ liệu cá nhân: kiểu có `LogValue()`, không vào audit.

```go
type Incoming struct { ProviderTxnID string; Amount int64; OccurredAt time.Time; Content logging.Text; PayerAccount, PayerName logging.Text; BankRef string }
type Verdict struct { Apply int64; State, Reason string; MarkAttemptPaid, ClearHold bool }
func Decide(o *OrderSnap, at *Attempt, amount int64) Verdict        // hàm thuần
func (s *Service) Ingest(ctx, tx, tenantID, accountID uuid.UUID, in Incoming, source string) (BankTxnView, error)
```

`Ingest`, một giao dịch database:
1. `INSERT … ON CONFLICT (tenant_id, provider, provider_txn_id) DO NOTHING`. Đã có → trả dòng cũ, không làm gì thêm.
2. `ExtractTransferCode(content)` → tìm lượt theo mã (mọi trạng thái). Không thấy → `review/unmatched`, xong.
3. Khóa đơn rồi lượt (ADR-46), gọi `Decide`:

| Tình huống | Ghi `cash.payments` | Đơn | Giao dịch |
|---|---|---|---|
| Lượt `pending`, đủ tiền | Có, đủ số | `ApplyPaymentTotals`; gỡ `awaiting_payment`; lượt → `paid` | `matched` |
| Lượt `pending`, thiếu | Có, số nhận | `ApplyPaymentTotals` (đơn `partial`), vẫn giữ lý do chờ | `review/underpaid` |
| Thừa, hoặc lượt đã `paid` (chuyển hai lần) | Có, đủ số nhận | Tổng đã trả vượt tổng đơn: bộ tính `order_excess` mở khoản phải hoàn | `review/overpaid` |
| Đơn đã hủy (kể cả quá hạn) | Có, không gọi `ApplyPaymentTotals` | Bộ tính `order_cancel` mở khoản phải hoàn | `review/order_cancelled` |
| Đơn đã gửi hãng hoặc xa hơn | Có, không đổi thu hộ | Khoản phải hoàn theo bộ tính | `review/order_shipped` |

4. Ghi tiền bằng hàm mới `recordBankReceipt` (không qua ba chặn của `RecordPayment`: vượt tổng, đơn hủy, đã có vận đơn): `method = bank_transfer`, `reference = provider:provider_txn_id`, `Actor{Type: system}`, phát `payment.received`. `RecordPayment` cho nhân viên giữ nguyên.
5. Phát realtime `bank_transaction.changed` (quyền `cash.payments.record`) và `order.changed`.

- **Bộ tính khoản phải hoàn** (`refunds/consumer.go`, `excess.go`): thêm nghe `payment.received` để tính lại; đơn đã hủy có tiền về sau thì khoản `order_cancel` tăng đúng số. Đọc mã trước: đang có đường nào tính lại thì dùng đường đó, không viết bộ tính thứ hai.
- **`SetPrepaid`** (`prepaid.go:68`): số chuyển khoản đích nhỏ hơn tổng tiền hệ thống đã ghi → `ErrPrepaidBelowBankReceipts` (422 `prepaid_below_bank_receipts`). Dòng hệ thống ghi không bị dòng sửa âm đụng tới.
- **Webhook:** nguồn `sepay` cài `RoutedSource`, đường `POST /hooks/sepay/{routeKey}`. `internal/platform/webhooks` (vùng rủi ro) thêm hai giao diện tùy chọn, nguồn cũ không đổi:

```go
type RoutedVerifier interface { VerifyRouted(ctx context.Context, raw []byte, h http.Header, routeKey string) bool }
type Acker interface { AckBody() []byte } // SePay đòi {"success": true}
```

  `VerifyRouted` tra khóa webhook của tài khoản theo `routeKey`, so bằng `subtle.ConstantTimeCompare`. Sai → 401, tính vào khóa tạm như nguồn khác. Kiểu xác thực và câu trả lời lấy từ TT-0.
- `SplitRouted`: mỗi giao dịch một sự kiện, `DedupeKey = sepay:<id>`. `InboundHandler` của cash gọi `Ingest`; chạy lại được, không gọi mạng.
- Cập nhật `last_webhook_at` của tài khoản.

- [x] **Bước 1: test thất bại.** `TestDecide` (bảng ca: đủ; thiếu 1đ; thừa 1đ; lượt đã trả; lượt hết hạn nhưng đơn còn `new`; đơn hủy; đơn `confirmed` có vận đơn; đơn `delivered`; không có lượt). `TestIngest_Duplicate`, `TestIngest_Concurrent` (hai giao dịch database cùng mã giao dịch → một dòng tiền), `TestIngest_NeverDrops` (mọi ca của `Decide` đều có dòng `bank_transactions`; ca có đơn đều có dòng `cash.payments`), `TestIngest_PaidClearsHoldAndCOD`, `TestIngest_Cancelled_OpensRefund`, `TestIngest_Overpaid_OpensExcess`, `TestIngest_Shipped_KeepsCOD`, `TestIngest_OutgoingIgnored`, `TestSetPrepaid_KeepsBankReceipts`, `TestBankTxn_LogValue`, `TestBankTxn_OtherTenant`, `TestSePay_Parse` (thân thật từ TT-0), `TestSePay_VerifyRouted`, `TestSePay_OtherTenant`, `TestSePay_Ack`, `TestWebhooks_OldSourcesUnchanged`.
- [x] **Bước 2:** như TT-1.

Khác plan, theo mã (migration 0908):

- Chống trùng theo (shop, **tài khoản**, mã giao dịch), không theo nhà cung cấp: `id` của SePay ở Test mode và chế độ Live có thể trùng số (TT-0). `DedupeKey` để trống, mỗi lần gửi là một việc, để `Ingest` thấy và đếm (`bank_txn_id_conflict`) mã trùng mà khác số tiền.
- Thêm lý do `old_code`: trả đúng số còn thiếu nhưng theo mã đã bị thay hay link đã hủy. Tiền vẫn ghi, đơn hết chờ, người xem chỉ cần biết. TT-7 phải có chữ cho lý do này.
- Thêm cột `provider_code` (mã SePay tự tách, chỉ để tham khảo).
- `VerifyRouted` trả thêm lỗi: không đọc được khóa (database lỗi) → 503 để SePay gửi lại, không tính là ký sai. Vai trò `ingest` phải có `FIELD_ENC_KEYS`.
- Tài khoản tạm dừng vẫn nhận webhook: khách có thể đã chuyển trước lúc dừng.
- Trả thiếu theo mã cũ thì lượt đang chờ đổi sang số còn lại (`SyncAttempt`); trả thiếu theo đúng mã đang chờ thì mã giữ nguyên.
- `order_excess`: đơn đã gửi hãng mà tiền về sau thì thu hộ hãng còn thu cũng tính là tiền khách trả (`excessOf`), nên khoản hoàn mở đủ. Hãng bớt thu hộ thì khoản tự giảm. Đơn giao một phần giữ cách tính cũ.
- Tiền về lúc đơn ở hãng, rồi vận đơn bị gỡ mà đơn đi tiếp: consumer `cash_refunds` đẩy tiền đó về đơn (`applyLatePaid`) khi nghe `order.updated`, thu hộ giảm đúng số, khoản phải hoàn tự đóng. Khoản `order_excess` của đơn đang ở hãng hoàn được nhiều lần, thu hộ giữ nguyên.
- `SetPrepaid` chỉ giữ phần tiền hệ thống ghi còn lại sau khi hoàn: đã hoàn phần thừa thì form đơn vẫn lưu được.
- Đơn đang thừa tiền thì form sửa đơn báo `payment_exceeds_total` tới khi hoàn xong phần thừa.

## PR TT-6. Gọi SePay: tra giao dịch, tự hỏi lại, kiểm tra kết nối

**Model:** Opus. Chờ TT-0. **Tệp:** tạo `internal/adapters/sepay/{client.go,errors.go,api_shape.go}`, `internal/adapters/sepay/sepaytest/server.go` và test, `internal/modules/cash/{provider.go,bank_poll.go}` và test, `internal/httpapi/handlers_payment_ops.go` và test; sửa `internal/modules/cash/{attempt_expire.go,wire.go}`, `cmd/crm/wire_m3.go`, `openapi/openapi.yaml`.

```go
type Provider interface { // module không nhập net/http; lớp nối nằm ở internal/adapters/sepay
    ListIncoming(ctx context.Context, cred Credentials, from, to time.Time) ([]Incoming, error)
    Ping(ctx context.Context, cred Credentials) error
}
```

- `sepay/client.go`: dùng `outcall.Exchange`, `JSONRequest` (`internal/platform/outcall`); hạn mỗi lần gọi, giới hạn thân trả về; lỗi chia `not_sent`, `rejected`, `unknown` như `commands.Handler`. Máy chủ giả `sepaytest` theo mẫu `spx/spxtest`.
- **Tự hỏi lại:** lịch `cash.poll_bank`, 60 giây, theo tenant: có lượt `pending` (hoặc vừa hết hạn trong 60 phút) thì gọi `ListIncoming` từ lượt cũ nhất trừ 5 phút, đưa từng dòng qua `Ingest(source = poll)`. Gọi mạng nằm **ngoài** giao dịch database.
- **Trước khi hủy đơn quá hạn** (`beforeExpire` của TT-4): hỏi nhà cung cấp một lần cho khoảng thời gian của lượt đó. Hỏi lỗi → **không hủy**, để vòng sau; quá hạn 15 phút mà vẫn hỏi lỗi → hủy, ghi cảnh báo (tiền về sau vẫn vào Cần xử lý).
- API:
  - `checkPaymentAccount` `POST /api/v1/payment-accounts/{id}/check` → 202 + jobId, kết quả ghi `last_check_result` (như `CheckAccount`, `accounts.go:369`). Quyền `payment.settings.manage`.
  - `recheckOrderPayment` `POST /api/v1/orders/{id}/payment-recheck` → hỏi ngay cho đơn đó. Quyền `order.update`. Nhà cung cấp lỗi → 503 `payment_provider_unavailable`.
  - `pullBankTransactions` `POST /api/v1/bank-transactions/pull` `{from, to}` (tối đa 31 ngày) → `{added, skipped}`. Quyền `cash.payments.record`.

- [x] **Bước 1: test.** `TestSePayClient_ListIncoming` (thân **theo tài liệu**, chưa có thân thật), `TestSePayClient_Errors` (401, 429, 500, quá hạn, thân quá lớn), `TestPoll_FindsMissedWebhook`, `TestPoll_NoPendingNoCall`, `TestPoll_SameTxnAsWebhook` (và ba ca cùng nhóm), `TestExpire_ChecksProviderFirst`, `TestExpire_ProviderDown_Waits`, `TestExpire_RaceWithIngest`, `TestRecheck_ProviderDown`, `TestPull_RangeLimit`, `TestPull_Twice_NoDup`, `TestCheckAccount_BadKey`. Test của lớp nối, cấu hình, địa chỉ webhook, màn hình viết trước và đã thấy đỏ; test cần database của `cash`, `httpapi` viết sau mã, chỉ chạy trên CI.
- [x] **Bước 2:** như TT-1.

Khác plan, theo mã (migration 0909, 0910):

- **Hình dạng API SePay là giả định.** Lúc viết chưa có khóa nên mới gọi thật được câu 401. Mọi giả định nằm ở `internal/adapters/sepay/api_shape.go`, liệt kê ở `docs/carriers/sepay.md` mục "API v2". Có khóa Test mode thì đối chiếu trước khi tin đường hỏi lại.
- **Ghép hai mã của một khoản tiền:** cột mới `twin_txn_id`. Webhook mang `id` số nguyên, API mang UUID; `Ingest` lấy khóa tư vấn theo (tài khoản, số tiền), tìm dòng đã mang mã, không có thì ghép vào dòng của đường kia: cùng tài khoản, số tiền, mã tham chiếu ngân hàng, giờ lệch tối đa 24 giờ; hoặc đúng giờ và đúng nội dung (kể cả khi mã tham chiếu khác nhau). Mỗi dòng ghép một mã, nên khách chuyển hai lần vẫn là hai dòng.
- **Lý do Cần xử lý mới `possible_duplicate` (migration 0910), hướng an toàn cho tiền:** không ghép chắc được mà đường kia còn một dòng chưa ghép, cùng tài khoản, cùng số tiền, cùng mã chuyển khoản (hay cùng nội dung) trong 24 giờ, thì dòng tới sau vào Cần xử lý và **không ghi tiền vào đơn**. Lý do: nếu SePay đặt mã tham chiếu khác nhau ở hai đường, đơn 630.000 nhận 315.000 sẽ bị ghi hai lần thành đủ tiền và được gửi đi. Dòng bị giữ được tự ghi vào đơn khi đường kia báo đúng nó với một mã riêng (nhà cung cấp liệt kê cả hai giao dịch: bằng chứng là hai khoản tiền). Nên khách trả làm hai lần (lần đầu chỉ tới qua hỏi lại, lần hai qua webhook) được ghi đủ ở kỳ hỏi kế, chậm tối đa khoảng 60 giây; nếu giả định về mã tham chiếu sai thì lần hai nằm lại Cần xử lý, không mất, không ghi trùng. Mã tham chiếu so sau khi bỏ dấu cách hai đầu, không phân biệt hoa thường. Màn Cần xử lý (TT-7) cần chữ cho lý do này, và đường xử lý tay phải lấy khóa tư vấn `LockBankTxnMatch` trước.
- Lớp nối: SePay trả dòng mà không dòng nào đọc được thì là lỗi (`bad_shape`), không phải "không có giao dịch". Một dòng ghi lỗi không chặn các dòng sau.
- `Ping` trả thêm "có thấy số tài khoản không": kết quả kiểm có bốn mã `ok`, `sepay_credentials`, `sepay_account_missing`, `sepay_unavailable`. Số tài khoản không gửi đi, chỉ so ở máy chủ.
- `Deps.BeforeExpire` bỏ, thay bằng `Deps.Providers`: bước hỏi trước khi hủy nằm trong `cash` (`bank_poll.go`), hỏi một lần cho cả lô lượt quá hạn, hạn 10 giây.
- Kiểm tra lại, Tải giao dịch khi SePay không nhận khóa cũng trả 503 `payment_provider_unavailable` (khóa sai thấy ở Kiểm tra kết nối). Tài khoản tạm dừng vẫn được hỏi.
- Hạn một kỳ `cash.poll_bank` là 25 giây (lệnh tối đa 30 giây), không phải cả 60 giây.
- Biến mới: `SEPAY_API_BASE_URL` (api, worker), `HOOKS_PUBLIC_BASE_URL` cho `api` (địa chỉ webhook đầy đủ ở Cài đặt).
- `getWebPaymentLink`: link đã đóng (đơn đã gửi hãng, hết hạn) trả `qrPayload`, `bankBin`, `bankName`, `accountNumber`, `accountName` là **chuỗi rỗng**. Không đổi các trường này thành không bắt buộc: đó là thay đổi phá vỡ hợp đồng, cần chủ shop duyệt.
- Chưa mở nút trên màn (Kiểm tra kết nối, Kiểm tra lại, Tải giao dịch): thuộc plan màn hình.

## PR TT-7. Màn Xác nhận thanh toán và xử lý tiền lệch

**Chủ shop chốt thêm 30/12/2026 (ba ca phát hiện khi dựng màn 5):**
1. **Khoản hoàn đã ghi trả tay trước khi bấm "Hoàn tiền khách":** lệnh không từ chối; thấy khoản hoàn của đơn đã trả thì chỉ đóng giao dịch (`resolution = refunded`, ghi chú hệ thống "đã hoàn trước đó"). Test: `TestResolveRefund_AlreadyPaid_ClosesTxn`.
2. **Khôi phục đơn khi mã giảm giá hết hạn hoặc hết lượt:** giữ nguyên giá và giảm giá đã ghi trên đơn, không kiểm lại mã, không trừ thêm lượt. Test: `TestRestore_KeepsDiscountWhenVoucherExpired`.
3. **Đơn chuyển thiếu rồi quá hạn (đã hủy, đã nhận một phần):** thêm lệnh Khôi phục đơn; đơn về Đã xác nhận, tiền đã nhận gắn vào đơn, phần thiếu thành thu hộ (COD). Hết hàng thì từ chối như Khôi phục thường. Test: `TestRestore_Underpaid_RemainderBecomesCOD`.
4. (Không cần chốt) Khôi phục đơn hết nhiều món: lỗi trả **đủ danh sách** món thiếu, không chỉ món đầu. Test: `TestRestore_OutOfStock_ListsAllItems`.

**Hình dạng API màn 5 đang dùng (commit `7ec48bd62`), TT-7 phải khớp:** giao dịch chuyển thiếu mà đơn đã hủy trả thêm `orderCancelled: true`; `restoreOrderFromTransaction` nhận cả ca này, không chỉ `order_cancelled`; lỗi hết hàng trả `items: [{variantId, available}]`; ca đã hoàn trước trả giao dịch có `resolution: "refunded"`.

**Chủ shop chốt 30/12/2026 ("Có, cho thấy"):** băng "Đang mất kết nối với SePay" hiện cho mọi người mở được màn Xác nhận thanh toán, không chỉ chủ shop. Thêm `GET /api/v1/payments/connection-status` (`getPaymentConnectionStatus`), quyền như đọc danh sách giao dịch, chỉ trả `{connected, since, lastTransactionAt}`; không trả số tài khoản, khóa hay tên nhà cung cấp chi tiết. Test: `TestConnectionStatus_NoSecretsNoAccountNumber`, `TestConnectionStatus_NeedsTxnReadPermission`.

**Model:** Opus. **Tệp:** tạo `internal/modules/cash/bank_resolve.go` và test, `internal/queries/bank_transactions_dynsql.go` và test, `internal/httpapi/handlers_bank_transactions.go` và test; sửa `queries/cash/bank_transactions.sql`, `openapi/openapi.yaml`, `internal/httpapi/errors_cash.go`, `errors_snapshot_test.go`.

- Đọc (quyền `cash.payments.record`): `listBankTransactions` (lọc `tab` = `all | waiting | paid | review`, ngày, khoảng tiền, mã hoặc nội dung, ID đơn, số tài khoản; phân trang con trỏ), `countBankTransactions` (bốn số). Tab `waiting` là các **lượt** `pending` (chưa có giao dịch): cùng hình dòng, các ô giao dịch rỗng. `exportBankTransactions` → tệp CSV theo bộ lọc, `x-idempotency: exempt`.
- Ghi (quyền `cash.payments.record`, đều kèm `version`, lệch → 409):

| API | Dùng cho | Làm gì |
|---|---|---|
| `attachBankTransaction` `{orderId}` | `unmatched` | Gắn đơn, rồi đi lại bảng `Decide` của TT-5 với đơn đó. Đơn đã trả đủ → 409 `order_already_paid` |
| `restoreOrderFromTransaction` | `order_cancelled` | Gọi `cash.Service.ReopenOrder` (`cash/reopen.go:18`); hết hàng → 409 kèm món thiếu (`*OutOfStockError`); xong → `resolved/order_restored` |
| `resolveBankTransaction` `{resolution, note}` | mọi `review` | `refund_opened` (chỉ khi đơn có khoản phải hoàn đang mở), `refunded_manually` và `not_order_money` (chỉ `unmatched`, bắt buộc `note` 5 đến 300 ký tự), `waiting_more` (chỉ `underpaid`) |
| `convertRemainderToCOD` | `underpaid` | Gỡ `awaiting_payment`, đóng lượt; thu hộ = phần còn lại; `resolved/to_cod` |

- Hoàn tiền và hủy đơn của ca `underpaid`: dùng lệnh hủy đơn đang có; khoản phải hoàn tự mở; màn gọi `resolveBankTransaction(refund_opened)` sau đó.
- Dòng `underpaid` tự đóng khi đơn đủ tiền (chủ shop 31/12/2026, migration 0912): đơn chưa hủy vừa nhận đủ hoặc thừa tiền theo bất kỳ đường nào (báo có tới sau, gắn tay, ghi dòng nghi trùng, phiếu thu tay, mở lại đơn, sửa đơn rẻ đi) thì mọi dòng `review/underpaid` của đơn thành `resolved/paid_later`, không có người đóng (màn hiện "Hệ thống"), tính vào tab Đã thanh toán; audit `cash.bank_transaction.auto_close` (mã giao dịch, mã đơn). Chỗ làm, cùng transaction: `cash.applyTotals`, `cash.ReopenOrder`, `cash.SyncAttempt` (sửa đơn rẻ đi) gọi `closeUnderpaid`; lưới cuối là consumer `cash_refunds` (sau mỗi `order.updated`, `payment.received`: tiền về lúc đơn ở hãng nay vào đơn, cấn trừ món trả, hay đường sửa đơn nào khác). Dòng `underpaid` còn treo trên đơn đã đủ tiền: `waiting_more`, `refund_opened`, `convertRemainderToCOD` → 409 `order_already_paid`.
- Dòng `underpaid` tự đóng khi đơn gửi hãng (chủ shop 31/12/2026): thu hộ của vận đơn đã là tổng đơn trừ tiền đã nhận và không sửa được ở CRM nữa, nên mọi dòng `review/underpaid` của đơn thành `resolved/to_cod`, không có người đóng (màn hiện "Hệ thống", nhãn "Phần còn lại thu hộ"; nhân viên tự bấm chuyển sang COD thì có tên người bấm, nhãn "Đã xử lý"), cùng audit `cash.bank_transaction.auto_close`. Chỗ làm: `cash.CloseUnderpaidShipped` trong móc `fulfillment.Deps.OnShipped` (`httpapi.CancelLinkOnShip`), cùng transaction gửi hãng, trước khi hủy link; không đổi tiền, thu hộ hay đơn. Đơn đã đủ tiền mà dòng còn treo thì đóng với `paid_later`. Vận đơn bị hủy hay gỡ sau đó: dòng vẫn đóng, thu hộ của đơn vẫn là tổng trừ tiền đã nhận. Không điền lại dòng cũ của đơn đã gửi trước bản này.
- Dòng `overpaid` tự đóng khi phần thừa đã giải quyết xong (chủ shop 01/01/2027, migration 0921): trả đủ khoản `order_excess` → `resolved/excess_refunded`; nhân viên miễn, hay đơn đắt lên nên không còn phải hoàn → `resolved/excess_not_due`; đơn đã hủy mà mọi đồng đã hoàn → `resolved/refunded`. Không có người đóng, cùng audit `cash.bank_transaction.auto_close`. Chỗ làm, cùng transaction: `cash.payRefund`, `cash.WaiveRefund` gọi `closeRefunded`; consumer `cash_refunds` gọi sau mỗi lần tính lại. Trước khi đóng tính lại số phải hoàn (`refunds.ExcessOf`), nên tiền thừa vừa về mà consumer chưa tính thì dòng ở lại. Còn phải hoàn thì dòng trả thêm `refundRemaining`. Hai cách đóng `excess_*`, và `refund_opened` của dòng `overpaid`, tính vào tab Đã thanh toán vì đơn vẫn giữ tiền của nó.
- Dòng `order_cancelled`, `underpaid` của đơn đã hủy, và dòng `order_shipped`, tự đóng theo cùng đường `closeRefunded` (chủ shop 02/01/2027, migration 0923 cho dòng cũ): khách đã được trả đủ → `resolved/refunded`; được miễn, hay vận đơn gỡ nên tiền vào đơn → `resolved/excess_not_due`; đã hoàn một phần rồi vận đơn gỡ → `resolved/excess_refunded`. Còn phải hoàn thì ở lại, kèm `refundRemaining`; đơn hãng giao một phần thì tính cả khoản `partial_delivery` (migration 0924). Dòng `order_cancelled` của đơn đã mở lại vẫn do nhân viên đóng.
- Dòng `order_cancelled` mà đơn đã được mở lại ở màn đơn: `refundedBeforeReopen` (true) khi tiền của dòng đã hoàn hết cho khách rồi đơn mới mở lại (`RefundedTxnsOfOrder`: xét theo thứ tự ghi phiếu, tổng chi hoàn của khoản `order_cancel` ghi sau phiếu thu của dòng phải đủ cho mọi phiếu thu của đơn từ phiếu đó tới lần chi cuối; tiền về sau lần chi cuối, chi hoàn dở thì không tính); `ReopenOrder` đẩy tổng phiếu đã trừ chi hoàn nên đơn không nhận tiền này. Màn hình đổi câu của hộp Đã xem, đóng dòng; lệnh `acknowledged` trên dòng như vậy đóng với `refunded` (không vào tab Đã thanh toán). Dòng `underpaid` tự đóng (đủ tiền hay gửi hãng) mà tiền của nó đã hoàn như vậy cũng đóng với `refunded`.
- Audit mỗi lệnh: hành động, id giao dịch, id đơn; không ghi nội dung chuyển khoản, số tài khoản.

- [x] **Bước 1: test.** Viết cùng mã; máy Mac không chạy được test cần database nên không ca nào thấy đỏ trước, CI là lần chạy đầu. Tên thật: `TestListBankTxn_TabsAndCounts`, `TestListBankTxn_Filters`, `TestPaymentConnection`, `TestAttach_AppliesDecide`, `TestAttach_AlreadyPaid`, `TestAttach_WrongState`, `TestRestore_OutOfStock`, `TestRestore_ClosesRefund`, `TestRestore_Underpaid_RemainderBecomesCOD`, `TestResolve_NoteRequired`, `TestResolve_RefundNeedsOpenObligation`, `TestResolveRefund_AlreadyPaid_ClosesTxn`, `TestConvertRemainderToCOD`, `TestResolveDuplicate_NoMoney`, `TestRecordHeld_NoDoubleMoney`, `TestRecordHeld_RaceWithPoll`, `TestResolve_AcknowledgeOldCode` (`internal/modules/cash/bank_resolve_test.go`); `TestReopen_KeepCoupon`, `TestReopen_OutOfStock_ListsAllItems` (`internal/modules/order/reopen_test.go`); `TestBankTransactions_HTTP` (cấm, xung đột, audit không có nội dung, xuất tệp).
- [x] **Bước 2:** như TT-1.

**Khác plan (TT-7, 31/12/2026):**
- Danh sách và số đếm là câu sqlc tĩnh `ListBankTxnRows`, `CountBankTxnRows` trong `queries/cash/bank_transactions.sql`, không phải `*_dynsql.go`: bộ lọc cố định nên không cần dựng SQL lúc chạy.
- Xuất tệp là `POST /api/v1/bank-transactions/export` (`x-idempotency: no-replay`), trả `{filename, rows, csv}`: đường GET chạy trong transaction chỉ đọc nên không ghi được audit ai xuất.
- Thêm lệnh `recordBankTransaction` `POST /api/v1/bank-transactions/{id}/record` cho dòng `possible_duplicate` ("Là khoản riêng, ghi vào đơn"): lấy khóa `LockBankTxnMatch` rồi mới kiểm lại `state`, `payment_id`, sau đó ghi tiền như lúc tiền vừa về.
- `resolution` thêm ba giá trị (migration 0911): `refunded` (khoản hoàn đã trả trước), `duplicate` (nghi trùng, đúng là trùng), `acknowledged` (trả theo mã cũ, tiền đã trong đơn).
- Tab "Đã thanh toán" = `matched` cộng dòng đã đóng bằng `attached`, `order_restored`, `to_cod`, `acknowledged`.
- "Mất kết nối" của `getPaymentConnectionStatus` lấy từ lần kiểm tay gần nhất của tài khoản (`last_check_result`); lượt hỏi định kỳ lỗi chưa ghi vào đó.
- Khoản hoàn "đã trả trước đó" nhận theo `updated_at` của khoản hoàn không sớm hơn giờ tạo giao dịch.
- Khôi phục đơn giữ mã giảm giá đã ghi trên đơn mà không trừ thêm lượt (`ReopenInput.KeepCoupon`); điểm đã tiêu không đủ để trừ lại thì lệnh từ chối.
- Gắn tay chỉ vào đơn người gọi nhìn thấy (`ord.order_visible`). Danh sách, số đếm, xuất tệp và mọi lệnh xử lý xét cả đơn mà mã chuyển khoản của dòng dẫn tới (dòng nghi trùng chưa có đơn): ngoài phạm vi thì như không có dòng. Test `TestBankTxn_OrderViewScope`.
- Dòng "đơn đã hủy" mà đơn đã được mở lại ở màn đơn: đóng bằng `acknowledged` (tiền đã trong đơn), để dòng không kẹt. Test `TestResolve_AcknowledgeReopenedOrder`.
- Sửa đơn đã khôi phục giữ mã: tiền giảm của mã giữ nguyên (không vượt nền mới) thay vì về 0. Test `TestReopen_KeepCoupon_EditKeepsDiscount`.
- "Tải giao dịch" lỗi giữa chừng: ghi audit `cash.bank_transactions.pull_failed` ở transaction riêng. Lượt tự ghi được dòng đang giữ đếm vào `added`.

## PR TT-8. Link thanh toán, Chuyển sang COD

**Model:** Opus. **Tệp:** tạo `internal/modules/cash/attempt_link.go` và test, `internal/httpapi/handlers_order_payment_link.go` và test; sửa `internal/httpapi/handlers_web_payments.go`, `internal/modules/order/update.go` (chỗ đổi tổng đơn), `openapi/openapi.yaml`.

- `createOrderPaymentLink` `POST /api/v1/orders/{id}/payment-link` (quyền `order.update`): đơn `new` hoặc `confirmed`, chưa có vận đơn, còn tiền phải thu, công tắc `orderLinkEnabled` bật. `OpenAttempt(origin = order_link)`. Trả `{attempt, linkUrl}`; `linkUrl` = địa chỉ web trong `platform.website_settings` + `/thanh-toan/{token}`. Token 32 ký tự ngẫu nhiên, database chỉ giữ SHA-256; gọi lại khi lượt còn hạn → trả đúng link cũ (token dựng lại từ khóa bí mật + id lượt, không lưu nguyên văn). **Không** đặt `awaiting_payment` cho đơn nhân viên lên.
- `cancelOrderPaymentLink` `POST …/payment-link/cancel`: lượt → `cancelled`.
- `switchOrderToCOD` `POST /api/v1/orders/{id}/payment-to-cod` (quyền `order.update`): chỉ đơn web đang chờ; đóng lượt, gỡ `awaiting_payment`. Tiền vừa về trong lúc đó → 409 `payment_just_received`.
- Đơn đổi `grand_total` khi còn lượt `pending` → lượt tự `cancelled` trong cùng giao dịch sửa đơn.
- API web, quyền `web.orders.read`: `getWebPaymentLink` `GET /api/v1/web/payment-links/{token}` → khối `payment` + mã đơn; **không** trả tên, SĐT, địa chỉ, món hàng. Token sai, lượt đã hủy → 404.

- [x] **Bước 1: test thất bại.** `TestPaymentLink_Create`, `TestPaymentLink_ReusesPending`, `TestPaymentLink_OnlyRemainder` (đơn đã cọc), `TestPaymentLink_Disabled`, `TestPaymentLink_ShippedOrder`, `TestPaymentLink_Expire_KeepsOrder`, `TestPaymentLink_TotalChanged_Cancels`, `TestPaymentLink_PaidAfterCancel_GoesReview`, `TestSwitchToCOD`, `TestSwitchToCOD_RaceWithIngest`, `TestWebPaymentLink_NoPersonalData`, `TestWebPaymentLink_BadToken`.
- [x] **Bước 2:** như TT-1.

Khác plan, theo mã (migration 0906: index tra lượt theo băm token):

- `linkUrl` lấy tên miền ở `platform.websites` (website mặc định): `platform.website_settings` không có cột địa chỉ. Tên miền đó phải là nơi web mới đang chạy thì link mới mở được.
- Token là 24 byte đầu của HMAC-SHA256 (khóa con dẫn từ `FIELD_ENC_KEYS`, `Keyring.MACs`) trên id lượt, không lấy từ nguồn ngẫu nhiên, vì phải dựng lại được. Đổi khóa mà còn giữ khóa cũ thì link cũ vẫn dùng được.
- `createOrderPaymentLink` là `no-replay` để token không nằm trong bảng chống trùng; gửi lại cùng khóa → 409 `already_processed`. Đọc lại link ở `getOrder.paymentAttempt.linkUrl`; thân của `createOrder`, `updateOrder` không có link.
- Mã lỗi: `payment_link_disabled`, `payment_link_unavailable` (màn đang chờ hai mã này), `payment_just_received`. `cancelOrderPaymentLink` nhận version của lượt, `switchOrderToCOD` nhận version của đơn.
- Link hết hạn vẫn mở được, trả `status: expired`; link đã hủy → 404.
- Dấu vết của `getWebPaymentLink` ghi mẫu đường dẫn thay cho đường thật (có token).
- `order/update.go` không phải sửa: `SyncAttempt` (TT-4) đã hủy link trong cùng giao dịch sửa đơn.
- Tiền vào Cần xử lý khi trả theo link đã hủy: TT-8 chỉ bảo đảm mã chuyển khoản còn tra ra lượt đã hủy; phần ghi giao dịch ở TT-5.

**Chủ shop chốt 31/12/2026 ("Tự hủy link khi gửi hãng")** (migration 0907: `close_reason`):

- `fulfillment.Service.Ship` ghi vận đơn và gắn vào đơn xong thì gọi `Deps.OnShipped` trong cùng giao dịch, đơn đang khóa; máy chủ nối `httpapi.CancelLinkOnShip` → `cash.CancelLinkShipped`. Mọi đường gửi đều qua `Ship`: gửi một đơn, gửi hàng loạt (màn gọi lần lượt từng đơn), tự gửi, phiếu tự giao và mã nhập tay.
- Hủy ngay lúc ghi vận đơn, không đợi hãng trả lời: từ lúc đó tiền thu hộ đã chốt. Hãng từ chối thì link vẫn hủy; đơn hết vận đơn thì nhân viên tạo link mới.
- Lượt → `cancelled`, `close_reason = shipped`. Audit `order.payment_link.cancel_shipped` do hệ thống ghi; lịch trình đơn hiện ghi chú của hệ thống "Hệ thống hủy link thanh toán: đơn đã gửi hãng".
- `getWebPaymentLink` của link này trả 200, `payment.status = cancelled`, `closedReason = shipped`; web hiện "Đơn đã gửi, thanh toán khi nhận hàng". Link hủy vì lý do khác vẫn 404.
- Link đã hủy hay hết hạn mà đơn (chưa hủy) đã nhận đủ tiền theo đường khác (tiền mặt, gắn tay): 200, `closedReason = paid`, web hiện "Đã nhận tiền" (chủ shop 02/01/2027). Lý do này chỉ tính lúc đọc, không ghi vào `close_reason`. Test: `TestPaymentLink_PaidOtherway`, `TestWebPaymentLink_ClosedByPayment`.
- Đơn đã gửi hãng vẫn không tạo được link (`payment_link_unavailable`), như TT-8.
- Test: `TestShip_CancelsPendingPaymentLink`, `TestShip_NoLink_NoChange`, `TestWebPaymentLink_ClosedByShipment`, `TestAutoDispatch_CallsOnShipped`.

---

## Giao phiên web (việc 10)

Không làm từ phiên CRM. Sau khi TT-4 và TT-8 đã lên máy chủ thử, giao phiên dự án web kèm: `docs/plan/thanh-toan-truc-tuyen.md` việc 10, và bốn điểm hợp đồng: `WebSiteInfo.payment`, `WebOrderRequest.paymentMethod`, `getWebOrderPayment` (web hỏi mỗi 3 giây khi màn QR đang mở, dừng khi `paid`, `expired`, `cancelled`), `getWebPaymentLink`. Web vẽ QR từ `qrPayload`, không tự dựng chuỗi.

## Lệnh ghi vào RUNBOOK (làm ở TT-5, TT-6)

Bật, tắt nhận QR; đổi khóa SePay; xem giao dịch chưa gắn đơn; chạy tay job hỏi lại; **đường lui:** tắt công tắc `webCheckoutEnabled` (web về chỉ COD, đơn đang chờ vẫn nhận tiền tới hết hạn). Mỗi lệnh chạy thật một lần, trích kết quả.
