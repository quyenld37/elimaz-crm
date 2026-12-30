-- Hồ sơ "Khách lẻ" của cửa hàng (bán tại quầy, migration 0889). Chạy trong tenancy.WithTenant. Chỉ lệnh bán của quầy và
-- việc thống kê gọi: đường lên đơn thường không nhắc is_walk_in (phải chạy được trên lược đồ cũ).

-- name: EnsureWalkIn :exec
-- Tạo hồ sơ ở hóa đơn đầu tiên không có khách; đã có (index customers_one_walk_in) thì thôi. deleted_at cố định, xa hạn 30
-- ngày khôi phục: hồ sơ không hiện ở danh sách khách, cũng không ở "Đã xóa".
INSERT INTO customer.customers (id, tenant_id, full_name, name_search, lifecycle, created_at, updated_at, deleted_at,
                                is_walk_in)
VALUES (@id, NULLIF(current_setting('app.tenant_id', true), '')::uuid, @full_name, @name_search, 'customer', @now, @now,
        '2000-01-01T00:00:00Z', true)
ON CONFLICT (tenant_id) WHERE is_walk_in DO NOTHING;

-- name: GetWalkIn :one
SELECT id FROM customer.customers WHERE is_walk_in;

-- name: IsWalkIn :one
SELECT EXISTS (SELECT 1 FROM customer.customers WHERE id = @id AND is_walk_in);

-- name: SetCustomerGender :exec
-- Giới tính của khách vừa tạo ở quầy. Câu riêng, chỉ chạy khi có giới tính, vì InsertCustomerProfile phải chạy được trên lược
-- đồ trước 0889.
UPDATE customer.customers SET gender = @gender::text WHERE id = @id;
