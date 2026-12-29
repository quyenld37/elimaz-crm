-- Kỳ chi (Task 299–300). Thứ tự khóa: payout_runs → affiliates (id tăng dần) → commissions → payouts → payout_items.

-- name: InsertRun :one
INSERT INTO affiliate.payout_runs (tenant_id, period, kind, cutoff_at, threshold, tax_policy, prepared_by, prepared_at)
VALUES (current_setting('app.tenant_id')::uuid, @period, @kind, @cutoff_at, @threshold, @tax_policy, @prepared_by, @now)
ON CONFLICT (tenant_id, period, kind) WHERE status <> 'cancelled' DO NOTHING
RETURNING *;

-- name: GetRun :one
SELECT * FROM affiliate.payout_runs WHERE id = @id;

-- name: LockRun :one
SELECT * FROM affiliate.payout_runs WHERE id = @id FOR UPDATE;

-- name: UpdateRun :one
UPDATE affiliate.payout_runs
SET status      = @status,
    threshold   = @threshold,
    tax_policy  = @tax_policy,
    prepared_by = @prepared_by,
    prepared_at = @prepared_at,
    approved_by = sqlc.narg(approved_by)::uuid,
    approved_at = sqlc.narg(approved_at)::timestamptz,
    exported_at = sqlc.narg(exported_at)::timestamptz,
    note        = @note,
    closed_at   = sqlc.narg(closed_at)::timestamptz,
    version     = version + 1
WHERE id = @id
RETURNING *;

-- name: ListRuns :many
-- Ba tổng tiền cùng một tập khoản (nháp, đã duyệt, đã trả) nên gross_total - tax_total = net_total; phải khớp SumPayouts
-- (chi tiết kỳ).
SELECT sqlc.embed(r),
       s.payable::int        AS payable,
       s.gross_total::bigint AS gross_total,
       s.tax_total::bigint   AS tax_total,
       s.net_total::bigint   AS net_total,
       s.paid_count::int     AS paid_count,
       s.blocked_count::int  AS blocked_count,
       coalesce((SELECT u.display_name FROM identity.users_v AS u WHERE u.id = r.prepared_by), '')::text AS prepared_by_name,
       coalesce((SELECT u.display_name FROM identity.users_v AS u WHERE u.id = r.approved_by), '')::text AS approved_by_name
FROM affiliate.payout_runs AS r
CROSS JOIN LATERAL (
    SELECT count(*) FILTER (WHERE p.status IN ('draft', 'approved', 'paid'))                         AS payable,
           coalesce(sum(p.gross) FILTER (WHERE p.status IN ('draft', 'approved', 'paid')), 0)        AS gross_total,
           coalesce(sum(p.tax_withheld) FILTER (WHERE p.status IN ('draft', 'approved', 'paid')), 0) AS tax_total,
           coalesce(sum(p.net) FILTER (WHERE p.status IN ('draft', 'approved', 'paid')), 0)          AS net_total,
           count(*) FILTER (WHERE p.status = 'paid')                                                 AS paid_count,
           count(*) FILTER (WHERE p.status = 'blocked')                                              AS blocked_count
    FROM affiliate.payouts AS p
    WHERE p.tenant_id = r.tenant_id AND p.run_id = r.id
) AS s
ORDER BY r.period DESC, r.id DESC
LIMIT 200;

-- name: PaidSince :one
-- Đã chi (thực nhận) và thuế đã khấu trừ của các khoản trả từ @since (đầu năm), số kỳ có khoản đã trả.
SELECT coalesce(sum(p.net), 0)::bigint AS net, coalesce(sum(p.tax_withheld), 0)::bigint AS tax,
       (count(DISTINCT p.run_id))::int AS runs
FROM affiliate.payouts AS p
WHERE p.status = 'paid' AND p.paid_at >= @since::timestamptz;

-- name: TrialClosed :one
SELECT EXISTS (SELECT 1 FROM affiliate.payout_runs WHERE kind = 'trial' AND status = 'closed');

-- name: LockPayoutCandidates :many
-- CTV có dòng sổ "được duyệt" chưa thuộc khoản thật nào.
SELECT a.* FROM affiliate.affiliates AS a
WHERE EXISTS (
    SELECT 1 FROM affiliate.affiliate_ledger_entries AS e
    JOIN affiliate.affiliate_transfers AS t ON t.tenant_id = e.tenant_id AND t.id = e.transfer_id
    WHERE e.tenant_id = a.tenant_id AND e.affiliate_id = a.id AND e.account = 'approved' AND t.kind <> 'payout'
      AND NOT EXISTS (SELECT 1 FROM affiliate.payout_items AS i WHERE i.tenant_id = e.tenant_id
                        AND i.ledger_entry_id = e.id AND i.released_at IS NULL AND NOT i.trial))
