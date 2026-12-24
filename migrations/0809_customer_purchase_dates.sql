-- Ngày mua đầu, ngày mua cuối của khách (plan docs/plan/ky-thuat/khach-hang-may-chu.md, PR KH-1). Pha mở rộng: chỉ thêm
-- hai cột cho phép rỗng, GRANT, nối hai cột vào cuối customer.customers_v.
-- - Ngày mua là lúc đơn sang Thành công; chỉ đúng ở dòng id = root_id như các cột chỉ số khác; NULL khi chưa mua.
-- - Không tính lại ở đây (module customer không đọc bảng đơn): chạy `crm recompute-all-customer-stats` sau khi triển
--   khai (docs/RUNBOOK.md).
-- - View chép nguyên 20 cột của 0745 (bản mới nhất), giữ tên, thứ tự, kiểu. CREATE OR REPLACE giữ GRANT,
--   security_invoker giữ RLS.
-- - Số 0809: 0806–0808 dành cho nhánh chưa gộp (db.Migrate cho chạy lệch số).
-- - Thứ tự khóa: không bảng mới (ADR-46 không đổi).

-- +goose Up
ALTER TABLE customer.customers
    ADD COLUMN first_purchase_at timestamptz NULL,
    ADD COLUMN last_purchase_at  timestamptz NULL;
GRANT UPDATE (first_purchase_at, last_purchase_at) ON customer.customers TO crm_app;

CREATE OR REPLACE VIEW customer.customers_v WITH (security_invoker = true) AS
SELECT id, root_id, full_name, created_at, tenant_id, code, lifecycle, birthday, order_count, delivered_count,
       returned_count, total_spent, last_order_at, updated_at, version, do_not_contact, name_source,
       (CASE WHEN delivered_count + returned_count > 0
             THEN returned_count * 10000 / (delivered_count + returned_count) END)::int AS return_rate_bp,
       deleted_at,
       purged_at,
       first_purchase_at,
       last_purchase_at
FROM customer.customers;
