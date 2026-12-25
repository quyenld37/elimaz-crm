-- customer.customers_v nối name_search vào cuối (plan docs/plan/ky-thuat/khach-hang-may-chu.md, PR KH-2). Pha mở rộng.
-- - Danh sách khách (internal/queries, chỉ đọc view) lọc theo tên ngay trong câu SQL, không kéo mã khách khớp về Go.
-- - name_search là full_name đã bỏ dấu (textnorm.Fold): không thêm dữ liệu cá nhân nào ngoài full_name đã có ở view.
-- - View chép nguyên 22 cột của 0809 (bản mới nhất), giữ tên, thứ tự, kiểu. CREATE OR REPLACE giữ GRANT,
--   security_invoker giữ RLS.
-- - Số 0812: 0810, 0811 dành cho nhánh chưa gộp. Không index, không bảng mới.

-- +goose Up
CREATE OR REPLACE VIEW customer.customers_v WITH (security_invoker = true) AS
SELECT id, root_id, full_name, created_at, tenant_id, code, lifecycle, birthday, order_count, delivered_count,
       returned_count, total_spent, last_order_at, updated_at, version, do_not_contact, name_source,
       (CASE WHEN delivered_count + returned_count > 0
             THEN returned_count * 10000 / (delivered_count + returned_count) END)::int AS return_rate_bp,
       deleted_at,
       purged_at,
       first_purchase_at,
       last_purchase_at,
       name_search
FROM customer.customers;
