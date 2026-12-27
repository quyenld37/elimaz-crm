-- Xóa đơn và "Lịch sử sửa xóa" (plan don-hang-may-chu, PR 3; cột ở migration 0803). Chạy trong tenancy.WithTenant,
-- trong tx của bên gọi; đơn đã khóa bằng LockOrder (ADR-46 nhóm 7).

-- name: SoftDeleteOrder :execrows
-- Đánh dấu xóa đơn đã cancelled (đơn còn sống đã qua đường hủy ngay trước, cùng tx) ở đúng version, tăng version để
-- lệnh ghi cũ đang giữ version trước bị từ chối. Đơn đã xóa (deleted_at IS NOT NULL) không khớp. Ghi updated_at để
-- luồng thay đổi gửi website (weborders.Changes) báo trạng thái deleted, kể cả khi đơn đã hủy sẵn từ trước.
UPDATE ord.orders
SET deleted_at          = @now,
    deleted_by          = sqlc.narg(deleted_by)::uuid,
    deleted_label       = @label,
    deleted_cancel_kind = sqlc.narg(cancel_kind)::text,
    updated_at          = @now::timestamptz,
    version             = version + 1
WHERE seller_id = @seller_id AND id = @id AND version = @version AND status = 'cancelled' AND deleted_at IS NULL;

-- name: ListDeletedOrders :many
-- Đơn đã xóa của người bán, mới xóa trước (keyset deleted_at, id; chỉ mục orders_deleted). Tên khách là tên hồ sơ
-- gốc như danh sách đơn; lý do hủy chỉ của đơn đã hủy sẵn trước khi xóa (đơn xóa lúc còn sống có lý do deleted). Tên
-- tỉnh, xã tra theo mã trong customer.admin_units_v (rỗng khi không có mã hay mã không còn trong danh mục).
SELECT o.id, o.code, o.deleted_at, o.deleted_by, o.deleted_label, o.deleted_cancel_kind,
       (CASE WHEN o.deleted_label = 'cancelled' THEN COALESCE(o.cancel_reason, '') ELSE '' END)::text AS cancel_reason,
       o.ship_address, r.full_name AS customer_name,
       coalesce(p.name, '')::text AS province_name, coalesce(w.name, '')::text AS ward_name
FROM ord.orders AS o
JOIN customer.customers_v AS c ON c.id = o.customer_id
JOIN customer.customers_v AS r ON r.id = c.root_id
LEFT JOIN customer.admin_units_v AS p ON p.code = o.ship_address ->> 'provinceCode'
LEFT JOIN customer.admin_units_v AS w ON w.code = o.ship_address ->> 'wardCode'
WHERE o.seller_id = @seller_id AND o.deleted_at IS NOT NULL
  AND ord.order_visible(o.id)
  AND (NOT @has_cursor::boolean OR (o.deleted_at, o.id) < (@after_at::timestamptz, @after_id::uuid))
ORDER BY o.deleted_at DESC, o.id DESC
LIMIT @row_limit;
