-- customer.customers_v nối deleted_at vào cuối (Task 570 / S1, ADR-49). Số 0743 (ngoài dải 05xx của M5): view phải
-- được định nghĩa lại sau 0605 (bản mới nhất, nối return_rate_bp), nếu không database dựng mới chạy 0605 sau sẽ đòi bỏ
-- cột. Chép nguyên 18 cột của 0605 (tên, thứ tự, kiểu), nối deleted_at (đặt cho mọi hồ sơ của nhóm khách đã xóa; module
-- khác lọc gốc đã xóa ở danh sách, lô gửi tin). CREATE OR REPLACE giữ GRANT, security_invoker giữ RLS. Pha mở rộng.

-- +goose Up
CREATE OR REPLACE VIEW customer.customers_v WITH (security_invoker = true) AS
SELECT id, root_id, full_name, created_at, tenant_id, code, lifecycle, birthday, order_count, delivered_count,
       returned_count, total_spent, last_order_at, updated_at, version, do_not_contact, name_source,
       (CASE WHEN delivered_count + returned_count > 0
             THEN returned_count * 10000 / (delivered_count + returned_count) END)::int AS return_rate_bp,
       deleted_at
FROM customer.customers;
