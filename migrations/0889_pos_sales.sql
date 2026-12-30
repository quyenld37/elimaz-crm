-- Hóa đơn bán tại quầy (docs/plan/ky-thuat/kenh-ban-quay-may-chu.md, PR Q-3). Pha mở rộng: một bảng, một cột có mặc định, một
-- cột rỗng được, index, GRANT, bốn view.
-- - pos.sales: phần thu tiền của một đơn kênh store: ca, thu ngân, tiền mặt, chuyển khoản, tiền khách đưa, tiền thừa. Hàng,
--   giá, khách nằm ở ord.orders. Chỉ chèn: crm_app không có UPDATE, DELETE. return_credit (tiền trừ từ phiếu trả) để cho
--   PR Q-4, nay luôn 0. sold_at bằng ord.orders.created_at: danh sách hóa đơn đi theo index sales_recent.
-- - cashier_id là bản ghi lịch sử, không khóa ngoại sang identity (như pos.shifts).
-- - customer.customers.is_walk_in: hồ sơ "Khách lẻ" của cửa hàng, mỗi tenant một dòng, tạo ở hóa đơn đầu tiên không có khách.
--   Hồ sơ luôn mang deleted_at nên mọi danh sách, tìm kiếm, thống kê, chăm sóc khách (đều lọc deleted_at) bỏ qua nó, và
--   không gộp, sửa được; đơn vẫn đọc được tên.
-- - customer.customers.gender: giới tính nhập ở màn bán tại quầy khi tạo khách mới; NULL là chưa biết.
-- - customers_v chép nguyên 25 cột của 0883 (bản mới nhất), nối is_walk_in vào cuối. CREATE OR REPLACE giữ GRANT.
-- - order_notes_v: có chữ tự do của nhân viên, không ghi log.
-- - Thứ tự khóa: ADR-46 nhóm 4a. pos.sales chỉ chèn nên không khóa.

-- +goose Up
CREATE TABLE pos.sales (
    order_id      uuid PRIMARY KEY,
    tenant_id     uuid NOT NULL REFERENCES platform.tenants (id),
    shift_id      uuid NOT NULL,
    cashier_id    uuid NOT NULL,
    sold_at       timestamptz NOT NULL,
    cash          bigint NOT NULL CHECK (cash >= 0),
    bank_transfer bigint NOT NULL CHECK (bank_transfer >= 0),
    return_credit bigint NOT NULL DEFAULT 0 CHECK (return_credit >= 0),
    tendered      bigint NOT NULL,
    change        bigint NOT NULL,
    UNIQUE (tenant_id, order_id),
    FOREIGN KEY (tenant_id, order_id) REFERENCES ord.orders (tenant_id, id),
    FOREIGN KEY (tenant_id, shift_id) REFERENCES pos.shifts (tenant_id, id),
    CONSTRAINT sales_change_check CHECK (tendered >= cash AND change = tendered - cash)
);
SELECT platform.enable_tenant_rls('pos.sales');
CREATE INDEX sales_by_shift ON pos.sales (tenant_id, shift_id);
CREATE INDEX sales_recent ON pos.sales (tenant_id, sold_at DESC, order_id DESC);
GRANT SELECT, INSERT ON pos.sales TO crm_app;

CREATE VIEW pos.sales_v WITH (security_invoker = true) AS
SELECT tenant_id, order_id, shift_id, cashier_id, sold_at, cash, bank_transfer, return_credit, tendered, change
FROM pos.sales;

CREATE VIEW pos.shifts_v WITH (security_invoker = true) AS
SELECT tenant_id, id, opened_at, opened_by, closed_at
FROM pos.shifts;

CREATE VIEW ord.order_notes_v WITH (security_invoker = true) AS
SELECT tenant_id, id, order_id, body, author_id, created_at
FROM ord.order_notes;

GRANT SELECT ON pos.sales_v, pos.shifts_v, ord.order_notes_v TO crm_app;

ALTER TABLE customer.customers ADD COLUMN gender text CHECK (gender IN ('female', 'male', 'other'));
GRANT UPDATE (gender) ON customer.customers TO crm_app;
ALTER TABLE customer.customers ADD COLUMN is_walk_in boolean NOT NULL DEFAULT false;
ALTER TABLE customer.customers
    ADD CONSTRAINT customers_walk_in_hidden CHECK (NOT is_walk_in OR deleted_at IS NOT NULL) NOT VALID;
ALTER TABLE customer.customers VALIDATE CONSTRAINT customers_walk_in_hidden;
CREATE UNIQUE INDEX customers_one_walk_in ON customer.customers (tenant_id) WHERE is_walk_in;

CREATE OR REPLACE VIEW customer.customers_v WITH (security_invoker = true) AS
SELECT id, root_id, full_name, created_at, tenant_id, code, lifecycle, birthday, order_count, delivered_count,
       returned_count, total_spent, last_order_at, updated_at, version, do_not_contact, name_source,
       (CASE WHEN delivered_count + returned_count > 0
             THEN returned_count * 10000 / (delivered_count + returned_count) END)::int AS return_rate_bp,
       deleted_at,
       purged_at,
       first_purchase_at,
       last_purchase_at,
       name_search,
       no_ads,
       level_id,
       is_walk_in
FROM customer.customers;
