-- Tài khoản ngân hàng nhận tiền hoàn của khách (migration 0916). Chạy trong tenancy.WithTenant, trong tx của bên gọi; bên
-- ghi đã khóa dòng hồ sơ gốc (ADR-46 nhóm 5). Số tài khoản là bản mã fieldcrypt; không câu nào trả số đầy đủ.

-- name: BankAccountOwner :one
-- Hồ sơ gốc customer_id (đã khóa) còn lưu được tài khoản không: chưa xóa mềm và không phải hồ sơ "Khách lẻ" dùng chung.
SELECT tenant_id, (deleted_at IS NULL AND NOT is_walk_in)::boolean AS storable
FROM customer.customers
WHERE id = @id;

-- name: ReplaceBankAccount :exec
-- Đánh dấu tài khoản đang dùng của hồ sơ gốc là đã thay; dòng cũ giữ nguyên để phiếu chi đã ghi còn trỏ tới.
UPDATE customer.customer_bank_accounts
SET replaced_at = @now::timestamptz
WHERE customer_id = @customer_id AND replaced_at IS NULL;

-- name: InsertBankAccount :one
INSERT INTO customer.customer_bank_accounts (id, tenant_id, customer_id, bank_bin, bank_name, bank_account_enc,
                                             bank_account_kid, bank_account_last4, account_holder, saved_at, saved_by)
VALUES (@id, NULLIF(current_setting('app.tenant_id', true), '')::uuid, @customer_id, @bank_bin, @bank_name,
        @bank_account_enc, @bank_account_kid, @bank_account_last4, @account_holder, @now::timestamptz,
        sqlc.narg(saved_by)::uuid)
RETURNING *;

-- name: CurrentBankAccount :one
-- Tài khoản đang dùng của hồ sơ gốc customer_id.
SELECT *
FROM customer.customer_bank_accounts
WHERE customer_id = @customer_id AND replaced_at IS NULL;

-- name: BankAccountsOf :many
-- Một câu cho cả danh sách: với mỗi hồ sơ trong ids, hồ sơ gốc của nó, gốc còn lưu được tài khoản không, và tài khoản
-- đang dùng của gốc (dạng che; không có thì các cột của b là NULL).
SELECT c.id AS customer_id,
       r.id AS root_id,
       (r.deleted_at IS NULL AND NOT r.is_walk_in)::boolean AS storable,
       b.id AS account_id,
       b.bank_bin,
       b.bank_name,
       b.bank_account_last4,
       b.account_holder,
       b.saved_at,
       b.saved_by
FROM customer.customers AS c
JOIN customer.customers AS r ON r.id = c.root_id
LEFT JOIN customer.customer_bank_accounts AS b ON b.customer_id = r.id AND b.replaced_at IS NULL
WHERE c.id = ANY (@ids::uuid[]);
