-- Giao dịch ngân hàng báo có (TT-5, docs/plan/ky-thuat/thanh-toan-truc-tuyen-may-chu.md). Chạy trong tenancy.WithTenant
-- (RLS của cash.bank_transactions).

-- name: InsertBankTransaction :one
-- Ghi giao dịch trước khi quyết (tạm là "không khớp"); đã có cùng tài khoản, cùng mã của nhà cung cấp → 0 dòng.
INSERT INTO cash.bank_transactions (tenant_id, account_id, provider, provider_txn_id, amount, occurred_at, content,
                                    payer_account, payer_name, bank_ref, provider_code, state, review_reason, source,
                                    created_at)
VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, @account_id, @provider, @provider_txn_id, @amount,
        @occurred_at, @content, @payer_account, @payer_name, @bank_ref, @provider_code, 'review', 'unmatched', @source,
        @created_at)
ON CONFLICT (tenant_id, account_id, provider_txn_id) DO NOTHING
RETURNING id;

-- name: BankTransactionByProviderID :one
SELECT *
FROM cash.bank_transactions
WHERE account_id = @account_id AND provider_txn_id = @provider_txn_id;

-- name: LockBankTxnMatch :exec
-- Khóa tư vấn theo (tài khoản nhận, số tiền) đến hết transaction (ADR-46 mục advisory): webhook và lần hỏi lại của cùng một
-- khoản tiền mang hai mã khác nhau, phải lần lượt đi qua bước ghép mã. Lấy trước mọi khóa dòng.
SELECT pg_advisory_xact_lock(hashtextextended(
    'cash.bank_txn:' || sqlc.arg(account_id)::uuid::text || ':' || sqlc.arg(amount)::bigint::text, 0));

-- name: KnownBankTransaction :one
-- Dòng đã mang mã này: ghi theo chính mã đó, hoặc đã ghép với nó (mã của đường kia, TT-6).
SELECT *
FROM cash.bank_transactions
WHERE account_id = @account_id AND (provider_txn_id = @txn_id::text OR twin_txn_id = @txn_id::text)
ORDER BY id
LIMIT 1;

-- name: TwinCandidate :one
-- Dòng cùng khoản tiền do đường kia ghi trước (đọc, không khóa; bên gọi đang giữ khóa tư vấn LockBankTxnMatch): cùng tài khoản,
-- cùng số tiền, chưa ghép mã nào; cùng mã tham chiếu ngân hàng (so sau khi bỏ dấu cách hai đầu, không phân biệt hoa thường; bên
-- gọi chuẩn hóa bank_ref) và giờ trong khoảng [from_at, to_at], hoặc đúng giờ occurred_at và đúng nội dung (kể cả khi hai mã
-- tham chiếu khác nhau). Nhiều dòng khớp: ưu tiên dòng cùng mã tham chiếu, rồi dòng cũ nhất. Index bank_transactions_match.
SELECT b.id, b.provider_txn_id, b.state, b.review_reason, b.payment_id
FROM cash.bank_transactions AS b
WHERE b.account_id = @account_id AND b.amount = @amount AND b.twin_txn_id IS NULL
  AND (b.source = 'webhook') <> (@from_webhook::boolean)
  AND ((@bank_ref::text <> '' AND upper(btrim(b.bank_ref)) = @bank_ref::text
        AND b.occurred_at BETWEEN @from_at::timestamptz AND @to_at::timestamptz)
    OR (b.occurred_at = @occurred_at::timestamptz AND b.content = @content::text))
ORDER BY (@bank_ref::text <> '' AND upper(btrim(b.bank_ref)) = @bank_ref::text) DESC, b.occurred_at, b.id
LIMIT 1;

-- name: SetBankTransactionTwin :one
-- Ghi mã của đường kia vào dòng id (TwinCandidate); dòng đã có mã ghép → 0 dòng.
UPDATE cash.bank_transactions
SET twin_txn_id = @twin_txn_id::text
WHERE id = @id AND twin_txn_id IS NULL
RETURNING *;

-- name: PossibleBankTransactionTwin :one
-- Còn dòng do đường kia ghi, chưa ghép mã nào, cùng tài khoản, cùng số tiền, giờ trong [from_at, to_at], mang cùng mã chuyển
-- khoản hay cùng nội dung, mà TwinCandidate không ghép được? Có: chưa chứng minh được đây là khoản tiền khác, nên giao dịch
-- đang ghi không được tự vào đơn (possible_duplicate). Hướng an toàn cho tiền: thà giữ lại một khoản thật còn hơn ghi một
-- khoản hai lần. Dòng bị giữ được ghi tiền khi đường kia báo đúng giao dịch đó với một mã riêng (Ingest, releaseHeld).
SELECT EXISTS (
    SELECT 1
    FROM cash.bank_transactions AS b
    WHERE b.account_id = @account_id AND b.amount = @amount AND b.twin_txn_id IS NULL
      AND (b.source = 'webhook') <> (@from_webhook::boolean)
      AND b.occurred_at BETWEEN @from_at::timestamptz AND @to_at::timestamptz
      AND (b.transfer_code = sqlc.narg(transfer_code)::text OR b.content = @content::text)
) AS found;

-- name: SetBankTransactionVerdict :one
-- Kết quả quyết của giao dịch vừa chèn trong cùng transaction (không tăng version: chưa ai thấy bản trước).
UPDATE cash.bank_transactions
SET transfer_code = sqlc.narg(transfer_code)::text,
    attempt_id    = sqlc.narg(attempt_id)::uuid,
    order_id      = sqlc.narg(order_id)::uuid,
    payment_id    = sqlc.narg(payment_id)::uuid,
    state         = @state,
    review_reason = sqlc.narg(review_reason)::text
WHERE id = @id
RETURNING *;
