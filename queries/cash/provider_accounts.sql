-- Tài khoản ngân hàng nối qua nhà cung cấp (TT-3, docs/plan/ky-thuat/thanh-toan-truc-tuyen-may-chu.md). Chạy trong
-- tenancy.WithTenant (RLS của cash.payment_provider_accounts).

-- name: ListProviderAccounts :many
SELECT id, tenant_id, provider, bank_bin, bank_name, account_number, account_name, api_key_enc, api_key_kid,
       webhook_key_enc, webhook_key_kid, route_key, status, last_check_at, last_check_result, last_webhook_at, version
FROM cash.payment_provider_accounts
ORDER BY id;

-- name: GetProviderAccount :one
SELECT id, tenant_id, provider, bank_bin, bank_name, account_number, account_name, api_key_enc, api_key_kid,
       webhook_key_enc, webhook_key_kid, route_key, status, last_check_at, last_check_result, last_webhook_at, version
FROM cash.payment_provider_accounts
WHERE id = @id;

-- name: LockProviderAccount :one
-- Khóa dòng tài khoản (ADR-46 nhóm 9): mọi lệnh sửa gọi trước tiên rồi so version.
SELECT id, tenant_id, provider, bank_bin, bank_name, account_number, account_name, api_key_enc, api_key_kid,
       webhook_key_enc, webhook_key_kid, route_key, status, last_check_at, last_check_result, last_webhook_at, version
FROM cash.payment_provider_accounts
WHERE id = @id
FOR UPDATE;

-- name: InsertProviderAccount :one
-- Shop đã có tài khoản của nhà cung cấp này (kể cả máy khác vừa thêm song song) thì không chèn và trả 0 dòng.
INSERT INTO cash.payment_provider_accounts (id, tenant_id, provider, bank_bin, bank_name, account_number, account_name,
                                            route_key, status)
VALUES (@id, @tenant_id, @provider, @bank_bin, @bank_name, @account_number, @account_name, @route_key, @status)
ON CONFLICT (tenant_id, provider) DO NOTHING
RETURNING id;

-- name: UpdateProviderAccount :exec
-- Kết quả kiểm kết nối cũ không còn đúng với tài khoản mới nên bỏ; khóa giữ nguyên.
UPDATE cash.payment_provider_accounts
SET bank_bin = @bank_bin, bank_name = @bank_name, account_number = @account_number, account_name = @account_name,
    status = @status, last_check_at = NULL, last_check_result = NULL, version = version + 1, updated_at = now()
WHERE id = @id;

-- name: SetProviderAccountKeys :exec
-- Ghi cả hai cặp khóa đã niêm (bên gọi truyền lại bản đang lưu của khóa không đổi); bỏ kết quả kiểm của khóa cũ.
UPDATE cash.payment_provider_accounts
SET api_key_enc = @api_key_enc, api_key_kid = @api_key_kid, webhook_key_enc = @webhook_key_enc,
    webhook_key_kid = @webhook_key_kid, last_check_at = NULL, last_check_result = NULL, version = version + 1,
    updated_at = now()
WHERE id = @id;

-- name: ProviderAccountReady :one
-- Có tài khoản đang dùng, đủ khóa API và khóa webhook.
SELECT EXISTS (
    SELECT FROM cash.payment_provider_accounts
    WHERE status = 'active' AND api_key_enc IS NOT NULL AND webhook_key_enc IS NOT NULL
) AS ready;

-- name: ProviderAccountByRoute :one
-- Tài khoản nhận webhook ở đường có khóa tuyến này, kể cả tài khoản đang tạm dừng (tiền vẫn là tiền thật).
SELECT id, tenant_id, webhook_key_enc, webhook_key_kid
FROM cash.payment_provider_accounts
WHERE provider = @provider AND route_key = @route_key;

-- name: TouchProviderWebhook :exec
-- Lúc nhận webhook đúng chữ ký gần nhất; không tăng version (không phải người dùng sửa).
UPDATE cash.payment_provider_accounts
SET last_webhook_at = GREATEST(last_webhook_at, @now::timestamptz)
WHERE id = @id;

-- name: ProviderAccountsWithAPIKey :many
-- Tài khoản gọi được nhà cung cấp (có khóa API), kể cả đang tạm dừng: tiền khách đã chuyển vẫn phải ghi (TT-6).
SELECT id, tenant_id, provider, bank_bin, bank_name, account_number, account_name, api_key_enc, api_key_kid,
       webhook_key_enc, webhook_key_kid, route_key, status, last_check_at, last_check_result, last_webhook_at, version
FROM cash.payment_provider_accounts
WHERE api_key_enc IS NOT NULL
ORDER BY id;

-- name: SetProviderCheckResult :exec
-- Kết quả kiểm kết nối (TT-6), chỉ khi tài khoản chưa đổi từ lúc bấm kiểm (version khớp); không tăng version: không phải
-- người dùng sửa.
UPDATE cash.payment_provider_accounts
SET last_check_at = @now::timestamptz, last_check_result = @result::text
WHERE id = @id AND version = @version;
