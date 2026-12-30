-- Chỉ số mua hàng của khách (kế hoạch M2, Task M2-25; Q19, 05 mục 1). Tính lại toàn bộ từ dữ liệu gốc — đơn qua
-- ord.orders_v, phiếu trả qua ord.returns_v (ngoại lệ đọc view của customer, không nhập Go order) — của mọi hồ sơ trong
-- nhóm; ghi vào hồ sơ gốc, hồ sơ con về 0. Chạy trong tenancy.WithTenant, sau khi đã khóa cả nhóm (ADR-46 nhóm 5).

-- name: ComputeGroupStats :one
-- order_count: đơn không draft, không cancelled; delivered_count: delivered; returned_count: returned (hoàn qua hãng —
-- khách trả đủ đơn đã giao vẫn để đơn delivered), trừ đơn hoàn do hãng làm mất hay hỏng hàng (carrier_fault). Đơn trả
-- hàng (ADR-52) không tính.
-- total_spent: Σ grand_total đơn delivered − Σ tiền hàng các dòng của phiếu customer_return/exchange đã restocked hoặc
-- closed của các đơn đó − tiền hàng khách không nhận khi hãng giao một phần, không âm. Tính theo tiền hàng như báo cáo
-- doanh thu: phí trả hàng không làm tăng total_spent. Phiếu partial_delivery có tiền hoàn 0 nên phần không nhận tính từ
-- dòng đơn, floor(net_amount × số không nhận / quantity), cùng cách với Lịch sử mua (purchaseLinesSQL).
-- last_order_at: created_at lớn nhất của các đơn được đếm. first_purchase_at, last_purchase_at: ngày mua đầu, cuối của
-- đơn delivered chưa xóa; ngày mua của một đơn = lần sang 'delivered' cuối trong lịch sử trạng thái, không có dòng nào
-- thì created_at của đơn.
WITH o AS (
    SELECT id, status, grand_total, created_at
    FROM ord.orders_v
    WHERE customer_id = ANY (@ids::uuid[]) AND deleted_at IS NULL AND order_type <> 'customer_return'
),
refunds AS (
    SELECT coalesce(sum(ri.refund_amount), 0)::bigint AS total
    FROM ord.returns_v AS r
    JOIN ord.return_items_v AS ri ON ri.return_id = r.id
    JOIN o ON o.id = r.order_id AND o.status = 'delivered'
    WHERE r.kind IN ('customer_return', 'exchange')
      AND r.status IN ('restocked', 'closed')
),
undelivered AS (
    SELECT coalesce(sum(div(i.net_amount::numeric * u.qty, i.quantity)), 0)::bigint AS total
    FROM (
        SELECT ri.order_item_id, sum(ri.quantity) AS qty
        FROM ord.returns_v AS r
        JOIN ord.return_items_v AS ri ON ri.return_id = r.id
        JOIN o ON o.id = r.order_id AND o.status = 'delivered'
        WHERE r.kind = 'partial_delivery' AND r.status <> 'cancelled'
        GROUP BY ri.order_item_id
    ) AS u
    JOIN ord.order_items_v AS i ON i.id = u.order_item_id
),
bought AS (
    SELECT coalesce((SELECT max(h.occurred_at)
                     FROM ord.order_status_history_v AS h
                     WHERE h.order_id = o.id AND h.to_status = 'delivered'), o.created_at) AS at
    FROM o
    WHERE o.status = 'delivered'
)
SELECT
    (count(*) FILTER (WHERE o.status NOT IN ('draft', 'cancelled')))::int AS order_count,
    (count(*) FILTER (WHERE o.status = 'delivered'))::int                 AS delivered_count,
    (count(*) FILTER (WHERE o.status = 'returned' AND NOT EXISTS (
        SELECT 1 FROM ord.returns_v AS r
        WHERE r.order_id = o.id AND r.carrier_fault AND r.status <> 'cancelled')))::int AS returned_count,
    greatest(coalesce(sum(o.grand_total) FILTER (WHERE o.status = 'delivered'), 0)::bigint
        - (SELECT total FROM refunds) - (SELECT total FROM undelivered), 0)::bigint AS total_spent,
    -- Không đơn được đếm → 'epoch' (bên gọi dùng order_count = 0 để ghi NULL; sqlc không sinh kiểu rỗng cho max()).
    coalesce(max(o.created_at) FILTER (WHERE o.status NOT IN ('draft', 'cancelled')), 'epoch')::timestamptz
                                                                          AS last_order_at,
    -- Chưa có đơn delivered → 'epoch' (bên gọi dùng delivered_count = 0 để ghi NULL).
    coalesce((SELECT min(at) FROM bought), 'epoch')::timestamptz          AS first_purchase_at,
    coalesce((SELECT max(at) FROM bought), 'epoch')::timestamptz          AS last_purchase_at
FROM o;

-- name: SetRootStats :exec
-- Ghi chỉ số vào hồ sơ gốc. Không tăng version (version là của người sửa hồ sơ; chỉ số đổi không làm hỏng lần sửa
-- đang mở).
UPDATE customer.customers
SET order_count      = @order_count,
    delivered_count  = @delivered_count,
    returned_count   = @returned_count,
    total_spent      = @total_spent,
    last_order_at    = sqlc.narg(last_order_at)::timestamptz,
    first_purchase_at = sqlc.narg(first_purchase_at)::timestamptz,
    last_purchase_at = sqlc.narg(last_purchase_at)::timestamptz,
    spent_12m        = @spent_12m,
    level_id         = sqlc.narg(level_id)::uuid,
    stats_updated_at = @now::timestamptz
WHERE id = @id;

-- name: ZeroMemberStats :exec
-- Hồ sơ con của nhóm (chỉ số chỉ đúng trên hồ sơ đại diện): về 0, chỉ dòng còn số.
UPDATE customer.customers
SET order_count      = 0,
    delivered_count  = 0,
    returned_count   = 0,
    total_spent      = 0,
    last_order_at    = NULL,
    first_purchase_at = NULL,
    last_purchase_at = NULL,
    spent_12m        = 0,
    level_id         = NULL,
    stats_updated_at = @now::timestamptz
WHERE id = ANY (@ids::uuid[])
  AND (order_count <> 0 OR delivered_count <> 0 OR returned_count <> 0 OR total_spent <> 0 OR last_order_at IS NOT NULL
       OR first_purchase_at IS NOT NULL OR last_purchase_at IS NOT NULL OR spent_12m <> 0 OR level_id IS NOT NULL);

-- name: GetStats :one
SELECT order_count, delivered_count, returned_count, total_spent, last_order_at, first_purchase_at, last_purchase_at
FROM customer.customers
WHERE id = @id;

-- name: ListRootIDsAfter :many
-- Lô gốc (cả khách đã xóa, trừ hồ sơ "Khách lẻ") có id > @after, theo id tăng dần; lệnh recompute-all-customer-stats duyệt bằng câu này.
SELECT id
FROM customer.customers
WHERE id = root_id
  AND NOT is_walk_in
  AND id > @after
ORDER BY id
LIMIT @max_rows;
