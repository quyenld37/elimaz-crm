-- Cộng, trừ điểm theo đơn (plan tich-diem-may-chu, TD-4). Đơn, phiếu trả chỉ đọc qua view công bố của ord. Chạy trong
-- tenancy.WithTenant.

-- name: OrderForPoints :one
-- Trạng thái hiện tại của đơn. goods_net: tiền hàng khách thực trả (net_amount, không ship). returned_net: phần khách đã
-- trả hay không nhận, tính theo số chiếc của từng dòng, làm tròn xuống một lần nên trả đủ thì đúng bằng goods_net; phiếu
-- nào được tính thì như SpentSince của hạng khách (queries/customer/levels.sql). earned: đơn đã từng được cộng điểm.
WITH back AS (
    SELECT ri.order_item_id,
           sum(CASE WHEN r.kind = 'partial_delivery' THEN ri.quantity ELSE ri.sellable_qty + ri.damaged_qty END) AS qty
    FROM ord.returns_v AS r
    JOIN ord.return_items_v AS ri ON ri.tenant_id = r.tenant_id AND ri.return_id = r.id
    WHERE r.order_id = @order_id
      AND ((r.kind = 'partial_delivery' AND r.status <> 'cancelled')
           OR (r.kind IN ('customer_return', 'exchange') AND r.status IN ('restocked', 'closed')))
    GROUP BY ri.order_item_id
),
goods AS (
    SELECT coalesce(sum(i.net_amount), 0)::bigint AS net,
           coalesce(sum(div(i.net_amount::numeric * least(coalesce(back.qty, 0), i.quantity), i.quantity)), 0)::bigint AS returned
    FROM ord.order_items_v AS i
    LEFT JOIN back ON back.order_item_id = i.id
    WHERE i.order_id = @order_id
)
SELECT o.customer_id, o.status,
       (o.status = 'delivered' AND o.deleted_at IS NULL AND o.order_type <> 'customer_return')::boolean AS delivered,
       (o.line_discount_total + o.order_discount + o.coupon_discount > 0)::boolean AS has_discount,
       goods.net AS goods_net, goods.returned AS returned_net,
       EXISTS (SELECT 1 FROM promotion.point_entries AS e WHERE e.order_id = o.id AND e.kind = 'earn') AS earned
FROM ord.orders_v AS o
CROSS JOIN goods
WHERE o.id = @order_id;

-- name: OrderPointTotals :one
-- Sổ điểm của một đơn, đọc sau khi đã khóa khách: phần định ghi và phần trừ thiếu của các dòng earn, earn_reversal; đơn
-- còn đang tiêu điểm hay không; tỷ lệ và hệ số chụp ở dòng earn đầu tiên (0: chưa có).
SELECT coalesce(sum(e.points) FILTER (WHERE e.kind IN ('earn', 'earn_reversal')), 0)::bigint AS points,
       coalesce(sum(e.shortfall) FILTER (WHERE e.kind IN ('earn', 'earn_reversal')), 0)::bigint AS shortfall,
       (coalesce(sum(e.points) FILTER (WHERE e.kind IN ('redeem', 'redeem_release')), 0) < 0)::boolean AS has_redeem,
       coalesce((array_agg(e.earn_unit ORDER BY e.id) FILTER (WHERE e.earn_unit IS NOT NULL))[1], 0)::bigint AS earn_unit,
       coalesce((array_agg(e.multiplier_pct ORDER BY e.id) FILTER (WHERE e.earn_unit IS NOT NULL))[1], 0)::int AS multiplier_pct
FROM promotion.point_entries AS e
WHERE e.order_id = @order_id::uuid;
