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
