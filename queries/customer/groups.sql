-- Nhóm khách (Chăm sóc khách đợt 2, việc 6, 7): nhãn có quy tắc. Chạy trong tenancy.WithTenant. Điều kiện của nhóm tới đây
-- là cận dưới, cận trên của từng chỉ số (groups.go boundsOf); khách của nhóm là khách gốc đạt mọi cận, cộng khách nhân viên
-- gắn nhãn tay (hồ sơ con cũng tính cho gốc).

-- name: ListCareGroups :many
SELECT t.id, t.name, r.conditions, r.enabled, r.version, r.gift_kind, r.gift_value, r.no_gift, coalesce(r.care_key, '')::text AS care_key
FROM customer.customer_tag_rules AS r
JOIN customer.customer_tags AS t ON t.tenant_id = r.tenant_id AND t.id = r.tag_id
WHERE (sqlc.narg(id)::uuid IS NULL OR t.id = sqlc.narg(id)::uuid)
ORDER BY t.created_at, t.id;

-- name: CareGroupTotals :one
-- Số khách và tổng chi của nhóm; tag_id rỗng: nhóm chưa lưu.
SELECT count(*)::bigint AS customers, coalesce(sum(c.total_spent), 0)::bigint AS spent
FROM customer.customers AS c
WHERE c.id = c.root_id
  AND c.deleted_at IS NULL
  AND ((c.order_count BETWEEN @orders_lo::bigint AND @orders_hi::bigint
        AND c.delivered_count BETWEEN @delivered_lo::bigint AND @delivered_hi::bigint
        AND c.returned_count BETWEEN @returned_lo::bigint AND @returned_hi::bigint
        AND c.total_spent BETWEEN @spent_lo::bigint AND @spent_hi::bigint
        AND coalesce(c.returned_count::bigint * 10000 / nullif(c.delivered_count + c.returned_count, 0), 0)
            BETWEEN @rate_lo::bigint AND @rate_hi::bigint
        AND (sqlc.narg(last_order_to)::timestamptz IS NULL OR c.last_order_at <= sqlc.narg(last_order_to)::timestamptz)
        AND (sqlc.narg(last_order_after)::timestamptz IS NULL OR c.last_order_at > sqlc.narg(last_order_after)::timestamptz))
       OR EXISTS (SELECT 1
                  FROM customer.customer_tag_links AS l
                  JOIN customer.customers AS m ON m.tenant_id = l.tenant_id AND m.id = l.customer_id
                  WHERE m.root_id = c.id AND l.tag_id = sqlc.narg(tag_id)::uuid AND l.source = 'staff'));

-- name: TotalSpentOfAll :one
SELECT coalesce(sum(total_spent), 0)::bigint AS spent
FROM customer.customers
WHERE id = root_id AND deleted_at IS NULL;

-- name: CareGroupMembers :many
-- Khách của nhóm kèm mọi SĐT theo lúc thêm; cùng điều kiện với CareGroupTotals.
SELECT c.id, c.do_not_contact, c.no_ads,
       coalesce((SELECT array_agg(i.value ORDER BY i.created_at, i.id)
                 FROM customer.customer_identities AS i
                 JOIN customer.customers AS m ON m.tenant_id = i.tenant_id AND m.id = i.customer_id
                 WHERE m.root_id = c.id AND i.kind = 'phone'), '{}')::text[] AS phones
FROM customer.customers AS c
WHERE c.id = c.root_id
  AND c.deleted_at IS NULL
  AND ((c.order_count BETWEEN @orders_lo::bigint AND @orders_hi::bigint
        AND c.delivered_count BETWEEN @delivered_lo::bigint AND @delivered_hi::bigint
        AND c.returned_count BETWEEN @returned_lo::bigint AND @returned_hi::bigint
        AND c.total_spent BETWEEN @spent_lo::bigint AND @spent_hi::bigint
        AND coalesce(c.returned_count::bigint * 10000 / nullif(c.delivered_count + c.returned_count, 0), 0)
            BETWEEN @rate_lo::bigint AND @rate_hi::bigint
        AND (sqlc.narg(last_order_to)::timestamptz IS NULL OR c.last_order_at <= sqlc.narg(last_order_to)::timestamptz)
        AND (sqlc.narg(last_order_after)::timestamptz IS NULL OR c.last_order_at > sqlc.narg(last_order_after)::timestamptz))
       OR EXISTS (SELECT 1
                  FROM customer.customer_tag_links AS l
                  JOIN customer.customers AS m ON m.tenant_id = l.tenant_id AND m.id = l.customer_id
                  WHERE m.root_id = c.id AND l.tag_id = sqlc.narg(tag_id)::uuid AND l.source = 'staff'))
ORDER BY c.id;

-- name: SetCareGroupGift :exec
UPDATE customer.customer_tag_rules
SET gift_kind = @gift_kind, gift_value = @gift_value
WHERE tag_id = @tag_id;

-- name: SetCareKey :exec
-- Nhóm mới tạo thành nhóm của kịch bản care_key khi chưa nhóm nào giữ khóa đó.
UPDATE customer.customer_tag_rules AS r
SET care_key = @care_key::text
WHERE r.tag_id = @tag_id
  AND NOT EXISTS (SELECT 1 FROM customer.customer_tag_rules AS k WHERE k.care_key = @care_key::text);

-- name: SeedCareGroups :exec
-- Năm nhóm khách gợi ý, tắt sẵn (0874); chạy lại không thêm. Chỉ chủ bảng gọi được.
SELECT customer.seed_care_groups();
