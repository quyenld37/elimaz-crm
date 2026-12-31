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

-- name: MatchBankTransactionTwin :one
-- Ghép mã twin_txn_id (của đường đang ghi) vào dòng cùng khoản tiền do đường kia ghi trước: cùng tài khoản, cùng số tiền, chưa
-- ghép mã nào; cùng mã tham chiếu ngân hàng và giờ trong khoảng [from_at, to_at], hoặc đúng giờ occurred_at và đúng nội dung
-- (kể cả khi hai mã tham chiếu khác nhau: nhà cung cấp có thể đặt mã tham chiếu khác nhau ở hai đường). Nhiều dòng khớp: ưu
-- tiên dòng cùng mã tham chiếu, rồi dòng cũ nhất. Không có → 0 dòng. Index bank_transactions_match.
UPDATE cash.bank_transactions
SET twin_txn_id = @twin_txn_id::text
WHERE id = (
    SELECT b.id
    FROM cash.bank_transactions AS b
    WHERE b.account_id = @account_id AND b.amount = @amount AND b.twin_txn_id IS NULL
      AND (b.source = 'webhook') <> (@from_webhook::boolean)
      AND ((@bank_ref::text <> '' AND b.bank_ref = @bank_ref::text
            AND b.occurred_at BETWEEN @from_at::timestamptz AND @to_at::timestamptz)
        OR (b.occurred_at = @occurred_at::timestamptz AND b.content = @content::text))
    ORDER BY (@bank_ref::text <> '' AND b.bank_ref = @bank_ref::text) DESC, b.occurred_at, b.id
    LIMIT 1
    FOR UPDATE
)
RETURNING *;

-- name: PossibleBankTransactionTwin :one
-- Còn dòng do đường kia ghi, chưa ghép mã nào, cùng tài khoản, cùng số tiền, giờ trong [from_at, to_at], mang cùng mã chuyển
-- khoản hay cùng nội dung, mà MatchBankTransactionTwin không ghép được (mã tham chiếu và giờ đều lệch)? Có: không biết đây là
-- khoản tiền đó tới lần hai hay khách chuyển thêm, nên giao dịch đang ghi không được tự vào đơn (possible_duplicate).
-- Chỉ nghi khi hai dòng còn có thể là một khoản tiền: một bên không có mã tham chiếu, hoặc giờ lệch không quá 2 phút, hoặc
-- lệch đúng 7 giờ ± 2 phút (đọc sai múi giờ Việt Nam). Hai mã tham chiếu khác nhau và giờ lệch kiểu khác là hai lần chuyển thật
-- (khách trả làm hai lần, lần đầu chỉ tới qua hỏi lại): ghi tiền như thường.
SELECT EXISTS (
    SELECT 1
    FROM cash.bank_transactions AS b
    WHERE b.account_id = @account_id AND b.amount = @amount AND b.twin_txn_id IS NULL
      AND (b.source = 'webhook') <> (@from_webhook::boolean)
      AND b.occurred_at BETWEEN @from_at::timestamptz AND @to_at::timestamptz
      AND (b.transfer_code = sqlc.narg(transfer_code)::text OR b.content = @content::text)
      AND (@bank_ref::text = '' OR b.bank_ref = ''
        OR abs(extract(epoch FROM b.occurred_at - @occurred_at::timestamptz)) <= 120
        OR abs(abs(extract(epoch FROM b.occurred_at - @occurred_at::timestamptz)) - 25200) <= 120)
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