ORDER BY a.id
FOR UPDATE OF a;

-- name: OpenEntries :many
-- Dòng sổ gom vào kỳ: khoản cộng có trước ngày cuối kỳ, khoản trừ tới lúc này (QĐ40); bút toán chi không gom lại. Khoản
-- trừ của một lần duyệt chưa vào kỳ nào (duyệt sau ngày cuối kỳ) để lại, đi cùng khoản cộng đó ở kỳ sau (chủ shop
-- 30/12/2026). Khóa của mọi bút toán hoa hồng kết thúc bằng số lần giao (calc), nên tìm được đúng lần duyệt.
SELECT e.id, e.amount
FROM affiliate.affiliate_ledger_entries AS e
JOIN affiliate.affiliate_transfers AS t ON t.tenant_id = e.tenant_id AND t.id = e.transfer_id
WHERE e.affiliate_id = @affiliate_id AND e.account = 'approved' AND t.kind <> 'payout'
  AND (e.created_at < @cutoff_at OR e.amount < 0 AND NOT EXISTS (
      SELECT 1 FROM affiliate.affiliate_transfers AS d
      JOIN affiliate.affiliate_ledger_entries AS de ON de.tenant_id = d.tenant_id AND de.transfer_id = d.id
                                                   AND de.account = 'approved'
      WHERE d.tenant_id = t.tenant_id AND de.created_at >= @cutoff_at
        AND d.idempotency_key = 'approve:' || t.commission_id::text || ':' || split_part(t.idempotency_key, ':', -1)
        AND NOT EXISTS (SELECT 1 FROM affiliate.payout_items AS di WHERE di.tenant_id = de.tenant_id
                          AND di.ledger_entry_id = de.id AND di.released_at IS NULL AND NOT di.trial)))
  AND NOT EXISTS (SELECT 1 FROM affiliate.payout_items AS i WHERE i.tenant_id = e.tenant_id
                    AND i.ledger_entry_id = e.id AND i.released_at IS NULL AND NOT i.trial)
ORDER BY e.id;

-- name: InsertPayout :one
INSERT INTO affiliate.payouts (tenant_id, run_id, affiliate_id, trial, gross, tax_withheld, net, status, blocked_reasons,
                               carry_reason)
VALUES (current_setting('app.tenant_id')::uuid, @run_id, @affiliate_id, @trial, @gross, @tax_withheld, @net, @status,
        @blocked_reasons::text[], @carry_reason)
RETURNING id;

-- name: InsertItem :exec
INSERT INTO affiliate.payout_items (tenant_id, payout_id, ledger_entry_id, amount, trial)
VALUES (current_setting('app.tenant_id')::uuid, @payout_id, @ledger_entry_id, @amount, @trial);

-- name: ClearRun :exec
-- Làm mới kỳ nháp: xóa mọi khoản (dòng mục xóa theo) để dựng lại. Kỳ nháp chưa có khoản nào được duyệt, trả hay lỗi. Hủy kỳ
-- dùng ClearCancelledRun.
DELETE FROM affiliate.payouts WHERE run_id = @run_id;

-- name: ClearCancelledRun :exec
-- Hủy kỳ nháp hay đã duyệt: xóa các khoản, dòng sổ của chúng về lại cho kỳ sau. Khoản chuyển lỗi giữ lại cùng lý do; dòng sổ
-- của nó đã nhả từ lúc ghi lỗi (ReleaseItems). Bên gọi đã khóa các khoản và chắc không có khoản nào đã trả.
DELETE FROM affiliate.payouts WHERE run_id = @run_id AND status <> 'failed';

-- name: ReleaseItems :exec
UPDATE affiliate.payout_items SET released_at = @now::timestamptz WHERE payout_id = @payout_id AND released_at IS NULL;

-- name: RunPayouts :many
-- Kèm tài khoản nhận đã che (tên ngân hàng, 4 số cuối, chủ tài khoản) để chuyển khoản.
SELECT sqlc.embed(p), a.code AS affiliate_code, a.full_name AS affiliate_name,
       coalesce(f.bank_name, '')::text AS bank_name, coalesce(f.bank_account_last4, '')::text AS account_last4,
       coalesce(f.account_holder, '')::text AS account_holder
