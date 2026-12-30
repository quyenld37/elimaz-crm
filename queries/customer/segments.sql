-- Nhóm khách dựng sẵn (Task 576, HV19; đổi sang bốn nhóm của Nhanh ở Task 573): số đếm cho nhãn lọc nhanh của màn Khách hàng. Chỉ số đọc ở dòng
-- gốc (id = root_id: chỉ số chỉ đúng ở gốc). Định nghĩa từng nhóm khớp điều kiện segment của ListRoots (search.sql).

-- name: CountSegments :one
-- Mỗi khách gốc (chưa xóa mềm) thuộc đúng một nhóm theo thứ tự ưu tiên (QĐ-573-1, bốn nhóm của Nhanh): chưa có đơn được
-- đếm (order_count = 0: không tính nháp, đã hủy) → prospect; đơn gần nhất trước lapsed_before → lapsed; đã chi ≥
-- big_spend_min → big_spender; giao thành công ≥ frequent_min → frequent; còn lại → common. Cùng biểu thức CASE với
-- ListRoots (search.sql): đổi một bên phải đổi bên kia (test TestCustomerSegments so số đếm với số dòng của List).
SELECT
    count(*)::int                                          AS total,
    (count(*) FILTER (WHERE s.seg = 'common'))::int       AS common,
    (count(*) FILTER (WHERE s.seg = 'lapsed'))::int       AS lapsed,
    (count(*) FILTER (WHERE s.seg = 'frequent'))::int     AS frequent,
    (count(*) FILTER (WHERE s.seg = 'big_spender'))::int  AS big_spender,
    (count(*) FILTER (WHERE s.seg = 'prospect'))::int     AS prospect
FROM (SELECT CASE WHEN c.order_count = 0 THEN 'prospect'
                  WHEN c.last_order_at < @lapsed_before::timestamptz THEN 'lapsed'
                  WHEN c.total_spent >= @big_spend_min::bigint THEN 'big_spender'
                  WHEN c.delivered_count >= @frequent_min::int THEN 'frequent'
                  ELSE 'common' END AS seg
      FROM customer.customers AS c
      WHERE c.id = c.root_id AND c.deleted_at IS NULL
        AND (sqlc.narg(level_id)::uuid IS NULL OR c.level_id = sqlc.narg(level_id)::uuid)) AS s;

-- name: CountTaggedRoots :many
-- Số khách gốc mang mỗi nhãn ở bất kỳ hồ sơ nào trong nhóm (như điều kiện tag_id của ListRoots); nhãn chưa ai mang
-- vẫn có dòng (0), theo tên nhãn.
SELECT t.id AS tag_id,
       (SELECT count(DISTINCT m.root_id)
        FROM customer.customer_tag_links AS l
        JOIN customer.customers AS m ON m.tenant_id = l.tenant_id AND m.id = l.customer_id
        JOIN customer.customers AS r ON r.tenant_id = m.tenant_id AND r.id = m.root_id AND r.deleted_at IS NULL
        WHERE l.tenant_id = t.tenant_id AND l.tag_id = t.id
          AND (sqlc.narg(level_id)::uuid IS NULL OR r.level_id = sqlc.narg(level_id)::uuid))::int AS n
FROM customer.customer_tags AS t
ORDER BY t.name, t.id;
