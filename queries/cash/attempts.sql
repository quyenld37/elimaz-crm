-- Lượt thanh toán chuyển khoản (TT-4, docs/plan/ky-thuat/thanh-toan-truc-tuyen-may-chu.md). Chạy trong tenancy.WithTenant
-- (RLS của cash.payment_attempts). Câu nào khóa hay ghi lượt đều chạy sau khi đơn của lượt đã khóa (ADR-46: 7 rồi 9).

-- name: UsableProviderAccount :one
-- Tài khoản nhận tiền cho lượt mới: đang dùng, đủ hai khóa (cùng điều kiện với ProviderAccountReady).
SELECT id FROM cash.payment_provider_accounts
WHERE status = 'active' AND api_key_enc IS NOT NULL AND webhook_key_enc IS NOT NULL
ORDER BY id
LIMIT 1;

-- name: InsertAttempt :one
-- Trùng mã chuyển khoản (hiếm) thì không chèn và trả 0 dòng: bên gọi sinh mã khác.
INSERT INTO cash.payment_attempts (tenant_id, order_id, account_id, origin, amount, transfer_code, status, expires_at,
                                   created_by, created_at)
VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, @order_id, @account_id, @origin, @amount, @transfer_code,
        'pending', @expires_at, sqlc.narg(created_by)::uuid, @created_at)
ON CONFLICT (tenant_id, transfer_code) DO NOTHING
RETURNING id;

-- name: LatestAttempt :one
-- Lượt mới nhất của đơn kèm tài khoản nhận.
SELECT a.id, a.order_id, a.account_id, a.origin, a.amount, a.transfer_code, a.status, a.expires_at, a.paid_at,
       a.created_at, a.version, COALESCE(a.close_reason, '')::text AS close_reason, p.bank_bin, p.bank_name, p.account_number, p.account_name
FROM cash.payment_attempts AS a
JOIN cash.payment_provider_accounts AS p ON p.id = a.account_id
WHERE a.order_id = @order_id
ORDER BY a.id DESC
LIMIT 1;

-- name: LockPendingAttempt :one
SELECT id, account_id, origin, amount, expires_at, version
FROM cash.payment_attempts
WHERE order_id = @order_id AND status = 'pending'
FOR UPDATE;

-- name: ClosePendingAttempts :many
-- Đóng các lượt còn chờ trong ids (status: expired | cancelled); trả mã đơn của lượt vừa đóng.
UPDATE cash.payment_attempts
SET status = @status, closed_at = @now::timestamptz, version = version + 1
WHERE id = ANY(@ids::uuid[]) AND status = 'pending'
RETURNING order_id;

-- name: CancelShippedLink :execrows
-- Hủy link đang chờ của đơn vừa gửi hãng (đơn đã khóa); đơn không có link chờ thì 0 dòng.
UPDATE cash.payment_attempts
SET status = 'cancelled', close_reason = 'shipped', closed_at = @now::timestamptz, version = version + 1
WHERE order_id = @order_id AND origin = 'order_link' AND status = 'pending';

-- name: DueAttempts :many
-- Lượt đang chờ đã quá hạn, quá hạn lâu nhất trước; không khóa. Index payment_attempts_due.
SELECT id, order_id, created_at, expires_at
FROM cash.payment_attempts
WHERE status = 'pending' AND expires_at <= @now::timestamptz
ORDER BY expires_at, id
LIMIT @max_rows;

-- name: OldestOpenAttempt :one
-- Lúc tạo của lượt cũ nhất còn phải hỏi nhà cung cấp (TT-6): đang chờ, hoặc hết hạn sau mốc since (tiền có thể về muộn).
-- Không có lượt nào → found = false.
SELECT COALESCE(min(created_at), 'epoch'::timestamptz)::timestamptz AS created_at, count(*) > 0 AS found
FROM cash.payment_attempts
WHERE status = 'pending' OR (status = 'expired' AND closed_at > @since::timestamptz);

