-- Ước tính phí đổi địa chỉ của vận đơn đã có ở hãng (Task 624, SPX 2.3; kế hoạch M3 CS-30/11-1). Chủ dữ liệu: module
-- fulfillment. Một dòng mỗi lần nhân viên chọn tỉnh/phường mới trên hộp "Đổi địa chỉ giao": pending khi ghi cùng lệnh
-- command.shipment.address_fee; lệnh (ngoài transaction gọi hãng) ghi ok kèm hai số phí hay error kèm mã. Chỉ lưu mã
-- tỉnh, mã phường của CRM (không tên, SĐT, số nhà: không phải dữ liệu cá nhân). Dọn sau 1 ngày (CleanupFunc).
-- Pha mở rộng: chỉ thêm bảng mới.

-- +goose Up
CREATE TABLE fulfillment.address_fee_estimates (
    id             uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id      uuid NOT NULL REFERENCES platform.tenants (id),
    shipment_id    uuid NOT NULL,
    province_code  text NOT NULL CHECK (province_code ~ '^[0-9]{1,8}$'),
    ward_code      text NOT NULL CHECK (ward_code ~ '^[0-9]{1,8}$'),
    status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ok', 'error')),
    shipping_fee   bigint CHECK (shipping_fee BETWEEN 0 AND 9007199254740991),
    adjustment_fee bigint CHECK (adjustment_fee BETWEEN 0 AND 9007199254740991),
    error_code     text CHECK (error_code ~ '^[a-z0-9_]{1,64}$'),
    requested_by   uuid NOT NULL,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, shipment_id) REFERENCES fulfillment.shipments (tenant_id, id),
    CHECK ((status = 'ok') = (shipping_fee IS NOT NULL AND adjustment_fee IS NOT NULL)),
    CHECK ((status = 'error') = (error_code IS NOT NULL))
);
SELECT platform.enable_tenant_rls('fulfillment.address_fee_estimates');
CREATE INDEX address_fee_estimates_shipment ON fulfillment.address_fee_estimates (tenant_id, shipment_id);
CREATE INDEX address_fee_estimates_created ON fulfillment.address_fee_estimates (created_at);

GRANT SELECT, INSERT, DELETE ON fulfillment.address_fee_estimates TO crm_app;
GRANT UPDATE (status, shipping_fee, adjustment_fee, error_code, updated_at) ON fulfillment.address_fee_estimates
    TO crm_app;
