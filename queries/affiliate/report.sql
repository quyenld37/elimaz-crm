-- Đối soát đêm (05 mục 4 điểm 10) và báo cáo (Task 301). Chỉ đọc, trừ dòng kết quả đối soát.

-- name: ReconcileFindings :many
-- Mỗi dòng là một chỗ lệch: C1 tổng mọi ngăn ≠ 0; C2 "chờ duyệt" ≠ hoa hồng chờ duyệt; C3 "đã trả" + thuế ≠ khoản đã trả;
-- C4 tổng đã ghi nhận ≠ hoa hồng còn hiệu lực + điều chỉnh; C5 khoản chi ≠ dòng mục; C6 ghi nhận trỏ đơn không có.
WITH l AS (
    SELECT affiliate_id,
           sum(amount)                                                              AS total,
           coalesce(sum(amount) FILTER (WHERE account = 'pending'), 0)              AS pending,
           coalesce(sum(amount) FILTER (WHERE account IN ('paid', 'tax_withheld')), 0) AS paid,
           coalesce(sum(amount) FILTER (WHERE account = 'accrued'), 0)              AS accrued
    FROM affiliate.affiliate_ledger_entries GROUP BY affiliate_id
), c AS (
    SELECT affiliate_id,
           coalesce(sum(amount - reversed_amount) FILTER (WHERE status = 'pending'), 0) AS pending,
           coalesce(sum(amount - reversed_amount) FILTER (WHERE status IN ('pending', 'approved', 'paid')), 0) AS open
    FROM affiliate.commissions GROUP BY affiliate_id
), p AS (
    SELECT affiliate_id, sum(gross) AS paid FROM affiliate.payouts WHERE status = 'paid' GROUP BY affiliate_id
), j AS (
    SELECT t.affiliate_id, sum(e.amount) AS adjusted
    FROM affiliate.affiliate_transfers AS t
    JOIN affiliate.affiliate_ledger_entries AS e ON e.tenant_id = t.tenant_id AND e.transfer_id = t.id
    WHERE t.kind = 'adjustment' AND e.account = 'approved'
    GROUP BY t.affiliate_id
), s AS (
    SELECT a.id, coalesce(l.total, 0) AS total, coalesce(l.pending, 0) AS l_pending, coalesce(c.pending, 0) AS c_pending,
           coalesce(l.paid, 0) AS l_paid, coalesce(p.paid, 0) AS p_paid, -coalesce(l.accrued, 0) AS l_open,
           coalesce(c.open, 0) + coalesce(j.adjusted, 0) AS c_open
    FROM affiliate.affiliates AS a
    LEFT JOIN l ON l.affiliate_id = a.id
    LEFT JOIN c ON c.affiliate_id = a.id
    LEFT JOIN p ON p.affiliate_id = a.id
    LEFT JOIN j ON j.affiliate_id = a.id
)
SELECT 'C1'::text AS check_code, s.id AS ref_id, s.total::bigint AS got, 0::bigint AS want FROM s WHERE s.total <> 0
UNION ALL
SELECT 'C2', s.id, s.l_pending::bigint, s.c_pending::bigint FROM s WHERE s.l_pending <> s.c_pending
UNION ALL
SELECT 'C3', s.id, s.l_paid::bigint, s.p_paid::bigint FROM s WHERE s.l_paid <> s.p_paid
UNION ALL
SELECT 'C4', s.id, s.l_open::bigint, s.c_open::bigint FROM s WHERE s.l_open <> s.c_open
UNION ALL
SELECT 'C5', x.id, coalesce((SELECT sum(i.amount) FROM affiliate.payout_items AS i
                             WHERE i.tenant_id = x.tenant_id AND i.payout_id = x.id AND i.released_at IS NULL), 0)::bigint,
       x.gross
FROM affiliate.payouts AS x
WHERE x.status IN ('approved', 'paid')
  AND x.gross <> coalesce((SELECT sum(i.amount) FROM affiliate.payout_items AS i
                           WHERE i.tenant_id = x.tenant_id AND i.payout_id = x.id AND i.released_at IS NULL), 0)
