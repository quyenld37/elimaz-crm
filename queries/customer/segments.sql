-- Nhóm khách dựng sẵn (Task 576, HV19 rà UI 29/11): số đếm cho nhãn lọc nhanh của màn Khách hàng. Chỉ số đọc ở dòng
-- gốc (id = root_id: chỉ số chỉ đúng ở gốc). Định nghĩa từng nhóm khớp điều kiện segment của ListRoots (search.sql).

-- name: CountSegments :one
-- total: mọi khách gốc; regular: giao thành công ≥ regular_min; lapsed: đã có đơn, đơn gần nhất trước lapsed_before;
-- prospect: chưa có đơn được đếm (order_count = 0: không tính nháp, đã hủy); first_purchase: đã có đơn, không đơn nào
-- của cả nhóm (trừ nháp, đã hủy) lên trước since (đơn đọc qua ord.orders_v — ngoại lệ Q19; index orders_customer_created).
SELECT
    count(*)::int                                                                  AS total,
    (count(*) FILTER (WHERE c.delivered_count >= @regular_min::int))::int          AS regular,
    (count(*) FILTER (WHERE c.order_count > 0
                        AND c.last_order_at < @lapsed_before::timestamptz))::int   AS lapsed,
    (count(*) FILTER (WHERE c.order_count = 0))::int                               AS prospect,
    (count(*) FILTER (WHERE c.order_count > 0 AND c.last_order_at >= @since::timestamptz
                        AND NOT EXISTS (SELECT 1
                                        FROM customer.customers AS m
                                        JOIN ord.orders_v AS o ON o.customer_id = m.id
                                        WHERE m.tenant_id = c.tenant_id AND m.root_id = c.id
                                          AND o.status NOT IN ('draft', 'cancelled')
                                          AND o.created_at < @since::timestamptz)))::int AS first_purchase
FROM customer.customers AS c
WHERE c.id = c.root_id;

-- name: CountTaggedRoots :many
-- Số khách gốc mang mỗi nhãn ở bất kỳ hồ sơ nào trong nhóm (như điều kiện tag_id của ListRoots); nhãn chưa ai mang
-- vẫn có dòng (0), theo tên nhãn.
SELECT t.id AS tag_id,
       (SELECT count(DISTINCT m.root_id)
        FROM customer.customer_tag_links AS l
        JOIN customer.customers AS m ON m.tenant_id = l.tenant_id AND m.id = l.customer_id
        WHERE l.tenant_id = t.tenant_id AND l.tag_id = t.id)::int AS n
FROM customer.customer_tags AS t
ORDER BY t.name, t.id;
