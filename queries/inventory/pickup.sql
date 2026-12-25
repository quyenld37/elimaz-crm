-- Địa chỉ lấy hàng của kho (kế hoạch M3, Task M3-09). Chạy trong tenancy.WithTenant (crm_app). Một câu UPDATE có điều
-- kiện version trên một dòng kho (không đọc ra Go rồi ghi lại).

-- Tên xã tra theo mã trong danh mục công bố customer.admin_units_v (không tenant_id; ngoại lệ chỉ-đọc-view,
-- docs/views.md); rỗng khi chưa có địa chỉ hay mã không còn trong danh mục.
-- name: GetWarehousePickup :one
SELECT w.pickup_address, w.pickup_phone, w.version, coalesce(u.name, '')::text AS ward_name
FROM inventory.warehouses AS w
LEFT JOIN customer.admin_units_v AS u ON u.code = w.pickup_address ->> 'ward_code' AND u.level = 'ward'
WHERE w.id = @id;

-- name: SetWarehousePickup :one
UPDATE inventory.warehouses
SET pickup_address = @pickup_address, pickup_phone = @pickup_phone, version = version + 1, updated_at = now()
WHERE id = @id AND version = @version
RETURNING version;