UNION ALL
SELECT 'C6', t.id, 0, 0 FROM affiliate.affiliate_attributions AS t
WHERE NOT EXISTS (SELECT 1 FROM ord.orders_v AS o WHERE o.id = t.order_id)
LIMIT 200;

-- name: InsertReconcileRun :one
INSERT INTO affiliate.reconcile_runs (tenant_id, ran_at, ok, findings)
VALUES (current_setting('app.tenant_id')::uuid, @now, @ok, @findings)
RETURNING *;

-- name: ListReconcileRuns :many
SELECT * FROM affiliate.reconcile_runs ORDER BY ran_at DESC, id DESC LIMIT 30;

-- name: ReportByAffiliate :many
SELECT a.id, coalesce(a.code, '')::text AS code, a.full_name, a.tier,
       coalesce(k.clicks, 0)::int AS clicks, coalesce(o.orders, 0)::int AS orders,
       coalesce(o.returning, 0)::int AS returning_orders, coalesce(o.cancelled, 0)::int AS cancelled_orders,
       coalesce(o.delivered_amount, 0)::bigint AS delivered_amount, coalesce(o.estimated, 0)::bigint AS estimated,
       coalesce(o.pending, 0)::bigint AS pending, coalesce(o.approved, 0)::bigint AS approved,
       coalesce(o.paid, 0)::bigint AS paid,
       coalesce(o.delivered, 0)::int AS delivered_orders, coalesce(o.kept, 0)::int AS kept_orders,
       coalesce(o.commission, 0)::bigint AS commission
FROM affiliate.affiliates AS a
LEFT JOIN (
    SELECT c.affiliate_id, count(*) AS clicks FROM affiliate.affiliate_clicks AS c
    WHERE c.not_counted_reason = '' AND c.clicked_at >= @from_at::timestamptz AND c.clicked_at < @to_at::timestamptz
    GROUP BY c.affiliate_id
) AS k ON k.affiliate_id = a.id
LEFT JOIN (
    SELECT t.affiliate_id, count(*) AS orders,
           count(*) FILTER (WHERE v.status IN ('cancelled', 'returned')) AS cancelled,
           count(*) FILTER (WHERE EXISTS (
               SELECT 1 FROM ord.orders_v AS q
               WHERE q.customer_id = v.customer_id AND q.status = 'delivered' AND q.created_at < v.created_at
                 AND q.order_type <> 'customer_return'
                 AND q.id <> v.id)) AS returning,
           sum(m.delivered_amount) AS delivered_amount, sum(m.estimated) AS estimated, sum(m.pending) AS pending,
           sum(m.approved) AS approved, sum(m.paid) AS paid,
           count(*) FILTER (WHERE m.delivered) AS delivered, count(*) FILTER (WHERE v.status = 'delivered') AS kept,
           sum(m.commission) AS commission
    FROM affiliate.affiliate_attributions AS t
    JOIN ord.orders_v AS v ON v.id = t.order_id AND v.deleted_at IS NULL
    LEFT JOIN LATERAL (
        SELECT sum(c.eligible_amount) FILTER (WHERE c.status IN ('pending', 'approved', 'paid')) AS delivered_amount,
               sum(c.amount - c.reversed_amount) FILTER (WHERE c.status = 'estimated') AS estimated,
               sum(c.amount - c.reversed_amount) FILTER (WHERE c.status = 'pending')   AS pending,
               sum(c.amount - c.reversed_amount) FILTER (WHERE c.status = 'approved')  AS approved,
               sum(c.amount - c.reversed_amount) FILTER (WHERE c.status = 'paid')      AS paid,
               coalesce(sum(coalesce(c.amount, 0) - c.reversed_amount) FILTER (WHERE c.status <> 'cancelled'), 0) AS commission,
               coalesce(bool_or(c.delivered_at IS NOT NULL), false) AS delivered
        FROM affiliate.commissions AS c
        WHERE c.tenant_id = t.tenant_id AND c.attribution_id = t.id AND c.affiliate_id = t.affiliate_id
    ) AS m ON true
    WHERE t.review_status <> 'rejected' AND t.attributed_at >= @from_at::timestamptz AND t.attributed_at < @to_at::timestamptz
    GROUP BY t.affiliate_id
) AS o ON o.affiliate_id = a.id
WHERE (sqlc.narg(affiliate_id)::uuid IS NULL OR a.id = sqlc.narg(affiliate_id)::uuid)
  AND (sqlc.narg(affiliate_id)::uuid IS NOT NULL OR k.clicks > 0 OR o.orders > 0)
