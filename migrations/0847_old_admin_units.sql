-- Địa chỉ cũ (trước sáp nhập 01/07/2025): danh mục ba cấp tỉnh, quận huyện, xã và các xã hiện hành nhận từng xã cũ. Khách
-- đọc địa chỉ cũ thì nhân viên chọn theo danh mục này, CRM đổi sang xã mới và lưu cả hai. Dữ liệu tham chiếu chung cho
-- mọi shop như customer.admin_units: không tenant_id, chỉ migration ghi, không bao giờ bị khóa (ADR-46).

-- +goose Up

CREATE TABLE customer.old_admin_units (
    code        text PRIMARY KEY,
    level       text NOT NULL CHECK (level IN ('province', 'district', 'ward')),
    parent_code text REFERENCES customer.old_admin_units (code),
    name        text NOT NULL,
    CONSTRAINT old_admin_units_parent_check CHECK ((level = 'province') = (parent_code IS NULL))
);
CREATE INDEX old_admin_units_parent_idx ON customer.old_admin_units (parent_code);

CREATE TABLE customer.admin_unit_successors (
    old_code text NOT NULL REFERENCES customer.old_admin_units (code),
    new_code text NOT NULL REFERENCES customer.admin_units (code),
    PRIMARY KEY (old_code, new_code)
);

REVOKE ALL ON customer.old_admin_units, customer.admin_unit_successors FROM PUBLIC;
GRANT SELECT ON customer.old_admin_units, customer.admin_unit_successors TO crm_app;

-- Mã xã cũ khách đọc; rỗng khi địa chỉ nhập theo tỉnh, xã hiện hành. Đơn giữ mã này trong ship_address (oldWardCode).
ALTER TABLE customer.customer_addresses ADD COLUMN old_ward_code text NOT NULL DEFAULT '';
