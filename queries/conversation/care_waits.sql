-- Khách chờ hàng về (docs/plan/cham-soc-khach.md, việc 8). Chạy trong tenancy.WithTenant. Trạng thái suy ra: bought_at có →
-- đã mua; chưa có việc, hay việc đóng mà chưa làm → đang chờ; việc còn mở → đã về; việc đã xong → đã báo. Thứ tự khóa: care_waits → care_tasks.

-- name: InsertCareWait :one
INSERT INTO conversation.care_waits (tenant_id, customer_id, variant_id, item, sku, item_search, created_by, created_at)
VALUES (current_setting('app.tenant_id')::uuid, @customer_id, @variant_id, @item, @sku, @item_search, @created_by, @now)
RETURNING id;

-- name: HasOpenCareWait :one
-- Nhóm khách đang chờ món này, hay hàng đã về mà chưa báo xong; đọc sau khi đã khóa khách.
SELECT EXISTS (SELECT 1
               FROM conversation.care_waits AS w
               LEFT JOIN conversation.care_tasks AS t ON t.id = w.task_id
               WHERE w.customer_id = ANY (@members::uuid[])
                 AND w.variant_id = @variant_id
                 AND w.bought_at IS NULL
                 AND (w.task_id IS NULL OR t.status <> 'done'))::boolean AS waiting;

-- name: LockCareWait :one
SELECT w.id, w.task_id, (w.bought_at IS NOT NULL)::boolean AS bought, m.root_id
FROM conversation.care_waits AS w
JOIN customer.customers_v AS m ON m.id = w.customer_id
WHERE w.id = @id
FOR UPDATE OF w;

-- name: DeleteCareWait :exec
DELETE FROM conversation.care_waits
WHERE id = @id;

-- name: CloseCareWaitTask :exec
UPDATE conversation.care_tasks
SET status = 'closed', close_reason = 'wait_cancelled', closed_at = @now::timestamptz
WHERE id = @id AND status = 'open';

-- name: ListCareWaits :many
-- Đã về đứng đầu vì phải báo ngay, rồi đang chờ, đã báo, đã mua; cùng trạng thái thì ai hỏi trước đứng trước. Tìm: khách
-- khớp roots hay names, hoặc món khớp mọi mẫu của items.
WITH x AS (
    SELECT w.id, m.root_id, w.variant_id, w.item, w.sku, w.created_at,
           (CASE WHEN w.bought_at IS NOT NULL THEN 3
                 WHEN w.task_id IS NULL OR t.status = 'closed' THEN 1
                 WHEN t.status = 'open' THEN 0
                 ELSE 2 END)::int AS rank
    FROM conversation.care_waits AS w
    JOIN customer.customers_v AS m ON m.id = w.customer_id
    JOIN customer.customers_v AS r ON r.id = m.root_id
    LEFT JOIN conversation.care_tasks AS t ON t.id = w.task_id
    WHERE r.deleted_at IS NULL
      AND (NOT @searching::boolean
           OR r.id = ANY (@roots::uuid[])
           OR (cardinality(@names::text[]) > 0
               AND (r.name_search LIKE ALL (SELECT unnest(@names::text[])) OR m.name_search LIKE ALL (SELECT unnest(@names::text[]))))
           OR (cardinality(@items::text[]) > 0 AND w.item_search LIKE ALL (SELECT unnest(@items::text[]))))
)
SELECT x.id, x.root_id, x.variant_id, x.item, x.sku, x.created_at, x.rank
FROM x
WHERE (sqlc.narg(rank)::int IS NULL OR x.rank = sqlc.narg(rank)::int)
  AND (x.rank, x.created_at, x.id) > (@after_rank::int, @after_at::timestamptz, @after_id::uuid)
ORDER BY x.rank, x.created_at, x.id
LIMIT @lim::int;

-- name: ReleaseCareWaits :execrows
-- Việc báo bị đóng khi chưa làm (khách bật Không liên hệ) mà nay liên hệ được lại: trả về hàng chờ, giữ thứ tự hỏi.
WITH locked AS (
    SELECT w.id
    FROM conversation.care_waits AS w
    JOIN conversation.care_tasks AS t ON t.id = w.task_id
    JOIN customer.customers_v AS m ON m.id = w.customer_id
    JOIN customer.customers_v AS r ON r.id = m.root_id
    WHERE w.bought_at IS NULL AND t.status = 'closed' AND NOT r.do_not_contact AND r.deleted_at IS NULL
    ORDER BY w.id
    FOR UPDATE OF w SKIP LOCKED
)
UPDATE conversation.care_waits AS w
SET task_id = NULL
FROM locked
WHERE w.id = locked.id;

-- name: PendingCareWaitVariants :many
-- Biến thể cần xem tồn: còn khách chờ, hay còn việc báo khách chưa làm.
SELECT DISTINCT w.variant_id
FROM conversation.care_waits AS w
LEFT JOIN conversation.care_tasks AS t ON t.id = w.task_id
WHERE w.bought_at IS NULL AND (w.task_id IS NULL OR t.status = 'open');

