-- Xóa mềm 30 ngày cho mẫu, khách, nhà cung cấp (Task 570 / S1, HV23; ADR-49; spec 05 mục 0 "Xóa mềm (deleted_at)
-- cho dữ liệu danh mục").
-- - deleted_at: lúc xóa (NULL là đang dùng); deleted_by: nhân viên xóa; purged_at: lúc hàm dọn 30 ngày chạy qua (hết
--   khôi phục, không còn trong "Đã xóa"). Không DELETE dòng: chứng từ cũ tham chiếu bằng khóa ngoại.
-- - catalog.products đã có deleted_at (0114) và mọi đường đọc của catalog, website đã lọc; mã mẫu, SKU, barcode vẫn
--   giữ chỗ (unique cũ không đổi, ADR-49 mục 3).
-- - inventory.suppliers: tên duy nhất chỉ giữa nhà cung cấp chưa xóa (unique từng phần cùng tên suppliers_name_key để
--   inventory.mapSupplierError không đổi).
-- - customer.customer_deleted_identities: danh tính (SĐT, PSID…) của nhóm khách đã xóa, dời khỏi customer_identities để
--   nhả unique (đơn, tin mới cùng SĐT tạo khách mới); khôi phục chèn lại, dọn xóa hẳn. Thứ tự khóa: ADR-46 nhóm 5 ngay
--   sau customer_identities.
-- - customer.customers_v nối deleted_at ở migration riêng 0743 (phải chạy sau 0605, bản định nghĩa view mới nhất).
-- - Mở rộng (thêm cột, bảng, index, GRANT) trừ một lệnh thu hẹp có dòng contract.

-- +goose Up
ALTER TABLE catalog.products
    ADD COLUMN deleted_by uuid NULL,
    ADD COLUMN purged_at  timestamptz NULL,
    ADD CONSTRAINT products_purged_needs_deleted CHECK (purged_at IS NULL OR deleted_at IS NOT NULL);
CREATE INDEX products_deleted ON catalog.products (tenant_id, seller_id, deleted_at DESC, id)
    WHERE deleted_at IS NOT NULL AND purged_at IS NULL;
GRANT UPDATE (deleted_at, deleted_by, purged_at) ON catalog.products TO crm_app;

ALTER TABLE inventory.suppliers
    ADD COLUMN deleted_at timestamptz NULL,
    ADD COLUMN deleted_by uuid NULL,
    ADD COLUMN purged_at  timestamptz NULL,
    ADD CONSTRAINT suppliers_purged_needs_deleted CHECK (purged_at IS NULL OR deleted_at IS NOT NULL);
-- contract: unique (tenant_id, name) cả nhà cung cấp đã xóa; chưa bản nào xóa nhà cung cấp (cột deleted_at vừa thêm)
ALTER TABLE inventory.suppliers DROP CONSTRAINT suppliers_name_key;
CREATE UNIQUE INDEX suppliers_name_key ON inventory.suppliers (tenant_id, name) WHERE deleted_at IS NULL;
CREATE INDEX suppliers_deleted ON inventory.suppliers (tenant_id, deleted_at DESC, id)
    WHERE deleted_at IS NOT NULL AND purged_at IS NULL;
GRANT UPDATE (deleted_at, deleted_by, purged_at) ON inventory.suppliers TO crm_app;

ALTER TABLE customer.customers
    ADD COLUMN deleted_at timestamptz NULL,
    ADD COLUMN deleted_by uuid NULL,
    ADD COLUMN purged_at  timestamptz NULL,
    ADD CONSTRAINT customers_purged_needs_deleted CHECK (purged_at IS NULL OR deleted_at IS NOT NULL);
CREATE INDEX customers_deleted ON customer.customers (tenant_id, deleted_at DESC, id)
    WHERE deleted_at IS NOT NULL AND purged_at IS NULL AND id = root_id;
GRANT UPDATE (deleted_at, deleted_by, purged_at) ON customer.customers TO crm_app;

CREATE TABLE customer.customer_deleted_identities (
    id             uuid PRIMARY KEY,
    tenant_id      uuid NOT NULL REFERENCES platform.tenants (id),
    customer_id    uuid NOT NULL,
    kind           text NOT NULL,
    scope          text NOT NULL,
    value          text NOT NULL,
    value_reversed text NOT NULL,
    verified_at    timestamptz,
    source         text NOT NULL,
    created_by     uuid,
    created_at     timestamptz NOT NULL,
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, customer_id) REFERENCES customer.customers (tenant_id, id)
);
SELECT platform.enable_tenant_rls('customer.customer_deleted_identities');
CREATE INDEX customer_deleted_identities_customer ON customer.customer_deleted_identities (tenant_id, customer_id);
GRANT SELECT, INSERT, DELETE ON customer.customer_deleted_identities TO crm_app;

-- Dọn 30 ngày xóa hồ sơ sinh nhật của khách đã xóa (SĐT, email); hồ sơ không có bảng nào tham chiếu.
GRANT DELETE ON customer.birthday_profiles TO crm_app;

