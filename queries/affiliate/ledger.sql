-- Sổ hoa hồng hai vế (ADR-24, Task 287). Chỉ tệp này và post (ledger.go) ghi hai bảng sổ.

-- name: InsertTransfer :one
INSERT INTO affiliate.affiliate_transfers (tenant_id, affiliate_id, kind, commission_id, payout_id, reason, actor_type,
                                           actor_id, idempotency_key, created_at)
VALUES (current_setting('app.tenant_id')::uuid, @affiliate_id, @kind, sqlc.narg(commission_id)::uuid,
        sqlc.narg(payout_id)::uuid, @reason, @actor_type, sqlc.narg(actor_id)::uuid, @idempotency_key, @now)
ON CONFLICT (tenant_id, idempotency_key) DO NOTHING
RETURNING id;

-- name: InsertEntry :exec
INSERT INTO affiliate.affiliate_ledger_entries (tenant_id, transfer_id, affiliate_id, account, amount, created_at)
VALUES (current_setting('app.tenant_id')::uuid, @transfer_id, @affiliate_id, @account, @amount, @now);

-- name: Balances :one
SELECT coalesce(sum(amount) FILTER (WHERE account = 'pending'), 0)::bigint      AS pending,
       coalesce(sum(amount) FILTER (WHERE account = 'approved'), 0)::bigint     AS approved,
       coalesce(sum(amount) FILTER (WHERE account = 'paid'), 0)::bigint         AS paid,
       coalesce(sum(amount) FILTER (WHERE account = 'tax_withheld'), 0)::bigint AS tax_withheld,
       coalesce((SELECT sum(c.amount - c.reversed_amount) FROM affiliate.commissions AS c
                 JOIN affiliate.affiliate_attributions AS a ON a.tenant_id = c.tenant_id AND a.id = c.attribution_id
                 WHERE c.affiliate_id = @affiliate_id AND c.status = 'estimated'), 0)::bigint AS estimated
FROM affiliate.affiliate_ledger_entries
WHERE affiliate_id = @affiliate_id;

-- name: HeldAmounts :one
-- Phần của số dự kiến và số chờ duyệt (Balances) nằm ở đơn máy đang giữ.
SELECT coalesce(sum(c.amount - c.reversed_amount) FILTER (WHERE c.status = 'estimated'), 0)::bigint AS estimated,
       coalesce(sum(c.amount - c.reversed_amount) FILTER (WHERE c.status = 'pending'), 0)::bigint   AS pending
FROM affiliate.commissions AS c
JOIN affiliate.affiliate_attributions AS a ON a.tenant_id = c.tenant_id AND a.id = c.attribution_id
WHERE c.affiliate_id = @affiliate_id AND a.review_status = 'held';

-- name: ListTransfers :many
-- Bút toán của CTV, mới nhất trước; mỗi bút toán một dòng với số đổi của từng ngăn. Đơn ngoài giới
-- hạn xem của người gọi: dòng vẫn hiện để khớp số dư, không kèm mã đơn.
SELECT t.id, t.kind, t.reason, t.actor_type, t.actor_id, t.created_at, t.commission_id, t.payout_id,
       coalesce(o.code, '')::text AS order_code, t.idempotency_key,
       coalesce(c.status, '')::text AS commission_status, coalesce(c.cancel_reason, '')::text AS cancel_reason,
       coalesce(c.accrual_seq, 0)::int AS accrual_seq, coalesce(c.quantity, 0)::int AS commission_quantity,
       coalesce(sum(e.amount) FILTER (WHERE e.account = 'pending'), 0)::bigint      AS pending,
       coalesce(sum(e.amount) FILTER (WHERE e.account = 'approved'), 0)::bigint     AS approved,
       coalesce(sum(e.amount) FILTER (WHERE e.account = 'paid'), 0)::bigint         AS paid,
       coalesce(sum(e.amount) FILTER (WHERE e.account = 'tax_withheld'), 0)::bigint AS tax_withheld
FROM affiliate.affiliate_transfers AS t
JOIN affiliate.affiliate_ledger_entries AS e ON e.tenant_id = t.tenant_id AND e.transfer_id = t.id
LEFT JOIN affiliate.commissions AS c ON c.tenant_id = t.tenant_id AND c.id = t.commission_id
LEFT JOIN ord.orders_v AS o ON o.id = c.order_id AND ord.order_visible(o.id)
WHERE (sqlc.narg(affiliate_id)::uuid IS NULL OR t.affiliate_id = sqlc.narg(affiliate_id)::uuid)
  AND (sqlc.narg(commission_id)::uuid IS NULL OR t.commission_id = sqlc.narg(commission_id)::uuid)
  AND (sqlc.narg(before)::uuid IS NULL OR t.id < sqlc.narg(before)::uuid)
GROUP BY t.id, t.kind, t.reason, t.actor_type, t.actor_id, t.created_at, t.commission_id, t.payout_id, o.code,
         t.idempotency_key, c.status, c.cancel_reason, c.accrual_seq, c.quantity
ORDER BY t.id DESC
LIMIT @lim::int;

-- name: CommissionPayouts :many
-- Khoản chi có dòng sổ của hoa hồng (truy vết, 05 mục 4 điểm 9).
SELECT DISTINCT p.id, r.period, p.status, p.paid_at, right(coalesce(p.bank_reference, ''), 4)::text AS reference_last4
FROM affiliate.affiliate_transfers AS t
JOIN affiliate.affiliate_ledger_entries AS e ON e.tenant_id = t.tenant_id AND e.transfer_id = t.id
JOIN affiliate.payout_items AS i ON i.tenant_id = e.tenant_id AND i.ledger_entry_id = e.id
JOIN affiliate.payouts AS p ON p.tenant_id = i.tenant_id AND p.id = i.payout_id
JOIN affiliate.payout_runs AS r ON r.tenant_id = p.tenant_id AND r.id = p.run_id
WHERE t.commission_id = @commission_id::uuid AND i.released_at IS NULL AND NOT i.trial
ORDER BY p.id;
