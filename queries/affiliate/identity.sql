-- Chống một người đứng nhiều hồ sơ nhận tiền (CTV-9). Chạy trong tenancy.WithTenant. Thứ tự khóa: ADR-46 nhóm 12.

-- name: LockIdentity :exec
-- Khóa tư vấn theo tenant: các lần duyệt hồ sơ nhận tiền chạy lần lượt nên hai hồ sơ cùng CCCD không cùng qua.
SELECT pg_advisory_xact_lock(hashtextextended('affiliate.identity:' || current_setting('app.tenant_id'), 0));

-- name: ProfileTwins :many
-- Hồ sơ của CTV khác có thể trùng CCCD (cùng 4 số cuối) hay trùng tài khoản (cùng ngân hàng, 4 số cuối); bên gọi giải mã
-- rồi so số đầy đủ. Bỏ CTV đã xóa, bị từ chối. approved là số dư được duyệt: âm là CTV còn nợ shop.
SELECT a.id AS affiliate_id, coalesce(a.code, '')::text AS code, a.status,
       p.id_number_enc, p.id_number_kid, p.id_number_last4,
       p.bank_bin, p.bank_account_enc, p.bank_account_kid, p.bank_account_last4,
       coalesce((SELECT sum(e.amount) FROM affiliate.affiliate_ledger_entries AS e
                 WHERE e.affiliate_id = a.id AND e.account = 'approved'), 0)::bigint AS approved
FROM affiliate.affiliate_payout_profiles AS p
JOIN affiliate.affiliates AS a ON a.tenant_id = p.tenant_id AND a.id = p.affiliate_id
WHERE p.affiliate_id <> @affiliate_id AND a.erased_at IS NULL AND a.status <> 'rejected'
  AND ((p.id_number_last4 <> '' AND p.id_number_last4 = @id_number_last4::text)
       OR (p.bank_account_last4 <> '' AND p.bank_bin = @bank_bin::text AND p.bank_account_last4 = @bank_account_last4::text))
ORDER BY a.id;

-- name: UnverifyProfile :exec
-- CTV bị từ chối đăng ký lại: hồ sơ nhận tiền phải được duyệt lại. Bên gọi đang khóa dòng CTV.
UPDATE affiliate.affiliate_payout_profiles
SET verified_at = NULL, verified_by = NULL, approve_note = '', updated_at = @now::timestamptz, version = version + 1
WHERE affiliate_id = @affiliate_id AND verified_at IS NOT NULL;

-- name: PaidCommissionOfOrder :one
-- Hoa hồng đã chi còn lại của đơn (đã trừ phần thu hồi), cộng hoa hồng đã chi của các đơn origins mà đơn này thay thế
-- (không trừ phần thu hồi: phần đó chuyển sang đơn thay thế); cộng mọi CTV.
SELECT coalesce(sum(CASE WHEN order_id = @order_id::uuid THEN amount - reversed_amount ELSE amount END), 0)::bigint AS amount
FROM affiliate.commissions
WHERE (order_id = @order_id::uuid OR order_id = ANY (@origins::uuid[])) AND status = 'paid';