-- name: MarkBoughtCareWaits :execrows
-- Khách đã đặt đúng món đó sau lúc hỏi.
WITH locked AS (
    SELECT w.id
    FROM conversation.care_waits AS w
    JOIN customer.customers_v AS m ON m.id = w.customer_id
    WHERE w.bought_at IS NULL
      AND EXISTS (SELECT 1
                  FROM ord.orders_v AS o
                  JOIN customer.customers_v AS om ON om.id = o.customer_id
                  JOIN ord.order_items_v AS i ON i.order_id = o.id
                  WHERE om.root_id = m.root_id AND i.variant_id = w.variant_id AND o.created_at > w.created_at
                    AND o.deleted_at IS NULL AND o.order_type <> 'customer_return'
                    AND o.status NOT IN ('draft', 'cancelled', 'returned'))
    ORDER BY w.id
    FOR UPDATE OF w SKIP LOCKED
)
UPDATE conversation.care_waits AS w
SET bought_at = @now::timestamptz
FROM locked
WHERE w.id = locked.id;

-- name: NotifyCareWaits :execrows
-- Hàng về: mỗi khách chờ một việc báo, ai hỏi trước báo trước, không quá số còn bán được trừ số việc báo đang mở. Khách
-- không muốn liên hệ thì chưa tới lượt.
WITH stock AS (
    SELECT s.variant_id,
           s.available - (SELECT count(*)
                          FROM conversation.care_waits AS w
                          JOIN conversation.care_tasks AS t ON t.id = w.task_id
                          WHERE w.variant_id = s.variant_id AND w.bought_at IS NULL AND t.status = 'open') AS room
    FROM (SELECT unnest(@variants::uuid[]) AS variant_id, unnest(@available::bigint[]) AS available) AS s
),
ranked AS (
    SELECT w.id, r.id AS root_id, s.room, row_number() OVER (PARTITION BY w.variant_id ORDER BY w.created_at, w.id) AS turn
    FROM conversation.care_waits AS w
    JOIN stock AS s ON s.variant_id = w.variant_id
    JOIN customer.customers_v AS m ON m.id = w.customer_id
    JOIN customer.customers_v AS r ON r.id = m.root_id
    WHERE w.bought_at IS NULL AND w.task_id IS NULL AND r.deleted_at IS NULL AND NOT r.do_not_contact
),
picked AS (
    SELECT w.id, w.tenant_id, k.root_id, w.item, w.sku, uuidv7() AS task_id
    FROM conversation.care_waits AS w
    JOIN ranked AS k ON k.id = w.id
    WHERE k.turn <= k.room AND w.task_id IS NULL
    ORDER BY w.id
    FOR UPDATE OF w SKIP LOCKED
),
added AS (
    INSERT INTO conversation.care_tasks (id, tenant_id, customer_id, kind, note, due_at, all_day, created_at)
    SELECT p.task_id, p.tenant_id, p.root_id, 'other', left('Báo hàng về: ' || p.item || ' · ' || p.sku, 900), @due_at::timestamptz,
           true, @now::timestamptz
    FROM picked AS p
)
UPDATE conversation.care_waits AS w
SET task_id = picked.task_id
FROM picked
WHERE w.id = picked.id;

-- name: SyncCareWaitTasks :execrows
-- Việc báo hàng còn mở: khách đã mua thì đóng; hàng lại hết thì ghi "Vừa hết hàng", có lại thì bỏ chữ đó.
WITH stock AS (
    SELECT unnest(@variants::uuid[]) AS variant_id, unnest(@available::bigint[]) AS available
),
want AS (
    SELECT t.id, w.bought_at IS NOT NULL AS bought,
           left('Báo hàng về: ' || w.item || ' · ' || w.sku, 900)
               || CASE WHEN coalesce(s.available, 1) <= 0 THEN ' (Vừa hết hàng)' ELSE '' END AS note
    FROM conversation.care_waits AS w
    JOIN conversation.care_tasks AS t ON t.id = w.task_id
    LEFT JOIN stock AS s ON s.variant_id = w.variant_id
    WHERE t.status = 'open'
),
locked AS (
    SELECT t.id, k.bought, k.note
    FROM conversation.care_tasks AS t
    JOIN want AS k ON k.id = t.id
    WHERE t.status = 'open' AND (k.bought OR t.note IS DISTINCT FROM k.note)
    ORDER BY t.id
    FOR UPDATE OF t SKIP LOCKED
)
UPDATE conversation.care_tasks AS t
SET note         = locked.note,
    status       = CASE WHEN locked.bought THEN 'closed' ELSE t.status END,
    close_reason = CASE WHEN locked.bought THEN 'bought' END,
    closed_at    = CASE WHEN locked.bought THEN @now::timestamptz END
FROM locked
WHERE t.id = locked.id;
