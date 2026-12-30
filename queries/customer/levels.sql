-- Hạng khách (plan docs/plan/ky-thuat/tich-diem-may-chu.md, TD-2). Chạy trong tenancy.WithTenant. Thứ tự khóa ADR-46
-- nhóm 5: customers → … → levels.

-- name: SeedLevels :exec
-- Năm hạng mặc định của tenant (migration 0883); hạng đã có giữ nguyên.
SELECT customer.seed_levels();

-- name: ListLevels :many
SELECT id, tenant_id, position, name, min_spent, multiplier_pct, version
FROM customer.levels
ORDER BY position;

-- name: LockLevels :many
-- Khóa cả bảng hạng của tenant: hai lần sửa hay hai lần bấm tính lại chạy lần lượt. NO KEY để không chặn việc ghi level_id
-- (khóa ngoại lấy KEY SHARE).
SELECT id, tenant_id, position, name, min_spent, multiplier_pct, version
FROM customer.levels
ORDER BY position
FOR NO KEY UPDATE;

-- name: UpdateLevel :exec
UPDATE customer.levels
SET name = @name, min_spent = @min_spent, multiplier_pct = @multiplier_pct, version = version + 1, updated_at = @now
WHERE id = @id;

-- name: CountByLevel :many
-- Số khách gốc (chưa xóa) đang ở mỗi hạng.
SELECT level_id::uuid AS level_id, count(*) AS customers
FROM customer.customers
WHERE id = root_id AND deleted_at IS NULL AND level_id IS NOT NULL
GROUP BY level_id;

-- name: SpentSince :many
-- Mỗi gốc trong root_ids một dòng: số đơn giao thành công từ trước tới nay, và tiền hàng thực trả (net_amount, không ship)
-- của các đơn có ngày giao từ since, của mọi hồ sơ trong nhóm. Ngày giao như bought của ComputeGroupStats: lần sang
-- 'delivered' cuối, không có lịch sử thì created_at. Phần bỏ ra tính theo số chiếc của từng dòng, làm tròn xuống một lần,
-- nên trả đủ thì dòng về đúng 0: khách trả, đổi khi kho đã nhận (chiếc thiếu là khách chưa trả, không bỏ); giao một phần
-- thì cả phần không nhận, kể cả kho chưa nhận lại (như total_spent). Đơn trả hàng (ADR-52) không tính.
WITH o AS (
    SELECT c.root_id, v.id,
           coalesce((SELECT max(h.occurred_at)
                     FROM ord.order_status_history_v AS h
                     WHERE h.order_id = v.id AND h.to_status = 'delivered'), v.created_at) AS delivered_at
    FROM customer.customers AS c
    JOIN ord.orders_v AS v ON v.tenant_id = c.tenant_id AND v.customer_id = c.id
    WHERE c.root_id = ANY (@root_ids::uuid[])
      AND v.status = 'delivered' AND v.deleted_at IS NULL AND v.order_type <> 'customer_return'
),
back AS (
    SELECT ri.order_item_id,
           sum(CASE WHEN r.kind = 'partial_delivery' THEN ri.quantity ELSE ri.sellable_qty + ri.damaged_qty END) AS qty
    FROM o
    JOIN ord.returns_v AS r ON r.order_id = o.id
    JOIN ord.return_items_v AS ri ON ri.tenant_id = r.tenant_id AND ri.return_id = r.id
    WHERE o.delivered_at >= @since::timestamptz
      AND ((r.kind = 'partial_delivery' AND r.status <> 'cancelled')
           OR (r.kind IN ('customer_return', 'exchange') AND r.status IN ('restocked', 'closed')))
    GROUP BY ri.order_item_id
),
spent AS (
    SELECT o.root_id,
           sum(i.net_amount - div(i.net_amount::numeric * least(coalesce(back.qty, 0), i.quantity), i.quantity)) AS total
    FROM o
    JOIN ord.order_items_v AS i ON i.order_id = o.id
    LEFT JOIN back ON back.order_item_id = i.id
    WHERE o.delivered_at >= @since::timestamptz
    GROUP BY o.root_id
)
SELECT r.root_id::uuid AS root_id,
       (SELECT count(*) FROM o WHERE o.root_id = r.root_id)::bigint AS delivered,
       coalesce((SELECT s.total FROM spent AS s WHERE s.root_id = r.root_id), 0)::bigint AS spent
FROM unnest(@root_ids::uuid[]) AS r (root_id);

-- name: LockLevelRootsAfter :many
-- Lô gốc của việc tính lại hạng: khách còn tiền trong 12 tháng (hạng đổi theo ngày và theo mức của hạng), và khách đã mua
-- mà chưa có hạng (có từ trước migration 0883). Khách đã về 0 đồng và ở hạng 1 thì không đổi nữa cho tới sự kiện sau.
SELECT id, tenant_id, level_id, spent_12m
FROM customer.customers
WHERE id = root_id
  AND deleted_at IS NULL
  AND id > @after
  AND (spent_12m > 0 OR (delivered_count > 0 AND level_id IS NULL))
ORDER BY id
LIMIT @max_rows
FOR NO KEY UPDATE;

-- name: SetRootLevel :exec
UPDATE customer.customers
SET level_id = sqlc.narg(level_id)::uuid, spent_12m = @spent_12m
WHERE id = @id;

-- name: RootLevels :many
-- Hạng đang lưu của các gốc, kèm mức tiền của hạng kế trên (NULL khi đã ở hạng cao nhất).
SELECT c.id, c.spent_12m, l.id AS level_id, l.position, l.name, n.min_spent AS next_min
FROM customer.customers AS c
LEFT JOIN customer.levels AS l ON l.tenant_id = c.tenant_id AND l.id = c.level_id
LEFT JOIN customer.levels AS n ON n.tenant_id = l.tenant_id AND n.position = l.position + 1
WHERE c.id = ANY (@ids::uuid[]);
