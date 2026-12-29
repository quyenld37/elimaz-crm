-- Dòng đơn (kế hoạch M1, Task M1-30). Chạy trong tenancy.WithTenant.

-- name: InsertOrderItem :exec
INSERT INTO ord.order_items
    (id, tenant_id, seller_id, order_id, position, variant_id, sku_snapshot, name_snapshot, quantity, unit_price,
     line_discount, allocated_order_discount, net_amount)
VALUES (@id, NULLIF(current_setting('app.tenant_id', true), '')::uuid, @seller_id, @order_id, @position, @variant_id, @sku_snapshot, @name_snapshot, @quantity,
        @unit_price, @line_discount, @allocated_order_discount, @net_amount);

-- name: ListOrderItems :many
SELECT id, position, variant_id, sku_snapshot, name_snapshot, quantity, unit_price, line_discount,
       allocated_order_discount, net_amount
FROM ord.order_items
WHERE seller_id = @seller_id AND order_id = @order_id
ORDER BY position;

-- name: NoCouponItemIDs :many
-- Dòng của đơn web thuộc chiến dịch cấm mã lúc đặt (Task 681; chỉ order.Edit đọc, đơn đã khóa). Câu riêng, không nằm
-- trong ListOrderItems, để test dựng lược đồ trước 0753 vẫn đọc được đơn.
SELECT id FROM ord.order_items WHERE seller_id = @seller_id AND order_id = @order_id AND no_coupon;

-- name: OrderItemIDs :many
-- Mã các dòng đơn của đơn (đơn đã khóa bằng LockOrder).
SELECT id
FROM ord.order_items
WHERE seller_id = @seller_id AND order_id = @order_id
ORDER BY position;

-- name: ItemCampaigns :many
-- Dòng của đơn nhân viên, đơn chốt live được giảm theo chiến dịch (KM-5) kèm tên chiến dịch (đã xóa → rỗng).
SELECT i.id, i.web_campaign_id, i.web_campaign_revision, i.web_campaign_percent, i.web_campaign_discount, i.no_coupon,
       coalesce(c.name, '')::text AS name
FROM ord.order_items AS i
LEFT JOIN promotion.web_campaigns_v AS c ON c.id = i.web_campaign_id AND c.seller_id = i.seller_id
WHERE i.seller_id = @seller_id AND i.order_id = @order_id AND i.web_campaign_id IS NOT NULL;
