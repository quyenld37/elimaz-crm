-- Mã đơn (kế hoạch M1, Task M1-30; Q26): một chỗ sinh duy nhất, không khóa dòng.

-- name: OrderCodeTaken :one
-- Mã đơn ngẫu nhiên (chủ shop 16/12): order.nextCode thử lại khi mã đã có trong shop (unique theo tenant, RLS).
SELECT EXISTS (SELECT 1 FROM ord.orders WHERE code = @code)::bool AS taken;

-- name: NextReturnCode :one
-- Mã phiếu trả (kế hoạch M2, Task M2-05): một chỗ sinh duy nhất (order.nextReturnCode), không khóa dòng.
SELECT ('TH' || lpad(nextval('ord.return_code_seq')::text, 7, '0'))::text AS code;

-- name: OrderCodes :many
-- Mã đơn theo id của một người bán (kế hoạch M2, Task M2-14: lượt dùng mã giảm giá hiện mã đơn; ADR-29).
SELECT id, code FROM ord.orders WHERE seller_id = @seller_id AND id = ANY(sqlc.arg(ids)::uuid[]);

-- name: ItemOrders :many
-- Đơn (mã, mã đơn) của các dòng đơn của một người bán (Task 406: đơn đang giữ biến thể thiếu sau kiểm kho; ADR-29).
SELECT i.id AS item_id, o.id AS order_id, o.code
FROM ord.order_items AS i
JOIN ord.orders AS o ON o.id = i.order_id
WHERE i.seller_id = @seller_id AND o.seller_id = @seller_id AND i.id = ANY(sqlc.arg(item_ids)::uuid[])
  AND ord.order_visible(o.id);
