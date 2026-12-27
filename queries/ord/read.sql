-- Đọc chi tiết đơn (kế hoạch M2, Task M2-24). Chạy trong tenancy.WithTenant; điều kiện seller_id ở tầng dưới cùng
-- (ADR-29) qua OrderExists/GetOrderBase trước khi đọc bảng con của đơn.

-- name: OrderExists :one
SELECT EXISTS (SELECT 1 FROM ord.orders WHERE seller_id = @seller_id AND id = @id AND deleted_at IS NULL);

-- name: ListOrderDuplicateLinks :many
-- Cặp đơn nghi trùng chưa xử lý của đơn @id (đơn ở bên nào của cặp cũng được), cũ trước.
SELECT CASE WHEN order_id = @id THEN other_order_id ELSE order_id END::uuid AS other_id, matched_by, created_at
FROM ord.order_duplicate_links
WHERE (order_id = @id OR other_order_id = @id) AND resolved_at IS NULL
ORDER BY created_at, other_id;

-- name: ListOrderReturns :many
SELECT id, code, kind, status
FROM ord.returns
WHERE order_id = @order_id
ORDER BY created_at, id;

-- name: OrderCancelFlags :one
-- Cờ "HVC hủy" (Task 593, 0551) và kiểu hủy nhân viên chọn (0801; '' khi không có) của đơn. Câu riêng, không nằm
-- trong GetOrderBase: test migrate dữ liệu cũ (trước 0551) dựng đơn bằng mã hiện tại (như edited_fields của 0547).
SELECT cancelled_via_carrier, COALESCE(cancel_kind, '')::text AS cancel_kind
FROM ord.orders
WHERE seller_id = @seller_id AND id = @id;

-- name: OrderListExtras :many
-- Địa chỉ giao và ghi chú gửi hãng của các đơn ids của người bán, cho dòng danh sách đơn (một câu cho cả trang; đơn đã
-- xóa không có). Tên tỉnh, xã tra theo mã trong danh mục công bố customer.admin_units_v (rỗng khi đơn không có mã hay
-- mã không còn trong danh mục).
SELECT o.id, o.ship_address, o.carrier_note,
       coalesce(p.name, '')::text AS province_name, coalesce(w.name, '')::text AS ward_name
FROM ord.orders AS o
LEFT JOIN customer.admin_units_v AS p ON p.code = o.ship_address ->> 'provinceCode'
LEFT JOIN customer.admin_units_v AS w ON w.code = o.ship_address ->> 'wardCode'
WHERE o.seller_id = @seller_id AND o.id = ANY(@ids::uuid[]) AND o.deleted_at IS NULL;

-- name: OrderAdminUnitNames :many
-- Tên tỉnh, xã theo mã trong danh mục công bố customer.admin_units_v, cho địa chỉ của chi tiết đơn (getOrder).
SELECT code, name
FROM customer.admin_units_v
WHERE code = ANY(@codes::text[]);