ORDER BY coalesce(o.delivered_amount, 0) DESC, coalesce(o.orders, 0) DESC, a.id
LIMIT 500;

-- name: ReportByDay :many
-- Theo ngày giờ Việt Nam.
-- Hoa hồng của ngày = hoa hồng còn hiệu lực của đơn ghi nhận ngày đó. Không đếm đơn đã xóa, như ReportByAffiliate.
SELECT d.day::text AS day, sum(d.clicks)::int AS clicks, sum(d.orders)::int AS orders, sum(d.commission)::bigint AS commission
FROM (
    SELECT to_char(c.clicked_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS day, 1 AS clicks, 0 AS orders, 0::bigint AS commission
    FROM affiliate.affiliate_clicks AS c
    WHERE c.not_counted_reason = '' AND c.clicked_at >= @from_at::timestamptz AND c.clicked_at < @to_at::timestamptz
      AND (sqlc.narg(affiliate_id)::uuid IS NULL OR c.affiliate_id = sqlc.narg(affiliate_id)::uuid)
    UNION ALL
    SELECT to_char(t.attributed_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD'), 0, 1,
           (SELECT coalesce(sum(coalesce(c.amount, 0) - c.reversed_amount), 0) FROM affiliate.commissions AS c
            WHERE c.tenant_id = t.tenant_id AND c.attribution_id = t.id AND c.status <> 'cancelled')::bigint
    FROM affiliate.affiliate_attributions AS t
    JOIN ord.orders_v AS v ON v.id = t.order_id AND v.deleted_at IS NULL
    WHERE t.review_status <> 'rejected' AND t.attributed_at >= @from_at::timestamptz AND t.attributed_at < @to_at::timestamptz
      AND (sqlc.narg(affiliate_id)::uuid IS NULL OR t.affiliate_id = sqlc.narg(affiliate_id)::uuid)
) AS d
GROUP BY d.day
ORDER BY d.day;

-- name: ReportFunnel :one
-- Đơn qua CTV ghi nhận trong khoảng đi tới đâu: không hủy, giao xong (có món đã giao), còn giữ hàng (đơn ở trạng thái
-- delivered, không hoàn); kèm doanh thu đã giao của cả shop cùng khoảng (đơn delivered, tiền hàng sau giảm giá) để so.
SELECT (count(*))::int                                                AS orders,
       (count(*) FILTER (WHERE v.status <> 'cancelled'))::int          AS not_cancelled,
       (count(*) FILTER (WHERE EXISTS (
            SELECT 1 FROM affiliate.commissions AS c
            WHERE c.tenant_id = t.tenant_id AND c.attribution_id = t.id AND c.delivered_at IS NOT NULL)))::int AS delivered,
       (count(*) FILTER (WHERE v.status = 'delivered'))::int           AS kept,
       (SELECT count(*) FROM ord.orders_v AS q
        WHERE q.created_at >= @from_at::timestamptz AND q.created_at < @to_at::timestamptz AND q.status = 'delivered'
          AND q.order_type <> 'customer_return')::int AS shop_kept,
       (SELECT count(*) FROM ord.orders_v AS q
        WHERE q.created_at >= @from_at::timestamptz AND q.created_at < @to_at::timestamptz
          AND q.deleted_at IS NULL AND q.order_type <> 'customer_return')::int AS shop_orders,
       coalesce((SELECT sum(q.subtotal - q.discount_total) FROM ord.orders_v AS q
        WHERE q.created_at >= @from_at::timestamptz AND q.created_at < @to_at::timestamptz AND q.status = 'delivered'
          AND q.order_type <> 'customer_return'), 0)::bigint AS shop_delivered
FROM affiliate.affiliate_attributions AS t
JOIN ord.orders_v AS v ON v.id = t.order_id AND v.deleted_at IS NULL
WHERE t.review_status <> 'rejected' AND t.attributed_at >= @from_at::timestamptz AND t.attributed_at < @to_at::timestamptz;