FROM affiliate.payouts AS p
JOIN affiliate.affiliates AS a ON a.tenant_id = p.tenant_id AND a.id = p.affiliate_id
LEFT JOIN affiliate.affiliate_payout_profiles AS f ON f.tenant_id = p.tenant_id AND f.affiliate_id = p.affiliate_id
WHERE p.run_id = @run_id
ORDER BY array_position(ARRAY['draft', 'approved', 'failed', 'blocked', 'paid', 'carried'], p.status), p.gross DESC, p.id;

-- name: PayoutReviewOrders :many
-- Đơn có dòng sổ trong các khoản @payout_ids, mỗi đơn một dòng, để người duyệt kỳ nhìn lại: SĐT, địa chỉ nhận chỉ để gộp
-- người nhận trong bộ nhớ. Khoản điều chỉnh không gắn đơn nên không có ở đây; dòng đã nhả (chuyển lỗi) vẫn tính vào khoản đó.
SELECT DISTINCT p.id AS payout_id, o.id AS order_id, coalesce(o.ship_phone, '')::text AS ship_phone,
       s.province_code::text AS province_code, s.ward_code::text AS ward_code, s.street::text AS street,
       coalesce(a.source_type = 'staff', false)::bool AS staff_assigned,
       coalesce(a.review_status = 'ok' AND a.judged_key IS NOT NULL, false)::bool AS released
FROM affiliate.payouts AS p
JOIN affiliate.payout_items AS i ON i.tenant_id = p.tenant_id AND i.payout_id = p.id
JOIN affiliate.affiliate_ledger_entries AS e ON e.tenant_id = i.tenant_id AND e.id = i.ledger_entry_id
JOIN affiliate.affiliate_transfers AS t ON t.tenant_id = e.tenant_id AND t.id = e.transfer_id
JOIN affiliate.commissions AS c ON c.tenant_id = t.tenant_id AND c.id = t.commission_id
JOIN ord.orders_v AS o ON o.id = c.order_id
JOIN ord.order_ship_addresses_v AS s ON s.order_id = o.id
LEFT JOIN affiliate.affiliate_attributions AS a
       ON a.tenant_id = c.tenant_id AND a.order_id = c.order_id AND a.affiliate_id = p.affiliate_id
WHERE p.id = ANY (@payout_ids::uuid[]);

-- name: GetPayout :one
SELECT * FROM affiliate.payouts WHERE id = @id;

-- name: LockRunPayouts :many
SELECT * FROM affiliate.payouts WHERE run_id = @run_id ORDER BY id FOR UPDATE;

-- name: SetPayoutStatus :one
UPDATE affiliate.payouts
SET status = @status, bank_reference = sqlc.narg(bank_reference)::text, paid_at = sqlc.narg(paid_at)::timestamptz,
    recorded_by = sqlc.narg(recorded_by)::uuid, failed_reason = @failed_reason, version = version + 1
WHERE id = @id AND status = @old_status
RETURNING *;

-- name: ItemsSum :one
SELECT coalesce(sum(amount), 0)::bigint FROM affiliate.payout_items WHERE payout_id = @payout_id AND released_at IS NULL;

-- name: NewNegativeEntries :one
-- Khoản trừ của CTV đáng ra thuộc kỳ này (cùng luật để lại kỳ sau với OpenEntries) mà chưa thuộc khoản nào: kỳ đã lập
-- không còn đúng (CT06).
SELECT count(*)::int
FROM affiliate.affiliate_ledger_entries AS e
JOIN affiliate.affiliate_transfers AS t ON t.tenant_id = e.tenant_id AND t.id = e.transfer_id
WHERE e.affiliate_id = @affiliate_id AND e.account = 'approved' AND e.amount < 0 AND t.kind <> 'payout'
  AND NOT EXISTS (SELECT 1 FROM affiliate.payout_items AS i WHERE i.tenant_id = e.tenant_id
                    AND i.ledger_entry_id = e.id AND i.released_at IS NULL AND NOT i.trial)
  AND NOT EXISTS (
      SELECT 1 FROM affiliate.affiliate_transfers AS d
      JOIN affiliate.affiliate_ledger_entries AS de ON de.tenant_id = d.tenant_id AND de.transfer_id = d.id
                                                   AND de.account = 'approved'
      WHERE d.tenant_id = t.tenant_id AND de.created_at >= @cutoff_at
        AND d.idempotency_key = 'approve:' || t.commission_id::text || ':' || split_part(t.idempotency_key, ':', -1)
        AND NOT EXISTS (SELECT 1 FROM affiliate.payout_items AS di WHERE di.tenant_id = de.tenant_id
                          AND di.ledger_entry_id = de.id AND di.released_at IS NULL AND NOT di.trial));

