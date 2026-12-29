-- Báo cáo chăm sóc (docs/plan/cham-soc-khach.md, việc 9), chỉ đọc. Kỳ là [since, now). Việc của kỳ: việc đã làm xong trong
-- kỳ, và việc quá hạn trong kỳ mà chưa làm; việc máy đóng không tính. Mua lại: khách gặp được khi chăm sóc, có đơn trong 30
-- ngày sau đó; đơn nháp, hủy, hoàn, đổi, trả không tính.

-- name: CareReportTotals :one
SELECT count(*)::int AS total,
       (count(*) FILTER (WHERE t.status = 'done' AND t.closed_at <= t.due_at))::int AS on_time,
       (count(*) FILTER (WHERE t.status = 'done'))::int AS done,
       (count(*) FILTER (WHERE t.status = 'done' AND c.contact = 'reached'))::int AS reached
FROM conversation.care_tasks AS t
LEFT JOIN conversation.care_results AS c ON c.id = t.last_result_id
WHERE (t.status = 'done' AND t.closed_at >= @since::timestamptz AND t.closed_at < @now::timestamptz)
   OR (t.status = 'open' AND t.due_at >= @since::timestamptz AND t.due_at < @now::timestamptz);

-- name: CareReportRebuy :many
WITH cared AS (
    SELECT t.kind, m.root_id,
           bool_or(EXISTS (SELECT 1
                           FROM ord.orders_v AS o
                           JOIN customer.customers_v AS om ON om.id = o.customer_id
                           WHERE om.root_id = m.root_id AND o.order_type = 'ship' AND o.deleted_at IS NULL
                             AND o.status NOT IN ('draft', 'cancelled', 'returned')
                             AND o.created_at > t.closed_at AND o.created_at <= t.closed_at + interval '30 days'
                             AND ord.order_visible(o.id))) AS bought
    FROM conversation.care_tasks AS t
    JOIN conversation.care_results AS c ON c.id = t.last_result_id
    JOIN customer.customers_v AS m ON m.id = t.customer_id
    WHERE t.status = 'done' AND t.closed_at >= @since::timestamptz AND t.closed_at < @now::timestamptz AND c.contact = 'reached'
      AND t.kind NOT IN ('sell', 'other')
    GROUP BY t.kind, m.root_id
)
SELECT kind, count(*)::int AS customers, (count(*) FILTER (WHERE bought))::int AS bought
FROM cared
GROUP BY kind;

-- name: CareReportUnhappy :many
-- Mỗi lần khách chưa hài lòng về một đơn, mỗi món của đơn một dòng. Lần ghi tiếp của việc xử lý thì không đếm lại.
SELECT DISTINCT c.id, m.root_id, c.kind, c.contact, c.reason_id, c.created_at, i.variant_id, i.name_snapshot
FROM conversation.care_results AS c
JOIN customer.customers_v AS m ON m.id = c.customer_id
JOIN ord.order_items_v AS i ON i.order_id = c.order_id
WHERE c.happy = false
  AND c.kind IS DISTINCT FROM 'unhappy'
  AND c.created_at >= @since::timestamptz AND c.created_at < @now::timestamptz
  AND ord.order_visible(c.order_id)
ORDER BY c.created_at DESC, c.id DESC, i.variant_id;

-- name: CareReportTasks :many
-- Dòng của một số: total, late, missed, hay rebuy của kịch bản kind (mỗi khách một dòng, đơn mua lại đầu tiên).
WITH b AS (
    SELECT t.id, m.root_id, t.kind, t.status, t.due_at, coalesce(t.closed_at, t.due_at)::timestamptz AS at,
           coalesce(c.contact, '')::text AS contact, c.reason_id,
           (SELECT min(o.created_at)
            FROM ord.orders_v AS o
            JOIN customer.customers_v AS om ON om.id = o.customer_id
            WHERE @metric::text = 'rebuy' AND om.root_id = m.root_id AND o.order_type = 'ship' AND o.deleted_at IS NULL
              AND o.status NOT IN ('draft', 'cancelled', 'returned')
              AND o.created_at > t.closed_at AND o.created_at <= t.closed_at + interval '30 days'
              AND ord.order_visible(o.id)) AS bought_at
    FROM conversation.care_tasks AS t
    JOIN customer.customers_v AS m ON m.id = t.customer_id
    LEFT JOIN conversation.care_results AS c ON c.id = t.last_result_id
    WHERE (t.status = 'done' AND t.closed_at >= @since::timestamptz AND t.closed_at < @now::timestamptz)
       OR (t.status = 'open' AND t.due_at >= @since::timestamptz AND t.due_at < @now::timestamptz)
),
picked AS (
    SELECT b.*, row_number() OVER (PARTITION BY b.root_id ORDER BY b.at DESC, b.id DESC) AS turn
    FROM b
    WHERE (@metric::text = 'total')
       OR (@metric::text = 'late' AND (b.status = 'open' OR b.at > b.due_at))
       OR (@metric::text = 'missed' AND b.status = 'done' AND b.contact <> 'reached')
       OR (@metric::text = 'rebuy' AND b.kind = @kind::text AND b.contact = 'reached' AND b.bought_at IS NOT NULL)
)
SELECT id, root_id, kind, (status = 'done')::boolean AS done, due_at, at, contact, reason_id, coalesce(bought_at, at)::timestamptz AS bought_at
FROM picked
WHERE @metric::text <> 'rebuy' OR turn = 1
ORDER BY at DESC, id DESC
LIMIT @lim::int;
