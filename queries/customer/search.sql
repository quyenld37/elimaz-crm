-- Tìm khách và danh sách khách gốc (kế hoạch M2, Task M2-10; 04 mục 7). Chạy trong tenancy.WithTenant (RLS lọc
-- tenant). Câu tìm trả root_id của hồ sơ khớp (gốc hay con), bên gọi gom theo gốc rồi đọc dòng gốc bằng
-- ListSearchRoots. Toán tử dùng ở đây (=, ~>=~, ~<~ trên text) là leakproof nên đi index dưới RLS
-- (search_explain_test).

-- name: SearchPhoneTail :many
-- Đuôi số: value_reversed (chữ số đảo ngược) trong khoảng [lo, hi) theo thứ tự byte (index
-- customer_identities_reversed); lo = đảo các số đã gõ, hi = lo với ký tự cuối tăng một. Cắt tối đa lim danh tính khớp
-- TRƯỚC khi nối khách và gom theo gốc (CTE MATERIALIZED, Task 613): câu "DISTINCT root_id … LIMIT" cũ cho phép kế hoạch
-- đi index customers_root qua mọi khách rồi dò danh tính từng khách khi số khớp ít hơn lim (đo 1,9 s trên 1 triệu
-- khách, Task 88). Trả tối đa lim gốc (không trùng).
WITH hit AS MATERIALIZED (
    SELECT i.tenant_id, i.customer_id
    FROM customer.customer_identities AS i
    WHERE i.kind = 'phone'
      AND i.value_reversed ~>=~ @lo::text
      AND i.value_reversed ~<~ @hi::text
    LIMIT @lim::int
)
SELECT DISTINCT c.root_id
FROM hit
JOIN customer.customers AS c ON c.tenant_id = hit.tenant_id AND c.id = hit.customer_id;

-- name: SearchPhoneExact :many
SELECT c.root_id
FROM customer.customer_identities AS i
JOIN customer.customers AS c ON c.tenant_id = i.tenant_id AND c.id = i.customer_id
WHERE i.kind = 'phone'
  AND i.scope = ''
  AND i.value = @value::text;

-- name: SearchCode :many
SELECT root_id
FROM customer.customers
WHERE code = @code::text;

-- name: SearchByName :many
-- Tên qua hàm SECURITY DEFINER (migration 0207): words là các từ đã qua textnorm.Fold.
SELECT s.id::uuid AS id, s.root_id::uuid AS root_id
FROM customer.search_by_name(@words::text[], @lim::int) AS s (id, root_id);

-- name: SearchPhoneTailAll :many
-- Như SearchPhoneTail nhưng không cắt (listCustomers: lọc và đếm phải thấy mọi khách khớp).
WITH hit AS MATERIALIZED (
    SELECT i.tenant_id, i.customer_id
    FROM customer.customer_identities AS i
    WHERE i.kind = 'phone'
      AND i.value_reversed ~>=~ @lo::text
      AND i.value_reversed ~<~ @hi::text
)
SELECT DISTINCT c.root_id
FROM hit
JOIN customer.customers AS c ON c.tenant_id = hit.tenant_id AND c.id = hit.customer_id;

-- name: SearchNameAll :many
-- Mọi gốc có hồ sơ mà tên chứa đủ các mẫu (cùng cách khớp customer.search_by_name, không cắt 500; listCustomers).
-- Giới hạn đã biết: LIKE dưới RLS không đi index, câu quét mọi khách của shop; khi lên cỡ hàng trăm nghìn khách thì
-- xem lại (đo: TestCustomerListAPI_PageUnder300ms, 50.000 khách).
SELECT DISTINCT root_id
FROM customer.customers
WHERE name_search LIKE ALL (@patterns::text[]);

-- name: ListSearchRoots :many
-- Dòng gốc của các nhóm, mua gần nhất trước, chưa mua sau cùng, rồi theo id; tối đa lim. tag_id: chỉ nhóm có nhãn ở
-- bất kỳ hồ sơ nào trong nhóm (như ListRoots). Đọc từng mã theo khóa chính (LATERAL … LIMIT 1, Task 613): với
-- "c.id = ANY (…)" (hay nối thẳng với unnest) bộ lập kế hoạch chọn index một phần customers_roots_created (khớp
-- id = root_id) và lọc id trên index của cả tenant (380 ms trên 1 triệu khách).
SELECT c.id, c.code, c.full_name, c.order_count, c.delivered_count, c.returned_count, c.total_spent, c.last_order_at,
       c.first_purchase_at, c.last_purchase_at, c.birthday
FROM (SELECT DISTINCT u.id FROM unnest(@root_ids::uuid[]) AS u (id)) AS r
CROSS JOIN LATERAL (
    SELECT g.id, g.code, g.full_name, g.order_count, g.delivered_count, g.returned_count, g.total_spent, g.last_order_at,
           g.first_purchase_at, g.last_purchase_at, g.birthday
    FROM customer.customers AS g
    WHERE g.id = r.id
      AND g.id = g.root_id
      AND g.deleted_at IS NULL
      AND (sqlc.narg(tag_id)::uuid IS NULL
           OR EXISTS (SELECT 1
                      FROM customer.customer_tag_links AS l
                      JOIN customer.customers AS m ON m.tenant_id = l.tenant_id AND m.id = l.customer_id
                      WHERE l.tag_id = sqlc.narg(tag_id)::uuid AND m.root_id = g.id))
    LIMIT 1
) AS c
ORDER BY c.last_order_at DESC NULLS LAST, c.id
LIMIT @lim::int;