-- name: AttemptWindow :one
-- Lượt mới nhất của đơn, để hỏi lại nhà cung cấp trong khoảng thời gian của nó (TT-6).
SELECT created_at, expires_at
FROM cash.payment_attempts
WHERE order_id = @order_id
ORDER BY id DESC
LIMIT 1;

-- name: LockDueAttempts :many
-- Khóa lại các lượt ids của những đơn order_ids đã khóa, bỏ lượt vừa đổi (đã trả tiền, đã đóng) từ lúc DueAttempts đọc.
SELECT id, order_id, origin
FROM cash.payment_attempts
WHERE id = ANY(@ids::uuid[]) AND order_id = ANY(@order_ids::uuid[]) AND status = 'pending'
  AND expires_at <= @now::timestamptz
ORDER BY id
FOR UPDATE;

-- name: PaymentDeadlines :many
-- Hạn của lượt đang chờ của từng đơn trong ids (mỗi đơn tối đa một lượt chờ).
SELECT order_id, expires_at
FROM cash.payment_attempts
WHERE order_id = ANY(@ids::uuid[]) AND status = 'pending';

-- name: AttemptLinkHash :one
-- Băm token của link mà lượt id đang chờ mang (NULL: chưa có link).
SELECT link_token_sha256 FROM cash.payment_attempts
WHERE id = @id AND origin = 'order_link' AND status = 'pending';

-- name: SetAttemptLinkHash :exec
UPDATE cash.payment_attempts SET link_token_sha256 = @hash::bytea
WHERE id = @id AND origin = 'order_link' AND status = 'pending';

-- name: AttemptByLinkHash :one
-- Lượt của link khách mở, cùng cột với LatestAttempt; lượt đã hủy coi như không có, trừ khi hủy vì đơn đã gửi hãng hay đơn
-- bán (chưa hủy, chưa xóa) đã nhận đủ tiền theo đường khác. Lượt đã đóng của đơn đủ tiền: close_reason là 'paid' (chỉ tính lúc đọc, không
-- có trong bảng), đứng trước 'shipped'. Index payment_attempts_link_token.
SELECT a.id, a.order_id, a.account_id, a.origin, a.amount, a.transfer_code, a.status, a.expires_at, a.paid_at,
       a.created_at, a.version,
       CASE WHEN a.status IN ('cancelled', 'expired') AND s.settled THEN 'paid' ELSE COALESCE(a.close_reason, '') END::text AS close_reason,
       p.bank_bin, p.bank_name, p.account_number, p.account_name
FROM cash.payment_attempts AS a
JOIN cash.payment_provider_accounts AS p ON p.id = a.account_id
JOIN ord.orders_v AS o ON o.id = a.order_id
CROSS JOIN LATERAL (
    SELECT o.status <> 'cancelled' AND o.deleted_at IS NULL AND o.order_type <> 'customer_return'
           AND o.prepaid_total > 0 AND o.prepaid_total >= o.grand_total AS settled
) AS s
WHERE a.link_token_sha256 = @hash::bytea AND (a.status <> 'cancelled' OR a.close_reason = 'shipped' OR s.settled);

-- name: AttemptByTransferCode :one
-- Lượt mang mã chuyển khoản, mọi tình trạng (mã cũ, link đã hủy cũng tra ra); không khóa.
SELECT id, order_id
FROM cash.payment_attempts
WHERE transfer_code = @transfer_code;

-- name: LockAttempt :one
-- Khóa lượt id khi đơn của nó đã khóa.
SELECT status
FROM cash.payment_attempts
WHERE id = @id
FOR UPDATE;

-- name: MarkAttemptPaid :exec
-- Lượt vừa nhận đủ tiền (đơn, lượt đã khóa); lượt hết hạn mà đơn còn nhận tiền cũng thành đã trả.
UPDATE cash.payment_attempts
SET status = 'paid', paid_at = @paid_at::timestamptz, closed_at = COALESCE(closed_at, @now::timestamptz), version = version + 1
WHERE id = @id AND status IN ('pending', 'expired');