-- name: LockPayoutCommissions :many
-- Hoa hồng còn "được duyệt" mà lần duyệt hiện tại của nó (accrual_seq) nằm trong khoản này.
SELECT c.* FROM affiliate.commissions AS c
WHERE c.status = 'approved' AND EXISTS (
    SELECT 1 FROM affiliate.payout_items AS i
    JOIN affiliate.affiliate_ledger_entries AS e ON e.tenant_id = i.tenant_id AND e.id = i.ledger_entry_id
    JOIN affiliate.affiliate_transfers AS t ON t.tenant_id = e.tenant_id AND t.id = e.transfer_id
    WHERE i.tenant_id = c.tenant_id AND i.payout_id = @payout_id AND i.released_at IS NULL
      AND t.idempotency_key = 'approve:' || c.id::text || ':' || c.accrual_seq::text)
ORDER BY c.id
FOR UPDATE OF c;

-- name: ListAffiliatePayouts :many
SELECT sqlc.embed(p), r.period
FROM affiliate.payouts AS p
JOIN affiliate.payout_runs AS r ON r.tenant_id = p.tenant_id AND r.id = p.run_id
WHERE p.affiliate_id = @affiliate_id AND NOT p.trial AND p.status IN ('approved', 'paid', 'failed')
ORDER BY r.period DESC, p.id DESC
LIMIT 60;

-- name: UnverifiedPayouts :one
-- Khoản chi thật còn chờ chuyển (nháp, đã duyệt) mà hồ sơ nhận tiền không có hoặc chưa được duyệt lại sau lần sửa
-- (PutProfile đặt verified_at về NULL): duyệt kỳ, xuất bảng chuyển khoản phải dừng.
SELECT count(*)::int
FROM affiliate.payouts AS p
LEFT JOIN affiliate.affiliate_payout_profiles AS f ON f.tenant_id = p.tenant_id AND f.affiliate_id = p.affiliate_id
WHERE p.run_id = @run_id AND NOT p.trial AND p.status IN ('draft', 'approved') AND f.verified_at IS NULL;

-- name: InactivePayouts :one
-- Khoản chi thật còn chờ chuyển (nháp, đã duyệt) của CTV không còn hoạt động: duyệt kỳ, xuất bảng chuyển khoản phải dừng.
SELECT count(*)::int
FROM affiliate.payouts AS p
JOIN affiliate.affiliates AS a ON a.tenant_id = p.tenant_id AND a.id = p.affiliate_id
WHERE p.run_id = @run_id AND NOT p.trial AND p.status IN ('draft', 'approved') AND a.status <> 'active';

-- name: UnprovenPayouts :one
-- Khoản chi thật còn chờ chuyển (nháp, đã duyệt) của CTV chưa xác thực danh tính (đổi họ tên hay SĐT sau khi lập kỳ xóa
-- dấu xác thực): duyệt kỳ, xuất bảng chuyển khoản phải dừng.
SELECT count(*)::int
FROM affiliate.payouts AS p
JOIN affiliate.affiliates AS a ON a.tenant_id = p.tenant_id AND a.id = p.affiliate_id
WHERE p.run_id = @run_id AND NOT p.trial AND p.status IN ('draft', 'approved') AND a.identity_verified_at IS NULL;

-- name: ExportRows :many
SELECT p.gross, p.tax_withheld, p.net, p.affiliate_id, a.code, a.full_name, f.account_holder, f.bank_name, f.bank_bin,
       f.bank_account_enc, f.bank_account_kid, f.tax_code_enc, f.tax_code_kid, f.id_number_last4, f.tax_commitment
FROM affiliate.payouts AS p
JOIN affiliate.affiliates AS a ON a.tenant_id = p.tenant_id AND a.id = p.affiliate_id
LEFT JOIN affiliate.affiliate_payout_profiles AS f ON f.tenant_id = p.tenant_id AND f.affiliate_id = p.affiliate_id
WHERE p.run_id = @run_id AND p.status = @status
ORDER BY a.code;