-- name: ListRoots :many
-- Danh sách khách gốc mới nhất trước, trang theo (created_at, id) (index customers_roots_created); tag_id: chỉ nhóm có
-- nhãn ở bất kỳ hồ sơ nào trong nhóm. Nhóm dựng sẵn (Task 576, 573; đúng biểu thức CASE của CountSegments,
-- segments.sql): segment khác NULL thì chỉ khách thuộc nhóm đó, với ngưỡng lapsed_before, big_spend_min, frequent_min.
SELECT c.id, c.code, c.full_name, c.order_count, c.delivered_count, c.returned_count, c.total_spent, c.last_order_at,
       c.created_at, c.first_purchase_at, c.last_purchase_at
FROM customer.customers AS c
WHERE c.id = c.root_id
  AND c.deleted_at IS NULL
  AND (sqlc.narg(after_created)::timestamptz IS NULL
       OR (c.created_at, c.id) < (sqlc.narg(after_created)::timestamptz, sqlc.narg(after_id)::uuid))
  AND (sqlc.narg(tag_id)::uuid IS NULL
       OR EXISTS (SELECT 1
                  FROM customer.customer_tag_links AS l
                  JOIN customer.customers AS m ON m.tenant_id = l.tenant_id AND m.id = l.customer_id
                  WHERE l.tag_id = sqlc.narg(tag_id)::uuid AND m.root_id = c.id))
  AND (sqlc.narg(segment)::text IS NULL
       OR (CASE WHEN c.order_count = 0 THEN 'prospect'
                WHEN c.last_order_at < @lapsed_before::timestamptz THEN 'lapsed'
                WHEN c.total_spent >= @big_spend_min::bigint THEN 'big_spender'
                WHEN c.delivered_count >= @frequent_min::int THEN 'frequent'
                ELSE 'common' END) = sqlc.narg(segment)::text)
ORDER BY c.created_at DESC, c.id DESC
LIMIT @lim::int;

-- name: ListRootsSorted :many
-- Như ListRoots nhưng xếp theo khóa sort_key giảm dần rồi id giảm dần (Task 647), trang theo (sort_key, id):
-- sort = 'last_order' (micro giây Unix của lần mua gần nhất, chưa mua là -1 nên xuống cuối), 'total_spent' (đồng),
-- 'order_count'. Không dùng được index customers_roots_created nên chỉ gọi cho cách xếp khác mặc định; lọc nhãn, nhóm
-- giữ đúng như ListRoots.
SELECT c.id, c.code, c.full_name, c.order_count, c.delivered_count, c.returned_count, c.total_spent, c.last_order_at,
       c.created_at, k.sort_key::bigint AS sort_key, c.first_purchase_at, c.last_purchase_at
FROM customer.customers AS c
CROSS JOIN LATERAL (SELECT CASE @sort::text
                              WHEN 'last_order' THEN coalesce((extract(epoch FROM c.last_order_at) * 1000000)::bigint, -1)
                              WHEN 'total_spent' THEN c.total_spent
                              ELSE c.order_count::bigint END AS sort_key) AS k
WHERE c.id = c.root_id
  AND c.deleted_at IS NULL
  AND (sqlc.narg(after_key)::bigint IS NULL
       OR (k.sort_key, c.id) < (sqlc.narg(after_key)::bigint, sqlc.narg(after_id)::uuid))
  AND (sqlc.narg(tag_id)::uuid IS NULL
       OR EXISTS (SELECT 1
                  FROM customer.customer_tag_links AS l
                  JOIN customer.customers AS m ON m.tenant_id = l.tenant_id AND m.id = l.customer_id
                  WHERE l.tag_id = sqlc.narg(tag_id)::uuid AND m.root_id = c.id))
  AND (sqlc.narg(segment)::text IS NULL
       OR (CASE WHEN c.order_count = 0 THEN 'prospect'
                WHEN c.last_order_at < @lapsed_before::timestamptz THEN 'lapsed'
                WHEN c.total_spent >= @big_spend_min::bigint THEN 'big_spender'
                WHEN c.delivered_count >= @frequent_min::int THEN 'frequent'
                ELSE 'common' END) = sqlc.narg(segment)::text)
ORDER BY k.sort_key DESC, c.id DESC
LIMIT @lim::int;

-- name: ListGroupPhones :many
-- SĐT của mọi hồ sơ trong các nhóm, theo gốc rồi thời điểm thêm.
SELECT c.root_id, i.value
FROM customer.customer_identities AS i
JOIN customer.customers AS c ON c.tenant_id = i.tenant_id AND c.id = i.customer_id
WHERE c.root_id = ANY (@root_ids::uuid[])
  AND i.kind = 'phone'
ORDER BY c.root_id, i.created_at, i.id;
